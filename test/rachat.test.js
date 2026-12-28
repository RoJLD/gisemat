import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance } from './outils.js';
import { comptesDe, points, sirenValide, sitesDe } from '../src/cibles.js';
import { avisFusion, compare, trajet, SEUL } from '../public/calcul-rachat.js';
import { lisFec, nomFec, decode } from '../public/fec.js';

const SIREN = '123456782', J = 864e5;
const PUB = {
  entreprise: (o = {}) => ({ results: [{ siren: SIREN, nom_raison_sociale: 'EXPLOITATION TEST', etat_administratif: 'A', activite_principale: '38.21Z', date_creation: '1990-01-01', tranche_effectif_salarie: '11', nombre_etablissements_ouverts: 2, statut_diffusion: 'O', dirigeants: [{ nom: 'PERSONNE-SECRETE' }], siege: { adresse: '1 RUE TEST', commune: '69123', latitude: '45.7', longitude: '4.8' }, complements: {}, ...o }] }),
  comptes: { results: [{ date_cloture_exercice: '2025-12-31', chiffre_d_affaires: 0, ebe: 0, marge_brute: 0, resultat_net: 5000, type_bilan: 'C', confidentiality: 'Partiellement confidentiel' }, { date_cloture_exercice: '2024-12-31', chiffre_d_affaires: 900000, ebe: 80000, marge_brute: 500000, resultat_net: 9000, type_bilan: 'C', confidentiality: 'Public' }] },
  icpe: { data: [{ codeAIOT: '1', siret: SIREN + '00011', raisonSociale: 'EXPLOITATION TEST', commune: 'Lyon', regime: 'Autorisation', etatActivite: 'En exploitation avec titre', rubriques: [{ numeroRubrique: '2716', alinea: '1', nature: 'Tri', quantiteTotale: '290.000', unite: 'm3' }], inspections: [{ dateInspection: '2026-01-02', fichierInspection: { urlFichier: 'javascript:alert(1)' } }] }, { codeAIOT: '2', siret: '99999999900011', raisonSociale: 'AUTRE' }] },
};
let demandes = [], panne = '', entreprise = PUB.entreprise();
const requete = async u => {
  demandes.push(String(u));
  const h = new URL(u).host;
  if (panne && h.includes(panne)) return new Response('', { status: 500 });
  return Response.json(h.startsWith('recherche') ? entreprise : h.startsWith('data.eco') ? PUB.comptes : h.includes('georisques') ? PUB.icpe : u.includes('zone-urba') ? { features: [{ properties: { libelle: 'UX', libelong: 'Activités', typezone: 'U' } }] } : { features: [{ properties: { section: 'AB', numero: '0012', contenance: 8400 } }] });
};
let A;
before(async () => { A = await lance({ registres: { actif: true, requete } }); });
after(() => A.ferme());
const cherche = (v, siren = SIREN) => v.post('/api/cible', { siren }), voit = v => v.appel('GET', '/api/cibles');

test('le SIREN est contrôlé avant toute demande aux registres', async () => {
  assert.ok(sirenValide(SIREN)); assert.ok(!sirenValide('123456789')); assert.ok(!sirenValide('12345678'));
  const v = await A.entreprise('Siren'); demandes = [];
  assert.equal((await cherche(v, '123456789')).code, 400); assert.equal(demandes.length, 0);
});

test('la fiche réunit les registres, sans nom de personne ni lien douteux', async () => {
  const v = await A.entreprise('Fiche'); demandes = [];
  assert.equal((await cherche(v)).code, 200);
  const R = await voit(v), [c] = R.cibles, f = c.fiche;
  assert.ok(!JSON.stringify(R).includes('PERSONNE-SECRETE')); assert.ok(demandes.every(u => !u.includes('Fiche') && !u.includes('patron')));
  assert.deepEqual([f.nom, f.parcelle.m2, f.zones[0].libelle, f.sites.length, f.sites[0].rubriques[0].quantite, f.sites[0].derniere.url], ['EXPLOITATION TEST', 8400, 'UX', 1, 290, null]);
  assert.deepEqual(f.comptes.map(x => x.ebe), [null, 80000]); assert.ok(c.points.some(p => p.titre === 'Changement à déclarer au préfet' && /3 mois/.test(p.detail)));
});

test('un registre en panne ne cache pas les autres, et relire garde les chiffres du vendeur', async () => {
  const v = await A.entreprise('Panne'); panne = 'georisques'; const { id } = await cherche(v); panne = '';
  let [c] = (await voit(v)).cibles; assert.deepEqual(c.fiche.manques, ['installations classées']); assert.ok(!c.points.some(p => /Aucune installation/.test(p.titre)));
  await v.agit('noterCible', { id, hypotheses: { prix: 1000, intrus: 5 }, exercices: [{ cloture: '2025-12-31', ca: 10, ebe: 2, marge: 5, clients: 3, top3: 90 }], note: 'Privé' });
  assert.equal((await cherche(v)).id, id); [c] = (await voit(v)).cibles;
  assert.deepEqual(c.fiche.manques, []); assert.deepEqual(c.prive.hypotheses, { prix: 1000 }); assert.equal(c.prive.exercices[0].ebe, 2); assert.equal(c.prive.note, 'Privé');
  assert.equal((await v.agit('noterCible', { id, exercices: [{ cloture: 'hier' }] })).code, 400); assert.equal((await v.agit('noterCible', { id, hypotheses: { prix: 'abc' } })).code, 400);
  // Un tableau qui commence par une date n'est pas une date
  assert.equal((await v.agit('noterCible', { id, exercices: [{ cloture: ['2025-12-31', '<b>'] }] })).code, 400);
  panne = 'recherche'; assert.equal((await cherche(v)).code, 502); panne = '';
});

test('une entreprise individuelle ou inconnue n’a pas de fiche', async () => {
  const v = await A.entreprise('Individuelle'); entreprise = PUB.entreprise({ complements: { est_entrepreneur_individuel: true } }); assert.equal((await cherche(v)).code, 409);
  entreprise = { results: [] }; assert.equal((await cherche(v)).code, 404); entreprise = PUB.entreprise(); assert.equal((await voit(v)).cibles.length, 0);
});

test('un rachat étudié n’est visible que du patron et des finances de ce loueur', async () => {
  const a = await A.entreprise('Acheteur'), b = await A.entreprise('Voisin'), { id } = await cherche(a), { id: client } = await a.agit('ajouterClient', { nom: 'Client' });
  assert.equal((await voit(b)).cibles.length, 0);
  assert.equal((await b.agit('noterCible', { id, note: 'x' })).code, 404); assert.equal((await b.agit('effacerCible', { id })).code, 404);
  assert.equal((await voit(await A.invite(a, ['finances']))).cibles.length, 1);
  for (const p of [[['chantiers']], [['chauffeur']], [['siege'], client]]) { const v = await A.invite(a, ...p); assert.equal((await voit(v)).code, 403); assert.equal((await cherche(v)).code, 403); assert.equal((await v.agit('effacerCible', { id })).code, 403); }
  assert.equal((await voit(A.visiteur())).code, 401); assert.equal((await cherche(await A.entreprise('Recyclerie', 'recyclerie'))).code, 403);
  await a.agit('effacerCible', { id }); assert.equal((await voit(a)).cibles.length, 0);
});

test('les points bloquants : enfouissement, fin d’exploitation, zone agricole, résultat instable', () => {
  const site = o => ({ nom: 'S', commune: 'Lyon', regime: 'Autorisation', etat: 'En exploitation avec titre', seveso: '', rubriques: [], ...o }), r = (numero, alinea) => ({ numero, alinea });
  const f = o => ({ active: true, sites: [site()], zones: [], comptes: [], manques: [], ...o }), T = (o, t) => points(f(o), t).filter(p => p.grave).map(p => p.titre);
  assert.ok(T({ sites: [site({ rubriques: [r('2760', '2')] })] }).includes('Accord préalable du préfet')); assert.ok(!T({ sites: [site({ rubriques: [r('2760', '3')] })] }).includes('Accord préalable du préfet'));
  assert.ok(T({ sites: [site({ etat: "En fin d'exploitation" })] }).some(x => /Lyon/.test(x))); assert.ok(T({ zones: [{ type: 'A' }] }).includes('Siège en zone naturelle ou agricole')); assert.ok(!T({ zones: [{ type: 'AUc' }] }).includes('x'));
  const an = (cloture, ebe) => ({ cloture, ebe }); assert.ok(T({ comptes: [an('2025-12-31', 300), an('2024-12-31', 2700)] }).some(x => /variable/.test(x))); assert.deepEqual(T({ comptes: [an('2025-12-31', 300), an('2024-12-31', 280)] }), []);
});

test('comptes : le consolidé est ignoré ; sites : seulement ceux de ce SIREN', () => {
  assert.equal(comptesDe([{ date_cloture_exercice: '2024-12-31', type_bilan: 'K', confidentiality: 'Public', ebe: 9 }, { date_cloture_exercice: '2024-12-31', type_bilan: 'C', confidentiality: 'Public', ebe: 0 }])[0].ebe, 0);
  assert.equal(sitesDe(SIREN, [...PUB.icpe.data, ...PUB.icpe.data]).length, 1);
});

test('la simulation reproduit l’exemple : fusionner n’est pas toujours mieux', () => {
  const h = { prix: 450000, ebe: 110000, marge: 420000, economies: 96000, fusion: 90000 }, r = compare(h, [{ perte: 3, atteint: 100, duree: 9 }, { perte: 12, atteint: 50, duree: 21 }]);
  assert.equal(r.seul.mois, 50); assert.ok(r.scenarios[0].mois < 50 && r.scenarios[1].mois > 50); assert.equal(Math.round(r.scenarios[1].annuel), 107600);
  assert.equal(trajet({ ...h, ebe: -1 }, SEUL).mois, null); assert.equal(r.seul.creux, -450000); assert.ok(r.scenarios[1].creux < -450000);
});

test('l’avis nomme tous les scénarios où la fusion perd du temps, le central d’abord', () => {
  const avis = (seul, f, c, p) => avisFusion({ seul: { mois: seul }, scenarios: [['f', 'Favorable', f], ['c', 'Central', c], ['p', 'Prudent', p]].map(([cle, nom, mois]) => ({ cle, nom, mois })) });
  assert.match(avis(47, 45, 66, 111), /1 scénario sur 3.*les scénarios central et prudent, l’exploitation laissée seule/);
  assert.match(avis(47, 40, 45, null), /2 scénarios sur 3.*le scénario prudent, l’exploitation laissée seule/);
  const e = avis(47, 40, 47, 60); assert.match(e, /le scénario prudent, l’exploitation laissée seule/); assert.match(e, /le scénario central, le délai est le même/);
  assert.match(avis(47, 1, 2, 3), /les trois/); assert.match(avis(47, 47, 50, null), /aucun/); assert.match(avis(null, null, null, null), /aucun/);
});

const TETE = 'JournalCode|JournalLib|EcritureNum|EcritureDate|CompteNum|CompteLib|CompAuxNum|CompAuxLib|PieceRef|PieceDate|EcritureLib|Debit|Credit|EcritureLet|DateLet|ValidDate|Montantdevise|Idevise';
const L = (j, n, d, c, aux, deb, cre) => [j, '', n, d, c, '', aux, '', '', d, '', deb, cre, '', '', d, '', ''].join('|');
const FEC = [TETE, L('AN', 1, '20250101', '411000', 'C1', '5000,00', '0'), L('AN', 1, '20250101', '890000', '', '0', '5000,00'),
  ...[['C1', 600], ['C2', 200], ['C3', 100], ['C4', 100]].flatMap(([a, m], i) => [L('VE', 10 + i, '20250310', '411000', a, m + ',00', '0'), L('VE', 10 + i, '20250310', '706000', '', '0', m + ',00')]),
  L('AC', 2, '20250401', '601000', '', '250,50', '0'), L('AC', 2, '20250401', '401000', 'F', '0', '250,50'), L('OD', 3, '20251231', '641000', '', '300,00', '0'), L('OD', 3, '20251231', '681000', '', '80,00', '0'),
  L('CL', 9, '20251231', '706000', '', '1000,00', '0'), L('CL', 9, '20251231', '120000', '', '0', '1000,00')].join('\r\n');

test('l’export comptable donne ventes, marge et EBE, sans les à-nouveaux ni l’écriture de clôture', () => {
  const x = lisFec(FEC, SIREN + 'FEC20251231.txt');
  assert.deepEqual(x, { cloture: '2025-12-31', ca: 1000, marge: 750, ebe: 450, clients: 4, top3: 90 });
  assert.equal(lisFec('\ufeff' + FEC.replaceAll('|', '\t')).ebe, 450); assert.equal(nomFec('facture.txt'), null);
  const ms = ['JournalCode\tEcritureNum\tEcritureDate\tCompteNum\tMontant\tSens', 'VE\t1\t20250101\t706\t100,00\tC', 'AC\t2\t20250102\t606\t40,00\tD'].join('\n'); assert.equal(lisFec(ms).ebe, 60);
  assert.throws(() => lisFec('a;b;c\n1;2;3'), /FEC/); assert.equal(decode(new Uint8Array([0xe9])), 'é');
});
