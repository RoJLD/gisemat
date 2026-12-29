import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { lance, MDP } from './outils.js';
import { chargeProspects, chercheLoueurs, rangLoueur, REGIONS } from '../src/prospects.js';

let A, op;
before(async () => {
  A = await lance(); op = A.visiteur();
  A.db.ajoute('utilisateurs', { id: 'op', plateforme: 1, nom: 'Op', email: 'op@exemple.fr', profils: '[]', cree: 1 });
  await op.post('/api/lien/utiliser', { jeton: A.comptes.creeLien('op').split('/').at(-1), mdp: MDP });
});
after(() => A.ferme());
const LISTE = `siren,nom,cp,ville,camions_max,categorie_insee,dirigeant_societe,installations_ademe
000000001,PETIT,69400,VILLEFRANCHE-SUR-SAONE,6,PME,,
000000002,"GRAND, ET FILS",38000,GRENOBLE,20,PME,,Tri
000000003,LOIN,13001,MARSEILLE,20,PME,,
12,MAUVAIS,69400,X,20,PME,,`;
const SITES = `\ufeffsiren,nom,lecture,loue_des_bennes,nombre_de_bennes,outil_en_ligne,telephone,email_generique,pages_lues
000000001,PETIT,site lu,oui,plus de 200,non mentionné,06 12 34 56 78,contact@petit.test,https://petit.test/a ; https://petit.test/
000000009,INCONNU,site lu,oui,,,,,`;
const charge = (...L) => { A.db.fait('DELETE FROM prospects'); A.db.fait('DELETE FROM prospectsRefus'); return L.map(t => chargeProspects(A.db, t)); };
const voit = (q = '', v = op) => v.appel('GET', '/api/prospects?' + q), noms = P => P.prospects.map(p => p.nom);

test('seule la plateforme voit et suit les loueurs à démarcher', async () => {
  charge(LISTE);
  const patron = await A.entreprise(), { id: client } = await patron.agit('ajouterClient', { nom: 'C' });
  for (const v of [patron, await A.invite(patron, ['chantiers']), await A.invite(patron, ['chauffeur']), await A.invite(patron, ['siege'], client)]) {
    assert.equal((await voit('', v)).code, 403); assert.ok(!JSON.stringify(await v.etat()).includes('GRAND'));
    for (const [t, d] of [['suivreProspect', { siren: '000000001', statut: 'contactee' }], ['refusProspect', { siren: '000000001' }], ['leverRefusProspect', { siren: '000000001' }]]) assert.equal((await v.agit(t, d)).code, 403, t);
  }
  assert.equal((await voit('', A.visiteur())).code, 401);
});

test('les listes se complètent par SIREN, sans mobile ni ligne inutilisable', async () => {
  assert.deepEqual(charge(LISTE, SITES), [{ charges: 3, refuses: 0, opposees: 0, ignores: 1 }, { charges: 1, refuses: 0, opposees: 0, ignores: 1 }]);
  const P = await voit(), p = P.prospects[0];
  assert.deepEqual(noms(P), ['PETIT', 'GRAND, ET FILS']); assert.equal(P.region, 'ara');
  assert.deepEqual([p.tel, p.email, p.site, p.ville], [null, 'contact@petit.test', 'https://petit.test/a', 'Villefranche-sur-Saône']); assert.ok(p.raisons.some(r => r.includes('200')));
  assert.deepEqual(noms(await voit('region=pac')), ['LOIN']); assert.equal((await voit('region=france')).nombres.contacter, 3);
  assert.throws(() => chargeProspects(A.db, 'a,b\n1,2'));
});

test('un refus efface la fiche et tient au chargement suivant', async () => {
  charge(LISTE);
  await op.agit('suivreProspect', { siren: '000000002', statut: 'contactee', note: 'À effacer' }); assert.equal((await voit('vue=contactees')).prospects[0].note, 'À effacer');
  assert.equal((await op.agit('refusProspect', { siren: '000000002' })).code, 200);
  assert.equal(chargeProspects(A.db, LISTE).refuses, 1); assert.deepEqual(noms(await voit()), ['PETIT']);
  assert.deepEqual((await voit('vue=ecartees')).refus.map(r => r.nom), ['GRAND, ET FILS']);
  assert.equal(A.db.un('SELECT 1 FROM prospects WHERE siren=?', '000000002'), undefined);
  await op.agit('leverRefusProspect', { siren: '000000002' }); chargeProspects(A.db, LISTE); assert.equal((await voit()).nombres.contacter, 2);
});

test('le suivi reste après un nouveau chargement, et une fiche oubliée 3 ans disparaît', async () => {
  charge(LISTE); await op.agit('suivreProspect', { siren: '000000001', statut: 'sans_interet' }); chargeProspects(A.db, LISTE);
  assert.deepEqual(noms(await voit('vue=ecartees')), ['PETIT']);
  await op.agit('suivreProspect', { siren: '000000001', statut: 'contacter' }); assert.equal((await voit()).nombres.contacter, 2);
  chargeProspects(A.db, LISTE.split('\n').slice(0, 2).join('\n'), Date.now() + 4 * 365 * 864e5); assert.deepEqual(noms(await voit('region=france')), ['PETIT']);
});

test('le rang et les régions', () => {
  assert.equal(rangLoueur({}).points, 0); assert.equal(rangLoueur({ bennes: true, parc: 120, camions: 14, pme: true, lu: true, tri: true }).points, 110);
  const D = Object.values(REGIONS).flatMap(r => r[1].split(' ')); assert.equal(new Set(D).size, D.length); assert.equal(D.length, 97);
});

// Un annuaire inventé, sans réseau.
const lieu = o => ({ etat_administratif: 'A', statut_diffusion_etablissement: 'O', activite_principale: '38.11Z', code_postal: '69400', libelle_commune: 'VILLEFRANCHE-SUR-SAONE', tranche_effectif_salarie: '11', ...o });
const fiche = (siren, nom, o = {}, l = {}) => ({ siren, nom_raison_sociale: nom, etat_administratif: 'A', statut_diffusion: 'O', opposition_diffusion_commerciale: false, categorie_entreprise: 'PME', siege: { departement: '69' }, dirigeants: [{ type_dirigeant: 'personne physique', nom: 'SECRET' }], matching_etablissements: [lieu(l)], ...o });
const cherche = (F, regions = ['ara']) => { const vues = []; return chercheLoueurs(A.db, regions, { directory: { page: async q => { vues.push(q.departement); return { results: F, total_pages: 1 }; } } }).then(b => ({ ...b, vues })); };

test('la recherche dans l’annuaire ajoute des loueurs, sans ceux qui refusent le démarchage ni aucune personne', async () => {
  charge(LISTE); A.db.fait('DELETE FROM oppositions'); await op.agit('refusProspect', { siren: '000000003' });
  const b = await cherche([
    fiche('000000002', 'GRAND, ET FILS', { opposition_diffusion_commerciale: true }), fiche('000000003', 'LOIN'), fiche('000000004', 'NOUVEAU'), fiche('000000005', 'FILIALE', { opposition_diffusion_commerciale: null, dirigeants: [{ type_dirigeant: 'personne morale', qualite: 'Président de SAS' }] }),
    fiche('000000006', 'OPPOSÉ', { opposition_diffusion_commerciale: true }), fiche('000000001', 'PETIT', {}, { code_postal: '01000', libelle_commune: 'BOURG-EN-BRESSE' }),
  ]);
  assert.deepEqual([b.charges, b.ecartees], [3, 2]);
  const P = (await voit()).prospects, de = nom => P.find(p => p.nom === nom);
  assert.deepEqual(P.map(p => p.nom).sort(), ['FILIALE', 'NOUVEAU', 'PETIT']);
  assert.deepEqual([de('NOUVEAU').accord, de('FILIALE').accord], [true, null]);
  assert.ok(de('NOUVEAU').raisons.includes('c’est une PME, sans société dirigeante connue')); assert.ok(de('FILIALE').raisons.includes('c’est une PME'));
  // Une fiche déjà là garde son adresse et ses camions.
  assert.equal(de('PETIT').ville, 'Villefranche-sur-Saône'); assert.ok(de('PETIT').raisons.some(r => r.includes('6 camions')));
  assert.equal(A.db.un('SELECT 1 FROM oppositions WHERE siren=?', '000000006'), undefined);
  assert.ok(!JSON.stringify(A.db.tous('SELECT * FROM prospects')).includes('SECRET'));
});

test('la recherche demande les départements de l’annuaire, et refuse une région inconnue', async () => {
  assert.deepEqual((await cherche([], ['cor', 'om'])).vues, ['2A,2B', '971,972,973,974,976']);
  await assert.rejects(cherche([], ['lune']), /régions/); await assert.rejects(cherche([], []), /régions/);
});

test('le fichier copié du kit n’a pas été modifié ici', () => {
  const lis = f => readFileSync(new URL(`../src/kit/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(createHash('sha256').update(lis('prospects.js')).digest('hex'), JSON.parse(lis('origine.json')).sha256);
});
