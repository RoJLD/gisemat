import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain, sirenTest } from './outils.js';
import { siretValide } from '../src/clients.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
/** Un SIRET inventé avec une clé juste, et le numéro de TVA qui va avec. */
const siretDe = siren => { for (let n = 1; ; n++) { const s = siren + String(n).padStart(5, '0'); if (siretValide(s)) return s; } };
const tvaDe = siren => 'FR' + String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, '0') + siren;
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-101', vol: 8, nb: 5 }); await patron.agit('ajouterBennes', { num: 'B-201', vol: 10, nb: 5 });
  const { id } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), { id: autre } = await patron.agit('ajouterClient', { nom: 'Autre client' });
  return { patron, id, autre, chef: await A.invite(patron, ['chef'], id), siege: await A.invite(patron, ['siege'], id), voit: async (v = patron) => (await v.etat()).clients.find(c => c.id === id) };
};

test('la fiche garde de quoi facturer, et chaque ancienne valeur', async () => {
  const { patron, id, autre, voit } = await monte(), siren = sirenTest(), siret = siretDe(siren);
  const facturation = { raison: 'BTP EXEMPLE SAS', siret: siret.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3 '), adresse: '1 rue du Test, 69000 Lyon', tva: tvaDe(siren), email: 'Compta@exemple.fr', delai: 45 };
  assert.equal((await patron.agit('modifierClient', { id, nom: 'BTP Exemple Lyon', facturation })).code, 200);
  const c = await voit(); assert.equal(c.nom, 'BTP Exemple Lyon'); assert.deepEqual(c.facturation, { raison: 'BTP EXEMPLE SAS', siret, siren, adresse: facturation.adresse, tva: facturation.tva, email: 'compta@exemple.fr', delai: 45 });
  await patron.agit('modifierClient', { id, facturation: { delai: 30 } }); assert.equal((await voit()).facturation.raison, 'BTP EXEMPLE SAS', 'le reste ne bouge pas');
  const { changements } = await patron.appel('GET', '/api/fiche?type=client&id=' + id);
  assert.deepEqual([changements[0].detail, changements[0].par], ['Délai de paiement : 30 jours, avant 45 jours', 'Patron']); assert.match(changements.at(-1).detail, /avant BTP Exemple$/);
  assert.match((await patron.agit('modifierClient', { id: autre, facturation: { siret } })).erreur, /déjà celui de BTP Exemple Lyon/); assert.match((await patron.agit('modifierClient', { id: autre, nom: 'btp exemple lyon' })).erreur, /déjà un client/);
  assert.match((await patron.agit('modifierClient', { id })).erreur, /Rien n’a changé/);
});

test('une fiche mal remplie est refusée', async () => {
  const { patron, id } = await monte(), siren = sirenTest(), autre = sirenTest();
  for (const facturation of [{ siret: '123' }, { siret: siretDe(siren).slice(0, 13) + 'x' }, { email: 'pas un e-mail' }, { delai: 61 }, { delai: 1.5 }, { delai: '30' }, { raison: 3 }, { raison: 'x'.repeat(201) }, { tva: 'FR00' }, { siret: siretDe(siren), tva: tvaDe(autre) }])
    assert.equal((await patron.agit('modifierClient', { id, facturation })).code, 400, JSON.stringify(facturation).slice(0, 60));
  for (const tarifs of [{ camions: 3 }, { v8: -1 }, { v8: '200' }, { v8: 200.5 }, { v8: 100, metaux: -200 }, { __proto__x: 1 }]) assert.equal((await patron.agit('modifierClient', { id, tarifs })).code, 400, JSON.stringify(tarifs));
  assert.ok(siretValide('35600000000047'), 'la règle de La Poste'); assert.ok(!siretValide('35600000000046'));
});

test('le SIRET doit être celui de l’entreprise vérifiée', async () => {
  const { patron, id, siege } = await monte(), siren = sirenTest();
  A.db.fait('UPDATE organisations SET siren=?, verifieLe=1 WHERE id=(SELECT organisation FROM clients WHERE id=?)', siren, id);
  assert.match((await patron.agit('modifierClient', { id, facturation: { siret: siretDe(sirenTest()) } })).erreur, /vérifiée/); assert.equal((await patron.agit('modifierClient', { id, facturation: { siret: siretDe(siren) } })).code, 200);
  assert.ok(!JSON.stringify(await siege.etat()).includes('facturation'));
});

test('le prix négocié remplace la grille, du devis à la pesée', async () => {
  const { patron, id, autre, chef } = await monte();
  await chef.agit('commander', demande()); await patron.agit('modifierClient', { id, tarifs: { v8: 250, bois: 0, prio: 0, location: 5, supAutres: 100, melange: 50 } });
  await chef.agit('commander', demande({ prio: true })); await patron.agit('commander', demande({ client: autre, source: 'Téléphone' }));
  const L = (await patron.etat()).commandes, prix = L.map(c => c.prix).sort(); assert.deepEqual(prix, [250, 310, 310], 'l’ancienne commande et l’autre client gardent la grille');
  const { id: cde } = L.find(c => c.prix === 250); assert.equal(L.find(c => c.prix === 250).locJour, 5);
  assert.equal((await patron.agit('corriger', { id: cde, dechet: 'melange' })).prix, 300); await patron.agit('corriger', { id: cde, dechet: 'bois' });
  await patron.agit('poser', { id: cde, num: 'B-101' }); await patron.agit('demanderEnlevement', { id: cde, jour: demain(), creneau: 1, prio: true }); await patron.agit('enlever', { id: cde, num: 'B-101' });
  await patron.agit('peserPlein', { id: cde, kg: 15000 }); await patron.agit('peserVide', { id: cde, kg: 12000, constate: 'melange', bonEtat: true });
  const c = (await patron.etat()).commandes.find(x => x.id === cde); assert.deepEqual([c.prixPrioEnl, c.surpoids, c.tri], [0, 100, 50]);
  await patron.agit('modifierClient', { id, tarifs: { v8: null } }); await patron.agit('regler', { v8: 295 }); await chef.agit('commander', demande({ creneau: 0 }));
  assert.ok((await patron.etat()).commandes.some(x => x.prix === 295), 'une ligne vidée suit de nouveau la grille');
});

test('les prix négociés restent entre le loueur et le siège du client', async () => {
  const { patron, id, chef, siege } = await monte(); await patron.agit('modifierClient', { id, tarifs: { v8: 237, incAutres: 3 } });
  const bureau = await A.invite(patron, ['chantiers']), camions = await A.invite(patron, ['camions']), chauffeur = await A.invite(patron, ['chauffeur']), exploitation = await A.invite(patron, ['exploitation']);
  assert.equal((await siege.etat()).loueurs[0].tarifs.v8, 237); assert.equal((await siege.etat()).loueurs[0].negocie, true); assert.equal((await bureau.etat()).clients.find(c => c.id === id).tarifs.v8, 237);
  await chef.agit('commander', demande()); const [{ id: cde }] = (await chef.etat()).commandes;
  const deux = await A.entreprise('Deux'); await deux.agit('ajouterBennes', { num: 'D-1', vol: 8, nb: 2 }); await patron.agit('relierConfrere', { code: (await deux.agit('codeConfrere')).codeLoueur });
  await patron.agit('confier', { id: cde, zone: '69000 Lyon', prix: 200 }); await deux.agit('prendre', { id: (await deux.etat()).besoins[0].id });
  for (const [qui, v] of Object.entries({ chef, camions, chauffeur, exploitation, deux })) {
    const E = await v.etat(); assert.ok(!/\b237\b|negocie/.test(JSON.stringify(E)), qui); assert.ok(E.commandes.every(c => !('tonnesIncluses' in c)), qui);
    const f = await v.appel('GET', '/api/fiche?type=client&id=' + id); if (qui === 'camions') assert.ok(!/\b237\b/.test(JSON.stringify(f))); else assert.ok([403, 404].includes(f.code), qui);
    assert.ok([403, 400].includes((await v.agit('modifierClient', { id, tarifs: { v8: 1 } })).code), qui);
  }
  assert.equal((await siege.agit('modifierClient', { id, tarifs: { v8: 1 } })).code, 403);
});

test('une benne reprise du tableur suit les prix négociés du client déjà connu', async () => {
  const { patron, id } = await monte(); await patron.agit('modifierClient', { id, tarifs: { v8: 240, location: 5 } });
  const pose = new Date(Date.now() - 3 * 864e5).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  assert.equal((await patron.agit('importer', { location: 'reprise', texte: `Benne\tTaille\tClient\tAdresse\tPosée le\tDéchet\nR-1\t8\tBTP Exemple\t5 rue du Test, 69000 Lyon\t${pose}\tBois` })).code, 200);
  const c = (await patron.etat()).commandes.find(x => x.num === 'R-1'); assert.deepEqual([c.prix, c.locJour, c.client], [260, 5, id]);
});
