import test from 'node:test';
import assert from 'node:assert/strict';
import { lance, MDP } from './outils.js';
import { verifieOppositions } from '../src/oppositions.js';
import { chargeProspects, rangLoueur } from '../src/prospects.js';
import { chargeChantiers } from '../src/pistes.js';
import { jourDe } from '../src/metier.js';

const LISTE = 'siren,nom,cp,ville\n000000001,REFUSE,69400,X\n000000002,ACCEPTE,69400,X\n000000003,INCONNUE,69400,X\n000000004,MASQUEE,69400,X';
const permis = n => ({ entity_id: 't:' + n, kind: 'demolition', owner: 'M' + n, siren: '00000000' + n, address: 'RUE', postcode: '69200', town: 'VENISSIEUX', granted: jourDe(Date.now()) });
const base = { '000000001': { opposition_diffusion_commerciale: true, statut_diffusion: 'O' }, '000000002': { opposition_diffusion_commerciale: false, statut_diffusion: 'O' }, '000000004': { opposition_diffusion_commerciale: false, statut_diffusion: 'P' } };
const api = vus => async url => { const s = new URL(url).searchParams.get('q'); vus.push(s); return Response.json({ results: base[s] ? [{ siren: s, ...base[s] }] : [{ siren: '999999999', opposition_diffusion_commerciale: false }] }); };
const monte = async () => {
  const A = await lance(), op = A.visiteur(); A.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Op', email: 'op@exemple.fr', profils: '[]', cree: 1 });
  await op.post('/api/lien/utiliser', { jeton: A.comptes.creeLien('op').split('/').at(-1), mdp: MDP });
  const loueur = await A.entreprise(); await loueur.agit('placerDepot', { adresse: '69200 Vénissieux' });
  chargeProspects(A.db, LISTE); chargeChantiers(A.db, [1, 2, 3].map(permis));
  return { A, op, loueur, prospects: async (vue = 'contacter') => (await op.appel('GET', '/api/prospects?vue=' + vue)).prospects, pistes: async (vue = 'contacter') => (await loueur.appel('GET', '/api/pistes?vue=' + vue)).pistes };
};

test('une entreprise qui refuse le démarchage disparaît des deux écrans, et ne revient pas', async () => {
  const { A, prospects, pistes } = await monte(), vus = [];
  assert.ok((await prospects()).every(p => p.accord === null)); assert.ok((await pistes()).every(p => p.accord === null));
  assert.deepEqual(await verifieOppositions(A.db, { requete: api(vus), pause: 0 }), { verifiees: 4, opposees: 2, inconnues: 1 });
  const voit = L => L.map(p => [p.nom, p.accord]);
  assert.deepEqual(voit(await prospects()), [['ACCEPTE', true], ['INCONNUE', null]]); assert.deepEqual(voit(await pistes()), [['M2', true], ['M3', null]]);
  assert.equal(chargeProspects(A.db, LISTE).opposees, 2); chargeChantiers(A.db, [1, 2, 3].map(permis), Date.now() + 1);
  assert.equal((await prospects()).length, 2); assert.equal((await pistes()).length, 2); assert.equal(A.db.un('SELECT count(*) AS n FROM chantiers').n, 2);
  await verifieOppositions(A.db, { requete: api(vus), pause: 0 }); assert.equal(vus.length, 4);
  await A.ferme();
});

test('un suivi déjà commencé reste, avec un avertissement, sans nouveau contact', async () => {
  const { A, op, loueur, prospects, pistes } = await monte();
  await op.agit('suivreProspect', { siren: '000000001', statut: 'contactee', note: 'Appelé' }); await loueur.agit('suivrePiste', { ref: 't:1', statut: 'contactee' });
  await verifieOppositions(A.db, { requete: api([]), pause: 0 });
  assert.equal((await prospects('contactees'))[0].accord, false); assert.equal((await pistes('contactees'))[0].accord, false);
  assert.equal((await op.agit('suivreProspect', { siren: '000000001', statut: 'contacter' })).code, 409);
  assert.equal((await op.agit('suivreProspect', { siren: '000000001', statut: 'contactee', note: 'Refuse' })).code, 200);
  await loueur.agit('suivrePiste', { ref: 't:1', statut: 'contacter' }); assert.ok(!(await pistes()).some(p => p.ref === 't:1'));
  assert.equal((await loueur.agit('suivrePiste', { ref: 't:1', statut: 'contactee' })).code, 409);
  await A.ferme();
});

test('une panne de la base officielle arrête la vérification sans rien inventer', async () => {
  const { A, prospects } = await monte();
  await assert.rejects(verifieOppositions(A.db, { requete: async () => new Response('', { status: 503 }), pause: 0 }), /ne répond pas/);
  assert.equal((await prospects()).length, 4); await A.ferme();
});

test('un groupe ou un logiciel déjà en place fait baisser un loueur', () => {
  const f = { bennes: true, camions: 18, pme: true, lu: true }, seul = rangLoueur(f), equipe = rangLoueur({ ...f, logiciel: 'EcoREC' }), groupe = rangLoueur({ ...f, groupe: true });
  assert.ok(seul.points > groupe.points && groupe.points > equipe.points - 30); assert.deepEqual(equipe.freins, ['il utilise déjà EcoREC']);
});
