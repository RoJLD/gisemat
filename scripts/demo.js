// Remplit une base à part avec une entreprise fictive, puis lance l'appli. La base est recréée à chaque lancement.
import { readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { creeServeur, configEnv } from '../src/serveur.js';
import { joursReservables, jourDe } from '../src/metier.js';
import { stock } from '../src/actions.js';
import { chargeChantiers } from '../src/pistes.js';
import { garde } from '../src/cibles.js';
import { chargeVentes } from '../src/ventes.js';
import { chargeProspects } from '../src/prospects.js';
import { EXEMPLES } from '../src/facturation.js';
import { noteOpposition } from '../src/oppositions.js';

const base = fileURLToPath(new URL('../donnees/demo.db', import.meta.url)), port = Number(process.env.PORT) || 3000, hote = process.env.HOST || '127.0.0.1';
// Sur cet ordinateur, le mot de passe est connu de tous. En ligne, il faut en choisir un.
const local = ['127.0.0.1', 'localhost'].includes(hote), MDP = process.env.MDP_DEMO || (local ? 'demo-uberwaste' : '');
if (MDP.length < 10) { console.error('Choisis un mot de passe de démo d’au moins 10 caractères dans MDP_DEMO.'); process.exit(1); }
for (const f of [base, base + '-wal', base + '-shm']) rmSync(f, { force: true });
const CODE = local ? '' : randomUUID();
const { serveur, db, comptes, agit, positions } = creeServeur({ ...configEnv({ PRODUCTION: process.env.PRODUCTION, PROXY: process.env.PROXY }), base, codeInscription: CODE });

const J = 864e5, t0 = Date.now() - 200 * J, compte = id => { const u = db.un('SELECT u.*, o.gerant FROM utilisateurs u LEFT JOIN organisations o ON o.id=u.organisation WHERE u.id=?', id); return { ...u, profils: JSON.parse(u.profils) }; };
const parMail = email => compte(db.un('SELECT id FROM utilisateurs WHERE email=?', email).id);
const fais = (u, type, donnees, t = Date.now()) => agit(u, { op: randomUUID(), type, donnees, faitLe: t }, t);
// En ligne, le code est inventé à chaque lancement : personne d'autre ne peut créer d'entreprise dans la démo.
await comptes.inscrit({ code: CODE, entreprise: 'Bennes du Rhône (fictif)', nom: 'Camille, patron', email: 'patron@demo.test', mdp: MDP }, 'demo');
const patron = parMail('patron@demo.test');
// Adresses fictives : leurs positions sont inventées, rien n'est demandé à l'extérieur.
const LIEUX = { '1 chemin du Dépôt, 69200 Vénissieux': [45.7052, 4.8712], '12 rue des Essais, 69003 Lyon': [45.7578, 4.8613], '4 quai du Test, 69007 Lyon': [45.7371, 4.8262], '8 allée Modèle, 69100 Villeurbanne': [45.7719, 4.8902], '15 rue Inventée, 69500 Bron': [45.7391, 4.9146], '20 avenue Fictive, 13001 Marseille': [43.2985, 5.3781] };
for (const [adresse, [lat, lon]] of Object.entries(LIEUX)) db.ajoute('adresses', { adresse, lat, lon });
fais(patron, 'regler', { camions: 2, suivi: 1 }, t0); fais(patron, 'placerDepot', { adresse: '1 chemin du Dépôt, 69200 Vénissieux' }, t0);
for (const [num, vol, nb] of [['B-101', 8, 4], ['B-201', 10, 3], ['B-301', 15, 3], ['B-401', 30, 2]]) fais(patron, 'ajouterBennes', { num, vol, nb }, t0);
const client = fais(patron, 'ajouterClient', { nom: 'BTP Exemple' }, t0).id;
// Une fiche client complète, avec un prix négocié. SIRET et TVA inventés, avec une clé juste.
fais(patron, 'modifierClient', { id: client, facturation: { raison: 'BTP EXEMPLE (FICTIF)', siret: '00000001800002', adresse: '2 rue Fictive, 69002 Lyon', email: 'compta@demo.test', delai: 30 }, tarifs: { v8: 270 } }, t0);
const gens = {};
for (const [cle, nom, profils, cl] of [['chauffeur', 'Dominique, chauffeur', ['chauffeur']], ['simule', 'Maxime, chauffeur simulé', ['chauffeur']], ['bascule', 'Lou, bascule', ['peseur']], ['chef', 'Sacha, chef de chantier', ['chef'], client], ['siege', 'Alix, siège du client', ['siege'], client]]) {
  const { lien } = fais(patron, 'inviter', { nom, email: cle + '@demo.test', profils, client: cl });
  await comptes.utiliseLien({ jeton: lien.split('/').at(-1), mdp: cle === 'siege' ? MDP + '-1' : MDP }, 'demo');
  gens[cle] = parMail(cle + '@demo.test');
}
const commande = (t, o) => { const [jour] = joursReservables(t).slice(1); const { ref } = fais(gens.chef, 'commander', { dechet: 'bois', vol: 8, adresse: '12 rue des Essais, 69003 Lyon', contactNom: 'Sacha', contactTel: '', sol: 'prive', jour, creneau: 1, prio: false, ...o }, t); return db.un('SELECT id FROM commandes WHERE ref=?', ref).id; };
// Une signature inventée : une vague et un trait.
const SIGNATURE = [Array.from({ length: 60 }, (_, i) => [60 + i * 7, Math.round(130 + Math.sin(i / 2.6) * (70 - i))]).flat(), [90, 205, 300, 196, 500, 200, 502, 201, 505, 202]];
const pose = (id, num, t) => fais(gens.chauffeur, 'poser', { id, num, signature: { nom: 'Sacha', traits: SIGNATURE } }, t);
const enl = (id, t, o = {}) => fais(gens.chef, 'demanderEnlevement', { id, jour: joursReservables(t)[1], creneau: 1, ...o }, t);
// Deux camions, et une commande assez ancienne pour être archivée.
const camions = ['Camion 1', 'Camion 2'].map((nom, i) => fais(patron, 'ajouterCamion', { nom, plaque: `ZZ-00${i + 1}-ZZ` }, t0).id);
const conduit = (qui, i, t) => fais(gens[qui], 'choisirCamion', { camion: camions[i] }, t);
// Des rotations terminées depuis trois mois, pour que « Acheter » ait de quoi calculer. Deux commandes refusées faute de bennes.
for (const [num, vol, dechet, plein] of [['B-104', 8, 'gravats', 21900], ['B-103', 8, 'bois', 13600], ['B-203', 10, 'melange', 14300]]) for (let j = 85; j > 24; j -= 15) {
  const t = Date.now() - j * J, id = commande(t, { dechet, vol }); conduit('chauffeur', 0, t + J); pose(id, num, t + J); enl(id, t + 9 * J);
  conduit('chauffeur', 0, t + 10 * J); fais(gens.chauffeur, 'enlever', { id, num }, t + 10 * J); fais(gens.bascule, 'peserPlein', { id, kg: plein }, t + 10 * J); fais(gens.bascule, 'peserVide', { id, kg: 12000, constate: dechet, bonEtat: true }, t + 10 * J);
}
for (const j of [40, 12]) { const id = commande(Date.now() - j * J, { sol: 'rue' }); fais(patron, 'refuser', { id, motif: 'Plus de benne libre' }, Date.now() - j * J); }
const vieux = commande(t0, { dechet: 'cartons', adresse: '8 allée Modèle, 69100 Villeurbanne' }); conduit('chauffeur', 0, t0 + J); pose(vieux, 'B-101', t0 + J); enl(vieux, t0 + 9 * J); conduit('chauffeur', 0, t0 + 10 * J); fais(gens.chauffeur, 'enlever', { id: vieux, num: 'B-101' }, t0 + 10 * J); fais(gens.bascule, 'peserPlein', { id: vieux, kg: 13100 }, t0 + 10 * J); fais(gens.bascule, 'peserVide', { id: vieux, kg: 11900, constate: 'cartons', bonEtat: false }, t0 + 10 * J);
fais(gens.bascule, 'noterEntretien', { num: 'B-101', note: 'Charnière de porte ressoudée' }, t0 + 12 * J); fais(gens.bascule, 'remettreBenne', { num: 'B-101' }, t0 + 12 * J);
fais(patron, 'noterEntretien', { camion: camions[0], note: 'Vidange et contrôle des freins' }, Date.now() - 40 * J);
const t1 = Date.now() - 20 * J; conduit('chauffeur', 0, t1 + J); conduit('chauffeur', 1, t1 + 6 * J); for (const n of [3, 5, 8]) conduit('chauffeur', 0, Date.now() - n * J);
const a = commande(t1, { dechet: 'gravats' }); pose(a, 'B-101', t1 + J); enl(a, t1 + 5 * J); fais(gens.chauffeur, 'enlever', { id: a, num: 'B-101' }, t1 + 6 * J); fais(gens.bascule, 'peserPlein', { id: a, kg: 23400 }, t1 + 6 * J); fais(gens.bascule, 'peserVide', { id: a, kg: 12100, constate: 'gravats', bonEtat: true }, t1 + 6 * J);
const b = commande(Date.now() - 9 * J, { dechet: 'melange', vol: 10, adresse: '4 quai du Test, 69007 Lyon' }); pose(b, 'B-201', Date.now() - 8 * J);
const c = commande(Date.now() - 6 * J, { vol: 15 }); pose(c, 'B-301', Date.now() - 5 * J); enl(c, Date.now(), { remplacer: true });
fais(patron, 'reglerRegistre', { raison: 'BENNES DU RHONE (FICTIF)', siret: '00000003400009', adresse: '1 chemin du Dépôt, 69200 Vénissieux', recepisse: 'FICTIF-0001', traitement: 'R13' }, t0);
// Deux exutoires inventés. Une benne a été vidée dans l'un d'eux, sans repasser par le dépôt.
const exutoire = fais(patron, 'enregistrerExutoire', { nom: 'Centre de tri Exemple (fictif)', siret: '00000002600005', adresse: '3 rue Fictive, 69800 Saint-Priest', traitements: { bois: { code: 'R3' }, cartons: { code: 'R3' }, metaux: { code: 'R4' }, melange: { code: 'R12', final: 'valorisation' } } }, t0).id;
const carriere = fais(patron, 'enregistrerExutoire', { nom: 'Carrière Modèle (fictif)', adresse: '9 chemin Fictif, 69360 Ternay', traitements: { gravats: { code: 'R5' } } }, t0).id;
const f = commande(Date.now() - 12 * J, { dechet: 'cartons', vol: 15 }); conduit('chauffeur', 0, Date.now() - 11 * J); pose(f, 'B-302', Date.now() - 11 * J); enl(f, Date.now() - 10 * J); conduit('chauffeur', 0, Date.now() - 9 * J); fais(gens.chauffeur, 'enlever', { id: f, num: 'B-302' }, Date.now() - 9 * J); fais(gens.chauffeur, 'viderExutoire', { id: f, exutoire, plein: 13900, vide: 12000, ticket: 'EX-0001', constate: 'cartons', bonEtat: true }, Date.now() - 9 * J);
conduit('chauffeur', 0, Date.now() - 36e5);
const d = commande(Date.now() - 6 * J, { dechet: 'cartons', vol: 30, adresse: '8 allée Modèle, 69100 Villeurbanne' }); pose(d, 'B-401', Date.now() - 5 * J); enl(d, Date.now() - 2 * J); fais(gens.chauffeur, 'enlever', { id: d, num: 'B-401' }, Date.now() - 36e5);
const e = commande(Date.now() - 4 * J, { dechet: 'metaux', vol: 10, adresse: '15 rue Inventée, 69500 Bron' }); pose(e, 'B-202', Date.now() - 3 * J);
commande(Date.now(), { prio: true }); commande(Date.now(), { dechet: 'platre', vol: 10, sol: 'rue', adresse: '4 quai du Test, 69007 Lyon' });
// Plus de benne de 10 m³ : cette commande attend dans la file. Celle de 8 m³ est sur la rue, donc le patron la confirme lui-même.
const dansJours = n => jourDe(Date.now() + n * J);
commande(Date.now(), { dechet: 'melange', vol: 10, adresse: '8 allée Modèle, 69100 Villeurbanne', jour: dansJours(1), fileMax: dansJours(15) });
commande(Date.now(), { dechet: 'cartons', vol: 8, sol: 'rue', adresse: '15 rue Inventée, 69500 Bron', jour: dansJours(1), fileMax: dansJours(15) });

// Traceurs et camion simulés. B-202 a quitté son chantier sans mission : la carte le signale. Le traceur de B-102 est muet.
const cleTraceurs = fais(patron, 'cleTraceurs', {}).secret, traceurs = { 'B-201': [45.7374, 4.8266], 'B-202': [45.7203, 4.9437], 'B-301': [45.7577, 4.8617] };
for (const num of [...Object.keys(traceurs), 'B-102']) fais(patron, 'poserTraceur', { num, ref: 'SIMULE-' + num }, Date.now() - 3 * J);
const emet = () => positions.recoit(cleTraceurs, Object.entries(traceurs).map(([num, [lat, lon]]) => ({ traceur: 'SIMULE-' + num, lat, lon, precision: 15, pile: 88 })));
emet(); setInterval(emet, 36e5).unref();
const tour = Object.values(LIEUX).slice(0, 5), PAS = 45; let pas = 10;
// La tournée d'hier, pour montrer un trajet terminé.
const hier = Date.now() - J; conduit('simule', 1, hier); fais(gens.simule, 'demarrerSuivi', {}, hier);
for (let i = 0; i < 4 * PAS; i++) { const [a, b] = [tour[Math.floor(i / PAS)], tour[Math.floor(i / PAS) + 1]], f = (i % PAS) / PAS; positions.camion(gens.simule, { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, precision: 12 }, hier + i * 6e4); }
fais(gens.simule, 'arreterSuivi', {}, hier + 4 * PAS * 6e4);
const roule = () => {
  const i = Math.floor(pas / PAS) % tour.length, [a, b] = [tour[i], tour[(i + 1) % tour.length]], f = (pas++ % PAS) / PAS;
  conduit('simule', 1, Date.now()); fais(gens.simule, 'demarrerSuivi', {}); positions.camion(gens.simule, { lat: a[0] + (b[0] - a[0]) * f, lon: a[1] + (b[1] - a[1]) * f, precision: 12 });
};
// Le bureau a donné l'échange de demain à Dominique. Les autres arrêts restent à répartir.
fais(patron, 'attribuer', { ids: [c], chauffeur: gens.chauffeur.id });
roule(); setInterval(roule, 6000).unref();

// Le même chantier travaille avec un deuxième loueur, et une recyclerie a son propre compte.
// Le siège reprend d'abord ses accès, avec un nouveau mot de passe, puis réinvite son chef de chantier.
const jetonSiege = await comptes.connecte({ email: 'siege@demo.test', mdp: MDP + '-1' }, 'demo');
// La plateforme vérifie d'abord l'identité de l'entreprise : elle l'appelle et lui dicte un code.
db.ajoute('utilisateurs', { id: 'demo-plateforme', plateforme: 1, nom: 'Plateforme', email: 'plateforme@demo.test', profils: '[]', cree: Date.now() });
await comptes.utiliseLien({ jeton: comptes.creeLien('demo-plateforme').split('/').at(-1), mdp: MDP }, 'demo');
const plateforme = parMail('plateforme@demo.test');
fais(gens.siege, 'demanderVerification', { siren: '000000018' });
await comptes.reprend(jetonSiege, { mdp: MDP, code: fais(plateforme, 'codeIdentite', { id: gens.siege.id, siren: db.un('SELECT siren FROM verifications WHERE utilisateur=?', gens.siege.id).siren, contact: '04 00 00 00 10, site de l’entreprise (fictif)' }).codeIdentite });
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
fais(patron2, 'confier', { id: db.un('SELECT id FROM commandes WHERE prestataire=?', patron2.organisation).id, zone: '13001 Marseille', prix: 240, tonnes: 2, prixSup: 120 });
// Un autre client attend l'appel de la plateforme.
const { lien: lienSiege2 } = fais(patron, 'inviter', { nom: 'Morgan, siège', email: 'siege2@demo.test', profils: ['siege'], client: fais(patron, 'ajouterClient', { nom: 'Maçonnerie Modèle (fictif)' }).id });
await comptes.utiliseLien({ jeton: lienSiege2.split('/').at(-1), mdp: MDP }, 'demo');
fais(parMail('siege2@demo.test'), 'demanderVerification', { siren: '000000026' });
await comptes.inscrit({ code: CODE, role: 'recyclerie', entreprise: 'Recyclerie Exemple (fictif)', nom: 'Charlie, recyclerie', email: 'recyclerie@demo.test', mdp: MDP }, 'demo');

// Des chantiers inventés en Auvergne-Rhône-Alpes. CHANTIERS=chemin/chantiers.json charge la vraie liste à la place.
const il_y_a = n => jourDe(Date.now() - n * J), permis = (kind, owner, postcode, town, granted, begun = null, size = null) => ({ kind, owner, postcode, town, granted, begun, size, address: 'RUE FICTIVE' });
const marche = (kind, owner, postcode, title, notified, months) => ({ source_family: 'waste.contract', kind, owner, name: owner, postcode, title, notified, months });
chargeChantiers(db, process.env.CHANTIERS ? JSON.parse(readFileSync(process.env.CHANTIERS, 'utf8')).records : [
  permis('demolition', 'PROMOTEUR EXEMPLE (FICTIF)', '69200', 'VENISSIEUX', il_y_a(40)), permis('housing', 'PROMOTEUR EXEMPLE (FICTIF)', '69100', 'VILLEURBANNE', il_y_a(220), il_y_a(30), 64),
  permis('premises', 'LOGISTIQUE MODELE (FICTIF)', '69800', 'SAINT-PRIEST', il_y_a(150), null, 7200), permis('demolition', 'FONCIERE TEST (FICTIF)', '38200', 'VIENNE', il_y_a(120)),
  permis('housing', 'HABITAT ESSAI (FICTIF)', '69700', 'GIVORS', il_y_a(200), null, 18), permis('premises', 'ATELIERS DEMO (FICTIF)', '42000', 'SAINT-ETIENNE', il_y_a(60), null, 1500),
  permis('demolition', 'USINE MODELE (FICTIF)', '38000', 'GRENOBLE', il_y_a(20)), permis('housing', 'RESIDENCE EXEMPLE (FICTIF)', '63000', 'CLERMONT-FERRAND', il_y_a(90), null, 40),
  marche('demolition', 'DEMOLITION EXEMPLE (FICTIF)', '69200', 'Démolition de l’ancien gymnase, Vénissieux (fictif)', il_y_a(25), 4), marche('shell', 'MACONNERIE ESSAI (FICTIF)', '69800', 'Extension de l’école de Saint-Priest (fictif), lot 2 : gros œuvre', il_y_a(110), 12),
].map((x, i, L) => ({ ...x, entity_id: 'demo:' + i, siren: String(L.findIndex(y => y.owner === x.owner) + 1).padStart(9, '0') })));

// Une exploitation inventée, à étudier dans « Acheter ». Avec du réseau, un vrai SIREN marche aussi.
const comptesDemo = [['2025-12-31', 1240000, 690000, 118000], ['2024-12-31', 1310000, 742000, 171000], ['2023-12-31', 1185000, 655000, 62000]].map(([cloture, ca, marge, ebe]) => ({ cloture, ca, marge, ebe, resultat: Math.round(ebe * .4), cache: false }));
const { id: cibleDemo } = garde(db, patron, {
  le: Date.now(), siren: '000000000', nom: 'Tri Exemple (fictif)', active: true, activite: '38.21Z', creation: '1998-04-01', effectif: '10 à 19', petite: true, etablissements: 1,
  siege: { adresse: '1 RUE FICTIVE 38200 VIENNE', lat: 45.52, lon: 4.87 }, comptes: comptesDemo, manques: [], parcelle: { ref: 'AB 0012', m2: 8400 }, zones: [{ libelle: 'UX', long: 'Zone d’activités (fictif)', type: 'U' }],
  sites: [{ nom: 'Tri Exemple', commune: 'Vienne', regime: 'Enregistrement', etat: 'En exploitation avec titre', seveso: 'Non Seveso', inspections: 2, derniere: { le: '2026-03-12', url: null, leRapport: null }, rubriques: [{ numero: '2716', alinea: '1', nature: 'Tri et transit de déchets non dangereux', regime: 'Enregistrement', quantite: 1200, unite: 'm3' }, { numero: '2713', alinea: '2', nature: 'Métaux et déchets de métaux', regime: 'Déclaration', quantite: 400, unite: 'm2' }] }],
});
fais(patron, 'noterCible', { id: cibleDemo, hypotheses: { prix: 450000, rotations: 60, economie: 40, autres: 20000, fusion: 60000 }, exercices: [], note: 'Exemple inventé : le gérant partirait à la retraite.' });
// Des loueurs inventés, à qui la plateforme proposerait l'appli. PROSPECTS=liste.csv,sites.csv charge de vraies listes à la place.
for (const texte of process.env.PROSPECTS ? process.env.PROSPECTS.split(',').map(f => readFileSync(f, 'utf8')) : [`siren,nom,cp,ville,camions_max,categorie_insee,dirigeant_societe,installations_ademe,lecture,loue_des_bennes,nombre_de_bennes,outil_en_ligne,telephone,email_generique
000000101,BENNES EXEMPLE (FICTIF),69400,VILLEFRANCHE-SUR-SAONE,14,PME,,Tri,site lu,oui,120,non mentionné,04 00 00 00 01,contact@exemple.test
000000102,RECUPERATION MODELE (FICTIF),42000,SAINT-ETIENNE,8,PME,HOLDING FICTIVE,,site lu,oui,,devis en ligne,04 00 00 00 02,
000000103,TRI ESSAI (FICTIF),38000,GRENOBLE,22,ETI,GROUPE FICTIF,Tri / Transit,,,,,,
000000104,LOCATION TEST (FICTIF),63000,CLERMONT-FERRAND,6,PME,,,,,,,,
000000105,BENNES DU LITTORAL (FICTIF),13001,MARSEILLE,12,PME,,,site lu,oui,60,,04 00 00 00 05,`]) chargeProspects(db, texte);
// Ce que la base officielle dirait du démarchage. Le dernier reste « non vérifié ».
if (!process.env.PROSPECTS && !process.env.CHANTIERS) for (const { siren } of db.tous('SELECT siren FROM prospects UNION SELECT siren FROM chantiers')) if (siren !== '000000104') noteOpposition(db, siren, false, Date.now());

// Des ventes inventées, à surveiller dans « Acheter ».
const annonce = (n, sorte, nom, activite, ville, lat, lon, age, o = {}) => ({ ref: 'demo:' + n, loueur: null, sorte, siren: null, nom, activite, ville, lat, lon, publie: jourDe(Date.now() - age * J), jugement: jourDe(Date.now() - (age + 8) * J), tribunal: 'Tribunal de commerce (fictif)', prix: null, url: null, ...o });
chargeVentes(db, { annonces: [annonce(1, 'redressement', 'Bennes Exemple (fictif)', '38.11Z', 'Givors', 45.59, 4.77, 12), annonce(2, 'liquidation', 'Ferrailles Exemple (fictif)', '46.77Z', 'Bourgoin-Jallieu', 45.59, 5.27, 60), annonce(3, 'liquidation', 'Tri du Test (fictif)', '38.21Z', 'Valence', 44.93, 4.89, 140)],
  cessions: [['a', 60, 'Collecte de déchets et location de bennes (fictif)', 'Grenoble', 'Isère', 310000], ['b', 200, 'Négoce de ferrailles (fictif)', 'Dijon', 'Côte-d’Or', 180000]].map(([ref, age, activite, ville, departement, prix]) => ({ ref: 'demo:' + ref, publie: jourDe(Date.now() - age * J), activite, ville, departement, prix, url: null })) });
fais(patron, 'ajouterVente', { nom: 'Plateforme de tri, vue chez un notaire (fictif)', lieu: '38200 Vienne', prix: 450000 });

// Des prix d'exemple, pour montrer la facturation. Aucun n'est décidé.
const mois = jourDe(Date.now()).slice(0, 7);
for (const par of ['camion', 'benne']) fais(plateforme, 'fixerAbonnement', { par, ...EXEMPLES.grilles[par] });
 fais(plateforme, 'fixerCommissionConfreres', { taux: EXEMPLES.taux }); fais(plateforme, 'abonner', { id: patron.organisation, depuis: mois });
fais(patron, 'noterFacturation', { raison: 'Bennes du Rhône (fictif)', siren: '000000000', adresse: '1 chemin du Dépôt, 69200 Vénissieux', tva: '' });
// Le deuxième loueur a un prix convenu, inventé lui aussi.
fais(plateforme, 'abonner', { id: patron2.organisation, depuis: mois }); fais(plateforme, 'convenirPrix', { id: patron2.organisation, prix: 29, depuis: mois });
// Deux commandes confiées et pesées : l'une le mois dernier, l'autre cette semaine.
for (const [t, prix] of [[Date.parse(mois + '-01T10:00:00Z') - 6 * J, 260], [Date.now() - 4 * J, 310]]) {
  const alix = parMail('siege@demo.test');
  const { ref } = fais(alix, 'commander', { loueur: patron2.organisation, dechet: 'bois', vol: 8, adresse: '20 avenue Fictive, 13001 Marseille', contactNom: 'Alix', contactTel: '', sol: 'prive', jour: joursReservables(t)[1], creneau: 1, prio: false }, t), { id } = db.un('SELECT id FROM commandes WHERE ref=?', ref);
  fais(patron2, 'confier', { id, zone: '13001 Marseille', prix, tonnes: 2, prixSup: 120 }, t); fais(patron, 'prendre', { id: db.un("SELECT id FROM besoins WHERE commande=? AND statut='ouvert'", id).id }, t);
  pose(id, 'B-104', t + J); fais(alix, 'demanderEnlevement', { id, jour: joursReservables(t + J)[1], creneau: 1 }, t + J);
  fais(gens.chauffeur, 'enlever', { id, num: 'B-104' }, t + 2 * J); fais(gens.bascule, 'peserPlein', { id, kg: 13900 }, t + 2 * J); fais(gens.bascule, 'peserVide', { id, kg: 11200, constate: 'bois', bonEtat: true }, t + 2 * J);
}

// La place de marché, avec des lots inventés. Fermée par défaut : la plateforme l'ouvre.
const recyclerie = parMail('recyclerie@demo.test');
fais(plateforme, 'ouvrirMarche', { ouvert: true });
const lot = (u, o) => fais(u, 'publierLot', { sens: 'offre', objet: 'matiere', regime: 'dechet', portee: 'tous', tel: '04 00 00 00 10', note: '', ...o }).id;
lot(recyclerie, { dechet: 'metaux', kg: 6000, ville: '69800 Saint-Priest', prix: 1500, note: 'Profilés et tôles, triés, en vrac.' });
lot(recyclerie, { dechet: 'platre', kg: 9000, ville: '69800 Saint-Priest', prix: -450, regime: 'inconnu', note: 'Plaques propres, sans isolant.' });
lot(recyclerie, { sens: 'recherche', dechet: 'bois', kg: 10000, ville: '69800 Saint-Priest', prix: 200, note: 'Bois non traité seulement.' });
lot(patron2, { objet: 'benne', vol: 8, nombre: 2, etat: 'use', annee: 2016, ville: '13001 Marseille', prix: 1800, note: 'Portes battantes, peinture à refaire.' });
lot(patron2, { objet: 'camion', systeme: 'bras', etat: 'bon', annee: 2017, km: 380000, ville: '13001 Marseille', prix: 42000, note: 'Contrôle technique à jour, visite sur rendez-vous.' });
lot(patron2, { sens: 'recherche', objet: 'benne', vol: 15, nombre: 3, ville: '13001 Marseille', prix: 6000 });
const reserve = lot(patron, { dechet: 'gravats', kg: 20000, ville: '69200 Vénissieux', prix: 120 });
lot(patron, { dechet: 'bois', kg: 4000, ville: '69200 Vénissieux', prix: 0 });
fais(recyclerie, 'reserverLot', { id: reserve, tel: '04 00 00 00 11' });
// Le dépôt fait partir une part de ce qu'il a reçu : vers deux sites connus, et vers un acheteur dont on ne sait rien.
{ const S = stock(db, patron.organisation), part = (dechet, taux, d) => { const kg = Math.floor((S[dechet].reste - (S[dechet].annonce ?? 0)) * taux / 100) * 100; if (kg > 0) fais(patron, 'sortirMatiere', { dechet, kg, ...d }); };
  part('gravats', 0.7, { exutoire: carriere, ticket: 'CA-0001' }); part('bois', 0.5, { exutoire, ticket: 'EX-0002' }); part('melange', 0.4, { vers: 'Acheteur Exemple (fictif)' }); }
// Ce matin, un camion est venu pour rien : personne n'a ouvert le portail. La photo est une image vide.
{ const c = db.un("SELECT id FROM commandes WHERE statut='acceptee' AND prestataire=? AND confieA IS NULL ORDER BY cree", patron.organisation), photo = randomUUID(), le = Date.now() - 3 * 36e5;
  if (c) { db.fait('UPDATE commandes SET cree=min(cree, ?) WHERE id=?', le - J, c.id); fais(gens.chauffeur, 'signaler', { id: c.id, type: 'Accès impossible', note: 'Portail fermé, personne ne répond', passage: { photo } }, le);
    db.ajoute('photos', { id: photo, commande: c.id, moment: 'Problème', contenu: Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64'), par: 'Dominique, chauffeur', le }); } }
// Un passant a scanné l'étiquette de B-201, posée chez BTP Exemple.
{ const x = db.un("SELECT c.id, b.id AS benne FROM commandes c JOIN bennes b ON b.id=c.benne WHERE b.num='B-201' AND c.statut='posee'"); if (x) db.ajoute('signalements', { benne: x.benne, commande: x.id, nom: 'Gardien (fictif)', note: 'Pleine à ras bord', le: Date.now() - 2 * 36e5 }); }
serveur.listen(port, hote, () => console.log(`Démo : http://${local ? 'localhost' : hote}:${port}\n${local ? `Mot de passe de tous les comptes : ${MDP}\n` : ''}Comptes : ${['patron', ...Object.keys(gens), 'siege2', 'patron2', 'recyclerie', 'plateforme'].map(k => k + '@demo.test').join(', ')}`));
