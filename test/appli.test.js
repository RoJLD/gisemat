import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance, demande, demain, MDP } from './outils.js';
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

test('l’opérateur de la plateforme n’entre pas dans les écrans d’une entreprise', async () => {
  A.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Opérateur', email: 'op@exemple.fr', profils: '[]', cree: Date.now() });
  const v = A.visiteur();
  await v.post('/api/lien/utiliser', { jeton: A.comptes.creeLien('op').split('/').at(-1), mdp: MDP });
  assert.equal((await v.etat()).code, 403); assert.equal((await v.agit('regler', { v8: 1 })).code, 403);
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
