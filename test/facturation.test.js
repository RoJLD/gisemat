import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, MDP } from './outils.js';
import { facturation } from '../src/facturation.js';
import { jourDe } from '../src/metier.js';

let A, op;
before(async () => { A = await lance(); op = await operateur(A); });
after(() => A.ferme());

const operateur = async S => {
  const v = S.visiteur();
  S.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Opérateur', email: 'op@exemple.fr', profils: '[]', cree: Date.now() });
  await v.post('/api/lien/utiliser', { jeton: S.comptes.creeLien('op').split('/').at(-1), mdp: MDP });
  return v;
};
const ok = r => { assert.equal(r.code, 200, r.erreur); return r; };
const lit = (v, mois = '') => v.appel('GET', '/api/facturation?mois=' + mois);
const moisDe = t => jourDe(t).slice(0, 7), actuel = moisDe(Date.now());
const suivant = (mois, n) => { const [a, m] = mois.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n)).toISOString().slice(0, 7); };
const idDe = async (S, v) => S.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await v.etat()).moi.id).organisation;

/** Une commande confiée, faite et pesée. */
const confiee = async (S, prix = 200) => {
  const un = await S.entreprise('Loueur Un'), deux = await S.entreprise('Loueur Deux');
  await deux.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 2 });
  ok(await un.agit('relierConfrere', { code: (await deux.agit('codeConfrere')).codeLoueur }));
  const { id: client } = await un.agit('ajouterClient', { nom: 'Client Secret' }), siege = await S.invite(un, ['siege'], client);
  ok(await siege.agit('commander', demande({ adresse: '1 rue Cachée, 69003 Lyon' })));
  const [{ id, ref }] = (await un.etat()).commandes;
  ok(await un.agit('confier', { id, zone: '69003 Lyon', prix })); ok(await deux.agit('prendre', { id: (await deux.etat()).besoins[0].id }));
  ok(await deux.agit('poser', { id, num: 'B-1' })); ok(await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 })); ok(await deux.agit('enlever', { id, num: 'B-1' }));
  ok(await deux.agit('peserPlein', { id, kg: 14000 })); ok(await deux.agit('peserVide', { id, kg: 13000, constate: 'bois', bonEtat: true }));
  return { un, deux, siege, id, ref };
};

test('sans prix fixé, rien n’est compté et aucun abonnement ne démarre', async () => {
  const { deux } = await confiee(A), r = await lit(deux);
  assert.deepEqual([r.lignes, r.total.ht, r.abonnement], [[], 0, null]);
  assert.deepEqual([(await lit(op)).tarifs, (await lit(op)).taux], [null, null]);
  assert.match((await op.agit('abonner', { id: await idDe(A, deux), depuis: actuel })).erreur, /prix/);
});

test('chaque rôle ne voit que ce qui le concerne', async () => {
  ok(await op.agit('fixerCommissionConfreres', { taux: 7.5 }));
  const { un, deux, siege, ref } = await confiee(A), inconnu = await A.entreprise('Inconnu');
  const [a, b, c] = [await lit(un), await lit(deux), await lit(inconnu)];
  assert.deepEqual([b.lignes.map(l => [l.ref, l.centimes]), b.total], [[[ref, 1500]], { ht: 1500, tva: 300, ttc: 1800 }], 'celui qui prend la commande paie');
  assert.deepEqual([b.recevoir.map(x => [x.ref, x.autre, x.prix]), b.payer], [[[ref, 'Loueur Un', 200]], []]);
  assert.deepEqual([a.total.ht, a.payer.map(x => [x.autre, x.prix]), a.recevoir], [0, [['Loueur Deux', 200]], []]);
  assert.deepEqual([c.lignes, c.recevoir, c.payer], [[], [], []]);
  for (const v of [b, await lit(op)]) for (const x of ['Client Secret', 'rue Cachée', '06 12']) assert.ok(!JSON.stringify(v).includes(x), x);
  const voit = { finances: 200, patron: 200, chauffeur: 403, peseur: 403, camions: 403, exploitation: 403, chantiers: 403, matiere: 403 };
  for (const [p, code] of Object.entries(voit)) assert.equal((await lit(await A.invite(deux, [p]))).code, code, p);
  assert.equal((await lit(siege)).code, 403); assert.equal((await lit(A.visiteur())).code, 401);
  assert.equal((await lit(await A.entreprise('Recyclerie', 'recyclerie'))).code, 403);
  const id = await idDe(A, deux);
  for (const [t, d] of [['fixerAbonnement', { petit: 1, grand: 1, seuil: 1 }], ['abonner', { id, depuis: actuel }], ['arreterAbonnement', { id }], ['preparerMois', { mois: actuel }]]) for (const v of [deux, siege]) assert.equal((await v.agit(t, d)).code, 403, t);
});

test('l’identité de facturation est contrôlée, et vue du loueur et de la plateforme seulement', async () => {
  const v = await A.entreprise('Loueur Identité'), autre = await A.entreprise('Autre'), bon = { raison: 'Société Fictive', siren: '000 000 000', adresse: '1 rue du Siège', tva: '' };
  for (const x of [{ siren: '123456789' }, { siren: '12' }, { tva: 'FR00111111111' }, { raison: '' }]) assert.equal((await v.agit('noterFacturation', { ...bon, ...x })).code, 400, JSON.stringify(x));
  ok(await v.agit('noterFacturation', bon));
  assert.equal((await lit(v)).identite.siren, '000000000');
  assert.ok((await lit(op)).loueurs.some(l => l.identite?.raison === 'Société Fictive')); assert.ok(!JSON.stringify(await lit(autre)).includes('Société Fictive'));
  assert.equal((await (await A.invite(v, ['chantiers'])).agit('noterFacturation', bon)).code, 403);
});

test('abonnement : prix selon le parc, mois entier, arrêt à la fin du mois', async () => {
  const S = await lance(), o = await operateur(S), v = await S.entreprise('Abonné'), id = await idDe(S, v);
  await v.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 3 });
  assert.equal((await o.agit('fixerAbonnement', { petit: -1, grand: 80, seuil: 3 })).code, 400);
  ok(await o.agit('fixerAbonnement', { petit: 40, grand: 80, seuil: 3 }));
  assert.equal((await o.agit('abonner', { id, depuis: suivant(actuel, -1) })).code, 400, 'pas de mois passé');
  ok(await o.agit('abonner', { id, depuis: actuel })); assert.equal((await o.agit('abonner', { id, depuis: suivant(actuel, 1) })).code, 409);
  assert.equal((await lit(v)).total.ht, 4000);
  await v.agit('ajouterBennes', { num: 'B-9', vol: 8, nb: 1 }); assert.equal((await lit(v)).total.ht, 8000);
  ok(await o.agit('arreterAbonnement', { id }));
  const u = { role: 'loueur', organisation: id, profils: ['patron'] }, plusTard = Date.parse(suivant(actuel, 1) + '-15T10:00:00Z');
  assert.deepEqual([facturation(S.db, u, { mois: actuel }, plusTard).total.ht, facturation(S.db, u, {}, plusTard).total.ht], [8000, 0]);
  ok(await o.agit('abonner', { id, depuis: suivant(actuel, 1) })); ok(await o.agit('arreterAbonnement', { id }));
  assert.equal(facturation(S.db, u, {}, plusTard).total.ht, 0, 'un abonnement arrêté avant de commencer ne compte pas');
  await S.ferme();
});

test('un mois préparé ne change plus, et une commission n’est comptée qu’une fois', async () => {
  const S = await lance(), o = await operateur(S); await o.agit('fixerCommissionConfreres', { taux: 5 }); await o.agit('fixerAbonnement', { petit: 40, grand: 80, seuil: 10 });
  const { deux, id } = await confiee(S), org = await idDe(S, deux); ok(await o.agit('abonner', { id: org, depuis: actuel }));
  const u = S.db.un("SELECT * FROM utilisateurs WHERE id='op'"), M1 = suivant(actuel, 1), M2 = suivant(actuel, 2), t = Date.parse(M2 + '-15T10:00:00Z');
  const prepare = mois => S.agit({ ...u, profils: [] }, { op: crypto.randomUUID(), type: 'preparerMois', donnees: { mois } }, t), vue = mois => facturation(S.db, u, { mois }, t), ht = mois => vue(mois).loueurs.find(l => l.id === org).total.ht;
  assert.match((await o.agit('preparerMois', { mois: actuel })).erreur, /pas fini/);
  assert.throws(() => prepare(M1), /dans l’ordre/);
  assert.equal(vue().choisi, actuel, 'le premier mois à préparer s’ouvre');
  assert.deepEqual([ht(actuel), ht(M1)], [5000, 4000]);
  prepare(actuel); await o.agit('fixerAbonnement', { petit: 60, grand: 80, seuil: 10 });
  assert.deepEqual([ht(actuel), ht(M1)], [5000, 6000], 'le nouveau prix ne touche pas le mois préparé');
  prepare(actuel); assert.equal(ht(actuel), 7000, 'le dernier mois préparé peut être refait');
  // Une pesée du premier mois arrive après sa préparation : elle passe sur le suivant.
  const c = S.db.un('SELECT * FROM commandes WHERE id=?', id), b = S.db.un('SELECT * FROM besoins WHERE commande=?', id);
  S.db.ajoute('commandes', { ...c, id: 'tard', ref: 'UW-TARD' }); S.db.ajoute('besoins', { ...b, id: 'tard', commande: 'tard' });
  assert.deepEqual([ht(actuel), ht(M1), ht(M2)], [7000, 7000, 6000]);
  prepare(M1); assert.deepEqual([ht(M1), ht(M2)], [7000, 6000]);
  assert.throws(() => prepare(actuel), /dans l’ordre/); assert.throws(() => prepare(M2), /pas fini/);
  assert.equal(S.db.un('SELECT count(*) AS n FROM lignes WHERE besoin IS NOT NULL').n, 2);
  await S.ferme();
});
