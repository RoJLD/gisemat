// Remplit une base à part avec une entreprise fictive, puis lance l'appli. La base est recréée à chaque lancement.
import { rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { creeServeur, configEnv } from '../src/serveur.js';
import { joursReservables } from '../src/metier.js';

const base = fileURLToPath(new URL('../donnees/demo.db', import.meta.url)), port = Number(process.env.PORT) || 3000, hote = process.env.HOST || '127.0.0.1';
// Sur cet ordinateur, le mot de passe est connu de tous. En ligne, il faut en choisir un.
const local = ['127.0.0.1', 'localhost'].includes(hote), MDP = process.env.MDP_DEMO || (local ? 'demo-uberwaste' : '');
if (MDP.length < 10) { console.error('Choisis un mot de passe de démo d’au moins 10 caractères dans MDP_DEMO.'); process.exit(1); }
for (const f of [base, base + '-wal', base + '-shm']) rmSync(f, { force: true });
const CODE = local ? '' : randomUUID();
const { serveur, db, comptes, agit } = creeServeur({ ...configEnv({ PRODUCTION: process.env.PRODUCTION, PROXY: process.env.PROXY }), base, codeInscription: CODE });

const J = 864e5, t0 = Date.now() - 20 * J, compte = id => { const u = db.un('SELECT u.*, o.gerant FROM utilisateurs u JOIN organisations o ON o.id=u.organisation WHERE u.id=?', id); return { ...u, profils: JSON.parse(u.profils) }; };
const parMail = email => compte(db.un('SELECT id FROM utilisateurs WHERE email=?', email).id);
const fais = (u, type, donnees, t = Date.now()) => agit(u, { op: randomUUID(), type, donnees, faitLe: t }, t);
// En ligne, le code est inventé à chaque lancement : personne d'autre ne peut créer d'entreprise dans la démo.
await comptes.inscrit({ code: CODE, entreprise: 'Bennes du Rhône (fictif)', nom: 'Camille, patron', email: 'patron@demo.test', mdp: MDP }, 'demo');
const patron = parMail('patron@demo.test');
fais(patron, 'regler', { camions: 2 }, t0); fais(patron, 'placerDepot', { adresse: '1 chemin du Dépôt, 69200 Vénissieux' }, t0);
for (const [num, vol, nb] of [['B-101', 8, 4], ['B-201', 10, 3], ['B-301', 15, 3], ['B-401', 30, 2]]) fais(patron, 'ajouterBennes', { num, vol, nb }, t0);
const client = fais(patron, 'ajouterClient', { nom: 'BTP Exemple' }, t0).id;
const gens = {};
for (const [cle, nom, profils, cl] of [['chauffeur', 'Dominique, chauffeur', ['chauffeur']], ['bascule', 'Lou, bascule', ['peseur']], ['chef', 'Sacha, chef de chantier', ['chef'], client], ['siege', 'Alix, siège du client', ['siege'], client]]) {
  const { lien } = fais(patron, 'inviter', { nom, email: cle + '@demo.test', profils, client: cl });
  await comptes.utiliseLien({ jeton: lien.split('/').at(-1), mdp: cle === 'siege' ? MDP + '-1' : MDP }, 'demo');
  gens[cle] = parMail(cle + '@demo.test');
}
const commande = (t, o) => { const [jour] = joursReservables(t).slice(1); const { ref } = fais(gens.chef, 'commander', { dechet: 'bois', vol: 8, adresse: '12 rue des Essais, 69003 Lyon', contactNom: 'Sacha', contactTel: '', sol: 'prive', jour, creneau: 1, prio: false, ...o }, t); return db.un('SELECT id FROM commandes WHERE ref=?', ref).id; };
const pose = (id, num, t) => fais(gens.chauffeur, 'poser', { id, num, receptionne: 'Sacha' }, t);
const enl = (id, t, o = {}) => fais(gens.chef, 'demanderEnlevement', { id, jour: joursReservables(t)[1], creneau: 1, ...o }, t);
const a = commande(t0, { dechet: 'gravats' }); pose(a, 'B-101', t0 + J); enl(a, t0 + 5 * J); fais(gens.chauffeur, 'enlever', { id: a, num: 'B-101' }, t0 + 6 * J); fais(gens.bascule, 'peserPlein', { id: a, kg: 23400 }, t0 + 6 * J); fais(gens.bascule, 'peserVide', { id: a, kg: 12100, constate: 'gravats', bonEtat: true }, t0 + 6 * J);
const b = commande(Date.now() - 9 * J, { dechet: 'melange', vol: 10, adresse: '4 quai du Test, 69007 Lyon' }); pose(b, 'B-201', Date.now() - 8 * J);
const c = commande(Date.now() - 6 * J, { vol: 15 }); pose(c, 'B-301', Date.now() - 5 * J); enl(c, Date.now(), { remplacer: true });
const d = commande(Date.now() - 6 * J, { dechet: 'cartons', vol: 30, adresse: '8 allée Modèle, 69100 Villeurbanne' }); pose(d, 'B-401', Date.now() - 5 * J); enl(d, Date.now() - 2 * J); fais(gens.chauffeur, 'enlever', { id: d, num: 'B-401' }, Date.now() - 36e5);
commande(Date.now(), { prio: true }); commande(Date.now(), { dechet: 'platre', vol: 10, sol: 'rue', adresse: '4 quai du Test, 69007 Lyon' });

// Le même chantier travaille avec un deuxième loueur, et une recyclerie a son propre compte.
// Le siège reprend d'abord ses accès, avec un nouveau mot de passe, puis réinvite son chef de chantier.
const jetonSiege = await comptes.connecte({ email: 'siege@demo.test', mdp: MDP + '-1' }, 'demo');
await comptes.reprend(jetonSiege, { mdp: MDP });
const siege = parMail('siege@demo.test'), retour = fais(siege, 'inviter', { nom: 'Sacha, chef de chantier', email: 'chef@demo.test', profils: ['chef'] });
await comptes.utiliseLien({ jeton: retour.lien.split('/').at(-1), mdp: MDP }, 'demo');
const { codeLoueur } = fais(siege, 'creerCode', {});
await comptes.inscrit({ code: CODE, entreprise: 'Bennes du Sud (fictif)', nom: 'Noa, patron', email: 'patron2@demo.test', mdp: MDP }, 'demo');
const patron2 = parMail('patron2@demo.test');
fais(patron2, 'ajouterBennes', { num: 'S-01', vol: 8, nb: 3 });
fais(patron2, 'relierClient', { code: codeLoueur });
fais(parMail('siege@demo.test'), 'commander', { loueur: patron2.organisation, dechet: 'bois', vol: 8, adresse: '20 avenue Fictive, 13001 Marseille', contactNom: 'Alix', contactTel: '', sol: 'prive', jour: joursReservables(Date.now())[1], creneau: 0, prio: false });
// Les deux loueurs sont confrères : le deuxième cherche quelqu'un pour une commande.
fais(patron2, 'relierConfrere', { code: fais(patron, 'codeConfrere', {}).codeLoueur });
fais(patron2, 'confier', { id: db.un('SELECT id FROM commandes WHERE prestataire=?', patron2.organisation).id, zone: '13001 Marseille', prix: 240 });
await comptes.inscrit({ code: CODE, role: 'recyclerie', entreprise: 'Recyclerie Exemple (fictif)', nom: 'Charlie, recyclerie', email: 'recyclerie@demo.test', mdp: MDP }, 'demo');

// Un compte pour la vue de la plateforme
db.ajoute('utilisateurs', { id: 'demo-plateforme', plateforme: 1, nom: 'Plateforme', email: 'plateforme@demo.test', profils: '[]', cree: Date.now() });
await comptes.utiliseLien({ jeton: comptes.creeLien('demo-plateforme').split('/').at(-1), mdp: MDP }, 'demo');
serveur.listen(port, hote, () => console.log(`Démo : http://${local ? 'localhost' : hote}:${port}\n${local ? `Mot de passe de tous les comptes : ${MDP}\n` : ''}Comptes : ${['patron', ...Object.keys(gens), 'patron2', 'recyclerie', 'plateforme'].map(k => k + '@demo.test').join(', ')}`));
