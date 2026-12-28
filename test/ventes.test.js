import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance } from './outils.js';
import { annoncesDe, cessionDe, chargeVentes, etape, rang } from '../src/ventes.js';
import { jourDe } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const ilYA = n => jourDe(Date.now() - n * 864e5);
const an = (n, o = {}) => ({ ref: 'bodacc:' + n, loueur: null, sorte: 'redressement', siren: '00000000' + n, nom: 'TEST ' + n, activite: '38.11Z', ville: 'Lyon', lat: 45.75, lon: 4.85, publie: ilYA(10), jugement: null, tribunal: 'Tribunal', prix: null, url: null, ...o });
const voit = (v, q = '') => v.appel('GET', '/api/ventes?' + q), refs = W => W.ventes.map(a => a.ref);
const loueur = async nom => { const v = await A.entreprise(nom); await v.agit('placerDepot', { adresse: '1 rue du Dépôt, 69200 Vénissieux' }); return v; };
const LISTE = [an(1), an(2, { sorte: 'liquidation', publie: ilYA(100) }), an(3, { ville: 'Marseille', lat: 43.3, lon: 5.4 })];

test('la liste suit la distance et met la plus intéressante en premier', async () => {
  chargeVentes(A.db, { annonces: LISTE, cessions: [] });
  const v = await loueur('Zone'), W = await voit(v);
  assert.deepEqual(refs(W), ['bodacc:1', 'bodacc:2']); assert.ok(W.ventes[0].raisons.length && !('loueur' in W.ventes[0]));
  assert.deepEqual(refs(await voit(v, 'rayon=0')).sort(), ['bodacc:1', 'bodacc:2', 'bodacc:3']);
  assert.equal((await voit(await A.entreprise('Sans dépôt'))).ventes.length, 3);
  assert.ok(rang(LISTE[0], 5, jourDe(Date.now())).points > rang(LISTE[1], 5, jourDe(Date.now())).points);
});

test('une vente ajoutée et le suivi ne sont vus que de ce loueur', async () => {
  const a = await loueur('Acheteur'), b = await loueur('Voisin'), { id: client } = await a.agit('ajouterClient', { nom: 'Client' });
  const { ref } = await a.agit('ajouterVente', { nom: 'Terrain secret', lieu: '38200 Vienne', prix: 90000, url: 'https://exemple.fr/a' });
  await a.agit('suivreVente', { ref: 'bodacc:1', statut: 'suivie', note: 'Note secrète' });
  const W = await voit(a); assert.equal(W.ventes[0].ref, ref); assert.equal(W.ventes[0].mienne, true); assert.deepEqual(refs(await voit(a, 'vue=suivies')), ['bodacc:1']);
  for (const q of ['rayon=0', 'vue=suivies', 'vue=ecartees']) assert.ok(!/secr/i.test(JSON.stringify(await voit(b, q))));
  for (const [t, d] of [['suivreVente', { ref, statut: 'suivie' }], ['effacerVente', { ref }], ['effacerVente', { ref: 'bodacc:1' }]]) assert.equal((await b.agit(t, d)).code, 404);
  for (const p of [[['chantiers']], [['chauffeur']], [['siege'], client]]) { const v = await A.invite(a, ...p); assert.equal((await voit(v)).code, 403); assert.equal((await v.agit('ajouterVente', { nom: 'x', lieu: '69003 Lyon' })).code, 403); }
  assert.equal((await voit(A.visiteur())).code, 401); assert.equal((await voit(await A.invite(a, ['finances']))).code, 200);
  await a.agit('effacerVente', { ref }); assert.ok(!refs(await voit(a)).includes(ref));
});

test('un ajout illisible est refusé', async () => {
  const v = await loueur('Ajout'), ok = { nom: 'Site', lieu: '69003 Lyon' };
  for (const o of [{ nom: '' }, { lieu: 'Nulle part' }, { siren: '123456789' }, { prix: -1 }, { prix: 'abc' }, { url: 'javascript:alert(1)' }]) assert.equal((await v.agit('ajouterVente', { ...ok, ...o })).code, 400, JSON.stringify(o));
});

test('recharger garde le suivi, même quand une annonce plus récente remplace l’ancienne', async () => {
  const v = await loueur('Recharge'); chargeVentes(A.db, { annonces: LISTE, cessions: [] });
  const { ref } = await v.agit('ajouterVente', { nom: 'Mon site', lieu: '69003 Lyon' });
  await v.agit('suivreVente', { ref: 'bodacc:1', statut: 'suivie', note: 'À garder' });
  chargeVentes(A.db, { annonces: [an(9, { siren: '000000001', sorte: 'liquidation' })], cessions: [] }, Date.now() + 5);
  const [s] = (await voit(v, 'vue=suivies')).ventes; assert.deepEqual([s.ref, s.note, s.sorte], ['bodacc:9', 'À garder', 'liquidation']);
  assert.deepEqual(refs(await voit(v, 'rayon=0')), [ref]); assert.throws(() => chargeVentes(A.db, { annonces: [] }));
});

test('les annonces : une ligne par entreprise, dans son état le plus récent', () => {
  const E = new Map(['111111111', '222222222'].map(s => [s, { nom: 'N' + s, activite: '38.21Z', ville: 'Lyon', lat: 1, lon: 2 }]));
  const x = (id, siren, dateparution, nature) => ({ id, registre: ['111 111 111', siren].slice(1), dateparution, tribunal: 'T', jugement: JSON.stringify({ famille: 'Jugement', nature, date: dateparution }), url_complete: 'https://www.bodacc.fr/x' });
  const L = annoncesDe([x('b', '111111111', '2026-05-01', 'Jugement de conversion en liquidation judiciaire'), x('a', '111 111 111', '2026-01-01', 'Jugement d’ouverture d’une procédure de redressement judiciaire'), x('c', '222222222', '2026-01-01', 'Jugement d’ouverture de liquidation judiciaire'), x('d', '222222222', '2026-06-01', 'Jugement de clôture pour insuffisance d’actif'), x('e', '333333333', '2026-01-01', 'Jugement d’ouverture de liquidation judiciaire'), { id: 'f', registre: null, jugement: '{' }], E);
  assert.deepEqual(L.map(a => [a.ref, a.sorte, a.nom]), [['bodacc:b', 'liquidation', 'N111111111']]);
  // Intitulés relevés dans les annonces publiées
  for (const [n, e] of [['Jugement arrêtant le plan de redressement', { fini: true }], ['Jugement mettant fin à la procédure de redressement judiciaire', { fini: true }], ['Jugement prononçant la résolution du plan de redressement et la liquidation judiciaire', { sorte: 'liquidation' }], ['Liste des créances nées après le jugement d’ouverture d’une procédure de liquidation judiciaire', null], ['Jugement arrêtant un plan de cession', { fini: true }]]) assert.deepEqual(etape(n), e, n);
  assert.equal(annoncesDe([x('a', '111111111', '2026-01-01', 'Jugement d’ouverture de liquidation judiciaire'), { ...x('b', '111111111', '2026-02-01', ''), typeavis: 'annulation' }], E).length, 0);
  assert.equal(etape('Dépôt de l’état des créances'), null);
});

test('les prix passés : seulement le même métier, sans nom ni SIREN', () => {
  const x = (activite, o = {}) => cessionDe({ id: 'A1', date: '2026-01-01', activite, ville: 'Lyon', departement: 'Rhône', prix_eur: '50000', siren: '111111111', url_bodacc: 'https://www.bodacc.fr/a', ...o });
  assert.ok(x('Collecte des déchets non dangereux')); assert.ok(x('récupération de produits divers, location de bennes')); assert.ok(!JSON.stringify(x('ferrailleur')).includes('111111111'));
  for (const a of ['bijouterie, achat de métaux précieux', 'épicerie zéro déchet', 'entretien de jardins et enlèvement des déchets']) assert.equal(x(a), null, a);
  assert.equal(x('ferrailleur', { prix_eur: '1' }), null);
});
