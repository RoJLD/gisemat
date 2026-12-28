import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, sirenTest } from './outils.js';
import { siretValide } from '../src/clients.js';
import { jourDe, DECHETS } from '../src/metier.js';
import { CODES } from '../src/registre.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const siretTest = () => { const s = sirenTest(); for (let n = 1; ; n++) if (siretValide(s + String(n).padStart(5, '0'))) return s + String(n).padStart(5, '0'); };
const espace = s => `${s.slice(0, 3)} ${s.slice(3, 6)} ${s.slice(6, 9)} ${s.slice(9)}`;
const an = jourDe(Date.now()).slice(0, 4), moi = { raison: 'BENNES TEST', adresse: '1 rue du Dépôt', recepisse: 'R-1', traitement: 'R13' };
const lit = async (v, type, periode = an) => (await v.appel('GET', `/api/registre?type=${type}&periode=${periode}`));
const objets = R => R.lignes.map(l => ({ ...Object.fromEntries(l.cases.map((x, i) => [R.colonnes[i], x])), manque: l.manque }));
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 3 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], client), chef = await A.invite(patron, ['chef'], client), chauffeur = await A.invite(patron, ['chauffeur']);
  const { id: camion } = await patron.agit('ajouterCamion', { nom: 'Camion 1', plaque: 'ZZ-001-ZZ' }), sClient = siretTest(), sMoi = siretTest(), sSite = siretTest();
  await patron.agit('modifierClient', { id: client, facturation: { raison: 'BTP EXEMPLE SAS', siret: sClient, adresse: '2 rue Fictive' } });
  await patron.agit('reglerRegistre', { ...moi, siret: sMoi });
  const { id: exutoire } = await patron.agit('enregistrerExutoire', { nom: 'Centre Exemple', siret: sSite, adresse: '3 rue du Tri', traitements: { bois: { code: 'R3' } } });
  const tourne = async num => { await siege.agit('commander', demande()); const { id, ref } = (await patron.etat()).commandes.find(c => ['attente', 'acceptee'].includes(c.statut)); await chauffeur.agit('choisirCamion', { camion }); await chauffeur.agit('poser', { id, num }); await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await chauffeur.agit('enlever', { id, num }); return { id, ref }; };
  return { patron, siege, chef, chauffeur, camion, client, exutoire, tourne, sClient, sMoi, sSite };
};

test('chaque déchet a son code, et aucun n’est dangereux', () => { assert.deepEqual(Object.keys(CODES), Object.keys(DECHETS)); for (const [code] of Object.values(CODES)) assert.match(code, /^\d\d \d\d \d\d$/); });

test('le registre se remplit seul, au dépôt comme à l’exutoire', async () => {
  const k = await monte(), un = await k.tourne('B-1'), deux = await k.tourne('B-2');
  await k.chauffeur.agit('viderExutoire', { id: un.id, exutoire: k.exutoire, plein: 15000, vide: 12000, ticket: 'T-1', constate: 'bois', bonEtat: true });
  await k.patron.agit('peserPlein', { id: deux.id, kg: 14000 }); await k.patron.agit('peserVide', { id: deux.id, kg: 12000, constate: 'bois', bonEtat: true });
  await k.patron.agit('sortirMatiere', { dechet: 'bois', kg: 1500, exutoire: k.exutoire, camion: k.camion, ticket: 'T-2' });
  const T = objets(await lit(k.patron, 'transport')); assert.equal(T.length, 3);
  const a = T.find(l => l.Bon === un.ref), b = T.find(l => l.Bon === deux.ref), s = T.find(l => l.Bon === 'T-2');
  assert.deepEqual([a['Code déchet'], a['Quantité (t)'], a.Immatriculation, a.Producteur, a['SIRET (producteur)'], a.Destinataire, a['SIRET (destinataire)'], a.manque], ['17 02 01', '3,000', 'ZZ-001-ZZ', 'BTP EXEMPLE SAS', espace(k.sClient), 'Centre Exemple', espace(k.sSite), []]);
  assert.deepEqual([b.Destinataire, b['SIRET (destinataire)'], b.manque], ['BENNES TEST', espace(k.sMoi), []]);
  assert.deepEqual([s['Remis par'], s.Destinataire, s['Quantité (t)'], s.manque], ['BENNES TEST', 'Centre Exemple', '1,500', ['Communes d’origine (codes INSEE)']]);
  const E = objets(await lit(k.patron, 'entrants')); assert.deepEqual(E.map(l => [l.Bon, l['Code de traitement'], l.manque]), [[deux.ref, 'R13', []]], 'la benne vidée ailleurs n’est pas entrée');
  const S = objets(await lit(k.patron, 'sortants')); assert.deepEqual(S.map(l => [l.Bon, l['Code de traitement'], l['Traitement final'], l['Récépissé du transporteur']]), [['T-2', 'R3', 'Recyclage', 'R-1']]);
  const C = objets(await lit(k.siege, 'sortants')); assert.deepEqual(C.map(l => [l.Transporteur, l.Destinataire, l['Traitement final'], l.manque.length]).sort(), [['BENNES TEST', 'BENNES TEST', '', 1], ['BENNES TEST', 'Centre Exemple', 'Recyclage', 0]]);
  await k.patron.agit('corrigerPesee', { id: un.id, plein: 15500, vide: 12000, constate: 'bois' }); assert.equal(objets(await lit(k.patron, 'transport')).find(l => l.Bon === un.ref)['Quantité (t)'], '3,500', 'une correction se lit aussitôt');
  assert.equal((await lit(k.patron, 'transport', '2001')).lignes.length, 0); assert.equal((await lit(k.patron, 'transport', jourDe(Date.now()).slice(0, 7))).lignes.length, 3);
});

test('ce qui manque est dit', async () => {
  const k = await monte(); await k.patron.agit('reglerRegistre', { recepisse: '', siret: '' }); await k.patron.agit('modifierClient', { id: k.client, facturation: { siret: '' } }); await k.tourne('B-1');
  const [l] = objets(await lit(k.patron, 'transport')); for (const m of ['Date de déchargement', 'Quantité (t)', 'SIRET (producteur)', 'Destinataire']) assert.ok(l.manque.includes(m), m);
  assert.ok(objets(await lit(k.siege, 'sortants'))[0].manque.includes('Récépissé du transporteur'));
});

test('chacun ne lit que son registre', async () => {
  const k = await monte(); await k.tourne('B-1');
  for (const v of [k.chef, k.chauffeur]) { assert.equal((await v.etat()).registre, undefined); assert.equal((await lit(v, 'transport')).code, 403); }
  assert.equal((await lit(k.siege, 'transport')).code, 404); assert.equal((await lit(k.siege, 'sortants')).identite, undefined);
  assert.equal((await lit(k.patron, 'transport', '2026-13')).code, 400); assert.equal((await lit(await A.entreprise('Autre'), 'transport')).lignes.length, 0);
  assert.equal((await k.siege.agit('reglerRegistre', { raison: 'X' })).code, 403); assert.equal((await k.patron.agit('reglerRegistre', { siret: '12' })).code, 400); assert.equal((await k.patron.agit('reglerRegistre', { traitement: 'R3' })).code, 400);
  await k.patron.agit('reglerRegistre', { recepisse: 'R-2' }); assert.match(A.db.un("SELECT detail FROM journal WHERE quoi='Registre des déchets réglé' ORDER BY id DESC").detail, /R-2, avant R-1/);
});

test('le confrère ne lit pas le nom du client, et le client lit celui du confrère si son loueur le veut', async () => {
  const k = await monte(), confrere = await A.entreprise('Confrère'); await confrere.agit('ajouterBennes', { num: 'C-1', vol: 8, nb: 1 }); await confrere.agit('reglerRegistre', { raison: 'CONFRERE TEST' });
  await confrere.agit('relierConfrere', { code: (await k.patron.agit('codeConfrere', {})).codeLoueur });
  await k.siege.agit('commander', demande()); const { id } = (await k.patron.etat()).commandes[0];
  A.db.fait("UPDATE commandes SET confieA=(SELECT id FROM organisations WHERE nom='Confrère'), statut='enlevee', enleveLe=? WHERE id=?", Date.now(), id);
  const R = await lit(confrere, 'transport'); assert.equal(R.lignes.length, 1); assert.ok(!JSON.stringify(R).includes('BTP')); assert.ok(R.lignes[0].manque.includes('Producteur'));
  assert.equal(objets(await lit(k.siege, 'sortants'))[0].Transporteur, 'CONFRERE TEST');
  await k.patron.agit('regler', { nomConfrere: 0 }); const C = await lit(k.siege, 'sortants'); assert.ok(!JSON.stringify(C).includes('CONFRERE')); assert.ok(C.lignes[0].manque.includes('Transporteur'));
  assert.equal((await lit(k.patron, 'transport')).lignes.length, 0);
});

test('la matière achetée entre au registre, sauf si ce n’est plus un déchet', async () => {
  const k = await monte(), vendeur = await A.entreprise('Vendeur'); await vendeur.agit('reglerRegistre', { raison: 'VENDEUR TEST' });
  const org = async v => A.db.un('SELECT organisation, id FROM utilisateurs WHERE id=?', (await v.etat()).moi.id), v = await org(vendeur), a = await org(k.patron);
  for (const [id, regime] of [['lot-un', 'dechet'], ['lot-deux', 'produit']]) A.db.ajoute('lots', { id, organisation: v.organisation, auteur: v.id, sens: 'offre', objet: 'matiere', dechet: 'metaux', kg: 900, regime, ville: '69200 Vénissieux', note: '', tel: '', prix: 10, portee: 'tous', statut: 'conclu', preneur: a.organisation, preneurPar: a.id, concluLe: Date.now(), kgReel: 850, cree: Date.now() });
  const E = objets(await lit(k.patron, 'entrants')); assert.deepEqual(E.map(l => [l.Bon, l['Expéditeur'], l['Quantité (t)'], l['Code déchet']]), [['Achat lot-un', 'VENDEUR TEST', '0,850', '17 04 07']]);
  assert.ok(E[0].manque.includes('Transporteur')); assert.equal((await lit(vendeur, 'entrants')).lignes.length, 0);
});
