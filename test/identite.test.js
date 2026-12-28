import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, sirenTest, siretTest, MDP } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());

const NEUF = 'nouveau-mot-de-passe', moi = async v => (await v.etat()).moi.id;
const reprend = async (v, code, mdp = NEUF) => (await v.post('/api/reprise', { mdp, code })).code;
const monte = async () => {
  const loueur = await A.entreprise('Loueur'), { id: fiche } = await loueur.agit('ajouterClient', { nom: 'BTP Visé' });
  return { loueur, fiche, faux: await A.invite(loueur, ['siege'], fiche), vrai: await A.invite(loueur, ['siege'], fiche) };
};
const attente = async (op, v) => { const id = await moi(v); return (await op.etat()).identites.find(x => x.utilisateur === id); };

test('un faux siège ouvert par le loueur ne prend pas la main avant le vrai chantier', async () => {
  const { loueur, faux, vrai, fiche } = await monte(), op = await A.operateur(), siren = sirenTest();
  assert.equal(await reprend(faux), 403); assert.equal(await reprend(faux, 'AAAAA-AAAAA'), 403);
  await faux.agit('demanderVerification', { siren }); assert.equal(await reprend(faux), 403, 'demander ne suffit pas');
  const d = await attente(op, faux); assert.equal(d.gerant, 'Loueur'); assert.equal(d.siren, siren);
  // Le code dicté au vrai siège ne sert ni au faux, ni au loueur.
  const code = await A.codeIdentite(vrai, siren);
  assert.equal(await reprend(faux, code), 403); assert.equal(await reprend(loueur, code), 403);
  assert.equal((await faux.agit('creerCode')).code, 409); assert.equal((await faux.agit('prouverIdentite', { code })).code, 409);
  assert.equal(await reprend(vrai, code.toLowerCase().replace('-', ' ')), 200);
  assert.equal((await faux.etat()).code, 401); assert.equal((await vrai.etat()).identite.siren, siren);
  assert.equal((await op.etat()).identites.length, 0, 'les autres demandes de cette entreprise tombent');
  assert.equal((await loueur.agit('inviter', { nom: 'X', email: 'x@exemple.fr', profils: ['siege'], client: fiche })).code, 400);
  assert.equal((await loueur.etat()).clients[0].verifie, 1);
});

test('un code expiré, remplacé ou refusé ne marche plus', async () => {
  const { vrai } = await monte(), op = await A.operateur(), id = await moi(vrai), siren = sirenTest(), ancien = await A.codeIdentite(vrai, siren), contact = '01 00 00 00 00, annuaire';
  const { codeIdentite: neuf } = await op.agit('codeIdentite', { id, siren, contact });
  assert.equal(await reprend(vrai, ancien), 403);
  A.db.fait('UPDATE verifications SET expire=1 WHERE utilisateur=?', id);
  assert.equal(await reprend(vrai, neuf), 403); assert.equal((await vrai.etat()).identite.demande.statut, 'attente');
  const { codeIdentite: dernier } = await op.agit('codeIdentite', { id, siren, contact });
  assert.equal((await op.agit('refuserIdentite', { id })).code, 400); await op.agit('refuserIdentite', { id, motif: 'Inconnu au siège' });
  assert.equal(await reprend(vrai, dernier), 403); assert.equal((await vrai.etat()).identite.demande.motif, 'Inconnu au siège');
  assert.ok(!A.db.tous('SELECT reponse FROM operations').some(o => o.reponse.includes('codeIdentite')), 'le code n’est pas gardé en clair');
});

test('seule la plateforme donne un code, et seul le siège en demande un', async () => {
  const { loueur, fiche, vrai } = await monte(), op = await A.operateur(), chef = await A.invite(loueur, ['chef'], fiche), id = await moi(vrai), siren = sirenTest();
  for (const v of [loueur, chef, op]) assert.equal((await v.agit('demanderVerification', { siren })).code, 403);
  assert.equal((await vrai.agit('demanderVerification', { siren: '123456789' })).code, 400);
  await vrai.agit('demanderVerification', { siren });
  for (const v of [loueur, vrai]) { assert.equal((await v.agit('codeIdentite', { id, contact: 'x' })).code, 403); assert.equal((await v.agit('refuserIdentite', { id, motif: 'x' })).code, 403); }
  assert.equal((await op.agit('codeIdentite', { id, siren })).code, 400, 'il faut dire comment l’entreprise a été jointe');
  assert.equal((await chef.etat()).identite, undefined); assert.ok(!JSON.stringify(await loueur.etat()).includes(siren));
});

test('une entreprise n’a qu’un compte vérifié', async () => {
  const un = await monte(), deux = await monte(), siren = sirenTest(), op = await A.operateur();
  const avant = await A.codeIdentite(deux.vrai, siren);
  assert.equal(await reprend(un.vrai, await A.codeIdentite(un.vrai, siren)), 200);
  assert.equal(await reprend(deux.vrai, avant), 409);
  assert.equal((await attente(op, deux.vrai)).deja, true);
  assert.equal((await op.agit('codeIdentite', { id: await moi(deux.vrai), siren, contact: 'x' })).code, 409);
});

test('un faux client inscrit seul ne récupère pas les commandes d’une fiche', async () => {
  const { loueur, fiche, vrai } = await monte(); await loueur.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 });
  await vrai.agit('commander', demande());
  const seul = await A.entreprise('BTP Visé', 'chantier'), { codeLoueur: code } = await seul.agit('creerCode');
  assert.match((await loueur.agit('relierClient', { code, client: fiche })).erreur, /n’est pas vérifiée/);
  assert.equal((await seul.etat()).commandes.length, 0); assert.equal((await vrai.etat()).code, 200, 'un refus ne ferme rien');
  const siren = sirenTest(), note = s => loueur.agit('modifierClient', { id: fiche, facturation: { siret: siretTest(s) } });
  assert.equal((await seul.agit('prouverIdentite', { code: await A.codeIdentite(seul, siren) })).code, 200);
  assert.match((await loueur.agit('relierClient', { code, client: fiche })).erreur, /Note d’abord le SIRET/);
  await note(sirenTest()); assert.match((await loueur.agit('relierClient', { code, client: fiche })).erreur, /n’est pas celui/);
  assert.equal((await seul.etat()).commandes.length, 0); assert.equal((await vrai.etat()).code, 200, 'un refus ne ferme rien');
  await note(siren); await vrai.agit('ouvrirTicket', { sujet: 'Autre demande', texte: 'Bonjour' });
  assert.equal((await loueur.agit('relierClient', { code, client: fiche })).code, 200, 'le même code sert encore');
  assert.equal((await seul.etat()).commandes.length, 1);
});

test('un accès retiré puis redonné repart sans son ancien code', async () => {
  const { loueur, fiche, vrai } = await monte(), id = await moi(vrai), { email } = (await vrai.etat()).moi, code = await A.codeIdentite(vrai);
  await loueur.agit('retirerAcces', { id });
  const { lien } = await loueur.agit('inviter', { nom: 'X', email, profils: ['siege'], client: fiche });
  await vrai.post('/api/lien/utiliser', { jeton: lien.split('/').at(-1), mdp: MDP });
  assert.equal(await reprend(vrai, code), 403);
});

test('le code vaut pour le SIREN que la plateforme a appelé', async () => {
  const { vrai } = await monte(), op = await A.operateur(), id = await moi(vrai), un = sirenTest(), deux = sirenTest(), contact = '01 00 00 00 00, annuaire';
  await vrai.agit('demanderVerification', { siren: un }); const vue = await attente(op, vrai);
  await vrai.agit('demanderVerification', { siren: deux });
  assert.equal((await op.agit('codeIdentite', { id, siren: vue.siren, contact })).code, 409); assert.equal((await op.agit('codeIdentite', { id, contact })).code, 409);
  assert.equal((await attente(op, vrai)).statut, 'attente');
  const { codeIdentite } = await op.agit('codeIdentite', { id, siren: deux, contact });
  assert.equal(await reprend(vrai, codeIdentite), 200); assert.equal((await vrai.etat()).identite.siren, deux);
});
