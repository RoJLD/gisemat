import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';
import { ecritEtiquette, litEtiquette } from '../public/etiquette.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 2 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Secret' }), siege = await A.invite(patron, ['siege'], client), chef = await A.invite(patron, ['chef'], client), chauffeur = await A.invite(patron, ['chauffeur']);
  await chef.agit('commander', demande()); const [{ id }] = (await patron.etat()).commandes; await chauffeur.agit('poser', { id, num: 'B-1' });
  const [b1, b2] = (await patron.etat()).bennes, scan = (o = {}, v = A.visiteur()) => v.post('/api/benne', { jeton: b1.jeton, ...o });
  return { patron, siege, chef, chauffeur, id, b1, b2, scan, voit: async v => (await v.etat()).commandes.find(c => c.id === id) };
};

test('une étiquette se lit sans réseau, même les anciennes', () => {
  const b = { num: 'B 1/é', jeton: 'a'.repeat(24) };
  assert.deepEqual(litEtiquette(ecritEtiquette('https://exemple.test', b)), b); assert.deepEqual(litEtiquette('UW:B-101'), { num: 'B-101', jeton: null });
  for (const s of ['https://exemple.test/', 'https://exemple.test/benne#abc.B-1', `https://exemple.test/benne#${b.jeton}.%`, 'bonjour', undefined]) assert.equal(litEtiquette(s), null);
});

test('un passant signale la benne, et rien n’est enlevé avant l’accord du chef', async () => {
  const { patron, chef, chauffeur, id, scan, voit } = await monte(), r = await scan({ nom: 'Un voisin', note: 'Elle déborde' });
  assert.deepEqual(r, { code: 200, num: 'B-1' }, 'ni client, ni adresse, ni loueur');
  for (const v of [patron, chef]) { const c = await voit(v); assert.equal(c.statut, 'posee'); assert.deepEqual([c.signalee.nom, c.signalee.note], ['Un voisin', 'Elle déborde']); }
  assert.ok(!JSON.stringify(await chauffeur.etat()).includes('Un voisin'));
  await scan({ nom: 'Un autre' }); assert.equal(A.db.un('SELECT count(*) AS n FROM signalements WHERE commande=?', id).n, 1, 'un seul signalement ouvert');
  assert.equal((await chef.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 })).code, 200);
  assert.equal((await voit(chef)).signalee, undefined); assert.equal(A.db.un('SELECT etat FROM signalements WHERE commande=?', id).etat, 'vu');
});

test('la page publique répond pareil au dépôt, et refuse un code inventé', async () => {
  const { patron, b1, b2, scan } = await monte(); assert.match(b1.jeton, /^[0-9a-f]{24}$/); assert.notEqual(b1.jeton, b2.jeton);
  assert.deepEqual(await scan({ jeton: b2.jeton }), { code: 200, num: b2.num });
  const [s] = (await patron.etat()).signalees; assert.equal(s.num, b2.num);
  for (const jeton of ['0'.repeat(24), 'x', null, 12, { a: 1 }]) assert.equal((await scan({ jeton })).code, 404);
  const autre = await A.entreprise('Autre'); assert.equal((await autre.agit('ecarterSignalement', { signalement: s.id })).code, 409);
  await patron.agit('ecarterSignalement', { signalement: s.id }); assert.equal((await patron.etat()).signalees.length, 0);
});

test('les abus sont limités', async () => {
  const { patron, chef, id, scan } = await monte();
  for (let i = 0; i < 3; i++) { assert.equal((await scan({ note: 'x'.repeat(900) })).code, 200); assert.equal((await chef.agit('ecarterSignalement', { id })).code, 200); }
  assert.equal(A.db.un('SELECT max(length(note)) AS n FROM signalements WHERE commande=?', id).n, 200);
  assert.equal((await scan()).code, 429, 'trois fois par jour et par benne'); assert.equal((await patron.agit('ecarterSignalement', { id })).code, 409);
  const v = A.visiteur(); let codes = []; for (let i = 0; i < 21; i++) codes.push((await v.post('/api/benne', { jeton: 'f'.repeat(24) })).code); assert.deepEqual([codes[19], codes[20]], [404, 429]);
});

test('un confrère sait que sa benne est signalée pleine, mais ne lit pas ce que le passant a écrit', async () => {
  const { id, scan } = await monte(), confrere = await A.entreprise('Confrère'), org = A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await confrere.etat()).moi.id).organisation;
  await scan({ nom: 'Chef de BTP Secret' }); A.db.fait('UPDATE commandes SET confieA=? WHERE id=?', org, id); A.db.fait("INSERT INTO besoins (id, commande, zone, prix, statut, cree) VALUES ('b-test', ?, 'Lyon', 1, 'pris', 1)", id);
  assert.ok(!JSON.stringify(await confrere.etat()).includes('Secret')); assert.equal((await confrere.agit('ecarterSignalement', { id })).code, 403);
});

test('une pose annulée emporte son signalement, et les anciens s’effacent', async () => {
  const { patron, chauffeur, id, scan, voit } = await monte(); await scan(); await patron.agit('annulerPose', { id }); await chauffeur.agit('poser', { id, num: 'B-1' }); assert.equal((await voit(patron)).signalee, undefined);
  A.db.fait('UPDATE signalements SET le=1 WHERE commande=?', id); const { creeSignalements } = await import('../src/signalements.js'); creeSignalements(A.db, () => {}).purge(); assert.equal(A.db.un('SELECT count(*) AS n FROM signalements WHERE commande=?', id).n, 0);
});

test('la page de l’étiquette s’ouvre sans compte', async () => { const r = await fetch(A.url + '/benne'); assert.equal(r.status, 200); assert.match(await r.text(), /benne\.js/); });

test('corriger le numéro de la benne laisse le signalement à la benne scannée', async () => {
  const { patron, id, scan, voit } = await monte(); await scan({ nom: 'Un voisin' }); assert.equal((await patron.agit('corriger', { id, num: 'B-2' })).code, 200);
  assert.equal((await voit(patron)).signalee, undefined); assert.deepEqual((await patron.etat()).signalees.map(s => s.num), ['B-1']);
});

test('une étiquette refaite coupe l’ancienne et remet le compte à zéro', async () => {
  const { patron, chef, chauffeur, id, b1, scan, voit } = await monte();
  for (let i = 0; i < 3; i++) { await scan(); await chef.agit('ecarterSignalement', { id }); }
  assert.equal((await chauffeur.agit('renouvelerEtiquette', { num: 'B-1' })).code, 403); assert.equal((await patron.agit('renouvelerEtiquette', { num: 'B-1' })).code, 200);
  assert.equal((await scan()).code, 404); const { jeton } = (await patron.etat()).bennes.find(b => b.num === 'B-1'); assert.match(jeton, /^[0-9a-f]{24}$/); assert.notEqual(jeton, b1.jeton);
  assert.equal((await scan({ jeton, note: 'Ple\u202eine\u200b, vraiment\u0007' })).code, 200); assert.equal((await voit(patron)).signalee.note, 'Pleine, vraiment');
});
