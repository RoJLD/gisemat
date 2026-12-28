import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance, demande, demain, MDP } from './outils.js';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ouvreBase } from '../src/base.js';
import { sauvegarde } from '../src/sauvegarde.js';
import { situe } from '../src/lieux.js';
import { facteur } from '../src/sms.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const monte = async (nb = 3) => {
  const patron = await A.entreprise();
  await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' });
  return { patron, client, chef: await A.invite(patron, ['chef'], client), siege: await A.invite(patron, ['siege'], client), chauffeur: await A.invite(patron, ['chauffeur']), peseur: await A.invite(patron, ['peseur']) };
};
const seule = async v => { const { commandes } = await v.etat(); assert.equal(commandes.length, 1); return commandes[0]; };

test('de la commande au bon de pesée', async () => {
  const { patron, chef, siege, chauffeur, peseur } = await monte();
  assert.equal((await chef.agit('commander', demande())).statut, 'acceptee');
  const { id } = await seule(chauffeur);
  await chauffeur.agit('partir', { id });
  assert.equal((await chauffeur.agit('poser', { id, num: 'b101', receptionne: 'Sam' })).code, 200);
  assert.equal((await seule(chef)).num, 'B-101');
  assert.equal((await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 0 })).code, 200);
  assert.match((await chauffeur.agit('enlever', { id, num: 'B-102' })).erreur, /pas celle de ce chantier/);
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-101' })).code, 200);
  await peseur.agit('peserPlein', { id, kg: 14000 });
  assert.equal((await peseur.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: true })).net, 3000);
  const c = await seule(siege);
  assert.equal(c.statut, 'terminee'); assert.equal(c.surpoids, 160); assert.equal(c.total, 290 + 20 + 160);
  assert.ok((await patron.etat()).bennes.every(b => b.etat === 'libre'));
  assert.equal((await patron.etat()).sms.length, 4);
});

test('seuls ceux qui en ont le droit voient les prix', async () => {
  const { chef, siege, chauffeur, patron } = await monte();
  await chef.agit('commander', demande());
  for (const v of [chef, chauffeur]) { const e = await v.etat(); assert.equal(e.tarifs, undefined); for (const k of ['prix', 'total', 'prixSup', 'locJour']) assert.ok(!(k in e.commandes[0]), k); }
  for (const v of [siege, patron]) assert.equal((await v.etat()).commandes[0].total, 310);
  assert.equal((await chef.etat()).bennes, undefined);
});

test('chaque rôle est limité à ses actions par le serveur', async () => {
  const { client, chef, siege, chauffeur, peseur } = await monte();
  await chef.agit('commander', demande());
  const { id } = await seule(chef);
  for (const [v, a, d] of [[chef, 'poser', { id, num: 'B-101' }], [chef, 'accepter', { id }], [chauffeur, 'regler', { v8: 1 }], [chauffeur, 'peserPlein', { id, kg: 1 }], [chauffeur, 'commander', demande({ client })],
    [peseur, 'poser', { id, num: 'B-101' }], [peseur, 'inviter', { nom: 'X', email: 'x@x.fr', profils: ['patron'] }], [siege, 'inviter', { nom: 'X', email: 'x@x.fr', profils: ['patron'] }], [siege, 'ajouterBennes', { num: 'Z1', vol: 8, nb: 1 }]])
    assert.equal((await v.agit(a, d)).code, 403, a);
  assert.equal((await peseur.etat()).commandes.length, 0);
});

test('les entreprises et les clients ne se voient pas', async () => {
  const un = await monte(), deux = await monte();
  await un.chef.agit('commander', demande());
  const { id } = await seule(un.chef);
  assert.equal((await deux.patron.etat()).commandes.length, 0);
  assert.equal((await deux.patron.agit('annuler', { id })).code, 404);
  assert.equal((await deux.patron.agit('commander', demande({ client: un.client, source: 'Autre' }))).code, 400);
  const { id: autre } = await un.patron.agit('ajouterClient', { nom: 'Autre client' }), siege = await A.invite(un.patron, ['siege'], autre), chef = await A.invite(un.patron, ['chef'], un.client);
  for (const v of [siege, chef]) { assert.equal((await v.etat()).commandes.length, 0); assert.equal((await v.agit('annuler', { id })).code, 404); }
});

test('la dernière benne ne part qu’une fois', async () => {
  const { patron, chef, siege } = await monte(1);
  const r = await Promise.all([chef.agit('commander', demande()), siege.agit('commander', demande())]);
  assert.deepEqual(r.map(x => x.statut).sort(), ['acceptee', 'attente']);
  const { id } = (await patron.etat()).commandes.find(c => c.statut === 'attente');
  assert.equal((await patron.agit('accepter', { id })).code, 409);
});

test('la capacité des camions et les places prioritaires sont vérifiées', async () => {
  const { patron, siege } = await monte(8);
  await patron.agit('regler', { arretsJour: 2, prioMax: 1 });
  assert.equal((await siege.agit('commander', demande({ prio: true }))).code, 200);
  assert.match((await siege.agit('commander', demande({ prio: true }))).erreur, /prioritaires/);
  assert.equal((await siege.agit('commander', demande())).code, 200);
  assert.match((await siege.agit('commander', demande())).erreur, /complets/);
});

test('une action renvoyée après une coupure n’est faite qu’une fois', async () => {
  const { chef } = await monte(), op = randomUUID(), envoi = { op, type: 'commander', donnees: demande() };
  const a = await chef.post('/api/action', envoi), b = await chef.post('/api/action', envoi);
  assert.equal(a.ref, b.ref); await seule(chef);
});

test('une pose faite sans réseau garde son heure, sans SMS en retard', async () => {
  const { patron, chef, chauffeur } = await monte();
  await chef.agit('commander', demande());
  const { id } = await seule(chauffeur), t = Date.now() - 3 * 60 * 60e3;
  await chauffeur.agit('poser', { id, num: 'B-101' }, { faitLe: t });
  assert.equal((await seule(patron)).poseLe, t);
  assert.equal((await patron.etat()).sms.length, 1);
  assert.equal((await chauffeur.agit('poser', { id, num: 'B-102' })).code, 409);
});

test('un échange pose la vide et reprend la pleine en un arrêt', async () => {
  const { patron, chef, chauffeur } = await monte();
  await chef.agit('commander', demande());
  const { id } = await seule(chauffeur);
  await chauffeur.agit('poser', { id, num: 'B-101' });
  assert.equal((await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true })).statut, 'acceptee');
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-101', numVide: 'B-101' })).code, 400);
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-101', numVide: 'B-103' })).code, 200);
  assert.deepEqual((await patron.etat()).commandes.map(c => c.statut + ' ' + c.num).sort(), ['enlevee B-101', 'posee B-103']);
  // La première pose, puis l'échange : l'enlèvement et la pose de la vide ne comptent qu'une fois.
  assert.equal((await chauffeur.etat()).arretsFaits, 2);
  assert.equal((await chef.etat()).arretsFaits, undefined);
});

test('proposer une autre date', async () => {
  const { patron, chef } = await monte();
  await chef.agit('commander', demande({ sol: 'rue' }));
  const { id, statut } = await seule(chef); assert.equal(statut, 'attente');
  assert.equal((await patron.agit('proposer', { id, jour: demain(3), creneau: 2 })).code, 200);
  assert.equal((await chef.agit('repondre', { id, ok: true })).statut, 'acceptee');
  assert.equal((await seule(chef)).jour, demain(3));
});

test('comptes : liens à usage unique, accès retiré, dernier patron gardé', async () => {
  const { patron, chauffeur } = await monte();
  const e = await patron.etat(), moi = e.equipe.find(x => x.id === e.moi.id), ch = e.equipe.find(x => x.profils[0] === 'chauffeur');
  assert.equal((await patron.agit('retirerAcces', { id: moi.id })).code, 400);
  assert.equal((await patron.agit('changerProfils', { id: moi.id, profils: ['chauffeur'] })).code, 400);
  const { lien } = await patron.agit('nouveauLien', { id: ch.id }), jeton = lien.split('/').at(-1), v = A.visiteur();
  assert.equal((await v.post('/api/lien', { jeton })).email, ch.email);
  assert.equal((await v.post('/api/lien/utiliser', { jeton, mdp: 'court' })).code, 400);
  assert.equal((await v.post('/api/lien/utiliser', { jeton, mdp: MDP })).code, 200);
  assert.equal((await A.visiteur().post('/api/lien/utiliser', { jeton, mdp: MDP })).code, 410);
  assert.equal((await chauffeur.etat()).code, 401, 'le nouveau mot de passe ferme les anciennes sessions');
  await patron.agit('retirerAcces', { id: ch.id });
  assert.equal((await v.etat()).code, 401);
  assert.equal((await A.visiteur().post('/api/connexion', { email: ch.email, mdp: MDP })).code, 401);
});

test('connexion : essais limités, autre site refusé, inscription fermée en production', async () => {
  const v = A.visiteur();
  for (let i = 0; i < 10; i++) assert.equal((await v.post('/api/connexion', { email: 'inconnu@exemple.fr', mdp: 'x' })).code, 401);
  assert.equal((await v.post('/api/connexion', { email: 'inconnu@exemple.fr', mdp: 'x' })).code, 429);
  const { patron } = await monte();
  assert.equal((await patron.post('/api/action', { op: randomUUID(), type: 'regler', donnees: { v8: 1 } }, { origin: 'https://ailleurs.example' })).code, 403);
  const B = await lance({ production: true });
  assert.equal((await B.visiteur().post('/api/inscription', { entreprise: 'X', nom: 'X', email: 'x@exemple.fr', mdp: MDP })).code, 403);
  await B.ferme();
});

let nOp = 0;
const operateur = async () => {
  const id = 'op' + ++nOp, v = A.visiteur();
  A.db.ajoute('utilisateurs', { id, plateforme: 1, nom: 'Opérateur', email: id + '@exemple.fr', profils: '[]', cree: Date.now() });
  await v.post('/api/lien/utiliser', { jeton: A.comptes.creeLien(id).split('/').at(-1), mdp: MDP });
  return v;
};
const fichier = (v, contenu, q) => v.brut('POST', '/api/document?' + new URLSearchParams({ type: 'kbis', nom: 'kbis.pdf', expire: '2099-01-01', ...q }), contenu);

test('la plateforme suit et suspend, sans agir dans une entreprise', async () => {
  const { patron, chef } = await monte(), op = await operateur();
  await chef.agit('commander', demande());
  const { entreprise } = (await patron.etat()).moi, id = A.db.un("SELECT prestataire FROM utilisateurs WHERE id=?", (await patron.etat()).moi.id).prestataire;
  const e = await op.etat(), p = e.prestataires.find(x => x.id === id);
  assert.equal(p.nom, entreprise); assert.equal(p.commandes, 1); assert.ok(!JSON.stringify(e).includes('rue du Test'));
  assert.equal((await op.agit('regler', { v8: 1 })).code, 403); assert.equal((await op.agit('commander', demande())).code, 403);
  assert.equal((await op.appel('GET', '/api/calendrier?vol=8')).code, 403);
  assert.equal((await patron.agit('suspendre', { id, motif: 'x' })).code, 403);
  assert.equal((await op.agit('suspendre', { id })).code, 400);
  assert.equal((await op.agit('suspendre', { id, motif: 'Assurance expirée' })).code, 200);
  assert.equal((await patron.etat()).suspendu, 'Assurance expirée'); assert.equal((await chef.etat()).suspendu, true);
  assert.equal((await chef.agit('commander', demande())).code, 409);
  await op.agit('reactiver', { id });
  assert.equal((await chef.agit('commander', demande())).code, 200);
});

test('documents : dépôt, contrôle, et accès réservé', async () => {
  const { patron, chauffeur, chef } = await monte(), autre = await A.entreprise(), op = await operateur(), pdf = Buffer.from('%PDF-1.7 test');
  assert.equal((await fichier(chauffeur, pdf)).code, 403); assert.equal((await fichier(chef, pdf)).code, 403);
  assert.equal((await fichier(patron, Buffer.from('<html>'))).code, 400);
  assert.equal((await fichier(patron, pdf, { expire: '2020-01-01' })).code, 400);
  assert.equal((await fichier(patron, Buffer.alloc(10 * 1024 * 1024 + 1))).code, 413);
  assert.equal((await fichier(patron, pdf)).code, 200);
  const { id } = (await patron.etat()).documents.kbis.dernier;
  assert.equal((await autre.brut('GET', '/api/document?id=' + id)).code, 404); assert.equal((await chauffeur.brut('GET', '/api/document?id=' + id)).code, 403);
  assert.deepEqual((await op.brut('GET', '/api/document?id=' + id)).octets, pdf);
  assert.equal((await patron.etat()).documents.kbis.jusque, null);
  assert.equal((await op.agit('traiterDocument', { id, ok: true })).code, 200);
  assert.equal((await op.agit('traiterDocument', { id, ok: false, motif: 'x' })).code, 409);
  await fichier(patron, pdf, { expire: '2100-01-01' });
  const k = (await patron.etat()).documents.kbis; assert.equal(k.jusque, '2099-01-01'); assert.equal(k.dernier.statut, 'attente');
});

test('bascule connectée : poids relu par le serveur, frais et stable', async () => {
  const { patron, chef, chauffeur, peseur } = await monte();
  await chef.agit('commander', demande()); const { id } = await seule(chauffeur);
  await chauffeur.agit('poser', { id, num: 'B-101' }); await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await chauffeur.agit('enlever', { id, num: 'B-101' });
  assert.equal((await peseur.agit('brancherBascule')).code, 403);
  const { secret } = await patron.agit('brancherBascule'), envoie = (kg, stable, cle = secret) => A.visiteur().post('/api/bascule', { kg, stable }, { authorization: 'Bearer ' + cle });
  assert.equal((await envoie(1, true, 'faux')).code, 401); assert.equal((await envoie(-5, true)).code, 400);
  assert.equal((await peseur.agit('peserPlein', { id, bascule: true })).code, 409);
  await envoie(13900, false); assert.match((await peseur.agit('peserPlein', { id, bascule: true })).erreur, /bouge/);
  await envoie(14000, true); assert.equal((await peseur.appel('GET', '/api/bascule')).kg, 14000);
  assert.equal((await peseur.agit('peserPlein', { id, bascule: true, kg: 99 })).code, 200);
  A.db.fait('UPDATE bascules SET recu=recu-20000');
  assert.equal((await peseur.agit('peserVide', { id, bascule: true, constate: 'bois', bonEtat: true })).code, 409);
  await peseur.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: true });
  const c = await seule(patron); assert.deepEqual([c.net, c.pleinPar, c.videPar], [3000, 'bascule', 'main']);
  // Matière
  assert.equal((await peseur.agit('sortirMatiere', { dechet: 'bois', kg: 1, vers: 'X' })).code, 403);
  assert.equal((await patron.agit('sortirMatiere', { dechet: 'bois', kg: 3001, vers: 'Négoce' })).code, 400);
  assert.equal((await patron.agit('sortirMatiere', { dechet: 'bois', kg: 2000, vers: 'Négoce' })).code, 200);
  assert.deepEqual((await patron.etat()).stock.bois, { entre: 3000, sorti: 2000, reste: 1000 });
});

test('un client commun à deux prestataires', async () => {
  const un = await monte(), deux = await monte(), email = (await un.patron.etat()).equipe.find(x => x.profils[0] === 'siege').email;
  const idUn = (await un.patron.etat()).moi.chez, idDeux = (await deux.patron.etat()).moi.chez, v = un.siege;
  await un.chef.agit('commander', demande()); await deux.chef.agit('commander', demande({ dechet: 'cartons' }));
  assert.equal((await deux.patron.agit('inviter', { nom: 'Z', email, profils: ['patron'] })).code, 400, 'pas dans l’équipe');
  const r = await deux.patron.agit('inviter', { nom: 'Z', email, profils: ['siege'], client: deux.client });
  assert.equal(r.dejaCompte, true); assert.equal(r.lien, undefined);
  assert.equal((await v.post('/api/chez', { prestataire: idDeux })).code, 404, 'pas avant d’avoir accepté');
  await v.agit('repondreAcces', { prestataire: idDeux, ok: true });
  assert.equal((await v.etat()).commandes[0].dechet, 'bois');
  assert.equal((await v.post('/api/chez', { prestataire: idDeux })).code, 200);
  const e = await v.etat(); assert.equal(e.moi.chez, idDeux); assert.deepEqual(e.commandes.map(c => c.dechet), ['cartons']); assert.equal(e.entreprises.length, 2);
  assert.equal((await v.agit('commander', demande(), { chez: idUn })).code, 409, 'un onglet resté chez l’autre');
  assert.equal((await v.agit('commander', demande(), { chez: idDeux })).code, 200);
  assert.equal((await un.patron.etat()).commandes.length, 1);
  const p = (await deux.patron.etat()).equipe.find(x => x.email === email);
  assert.equal((await deux.patron.agit('nouveauLien', { id: p.id })).code, 409, 'aucun ne peut prendre le compte');
  await deux.patron.agit('changerProfils', { id: p.id, profils: ['chef'] });
  assert.equal((await v.etat()).tarifs, undefined);
  await deux.patron.agit('retirerAcces', { id: p.id });
  const f = await v.etat(); assert.equal(f.moi.chez, idUn); assert.ok(f.tarifs, 'les droits chez l’autre ne bougent pas');
  await un.patron.agit('retirerAcces', { id: p.id }); assert.equal((await v.etat()).code, 401);
});

test('photos : jointes une fois, vues par ceux qui voient la commande', async () => {
  const { patron, chef, chauffeur, peseur } = await monte(), autre = await monte(), jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]), id = randomUUID();
  await chef.agit('commander', demande()); const c = await seule(chauffeur);
  const envoi = (v, q = {}, b = jpg) => v.brut('POST', '/api/photo?' + new URLSearchParams({ id, commande: c.id, moment: 'Pose', le: Date.now(), ...q }), b);
  await chauffeur.agit('poser', { id: c.id, num: 'B-101' });
  assert.equal((await envoi(chauffeur)).code, 200); assert.equal((await envoi(chauffeur)).code, 200);
  assert.equal((await envoi(chef)).code, 403); assert.equal((await envoi(autre.chauffeur, { id: randomUUID() })).code, 404); assert.equal((await envoi(chauffeur, { id: randomUUID() }, Buffer.from('<svg>'))).code, 400);
  assert.equal((await seule(chef)).photos.length, 1);
  for (const [v, code] of [[chef, 200], [patron, 200], [peseur, 404], [autre.patron, 404]]) assert.equal((await v.brut('GET', '/api/photo?id=' + id)).code, code);
});

test('support : entre la personne et la plateforme seulement', async () => {
  const { patron, chef, siege } = await monte(), op = await operateur(), autre = await monte();
  await chef.agit('commander', demande()); const c = await seule(chef);
  assert.equal((await autre.chef.agit('ouvrirTicket', { sujet: 'Autre demande', texte: 'x', commande: c.id })).code, 404);
  const { id } = await chef.agit('ouvrirTicket', { sujet: 'Autre demande', texte: 'Bonjour', commande: c.id });
  for (const v of [patron, siege]) { assert.equal((await v.etat()).tickets.length, 0); assert.equal((await v.agit('repondreTicket', { id, texte: 'x' })).code, 404); }
  const t = (await op.etat()).tickets.find(x => x.id === id); assert.equal(t.ref, c.ref); assert.equal(t.client, 'BTP Exemple');
  await op.agit('repondreTicket', { id, texte: 'Réponse' });
  assert.deepEqual((await chef.etat()).tickets[0].messages.map(m => m.plateforme), [0, 1]);
  await chef.agit('fermerTicket', { id }); assert.equal((await chef.etat()).tickets[0].ferme, 1);
});

test('carte : adresse placée dans sa commune', async () => {
  assert.equal(situe('12 rue X, 69100 Villeurbanne').ville, 'Villeurbanne');
  assert.match(situe('1 rue du Test, 69003 Lyon').ville, /^Lyon 3e/); assert.equal(situe('rue sans code'), null);
  const { patron, chef } = await monte(); await chef.agit('commander', demande({ adresse: '1 rue du Test, 13001 Marseille' }));
  assert.ok(Math.abs((await seule(chef)).ou.lat - 43.3) < 0.1);
  await patron.agit('placerDepot', { adresse: 'ZI, 38200 Vienne' }); assert.equal((await patron.etat()).depot.ou.ville, 'Vienne');
});

test('sauvegarde : une copie lisible par jour, sept gardées', () => {
  const d = mkdtempSync(join(tmpdir(), 'uw-')), base = join(d, 'x.db'), db = ouvreBase(base);
  db.ajoute('prestataires', { id: 'a', nom: 'A', cree: 1 });
  let c; for (let i = 0; i < 9; i++) c = sauvegarde(db, base, Date.UTC(2026, 0, 1 + i, 12));
  assert.equal(readdirSync(join(d, 'sauvegardes')).length, 7);
  const copie = ouvreBase(c); assert.equal(copie.un('SELECT nom FROM prestataires').nom, 'A'); copie.ferme(); db.ferme(); rmSync(d, { recursive: true });
});

test('SMS : envoi, nouvel essai après une panne, arrêt sur un refus', async () => {
  const B = await lance(), patron = await B.entreprise();
  await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'C' });
  await patron.agit('commander', demande({ client, source: 'Téléphone' }));
  const remet = () => B.db.fait("UPDATE sms SET statut='attente', prochain=0"), lit = () => B.db.un('SELECT * FROM sms');
  assert.equal(lit().statut, 'simule');
  const essai = async rep => { remet(); let envoi; await facteur(B.db, { cle: 'k', expediteur: 'UberWaste', requete: async (u, o) => { envoi = JSON.parse(o.body); return rep(); } })(); return envoi; };
  assert.equal((await essai(() => new Response('{}', { status: 201 }))).recipient, '33612345678'); assert.equal(lit().statut, 'envoye');
  await essai(() => new Response('', { status: 503 })); assert.equal(lit().statut, 'attente'); assert.ok(lit().prochain > Date.now());
  await essai(() => new Response('solde', { status: 402 })); assert.equal(lit().statut, 'echec');
  await B.ferme();
});
