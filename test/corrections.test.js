import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';
import { jourDe } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const J = 864e5;
const monte = async () => {
  const patron = await A.entreprise();
  await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb: 3 }); await patron.agit('ajouterBennes', { num: 'B-201', vol: 10, nb: 1 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), chef = await A.invite(patron, ['chef'], client), siege = await A.invite(patron, ['siege'], client);
  await chef.agit('commander', demande());
  const [{ id }] = (await patron.etat()).commandes;
  return { patron, chef, siege, id, chauffeur: await A.invite(patron, ['chauffeur']), camions: await A.invite(patron, ['camions']), voit: async (v = patron) => (await v.etat()).commandes.find(c => c.id === id), fil: async v => (await v.appel('GET', '/api/fiche?type=commande&id=' + id)).etapes };
};
const benne = async (p, num) => (await p.etat()).bennes.find(b => b.num === num).etat;

test('une commande se corrige, et l’ancienne valeur reste', async () => {
  const { patron, chef, siege, id, voit, fil } = await monte();
  assert.equal((await patron.agit('corriger', { id, adresse: '2 rue Neuve, 69000 Lyon', contactTel: '06 00 00 00 00', vol: 10, dechet: 'gravats' })).prix, 330);
  const c = await voit(); assert.deepEqual([c.adresse, c.contactTel, c.vol, c.dechet, c.total, c.tonnesIncluses], ['2 rue Neuve, 69000 Lyon', '06 00 00 00 00', 10, 'gravats', 330, 10]);
  const L = await fil(patron), a = L.find(e => e.quoi === 'Adresse corrigée');
  assert.equal(a.detail, 'Avant : 1 rue du Test, 69000 Lyon. Maintenant : 2 rue Neuve, 69000 Lyon.'); assert.equal(a.par, 'Patron');
  assert.ok(L.some(e => e.quoi === 'Prix corrigé' && /310 € HT.*330 € HT/.test(e.detail)));
  // Le siège voit le prix, le chef non, et aucun des deux ne voit qui a corrigé.
  assert.ok((await fil(siege)).some(e => e.quoi === 'Prix corrigé'));
  const F = await fil(chef); assert.ok(F.some(e => e.quoi === 'Taille corrigée')); assert.ok(!/Prix corrigé|\b310\b|Patron/.test(JSON.stringify(F)));
});

test('un prix convenu reste la base, et peut être fixé à la main', async () => {
  const { patron, id, voit } = await monte();
  await patron.agit('corriger', { id, prix: 250 }); assert.equal((await voit()).prix, 250);
  await patron.agit('corriger', { id, dechet: 'melange' }); assert.equal((await voit()).prix, 340);
  await patron.agit('corriger', { id, dechet: 'bois', prix: 260 }); assert.equal((await voit()).prix, 260);
  assert.match((await patron.agit('corriger', { id, prix: 260 })).erreur, /Rien n’a changé/);
});

test('une pose sur la mauvaise commande s’annule, puis se refait', async () => {
  const { patron, chauffeur, id, voit, fil } = await monte();
  await chauffeur.agit('poser', { id, num: 'B-101', receptionne: 'Sam' });
  assert.equal((await patron.agit('annulerPose', { id })).code, 200);
  const c = await voit(); assert.deepEqual([c.statut, c.num, c.poseLe], ['acceptee', null, null]); assert.equal(await benne(patron, 'B-101'), 'libre');
  assert.equal(A.db.un('SELECT count(*) AS n FROM passages WHERE commande=?', id).n, 0);
  assert.match((await patron.etat()).sms[0].texte, /erreur/);
  assert.equal((await chauffeur.agit('poser', { id, num: 'B-102' })).code, 200);
  const e = (await fil(patron)).find(x => x.quoi === 'Pose annulée'); assert.match(e.detail, /^Avant : B-101, notée le .*, reçue par Sam\.$/);
  assert.ok((await patron.appel('GET', '/api/fiche?type=benne&id=B-101')).evenements.some(x => x.quoi === 'Pose annulée'));
});

test('le numéro de benne et la date de pose se corrigent', async () => {
  const { patron, chauffeur, id, voit } = await monte();
  await chauffeur.agit('poser', { id, num: 'B-101', ou: { lat: 45.75, lon: 4.85, precision: 10 } });
  assert.match((await patron.agit('corriger', { id, num: 'B-201' })).erreur, /fait 10 m³/);
  assert.equal((await patron.agit('corriger', { id, num: 'b102', jourPose: jourDe(Date.now() - 12 * J) })).code, 200);
  const c = await voit(); assert.deepEqual([c.num, c.reste, c.total], ['B-102', -2, 310 + 16]);
  assert.equal(await benne(patron, 'B-101'), 'libre'); assert.equal(await benne(patron, 'B-102'), 'posee');
  assert.equal(jourDe(A.db.un('SELECT le FROM passages WHERE commande=?', id).le), jourDe(Date.now() - 12 * J));
  for (const j of [jourDe(Date.now() + J), '2026-02-31', '2020-01-01', 'hier']) assert.equal((await patron.agit('corriger', { id, jourPose: j })).code, 400, j);
  assert.equal((await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 })).code, 200);
  assert.equal((await patron.agit('corriger', { id, jourPose: jourDe(Date.now()) })).code, 409);
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-102' })).code, 200);
  assert.equal((await patron.agit('corriger', { id, adresse: 'Ailleurs' })).code, 409);
});

test('chacun ne corrige que sa part', async () => {
  const { chef, siege, chauffeur, camions, patron, id } = await monte();
  for (const v of [chef, siege, chauffeur]) { assert.equal((await v.agit('corriger', { id, adresse: 'X' })).code, 403); assert.equal((await v.agit('annulerPose', { id })).code, 403); }
  await chauffeur.agit('poser', { id, num: 'B-101' });
  assert.equal((await camions.agit('corriger', { id, adresse: 'X' })).code, 403); assert.equal((await camions.agit('corriger', { id, num: 'B-102', prix: 1 })).code, 403);
  assert.equal((await camions.agit('corriger', { id, num: 'B-102' })).code, 200);
  assert.equal((await (await A.entreprise('Autre')).agit('corriger', { id, adresse: 'X' })).code, 404);
  assert.match((await patron.agit('corriger', { id, vol: 10 })).erreur, /déjà posée/);
});

test('la taille corrigée respecte les bennes libres et le poids', async () => {
  const { patron, id } = await monte();
  assert.match((await patron.agit('corriger', { id, vol: 30 })).erreur, /Aucune benne de 30/);
  assert.match((await patron.agit('corriger', { id, vol: 15, dechet: 'gravats' })).erreur, /trop lourds/);
});

test('dans un échange, l’adresse suit et la taille de la vide peut changer', async () => {
  const { patron, chauffeur, id } = await monte();
  await chauffeur.agit('poser', { id, num: 'B-101' }); await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  const lie = (await patron.etat()).commandes.find(c => c.echangeDe === id);
  assert.equal((await patron.agit('corriger', { id: lie.id, vol: 10, adresse: '9 rue Neuve, 69000 Lyon' })).code, 200);
  assert.ok((await patron.etat()).commandes.every(c => c.adresse === '9 rue Neuve, 69000 Lyon'));
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-101', numVide: 'B-201' })).code, 200);
});

test('un bon corrigé garde les anciens poids, et rien ne s’efface', async () => {
  const { patron, chef, chauffeur, id, fil } = await monte();
  await chauffeur.agit('poser', { id, num: 'B-101' }); await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await chauffeur.agit('enlever', { id, num: 'B-101' });
  await patron.agit('peserPlein', { id, kg: 14000 }); await patron.agit('peserVide', { id, kg: 12000, constate: 'bois', bonEtat: true });
  await patron.agit('corrigerPesee', { id, plein: 14500, vide: 12000, constate: 'melange' });
  const L = (await fil(chef)).filter(e => /corrigé/.test(e.quoi)).map(e => e.quoi); assert.deepEqual(L, ['Poids plein corrigé', 'Déchet constaté corrigé']);
  assert.throws(() => A.db.fait('UPDATE corrections SET avant=1'), /ne se modifie pas/); assert.throws(() => A.db.fait('DELETE FROM corrections'), /ne s'efface pas/);
});

test('une commande confiée : l’adresse reste au premier loueur, la pose au confrère', async () => {
  const un = await A.entreprise('Un'), deux = await A.entreprise('Deux');
  await deux.agit('ajouterBennes', { num: 'D-1', vol: 8, nb: 2 }); await un.agit('relierConfrere', { code: (await deux.agit('codeConfrere')).codeLoueur });
  const { id: client } = await un.agit('ajouterClient', { nom: 'Client' }); await un.agit('commander', demande({ client, source: 'Téléphone' }));
  const [{ id }] = (await un.etat()).commandes;
  await un.agit('confier', { id, zone: '69000 Lyon', prix: 200 }); await un.agit('corriger', { id, adresse: '3 rue Neuve, 69000 Lyon' });
  assert.equal((await deux.etat()).besoins.length, 0);
  await un.agit('confier', { id, zone: '69000 Lyon', prix: 200 }); await deux.agit('prendre', { id: (await deux.etat()).besoins[0].id });
  assert.equal((await un.agit('corriger', { id, dechet: 'melange' })).code, 409); assert.equal((await un.agit('corriger', { id, prix: 400 })).code, 200);
  assert.equal((await deux.agit('corriger', { id, adresse: 'X' })).code, 403);
  await deux.agit('poser', { id, num: 'D-1' });
  assert.equal((await un.agit('annulerPose', { id })).code, 403); assert.equal((await deux.agit('corriger', { id, num: 'D-2' })).code, 200);
  const F = JSON.stringify((await deux.appel('GET', '/api/fiche?type=commande&id=' + id)).etapes); assert.ok(!/Prix corrigé|\b400\b/.test(F)); assert.match(F, /Numéro de benne corrigé/);
});

test('une commande en file d’attente se corrige, et reçoit la benne de sa nouvelle taille', async () => {
  const { patron, chef } = await monte(); await chef.agit('commander', demande({ vol: 10 }));
  const { ref, file } = await chef.agit('commander', demande({ vol: 10, fileMax: jourDe(Date.now() + 21 * J) })), lit = async () => (await patron.etat()).commandes.find(c => c.ref === ref);
  assert.equal(file, true); const { id } = await lit();
  assert.match((await patron.agit('corriger', { id, vol: 30 })).erreur, /aucune de 30/); assert.equal((await patron.agit('corriger', { id, vol: 8 })).code, 200);
  assert.deepEqual([(await lit()).statut, (await lit()).vol], ['acceptee', 8]);
});
