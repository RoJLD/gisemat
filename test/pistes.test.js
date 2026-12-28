import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, MDP } from './outils.js';
import { chargeChantiers, rang } from '../src/pistes.js';
import { jourDe } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const ilYA = n => jourDe(Date.now() - n * 864e5);
const permis = (id, o = {}) => ({ entity_id: 'test:' + id, kind: 'demolition', owner: 'MAITRE ' + id, siren: '00000000' + id, address: '1 RUE DU TEST', postcode: '69003', town: 'LYON', granted: ilYA(30), begun: null, size: null, ...o });
const LISTE = [permis(1), permis(2, { siren: '000000001', owner: 'MAITRE 1', kind: 'housing', size: 60, postcode: '69100', town: 'VILLEURBANNE' }), permis(3, { kind: 'premises', size: 2000, granted: ilYA(300) }), permis(4, { postcode: '13001', town: 'MARSEILLE' })];
const voit = async (v, vue = 'contacter') => v.appel('GET', '/api/pistes?vue=' + vue), refs = P => P.pistes.map(c => c.ref);
const loueur = async nom => { const v = await A.entreprise(nom); await v.agit('placerDepot', { adresse: '1 rue du Dépôt, 69200 Vénissieux' }); return v; };

test('seuls le patron et le suivi des chantiers d’un loueur voient les pistes', async () => {
  chargeChantiers(A.db, LISTE);
  const patron = await loueur('Droits'), { id: client } = await patron.agit('ajouterClient', { nom: 'Client' });
  const op = A.visiteur(); A.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Op', email: 'op@exemple.fr', profils: '[]', cree: 1 });
  await op.post('/api/lien/utiliser', { jeton: A.comptes.creeLien('op').split('/').at(-1), mdp: MDP });
  const recyclerie = A.visiteur(); await recyclerie.post('/api/inscription', { role: 'recyclerie', entreprise: 'R', nom: 'R', email: 'r@exemple.fr', mdp: MDP });
  const interdits = [op, recyclerie, ...await Promise.all([[['chauffeur']], [['finances']], [['camions']], [['siege'], client], [['chef'], client]].map(a => A.invite(patron, ...a)))];
  for (const v of interdits) {
    assert.equal((await voit(v)).code, 403);
    for (const [t, d] of [['reglerPistes', { rayon: 10, types: ['locaux'] }], ['suivrePiste', { ref: 'test:1', statut: 'contactee' }], ['refusPiste', { ref: 'test:1' }], ['leverRefus', { siren: '000000001' }]]) assert.equal((await v.agit(t, d)).code, 403, t);
  }
  assert.equal((await voit(A.visiteur())).code, 401);
  assert.equal((await voit(await A.invite(patron, ['chantiers']))).code, 200); assert.equal((await voit(patron)).code, 200);
});

test('la zone et les types choisis limitent la liste, la plus intéressante en premier', async () => {
  chargeChantiers(A.db, LISTE);
  const sansDepot = await voit(await A.entreprise('Sans dépôt')); assert.equal(sansDepot.depot, null); assert.equal(sansDepot.pistes.length, 0);
  const v = await loueur('Zone'), P = await voit(v);
  assert.deepEqual(refs(P), ['test:1', 'test:2', 'test:3']); assert.equal(P.nombres.contacter, 3);
  assert.ok(P.pistes[0].raisons.length && P.pistes[0].distance < 15);
  await v.agit('reglerPistes', { rayon: 30, types: ['locaux'] }); assert.deepEqual(refs(await voit(v)), ['test:3']);
  assert.equal((await v.agit('reglerPistes', { rayon: 30, types: [] })).code, 400); assert.equal((await v.agit('reglerPistes', { rayon: 5000, types: ['locaux'] })).code, 400);
});

test('le rang additionne des raisons lisibles', () => {
  const r = rang({ type: 'logements', taille: 60, accorde: '2026-01-01', commence: '2026-06-01' }, 5, '2026-06-15');
  assert.equal(r.points, 65); assert.equal(r.raisons.length, 3);
  assert.deepEqual(rang({ type: 'locaux', taille: 100, accorde: '2025-01-01', commence: null }, 80, '2026-06-15'), { points: 0, raisons: [] });
});

test('le suivi, les notes et les refus d’un loueur restent chez lui', async () => {
  chargeChantiers(A.db, LISTE);
  const a = await loueur('Loueur A'), b = await loueur('Loueur B');
  await a.agit('suivrePiste', { ref: 'test:3', statut: 'contactee', note: 'Note secrète' }); await a.agit('refusPiste', { ref: 'test:1' });
  assert.deepEqual(refs(await voit(a)), []); assert.equal((await voit(a, 'contactees')).pistes[0].note, 'Note secrète');
  for (const vue of ['contacter', 'contactees', 'ecartees']) { const P = await voit(b, vue); assert.ok(!JSON.stringify(P).includes('Note secrète')); assert.deepEqual([P.nombres, P.refus], [{ contacter: 3, contactees: 0, ecartees: 0 }, []]); }
  assert.equal((await b.agit('leverRefus', { siren: '000000001' })).code, 404);
});

test('un refus vaut pour tous les chantiers de l’entreprise et survit aux nouvelles listes', async () => {
  chargeChantiers(A.db, LISTE);
  const v = await loueur('Refus'); await v.agit('suivrePiste', { ref: 'test:2', statut: 'contactee', note: 'À effacer' });
  await v.agit('refusPiste', { ref: 'test:1' });
  assert.equal(A.db.un("SELECT count(*) AS n FROM pistes WHERE note='À effacer'").n, 0);
  chargeChantiers(A.db, [...LISTE, permis(5, { siren: '000000001', owner: 'MAITRE 1' })], Date.now() + 1);
  assert.deepEqual(refs(await voit(v)), ['test:3']); assert.equal((await voit(v, 'ecartees')).refus[0].nom, 'MAITRE 1');
  assert.equal((await v.agit('suivrePiste', { ref: 'test:5', statut: 'contactee' })).code, 409);
  await v.agit('leverRefus', { siren: '000000001' }); assert.equal((await voit(v)).nombres.contacter, 4);
});

test('sans intérêt écarte un seul chantier, et il peut revenir', async () => {
  chargeChantiers(A.db, LISTE); const v = await loueur('Tri');
  await v.agit('suivrePiste', { ref: 'test:1', statut: 'sans_interet' });
  assert.deepEqual(refs(await voit(v)), ['test:2', 'test:3']); assert.deepEqual(refs(await voit(v, 'ecartees')), ['test:1']);
  await v.agit('suivrePiste', { ref: 'test:1', statut: 'contacter' }); assert.equal((await voit(v)).nombres.contacter, 3);
});

test('la liste : accents réparés, lignes inutilisables ignorées, chantiers suivis gardés', async () => {
  const B = await lance(), v = await B.entreprise(); await v.agit('placerDepot', { adresse: '69200 Vénissieux' });
  const r = chargeChantiers(B.db, [permis(1, { town: 'V\u00c3\u0089NISSIEUX', postcode: '69200', owner: 'SOCI\u00c3\u0089T\u00c3\u0089 TEST' }), permis(2), permis(3, { siren: '' }), permis(4, { kind: 'autre' }), permis(5, { granted: 'hier' }), null], 1);
  assert.deepEqual(r, { charges: 2, ignores: 4 });
  const [c] = (await voit(v)).pistes; assert.deepEqual([c.nom, c.ville, c.distance], ['SOCIÉTÉ TEST', 'Vénissieux', 0]);
  await v.agit('suivrePiste', { ref: 'test:1', statut: 'contactee' });
  chargeChantiers(B.db, [permis(6)], 2);
  assert.deepEqual(refs(await voit(v)), ['test:6']); assert.deepEqual(refs(await voit(v, 'contactees')), ['test:1']);
  assert.throws(() => chargeChantiers(B.db, []), /reste comme avant/); assert.throws(() => chargeChantiers(B.db, undefined)); assert.equal((await voit(v)).total, 2);
  await B.ferme();
});
