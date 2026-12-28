import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const monte = async (n = 3) => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb: 9 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), chef = await A.invite(patron, ['chef'], client);
  const ids = [];
  for (let i = 0; i < n; i++) { const { ref } = await chef.agit('commander', demande({ adresse: `${i + 1} rue du Test, 69000 Lyon`, creneau: i % 2 })); ids.push((await patron.etat()).commandes.find(c => c.ref === ref).id); }
  const un = await A.invite(patron, ['chauffeur']), deux = await A.invite(patron, ['chauffeur']), camions = await A.invite(patron, ['camions']);
  return { patron, chef, un, deux, camions, ids, idUn: (await un.etat()).moi.id, idDeux: (await deux.etat()).moi.id };
};
const voit = async v => (await v.etat()).commandes.map(c => c.id).sort();

test('chaque chauffeur voit ses arrêts et ceux que personne n’a', async () => {
  const { patron, chef, un, deux, camions, ids, idUn, idDeux } = await monte();
  assert.deepEqual(await voit(un), [...ids].sort());
  assert.equal((await camions.agit('attribuer', { ids: [ids[0]], chauffeur: idUn })).code, 200); await patron.agit('attribuer', { ids: [ids[1]], chauffeur: idDeux });
  assert.deepEqual(await voit(un), [ids[0], ids[2]].sort()); assert.deepEqual(await voit(deux), [ids[1], ids[2]].sort()); assert.equal((await voit(camions)).length, 3);
  assert.ok((await camions.etat()).chauffeurs.some(c => c.id === idUn)); assert.equal((await un.etat()).chauffeurs, undefined);
  const c = (await chef.etat()).commandes.find(x => x.id === ids[0]); assert.ok(!('chauffeur' in c), 'le client ne sait pas quel chauffeur est prévu');
  await patron.agit('attribuer', { ids: [ids[0]], chauffeur: null }); assert.equal((await voit(deux)).length, 3);
});

test('qui répartit, et à qui', async () => {
  const { patron, chef, un, ids, idUn } = await monte(1), peseur = await A.invite(patron, ['peseur']), autre = await A.entreprise('Autre');
  for (const v of [chef, un, peseur]) assert.equal((await v.agit('attribuer', { ids, chauffeur: idUn })).code, 403);
  assert.equal((await autre.agit('attribuer', { ids, chauffeur: idUn })).code, 404);
  for (const id of [(await peseur.etat()).moi.id, (await chef.etat()).moi.id, (await autre.etat()).moi.id, 'x']) assert.equal((await patron.agit('attribuer', { ids, chauffeur: id })).code, 404);
  for (const mauvais of [undefined, [], 'x', [ids[0], ids[0]]]) assert.equal((await patron.agit('attribuer', { ids: mauvais, chauffeur: idUn })).code, 400);
  await un.agit('partir', { id: ids[0] }); assert.match((await patron.agit('attribuer', { ids, chauffeur: idUn })).erreur, /déjà en route/);
});

test('l’ordre choisi est gardé, et refusé si la répartition a changé', async () => {
  const { patron, un, ids, idUn } = await monte();
  await patron.agit('attribuer', { ids, chauffeur: idUn }); await patron.agit('ordonner', { ids: [ids[2], ids[0], ids[1]] });
  assert.deepEqual((await un.etat()).commandes.sort((a, b) => a.rang - b.rang).map(c => c.id), [ids[2], ids[0], ids[1]]);
  await patron.agit('attribuer', { ids: [ids[0]], chauffeur: null });
  assert.equal((await patron.agit('ordonner', { ids })).code, 409); assert.equal((await un.agit('ordonner', { ids })).code, 403);
});

test('une pose faite sans réseau compte, même si l’arrêt a changé de main', async () => {
  const { patron, un, deux, ids, idDeux } = await monte(1);
  await patron.agit('attribuer', { ids, chauffeur: idDeux });
  assert.equal((await un.agit('poser', { id: ids[0], num: 'B-101' })).code, 200);
  assert.deepEqual([(await un.etat()).arretsFaits, (await deux.etat()).arretsFaits, (await patron.etat()).arretsFaits], [1, 0, 1]);
  const [c] = (await patron.etat()).commandes; assert.ok(!('chauffeur' in c)); assert.equal(A.db.un('SELECT chauffeur FROM commandes WHERE id=?', c.id).chauffeur, null);
});

test('un échange reste un seul arrêt pour un seul chauffeur', async () => {
  const { patron, un, deux, ids: [id], idUn } = await monte(1);
  await un.agit('poser', { id, num: 'B-101' }); await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  const lie = (await patron.etat()).commandes.find(c => c.echangeDe === id).id;
  assert.equal((await patron.agit('attribuer', { ids: [lie], chauffeur: idUn })).code, 409); await patron.agit('attribuer', { ids: [id], chauffeur: idUn });
  assert.equal((await voit(un)).length, 2); assert.equal((await voit(deux)).length, 0);
  assert.equal((await un.agit('enlever', { id, num: 'B-101', numVide: 'B-102' })).code, 200);
});

test('l’arrêt est de nouveau à attribuer s’il change de jour ou si le chauffeur s’en va', async () => {
  const { patron, un, deux, ids, idUn, idDeux } = await monte(2), qui = id => A.db.un('SELECT chauffeur FROM commandes WHERE id=?', id).chauffeur;
  await patron.agit('attribuer', { ids: [ids[0]], chauffeur: idUn }); await patron.agit('attribuer', { ids: [ids[1]], chauffeur: idDeux });
  await patron.agit('decaler', { id: ids[0], jour: demain(), creneau: 1 }); assert.equal(qui(ids[0]), idUn, 'même jour, autre heure');
  await patron.agit('decaler', { id: ids[0], jour: demain(2), creneau: 1 }); assert.equal(qui(ids[0]), null);
  await patron.agit('retirerAcces', { id: idDeux }); assert.equal(qui(ids[1]), null);
  await patron.agit('attribuer', { ids, chauffeur: idUn }); await patron.agit('changerProfils', { id: idUn, profils: ['peseur'] }); assert.equal(qui(ids[0]), null);
});

test('chez un confrère, le premier loueur ne voit pas le chauffeur', async () => {
  const a = await A.entreprise('Un'), b = await A.entreprise('Deux'); await b.agit('ajouterBennes', { num: 'D-1', vol: 8, nb: 2 });
  await a.agit('relierConfrere', { code: (await b.agit('codeConfrere')).codeLoueur }); const { id: client } = await a.agit('ajouterClient', { nom: 'Client' });
  await a.agit('commander', demande({ client, source: 'Téléphone' })); const [{ id }] = (await a.etat()).commandes;
  await a.agit('confier', { id, zone: '69000 Lyon', prix: 200 }); await b.agit('prendre', { id: (await b.etat()).besoins[0].id });
  const ch = await A.invite(b, ['chauffeur']), idCh = (await ch.etat()).moi.id;
  assert.equal((await a.agit('attribuer', { ids: [id], chauffeur: idCh })).code, 403); assert.equal((await b.agit('attribuer', { ids: [id], chauffeur: idCh })).code, 200);
  assert.equal((await b.etat()).commandes[0].chauffeur, idCh); assert.ok(!('chauffeur' in (await a.etat()).commandes[0])); assert.equal((await ch.etat()).commandes.length, 1);
  await b.agit('rendre', { id }); assert.equal(A.db.un('SELECT chauffeur FROM commandes WHERE id=?', id).chauffeur, null);
});
