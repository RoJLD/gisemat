import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance, demande, demain, MDP } from './outils.js';
import { groupe } from '../src/adresse.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const NEUF = 'un-autre-mot-de-passe', essai = (v, h, email = 'inconnu@exemple.fr', mdp = 'x') => v.post('/api/connexion', { email, mdp }, h);
const email = async v => (await v.etat()).moi.email;

test('un bloc IPv6 compte pour une seule adresse', () => {
  for (const [a, b] of [['1.2.3.4', '1.2.3.4'], ['::ffff:1.2.3.4', '1.2.3.4'], ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'], ['2001:0DB8:1:2::9', '2001:db8:1:2::/64'], ['2001:db8::1', '2001:db8:0:0::/64'], ['::1', '0:0:0:0::/64'], ['fe80::1%eth0', 'fe80:0:0:0::/64'], ['n’importe quoi', 'n’importe quoi'], [undefined, '']]) assert.equal(groupe(a), b, String(a));
});

test('changer d’adresse dans son bloc IPv6 ne redonne pas d’essais', async () => {
  const v = A.visiteur(), codes = [];
  for (let i = 0; i < 11; i++) codes.push((await essai(v, { 'x-forwarded-for': '2001:db8:7:7::' + (i + 1).toString(16) })).code);
  assert.deepEqual([codes[9], codes[10]], [401, 429]);
  assert.equal((await essai(v, { 'x-forwarded-for': '2001:db8:7:8::1' })).code, 401, 'un autre bloc n’est pas bloqué');
});

test('derrière un relais partagé, l’en-tête de l’hébergeur sépare les visiteurs', async () => {
  const B = await lance({ enteteIp: 'cf-connecting-ip' }), patron = await B.entreprise(), mail = await email(patron), relais = ip => ({ 'x-forwarded-for': '9.9.9.9', 'cf-connecting-ip': ip });
  for (let i = 0; i < 60; i++) await essai(B.visiteur(), relais('8.8.8.8'), `x${i}@exemple.fr`);
  assert.equal((await essai(B.visiteur(), relais('8.8.8.8'))).code, 429);
  assert.equal((await essai(B.visiteur(), relais('7.7.7.7'), mail, MDP)).code, 200);
  await B.ferme();
  const v = A.visiteur(); for (let i = 0; i < 10; i++) await essai(v, { 'cf-connecting-ip': '6.6.6.' + i });
  assert.equal((await essai(v, { 'cf-connecting-ip': '6.6.6.99' })).code, 429, 'sans réglage, cet en-tête ne compte pas');
});

test('chacun change son mot de passe, et ses autres appareils sont déconnectés', async () => {
  const patron = await A.entreprise(), mail = await email(patron), autre = A.visiteur(), change = (v, ancien, mdp) => v.post('/api/mot-de-passe', { ancien, mdp });
  assert.equal((await essai(autre, {}, mail, MDP)).code, 200);
  assert.equal((await change(A.visiteur(), MDP, NEUF)).code, 401); assert.equal((await change(patron, 'faux', NEUF)).code, 403);
  assert.equal((await change(patron, MDP, 'court')).code, 400); assert.equal((await change(patron, MDP, MDP)).code, 400);
  assert.equal((await change(patron, MDP, NEUF)).code, 200);
  assert.equal((await patron.etat()).code, 200); assert.equal((await autre.etat()).code, 401);
  assert.equal((await essai(A.visiteur(), {}, mail, MDP)).code, 401); assert.equal((await essai(A.visiteur(), {}, mail, NEUF)).code, 200);
  let code; for (let i = 0; i < 11; i++) code = (await change(patron, 'faux', MDP)).code; assert.equal(code, 429);
});

test('sur un téléphone partagé, une action ou une photo en attente ne part pas sous un autre nom', async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 2 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP' }), a = await A.invite(patron, ['chauffeur']), b = await A.invite(patron, ['chauffeur']);
  await patron.agit('commander', demande({ client, source: 'Téléphone' }));
  const [{ id }] = (await patron.etat()).commandes, qui = (await a.etat()).moi.id, pose = v => v.agit('poser', { id, num: 'B-1' }, { utilisateur: qui });
  const photo = v => v.brut('POST', '/api/photo?' + new URLSearchParams({ id: randomUUID(), commande: id, moment: 'Pose', le: Date.now(), utilisateur: qui }), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
  assert.equal((await pose(b)).code, 401); assert.equal((await photo(b)).code, 401); assert.equal((await patron.etat()).commandes[0].statut, 'acceptee');
  assert.equal((await pose(a)).code, 200); assert.equal((await photo(a)).code, 200);
});

test('un confrère masqué ne se devine pas par son site de vidage', async () => {
  const un = await A.entreprise('Loueur Un'), deux = await A.entreprise('Loueur Deux'), { id: client } = await un.agit('ajouterClient', { nom: 'BTP' }), siege = await A.invite(un, ['siege'], client);
  await un.agit('ajouterBennes', { num: 'U-1', vol: 8, nb: 2 }); await deux.agit('ajouterBennes', { num: 'D-1', vol: 8, nb: 2 });
  await un.agit('relierConfrere', { code: (await deux.agit('codeConfrere')).codeLoueur }); await siege.agit('commander', demande());
  const [{ id }] = (await un.etat()).commandes; await un.agit('confier', { id, zone: 'Lyon', prix: 200 }); await deux.agit('prendre', { id: (await deux.etat()).besoins[0].id });
  await deux.agit('poser', { id, num: 'D-1' }); await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await deux.agit('enlever', { id, num: 'D-1' });
  const { id: exutoire } = await deux.agit('enregistrerExutoire', { nom: 'Centre Loueur Deux', adresse: '3 rue du Test, 69000 Lyon' });
  assert.equal((await deux.agit('viderExutoire', { id, exutoire, ticket: 'LD-77', plein: 14000, vide: 12000, constate: 'bois', bonEtat: true })).code, 200);
  const lit = async () => JSON.stringify([await siege.etat(), await siege.appel('GET', '/api/fiche?type=commande&id=' + id)]);
  assert.match(await lit(), /Centre Loueur Deux/); await un.agit('regler', { nomConfrere: 0 }); assert.doesNotMatch(await lit(), /Loueur Deux|LD-77/);
  assert.match(JSON.stringify(await un.etat()), /Centre Loueur Deux/, 'son loueur le voit toujours');
});

test('le support ne peut pas être noyé par une seule personne', async () => {
  const patron = await A.entreprise(), ouvre = v => v.agit('ouvrirTicket', { sujet: 'Autre demande', texte: 'Bonjour' }); let id;
  for (let i = 0; i < 10; i++) { const r = await ouvre(patron); assert.equal(r.code, 200); id = r.id; }
  assert.equal((await ouvre(patron)).code, 429); assert.equal((await ouvre(await A.invite(patron, ['chauffeur']))).code, 200, 'un collègue n’est pas bloqué');
  for (let i = 0; i < 50; i++) assert.equal((await patron.agit('repondreTicket', { id, texte: 'Encore' })).code, 200);
  assert.equal((await patron.agit('repondreTicket', { id, texte: 'Encore' })).code, 429);
  assert.equal((await (await A.operateur()).agit('repondreTicket', { id, texte: 'Réponse' })).code, 200, 'le support répond toujours');
});
