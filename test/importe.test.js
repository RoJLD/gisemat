import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';
import { decoupe, litJour, lisTableau } from '../src/importe.js';
import { jourDe } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const J = 864e5, ilya = n => jourDe(Date.now() - n * J).split('-').reverse().join('/');
const TITRES = 'Benne\tTaille\tClient\tAdresse\tPosée le\tDéchet\tContact\tMobile\tPrix HT';
const importe = (v, texte, o = {}) => v.agit('importer', { texte, location: 'reprise', ...o });

test('un tableur devient un parc, des clients et des bennes déjà posées', async () => {
  const p = await A.entreprise(), T = [TITRES, 'B-1\t8 m³', `B-2\t10\tBTP Exemple\t1 rue du Test, 69000 Lyon\t${ilya(40)}\tGravats\tSam\t06 12 34 56 78\t350 €`, `B-3\t15m3\tbtp exemple\t2 rue du Test, 69000 Lyon\t${ilya(2)}`, '\t\tAutre Client'].join('\r\n');
  const essai = await importe(p, T, { essai: true });
  assert.deepEqual([essai.nbErreurs, essai.bennes, essai.posees, essai.clients, essai.sansPrix, essai.sansDechet], [0, 3, 2, 2, 1, 1]);
  assert.equal((await p.etat()).bennes.length, 0);
  assert.equal((await importe(p, T)).code, 200);
  const e = await p.etat(), de = n => e.commandes.find(c => c.num === n);
  assert.deepEqual(e.bennes.map(b => [b.num, b.vol, b.etat]).sort(), [['B-1', 8, 'libre'], ['B-2', 10, 'posee'], ['B-3', 15, 'posee']]);
  assert.deepEqual(e.clients.map(c => c.nom), ['Autre Client', 'BTP Exemple']);
  assert.equal(jourDe(de('B-2').poseLe), ilya(40).split('/').reverse().join('-'));
  // Les 40 jours déjà passés ne sont pas facturés, et le prix convenu est gardé.
  assert.deepEqual([de('B-2').total, de('B-2').reste, de('B-3').reste, de('B-3').dechet], [350, 0, 8, 'melange']);
  assert.equal(e.sms.length, 0);
});

test('la location peut compter depuis la pose', async () => {
  const p = await A.entreprise();
  await importe(p, `B-1\t8\tBTP\t1 rue du Test, 69000 Lyon\t${ilya(15)}\tBois\t\t\t300`, { location: 'pose' });
  assert.equal((await p.etat()).commandes[0].total, 300 + 5 * 8);
});

test('une benne reprise suit ensuite le parcours normal', async () => {
  const p = await A.entreprise();
  await importe(p, `B-1;8;BTP;1 rue du Test, 69000 Lyon;${ilya(5)};Bois`);
  const { id } = (await p.etat()).commandes[0];
  assert.equal((await p.agit('demanderEnlevement', { id, jour: demain(), creneau: 0 })).code, 200);
  assert.equal((await p.agit('enlever', { id, num: 'B-1' })).code, 200);
  await p.agit('peserPlein', { id, kg: 14000 });
  assert.equal((await p.agit('peserVide', { id, kg: 12000, constate: 'bois', bonEtat: true })).net, 2000);
});

test('une seule erreur, et rien n’est écrit', async () => {
  const p = await A.entreprise(), T = [TITRES, 'B-1\t8', 'B-1\t8', 'B-2\t9', 'B-3\t8\tBTP', `B-4\t8\tBTP\t1 rue\t31/02/2026`, `B-5\t8\tBTP\t1 rue\t${ilya(-3)}`, `B-6\t8\tBTP\t1 rue\t${ilya(1)}\tAmiante`, `B-7\t8\tBTP\t1 rue\t${ilya(1)}\tBois\t\t\tenviron 300`].join('\n');
  const e = await importe(p, T, { essai: true });
  assert.deepEqual(e.erreurs.map(x => x.ligne), [3, 4, 5, 6, 7, 8, 9]);
  const r = await importe(p, T);
  assert.equal(r.code, 409); assert.match(r.erreur, /^Ligne 3 :/);
  const s = await p.etat(); assert.equal(s.bennes.length + s.commandes.length + s.clients.length, 0);
});

test('recoller le même tableau ne crée pas de double', async () => {
  const p = await A.entreprise(), T = `b1\t8\nB-2\t8\tBTP\t1 rue du Test, 69000 Lyon\t${ilya(1)}\tBois`;
  await importe(p, T);
  assert.match((await importe(p, T)).erreur, /B-2 est déjà sur un chantier/);
  assert.deepEqual(await importe(p, 'B-1\t8\nB-9\t8').then(r => [r.connues, r.bennes]), [1, 1]);
  assert.match((await importe(p, 'B-1\t10')).erreur, /déjà dans ton parc, en 8 m³/);
  assert.equal((await p.etat()).bennes.length, 3);
});

test('seul celui qui règle le parc et les commandes peut importer, et chez lui seulement', async () => {
  const p = await A.entreprise(), autre = await A.entreprise('Autre');
  await importe(p, `B-1\t8\tBTP\t1 rue du Test, 69000 Lyon\t${ilya(1)}\tBois`);
  const client = (await p.etat()).clients[0].id;
  for (const profil of ['chauffeur', 'exploitation', 'chantiers', 'finances']) assert.equal((await importe(await A.invite(p, [profil]), 'B-8\t8', { essai: true })).code, 403, profil);
  assert.equal((await importe(await A.invite(p, ['siege'], client), 'B-8\t8')).code, 403);
  const o = await autre.etat(); assert.equal(o.bennes.length + o.clients.length + o.commandes.length, 0);
  assert.equal((await importe(autre, 'B-1\t10')).code, 200);
});

test('les bennes reprises ne faussent pas le simulateur d’achat', async () => {
  const p = await A.entreprise();
  await importe(p, `B-1\t8\tBTP\t1 rue du Test, 69000 Lyon\t${ilya(80)}\tBois`);
  assert.equal((await p.appel('GET', '/api/achat')).jours, 0);
});

test('mille lignes passent d’un coup, une de plus est refusée', async () => {
  const p = await A.entreprise(), L = Array.from({ length: 1000 }, (_, i) => `X-${i}\t8\tClient ${i % 50}\t${i} rue du Test, 69000 Lyon\t${ilya(3)}\tBois\tSam\t06 12 34 56 78\t300`);
  assert.equal((await importe(p, L.join('\n'))).posees, 1000);
  assert.match((await importe(p, [...L, 'Y-1\t8'].join('\n'))).erreur, /plus de 1000 lignes/);
});

test('le découpage : guillemets, séparateurs et numéros de ligne', () => {
  assert.deepEqual(decoupe('\uFEFFa;b\r\n\r\n"x; ""y""\nz";2'), [{ n: 1, cellules: ['a', 'b'] }, { n: 3, cellules: ['x; "y" z', '2'] }]);
  assert.deepEqual(['3/12/2026', '03-12-26', '2026-12-03', '2026-12-03 00:00:00', '29/02/2026', 'hier'].map(litJour), [...Array(4).fill('2026-12-03'), null, null]);
  const { lignes, ignorees } = lisTableau('Taille,Remarque,Benne\n8,neuve,B-1', '2026-12-03');
  assert.deepEqual([lignes[0].num, lignes[0].vol, ignorees], ['B-1', 8, ['Remarque']]);
});
