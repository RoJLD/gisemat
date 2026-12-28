import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, MDP } from './outils.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ouvreBase } from '../src/base.js';
import { jourDe } from '../src/metier.js';

let A, op;
const monteOp = async S => {
  S.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Opérateur', email: 'op@exemple.fr', profils: '[]', cree: Date.now() });
  const v = S.visiteur(); await v.post('/api/lien/utiliser', { jeton: S.comptes.creeLien('op').split('/').at(-1), mdp: MDP }); return v;
};
before(async () => { A = await lance(); op = await monteOp(A); assert.equal((await op.agit('ouvrirMarche', { ouvert: true })).code, 200); });
after(() => A.ferme());

const lot = (o = {}) => ({ sens: 'offre', objet: 'matiere', dechet: 'bois', kg: 2000, ville: '69200 Vénissieux', prix: 100, regime: 'dechet', portee: 'tous', tel: '04 00 00 00 01', note: 'Palettes', ...o });
const orgDe = async (v, S = A) => S.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await v.etat()).moi.id).organisation;
const lit = (v, vue = 'offre', plus = '') => v.appel('GET', `/api/marche?vue=${vue}${plus}`);
const voit = async (v, id, vue) => (await lit(v, vue)).lots?.find(l => l.id === id);
/** Un loueur avec 3 000 kg de bois en stock. */
const loueur = async (nom = 'Loueur Marché') => {
  const v = await A.entreprise(nom);
  await v.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 }); const { id: client } = await v.agit('ajouterClient', { nom: 'Client Discret' });
  await v.agit('commander', demande({ client, source: 'Téléphone' })); const [{ id }] = (await v.etat()).commandes;
  for (const [a, d] of [['poser', { num: 'B-1' }], ['demanderEnlevement', { jour: demain(), creneau: 1 }], ['enlever', { num: 'B-1' }], ['peserPlein', { kg: 15000 }], ['peserVide', { kg: 12000, constate: 'bois', bonEtat: true }]]) assert.equal((await v.agit(a, { id, ...d })).code, 200, a);
  return v;
};
const recyclerie = (nom = 'Recyclerie Marché') => A.entreprise(nom, 'recyclerie');
const lie = async (a, b) => assert.equal((await a.agit('relierConfrere', { code: (await b.agit('codeConfrere')).codeLoueur })).code, 200);

test('une vente, de l’annonce au départ : contact, stock et registre', async () => {
  const v = await loueur(), r = await recyclerie(), autre = await recyclerie('Autre');
  const { id } = await v.agit('publierLot', lot()), vu = await voit(r, id);
  assert.deepEqual([vu.de, vu.prix, vu.regime], ['Loueur Marché', 100, 'dechet']);
  for (const k of ['contact', 'avec', 'portee']) assert.ok(!(k in vu), k);
  assert.ok(!JSON.stringify(await lit(r)).includes('04 00 00'), 'pas de téléphone avant la réservation');
  assert.deepEqual((await v.etat()).stock.bois, { entre: 3000, sorti: 0, reste: 3000, annonce: 2000 });
  assert.equal((await r.agit('reserverLot', { id, tel: '04 00 00 00 02' })).code, 200);
  assert.equal((await autre.agit('reserverLot', { id })).code, 404); assert.equal(await voit(autre, id), undefined);
  const a = await voit(v, id, 'miens'), b = await voit(r, id, 'miens');
  assert.equal(a.contact.tel, '04 00 00 00 02'); assert.equal(b.contact.tel, '04 00 00 00 01'); assert.match(b.contact.email, /@/);
  assert.deepEqual([(await v.etat()).marche.aConfirmer, (await r.etat()).marche.aConfirmer], [1, 0]);
  assert.equal((await r.agit('conclureLot', { id, kg: 2000 })).code, 403, 'le vendeur confirme le départ');
  assert.equal((await v.agit('conclureLot', { id, kg: 3001 })).code, 400); assert.equal((await v.agit('conclureLot', { id, kg: 1900 })).code, 200);
  const e = await v.etat(); assert.deepEqual(e.stock.bois, { entre: 3000, sorti: 1900, reste: 1100 }); assert.equal(e.sorties[0].vers, 'Recyclerie Marché');
  assert.equal((await voit(r, id, 'miens')).kgReel, 1900);
  assert.equal((await r.agit('libererLot', { id })).code, 409);
});

test('deux acheteurs en même temps : un seul a le lot', async () => {
  const v = await loueur(), L = [await recyclerie(), await recyclerie()], { id } = await v.agit('publierLot', lot());
  assert.deepEqual((await Promise.all(L.map(r => r.agit('reserverLot', { id })))).map(x => x.code).sort(), [200, 404]);
});

test('les droits de chaque profil', async () => {
  const v = await loueur(), r = await recyclerie(), { id: client } = await v.agit('ajouterClient', { nom: 'Client Droits' }), { id } = await (await loueur('Vendeur')).agit('publierLot', lot());
  const agit = [v, r, await A.invite(v, ['matiere']), await A.invite(r, ['acheteur']), await A.invite(r, ['responsable'])], regarde = [await A.invite(v, ['finances'])];
  const rien = await Promise.all([[['chauffeur']], [['peseur']], [['siege'], client], [['chef'], client]].map(a => A.invite(v, ...a)));
  for (const p of agit) { const x = await voit(p, id); assert.equal(x?.agit, true); assert.equal((await p.agit('reserverLot', { id })).code, 200); assert.equal((await p.agit('libererLot', { id })).code, 200); }
  for (const p of regarde) { assert.equal((await voit(p, id)).agit, false); for (const [a, d] of [['reserverLot', { id }], ['publierLot', lot()]]) assert.equal((await p.agit(a, d)).code, 403, a); }
  for (const p of [...rien, await A.entreprise('Chantier', 'chantier')]) {
    assert.equal((await lit(p)).code, 403); assert.ok(!('marche' in await p.etat()));
    for (const [a, d] of [['reserverLot', { id }], ['publierLot', lot()], ['retirerLot', { id }], ['libererLot', { id }], ['conclureLot', { id, kg: 1 }], ['ouvrirMarche', { ouvert: false }]]) assert.equal((await p.agit(a, d)).code, 403, a);
  }
  assert.equal((await A.visiteur().appel('GET', '/api/marche')).code, 401); assert.equal((await v.agit('ouvrirMarche', { ouvert: false })).code, 403);
  assert.equal((await op.agit('reserverLot', { id })).code, 403);
});

test('le matériel d’occasion : qui voit, qui vend', async () => {
  const v = await loueur(), r = await recyclerie(), w = await loueur('Vend du matériel');
  const benne = lot({ objet: 'benne', vol: 8, nombre: 3, etat: 'bon', annee: 2019, prix: 4500 }), camion = lot({ objet: 'camion', systeme: 'bras', etat: 'use', annee: 2015, km: 420000, prix: 38000 });
  const { id: b } = await w.agit('publierLot', benne), { id: c } = await w.agit('publierLot', camion), { id: bois } = await w.agit('publierLot', lot({ kg: 100 }));
  assert.deepEqual([(await voit(v, b)).vol, (await voit(v, b)).nombre, (await voit(v, c)).km], [8, 3, 420000]);
  const cas = [[v, 2, 2, 2], [r, 2, 2, 2]];
  for (const [p, ...n] of [['exploitation', 0, 2, 0], ['camions', 0, 0, 2], ['chantiers', 0, 1, 0], ['matiere', 2, 0, 0], ['finances', 1, 2, 2]]) cas.push([await A.invite(v, [p]), ...n]);
  cas.push([await A.invite(r, ['acheteur']), 2, 1, 1]);
  for (const [p, ...n] of cas) {
    assert.deepEqual(Object.values((await p.etat()).marche.droits), n);
    for (const [i, [id, annonce]] of [[bois, lot({ kg: 1 })], [b, benne], [c, camion]].entries()) {
      assert.equal((await voit(p, id))?.agit, [undefined, false, true][n[i]]);
      const a = await p.agit('publierLot', annonce), x = await p.agit('reserverLot', { id });
      assert.deepEqual([a.code, x.code], [n[i] === 2 ? 200 : 403, n[i] === 2 ? 200 : n[i] === 0 && n.includes(2) ? 404 : 403]);
      if (x.code === 200) assert.equal((await p.agit('libererLot', { id })).code, 200);
    }
  }
});

test('un camion vendu ne touche pas au stock de matière', async () => {
  const v = await loueur(), r = await recyclerie(), { id } = await v.agit('publierLot', lot({ objet: 'camion', systeme: 'chaine', etat: 'reparer', prix: 9000 })), avant = (await v.etat()).stock;
  await r.agit('reserverLot', { id }); assert.equal((await r.agit('conclureLot', { id })).code, 403); assert.equal((await v.agit('conclureLot', { id })).code, 200);
  assert.deepEqual((await v.etat()).stock, avant); assert.equal((await v.etat()).sorties.length, 0); assert.equal((await voit(r, id, 'miens')).statut, 'conclu');
});

test('matériel illisible refusé, et filtre par type', async () => {
  const r = await recyclerie(), b = { objet: 'benne', vol: 10, nombre: 1, etat: 'bon', prix: 900 }, k = { objet: 'camion', systeme: 'bras', etat: 'bon', prix: 900 };
  for (const o of [{ ...b, vol: 9 }, { ...b, nombre: 0 }, { ...b, etat: 'neuf ?' }, { ...b, annee: 1900 }, { ...b, prix: -1 }, { ...k, systeme: 'x' }, { ...k, km: -1 }, { objet: 'grue' }]) assert.equal((await r.agit('publierLot', lot(o))).code, 400, JSON.stringify(o));
  await r.agit('publierLot', lot(b)); await r.agit('publierLot', lot(k)); await r.agit('publierLot', lot());
  const v = await loueur();
  for (const [quoi, f] of [['benne', l => l.objet === 'benne'], ['camion', l => l.objet === 'camion'], ['bois', l => l.dechet === 'bois']]) { const { lots } = await lit(v, 'offre', '&quoi=' + quoi); assert.ok(lots.length && lots.every(f), quoi); }
});

test('la photo suit l’annonce : mêmes personnes, un seul auteur', async () => {
  const v = await loueur(), r = await recyclerie(), ami = await loueur('Ami Photo'), jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]); await lie(v, ami);
  const { id } = await v.agit('publierLot', lot({ kg: 500, portee: 'confreres' })), envoie = (p, c = jpg) => p.brut('POST', '/api/photo-lot?id=' + id, c), ouvre = async p => (await p.brut('GET', '/api/photo-lot?id=' + id)).code;
  assert.equal((await envoie(ami)).code, 404); assert.equal((await envoie(await A.invite(v, ['finances']))).code, 404); assert.equal((await envoie(v, Buffer.from('<svg>'))).code, 400);
  assert.equal(await ouvre(v), 404); assert.equal((await envoie(v)).code, 200); assert.ok((await voit(ami, id)).photo);
  assert.deepEqual([await ouvre(v), await ouvre(ami), await ouvre(op), await ouvre(r), await ouvre(await A.invite(v, ['chauffeur'])), await ouvre(A.visiteur())], [200, 200, 200, 404, 404, 401]);
  await ami.agit('reserverLot', { id }); assert.equal((await envoie(v)).code, 404, 'plus de changement une fois réservée');
});

test('la recherche d’un loueur, ou un lot réservé aux confrères, n’est vue que d’eux', async () => {
  const v = await loueur('Demandeur'), ami = await loueur('Ami'), inconnu = await loueur('Inconnu'), r = await recyclerie();
  assert.match((await v.agit('publierLot', lot({ sens: 'recherche' }))).erreur, /confrère/);
  await lie(v, ami);
  const { id } = await v.agit('publierLot', lot({ sens: 'recherche', portee: 'tous' })), { id: prive } = await v.agit('publierLot', lot({ kg: 500, portee: 'confreres' }));
  for (const [x, vue] of [[id, 'recherche'], [prive, 'offre']]) {
    assert.ok(await voit(ami, x, vue)); for (const p of [inconnu, r]) { assert.equal(await voit(p, x, vue), undefined); assert.equal((await p.agit('reserverLot', { id: x })).code, 404); }
  }
  await v.agit('retirerConfrere', { id: await orgDe(ami) }); assert.equal(await voit(ami, prive), undefined);
});

test('répondre à une recherche : celui qui répond est le vendeur', async () => {
  const r = await recyclerie(), v = await loueur(), acheteur = await loueur('Pas concerné');
  const { id } = await r.agit('publierLot', lot({ sens: 'recherche', kg: 2500, prix: 300 })); assert.equal((await voit(acheteur, id, 'recherche')).regime, null);
  assert.equal((await r.agit('reserverLot', { id })).code, 400, 'pas sa propre annonce');
  assert.equal((await v.agit('reserverLot', { id })).code, 200); assert.equal((await v.etat()).stock.bois.annonce, 2500);
  assert.equal((await r.agit('conclureLot', { id, kg: 2500 })).code, 403); assert.equal((await v.agit('conclureLot', { id, kg: 2500 })).code, 200);
  assert.equal((await v.etat()).stock.bois.reste, 500);
  const { id: trop } = await r.agit('publierLot', lot({ sens: 'recherche', kg: 9000 }));
  assert.match((await v.agit('reserverLot', { id: trop })).erreur, /500 kg/);
});

test('un loueur ne vend pas deux fois la même matière, et ce qu’il achète entre en stock', async () => {
  const v = await loueur(), w = await loueur('Acheteur'), { id } = await v.agit('publierLot', lot());
  assert.match((await v.agit('publierLot', lot())).erreur, /1.000 kg/); assert.match((await v.agit('sortirMatiere', { dechet: 'bois', kg: 1500, vers: 'X' })).erreur, /annonces/);
  await w.agit('reserverLot', { id }); await v.agit('conclureLot', { id, kg: 2000 }); assert.equal((await w.etat()).stock.bois.entre, 5000);
});

test('annuler rouvre l’annonce, retirer la ferme', async () => {
  const v = await loueur(), r = await recyclerie(), { id } = await v.agit('publierLot', lot()); await r.agit('reserverLot', { id });
  assert.equal((await v.agit('retirerLot', { id })).code, 409); assert.equal((await r.agit('libererLot', { id })).code, 200);
  assert.ok(await voit(r, id)); assert.ok(!('contact' in await voit(v, id, 'miens')));
  assert.equal((await r.agit('retirerLot', { id })).code, 403); assert.equal((await v.agit('retirerLot', { id })).code, 200);
  assert.equal((await r.agit('reserverLot', { id })).code, 404); assert.ok(!('annonce' in (await v.etat()).stock.bois));
});

test('la plateforme retire une annonce avec un motif, et une entreprise suspendue ne vend plus', async () => {
  const v = await loueur(), r = await recyclerie(), { id } = await v.agit('publierLot', lot({ kg: 1000 })), { id: deux } = await v.agit('publierLot', lot({ kg: 1000 }));
  const L = (await op.appel('GET', '/api/marche')).lots; assert.ok(L.some(l => l.id === id)); assert.ok(!JSON.stringify(L).includes('04 00 00'), 'pas de contact pour la plateforme');
  assert.equal((await op.agit('retirerLot', { id })).code, 400); assert.equal((await op.agit('retirerLot', { id, motif: 'Annonce trompeuse' })).code, 200);
  assert.equal((await voit(v, id, 'miens')).motif, 'Annonce trompeuse');
  await op.agit('suspendre', { id: await orgDe(v), motif: 'Test' });
  assert.equal(await voit(r, deux), undefined); assert.equal((await r.agit('reserverLot', { id: deux })).code, 404); assert.equal((await v.agit('publierLot', lot({ kg: 10 }))).code, 409);
});

test('annonces illisibles refusées, prix dans les deux sens acceptés', async () => {
  const r = await recyclerie();
  for (const o of [{ kg: 0 }, { kg: '12' }, { prix: 1.5 }, { prix: null }, { dechet: 'or' }, { sens: 'don' }, { regime: 'propre' }, { ville: '' }, { ville: 'Quelque part' }]) assert.equal((await r.agit('publierLot', lot(o))).code, 400, JSON.stringify(o));
  for (const prix of [-450, 0, 1200]) assert.equal((await r.agit('publierLot', lot({ prix }))).code, 200);
});

test('marché fermé par défaut : rien ne se publie, mais une réservation se termine', async () => {
  const B = await lance(), o = await monteOp(B), r = await B.entreprise('R', 'recyclerie'), s = await B.entreprise('S', 'recyclerie');
  assert.ok(!('marche' in await r.etat())); assert.equal((await r.agit('publierLot', lot())).code, 409);
  await o.agit('ouvrirMarche', { ouvert: true }); const { id } = await r.agit('publierLot', lot()), { id: deux } = await r.agit('publierLot', lot()); await s.agit('reserverLot', { id });
  await o.agit('ouvrirMarche', { ouvert: false });
  assert.equal((await s.agit('reserverLot', { id: deux })).code, 409); assert.deepEqual((await lit(s)).lots, []);
  assert.equal((await r.etat()).marche.aConfirmer, 1); assert.equal((await r.agit('conclureLot', { id, kg: 2000 })).code, 200);
  await B.ferme();
});

test('une matière vendue comme produit n’apparaît pas dans les sorties du registre, un déchet si', async () => {
  const v = await loueur(), r = await recyclerie(), an = jourDe(Date.now()).slice(0, 4), sortants = async () => (await v.appel('GET', `/api/registre?type=sortants&periode=${an}`)).lignes.length;
  for (const [regime, n] of [['produit', 0], ['dechet', 1], ['inconnu', 2]]) {
    const { id } = await v.agit('publierLot', lot({ kg: 500, regime })); await r.agit('reserverLot', { id }); assert.equal((await v.agit('conclureLot', { id, kg: 500 })).code, 200);
    assert.equal(await sortants(), n, regime);
  }
  assert.equal((await v.etat()).stock.bois.sorti, 1500, 'le stock compte toutes les ventes');
});

test('une ancienne base retrouve la vente de chaque sortie', () => {
  const d = mkdtempSync(join(tmpdir(), 'uw-')), chemin = join(d, 'x.db'), ancienne = ouvreBase(chemin, 25);
  for (const id of ['a', 'b']) { ancienne.ajoute('organisations', { id, nom: id, cree: 1 }); ancienne.ajoute('roles', { organisation: id, role: 'loueur' }); ancienne.ajoute('utilisateurs', { id, organisation: id, role: 'loueur', nom: id, email: id + '@exemple.fr', profils: '[]', cree: 1 }); }
  const l = { organisation: 'a', auteur: 'a', objet: 'matiere', dechet: 'bois', kg: 500, ville: '69200 Vénissieux', note: '', tel: '', prix: 1, portee: 'tous', statut: 'conclu', preneur: 'b', preneurPar: 'b', kgReel: 500, cree: 1 };
  ancienne.ajoute('lots', { id: 'offre', sens: 'offre', regime: 'produit', concluLe: 10, ...l }); ancienne.ajoute('lots', { id: 'recherche', sens: 'recherche', concluLe: 20, ...l });
  for (const [prestataire, le] of [['a', 10], ['b', 20], ['a', 30]]) ancienne.ajoute('sorties', { prestataire, dechet: 'bois', kg: 500, vers: 'X', par: 'P', le });
  ancienne.ferme(); const db = ouvreBase(chemin);
  assert.deepEqual(db.tous('SELECT lot FROM sorties ORDER BY le').map(s => s.lot), ['offre', 'recherche', null]); db.ferme(); rmSync(d, { recursive: true });
});
