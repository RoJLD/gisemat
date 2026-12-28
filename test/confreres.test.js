import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, MDP } from './outils.js';

let A;
before(async () => { A = await lance(); assert.equal((await (await operateur(A)).agit('fixerCommissionConfreres', { taux: 7.5 })).code, 200); });
after(() => A.ferme());

const operateur = async S => {
  const v = S.visiteur(), id = 'op';
  if (!S.db.un('SELECT 1 FROM utilisateurs WHERE id=?', id)) S.db.ajoute('utilisateurs', { id, plateforme: 1, nom: 'Opérateur', email: 'op@exemple.fr', profils: '[]', cree: Date.now() });
  await v.post('/api/lien/utiliser', { jeton: S.comptes.creeLien(id).split('/').at(-1), mdp: MDP });
  return v;
};
const lie = async (a, b) => assert.equal((await a.agit('relierConfrere', { code: (await b.agit('codeConfrere')).codeLoueur })).code, 200);
/** Un loueur sans benne, son client, et deux confrères qui en ont. */
const reseau = async (S = A) => {
  const un = await S.entreprise('Loueur Un'), deux = await S.entreprise('Loueur Deux'), trois = await S.entreprise('Loueur Trois');
  for (const v of [deux, trois]) { await v.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 2 }); await lie(un, v); }
  const { id: client } = await un.agit('ajouterClient', { nom: 'Client Secret' }), siege = await S.invite(un, ['siege'], client);
  await siege.agit('commander', demande({ adresse: '1 rue Cachée, 69003 Lyon', contactNom: 'Contact Caché' }));
  const [c] = (await un.etat()).commandes; assert.equal(c.statut, 'attente');
  return { un, deux, trois, siege, id: c.id, ref: c.ref, confie: () => un.agit('confier', { id: c.id, zone: '69003 Lyon', prix: 200 }) };
};
const besoin = async v => (await v.etat()).besoins[0];

test('avant d’accepter, un confrère ne voit ni le client, ni l’adresse, ni le prix du client', async () => {
  const { deux, id, ref, confie } = await reseau(), inconnu = await A.entreprise('Inconnu');
  assert.equal((await confie()).code, 200);
  const e = await deux.etat(), brut = JSON.stringify(e);
  for (const x of ['Client Secret', 'rue Cachée', 'Contact Caché', '06 12', id, ref]) assert.ok(!brut.includes(x), x);
  // Le prix, en nombre entier : un identifiant tiré au hasard peut contenir ces trois chiffres.
  assert.doesNotMatch(brut, /\b310\b/);
  assert.deepEqual([e.besoins[0].zone, e.besoins[0].prix, e.besoins[0].commission], ['69003 Lyon', 200, 15]);
  assert.equal((await inconnu.etat()).besoins.length, 0);
  assert.equal((await inconnu.agit('prendre', { id: e.besoins[0].id })).code, 404);
  assert.equal((await deux.agit('annuler', { id })).code, 404);
});

test('un seul confrère prend la commande, même en même temps', async () => {
  const { un, deux, trois, confie } = await reseau(); await confie();
  const { id } = await besoin(deux), r = await Promise.all([deux.agit('prendre', { id }), trois.agit('prendre', { id })]);
  assert.deepEqual(r.map(x => x.code).sort(), [200, 409]);
  const n = await Promise.all([deux, trois].map(async v => (await v.etat()).commandes.length));
  assert.deepEqual(n.sort(), [0, 1]);
  assert.match((await un.etat()).commandes[0].confie, /Loueur (Deux|Trois)/);
});

test('le confrère fait le travail, le client et ses prix restent au premier loueur', async () => {
  const { un, deux, siege, id, confie } = await reseau(); await confie();
  await deux.agit('regler', { v8: 999, melange: 999, bois: 0 });
  await deux.agit('prendre', { id: (await besoin(deux)).id });
  const [c] = (await deux.etat()).commandes;
  assert.equal(c.adresse, '1 rue Cachée, 69003 Lyon'); assert.equal(c.recue, 'Loueur Un');
  for (const k of ['client', 'prix', 'total', 'prixSup']) assert.ok(!(k in c), k);
  assert.ok(!JSON.stringify(await deux.etat()).includes('Client Secret')); assert.equal((await siege.etat()).commandes[0].confrere, 'Loueur Deux'); await un.agit('regler', { nomConfrere: 0 }); assert.equal((await siege.etat()).commandes[0].confrere, true); assert.ok(!JSON.stringify(await siege.etat()).includes('Loueur Deux'));
  for (const [v, a, d] of [[un, 'poser', { num: 'B-1' }], [un, 'decaler', { jour: demain(2), creneau: 1 }], [deux, 'annuler', {}], [deux, 'confier', { zone: 'x', prix: 1 }]]) assert.equal((await v.agit(a, { id, ...d })).code, 403, a);
  assert.equal((await deux.agit('poser', { id, num: 'B-1' })).code, 200);
  assert.deepEqual([(await un.etat()).arretsFaits, (await deux.etat()).arretsFaits], [0, 1], 'l’arrêt compte pour celui qui l’a fait');
  assert.equal((await deux.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 })).code, 403);
  assert.equal((await siege.appel('GET', '/api/calendrier?vol=8&commande=' + id)).code, 200);
  assert.equal((await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 })).code, 200);
  assert.equal((await deux.agit('enlever', { id, num: 'B-1' })).code, 200);
  await deux.agit('peserPlein', { id, kg: 14000 });
  assert.equal((await un.agit('peserVide', { id, kg: 11000, constate: 'bois' })).code, 403);
  await deux.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: true });
  assert.equal((await siege.etat()).commandes[0].total, 290 + 20 + 160, 'les prix du loueur du client');
  const f = (await deux.etat()).commandes[0]; assert.deepEqual([f.statut, f.prixConfrere, f.commission], ['terminee', 200, 15]);
  assert.equal((await deux.etat()).stock.bois.entre, 3000, 'la matière est chez celui qui l’a pesée'); assert.equal((await un.etat()).stock.bois.entre, 0);
  assert.deepEqual((await (await operateur(A)).etat()).confreres30, { n: 1, prix: 200, commission: 15 });
  const { nom, n } = A.db.un('SELECT o.nom, count(*) AS n FROM sms s JOIN organisations o ON o.id=s.prestataire WHERE s.commande=? GROUP BY o.id', id);
  assert.equal(nom, 'Loueur Un'); assert.equal(n, 3);
});

test('les photos d’une commande confiée viennent du confrère, et les deux loueurs les voient', async () => {
  const { un, deux, trois, siege, id, confie } = await reseau(), jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); await confie();
  await deux.agit('prendre', { id: (await besoin(deux)).id });
  const ph = crypto.randomUUID(), envoi = (v, n = ph) => v.brut('POST', '/api/photo?' + new URLSearchParams({ id: n, commande: id, moment: 'Pose', le: Date.now() }), jpg);
  for (const v of [un, trois]) assert.equal((await envoi(v, crypto.randomUUID())).code, 404);
  assert.equal((await envoi(deux)).code, 200);
  for (const [v, code] of [[un, 200], [deux, 200], [siege, 200], [trois, 404]]) assert.equal((await v.brut('GET', '/api/photo?id=' + ph)).code, code);
  const chauffeur = await A.invite(un, ['chauffeur']), sien = await A.invite(deux, ['chauffeur']);
  assert.equal((await chauffeur.etat()).commandes.length, 0, 'le chauffeur du premier loueur n’a rien à y faire');
  assert.equal((await sien.etat()).commandes.length, 1);
  assert.equal((await chauffeur.brut('GET', '/api/photo?id=' + ph)).code, 404);
});

test('un confrère sans benne libre ne peut pas promettre', async () => {
  const { deux, trois, un, confie } = await reseau(); await confie();
  for (const num of ['B-1', 'B-2']) await deux.agit('retirerBenne', { num });
  const { id } = await besoin(deux);
  assert.match((await deux.agit('prendre', { id })).erreur, /aucune benne/);
  assert.equal((await trois.agit('prendre', { id })).code, 200, 'la demande reste ouverte pour les autres');
  assert.equal((await un.agit('reprendre', { id: (await un.etat()).commandes[0].id })).code, 409);
});

test('une commande prise compte dans la capacité du confrère, plus dans celle du premier', async () => {
  const { un, deux, confie } = await reseau(); await confie();
  await deux.agit('regler', { arretsJour: 1 }); await un.agit('regler', { arretsJour: 1 });
  const place = async v => (await v.appel('GET', '/api/calendrier?vol=8'));
  const libre = async v => { const r = await place(v); return Object.values(r).find(j => j?.jour === demain()).creneaux.length > 0; };
  assert.deepEqual([await libre(un), await libre(deux)], [false, true]);
  await deux.agit('prendre', { id: (await besoin(deux)).id });
  assert.deepEqual([await libre(un), await libre(deux)], [true, false]);
});

test('un loueur suspendu ne prend pas de commande à un confrère', async () => {
  const { deux, trois, confie } = await reseau(), op = await operateur(A); await confie();
  const id = A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await deux.etat()).moi.id).organisation, b = (await besoin(deux)).id;
  await op.agit('suspendre', { id, motif: 'Assurance expirée' });
  assert.match((await deux.agit('prendre', { id: b })).erreur, /suspendu/); assert.equal((await trois.agit('prendre', { id: b })).code, 200);
});

test('retirer, annuler ou rendre une commande proposée', async () => {
  const { un, deux, siege, id, confie } = await reseau(); await confie();
  assert.equal((await confie()).code, 409);
  assert.equal((await un.agit('reprendre', { id })).code, 200); assert.equal(await besoin(deux), undefined);
  await confie(); const { id: b } = await besoin(deux);
  await deux.agit('prendre', { id: b });
  assert.equal((await deux.agit('rendre', { id })).code, 200);
  assert.equal((await deux.etat()).commandes.length, 0); assert.equal((await un.etat()).commandes[0].statut, 'attente');
  await confie(); const { id: b2 } = await besoin(deux);
  await siege.agit('annuler', { id });
  assert.equal(await besoin(deux), undefined); assert.equal((await deux.agit('prendre', { id: b2 })).code, 409);
});

test('un confrère retiré ne voit plus rien, un code de client ne fait pas un confrère', async () => {
  const { un, deux, siege, confie } = await reseau(); await confie();
  const { id: b } = await besoin(deux), k = (await un.etat()).confreres.find(x => x.nom === 'Loueur Deux');
  await un.agit('retirerConfrere', { id: k.id });
  assert.equal(await besoin(deux), undefined); assert.equal((await deux.etat()).confreres.length, 0); assert.equal((await deux.agit('prendre', { id: b })).code, 404);
  assert.equal((await siege.post('/api/reprise', { mdp: MDP + '-neuf', code: await A.codeIdentite(siege) })).code, 200);
  const codeClient = (await siege.agit('creerCode')).codeLoueur; assert.ok(codeClient);
  assert.equal((await deux.agit('relierConfrere', { code: codeClient })).code, 400);
  assert.equal((await deux.agit('relierClient', { code: (await un.agit('codeConfrere')).codeLoueur })).code, 400);
  assert.equal((await un.agit('relierConfrere', { code: (await un.agit('codeConfrere')).codeLoueur })).code, 400);
});

test('sans taux fixé, aucune commission n’est comptée', async () => {
  const B = await lance(), { deux, un, confie } = await reseau(B); await confie();
  assert.equal((await un.agit('fixerCommissionConfreres', { taux: 0 })).code, 403);
  const b = await besoin(deux); assert.equal(b.taux, null); assert.equal(b.commission, null);
  await B.ferme();
});

/** Une commande confiée à deux, posée. */
const posee = async (plus = {}) => {
  const r = await reseau(), { un, deux, id } = r;
  assert.equal((await un.agit('confier', { id, zone: '69003 Lyon', prix: 200, ...plus })).code, 200);
  await deux.agit('prendre', { id: (await besoin(deux)).id }); assert.equal((await deux.agit('poser', { id, num: 'B-1' })).code, 200);
  return r;
};
const de = async (v, id) => (await v.etat()).commandes.find(c => c.id === id);

test('le prix du confrère suit la pesée, sans commission sur le surpoids', async () => {
  const { un, deux, siege, id } = await posee({ tonnes: 1.5, prixSup: 100 }), lit = async v => v.appel('GET', '/api/facturation');
  await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await deux.agit('enlever', { id, num: 'B-1' });
  await deux.agit('peserPlein', { id, kg: 14000 }); await deux.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: true });
  let c = await de(deux, id); assert.deepEqual([c.prixConfrere, c.surpoidsConfrere, c.commission], [200, 150, 15]); assert.ok(!('surpoids' in c), 'pas ce que paie le client');
  assert.equal((await de(un, id)).besoin.surpoids, 150);
  assert.deepEqual([(await lit(deux)).recevoir[0].prix, (await lit(un)).payer[0].prix, (await lit(deux)).total.ht], [350, 350, 1500]);
  await deux.agit('corrigerPesee', { id, plein: 12000, vide: 11000, constate: 'bois' });
  c = await de(deux, id); assert.equal(c.surpoidsConfrere, 0, 'une pesée corrigée corrige aussi le prix');
  assert.ok(!('besoin' in await de(siege, id)));
});

test('le prix du confrère suit aussi une pesée à l’exutoire', async () => {
  const { deux, siege, id } = await posee({ tonnes: 1.5, prixSup: 100 });
  await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await deux.agit('enlever', { id, num: 'B-1' });
  const { id: exutoire } = await deux.agit('enregistrerExutoire', { nom: 'Site Exemple', adresse: '3 rue du Test' });
  assert.equal((await deux.agit('viderExutoire', { id, exutoire, plein: 14500, vide: 12000, constate: 'bois', bonEtat: true })).net, 2500);
  assert.equal((await de(deux, id)).surpoidsConfrere, 100);
});

test('sans tonnes convenues, le prix du confrère est ferme', async () => {
  const { un, deux, siege, id } = await posee();
  await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await deux.agit('enlever', { id, num: 'B-1' });
  await deux.agit('peserPlein', { id, kg: 30000 }); await deux.agit('peserVide', { id, kg: 11000, constate: 'bois', bonEtat: true });
  assert.equal((await de(deux, id)).surpoidsConfrere, 0);
  const { id: autre } = (await reseau()); assert.equal((await un.agit('confier', { id: autre, zone: 'x', prix: 1 })).code, 404);
  for (const plus of [{ tonnes: -1, prixSup: 1 }, { tonnes: 2 }, { tonnes: '2', prixSup: 1 }]) { const r = await reseau(); assert.equal((await r.un.agit('confier', { id: r.id, zone: 'Lyon', prix: 1, ...plus })).code, 400); }
});

test('un échange plein contre vide se fait en un passage, chez le même confrère', async () => {
  const { un, deux, trois, siege, id } = await posee();
  await un.agit('ajouterBennes', { num: 'U-1', vol: 8, nb: 1 }); await deux.agit('regler', { arretsJour: 1 });
  const r = await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  assert.deepEqual([r.code, r.statut], [200, 'attente'], 'le premier loueur choisit, même s’il a une benne libre');
  const n = (await un.etat()).commandes.find(c => c.echangeDe === id).id;
  assert.equal(await de(deux, n), undefined);
  assert.equal((await un.agit('confier', { id: n, zone: '69003 Lyon', prix: 180 })).code, 200);
  assert.equal(await besoin(trois), undefined, 'lui seul reçoit la proposition');
  const ouvert = A.db.un("SELECT id FROM besoins WHERE commande=?", n).id; assert.equal((await trois.agit('prendre', { id: ouvert })).code, 404);
  const b = await besoin(deux); assert.equal(b.echange, 'B-1');
  // La pleine change de jour : la vide suit, et la proposition reste ouverte.
  assert.equal((await deux.agit('decaler', { id, jour: demain(2), creneau: 0 })).code, 200);
  assert.equal((await besoin(deux)).jour, demain(2));
  assert.equal((await deux.agit('prendre', { id: b.id })).code, 200, 'journée pleine, mais c’est le même arrêt');
  assert.equal((await deux.agit('enlever', { id, num: 'B-1', numVide: 'B-2', receptionne: 'Sam' })).code, 200);
  assert.deepEqual([(await de(un, n)).statut, (await de(un, n)).num, (await de(un, id)).statut], ['posee', 'B-2', 'enlevee']);
  assert.equal((await deux.etat()).arretsFaits, 2, 'la première pose, puis l’échange');
});

test('le premier loueur peut poser lui-même la benne vide', async () => {
  const { un, deux, siege, id } = await posee();
  await un.agit('ajouterBennes', { num: 'U-1', vol: 8, nb: 1 });
  await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  const n = (await un.etat()).commandes.find(c => c.echangeDe === id).id;
  assert.equal((await un.agit('accepter', { id: n })).code, 200); assert.equal((await de(un, n)).echangeDe, null, 'deux camions, donc deux passages');
  assert.equal((await deux.agit('enlever', { id, num: 'B-1', numVide: 'B-2' })).code, 409);
  assert.equal((await deux.agit('enlever', { id, num: 'B-1' })).code, 200); assert.equal((await un.agit('poser', { id: n, num: 'U-1' })).code, 200);
});

test('la benne vide d’un échange peut être rendue, pas camion en route', async () => {
  const { un, deux, siege, id } = await posee();
  await siege.agit('demanderEnlevement', { id, jour: demain(), creneau: 1, remplacer: true });
  const n = (await un.etat()).commandes.find(c => c.echangeDe === id).id, confie = () => un.agit('confier', { id: n, zone: 'Lyon', prix: 180 });
  await confie(); await deux.agit('prendre', { id: (await besoin(deux)).id });
  assert.equal((await deux.agit('rendre', { id: n })).code, 200); assert.equal((await de(un, n)).statut, 'attente');
  assert.equal((await confie()).code, 200); await deux.agit('prendre', { id: (await besoin(deux)).id });
  await deux.agit('partir', { id }); assert.equal((await deux.agit('rendre', { id: n })).code, 409);
});
