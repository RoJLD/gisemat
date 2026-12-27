// Remplit une base à part avec une entreprise fictive, puis lance l'appli. La base est recréée à chaque lancement.
import { rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { creeServeur, configEnv } from '../src/serveur.js';
import { joursReservables } from '../src/metier.js';

const base = new URL('../donnees/demo.db', import.meta.url).pathname, MDP = 'demo-uberwaste', port = Number(process.env.PORT) || 3000;
for (const f of [base, base + '-wal', base + '-shm']) rmSync(f, { force: true });
const { serveur, db, comptes, agit } = creeServeur({ ...configEnv({}), base });

const J = 864e5, t0 = Date.now() - 20 * J, compte = id => { const u = db.un('SELECT * FROM utilisateurs WHERE id=?', id); return { ...u, profils: JSON.parse(u.profils) }; };
const parMail = email => compte(db.un('SELECT id FROM utilisateurs WHERE email=?', email).id);
const fais = (u, type, donnees, t = Date.now()) => agit(u, { op: randomUUID(), type, donnees, faitLe: t }, t);
await comptes.inscrit({ entreprise: 'Bennes du Rhône (fictif)', nom: 'Camille, patron', email: 'patron@demo.test', mdp: MDP }, 'demo');
const patron = parMail('patron@demo.test');
fais(patron, 'regler', { camions: 2 }, t0);
for (const [num, vol, nb] of [['B-101', 8, 4], ['B-201', 10, 3], ['B-301', 15, 3], ['B-401', 30, 2]]) fais(patron, 'ajouterBennes', { num, vol, nb }, t0);
const client = fais(patron, 'ajouterClient', { nom: 'BTP Exemple' }, t0).id;
const gens = {};
for (const [cle, nom, profils, cl] of [['chauffeur', 'Dominique, chauffeur', ['chauffeur']], ['bascule', 'Lou, bascule', ['peseur']], ['chef', 'Sacha, chef de chantier', ['chef'], client], ['siege', 'Alix, siège du client', ['siege'], client]]) {
  const { lien } = fais(patron, 'inviter', { nom, email: cle + '@demo.test', profils, client: cl });
  await comptes.utiliseLien({ jeton: lien.split('/').at(-1), mdp: MDP }, 'demo');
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

serveur.listen(port, '127.0.0.1', () => console.log(`Démo : http://localhost:${port}\nMot de passe de tous les comptes : ${MDP}\nComptes : ${['patron', ...Object.keys(gens)].map(k => k + '@demo.test').join(', ')}`));
