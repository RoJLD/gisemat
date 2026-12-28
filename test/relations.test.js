import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, demain } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const monte = async () => {
  const patron = await A.entreprise(); await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 5 });
  const { id } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], id), chef = await A.invite(patron, ['chef'], id), loueur = (await siege.etat()).loueurs[0].id;
  const etat = async (v = patron) => (await v.etat()).commandes.map(c => c.statut).sort();
  return { patron, siege, chef, id, loueur, etat };
};
const refus = async (r, code, texte) => { const x = await r; assert.equal(x.code, code, JSON.stringify(x)); if (texte) assert.match(x.erreur, texte); };

test('la fin d’une relation annule les demandes et laisse finir le reste', async () => {
  const { patron, siege, chef, id, etat } = await monte();
  await chef.agit('commander', demande()); await chef.agit('commander', demande({ sol: 'rue' }));
  const posee = (await patron.etat()).commandes.find(c => c.statut === 'acceptee').id;
  assert.equal((await patron.agit('poser', { id: posee, num: 'B-1' })).code, 200);
  const r = await patron.agit('finirLien', { client: id }); assert.deepEqual([r.annulees, r.enCours], [1, 1]); assert.deepEqual(await etat(), ['annulee', 'posee']);
  await refus(patron.agit('finirLien', { client: id }), 409);
  // Plus de nouvelle commande, d'un côté comme de l'autre, ni par un échange.
  await refus(chef.agit('commander', demande()), 400); await refus(patron.agit('commander', { ...demande(), client: id, source: 'Téléphone' }), 409, /terminée/);
  await refus(chef.agit('demanderEnlevement', { id: posee, jour: demain(), creneau: 1, remplacer: true }), 409, /pas remplacée/);
  // La benne posée va jusqu'à la pesée, et le bon reste lisible des deux côtés.
  await chef.agit('demanderEnlevement', { id: posee, jour: demain(), creneau: 1 }); await patron.agit('enlever', { id: posee, num: 'B-1' });
  await patron.agit('peserPlein', { id: posee, kg: 14000 }); assert.equal((await patron.agit('peserVide', { id: posee, kg: 11000, constate: 'bois', bonEtat: true })).code, 200);
  for (const v of [patron, siege]) { const c = (await v.etat()).commandes.find(c => c.id === posee); assert.deepEqual([c.statut, c.net], ['terminee', 3000]); assert.equal((await v.appel('GET', '/api/fiche?type=commande&id=' + posee)).code, 200); }
});

test('après la fin, le loueur ne touche plus aux accès ni aux prix du client', async () => {
  const { patron, siege, id, loueur } = await monte(), sien = (await siege.etat()).moi.id;
  await patron.agit('finirLien', { client: id });
  for (const [type, d] of [['nouveauLien', { id: sien }], ['retirerAcces', { id: sien }], ['changerProfils', { id: sien, profils: ['chef'] }]]) await refus(patron.agit(type, d), 403, /ne gères plus/);
  await refus(patron.agit('inviter', { nom: 'X', email: 'x@exemple.fr', profils: ['siege'], client: id }), 409);
  await refus(patron.agit('modifierClient', { id, tarifs: { v8: 100 } }), 409);
  assert.equal((await patron.agit('modifierClient', { id, facturation: { raison: 'BTP EXEMPLE SAS' } })).code, 200, 'il reste à facturer');
  assert.ok(!(await patron.etat()).equipe.some(p => p.id === sien));
  const l = (await siege.etat()).loueurs[0]; assert.ok(l.fin); assert.equal(l.finParMoi, false); assert.ok(!('tarifs' in l));
  await refus(siege.appel('GET', `/api/calendrier?vol=8&sol=prive&loueur=${loueur}`), 404);
});

test('celui qui a mis fin peut revenir dessus, l’autre a besoin de son accord', async () => {
  const { patron, siege, chef, id, loueur } = await monte();
  await refus(chef.agit('finirLien', { loueur }), 403); await refus((await A.invite(patron, ['chauffeur'])).agit('finirLien', { client: id }), 403);
  await refus((await A.entreprise()).agit('finirLien', { client: id }), 400);
  await siege.agit('finirLien', { loueur });
  await refus(patron.agit('reprendreLien', { client: id }), 403, /code/); assert.equal((await siege.agit('reprendreLien', { loueur })).code, 200);
  assert.equal((await chef.agit('commander', demande())).code, 200);
  await patron.agit('finirLien', { client: id }); await refus(siege.agit('reprendreLien', { loueur }), 403, /code/); assert.equal((await patron.agit('reprendreLien', { client: id })).code, 200);
  await refus(patron.agit('reprendreLien', { client: id }), 409);
});

test('un nouveau code du client rouvre la même fiche', async () => {
  const patron = await A.entreprise(), siege = await A.entreprise('Chantier Seul', 'chantier'), code = async () => (await siege.agit('creerCode')).codeLoueur;
  const { id } = await patron.agit('relierClient', { code: await code() }), loueur = (await siege.etat()).loueurs[0].id;
  await siege.agit('finirLien', { loueur });
  await refus(patron.agit('ajouterClient', { nom: 'chantier seul' }), 400, /terminée/);
  const { id: autre } = await patron.agit('ajouterClient', { nom: 'Autre' });
  await refus(patron.agit('relierClient', { code: await code(), client: autre }), 400, /Choisis-la/);
  assert.equal((await patron.agit('relierClient', { code: await code() })).id, id); assert.ok(!(await siege.etat()).loueurs[0].fin);
  await refus(patron.agit('relierClient', { code: await code() }), 400, /déjà relié/);
});

test('un tableau ne reprend pas une benne pour un ancien client', async () => {
  const { patron, id } = await monte(); await patron.agit('finirLien', { client: id });
  const r = await patron.agit('importer', { texte: 'Numéro;Taille;Client;Adresse;Date de pose\nB-90;8;BTP Exemple;1 rue du Test, 69000 Lyon;01/12/2026', location: 'pose', essai: true });
  assert.ok(r.erreurs?.some(e => /terminée/.test(e.message)), JSON.stringify(r));
});
