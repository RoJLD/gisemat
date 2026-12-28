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
  return { patron, siege, chef, client, vide };
};

test('le bilan sépare ce qui est valorisé, éliminé et inconnu', async () => {
  const { patron, siege, client, vide } = await monte(); await vide(3000, 'bois'); await vide(1000, 'gravats'); await vide(2000, 'melange'); await vide(4000, 'bois', true, '9 rue Autre, 69000 Lyon');
  const B = await lit(siege), T = B.total;
  assert.deepEqual([T.bennes, T.kg, T.recyclage, T.elimination, T.inconnu], [4, 10000, 3000, 1000, 6000]); assert.deepEqual(B.manques, { depot: 1, site: 1 });
  assert.deepEqual(B.lignes.map(l => [l.dechet, l.kg, l.recyclage, l.inconnu]), [['gravats', 1000, 0, 0], ['melange', 2000, 0, 2000], ['bois', 7000, 3000, 4000]]);
  const un = await lit(siege, { chantier: '9 rue Autre, 69000 Lyon' }); assert.deepEqual([un.total.kg, un.total.inconnu, un.chantiers.length], [4000, 4000, 2]);
  assert.deepEqual((await lit(patron, { client })).total, T); assert.equal((await lit(siege, { periode: '2001' })).total.kg, 0);
});

test('chacun ne lit que son bilan', async () => {
  const { patron, chef, siege, client, vide } = await monte(); await vide(1000, 'bois'); const autre = await A.entreprise('Autre');
  assert.equal((await lit(chef)).code, 403); assert.equal((await lit(autre, { client })).total.kg, 0); assert.equal((await lit(await A.entreprise('R', 'recyclerie'))).code, 403);
  assert.equal((await lit(siege)).clients, undefined); assert.equal((await lit(patron)).clients.length, 1); assert.equal((await lit(siege, { periode: 'x' })).code, 400);
});
