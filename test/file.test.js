import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande } from './outils.js';
import { jourDe, joursReservables, plus, placeEnFile, REGLAGES } from '../src/metier.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());

const auj = jourDe(Date.now()), dans = n => plus(auj, n);
// Le n-ième passage possible après aujourd'hui.
const passage = (n = 0) => joursReservables(Date.now(), 12).filter(j => j > auj)[n];
const attend = (o = {}) => demande({ jour: dans(1), fileMax: dans(21), ...o });
/** Un loueur avec une seule benne de 8 m³, déjà promise, et deux clients qui ne se connaissent pas. */
const monte = async () => {
  const patron = await A.entreprise('Loueur File');
  await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 });
  const un = await A.invite(patron, ['siege'], (await patron.agit('ajouterClient', { nom: 'Client Un' })).id), deux = await A.invite(patron, ['siege'], (await patron.agit('ajouterClient', { nom: 'Client Deux' })).id);
  await patron.agit('commander', demande({ client: (await patron.etat()).clients[0].id, source: 'Téléphone', adresse: 'Première' }));
  const premiere = (await patron.etat()).commandes[0]; assert.equal(premiere.statut, 'acceptee');
  return { patron, un, deux, premiere };
};
const seule = async v => { const L = (await v.etat()).commandes.filter(c => c.adresse !== 'Première'); assert.equal(L.length, 1); return L[0]; };

test('sans benne libre, les commandes attendent et sont servies dans l’ordre d’arrivée', async () => {
  const { patron, un, deux, premiere } = await monte();
  const r = await un.agit('commander', attend()); assert.deepEqual([r.code, r.statut, r.file], [200, 'attente', true]);
  await deux.agit('commander', attend({ prio: true }));
  assert.equal((await seule(deux)).prio, 0, 'la priorité ne fait pas passer devant dans la file');
  await patron.agit('annuler', { id: premiere.id });
  const c = await seule(un);
  assert.equal(c.statut, 'acceptee'); assert.equal(c.fileMax, null); assert.equal(c.jour, passage(), 'le premier passage possible, jamais le jour même');
  assert.equal((await seule(deux)).statut, 'attente');
  assert.match(A.db.un('SELECT texte FROM sms WHERE commande=?', c.id).texte, /est prévue/);
});

test('une nouvelle commande ne passe pas devant la file', async () => {
  const { patron, un, deux, premiere } = await monte();
  await un.agit('commander', attend({ sol: 'rue' }));
  await patron.agit('annuler', { id: premiere.id });
  assert.equal((await seule(un)).statut, 'attente', 'sur la rue, le loueur décide');
  assert.equal((await deux.agit('commander', demande())).statut, 'attente');
  const c = (await patron.etat()).commandes.find(c => c.fileMax); assert.equal(c.place.jour, passage());
  assert.ok(!('place' in await seule(un)), 'le client ne voit pas la place avant l’accord du loueur');
  assert.equal((await patron.agit('accepter', { id: c.id })).code, 409, 'il faut une date');
  assert.equal((await patron.agit('accepter', { id: c.id, jour: dans(40), creneau: 1 })).code, 409, 'une date que le client n’a pas acceptée');
  assert.equal((await patron.agit('accepter', { id: c.id, ...c.place })).code, 200);
  assert.deepEqual([(await seule(un)).statut, (await seule(un)).jour], ['acceptee', passage()]);
});

test('acceptation automatique coupée : la commande attend l’accord du loueur', async () => {
  const { patron, un, premiere } = await monte(); await patron.agit('regler', { auto: 0 });
  await un.agit('commander', attend()); await patron.agit('annuler', { id: premiere.id });
  assert.equal((await seule(un)).statut, 'attente'); assert.ok((await patron.etat()).commandes.find(c => c.fileMax).place);
});

test('la benne ajoutée, contrôlée ou rentrée sert la file, et le temps qui passe aussi', async () => {
  const { patron, un, deux } = await monte();
  await un.agit('commander', attend()); await patron.agit('ajouterBennes', { num: 'B-2', vol: 8, nb: 1 });
  assert.equal((await seule(un)).statut, 'acceptee');
  await deux.agit('commander', attend({ jour: dans(25), fileMax: dans(40) }));
  await patron.agit('ajouterBennes', { num: 'B-3', vol: 8, nb: 1 });
  assert.equal((await seule(deux)).statut, 'attente', 'pas avant le premier jour demandé');
  A.agit.sertFiles(Date.now() + 20 * 864e5);
  const c = await seule(deux); assert.equal(c.statut, 'acceptee'); assert.ok(c.jour >= dans(25));
});

test('délai passé : la commande redevient une demande à traiter, et le client peut attendre encore', async () => {
  const { patron, un, deux } = await monte(); await un.agit('commander', attend());
  const { id } = await seule(un);
  assert.equal((await deux.agit('attendre', { id, fileMax: dans(30) })).code, 404); assert.equal((await patron.agit('attendre', { id, fileMax: dans(30) })).code, 403);
  A.db.fait('UPDATE commandes SET jour=?, fileMax=? WHERE id=?', dans(-9), dans(-1), id);
  await patron.agit('ajouterBennes', { num: 'B-2', vol: 8, nb: 1 });
  assert.equal((await seule(un)).statut, 'attente', 'plus rien d’automatique après le délai');
  assert.equal((await patron.agit('accepter', { id })).code, 409);
  assert.equal((await un.agit('attendre', { id, fileMax: dans(90) })).code, 400);
  assert.equal((await un.agit('attendre', { id, fileMax: dans(14) })).code, 200);
  assert.equal((await seule(un)).statut, 'acceptee');
});

test('quitter la file, ou recevoir une autre date', async () => {
  const { patron, un, deux } = await monte();
  await un.agit('commander', attend()); await un.agit('annuler', { id: (await seule(un)).id }); assert.equal((await seule(un)).statut, 'annulee');
  await deux.agit('commander', attend({ sol: 'rue' })); await patron.agit('ajouterBennes', { num: 'B-2', vol: 8, nb: 1 });
  const { id } = await seule(deux);
  assert.equal((await patron.agit('proposer', { id, jour: passage(2), creneau: 1 })).code, 200);
  const c = await seule(deux); assert.deepEqual([c.statut, c.fileMax, c.jourDemande], ['proposee', null, null]);
  assert.equal((await deux.agit('repondre', { id, ok: true })).statut, 'acceptee');
});

test('un confrère qui a une benne prend une commande en file, à sa première date possible', async () => {
  const { patron, un } = await monte(), confrere = await A.entreprise('Confrère File');
  await patron.agit('relierConfrere', { code: (await confrere.agit('codeConfrere')).codeLoueur });
  await un.agit('commander', attend()); const { id } = await seule(un);
  await patron.agit('confier', { id, zone: 'Lyon', prix: 200 });
  const [b] = (await confrere.etat()).besoins; assert.equal(b.fileMax, dans(21));
  assert.equal((await confrere.agit('prendre', { id: b.id })).code, 409, 'sans benne');
  await confrere.agit('ajouterBennes', { num: 'C-1', vol: 8, nb: 1 });
  assert.equal((await confrere.agit('prendre', { id: b.id })).code, 200);
  assert.deepEqual([(await seule(un)).statut, (await seule(un)).jour], ['acceptee', passage()]);
});

test('dates refusées, et taille que le loueur n’a pas', async () => {
  const { un } = await monte();
  for (const o of [{ fileMax: dans(61) }, { fileMax: dans(1) }, { fileMax: '2026-02-31' }, { fileMax: 12 }, { jour: dans(-1) }, { jour: 'demain' }]) assert.equal((await un.agit('commander', attend(o))).code, 400, JSON.stringify(o));
  assert.match((await un.agit('commander', attend({ vol: 30 }))).erreur, /aucune benne de 30/);
});

test('une commande en file ne prend pas de place dans un camion avant d’avoir une date', () => {
  const t = Date.now(), c = { id: 'b', cree: 2, statut: 'attente', vol: 8, sol: 'prive', jour: passage(), fileMax: dans(21) }, bennes = [{ id: 'x', vol: 8, etat: 'ok' }], reglages = { ...REGLAGES, arretsJour: 1 };
  const autre = o => ({ id: 'a', cree: 1, statut: 'attente', vol: 15, sol: 'prive', jour: passage(), ...o });
  assert.equal(placeEnFile({ bennes, reglages, commandes: [c, autre({ fileMax: dans(21) })] }, c, t).jour, passage());
  assert.equal(placeEnFile({ bennes, reglages, commandes: [c, autre()] }, c, t).jour, passage(1), 'camion complet : le jour suivant');
});

test('un client ne remplit pas la file sans limite, et une longue file reste rapide', async () => {
  const { patron, un, deux, premiere } = await monte();
  for (let i = 0; i < 20; i++) assert.equal((await un.agit('commander', attend())).code, 200);
  assert.match((await un.agit('commander', attend())).erreur, /déjà 20 commandes/); assert.equal((await deux.agit('commander', attend())).code, 200, 'un autre client garde sa place');
  await un.agit('annuler', { id: (await un.etat()).commandes.find(c => c.fileMax).id }); assert.equal((await un.agit('commander', attend())).code, 200);
  const c = A.db.un('SELECT * FROM commandes WHERE prestataire=(SELECT prestataire FROM commandes WHERE id=?) AND fileMax IS NOT NULL', premiere.id);
  A.db.transaction(() => { for (let i = 0; i < 300; i++) A.db.ajoute('commandes', { ...c, id: 'long-' + i, ref: 'L-' + i }); });
  const t = performance.now(); assert.equal((await patron.agit('ajouterClient', { nom: 'Encore un' })).code, 200);
  assert.ok(performance.now() - t < 2000, 'une action ne bloque pas le serveur');
});

test('les SMS vers un même numéro sont limités par jour', async () => {
  const { patron, premiere } = await monte(), jours = [passage(0), passage(1)];
  for (let i = 0; i < 40; i++) await patron.agit('decaler', { id: premiere.id, jour: jours[i % 2], creneau: 1 });
  const L = A.db.tous('SELECT statut FROM sms WHERE commande=?', premiere.id); assert.ok(L.length > 30);
  assert.equal(L.filter(s => s.statut !== 'echec').length, 30);
});
