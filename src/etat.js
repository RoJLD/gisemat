import { droitsDe, ROLES } from './droits.js';
import { MEMBRES } from './comptes.js';
import { chauffeursDe, grilleDe, planning, reglagesDe, stock, commandeVue, tauxConfreres } from './actions.js';
import { Refus } from './refus.js';
import { vueDe, executant, COMMANDE } from './visible.js';
import { resumeMarche } from './marche.js';
import { identites } from './identite.js';
import { exutoiresDe, TRAITEMENTS } from './exutoires.js';
import { signaleeDe, signaleesAilleurs } from './signalements.js';
import { passagesDe } from './passages.js';
import { typesDe } from './registre.js';
import { SIGNATURES } from './signatures.js';
import { lieu } from './lieux.js';
import { ouEst, suitBenne, camions, voitCamions, suiviDe, camionDe } from './positions.js';
import * as m from './metier.js';

const PRIX = ['prix', 'locJour', 'tonnesIncluses', 'prixSup', 'location', 'surpoids', 'tri', 'prixPrioEnl', 'prixVide', 'fraisVide'];
const BASE = ['id', 'ref', 'statut', 'dechet', 'vol', 'adresse', 'cree'];
const SUIVI = ['client', 'source', 'contactNom', 'contactTel', 'sol', 'jour', 'creneau', 'jourDemande', 'fileMax', 'prio', 'echangeDe', 'joursInclus', 'motif', 'route', 'poseLe', 'receptionne', 'enlJour', 'enlCreneau', 'enlPrio', 'enleveLe'];
const PESEE = ['plein', 'vide', 'pleinPar', 'videPar', 'net', 'constate', 'peseLe', 'exutoire', 'exutoireNom', 'ticket', 'traitement', 'traitementFinal'];
const garde = (c, ...listes) => Object.fromEntries(listes.flat().map(k => [k, c[k]]));

/** Tout ce que la personne a le droit de voir, et rien d'autre. */
export function etat(db, u, t = Date.now()) {
  if (u.plateforme) return etatPlateforme(db, u, t);
  const d = droitsDe(u), org = u.organisation;
  const r = {
    moi: { id: u.id, nom: u.nom, email: u.email, role: u.role, client: u.role === 'chantier', droits: d, entreprise: db.un('SELECT nom FROM organisations WHERE id=?', org).nom, roles: nommes(u.roles.map(x => x.role)) },
    jour: m.jourDe(t), jours: m.joursReservables(t), creneaux: m.CRENEAUX.map(c => c.nom), dechets: m.DECHETS, volumes: m.VOLUMES, problemes: m.PROBLEMES,
    sujets: m.SUJETS, tickets: tickets(db, u), commandes: [],
  };
  if (d.equipe) { r.equipe = equipe(db, u); r.profils = ROLES[u.role].profils; }
  if (d.equipe >= 3) { const pris = new Set(db.tous('SELECT role FROM roles WHERE organisation=?', org).map(x => x.role)); r.activites = nommes(Object.keys(ROLES).filter(k => !pris.has(k))); }
  const registres = typesDe(u);
  if (Object.keys(registres).length) r.registre = registres;
  const place = resumeMarche(db, u, d);
  if (place) r.marche = place;
  if (u.role === 'chantier') return Object.assign(r, vueChantier(db, u, d, t), { gereParLoueur: !!u.gerant, ...(d.prix ? { identite: identites(db).etat(u, t) } : {}) });
  if (u.role === 'loueur') return Object.assign(r, vueLoueur(db, u, d, t));
  return r;
}

const nommes = L => L.map(role => ({ role, nom: ROLES[role].nom }));
/** Mon organisation dans l'activité où je suis, et les clients dont je gère les accès. client : la fiche de ce client chez moi. */
const equipe = (db, u) => db.tous(`SELECT u.id, u.nom, u.email, u.role, k.id AS client, u.profils, u.mdp IS NOT NULL AS pret
  FROM ${MEMBRES} u JOIN organisations o ON o.id=u.organisation LEFT JOIN clients k ON k.organisation=o.id AND k.prestataire=o.gerant
  WHERE u.actif=1 AND ((o.id=? AND u.role=?) OR (o.gerant=? AND k.finLe IS NULL)) ORDER BY u.nom COLLATE NOCASE`, u.organisation, u.role, u.role === 'loueur' ? u.organisation : null).map(x => ({ ...x, profils: JSON.parse(x.profils) }));

/** ou : la condition qui choisit les commandes, sur la table commandes nommée c. Les archives se lisent dans l'historique. */
function lit(db, ou, id, t) {
  const tout = suite => db.tous(`${COMMANDE} WHERE ${ou} AND c.statut ${suite}`, id);
  const problemes = Map.groupBy(db.tous(`SELECT p.* FROM problemes p JOIN commandes c ON c.id=p.commande WHERE ${ou} AND p.regle=0 ORDER BY p.id`, id), x => x.commande);
  const commandes = [...tout("NOT IN ('terminee','refusee','annulee')"), ...db.tous(`${COMMANDE} WHERE ${ou} AND c.closLe>=? ORDER BY c.cree DESC`, id, m.archivesAvant(t))];
  const photos = Map.groupBy(db.tous(`SELECT f.id, f.commande, f.moment, f.le FROM photos f JOIN commandes c ON c.id=f.commande WHERE ${ou} ORDER BY f.le`, id), x => x.commande);
  const signatures = Map.groupBy(db.tous(`SELECT s.commande, s.moment, s.nom, s.le ${SIGNATURES} AND ${ou} ORDER BY s.le`, id), x => x.commande);
  return { commandes, details: { db, problemes, photos, signatures } };
}
export function montre(c, v, { db, problemes, photos, signatures }, d, t) {
  const o = garde(c, ['num'], BASE, v.suivi ? SUIVI : [], v.pesee ? PESEE : [], d.prix ? PRIX : []);
  o.photos = photos.get(c.id) ?? [];
  if (v.suivi && !['terminee', 'refusee', 'annulee'].includes(c.statut)) o.ou = ouEst(db, c).ou;
  if (v.suivi) o.signatures = (signatures.get(c.id) ?? []).map(({ commande, ...s }) => s);
  if (v.suivi) o.problemes = (problemes.get(c.id) ?? []).map(x => ({ type: x.type, note: x.note, le: x.le }));
  if (v.suivi) { const p = passagesDe(db, c, d.prix); if (p.length) o.passages = p; }
  // Sans pesée, le relevé range ces frais au mois de l'annulation.
  if (d.prix && c.statut === 'annulee' && c.prixVide) o.factureLe = c.closLe;
  if (d.prix) o.total = m.total(c) + (c.statut === 'posee' ? m.locationDue(c, t) : 0);
  if (c.statut === 'posee') o.reste = c.joursInclus - m.ecart(m.jourDe(c.poseLe), m.jourDe(t));
  return o;
}

/** Le client apprend qu'un confrère intervient, et son nom si le loueur l'a permis. Sinon, le site de vidage est masqué aussi : son nom dirait souvent qui est le confrère. */
export const confrere = (db, c) => {
  if (!c.confieA) return {};
  if (!reglagesDe(db, c.prestataire).nomConfrere) return { confrere: true, exutoire: undefined, exutoireNom: undefined, ticket: undefined };
  return { confrere: db.un('SELECT nom FROM organisations WHERE id=?', c.confieA).nom };
};

const signalee = (db, c) => { const s = signaleeDe(db, c); return s ? { signalee: s } : {}; };
function vueChantier(db, u, d, t) {
  const { commandes, details } = lit(db, 'c.client IN (SELECT id FROM clients WHERE organisation=?)', u.organisation, t);
  const loueurs = db.tous('SELECT o.id, o.nom, o.suspendu, k.id AS fiche, k.tarifs, k.finLe, k.finPar FROM clients k JOIN organisations o ON o.id=k.prestataire WHERE k.organisation=? ORDER BY o.nom COLLATE NOCASE', u.organisation).map(({ suspendu, fiche, tarifs, finLe, finPar, ...o }) => {
    const g = grilleDe(db, fiche);
    return { ...o, ...(suspendu ? { suspendu: true } : {}), rappel: g.rappel, joursInclus: g.jours, frais: g.passage > 0, ...(finLe ? { fin: finLe, finParMoi: finPar === 'chantier' } : d.prix ? { tarifs: g, negocie: tarifs !== '{}' } : {}) };
  });
  const actifs = loueurs.filter(l => !l.fin);
  // Le chantier connaît son loueur, pas le numéro de sa fiche chez lui.
  const L = commandes.flatMap(c => { const v = vueDe(u, c, d); if (!v) return []; const { client, ...o } = montre(c, v, details, d, t); return [{ ...o, loueur: c.prestataire, ...confrere(db, c), ...signalee(db, c) }]; });
  return { loueurs, ...(actifs.length && actifs.every(l => l.suspendu) ? { suspendu: true } : {}), commandes: L };
}

function vueLoueur(db, u, d, t) {
  const org = u.organisation, p = planning(db, org), { commandes, details } = lit(db, '(c.prestataire=?1 OR c.confieA=?1)', org, t);
  const nomDe = new Map(db.tous('SELECT DISTINCT o.id, o.nom FROM commandes c JOIN organisations o ON o.id IN (c.prestataire, c.confieA) WHERE c.confieA IS NOT NULL AND (c.prestataire=?1 OR c.confieA=?1)', org).map(o => [o.id, o.nom]));
  const besoins = new Map(db.tous("SELECT b.* FROM besoins b JOIN commandes c ON c.id=b.commande WHERE b.statut IN ('ouvert','pris') AND (c.prestataire=?1 OR c.confieA=?1)", org).map(b => [b.commande, b]));
  const r = { rappel: p.reglages.rappel, joursInclus: p.reglages.jours };
  // La vide d'un échange suit la pleine : même arrêt, même chauffeur. Un chauffeur ne reçoit pas les arrêts d'un collègue, pour trier sa journée :
  // ce n'est pas un secret, et la pose qu'il a faite sans réseau reste acceptée si l'arrêt a changé de main entre-temps.
  const pleines = new Map(commandes.filter(c => c.statut === 'pleine').map(c => [c.id, c])), arret = c => pleines.get(c.echangeDe) ?? c;
  const conduit = d.camions >= 2 && ['commandes', 'parc', 'finances'].every(k => !d[k]) && d.camions < 3;
  const voitArrets = d.camions >= 1 || d.commandes >= 1;
  r.commandes = commandes.flatMap(c => {
    const v = vueDe(u, c, d), recue = c.confieA === org, b = besoins.get(c.id);
    if (!v) return [];
    const { chauffeur, rang } = arret(c), aFaire = ['acceptee', 'pleine'].includes(c.statut) && executant(c) === org;
    if (conduit && aFaire && chauffeur && chauffeur !== u.id) return [];
    const passage = aFaire && voitArrets && (chauffeur || rang) ? { chauffeur, rang } : {};
    const bouge = (d.commandes || d.parc) && executant(c) === org && ouEst(db, c).bouge;
    // Une benne se libère pour cette commande en file, mais c'est au loueur de l'accepter.
    const place = d.commandes && !recue && m.enFile(c, m.jourDe(t)) ? m.placeEnFile(p, c, t) : null;
    if (!recue) return [{ ...montre(c, v, details, d, t), ...(d.commandes ? signalee(db, c) : {}), ...passage, ...(place ? { place } : {}), ...(bouge ? { bouge } : {}), ...(c.confieA ? { confie: nomDe.get(c.confieA) } : {}), ...(b && d.commandes ? { besoin: { ouvert: b.statut === 'ouvert', zone: b.zone, ...(d.prix ? { prix: b.prix, tonnes: b.tonnes, prixSup: b.prixSup, surpoids: b.surpoids } : {}) } } : {}) }];
    // Le confrère reçoit de quoi faire le travail, jamais le nom du client ni ce qu'il paie.
    const { client, ...o } = montre(c, v, details, { ...d, prix: 0 }, t);
    return [{ ...o, ...passage, ...(bouge ? { bouge } : {}), recue: nomDe.get(c.prestataire), ...(d.prix ? { prixConfrere: b.prix, surpoidsConfrere: b.surpoids, taux: b.taux, commission: m.commission(b.prix, b.taux) } : {}) }];
  });
  if (d.prix || d.finances) r.tarifs = p.reglages;
  const occupees = new Map(p.commandes.filter(m.occupe).map(c => [c.benne, c.statut]));
  // Le chauffeur a besoin des numéros pour vérifier un scan sans réseau.
  const { suspendu, depot } = db.un('SELECT suspendu, depot FROM organisations WHERE id=?', org), enRoute = p.commandes.filter(c => c.statut === 'acceptee' && c.route);
  if (d.parc || d.camions >= 2 || d.commandes || d.bascule >= 2) r.bennes = p.bennes.map(b => ({ num: b.num, vol: b.vol, etat: occupees.get(b.id) ?? (b.etat === 'controle' ? 'controle' : 'libre'), ...(d.parc ? { jeton: b.jeton } : {}), ...(d.parc || d.commandes ? suitBenne(db, b, !occupees.has(b.id), depot, enRoute, t) : {}) }));
  if (voitCamions(d)) r.camions = camions(db, org, t);
  if (d.camions >= 2) { r.flotte = db.tous("SELECT id, nom FROM camions WHERE loueur=? AND etat='ok' ORDER BY nom COLLATE NOCASE", org); r.monCamion = camionDe(db, u.id, t) ?? null; }
  if (d.camions >= 3 || d.commandes) r.chauffeurs = chauffeursDe(db, org);
  if (d.camions >= 2) r.suivi = { permis: !!p.reglages.suivi, depuis: suiviDe(db, u, t) };
  if (d.parc >= 3) r.traceursBranches = !!db.un('SELECT 1 FROM clesTraceurs WHERE loueur=?', org);
  // Un échange, une pose et un enlèvement au même endroit, compte pour un seul arrêt.
  if (d.camions) {
    const jour = m.jourDe(t), T = db.tous('SELECT id, poseLe, enleveLe, echangeDe FROM commandes WHERE coalesce(confieA, prestataire)=? AND (poseLe>? OR enleveLe>?)', org, t - 2 * 864e5, t - 2 * 864e5);
    const miens = conduit && new Set(db.tous('SELECT commande, type FROM passages WHERE utilisateur=? AND le>?', u.id, t - 2 * 864e5).map(p => p.type + p.commande)), le = (c, type, x) => x && m.jourDe(x) === jour && (!miens || miens.has(type + c.id));
    const enleves = new Set(T.filter(c => le(c, 'enlevement', c.enleveLe)).map(c => c.id));
    r.arretsFaits = enleves.size + T.filter(c => le(c, 'pose', c.poseLe) && !enleves.has(c.echangeDe)).length;
  }
  // gere : ce loueur gère encore les accès de ce client.
  if (d.commandes || d.finances || d.equipe) r.clients = db.tous('SELECT k.id, k.nom, k.facturation, k.tarifs, k.finLe, k.finPar, o.gerant IS k.prestataire AS gere, o.verifieLe IS NOT NULL AS verifie FROM clients k JOIN organisations o ON o.id=k.organisation WHERE k.prestataire=? ORDER BY k.nom COLLATE NOCASE', org)
    .map(({ facturation, tarifs, finLe, finPar, ...k }) => ({ ...k, ...(finLe ? { fin: finLe, finParMoi: finPar === 'loueur' } : {}), ...(d.commandes || d.finances ? { facturation: JSON.parse(facturation) } : {}), ...(d.prix ? { tarifs: JSON.parse(tarifs) } : {}) }));
  if (d.commandes) r.sms = db.tous('SELECT s.id, s.texte, s.vers, s.statut, s.cree, c.ref FROM sms s JOIN commandes c ON c.id=s.commande WHERE s.prestataire=? ORDER BY s.id DESC LIMIT 50', org);
  if (d.commandes) {
    r.confreres = db.tous('SELECT o.id, o.nom FROM confreres k JOIN organisations o ON o.id=k.confrere WHERE k.loueur=? ORDER BY o.nom COLLATE NOCASE', org);
    // Avant d'accepter : ni nom, ni adresse, ni téléphone, ni référence de la commande.
    r.besoins = db.tous(`SELECT b.id, o.nom AS de, b.zone, c.jour, c.creneau, c.fileMax, c.vol, c.dechet, c.sol, c.prio, b.prix, b.taux, b.tonnes, b.prixSup, e.num AS echange FROM besoins b JOIN commandes c ON c.id=b.commande
      LEFT JOIN commandes s ON s.id=c.echangeDe AND s.statut='pleine' AND s.confieA=?1 LEFT JOIN bennes e ON e.id=s.benne
      JOIN confreres k ON k.loueur=c.prestataire AND k.confrere=?1 JOIN organisations o ON o.id=c.prestataire WHERE b.statut='ouvert' AND (b.pour IS NULL OR b.pour=?1) AND coalesce(c.fileMax, c.jour)>=?2 ORDER BY c.jour, c.creneau`, org, m.jourDe(t))
      .map(({ prix, taux, tonnes, prixSup, ...b }) => ({ ...b, ...(d.prix ? { prix, taux, tonnes, prixSup, commission: m.commission(prix, taux) } : {}) }));
  }
  if (d.commandes) r.signalees = signaleesAilleurs(db, org, t);
  if (d.bascule >= 2) r.basculeBranchee = !!db.un('SELECT 1 FROM bascules WHERE prestataire=?', org);
  if (d.camions >= 2 || d.bascule >= 2 || d.matiere >= 2) r.exutoires = exutoiresDe(db, org);
  if (d.bascule >= 3) r.traitements = TRAITEMENTS;
  if (d.matiere >= 2 && !r.flotte) r.flotte = db.tous("SELECT id, nom FROM camions WHERE loueur=? AND etat='ok' ORDER BY nom COLLATE NOCASE", org);
  if (d.matiere) { r.stock = stock(db, org); r.sorties = db.tous('SELECT * FROM sorties WHERE prestataire=? ORDER BY id DESC LIMIT 200', org); }
  if (depot && (d.commandes || d.camions || d.parc)) r.depot = { adresse: depot, ou: lieu(db, depot) };
  if (suspendu) r.suspendu = d.equipe || d.commandes ? suspendu : true;
  if (d.equipe) { r.documents = dossier(db, org, t); r.typesDocuments = m.DOCUMENTS; r.profilsClient = ROLES.chantier.profils; }
  return r;
}

/** Dernier dépôt de chaque document, et s'il y en a un de valide aujourd'hui. */
function dossier(db, prestataire, t) {
  const L = db.tous('SELECT id, type, nom, expire, statut, motif, le FROM documents WHERE prestataire=? ORDER BY le DESC, rowid DESC', prestataire), jour = m.jourDe(t);
  return Object.fromEntries(Object.keys(m.DOCUMENTS).map(k => {
    const D = L.filter(x => x.type === k), valable = D.filter(x => x.statut === 'valide' && x.expire >= jour).sort((a, b) => b.expire.localeCompare(a.expire))[0];
    return [k, { dernier: D[0] ?? null, jusque: valable?.expire ?? null }];
  }));
}

/** Les demandes de la personne, ou toutes pour la plateforme. */
function tickets(db, u) {
  const L = u.plateforme
    ? db.tous(`SELECT t.id, t.sujet, t.ferme, t.cree, o.nom AS entreprise, l.nom AS loueur, c.ref FROM tickets t JOIN organisations o ON o.id=t.organisation
        LEFT JOIN commandes c ON c.id=t.commande LEFT JOIN organisations l ON l.id=c.prestataire AND l.id<>o.id ORDER BY t.ferme, t.cree DESC LIMIT 200`)
    : db.tous('SELECT t.id, t.sujet, t.ferme, t.cree, c.ref FROM tickets t LEFT JOIN commandes c ON c.id=t.commande WHERE t.auteur=? ORDER BY t.ferme, t.cree DESC LIMIT 50', u.id);
  return L.map(t => ({ ...t, messages: db.tous('SELECT plateforme, par, texte, le FROM messages WHERE ticket=? ORDER BY id', t.id) }));
}

/** La plateforme suit l'activité des entreprises, sans les contacts ni les adresses des chantiers. */
function etatPlateforme(db, u, t) {
  const limite = t - 30 * 864e5, prestataires = db.tous("SELECT o.id, o.nom, o.suspendu, o.cree FROM organisations o JOIN roles r ON r.organisation=o.id AND r.role='loueur' ORDER BY o.nom COLLATE NOCASE").map(p => ({
    ...p, ...db.un(`SELECT count(*) AS commandes, coalesce(sum(statut IN ('attente','proposee')),0) AS aTraiter, coalesce(sum(statut IN ('posee','pleine')),0) AS surChantier,
      coalesce(sum(statut='terminee'),0) AS terminees, min(CASE WHEN statut='attente' THEN cree END) AS plusVieille,
      coalesce(sum(CASE WHEN statut='terminee' AND peseLe>=? THEN prix+location+surpoids+tri+prixPrioEnl+prixVide END),0) AS ht30 FROM commandes WHERE prestataire=?`, limite, p.id),
    bennes: db.un("SELECT count(*) AS n FROM bennes WHERE prestataire=? AND etat<>'retiree'", p.id).n, documents: dossier(db, p.id, t),
  }));
  const faites = db.tous("SELECT b.prix, b.taux FROM besoins b JOIN commandes c ON c.id=b.commande WHERE b.statut='pris' AND c.statut='terminee' AND c.peseLe>=?", limite);
  const confreres30 = { n: faites.length, prix: faites.reduce((n, b) => n + b.prix, 0), commission: Math.round(faites.reduce((n, b) => n + (m.commission(b.prix, b.taux) ?? 0), 0) * 100) / 100 };
  return {
    moi: { id: u.id, nom: u.nom, plateforme: true, client: false, droits: droitsDe(u), entreprise: 'Plateforme' }, commandes: [], dechets: m.DECHETS, jour: m.jourDe(t),
    typesDocuments: m.DOCUMENTS, prestataires, identites: identites(db).liste(t), tauxConfreres: tauxConfreres(db), confreres30, tickets: tickets(db, u),
    journal: db.tous(`SELECT j.quoi, j.detail, j.par, j.recu, p.nom FROM journal j JOIN organisations p ON p.id=j.organisation
      WHERE j.quoi IN ('Entreprise suspendue','Suspension levée','Document validé','Document refusé','Document consulté','Code d’identité donné','Identité vérifiée','Identité refusée','Abonnement démarré','Grille d’abonnement changée','Prix d’abonnement convenu','Abonnement arrêté','Annonce retirée par la plateforme') ORDER BY j.id DESC LIMIT 100`),
  };
}

/** Dates possibles. Le client apprend si une benne est disponible, jamais combien. */
export function calendrier(db, u, { vol, sol, loueur, commande }, t = Date.now()) {
  const d = droitsDe(u);
  if (u.role !== 'chantier' && !d.commandes && d.camions < 2) throw new Refus('Tu n’as pas le droit de voir ce planning.', 403);
  // Pour une commande déjà passée, ce sont les camions de celui qui fait le travail qui comptent.
  const c = commande && commandeVue(db, u, d, commande);
  if (!c && u.role === 'chantier' && !db.un('SELECT 1 FROM clients WHERE organisation=? AND prestataire=? AND finLe IS NULL', u.organisation, loueur)) throw new Refus('Choisis le loueur.', 404);
  const p = planning(db, c ? executant(c) : u.role === 'chantier' ? loueur : u.organisation);
  return m.joursReservables(t).map(jour => {
    const creneaux = m.CRENEAUX.map((_, i) => i).filter(creneau => !m.empechement(p, { jour, creneau, prio: false, sol }, t));
    const o = { jour, creneaux, prio: creneaux.length > 0 && !m.empechement(p, { jour, creneau: creneaux[0], prio: true, sol }, t) };
    if (vol) o.benne = m.disponibles(p, vol, jour, t) > 0;
    return o;
  });
}
