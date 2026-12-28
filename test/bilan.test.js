import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';
import { jourDe } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const an = jourDe(Date.now()).slice(0, 4), lit = (v, o = {}) => v.appel('GET', '/api/bilan?' + new URLSearchParams({ periode: an, ...o }));
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 9 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], client), chef = await A.invite(patron, ['chef'], client);
  const { id: exutoire } = await patron.agit('enregistrerExutoire', { nom: 'Site Exemple', adresse: '3 rue du Test', traitements: { bois: { code: 'R3' }, gravats: { code: 'D5' }, melange: { code: 'R12' } } });
  let n = 0;
  const vide = async (net, constate, depot, adresse = '1 rue du Test, 69000 Lyon') => {
    const num = 'B-' + ++n; await siege.agit('commander', demande({ dechet: constate, adresse })); const { id } = (await patron.etat()).commandes.find(c => ['attente', 'acceptee'].includes(c.statut)); await patron.agit('accepter', { id });
    for (const [a, d] of [['poser', { num }], ['demanderEnlevement', { jour: demain(), creneau: 1 }], ['enlever', { num }]]) assert.equal((await patron.agit(a, { id, ...d })).code, 200, a);
    if (depot) { await patron.agit('peserPlein', { id, kg: 12000 + net }); assert.equal((await patron.agit('peserVide', { id, kg: 12000, constate, bonEtat: true })).code, 200); }
    else assert.equal((await patron.agit('viderExutoire', { id, exutoire, plein: 12000 + net, vide: 12000, constate, bonEtat: true })).code, 200);
  };
  return { patron, siege, chef, client, exutoire, vide };
};

test('le bilan sépare ce qui est valorisé, éliminé et inconnu', async () => {
  const { patron, siege, client, vide } = await monte(); await vide(3000, 'bois'); await vide(1000, 'gravats'); await vide(2000, 'melange'); await vide(4000, 'bois', true, '9 rue Autre, 69000 Lyon');
  const B = await lit(siege), T = B.total;
  assert.deepEqual([T.bennes, T.kg, T.recyclage, T.elimination, T.inconnu, T.depot, T.calcul.kg], [4, 10000, 3000, 1000, 2000, 4000, 4000]);
  assert.deepEqual(B.lignes.map(l => [l.dechet, l.kg, l.recyclage, l.inconnu, l.depot]), [['gravats', 1000, 0, 0, 0], ['melange', 2000, 0, 2000, 0], ['bois', 7000, 3000, 0, 4000]]);
  const un = await lit(siege, { chantier: '9 rue Autre, 69000 Lyon' }); assert.deepEqual([un.total.kg, un.total.depot, un.chantiers.length], [4000, 4000, 2]);
  assert.deepEqual((await lit(patron, { client })).total, T); assert.equal((await lit(siege, { periode: '2001' })).total.kg, 0);
});

test('chacun ne lit que son bilan', async () => {
  const { patron, chef, siege, client, vide } = await monte(); await vide(1000, 'bois'); const autre = await A.entreprise('Autre');
  assert.equal((await lit(chef)).code, 403); assert.equal((await lit(autre, { client })).total.kg, 0); assert.equal((await lit(await A.entreprise('R', 'recyclerie'))).code, 403);
  assert.equal((await lit(siege)).clients, undefined); assert.equal((await lit(patron)).clients.length, 1); assert.equal((await lit(siege, { periode: 'x' })).code, 400);
});

test('ce qui quitte le dépôt va aux bennes arrivées les premières, sans compter un kilo deux fois', async () => {
  const { patron, siege, exutoire, vide } = await monte(), sort = async (dechet, kg, o) => assert.equal((await patron.agit('sortirMatiere', { dechet, kg, ...o })).code, 200);
  await vide(3000, 'bois', true, '1 rue A'); await vide(2000, 'bois', true, '2 rue B'); await vide(500, 'gravats', true, '1 rue A');
  await sort('bois', 3500, { exutoire }); await sort('bois', 300, { vers: 'Acheteur Exemple' });
  const lu = async chantier => { const { total: t } = await lit(siege, { chantier }); assert.equal(t.recyclage + t.inconnu + t.depot, t.kg); return [t.kg, t.recyclage, t.inconnu, t.depot]; };
  assert.deepEqual(await lu('1 rue A'), [3500, 3000, 0, 500], 'les gravats ne partent pas avec le bois'); assert.deepEqual(await lu('2 rue B'), [2000, 500, 300, 1200]);
  const { total } = await lit(siege); assert.deepEqual([total.recyclage, total.calcul.recyclage, total.calcul.kg], [3500, 3500, 5500]);
});

test('la matière achetée prend sa place dans la file, et une correction ne donne rien en trop', async () => {
  const { patron, siege, exutoire, vide } = await monte(), org = A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await patron.etat()).moi.id).organisation;
  await vide(1000, 'bois', true); await patron.agit('sortirMatiere', { dechet: 'bois', kg: 1000, exutoire }); await vide(2000, 'bois', true, '2 rue B');
  A.db.fait("UPDATE commandes SET net=400 WHERE net=1000 AND prestataire=?", org); const { total: t } = await lit(siege); assert.deepEqual([t.kg, t.recyclage, t.depot], [2400, 400, 2000], 'un départ ne sert pas une benne arrivée après lui');
});
