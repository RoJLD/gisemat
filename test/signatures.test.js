import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as attends } from 'node:timers/promises';
import { lance, demande, demain } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());

const TRAITS = [[10, 10, 50, 60, 90, 20, 130, 70], [300, 200, 320, 210]], signature = { nom: 'Sam Test', traits: TRAITS };
const lit = (v, commande, moment = 'Pose') => v.appel('GET', '/api/signature?' + new URLSearchParams({ commande, moment }));
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 3 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP' }), chef = await A.invite(patron, ['chef'], client), autreChef = await A.invite(patron, ['chef'], client);
  const chauffeur = await A.invite(patron, ['chauffeur']), peseur = await A.invite(patron, ['peseur']);
  await chef.agit('commander', demande());
  return { patron, chef, autreChef, chauffeur, peseur, id: (await chef.etat()).commandes[0].id };
};

test('la signature de la pose se lit chez ceux qui suivent la commande', async () => {
  const { patron, chef, autreChef, chauffeur, peseur, id } = await monte();
  assert.equal((await chauffeur.agit('poser', { id, num: 'B-1', signature })).code, 200);
  const [c] = (await chef.etat()).commandes; assert.equal(c.receptionne, 'Sam Test');
  assert.deepEqual(c.signatures.map(s => [s.moment, s.nom]), [['Pose', 'Sam Test']]); assert.ok(!JSON.stringify(c).includes('traits'), 'le tracé se lit à part');
  for (const v of [patron, chef]) assert.deepEqual((await lit(v, id)).traits, TRAITS);
  for (const v of [autreChef, peseur, await A.entreprise('Autre')]) assert.equal((await lit(v, id)).code, 404);
  assert.equal((await lit(A.visiteur(), id)).code, 401); assert.equal((await lit(patron, id, 'Enlèvement')).code, 404);
  assert.ok(!('par' in await lit(chef, id)), 'le client ne reçoit pas le nom du chauffeur');
});

test('une signature illisible ne pose rien, une absence est notée', async () => {
  const { patron, chauffeur, id } = await monte();
  for (const s of [{ nom: 'Sam', traits: [] }, { nom: 'Sam', traits: [[1, 1]] }, { nom: '', traits: TRAITS }, { nom: 'Sam', traits: [[1, 1, 2, 2, 3]] }, { nom: 'Sam', traits: [[0, 0, 1, 1, 2, 2, 3, 3, 601, 4]] }, { nom: 'Sam', traits: [['<b>', 1, 2, 3, 4, 5, 6, 7, 8, 9]] }, { nom: 'Sam', traits: [Array(8002).fill(1)] }, 'x', { nom: 'Sam', traits: 'x' }])
    assert.equal((await chauffeur.agit('poser', { id, num: 'B-1', signature: s })).code, 400, JSON.stringify(s).slice(0, 60));
  assert.equal((await patron.etat()).commandes[0].statut, 'acceptee');
  await chauffeur.agit('poser', { id, num: 'B-1', sansSignature: true });
  const { etapes } = await patron.appel('GET', `/api/fiche?type=commande&id=${id}`);
  assert.ok(etapes.some(e => e.quoi === 'Pose sans signature'));
});

test('un échange se signe une fois pour les deux bennes', async () => {
  const { patron, chef, chauffeur, id } = await monte(); await chauffeur.agit('poser', { id, num: 'B-1' });
  await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  assert.equal((await chauffeur.agit('enlever', { id, num: 'B-1', numVide: 'B-2', signature })).code, 200);
  const C = (await patron.etat()).commandes, neuve = C.find(c => c.echangeDe === id);
  assert.deepEqual(C.find(c => c.id === id).signatures.map(s => s.moment), ['Enlèvement']); assert.deepEqual(neuve.signatures.map(s => s.moment), ['Pose']); assert.equal(neuve.receptionne, 'Sam Test');
});

test('une pose annulée puis refaite garde les deux signatures, et montre la dernière', async () => {
  const { patron, chauffeur, id } = await monte(), noms = async () => (await patron.etat()).commandes[0].signatures.map(s => s.nom);
  // La signature et l'annulation se comparent à la milliseconde.
  const annule = async () => { await attends(5); assert.equal((await patron.agit('annulerPose', { id })).code, 200); await attends(5); };
  await chauffeur.agit('poser', { id, num: 'B-1', signature }); await annule();
  assert.deepEqual(await noms(), []); assert.equal((await lit(patron, id)).code, 404);
  assert.equal((await chauffeur.agit('poser', { id, num: 'B-1', signature: { ...signature, nom: 'Autre Test' } })).code, 200);
  assert.deepEqual(await noms(), ['Autre Test']); assert.equal((await lit(patron, id)).nom, 'Autre Test');
  await annule(); await chauffeur.agit('poser', { id, num: 'B-2', sansSignature: true });
  assert.deepEqual(await noms(), [], 'une pose refaite sans signature n’emprunte pas l’ancienne');
  assert.equal(A.db.tous('SELECT 1 FROM signatures WHERE commande=?', id).length, 2);
});

test('corriger un numéro de benne mal tapé garde la signature', async () => {
  const { patron, chauffeur, id } = await monte(); await chauffeur.agit('poser', { id, num: 'B-1', signature });
  assert.equal((await patron.agit('corriger', { id, num: 'B-2' })).code, 200);
  assert.equal((await lit(patron, id)).nom, 'Sam Test');
});

test('une signature est effacée un an après la fin, sauf si un problème reste ouvert', async () => {
  const un = await monte(), deux = await monte();
  for (const x of [un, deux]) await x.chauffeur.agit('poser', { id: x.id, num: 'B-1', signature });
  await deux.chauffeur.agit('signaler', { id: deux.id, type: 'Benne abîmée' });
  A.positions.purge(Date.now() + 800 * 864e5); assert.equal((await lit(un.patron, un.id)).code, 200, 'la commande n’est pas finie');
  A.db.fait("UPDATE commandes SET statut='terminee', closLe=1");
  A.positions.purge(); assert.equal(A.db.tous('SELECT commande FROM signatures').map(s => s.commande).includes(un.id), false);
  assert.equal(A.db.tous('SELECT 1 FROM signatures WHERE commande=?', deux.id).length, 1);
});
