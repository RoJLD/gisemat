import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { lance, demande, MDP } from './outils.js';

let A;
before(async () => { A = await lance(); });
after(() => A.ferme());
const refus = async (r, code, texte) => { const x = await r; assert.equal(x.code, code, JSON.stringify(x)); if (texte) assert.match(x.erreur, texte); };
const passe = async (v, role) => assert.equal((await v.post('/api/role', { role })).code, 200);
/** Un loueur qui est aussi recyclerie, avec un responsable qui ne travaille qu'à la recyclerie. */
const double = async () => {
  const patron = await A.entreprise(); assert.equal((await patron.agit('ajouterRole', { role: 'recyclerie' })).code, 200);
  await passe(patron, 'recyclerie'); const responsable = await A.invite(patron, ['responsable']); await passe(patron, 'loueur');
  return { patron, responsable };
};

test('ajouter une activité ouvre sa vue, sans rien changer à la première', async () => {
  const patron = await A.entreprise(); let e = await patron.etat();
  assert.deepEqual(e.moi.roles.map(r => r.role), ['loueur']); assert.deepEqual(e.activites.map(a => a.role), ['chantier', 'recyclerie']);
  await patron.agit('ajouterRole', { role: 'chantier' }); e = await patron.etat();
  assert.equal(e.moi.role, 'loueur'); assert.ok(e.bennes); assert.deepEqual(e.moi.roles.map(r => r.role), ['loueur', 'chantier']); assert.deepEqual(e.activites.map(a => a.role), ['recyclerie']);
  await passe(patron, 'chantier'); e = await patron.etat();
  assert.equal(e.moi.role, 'chantier'); assert.ok(!('bennes' in e) && !('clients' in e)); assert.deepEqual(e.loueurs, []);
  await refus(patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 }), 403);
  await refus(patron.agit('ajouterRole', { role: 'loueur' }), 409); await refus(patron.agit('ajouterRole', { role: 'constructor' }), 400);
  await refus(patron.post('/api/role', { role: 'recyclerie' }), 403);
});

test('l’entreprise loue chez un autre loueur, mais pas chez elle', async () => {
  const patron = await A.entreprise('Bennes Doubles'), autre = await A.entreprise('Bennes Voisines');
  await patron.agit('ajouterRole', { role: 'chantier' }); await passe(patron, 'chantier');
  let { codeLoueur } = await patron.agit('creerCode'); await passe(patron, 'loueur');
  await refus(patron.agit('relierClient', { code: codeLoueur }), 400, /ta propre entreprise/);
  // Le refus n'a pas usé le code.
  assert.equal((await autre.agit('relierClient', { code: codeLoueur })).code, 200);
  await autre.agit('ajouterBennes', { num: 'V-1', vol: 8, nb: 2 });
  await passe(patron, 'chantier'); assert.equal((await patron.agit('commander', demande())).code, 200); assert.equal((await patron.etat()).commandes.length, 1);
  await passe(patron, 'loueur'); assert.equal((await patron.etat()).commandes.length, 0, 'ce n’est pas une commande de ses clients');
});

test('le code d’inscription est demandé aussi pour une activité de plus', async () => {
  const B = await lance({ codeInscription: 'sesame' });
  try {
    const v = B.visiteur(); await v.post('/api/inscription', { entreprise: 'R', role: 'recyclerie', nom: 'P', email: 'r@exemple.fr', mdp: MDP, code: 'sesame' });
    await refus(v.agit('ajouterRole', { role: 'loueur' }), 403, /code/); await refus(v.agit('ajouterRole', { role: 'loueur', code: 'non' }), 403);
    assert.equal((await v.agit('ajouterRole', { role: 'loueur', code: 'sesame' })).code, 200);
  } finally { await B.ferme(); }
});

test('un collègue garde son compte, et chaque activité a ses accès', async () => {
  const { patron, responsable } = await double(), chauffeur = await A.invite(patron, ['chauffeur']), { moi } = await chauffeur.etat();
  await refus(chauffeur.agit('ajouterRole', { role: 'chantier' }), 403);
  const r = await responsable.agit('inviter', { nom: 'X', email: moi.email, profils: ['acheteur'] }); assert.equal(r.collegue, moi.nom); assert.ok(!('lien' in r));
  await refus(responsable.agit('inviter', { nom: 'X', email: moi.email, profils: ['acheteur'] }), 409);
  assert.deepEqual((await responsable.etat()).equipe.find(p => p.id === moi.id).profils, ['acheteur']);
  assert.deepEqual((await patron.etat()).equipe.find(p => p.id === moi.id).profils, ['chauffeur']);
  await passe(chauffeur, 'recyclerie'); assert.equal((await chauffeur.etat()).moi.droits.matiere, 2); assert.equal((await chauffeur.etat()).moi.droits.camions, 0);
  // Un lien ouvre tout le compte : celui qui ne gère qu'une des deux activités ne peut pas en créer.
  await refus(responsable.agit('nouveauLien', { id: moi.id }), 403, /ne gères pas/); assert.ok((await patron.agit('nouveauLien', { id: moi.id })).lien);
  const lui = (await patron.etat()).moi.id; await refus(responsable.agit('nouveauLien', { id: lui }), 403); 
  const res = (await responsable.etat()).moi.id; await refus(patron.agit('retirerAcces', { id: res }), 404); await refus(patron.agit('nouveauLien', { id: res }), 404);
  // Retirer le premier rôle laisse l'autre, retirer le dernier ferme le compte.
  await patron.agit('retirerAcces', { id: moi.id }); const e = await chauffeur.etat(); assert.equal(e.moi.role, 'recyclerie'); assert.deepEqual(e.moi.roles.map(x => x.role), ['recyclerie']);
  assert.ok(!(await patron.etat()).equipe.some(p => p.id === moi.id));
  await responsable.agit('retirerAcces', { id: moi.id }); assert.equal((await chauffeur.etat()).code, 401);
  assert.equal(A.db.un('SELECT count(*) AS n FROM casquettes WHERE utilisateur=?', moi.id).n, 0);
});

test('chaque activité garde quelqu’un pour la gérer', async () => {
  const { patron, responsable } = await double(), lui = (await patron.etat()).moi.id, elle = (await responsable.etat()).moi.id;
  await refus(patron.agit('retirerAcces', { id: lui }), 400, /au moins une personne/);
  assert.equal((await responsable.agit('retirerAcces', { id: elle })).code, 200);
  await passe(patron, 'recyclerie'); await refus(patron.agit('retirerAcces', { id: lui }), 400, /au moins une personne/); await refus(patron.agit('changerProfils', { id: lui, profils: ['acheteur'] }), 400);
});

test('une action préparée dans une activité ne part pas au nom de l’autre', async () => {
  const { patron } = await double();
  await passe(patron, 'recyclerie'); await refus(patron.agit('ouvrirTicket', { sujet: 'x', texte: 'y' }, { role: 'loueur' }), 409, /changé d’activité/);
  await passe(patron, 'loueur'); assert.equal((await patron.agit('ajouterBennes', { num: 'B-1', vol: 8, nb: 1 }, { role: 'loueur' })).code, 200);
});

test('un loueur aussi recyclerie n’a qu’un stock', async () => {
  const { patron, responsable } = await double(), op = await A.operateur(); await op.agit('ouvrirMarche', { ouvert: true });
  const lot = { objet: 'matiere', sens: 'offre', dechet: 'bois', kg: 100, regime: 'dechet', ville: '69200 Vénissieux', prix: 10, tel: '' };
  await refus(responsable.agit('publierLot', lot), 400, /en stock/);
  const org = A.db.un('SELECT organisation FROM utilisateurs WHERE id=?', (await patron.etat()).moi.id).organisation; A.db.ajoute('sorties', { prestataire: org, dechet: 'bois', kg: -500, vers: 'Essai', par: 'Essai', le: Date.now() });
  assert.equal((await responsable.agit('publierLot', lot)).code, 200); assert.equal((await patron.etat()).stock.bois.annonce, 100);
});

test('changer de mot de passe garde l’activité en cours', async () => {
  const { patron } = await double(); await passe(patron, 'recyclerie');
  assert.equal((await patron.post('/api/mot-de-passe', { ancien: MDP, mdp: MDP + '-2' })).code, 200); assert.equal((await patron.etat()).moi.role, 'recyclerie');
});

test('les accès des clients se gèrent depuis l’activité de loueur, pas depuis une autre', async () => {
  const { patron, responsable } = await double(), { id: client } = await patron.agit('ajouterClient', { nom: 'BTP Exemple' }), siege = await A.invite(patron, ['siege'], client), chef = await A.invite(patron, ['chef'], client);
  const { id } = (await siege.etat()).moi, { id: parti, email } = (await chef.etat()).moi; await patron.agit('retirerAcces', { id: parti });
  assert.ok(!(await responsable.etat()).equipe.some(p => p.id === id));
  for (const [type, d] of [['nouveauLien', {}], ['changerProfils', { profils: ['siege'] }], ['retirerAcces', {}]]) await refus(responsable.agit(type, { id, ...d }), 404);
  await refus(responsable.agit('inviter', { nom: 'X', email, profils: ['acheteur'] }), 400, /déjà un compte/);
  assert.ok((await patron.etat()).equipe.some(p => p.id === id)); assert.ok((await patron.agit('nouveauLien', { id })).lien); assert.ok((await patron.agit('inviter', { nom: 'X', email, profils: ['chef'], client })).lien);
});
