import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance } from './outils.js';
import { simule } from '../public/calcul-achat.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const J = 864e5;
const H = { rotations: 200, rotationsVol: 200, bennes: 100, rotBenne: 2, camions: 2, arretsJour: 10, arretsRot: 2, demande: 60, marge: 145, achatBennes: 30, achatCamions: 1, prixBenne: 3500, prixCamion: 150000, fraisCamion: 5700 };
const parCle = r => Object.fromEntries(r.options.map(o => [o.cle, o]));

test('un achat ne rapporte que s’il élargit ce qui bloque', () => {
  // 100 bennes à 2 rotations sont pleines, 2 camions peuvent en faire 210, les clients en veulent 260
  const r = simule(H), o = parCle(r);
  assert.equal(r.frein, 'bennes'); assert.equal(r.deja, 0);
  assert.deepEqual([o.bennes.rotations, o.bennes.gain], [10, 1450]); assert.ok(Math.abs(o.bennes.mois - 105000 / 1450) < 1e-9);
  assert.deepEqual([o.camions.rotations, o.camions.gain, o.camions.mois], [0, -5700, null]);
  assert.deepEqual([o.deux.rotations, o.deux.gain, o.deux.prix], [60, 3000, 255000]);
  assert.equal(r.meilleure.cle, 'bennes'); assert.deepEqual(r.faut, { bennes: 30, camions: 1 });
});

test('ce qui est faisable sans achat n’est pas compté comme un gain', () => {
  const r = simule({ ...H, bennes: 120, achatCamions: 0 });
  assert.equal(r.frein, 'camions'); assert.equal(r.deja, 10); assert.equal(r.options.length, 1); assert.equal(r.options[0].rotations, 0); assert.equal(r.meilleure, null);
  const libre = simule({ ...H, demande: 5, bennes: 200 });
  assert.equal(libre.frein, 'demande'); assert.deepEqual(libre.faut, { bennes: 0, camions: 0 }); assert.equal(libre.meilleure, null);
});

test('une activité au-dessus de la capacité calculée ne crée pas de perte de rotations', () => {
  const r = simule({ ...H, bennes: 80 });
  assert.equal(r.deja, 0); assert.ok(r.options.every(o => o.rotations >= 0)); assert.equal(r.faut.bennes, 50);
});

/** Une commande passée, écrite directement dans la base. */
function passee(org, o) {
  const t = Date.now(), auteur = A.db.un('SELECT id FROM utilisateurs WHERE organisation=?', org).id;
  let client = A.db.un('SELECT id FROM clients WHERE prestataire=?', org)?.id;
  if (!client) { client = randomUUID(); A.db.ajoute('organisations', { id: client, nom: 'C', cree: t }); A.db.ajoute('clients', { id: client, prestataire: org, organisation: client, nom: 'C', cree: t }); }
  const id = randomUUID();
  A.db.ajoute('commandes', { id, prestataire: org, client, auteur, ref: id, source: 'Appli', statut: 'terminee', dechet: 'bois', vol: 8, adresse: 'x', contactNom: '', contactTel: '', sol: 'prive', jour: '2026-01-01', creneau: 0, prix: 300, joursInclus: 10, locJour: 8, tonnesIncluses: 2, prixSup: 160, cree: t - 20 * J, ...o });
}
const orgDe = async v => A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await v.etat()).moi.id).organisation;

test('les mesures viennent des 90 derniers jours, sans l’activité d’un autre loueur', async () => {
  const t = Date.now(), v = await A.entreprise('Mesures'), autre = await A.entreprise('Autre'), org = await orgDe(v), org2 = await orgDe(autre);
  await v.agit('ajouterBennes', { num: 'M-1', vol: 8, nb: 4 });
  for (let i = 0; i < 6; i++) passee(org, { poseLe: t - (60 - i) * J, peseLe: t - (51 - i) * J, surpoids: 60 });
  passee(org, { poseLe: t - 200 * J, peseLe: t - 190 * J, prix: 9999 });
  passee(org, { statut: 'refusee' }); passee(org, { poseLe: t - 5 * J, peseLe: t - J, confieA: org2 });
  const M = await v.appel('GET', '/api/achat'), T = M.tailles.find(x => x.vol === 8);
  assert.equal(M.code, 200); assert.equal(M.jours, 90); assert.equal(M.rotations, 2); assert.deepEqual([T.bennes, T.prix, T.rotBenne, T.manquees], [4, 360, 3.04, 0.7]);
  assert.equal(M.tailles.find(x => x.vol === 30).rotBenne, null);
  // Le confrère compte la rotation qu'il a faite, mais ne voit pas le prix payé par le client
  const N = await autre.appel('GET', '/api/achat'); assert.equal(N.assez, false); assert.equal(N.rotations, null); assert.ok(N.tailles.every(x => x.prix === null));
});

test('seules les personnes qui voient les finances d’un loueur ont accès', async () => {
  const patron = await A.entreprise('Droits'), { id: client } = await patron.agit('ajouterClient', { nom: 'Client' });
  assert.equal((await patron.appel('GET', '/api/achat')).code, 200); assert.equal((await (await A.invite(patron, ['finances'])).appel('GET', '/api/achat')).code, 200);
  for (const a of [[['chauffeur']], [['chantiers']], [['exploitation']], [['siege'], client]]) assert.equal((await (await A.invite(patron, ...a)).appel('GET', '/api/achat')).code, 403);
  assert.equal((await (await A.entreprise('Recyclerie', 'recyclerie')).appel('GET', '/api/achat')).code, 403); assert.equal((await A.visiteur().appel('GET', '/api/achat')).code, 401);
});
