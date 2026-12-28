import { droitsDe, ROLES } from './droits.js';
import { planning, reglagesDe, commandeVue, executant } from './actions.js';
import { Refus } from './refus.js';
import * as m from './metier.js';

const PRIX = ['prix', 'locJour', 'prixSup', 'location', 'surpoids', 'tri', 'prixPrioEnl'];
const BASE = ['id', 'ref', 'statut', 'dechet', 'vol', 'adresse', 'cree'];
const SUIVI = ['client', 'source', 'contactNom', 'contactTel', 'sol', 'jour', 'creneau', 'jourDemande', 'prio', 'echangeDe', 'joursInclus', 'tonnesIncluses', 'motif', 'route', 'poseLe', 'receptionne', 'enlJour', 'enlCreneau', 'enlPrio', 'enleveLe'];
const PESEE = ['plein', 'vide', 'net', 'constate', 'peseLe'];
const garde = (c, ...listes) => Object.fromEntries(listes.flat().map(k => [k, c[k]]));

/** Tout ce que la personne a le droit de voir, et rien d'autre. */
export function etat(db, u, t = Date.now()) {
  const d = droitsDe(u), org = u.organisation;
  const r = {
    moi: { id: u.id, nom: u.nom, role: u.role, client: u.role === 'chantier', droits: d, entreprise: db.un('SELECT nom FROM organisations WHERE id=?', org).nom },
    jour: m.jourDe(t), jours: m.joursReservables(t), creneaux: m.CRENEAUX.map(c => c.nom), dechets: m.DECHETS, volumes: m.VOLUMES, problemes: m.PROBLEMES,
    commandes: [],
  };
  if (d.equipe) { r.equipe = equipe(db, u); r.profils = ROLES[u.role].profils; }
  if (u.role === 'chantier') return Object.assign(r, vueChantier(db, u, d, t), { gereParLoueur: !!u.gerant });
  if (u.role === 'loueur') return Object.assign(r, vueLoueur(db, u, d, t));
  return r;
}

/** Mon organisation, et les clients dont je gère les accès. client : la fiche de ce client chez moi. */
const equipe = (db, u) => db.tous(`SELECT u.id, u.nom, u.email, u.role, k.id AS client, u.profils, u.mdp IS NOT NULL AS pret
  FROM utilisateurs u JOIN organisations o ON o.id=u.organisation LEFT JOIN clients k ON k.organisation=o.id AND k.prestataire=o.gerant
  WHERE u.actif=1 AND (o.id=? OR o.gerant=?) ORDER BY u.nom COLLATE NOCASE`, u.organisation, u.organisation).map(x => ({ ...x, profils: JSON.parse(x.profils) }));

/** ou : la condition qui choisit les commandes, sur la table commandes nommée c. */
function lit(db, ou, id) {
  const tout = suite => db.tous(`SELECT c.*, b.num FROM commandes c LEFT JOIN bennes b ON b.id=c.benne WHERE ${ou} AND c.statut ${suite}`, id);
  const problemes = Map.groupBy(db.tous(`SELECT p.* FROM problemes p JOIN commandes c ON c.id=p.commande WHERE ${ou} AND p.regle=0 ORDER BY p.id`, id), x => x.commande);
  const commandes = [...tout("NOT IN ('terminee','refusee','annulee')"), ...tout("IN ('terminee','refusee','annulee') ORDER BY c.cree DESC LIMIT 1000")];
  return { commandes, problemes };
}
function montre(c, listes, problemes, d, t) {
  const o = garde(c, ['num'], ...listes, d.prix ? PRIX : []);
  if (listes.includes(SUIVI)) o.problemes = (problemes.get(c.id) ?? []).map(x => ({ type: x.type, note: x.note, le: x.le }));
  if (d.prix) o.total = m.total(c) + (c.statut === 'posee' ? m.locationDue(c, t) : 0);
  if (c.statut === 'posee') o.reste = c.joursInclus - m.ecart(m.jourDe(c.poseLe), m.jourDe(t));
  return o;
}

function vueChantier(db, u, d, t) {
  const { commandes, problemes } = lit(db, 'c.client IN (SELECT id FROM clients WHERE organisation=?)', u.organisation);
  const loueurs = db.tous('SELECT o.id, o.nom FROM clients k JOIN organisations o ON o.id=k.prestataire WHERE k.organisation=? ORDER BY o.nom COLLATE NOCASE', u.organisation).map(o => {
    const g = reglagesDe(db, o.id);
    return { ...o, rappel: g.rappel, joursInclus: g.jours, ...(d.prix ? { tarifs: g } : {}) };
  });
  // Le chantier connaît son loueur, pas le numéro de sa fiche chez lui.
  return { loueurs, commandes: commandes.filter(c => d.prix || c.auteur === u.id).map(({ client, ...c }) => ({ ...montre(c, [BASE, SUIVI.filter(k => k !== 'client'), PESEE], problemes, d, t), loueur: c.prestataire })) };
}

function vueLoueur(db, u, d, t) {
  const org = u.organisation, p = planning(db, org), { commandes, problemes } = lit(db, '(c.prestataire=?1 OR c.confieA=?1)', org);
  const nomDe = new Map(db.tous('SELECT DISTINCT o.id, o.nom FROM commandes c JOIN organisations o ON o.id IN (c.prestataire, c.confieA) WHERE c.confieA IS NOT NULL AND (c.prestataire=?1 OR c.confieA=?1)', org).map(o => [o.id, o.nom]));
  const besoins = new Map(db.tous("SELECT b.* FROM besoins b JOIN commandes c ON c.id=b.commande WHERE b.statut IN ('ouvert','pris') AND (c.prestataire=?1 OR c.confieA=?1)", org).map(b => [b.commande, b]));
  const vues = { tout: d.commandes >= 1 || d.parc >= 1 || d.finances >= 1, camions: d.camions >= 1, bascule: d.bascule >= 1 };
  const r = { rappel: p.reglages.rappel, joursInclus: p.reglages.jours };
  r.commandes = commandes.flatMap(c => {
    const ici = executant(c) === org, recue = c.confieA === org, b = besoins.get(c.id);
    const roule = ici && vues.camions && ['acceptee', 'pleine'].includes(c.statut), pese = ici && vues.bascule && ['enlevee', 'terminee'].includes(c.statut);
    if (!vues.tout && !roule && !pese) return [];
    const listes = [BASE, ...(vues.tout || roule ? [SUIVI] : []), ...(vues.tout || pese ? [PESEE] : [])];
    if (!recue) return [{ ...montre(c, listes, problemes, d, t), ...(c.confieA ? { confie: nomDe.get(c.confieA) } : {}), ...(b && d.commandes ? { besoin: { ouvert: b.statut === 'ouvert', zone: b.zone, ...(d.prix ? { prix: b.prix } : {}) } } : {}) }];
    // Le confrère reçoit de quoi faire le travail, jamais le nom du client ni ce qu'il paie.
    const { client, ...o } = montre(c, listes, problemes, { ...d, prix: 0 }, t);
    return [{ ...o, recue: nomDe.get(c.prestataire), ...(d.prix ? { prixConfrere: b.prix, taux: b.taux, commission: m.commission(b.prix, b.taux) } : {}) }];
  });
  if (d.prix || d.finances) r.tarifs = p.reglages;
  const occupees = new Map(p.commandes.filter(m.occupe).map(c => [c.benne, c.statut]));
  // Le chauffeur a besoin des numéros pour vérifier un scan sans réseau.
  if (d.parc || d.camions >= 2 || d.commandes || d.bascule >= 2) r.bennes = p.bennes.map(b => ({ num: b.num, vol: b.vol, etat: occupees.get(b.id) ?? (b.etat === 'controle' ? 'controle' : 'libre') }));
  // gere : ce loueur gère encore les accès de ce client.
  if (d.commandes || d.finances || d.equipe) r.clients = db.tous('SELECT k.id, k.nom, o.gerant IS k.prestataire AS gere FROM clients k JOIN organisations o ON o.id=k.organisation WHERE k.prestataire=? ORDER BY k.nom COLLATE NOCASE', org);
  if (d.commandes) r.sms = db.tous('SELECT s.id, s.texte, s.vers, s.statut, s.cree, c.ref FROM sms s JOIN commandes c ON c.id=s.commande WHERE s.prestataire=? ORDER BY s.id DESC LIMIT 50', org);
  if (d.commandes) {
    r.confreres = db.tous('SELECT o.id, o.nom FROM confreres k JOIN organisations o ON o.id=k.confrere WHERE k.loueur=? ORDER BY o.nom COLLATE NOCASE', org);
    // Avant d'accepter : ni nom, ni adresse, ni téléphone, ni référence de la commande.
    r.besoins = db.tous(`SELECT b.id, o.nom AS de, b.zone, c.jour, c.creneau, c.vol, c.dechet, c.sol, c.prio, b.prix, b.taux FROM besoins b JOIN commandes c ON c.id=b.commande
      JOIN confreres k ON k.loueur=c.prestataire AND k.confrere=? JOIN organisations o ON o.id=c.prestataire WHERE b.statut='ouvert' AND c.jour>=? ORDER BY c.jour, c.creneau`, org, m.jourDe(t))
      .map(({ prix, taux, ...b }) => ({ ...b, ...(d.prix ? { prix, taux, commission: m.commission(prix, taux) } : {}) }));
  }
  if (d.equipe) r.profilsClient = ROLES.chantier.profils;
  return r;
}

/** Dates possibles. Le client apprend si une benne est disponible, jamais combien. */
export function calendrier(db, u, { vol, sol, loueur, commande }, t = Date.now()) {
  const d = droitsDe(u);
  if (u.role !== 'chantier' && !d.commandes && d.camions < 2) throw new Refus('Tu n’as pas le droit de voir ce planning.', 403);
  // Pour une commande déjà passée, ce sont les camions de celui qui fait le travail qui comptent.
  const c = commande && commandeVue(db, u, d, commande);
  if (!c && u.role === 'chantier' && !db.un('SELECT 1 FROM clients WHERE organisation=? AND prestataire=?', u.organisation, loueur)) throw new Refus('Choisis le loueur.', 404);
  const p = planning(db, c ? executant(c) : u.role === 'chantier' ? loueur : u.organisation);
  return m.joursReservables(t).map(jour => {
    const creneaux = m.CRENEAUX.map((_, i) => i).filter(creneau => !m.empechement(p, { jour, creneau, prio: false, sol }, t));
    const o = { jour, creneaux, prio: creneaux.length > 0 && !m.empechement(p, { jour, creneau: creneaux[0], prio: true, sol }, t) };
    if (vol) o.benne = m.disponibles(p, vol, jour, t) > 0;
    return o;
  });
}
