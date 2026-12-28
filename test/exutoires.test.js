import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, sirenTest } from './outils.js';
import { siretValide } from '../src/clients.js';
import { finalDe } from '../src/exutoires.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const siretTest = () => { const s = sirenTest(); for (let n = 1; ; n++) if (siretValide(s + String(n).padStart(5, '0'))) return s + String(n).padStart(5, '0'); };
const site = (o = {}) => ({ nom: 'Centre de tri Exemple', siret: siretTest(), adresse: '3 rue du Test, 69800 Saint-Priest', traitements: { bois: { code: 'R3' }, melange: { code: 'R12', final: 'valorisation' } }, ...o });
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 3 });
  const { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], client), chauffeur = await A.invite(patron, ['chauffeur']);
  await siege.agit('commander', demande()); const [{ id }] = (await patron.etat()).commandes;
  await chauffeur.agit('poser', { id, num: 'B-1' }); await patron.agit('demanderEnlevement', { id, jour: demain(), creneau: 1 }); await chauffeur.agit('enlever', { id, num: 'B-1' });
  const { id: exutoire } = await patron.agit('enregistrerExutoire', site());
  return { patron, siege, chauffeur, id, exutoire, bon: { id, exutoire, plein: 15000, vide: 12000, ticket: 'T-42', constate: 'bois', bonEtat: true }, voit: async (v = patron) => (await v.etat()).commandes.find(c => c.id === id) };
};

test('le chauffeur vide la benne à l’exutoire, sans passer par le dépôt', async () => {
  const { patron, siege, chauffeur, bon, voit } = await monte();
  assert.equal((await voit(chauffeur)).statut, 'enlevee'); assert.equal((await chauffeur.etat()).exutoires.length, 1);
  assert.equal((await chauffeur.agit('viderExutoire', bon)).net, 3000);
  const c = await voit(); assert.deepEqual([c.statut, c.net, c.surpoids, c.ticket, c.exutoireNom, c.traitement, c.traitementFinal, c.pleinPar], ['terminee', 3000, 160, 'T-42', 'Centre de tri Exemple', 'R3', 'recyclage', 'exutoire']);
  assert.equal((await voit(siege)).exutoireNom, 'Centre de tri Exemple', 'le client sait où va son déchet'); assert.equal(await voit(chauffeur), undefined);
  const E = await patron.etat(); assert.equal(E.stock.bois.entre, 0, 'la matière n’entre pas au dépôt'); assert.equal(E.bennes.find(b => b.num === 'B-1').etat, 'libre'); assert.match(E.sms[0].texte, /3000 kg net/);
  assert.ok((await patron.appel('GET', '/api/fiche?type=commande&id=' + bon.id)).etapes.some(e => e.quoi === 'Vidage à l’exutoire'));
});

test('un vidage impossible est refusé', async () => {
  const { patron, siege, chauffeur, bon } = await monte(), autre = await A.entreprise('Autre'), { id: sien } = await autre.agit('enregistrerExutoire', site());
  assert.equal((await siege.agit('viderExutoire', bon)).code, 403); assert.equal((await autre.agit('viderExutoire', { ...bon, exutoire: sien })).code, 404);
  for (const [o, code] of [[{ exutoire: sien }, 404], [{ exutoire: 'x' }, 404], [{ plein: 12000 }, 400], [{ vide: 0 }, 400], [{ plein: '15000' }, 400], [{ constate: 'or' }, 400]]) assert.equal((await chauffeur.agit('viderExutoire', { ...bon, ...o })).code, code, JSON.stringify(o));
  await patron.agit('peserPlein', { id: bon.id, kg: 15000 }); assert.equal((await chauffeur.agit('viderExutoire', bon)).code, 409);
});

test('un exutoire se contrôle, se modifie et se retire sans perdre les vidages', async () => {
  const { patron, chauffeur, bon, exutoire, voit } = await monte();
  assert.equal((await chauffeur.agit('enregistrerExutoire', site({ nom: 'X' }))).code, 403);
  for (const o of [{ siret: '123' }, { adresse: '' }, { traitements: { bois: { code: 'Z9' } } }, { traitements: { bois: { code: 'D1', final: 'recyclage' } } }, { traitements: { bois: { code: 'R3', final: 'elimination' } } }]) assert.equal((await patron.agit('enregistrerExutoire', site({ nom: 'Y', ...o }))).code, 400, JSON.stringify(o));
  assert.match((await patron.agit('enregistrerExutoire', site())).erreur, /déjà un exutoire/);
  await chauffeur.agit('viderExutoire', bon); await patron.agit('enregistrerExutoire', { ...site({ traitements: { bois: { code: 'R1' } } }), id: exutoire });
  assert.equal((await voit()).traitement, 'R3', 'le traitement noté ce jour-là reste');
  assert.match(A.db.un("SELECT detail FROM journal WHERE objet=? AND quoi='Exutoire changé'", exutoire).detail, /Bois R1.*avant.*Bois R3/);
  await patron.agit('retirerExutoire', { id: exutoire }); assert.equal((await patron.etat()).exutoires.length, 0); assert.equal((await voit()).exutoireNom, 'Centre de tri Exemple');
  assert.deepEqual(['R1', 'R5', 'R12', 'R13', 'D13', undefined].map(finalDe), ['valorisation', 'recyclage', '', '', 'elimination', '']);
});

test('un bon d’exutoire se corrige avec sa trace', async () => {
  const { patron, chauffeur, bon, voit } = await monte(), { id: deux } = await patron.agit('enregistrerExutoire', site({ nom: 'Décharge Exemple', traitements: { melange: { code: 'D5' } } }));
  await chauffeur.agit('viderExutoire', bon); await patron.agit('corrigerPesee', { id: bon.id, plein: 15500, vide: 12000, constate: 'melange', exutoire: deux, ticket: 'T-43' });
  const c = await voit(); assert.deepEqual([c.net, c.exutoireNom, c.ticket, c.traitement, c.traitementFinal], [3500, 'Décharge Exemple', 'T-43', 'D5', 'elimination']);
  const L = (await patron.appel('GET', '/api/fiche?type=commande&id=' + bon.id)).etapes.map(e => e.quoi + ' ' + e.detail); assert.ok(L.some(e => /Exutoire corrigé Avant : Centre de tri Exemple/.test(e))); assert.ok(L.some(e => /Numéro de bon corrigé Avant : T-42/.test(e)));
});

test('une sortie du dépôt peut partir vers un exutoire', async () => {
  const { patron, bon, exutoire } = await monte(), { id: camion } = await patron.agit('ajouterCamion', { nom: 'Camion 1', plaque: 'ZZ-001-ZZ' });
  await patron.agit('peserPlein', { id: bon.id, kg: 15000 }); await patron.agit('peserVide', { id: bon.id, kg: 12000, constate: 'bois', bonEtat: true });
  assert.equal((await patron.agit('sortirMatiere', { dechet: 'bois', kg: 1000, exutoire, ticket: 'T-9', camion })).code, 200);
  const E = await patron.etat(), s = E.sorties[0]; assert.deepEqual([s.vers, s.ticket, s.traitement, s.traitementFinal, s.camion], ['Centre de tri Exemple', 'T-9', 'R3', 'recyclage', camion]); assert.equal(E.stock.bois.reste, 2000);
  assert.equal((await patron.agit('sortirMatiere', { dechet: 'bois', kg: 1000, vers: 'Acheteur' })).code, 200); assert.equal((await patron.agit('sortirMatiere', { dechet: 'bois', kg: 1, vers: 'A', camion: 'x' })).code, 404);
});
