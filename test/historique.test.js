import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as attends } from 'node:timers/promises';
import { creePositions } from '../src/positions.js';
import { ouvreBase } from '../src/base.js';
import { archivesAvant, jourDe } from '../src/metier.js';
import { lance, demande, demain, MDP } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
/** Version de la base juste avant l'historique. */
const AVANT = 7;
const J = 864e5, ICI = { lat: 45.75, lon: 4.85 }, LOIN = { lat: 45.78, lon: 4.85 };
const lit = (v, chemin, q) => v.appel('GET', `/api/${chemin}?${new URLSearchParams(q)}`), liste = (v, type, q = '') => lit(v, 'historique', { type, q }), fiche = (v, type, id) => lit(v, 'fiche', { type, id });
const jourLa = async v => (await v.etat()).jour;

/** Une entreprise avec tous ses profils, un camion, et une benne posée, enlevée, transportée puis pesée. */
async function monte() {
  const patron = await A.entreprise(), equipe = { patron };
  await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb: 3 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Secret' });
  for (const p of ['chauffeur', 'peseur', 'camions', 'exploitation', 'chantiers', 'matiere', 'finances']) equipe[p] = await A.invite(patron, [p]);
  equipe.autreChauffeur = await A.invite(patron, ['chauffeur']);
  const chef = await A.invite(patron, ['chef'], client), siege = await A.invite(patron, ['siege'], client);
  await patron.agit('regler', { suivi: 1 });
  const { id: camion } = await patron.agit('ajouterCamion', { nom: 'Camion 1', plaque: 'zz-001-zz' });
  const { secret } = await patron.agit('cleTraceurs'); await patron.agit('poserTraceur', { num: 'B-101', ref: 'T1' }); A.db.fait('UPDATE traceurs SET depuis=0');
  const envoie = o => A.visiteur().post('/api/traceurs', { traceur: 'T1', ...o }, { authorization: 'Bearer ' + secret }), c = equipe.chauffeur;
  await chef.agit('commander', demande()); const { id } = (await chef.etat()).commandes[0];
  assert.equal((await c.agit('demarrerSuivi')).code, 409, 'il faut d’abord choisir son camion');
  await c.agit('choisirCamion', { camion }); await c.agit('demarrerSuivi'); await c.post('/api/position', ICI);
  await c.agit('poser', { id, num: 'B-101', receptionne: 'Sam', ou: { ...ICI, precision: 9 } }); await envoie(ICI);
  await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await c.agit('enlever', { id, num: 'B-101' });
  // Deux positions reçues dans la même milliseconde n'en font qu'une : on les espace.
  for (const ou of [ICI, LOIN]) { await attends(3); await envoie(ou); }
  await equipe.peseur.agit('peserPlein', { id, kg: 14000 }); await equipe.peseur.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: false });
  return { ...equipe, chef, siege, client, camion, id, envoie, suivi: A.db.un('SELECT id FROM suivis WHERE camion=?', camion).id };
}

test('chaque rôle n’ouvre que ce que ses droits permettent', async () => {
  const x = await monte(), autre = await monte(), recyclerie = await A.entreprise('Recyclerie', 'recyclerie'), op = A.visiteur();
  A.db.ajoute('utilisateurs', { id: 'op-h', plateforme: 1, nom: 'Op', email: 'op-h@exemple.fr', profils: '[]', cree: Date.now() });
  await op.post('/api/lien/utiliser', { jeton: A.comptes.creeLien('op-h').split('/').at(-1), mdp: MDP });
  const TOUT = ['commandes', 'chantiers', 'bennes', 'camions', 'traceurs'];
  // Qui, les listes ouvertes, la fiche de la benne, la fiche de la commande, la fiche du camion, le trajet
  const attendu = [
    [x.patron, TOUT, 200, 200, 200, 200], [x.camions, TOUT, 200, 200, 200, 200],
    [x.exploitation, ['commandes', 'chantiers', 'bennes', 'traceurs'], 200, 200, 403, 404], [x.chantiers, ['commandes', 'chantiers', 'bennes'], 200, 200, 403, 404], [x.finances, ['commandes', 'chantiers', 'bennes'], 200, 200, 403, 404],
    [x.peseur, ['commandes', 'bennes'], 200, 200, 403, 404], [x.matiere, ['commandes'], 403, 200, 403, 404],
    [x.chauffeur, [], 403, 404, 403, 200], [x.autreChauffeur, [], 403, 404, 403, 404],
    [x.chef, ['commandes', 'chantiers'], 403, 200, 403, 404], [x.siege, ['commandes', 'chantiers'], 403, 200, 403, 404],
    [autre.patron, TOUT, null, 404, 404, 404], [autre.siege, ['commandes', 'chantiers'], 403, 404, 403, 404],
    [recyclerie, [], 403, 403, 403, 404], [op, [], 403, 403, 403, 404],
  ];
  for (const [i, [v, L, benne, commande, camion, trajet]] of attendu.entries()) {
    assert.deepEqual((await v.etat()).historique, L, 'onglets ' + i);
    for (const k of TOUT) assert.equal((await liste(v, k)).code, L.includes(k) ? 200 : 403, `${i} liste ${k}`);
    if (benne) assert.equal((await fiche(v, 'benne', 'B-101')).code, benne, i + ' benne');
    assert.equal((await fiche(v, 'commande', x.id)).code, commande, i + ' commande');
    assert.equal((await fiche(v, 'camion', x.camion)).code, camion, i + ' camion');
    assert.equal((await v.post('/api/trajet', { suivi: x.suivi })).code, trajet, i + ' trajet');
    if (v !== autre.patron) assert.equal((await v.post('/api/trajet', { benne: 'B-101', jour: jourDe(Date.now()) })).code, [x.patron, x.camions].includes(v) ? 200 : 404, i + ' transport');
  }
  assert.equal((await A.visiteur().appel('GET', '/api/historique?type=bennes')).code, 401);
  assert.equal((await liste(x.patron, 'constructor')).code, 403);
});

test('dans une fiche, chacun ne reçoit que sa part', async () => {
  const x = await monte();
  await x.exploitation.agit('noterEntretien', { num: 'B-101', note: 'Porte réparée' });
  const quoi = async v => (await fiche(v, 'benne', 'B-101')).evenements.map(e => e.quoi);
  assert.ok((await quoi(x.patron)).includes('Entretien')); assert.ok((await quoi(x.peseur)).includes('Benne à contrôler'));
  assert.ok(!(await quoi(x.chantiers)).includes('Entretien')); assert.deepEqual(await quoi(x.finances), []);
  const s = async v => (await fiche(v, 'benne', 'B-101')).sejours[0];
  assert.equal((await s(x.patron)).total, 290 + 20 + 160); assert.equal((await s(x.finances)).total, 470); assert.equal((await s(x.camions)).total, undefined); assert.equal((await s(x.exploitation)).total, undefined);
  assert.equal((await s(x.finances)).lieux, undefined); assert.equal((await s(x.peseur)).lieux, undefined); assert.equal((await s(x.peseur)).net, 3000);
  assert.equal((await s(x.patron)).lieux.length, 1); assert.equal((await s(x.patron)).nomClient, 'BTP Secret'); assert.equal((await s(x.exploitation)).nomClient, undefined);
  assert.equal((await fiche(x.patron, 'benne', 'B-101')).transports.length, 1); assert.equal((await fiche(x.exploitation, 'benne', 'B-101')).transports, undefined);
  // Le client : son chantier, sans nom de chauffeur, sans transport, et sans prix pour le chef.
  for (const v of [x.chef, x.siege]) {
    const f = await fiche(v, 'commande', x.id), brut = JSON.stringify(f);
    assert.deepEqual(f.etapes.map(e => e.quoi), ['Commande passée', 'Commande acceptée automatiquement', 'Benne posée', 'Enlèvement demandé', 'Benne enlevée', 'Benne pesée']);
    assert.ok(f.etapes.every(e => !e.par)); assert.ok(!brut.includes('Personne') && !brut.includes(String(LOIN.lat)) && !brut.includes('Camion 1'));
    assert.equal(f.lieux.length, 1); assert.equal(f.benne, undefined); assert.equal('total' in f.commande, v === x.siege);
  }
  assert.ok((await fiche(x.patron, 'commande', x.id)).etapes.some(e => e.par)); assert.ok((await fiche(x.finances, 'commande', x.id)).etapes.every(e => !e.par));
  // Une recherche ne doit pas révéler un nom de client à qui ne le voit pas.
  assert.equal((await liste(x.patron, 'commandes', 'secret')).total, 1); assert.equal((await liste(x.exploitation, 'commandes', 'secret')).total, 0); assert.equal((await liste(x.peseur, 'commandes', 'secret')).total, 0);
  assert.equal((await x.chantiers.agit('noterEntretien', { num: 'B-101', note: 'x' })).code, 403); assert.equal((await x.peseur.agit('noterEntretien', { camion: x.camion, note: 'x' })).code, 403);
  for (const v of [x.chauffeur, x.exploitation, x.chef]) assert.equal((await v.agit('ajouterCamion', { nom: 'X' })).code, 403);
});

test('la benne suivante ne montre rien au client d’avant', async () => {
  const x = await monte(), autre = (await x.patron.agit('ajouterClient', { nom: 'Voisin' })).id, voisin = await A.invite(x.patron, ['siege'], autre);
  await x.peseur.agit('remettreBenne', { num: 'B-101' }); await voisin.agit('commander', demande({ adresse: '9 rue Voisine, 69000 Lyon' }));
  const { id } = (await voisin.etat()).commandes[0]; await x.chauffeur.agit('poser', { id, num: 'B-101' }); await x.envoie({ ...LOIN, le: Date.now() });
  assert.equal((await fiche(x.patron, 'benne', 'B-101')).sejours.length, 2);
  assert.equal((await fiche(x.siege, 'commande', id)).code, 404); assert.equal((await fiche(voisin, 'commande', x.id)).code, 404);
  assert.ok(!JSON.stringify([await liste(x.siege, 'commandes'), await liste(x.siege, 'chantiers'), await fiche(x.siege, 'commande', x.id)]).includes('Voisine'));
});

test('ouvrir un trajet laisse une trace que seul le chauffeur lit', async () => {
  const x = await monte(), miens = v => v.appel('GET', '/api/mes-trajets');
  await x.chauffeur.post('/api/trajet', { suivi: x.suivi }); assert.equal((await miens(x.chauffeur)).consultations.length, 0, 'le sien ne compte pas');
  const t = await x.camions.post('/api/trajet', { suivi: x.suivi }); assert.equal(t.points.length, 1); assert.deepEqual(t.arrets.map(a => a.type), ['pose', 'enlevement']);
  await x.patron.post('/api/trajet', { benne: 'B-101', jour: await jourLa(x.patron) });
  const m = await miens(x.chauffeur); assert.equal(m.consultations.length, 2); assert.equal(m.trajets.length, 1); assert.equal(m.trajets[0].vehicule, 'Camion 1');
  assert.deepEqual(await miens(x.autreChauffeur), { code: 200, trajets: [], consultations: [] });
  for (const v of [x.chef, x.exploitation, x.peseur]) assert.equal((await miens(v)).code, 403);
  await x.exploitation.post('/api/trajet', { suivi: x.suivi }); assert.equal((await miens(x.chauffeur)).consultations.length, 2);
});

test('un confrère suit ce qu’il fait, le premier loueur ne voit pas ses autres chantiers', async () => {
  const un = await monte(), deux = await monte();
  await un.patron.agit('relierConfrere', { code: (await deux.patron.agit('codeConfrere')).codeLoueur });
  await un.siege.agit('commander', demande({ adresse: '5 rue Confiée, 69000 Lyon' })); const { id } = (await un.siege.etat()).commandes.find(c => c.statut !== 'terminee');
  await un.patron.agit('confier', { id, zone: 'Lyon', prix: 200 }); await deux.patron.agit('prendre', { id: (await deux.patron.etat()).besoins[0].id }); await deux.chauffeur.agit('poser', { id, num: 'B-102' });
  const f = await fiche(deux.patron, 'commande', id); assert.equal(f.etapes[0].quoi, 'Prise à un confrère'); assert.ok(!JSON.stringify(f).includes('BTP Secret')); assert.equal(f.commande.total, undefined); assert.equal(f.benne, 'B-102');
  assert.equal((await liste(deux.patron, 'commandes', 'confiee secret')).total, 0); assert.equal((await liste(deux.patron, 'commandes', 'confiee')).total, 1);
  const g = await fiche(un.patron, 'commande', id); assert.ok(g.etapes.filter(e => e.quoi === 'Benne posée').every(e => !e.par)); assert.equal(g.benne, undefined);
  assert.equal((await fiche(un.patron, 'benne', 'B-102')).sejours.length, 0, 'c’est sa propre B-102, pas celle du confrère');
});

test('archives : hors des écrans du jour, trouvables, et figées', async () => {
  const x = await monte(), vieux = archivesAvant(Date.now()) - 1000;
  A.db.change('commandes', x.id, { closLe: vieux, peseLe: vieux, cree: vieux - 9 * J });
  for (const v of [x.patron, x.siege]) { assert.equal((await v.etat()).commandes.length, 0); const L = await liste(v, 'commandes', 'TEST lyon'); assert.equal(L.total, 1); assert.equal(L.lignes[0].archive, true); assert.equal(L.kg, 3000); }
  assert.equal((await x.patron.agit('corrigerPesee', { id: x.id, plein: 15000, vide: 11000, constate: 'bois' })).code, 409);
  const q = new URLSearchParams({ id: randomUUID(), commande: x.id, moment: 'Pesée', le: Date.now() }); assert.equal((await x.peseur.brut('POST', '/api/photo?' + q, Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).code, 409);
  assert.equal((await x.patron.etat()).stock.bois.entre, 3000, 'le stock compte toujours les archives');
  assert.deepEqual((await liste(x.patron, 'chantiers')).lignes.map(c => [c.adresse, c.bennes, c.kg]), [[demande().adresse, 1, 3000]]);
  // Le mois le plus ancien encore affiché est complet.
  assert.equal(new Date(archivesAvant(Date.UTC(2026, 11, 28)) + 72e5).toISOString(), '2026-09-01T00:00:00.000Z');
});

test('après 60 jours, il reste les arrêts mais plus le trajet', async () => {
  const x = await monte(), photo = (le, commande) => A.db.ajoute('photos', { id: randomUUID(), commande, moment: 'Pose', contenu: Buffer.from([1]), par: 'X', le }), P = creePositions(A.db), n = () => A.db.un('SELECT count(*) AS n FROM photos WHERE commande=?', x.id).n;
  photo(Date.now(), x.id); P.purge(Date.now() + 61 * J);
  const f = await fiche(x.patron, 'camion', x.camion); assert.deepEqual(f.jours.map(j => [j.arrets.length, j.trajets.length]), [[2, 0]]);
  assert.equal((await x.patron.post('/api/trajet', { suivi: x.suivi })).code, 404); assert.equal((await x.chauffeur.appel('GET', '/api/mes-trajets')).trajets.length, 0);
  const b = await fiche(x.patron, 'benne', 'B-101'); assert.equal(b.transports.length, 0); assert.equal(b.sejours[0].lieux.length, 1);
  assert.equal(n(), 1); await x.siege.agit('ouvrirTicket', { sujet: 'Contester un poids ou un prix', texte: 'Non', commande: x.id });
  P.purge(Date.now() + 366 * J); assert.equal(n(), 1, 'une photo contestée est gardée'); A.db.fait('DELETE FROM messages'); A.db.fait('DELETE FROM tickets'); P.purge(Date.now() + 366 * J); assert.equal(n(), 0);
});

test('un camion change en cours de tournée, puis se retire sans perdre son histoire', async () => {
  const x = await monte(), { id: deux } = await x.camions.agit('ajouterCamion', { nom: 'Camion 2' });
  await x.chauffeur.agit('choisirCamion', { camion: deux }); assert.equal((await x.chauffeur.post('/api/position', LOIN)).code, 200);
  assert.equal((await x.patron.etat()).camions[0].vehicule, 'Camion 2'); assert.equal((await x.camions.agit('retirerCamion', { camion: deux })).code, 409);
  assert.equal((await x.camions.agit('retirerCamion', { camion: x.camion })).code, 200); assert.equal((await x.chauffeur.agit('choisirCamion', { camion: x.camion })).code, 404);
  assert.equal((await fiche(x.patron, 'camion', x.camion)).jours[0].arrets.length, 2);
  assert.equal((await x.camions.agit('ajouterCamion', { nom: 'camion 1' })).id, x.camion, 'il revient avec son histoire');
});

test('une ancienne base garde ses poses, ses contrôles et ses commandes closes', () => {
  const d = mkdtempSync(join(tmpdir(), 'uw-')), chemin = join(d, 'x.db'), ancienne = ouvreBase(chemin, AVANT);
  ancienne.ajoute('organisations', { id: 'l', nom: 'L', cree: 1 }); ancienne.ajoute('organisations', { id: 'k', nom: 'K', cree: 1 }); ancienne.ajoute('clients', { id: 'c', prestataire: 'l', organisation: 'k', nom: 'K', cree: 1 });
  for (const o of ['l', 'k']) ancienne.ajoute('roles', { organisation: o, role: o === 'l' ? 'loueur' : 'chantier' });
  ancienne.ajoute('utilisateurs', { id: 'u', organisation: 'l', role: 'loueur', nom: 'U', email: 'u@x.fr', profils: '["patron"]', cree: 1 }); ancienne.ajoute('bennes', { id: 'b', prestataire: 'l', num: 'B-1', vol: 8, cree: 1 });
  ancienne.ajoute('commandes', { id: 'x', prestataire: 'l', client: 'c', auteur: 'u', ref: 'R', source: 'Appli', statut: 'terminee', dechet: 'bois', vol: 8, adresse: 'A', contactNom: '', contactTel: '', sol: 'prive', jour: '2026-01-01', creneau: 0, prix: 1, joursInclus: 1, locJour: 1, tonnesIncluses: 1, prixSup: 1, benne: 'b', poseLe: 10, posePar: 'P', enleveLe: 20, enlevePar: 'Q', peseLe: 30, cree: 5 });
  ancienne.ajoute('journal', { organisation: 'l', par: 'U', quoi: 'Traceur posé', detail: 'B-1, T', le: 1, recu: 1 }); ancienne.ferme();
  const db = ouvreBase(chemin);
  assert.deepEqual(db.tous('SELECT type, par, le FROM passages ORDER BY le').map(p => Object.values(p)), [['pose', 'P', 10], ['enlevement', 'Q', 20]]);
  assert.equal(db.un('SELECT closLe FROM commandes').closLe, 30); assert.equal(db.un('SELECT objet FROM journal').objet, 'b'); db.ferme(); rmSync(d, { recursive: true });
});
