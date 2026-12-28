import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lance, demande, demain } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const monte = async (frais) => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 2 }); if (frais !== undefined) await patron.agit('regler', { passage: frais });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], client), chef = await A.invite(patron, ['chef'], client), chauffeur = await A.invite(patron, ['chauffeur']);
  await chef.agit('commander', demande()); const [{ id }] = (await patron.etat()).commandes, photo = randomUUID();
  const rate = (o = {}, plus) => chauffeur.agit('signaler', { id, type: 'Accès impossible', note: 'Portail fermé', passage: { photo }, ...o }, plus), envoie = () => chauffeur.brut('POST', `/api/photo?id=${photo}&commande=${id}&moment=${encodeURIComponent('Problème')}&le=${Date.now()}`, JPEG);
  return { patron, siege, chef, chauffeur, client, id, photo, rate, envoie, voit: async v => (await v.etat()).commandes.find(c => c.id === id) };
};

test('un passage à vide se note avec une photo, et le bureau décide de le facturer', async () => {
  const { patron, siege, chef, chauffeur, id, photo, rate, envoie, voit } = await monte(), avant = (await voit(patron)).total;
  assert.equal((await rate({ passage: {} })).code, 400, 'sans photo'); assert.equal((await voit(patron)).passages, undefined);
  assert.equal((await rate()).code, 200); await rate(); let c = await voit(patron);
  assert.equal(c.passages.length, 1, 'un seul par jour'); assert.deepEqual([c.passages[0].etat, c.passages[0].photo, c.passages[0].metres, c.total], ['declare', null, null, avant]);
  const decide = (facture, v = patron) => v.agit('deciderPassage', { id, passage: c.passages[0].id, facture });
  assert.match((await decide(true)).erreur, /photo/); assert.equal((await envoie()).code, 200);
  for (const v of [chauffeur, chef, siege]) assert.equal((await decide(true, v)).code, 403);
  assert.equal((await decide(true)).code, 200); assert.equal((await decide(true)).code, 409);
  c = await voit(siege); assert.deepEqual([c.total, c.prixVide, c.passages[0].montant, c.passages[0].photo], [avant + 90, 90, 90, photo]);
  const vuChef = await voit(chef); assert.equal(vuChef.passages[0].etat, 'facture'); assert.ok(!('montant' in vuChef.passages[0])); assert.ok(!JSON.stringify(vuChef).includes('Personne '), 'pas le nom du chauffeur');
  await decide(false); c = await voit(patron); assert.deepEqual([c.total, c.passages[0].etat], [avant, 'offert']);
  assert.deepEqual((await patron.appel('GET', '/api/fiche?type=commande&id=' + id)).etapes.map(e => e.quoi).filter(q => /Passage/.test(q)), ['Passage à vide', 'Passage à vide facturé', 'Passage à vide non facturé']);
});

test('une photo ne prouve qu’un passage, pris sur le moment et après la commande', async () => {
  const { patron, chauffeur, id, photo, voit } = await monte(), J = 864e5, avant = (await voit(patron)).total;
  const vide = (p, faitLe) => chauffeur.post('/api/action', { op: randomUUID(), type: 'signaler', donnees: { id, type: 'Accès impossible', note: '', passage: { photo: p } }, faitLe });
  const depose = (p, { moment = 'Problème', le = Date.now(), contenu = JPEG } = {}) => chauffeur.brut('POST', `/api/photo?id=${p}&commande=${id}&moment=${encodeURIComponent(moment)}&le=${le}`, contenu);
  const facture = async i => patron.agit('deciderPassage', { id, passage: (await voit(patron)).passages[i].id, facture: true });
  await depose(photo, { moment: 'Pose' });
  for (let j = 0; j < 7; j++) await vide(j ? randomUUID() : photo, Date.now() - j * J);
  let c = await voit(patron); assert.equal(c.passages.length, 1, 'aucun passage avant la commande'); assert.ok(c.passages[0].refusee); assert.equal((await facture(0)).code, 409); assert.equal((await voit(patron)).total, avant);
  // La commande a maintenant six jours : chaque passage a besoin de sa propre photo.
  A.db.fait('UPDATE commandes SET cree=? WHERE id=?', Date.now() - 6 * J, id); assert.match((await vide(photo, Date.now() - 2 * J)).erreur, /déjà/);
  const [a, b, d] = [randomUUID(), randomUUID(), randomUUID()], autre = Buffer.concat([JPEG, Buffer.from([9])]);
  await vide(a, Date.now() - 4 * J); await depose(a, { contenu: autre }); assert.equal((await facture(0)).code, 409, 'photo prise quatre jours après');
  await vide(b, Date.now() - 3 * J); await depose(b, { le: Date.now() - 3 * J, contenu: autre }); assert.equal((await facture(1)).code, 409, 'image déjà envoyée');
  await vide(d, Date.now() - 2 * J); await depose(d, { le: Date.now() - 2 * J, contenu: Buffer.concat([JPEG, Buffer.from([7])]) }); assert.equal((await facture(2)).code, 200);
  c = await voit(patron); assert.ok(c.passages[2].recu, 'le bureau voit que c’est arrivé tard'); assert.equal(c.total, avant + 90);
});

test('le client ne paie que des frais connus le jour de sa commande', async () => {
  for (const [frais, attendu] of [[0, /0 €/], [120, null]]) {
    const { patron, id, rate, envoie, voit } = await monte(frais); await patron.agit('regler', { passage: 500 }); await rate(); await envoie();
    const r = await patron.agit('deciderPassage', { id, passage: (await voit(patron)).passages[0].id, facture: true });
    if (attendu) assert.match(r.erreur, attendu); else assert.equal((await voit(patron)).prixVide, 120);
  }
  const { patron, id, rate, envoie, voit } = await monte(); A.db.fait('UPDATE commandes SET fraisVide=NULL WHERE id=?', id); await rate(); await envoie();
  assert.match((await patron.agit('deciderPassage', { id, passage: (await voit(patron)).passages[0].id, facture: true })).erreur, /avant tes frais/);
});

test('une commande annulée après un passage à vide ne garde que ces frais', async () => {
  const { patron, siege, id, rate, envoie, voit } = await monte(); await rate(); await envoie(); await patron.agit('deciderPassage', { id, passage: (await voit(patron)).passages[0].id, facture: true });
  await patron.agit('annuler', { id }); const c = await voit(siege); assert.equal(c.total, 90); assert.ok(c.factureLe > 0);
});

test('la distance au chantier vient du partage de position, sans recopier la position', async () => {
  const { patron, chauffeur, rate, voit } = await monte(); A.db.fait("INSERT OR REPLACE INTO adresses VALUES ('1 rue du Test, 69000 Lyon', 45.75, 4.85)");
  await patron.agit('regler', { suivi: 1 }); await chauffeur.agit('demarrerSuivi'); assert.equal((await chauffeur.post('/api/position', { lat: 45.751, lon: 4.85, precision: 10 })).code, 200);
  await rate(); const [p] = (await voit(patron)).passages; assert.ok(p.metres > 100 && p.metres < 120, String(p.metres)); assert.ok(!JSON.stringify(p).includes('45.7'));
});

test('un confrère note le passage, mais ne voit pas ce que le client paie', async () => {
  const { patron, id, rate, envoie, voit } = await monte(); await rate(); await envoie(); await patron.agit('deciderPassage', { id, passage: (await voit(patron)).passages[0].id, facture: true });
  const confrere = await A.entreprise('Confrère'), org = A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await confrere.etat()).moi.id).organisation;
  A.db.fait('UPDATE commandes SET confieA=? WHERE id=?', org, id); A.db.fait("INSERT INTO besoins (id, commande, zone, prix, statut, cree) VALUES ('b-vide', ?, 'Lyon', 1, 'pris', 1)", id);
  const c = await voit(confrere); assert.equal(c.passages.length, 1); assert.ok(!('montant' in c.passages[0])); assert.ok(!('fraisVide' in c)); assert.equal((await confrere.agit('deciderPassage', { id, passage: c.passages[0].id, facture: false })).code, 403);
  assert.equal((await confrere.agit('signaler', { id, type: 'Autre', note: '', passage: { photo: randomUUID() } })).code, 200);
});
