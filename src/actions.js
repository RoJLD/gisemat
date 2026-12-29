import { randomBytes, randomUUID, randomInt } from 'node:crypto';
import { Refus } from './refus.js';
import { texte, courriel, MEMBRES } from './comptes.js';
import { droitsDe, ROLES } from './droits.js';
import { voitCommande, executant } from './visible.js';
import * as P from './positions.js';
import { opposee } from './oppositions.js';
import { suitPistes, TYPES, RAYONS } from './pistes.js';
import * as V from './ventes.js';
import * as F from './facturation.js';
import { suitCibles, litPrive } from './cibles.js';
import { litSignature } from './signatures.js';
import { actionsMarche, enAnnonce, achete } from './marche.js';
import { importe } from './importe.js';
import { tientClients, litFacturation, litTarifs, differences } from './clients.js';
import { litIdentite, identiteDe } from './registre.js';
import { litExutoire, traitementDe, changementsExutoire } from './exutoires.js';
import { notePassage, decide } from './passages.js';
import { detacheSignalement, ferme } from './signalements.js';
import { trace, jourDePose } from './corrections.js';
import * as m from './metier.js';

const OPPOSEE = 'Cette entreprise refuse le démarchage dans la base officielle des entreprises.';
const VIEUX = 7 * 864e5, FRAIS = 60 * 60e3;
/** SMS d'un loueur par 24 heures : vers un même numéro, et en tout. */
const SMS_NUMERO = 30, SMS_LOUEUR = 500;
const parmi = (v, liste, quoi) => { if (!liste.includes(v)) throw new Refus(`Choisis ${quoi}.`); return v; };
const entier = (v, min, max, quoi) => { if (!Number.isInteger(v) || v < min || v > max) throw new Refus(`Vérifie ${quoi}.`); return v; };
const libre = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const jourValable = j => /^\d{4}-\d\d-\d\d$/.test(j) && !Number.isNaN(Date.parse(j)) && new Date(j).toISOString().startsWith(j);
const jourTexte = j => new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

export const reglagesDe = (db, prestataire) => ({ ...m.REGLAGES, ...JSON.parse(db.un('SELECT reglages FROM organisations WHERE id=?', prestataire).reglages) });
/** La grille de ce client : celle de son loueur, avec ses prix négociés. */
export const grilleDe = (db, client) => { const k = db.un('SELECT prestataire, tarifs FROM clients WHERE id=?', client); return { ...reglagesDe(db, k.prestataire), ...JSON.parse(k.tarifs) }; };
const ACTIVES = "('attente','proposee','acceptee','posee','pleine','enlevee')";
/** Ce qu'il faut pour savoir ce qui est encore promettable : le travail de ce loueur, y compris celui qu'un confrère lui confie. */
export const planning = (db, prestataire) => ({
  reglages: reglagesDe(db, prestataire),
  bennes: db.tous("SELECT * FROM bennes WHERE prestataire=? AND etat<>'retiree'", prestataire),
  commandes: db.tous(`SELECT * FROM commandes WHERE coalesce(confieA, prestataire)=? AND statut IN ${ACTIVES}`, prestataire),
});

/** Une commande hors de portée répond comme une commande qui n'existe pas. */
/** Ceux qui peuvent confirmer une pose ou un enlèvement chez ce loueur. */
export const chauffeursDe = (db, org) => db.tous(`SELECT id, nom, role, profils FROM ${MEMBRES} WHERE organisation=? AND role='loueur' AND actif=1 ORDER BY nom COLLATE NOCASE`, org)
  .filter(u => droitsDe({ role: u.role, profils: JSON.parse(u.profils) }).camions >= 2).map(({ id, nom }) => ({ id, nom }));
export function commandeVue(db, u, droits, id) {
  const c = db.un('SELECT * FROM commandes WHERE id=?', String(id));
  const aMoi = c && (u.role === 'chantier' ? db.un('SELECT organisation FROM clients WHERE id=?', c.client).organisation === u.organisation && (droits.prix || c.auteur === u.id) : [c.prestataire, c.confieA].includes(u.organisation));
  if (!aMoi) throw new Refus('Cette commande est introuvable.', 404);
  return c;
}

/** Entré moins sorti, par matière. La matière est chez celui qui a pesé la benne, sauf si elle a été vidée ailleurs, ou chez celui qui l'a achetée. annonce : la part déjà proposée sur la place de marché. */
export const stock = (db, prestataire) => Object.fromEntries(Object.keys(m.DECHETS).map(d => {
  const entre = db.un("SELECT coalesce(sum(net),0) AS kg FROM commandes WHERE coalesce(confieA, prestataire)=? AND statut='terminee' AND constate=? AND exutoire IS NULL", prestataire, d).kg + achete(db, prestataire, d), annonce = enAnnonce(db, prestataire, d);
  const sorti = db.un('SELECT coalesce(sum(kg),0) AS kg FROM sorties WHERE prestataire=? AND dechet=?', prestataire, d).kg;
  return [d, { entre, sorti, reste: entre - sorti, ...(annonce ? { annonce } : {}) }];
}));

/** Commission entre confrères, en %. null tant que la plateforme ne l'a pas fixée. */
export const tauxConfreres = db => { const v = db.un("SELECT valeur FROM plateforme WHERE cle='commissionConfreres'")?.valeur; return v === undefined ? null : Number(v); };

export function actions(db, comptes, bascule, positions, identite) {
  const interne = (d, n) => x => x.u.role === 'loueur' && x.droits[d] >= n;
  const client = x => x.u.role === 'chantier';
  const gereAcces = x => x.droits.equipe >= 3;
  const plateforme = x => !!x.u.plateforme;
  const ou = (...f) => x => f.some(g => g(x));
  const prospect = siren => { const p = db.un('SELECT * FROM prospects WHERE siren=?', String(siren)); if (!p) throw new Refus('Ce loueur n’est plus dans la liste.', 404); return p; };
  const pisteur = x => suitPistes(x.u);
  const acquereur = x => suitCibles(x.u);
  const cible = (x, id) => { const c = db.un('SELECT id FROM cibles WHERE id=? AND loueur=?', String(id), x.u.organisation); if (!c) throw new Refus('Cette exploitation est introuvable.', 404); return c; };
  const piste = (x, ref) => {
    const c = db.un('SELECT ref, siren, nom FROM chantiers WHERE ref=?', String(ref));
    if (!c) throw new Refus('Ce chantier n’est plus dans la liste.', 404);
    if (db.un('SELECT 1 FROM refus WHERE loueur=? AND siren=?', x.u.organisation, c.siren)) throw new Refus('Cette entreprise a refusé d’être contactée.', 409);
    return c;
  };

  const commande = (x, id, ...statuts) => {
    const c = commandeVue(db, x.u, x.droits, id);
    if (statuts.length && !statuts.includes(c.statut)) throw new Refus('Cette commande a changé entre-temps. Regarde son nouvel état.', 409);
    return c;
  };
  /** Ce qui touche au client : seulement son loueur, ou le client. */
  const vendue = (x, ...a) => { const c = commande(x, ...a); if (!client(x) && c.prestataire !== x.u.organisation) throw new Refus('Cette commande vient d’un confrère. C’est à lui de le faire.', 403); return c; };
  /** Ce qui se passe sur le terrain : seulement le loueur qui fait le travail. */
  const terrain = (x, ...a) => { const c = commande(x, ...a); if (executant(c) !== x.u.organisation) throw new Refus('Tu as confié cette commande à un confrère. C’est à lui de le faire.', 403); return c; };
  /** Les loueurs dont le planning vient de changer : leur file d'attente est relue à la fin de l'action. */
  const touches = new Set();
  const repartit = x => x.u.role === 'loueur' && (x.droits.camions >= 3 || x.droits.commandes >= 2);
  const arrets = (x, ids) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || new Set(ids).size !== ids.length) throw new Refus('Choisis au moins un arrêt.');
    return ids.map(id => {
      const c = terrain(x, id, 'acceptee', 'pleine');
      if (c.echangeDe && db.un("SELECT 1 FROM commandes WHERE id=? AND statut='pleine'", c.echangeDe)) throw new Refus('Cette benne part avec l’enlèvement de la pleine : attribue cet enlèvement.', 409);
      return c;
    });
  };
  const sansChauffeur = id => db.fait('UPDATE commandes SET chauffeur=NULL, rang=NULL WHERE chauffeur=?', id);
  const change = (c, o) => {
    touches.add(c.prestataire).add(executant(c));
    // Une commande acceptée, reportée ou close n'attend plus.
    if (o.statut && c.fileMax) o = { ...o, fileMax: null };
    // L'attribution vaut pour un seul passage : elle tombe quand il est fait, change de jour ou change de loueur.
    if (o.statut || o.confieA !== undefined || (o.jour && o.jour !== c.jour) || (o.enlJour && o.enlJour !== c.enlJour)) o = { ...o, chauffeur: null, rang: null };
    db.change('commandes', c.id, o); Object.assign(c, o);
    if (['terminee', 'refusee', 'annulee'].includes(o.statut)) db.change('commandes', c.id, { closLe: o.peseLe ?? Date.now() });
    // Une commande qui change de date ou d'état n'est plus celle que les confrères ont vue.
    if (o.statut || o.jour) db.fait("UPDATE besoins SET statut='retire' WHERE commande=? AND statut='ouvert'", c.id);
  };
  /** objet : la benne ou le camion concerné, pour retrouver la ligne dans sa fiche. */
  const note = (x, c, quoi, detail = '', objet = null) => db.ajoute('journal', { organisation: client(x) && c ? c.prestataire : x.u.organisation ?? x.cible, commande: c?.id ?? null, par: x.u.nom, quoi, detail, objet, le: x.le, recu: x.t });
  const passe = (x, c, benne, type) => db.ajoute('passages', { loueur: x.u.organisation, commande: c.id, benne, type, camion: P.camionDe(db, x.u.id, x.le)?.id ?? null, utilisateur: x.u.id, par: x.u.nom, le: x.le });
  const camion = (x, id) => {
    const k = db.un("SELECT * FROM camions WHERE id=? AND loueur=? AND etat='ok'", String(id), x.u.organisation);
    if (!k) throw new Refus('Ce camion est introuvable.', 404);
    return k;
  };
  const previens = (x, c, message) => {
    const vers = m.mobile(c.contactTel);
    // Un message arrivé longtemps après, à cause d'une coupure réseau, tromperait le chantier.
    if (!vers || x.t - x.le > FRAIS || !reglagesDe(db, c.prestataire).sms) return;
    const nom = db.un('SELECT nom FROM organisations WHERE id=?', c.prestataire).nom;
    const { tous, ici } = db.un("SELECT count(*) AS tous, coalesce(sum(vers=?),0) AS ici FROM sms WHERE prestataire=? AND cree>? AND statut<>'echec'", vers, c.prestataire, x.t - 864e5), trop = ici >= SMS_NUMERO || tous >= SMS_LOUEUR;
    // Au-delà, le message est noté mais ne part pas.
    db.ajoute('sms', { prestataire: c.prestataire, commande: c.id, vers, texte: `${nom} : ${message} Commande ${c.ref}.`, cree: x.t, ...(trop ? { statut: 'echec', erreur: 'Limite de SMS par jour atteinte' } : {}) });
  };
  const annonceDate = (x, c) => previens(x, c, `ta benne de ${c.vol} m3 est prévue ${jourTexte(c.jour)}, plutôt ${m.CRENEAUX[c.creneau].nom}. Heure indicative.`);
  /** Chaque commande en file reçoit la première benne libre, dans l'ordre d'arrivée. Sur la rue, ou sans acceptation automatique, le loueur décide. */
  const sertFile = (loueur, t) => {
    const L = db.tous("SELECT * FROM commandes WHERE prestataire=? AND statut='attente' AND fileMax>=? ORDER BY cree, id", loueur, m.jourDe(t));
    if (!L.length || !reglagesDe(db, loueur).auto || db.un('SELECT suspendu FROM organisations WHERE id=?', loueur).suspendu) return;
    const x = { u: { role: 'loueur', organisation: loueur, nom: 'File d’attente' }, t, le: t };
    let p = planning(db, loueur);
    for (const c of L) {
      const o = c.sol === 'prive' && m.placeEnFile(p, c, t);
      if (!o) continue;
      change(c, { statut: 'acceptee', ...o }); note(x, c, 'Acceptée depuis la file d’attente', o.jour); annonceDate(x, c);
      p = planning(db, loueur);
    }
  };
  const limite = (v, depuis, t) => {
    const max = libre(v, 10);
    if (!jourValable(max) || max <= depuis || max > m.plus(m.jourDe(t), m.FILE_MAX)) throw new Refus('Choisis jusqu’à quand tu veux attendre, 60 jours au plus.');
    return max;
  };
  const possible = (p, passage, t) => { const e = m.empechement(p, passage, t); if (e) throw new Refus(e, 409); };
  const benneDe = (x, num) => {
    const k = m.cleBenne(num);
    const b = k && db.tous("SELECT * FROM bennes WHERE prestataire=? AND etat<>'retiree'", x.u.organisation).find(b => m.cleBenne(b.num) === k);
    if (!b) throw new Refus(k ? `Aucune benne ${String(num).slice(0, 20)} dans ton parc.` : 'Scanne ou tape le numéro de la benne.');
    return b;
  };
  /** Une signature, ou la trace que personne n'était là pour signer. Un ancien téléphone n'envoie ni l'une ni l'autre. */
  const signe = (x, c, moment, s, sans) => {
    if (s) db.ajoute('signatures', { commande: c.id, benne: c.benne, moment, ...s, par: x.u.nom, le: x.le });
    else if (sans === true) note(x, c, moment + ' sans signature');
  };
  const pose = (x, c, num, d, s) => {
    const b = benneDe(x, num);
    if (b.vol !== c.vol) throw new Refus(`La benne ${b.num} fait ${b.vol} m³, la commande demande ${c.vol} m³.`);
    if (b.etat !== 'ok') throw new Refus(`La benne ${b.num} attend un contrôle.`);
    if (db.un("SELECT 1 FROM commandes WHERE benne=? AND statut IN ('posee','pleine','enlevee')", b.id)) throw new Refus(`La benne ${b.num} est déjà sortie.`, 409);
    change(c, { statut: 'posee', benne: b.id, poseLe: x.le, posePar: x.u.nom, receptionne: s?.nom ?? libre(d.receptionne, 100), route: null });
    P.posee(db, c, b, d.ou, x.t); passe(x, c, b.id, 'pose'); note(x, c, 'Pose', b.num); signe(x, c, 'Pose', s, d.sansSignature);
    return b;
  };
  /** attend : la commande reste à traiter, même si une benne est libre. */
  const cree = (x, o, p, attend = false) => {
    const auto = !attend && !o.fileMax && o.sol === 'prive' && m.disponibles(p, o.vol, o.jour, x.t) > 0 && (!client(x) || (p.reglages.auto && o.jour !== m.jourDe(x.t)));
    const r = grilleDe(db, o.client), c = {
      id: randomUUID(), ref: 'UW-' + randomInt(36 ** 5, 36 ** 6).toString(36).toUpperCase(), auteur: x.u.id,
      statut: auto ? 'acceptee' : 'attente', prix: m.prixCommande(r, o), ...m.termes(r, o.dechet), fraisVide: r.passage, cree: x.t, ...o, prio: o.prio ? 1 : 0,
    };
    db.ajoute('commandes', c);
    note(x, c, auto ? 'Commande acceptée automatiquement' : o.fileMax ? 'Mise en file d’attente' : 'Commande');
    touches.add(c.prestataire);
    if (auto) annonceDate(x, c);
    return c;
  };
  /** Un échange se fait au même passage. Si un autre loueur reprend la pleine, la vide devient une pose ordinaire. */
  const delie = c => {
    const s = c.echangeDe && db.un('SELECT * FROM commandes WHERE id=?', c.echangeDe);
    if (s && executant(s) !== executant(c)) change(c, { echangeDe: null });
  };
  /** Le poids d'une commande confiée change ce que reçoit le confrère. */
  const peseConfrere = c => {
    const b = c.confieA && db.un("SELECT * FROM besoins WHERE commande=? AND statut='pris'", c.id);
    if (b) db.change('besoins', b.id, { surpoids: m.surpoidsConfrere(b, c.net) });
  };
  const passage = d => ({ jour: libre(d.jour, 10), creneau: d.creneau, prio: !!d.prio });
  /** Une personne de mon organisation, dans l'activité où je suis, ou d'un client dont je gère les accès. */
  const personne = (x, id) => {
    const p = db.un(`SELECT u.*, o.gerant FROM ${MEMBRES} u JOIN organisations o ON o.id=u.organisation WHERE u.id=?1 AND u.actif=1 AND (u.organisation<>?2 OR u.role=?3)`, String(id), x.u.organisation, x.u.role);
    if (!p || (p.organisation !== x.u.organisation && !(x.u.role === 'loueur' && p.gerant === x.u.organisation))) throw new Refus('Cette personne est introuvable.', 404);
    // Après la fin de la relation, les accès du client ne servent plus qu'à relire son historique : le loueur n'y touche plus.
    if (p.organisation !== x.u.organisation && db.un('SELECT finLe FROM clients WHERE prestataire=? AND organisation=?', x.u.organisation, p.organisation)?.finLe) throw new Refus('La relation avec ce client est terminée. Tu ne gères plus ses accès.', 403);
    return p;
  };
  // Par personne et par 24 heures : assez pour un vrai échange, trop peu pour noyer le support.
  const DEMANDES = 10, MESSAGES = 60;
  const peutEcrire = x => {
    if (!x.u.plateforme && db.un('SELECT count(*) AS n FROM messages m JOIN tickets k ON k.id=m.ticket WHERE k.auteur=? AND m.plateforme=0 AND m.le>?', x.u.id, x.t - 864e5).n >= MESSAGES) throw new Refus('Tu as envoyé beaucoup de messages aujourd’hui. Le support te répondra : recommence demain.', 429);
  };
  const ticket = (x, id) => {
    const k = db.un('SELECT * FROM tickets WHERE id=?', String(id));
    if (!k || (!x.u.plateforme && k.auteur !== x.u.id)) throw new Refus('Cette demande est introuvable.', 404);
    return k;
  };
  const visible = (x, id) => { if (!voitCommande(db, x.u, id)) throw new Refus('Cette commande est introuvable.', 404); return id; };
  /** Un lien d'accès ouvre toutes les activités de la personne : il faut les gérer toutes. */
  const gereTout = (x, p) => {
    const miens = x.u.roles.filter(r => droitsDe(r).equipe >= 3).map(r => r.role);
    if (p.id !== x.u.id && p.organisation === x.u.organisation && db.tous(`SELECT role FROM ${MEMBRES} WHERE id=?`, p.id).some(r => !miens.includes(r.role))) throw new Refus(`${p.nom} travaille aussi dans une activité que tu ne gères pas. Demande le lien à la personne qui gère les deux.`, 403);
  };
  const changeMembre = (p, profils) => (p.premier ? db.change('utilisateurs', p.id, { profils }) : db.fait('UPDATE casquettes SET profils=? WHERE utilisateur=? AND role=?', profils, p.id, p.role));
  /** Retire une activité à une personne. Son compte ne ferme que s'il ne lui en reste aucune. */
  const retireMembre = p => {
    if (p.role === 'loueur') { sansChauffeur(p.id); P.arrete(db, p.id, Date.now()); }
    if (p.role === 'chantier') db.fait('DELETE FROM verifications WHERE utilisateur=?', p.id);
    const autre = p.premier && db.un('SELECT role, profils FROM casquettes WHERE utilisateur=? ORDER BY role', p.id);
    if (p.premier && !autre) { db.change('utilisateurs', p.id, { actif: 0 }); fermeAcces(p.id); return; }
    if (autre) db.change('utilisateurs', p.id, autre);
    db.fait('DELETE FROM casquettes WHERE utilisateur=? AND role=?', p.id, autre ? autre.role : p.role);
  };
  /** Chaque activité garde quelqu'un pour la gérer. */
  const garderUnPatron = x => {
    if (!db.tous(`SELECT profils, role FROM ${MEMBRES} WHERE organisation=? AND role=? AND actif=1 AND mdp IS NOT NULL`, x.u.organisation, x.u.role)
      .some(u => droitsDe({ role: u.role, profils: JSON.parse(u.profils) }).equipe >= 3)) throw new Refus('Il faut garder au moins une personne qui gère les accès.');
  };
  const profils = (liste, role) => {
    const p = [...new Set(Array.isArray(liste) ? liste : [])];
    if (!p.length || p.some(k => !Object.hasOwn(ROLES[role].profils, k))) throw new Refus('Choisis au moins un profil.');
    return JSON.stringify(p);
  };
  const clientDe = (x, id) => {
    const c = db.un('SELECT * FROM clients WHERE id=? AND prestataire=?', String(id), x.u.organisation);
    if (!c) throw new Refus('Choisis le client.');
    return c;
  };
  /** Un client avec qui on travaille encore : il faut l'être pour une nouvelle commande, un prix négocié ou un accès. */
  const clientActif = (x, id) => { const f = clientDe(x, id); if (f.finLe) throw new Refus(`La relation avec ${f.nom} est terminée. Reprends-la d’abord dans sa fiche.`, 409); return f; };
  /** La fiche concernée par la fin d'une relation, vue par le loueur ou par le client. */
  const lien = (x, d) => {
    if (!client(x)) return clientDe(x, d.client);
    const f = db.un('SELECT * FROM clients WHERE organisation=? AND prestataire=?', x.u.organisation, String(d.loueur));
    if (!f) throw new Refus('Choisis le loueur.');
    return f;
  };
  /** La fiche du chantier chez le loueur choisi. Avec un seul loueur, il n'y a pas à choisir. */
  const chezLoueur = (x, loueur) => {
    const L = db.tous('SELECT * FROM clients WHERE organisation=? AND finLe IS NULL', x.u.organisation);
    if (!L.length) throw new Refus('Relie d’abord ton entreprise à un loueur.');
    const f = loueur ? L.find(c => c.prestataire === loueur) : L.length === 1 && L[0];
    if (!f) throw new Refus('Choisis le loueur.');
    return f;
  };
  /** Seule l'activité de loueur gère les accès des clients. */
  const gere = (x, organisation) => x.u.role === 'loueur' && db.un('SELECT gerant FROM organisations WHERE id=?', organisation).gerant === x.u.organisation;
  const fermeAcces = id => { P.arrete(db, id, Date.now()); db.fait('DELETE FROM sessions WHERE utilisateur=?', id); db.fait('DELETE FROM liens WHERE utilisateur=?', id); db.fait('DELETE FROM verifications WHERE utilisateur=?', id); };
  const nomLibre = (x, nom) => {
    const deja = db.tous('SELECT nom, finLe FROM clients WHERE prestataire=?', x.u.organisation).find(c => c.nom.toLowerCase() === nom.toLowerCase());
    if (deja) throw new Refus(`Tu as déjà un client ${nom}.${deja.finLe ? ' La relation est terminée : ouvre sa fiche pour la reprendre.' : ''}`);
  };

  const entreprise = (x, id) => {
    const p = db.un("SELECT o.* FROM organisations o JOIN roles r ON r.organisation=o.id AND r.role='loueur' WHERE o.id=?", String(id));
    if (!p) throw new Refus('Cette entreprise est introuvable.', 404);
    x.cible = p.id;
    return p;
  };
  /** Le poids de la bascule est relu ici : l'écran ne peut pas en inventer un et le dire automatique. */
  const exutoire = (x, id) => {
    const e = db.un("SELECT * FROM exutoires WHERE id=? AND loueur=? AND etat='ok'", String(id), x.u.organisation);
    if (!e) throw new Refus('Choisis un exutoire de ta liste.', 404);
    return e;
  };
  const poids = (x, d) => (d.bascule === true ? { kg: entier(bascule.lit(x.u.organisation), 1, 60000, 'le poids de la bascule'), par: 'bascule' } : { kg: entier(d.kg, 1, 60000, 'le poids, en kg'), par: 'main' });

  const LISTE = {
    // ---- Commandes
    commander: [ou(client, interne('commandes', 2)), (x, d) => {
      const fiche = client(x) ? chezLoueur(x, d.loueur) : clientActif(x, d.client);
      const o = {
        prestataire: fiche.prestataire, client: fiche.id, source: client(x) ? 'Appli' : parmi(d.source, ['Téléphone', 'Waste Marketplace', 'Autre'], 'd’où vient la commande'),
        dechet: parmi(d.dechet, Object.keys(m.DECHETS), 'le déchet'), vol: parmi(d.vol, m.VOLUMES, 'la taille'),
        adresse: texte(d.adresse, 'l’adresse du chantier'), contactNom: libre(d.contactNom, 100), contactTel: libre(d.contactTel, 30),
        sol: parmi(d.sol, ['prive', 'rue'], 'où poser la benne'), ...passage(d),
      };
      if (o.dechet === 'gravats' && o.vol > 10) throw new Refus('Des gravats dans plus de 10 m³ seraient trop lourds à lever.');
      if (db.un('SELECT suspendu FROM organisations WHERE id=?', fiche.prestataire).suspendu) throw new Refus('Cette entreprise ne prend plus de nouvelle commande pour l’instant.', 409);
      const p = planning(db, fiche.prestataire);
      if (d.fileMax) {
        // jour devient le premier jour qui convient. La priorité règle l'ordre d'une tournée, pas celui de la file.
        if (!jourValable(o.jour) || o.jour < m.jourDe(x.t)) throw new Refus('Choisis à partir de quel jour tu veux la benne.');
        Object.assign(o, { creneau: 0, prio: false, fileMax: limite(d.fileMax, o.jour, x.t) });
        if (db.un("SELECT count(*) AS n FROM commandes WHERE client=? AND statut='attente' AND fileMax>=?", fiche.id, m.jourDe(x.t)).n >= m.FILE_CLIENT) throw new Refus(`${client(x) ? 'Ton entreprise a' : 'Ce client a'} déjà ${m.FILE_CLIENT} commandes en file d’attente chez ce loueur. Annules-en une d’abord.`, 409);
        if (!p.bennes.some(b => b.vol === o.vol)) throw new Refus(`Ce loueur n’a aucune benne de ${o.vol} m³. Choisis une autre taille.`, 409);
      } else possible(p, o, x.t);
      const c = cree(x, o, p);
      if (o.fileMax) { sertFile(c.prestataire, x.t); c.statut = db.un('SELECT statut FROM commandes WHERE id=?', c.id).statut; }
      return { ref: c.ref, statut: c.statut, ...(o.fileMax && c.statut === 'attente' ? { file: true } : {}) };
    }],
    accepter: [interne('commandes', 2), (x, d) => {
      const c = vendue(x, d.id, 'attente'), file = m.enFile(c, m.jourDe(x.t)), p = planning(db, c.prestataire), o = file ? { jour: libre(d.jour, 10), creneau: d.creneau } : { jour: c.jour };
      if (file) {
        if (o.jour < c.jour || o.jour > c.fileMax) throw new Refus('Le client n’a pas accepté cette date. Propose-la-lui.', 409);
        possible(p, { ...o, prio: false, sol: c.sol, sauf: c.id }, x.t);
      } else if (c.fileMax) throw new Refus('Le délai de cette commande est passé. Propose une autre date.', 409);
      if (m.disponibles(p, c.vol, o.jour, x.t, { sauf: c.id, ferme: true }) < 1) throw new Refus(`Aucune benne de ${c.vol} m³ libre ce jour-là. Propose une autre date.`, 409);
      delie(c); change(c, { statut: 'acceptee', ...o }); note(x, c, 'Commande acceptée'); annonceDate(x, c);
    }],
    attendre: [client, (x, d) => {
      const c = vendue(x, d.id, 'attente');
      if (!c.fileMax) throw new Refus('Cette commande a déjà une date.', 409);
      const fileMax = limite(d.fileMax, m.jourDe(x.t), x.t);
      if (fileMax <= c.fileMax) throw new Refus('Choisis une date plus tardive.');
      change(c, { fileMax }); note(x, c, 'Attend plus longtemps', fileMax);
    }],
    proposer: [interne('commandes', 2), (x, d) => {
      const c = vendue(x, d.id, 'attente'), o = { ...passage(d), prio: c.prio, sol: c.sol, sauf: c.id }, p = planning(db, c.prestataire);
      possible(p, o, x.t);
      if (m.disponibles(p, c.vol, o.jour, x.t, { sauf: c.id, ferme: true }) < 1) throw new Refus(`Aucune benne de ${c.vol} m³ libre ce jour-là.`, 409);
      delie(c); change(c, { statut: 'proposee', jourDemande: c.fileMax ? null : c.jour, jour: o.jour, creneau: o.creneau });
      note(x, c, 'Autre date proposée', o.jour);
      previens(x, c, `nous te proposons une autre date, ${jourTexte(c.jour)}. Réponds dans l’appli.`);
    }],
    repondre: [ou(client, interne('commandes', 2)), (x, d) => {
      const c = vendue(x, d.id, 'proposee');
      if (d.ok !== true) { change(c, { statut: 'annulee' }); note(x, c, 'Autre date refusée'); return; }
      const ok = c.jour >= m.jourDe(x.t) && m.disponibles(planning(db, c.prestataire), c.vol, c.jour, x.t, { sauf: c.id, ferme: true }) > 0;
      change(c, { statut: ok ? 'acceptee' : 'attente' }); note(x, c, 'Autre date acceptée');
      if (ok) annonceDate(x, c);
      return { statut: c.statut };
    }],
    refuser: [interne('commandes', 2), (x, d) => {
      const c = vendue(x, d.id, 'attente', 'proposee');
      change(c, { statut: 'refusee', motif: libre(d.motif) }); note(x, c, 'Commande refusée', c.motif);
      previens(x, c, 'nous ne pouvons pas assurer ta commande.');
    }],
    annuler: [ou(client, interne('commandes', 2)), (x, d) => {
      const c = vendue(x, d.id, 'attente', 'proposee', 'acceptee');
      if (client(x) && c.statut === 'acceptee') throw new Refus('Cette commande est acceptée. Appelle le prestataire pour l’annuler.', 409);
      change(c, { statut: 'annulee' }); note(x, c, 'Commande annulée');
    }],
    demanderEnlevement: [ou(client, interne('commandes', 2)), (x, d) => {
      const c = vendue(x, d.id, 'posee'), o = { ...passage(d), sol: 'prive' };
      if (d.remplacer && db.un('SELECT finLe FROM clients WHERE id=?', c.client).finLe) throw new Refus('La relation avec ce loueur est terminée : la benne peut être enlevée, mais pas remplacée.', 409);
      const p = planning(db, executant(c));
      possible(p, o, x.t);
      change(c, { statut: 'pleine', enlJour: o.jour, enlCreneau: o.creneau, enlPrio: o.prio ? 1 : 0, prixPrioEnl: o.prio ? grilleDe(db, c.client).prio : 0, location: m.locationDue(c, x.t), route: null });
      note(x, c, 'Enlèvement demandé', o.jour); ferme(db, c.id, 'vu', x);
      if (!d.remplacer) return;
      // La priorité est déjà payée sur l'enlèvement : c'est le même arrêt.
      const n = cree(x, { prestataire: c.prestataire, client: c.client, source: client(x) ? 'Appli' : 'Autre', dechet: c.dechet, vol: c.vol, adresse: c.adresse, contactNom: c.contactNom, contactTel: c.contactTel, sol: c.sol, jour: o.jour, creneau: o.creneau, prio: false, echangeDe: c.id }, planning(db, c.prestataire), !!c.confieA);
      return { ref: n.ref, statut: n.statut };
    }],
    decaler: [ou(interne('commandes', 2), interne('camions', 2)), (x, d) => {
      const c = terrain(x, d.id, 'acceptee', 'pleine'), p = planning(db, executant(c)), enl = c.statut === 'pleine';
      const lie = enl && p.commandes.find(z => z.echangeDe === c.id && z.statut === 'acceptee');
      const o = { ...passage(d), prio: enl ? c.enlPrio : c.prio, sol: enl ? 'prive' : c.sol, sauf: c.id };
      possible(p, o, x.t);
      const aPoser = enl ? lie : c;
      if (aPoser && m.disponibles(p, aPoser.vol, o.jour, x.t, { sauf: aPoser.id, ferme: true }) < 1) throw new Refus(`Aucune benne de ${aPoser.vol} m³ libre ce jour-là.`, 409);
      change(c, enl ? { enlJour: o.jour, enlCreneau: o.creneau, route: null } : { jour: o.jour, creneau: o.creneau, route: null });
      if (lie) change(lie, { jour: o.jour, creneau: o.creneau });
      // La benne vide pas encore accordée suit la date de la pleine.
      if (enl) db.fait("UPDATE commandes SET jour=?, creneau=? WHERE echangeDe=? AND statut='attente'", o.jour, o.creneau, c.id);
      note(x, c, 'Date changée', o.jour);
      previens(x, c, `nouvelle date de passage, ${jourTexte(o.jour)}, plutôt ${m.CRENEAUX[o.creneau].nom}.`);
    }],

    // ---- Corrections
    /** Seuls les champs envoyés changent. Le client et le prix restent au loueur du client, la pose à celui qui l'a faite. */
    corriger: [ou(interne('commandes', 2), interne('camions', 3)), (x, d) => {
      const de = k => d[k] !== undefined && d[k] !== null, dossier = ['adresse', 'contactNom', 'contactTel', 'vol', 'dechet', 'prix'].some(de), chantier = de('num') || de('jourPose');
      if (dossier && x.droits.commandes < 2) throw new Refus('Tu n’as pas le droit de changer cette commande.', 403);
      const c = commande(x, d.id, 'attente', 'proposee', 'acceptee', 'posee', 'pleine'), avant = { ...c }, o = {};
      if (dossier) vendue(x, d.id);
      if (chantier) terrain(x, d.id, 'posee', 'pleine');
      if (de('adresse')) o.adresse = texte(d.adresse, 'l’adresse du chantier');
      if (de('contactNom')) o.contactNom = libre(d.contactNom, 100);
      if (de('contactTel')) o.contactTel = libre(d.contactTel, 30);
      const vol = de('vol') ? parmi(d.vol, m.VOLUMES, 'la taille') : c.vol, dechet = de('dechet') ? parmi(d.dechet, Object.keys(m.DECHETS), 'le déchet') : c.dechet;
      if (vol !== c.vol || dechet !== c.dechet) {
        if (c.confieA) throw new Refus('Un confrère a pris cette commande telle quelle. Vois avec lui avant de changer la taille ou le déchet.', 409);
        if (vol !== c.vol && c.benne) throw new Refus('La benne est déjà posée. Si ce n’est pas la bonne, corrige son numéro ou annule la pose.', 409);
        if (vol !== c.vol && c.route) throw new Refus('Le camion est déjà en route avec sa benne.', 409);
        if (dechet === 'gravats' && vol > 10) throw new Refus('Des gravats dans plus de 10 m³ seraient trop lourds à lever.');
        if (c.fileMax && !db.un("SELECT 1 FROM bennes WHERE prestataire=? AND vol=? AND etat<>'retiree'", c.prestataire, vol)) throw new Refus(`Cette commande attend une benne, et ton parc n’en a aucune de ${vol} m³.`, 409);
        if (vol !== c.vol && c.statut !== 'attente' && m.disponibles(planning(db, c.prestataire), vol, c.jour, x.t, { sauf: c.id, ferme: true }) < 1) throw new Refus(`Aucune benne de ${vol} m³ libre ce jour-là.`, 409);
        const r = grilleDe(db, c.client), prix = k => m.prixCommande(r, { ...k, prio: false }), t = m.termes(r, dechet);
        // Seul l'écart de la grille s'ajoute : un prix convenu ou un ancien tarif reste la base.
        Object.assign(o, { vol, dechet, prix: Math.max(0, c.prix + prix({ vol, dechet }) - prix(c)) });
        if ((dechet === 'gravats') !== (c.dechet === 'gravats')) Object.assign(o, { tonnesIncluses: t.tonnesIncluses, prixSup: t.prixSup });
      }
      if (de('prix')) {
        if (x.droits.prix < 1) throw new Refus('Tu n’as pas le droit de changer un prix.', 403);
        o.prix = entier(d.prix, 0, 20000, 'le prix, en euros entiers');
      }
      const b = de('num') ? benneDe(x, d.num) : null, autre = b && b.id !== c.benne;
      if (autre) {
        if (b.vol !== c.vol) throw new Refus(`La benne ${b.num} fait ${b.vol} m³, la commande demande ${c.vol} m³. Annule la pose, puis corrige la taille.`);
        if (b.etat !== 'ok') throw new Refus(`La benne ${b.num} attend un contrôle.`);
        if (db.un("SELECT 1 FROM commandes WHERE benne=? AND statut IN ('posee','pleine','enlevee')", b.id)) throw new Refus(`La benne ${b.num} est déjà sortie.`, 409);
        const num = db.un('SELECT num FROM bennes WHERE id=?', c.benne).num;
        detacheSignalement(db, c.id); P.echange(db, c, b); db.fait("UPDATE passages SET benne=? WHERE commande=? AND type='pose'", b.id, c.id);
        trace(db, x, c, { benne: [num, b.num] }); note(x, null, 'Pose annulée', c.ref, c.benne); change(c, { benne: b.id });
      }
      if (de('jourPose') && d.jourPose !== m.jourDe(c.poseLe)) {
        if (c.statut !== 'posee') throw new Refus('L’enlèvement est déjà demandé : la location est calculée. La date de pose ne change plus.', 409);
        const le = jourDePose(db, c, String(d.jourPose), x.t);
        trace(db, x, c, { poseLe: [c.poseLe, le] }); change(c, { poseLe: le }); db.fait("UPDATE passages SET le=? WHERE commande=? AND type='pose'", le, c.id);
      }
      const change1 = Object.keys(o).filter(k => o[k] !== avant[k]);
      if (!change1.length && c.benne === avant.benne && c.poseLe === avant.poseLe) throw new Refus('Rien n’a changé.');
      const visibles = ['adresse', 'contactNom', 'contactTel', 'vol', 'dechet', 'prix'].filter(k => change1.includes(k));
      if (visibles.length) {
        trace(db, x, c, Object.fromEntries(visibles.map(k => [k, [avant[k], o[k]]]))); change(c, o);
        // Un échange se fait au même endroit : la benne vide et la pleine changent d'adresse ensemble.
        const lie = visibles.includes('adresse') && db.un("SELECT * FROM commandes WHERE (echangeDe=?1 AND statut IN ('attente','acceptee')) OR (id=?2 AND statut='pleine')", c.id, c.echangeDe);
        if (lie) { trace(db, x, lie, { adresse: [lie.adresse, o.adresse] }); change(lie, { adresse: o.adresse }); }
        // Les confrères ont vu une autre commande : à proposer de nouveau.
        if (visibles.some(k => ['adresse', 'vol', 'dechet'].includes(k)) && db.fait("UPDATE besoins SET statut='retire' WHERE commande=? AND statut='ouvert'", c.id).changes) note(x, c, 'Plus proposée aux confrères');
      }
      note(x, c, 'Commande corrigée');
      return { ...(x.droits.prix >= 1 && c.prix !== avant.prix ? { prix: c.prix } : {}) };
    }],
    /** La pose a été confirmée sur la mauvaise commande : la benne redevient libre, et la commande est de nouveau à poser. */
    annulerPose: [ou(interne('commandes', 2), interne('camions', 3)), (x, d) => {
      const c = terrain(x, d.id, 'posee'), { num } = db.un('SELECT num FROM bennes WHERE id=?', c.benne);
      trace(db, x, c, { pose: [JSON.stringify({ num, le: c.poseLe, receptionne: c.receptionne ?? '' }), ''] });
      ferme(db, c.id, 'ecarte', x); P.detache(db, c); db.fait("DELETE FROM passages WHERE commande=? AND type='pose'", c.id);
      note(x, c, 'Pose annulée', num); note(x, null, 'Pose annulée', c.ref, c.benne);
      change(c, { statut: 'acceptee', benne: null, poseLe: null, posePar: null, receptionne: null, route: null });
      previens(x, c, 'la pose annoncée était une erreur. Ta benne reste prévue.');
    }],

    // ---- Confrères
    codeConfrere: [interne('commandes', 3), x => { note(x, null, 'Code pour un confrère'); return { codeLoueur: comptes.creeCode(x.u.organisation) }; }],
    relierConfrere: [interne('commandes', 3), (x, d) => {
      const confrere = comptes.utiliseCode(d.code, 'loueur'), loueur = x.u.organisation;
      if (confrere === loueur) throw new Refus('Ce code est le tien. Donne-le à ton confrère.');
      if (db.un('SELECT 1 FROM confreres WHERE loueur=? AND confrere=?', loueur, confrere)) throw new Refus('Vous êtes déjà confrères.');
      db.ajoute('confreres', { loueur, confrere, cree: x.t }); db.ajoute('confreres', { loueur: confrere, confrere: loueur, cree: x.t });
      note(x, null, 'Confrère ajouté', confrere);
    }],
    retirerConfrere: [interne('commandes', 3), (x, d) => {
      db.fait('DELETE FROM confreres WHERE (loueur=?1 AND confrere=?2) OR (loueur=?2 AND confrere=?1)', x.u.organisation, String(d.id));
      note(x, null, 'Confrère retiré', libre(d.id));
    }],
    confier: [interne('commandes', 2), (x, d) => {
      const tonnes = d.tonnes ?? null, prixSup = tonnes === null ? null : entier(d.prixSup, 0, 2000, 'le prix de la tonne en plus');
      if (tonnes !== null && !(typeof tonnes === 'number' && tonnes >= 0 && tonnes <= 40)) throw new Refus('Vérifie les tonnes incluses.');
      const c = vendue(x, d.id, 'attente', 'acceptee'), zone = texte(d.zone, 'la zone, par exemple la ville', 60), prix = entier(d.prix, 0, 20000, 'le prix pour le confrère');
      if (c.confieA) throw new Refus('Un confrère a déjà pris cette commande.', 409);
      if (c.route) throw new Refus('Le camion est déjà en route.', 409);
      const pleine = c.echangeDe && db.un("SELECT * FROM commandes WHERE id=? AND statut='pleine'", c.echangeDe), pour = pleine?.confieA ?? null;
      if (pleine && !pour) throw new Refus('Cette benne remplace une pleine : c’est le même camion qui doit passer.');
      if (zone.toLowerCase() === c.adresse.toLowerCase()) throw new Refus('Indique seulement la ville ou le quartier, pas l’adresse.');
      if (!db.un('SELECT 1 FROM confreres WHERE loueur=?', x.u.organisation)) throw new Refus('Ajoute d’abord un confrère.');
      if (pour && !db.un('SELECT 1 FROM confreres WHERE loueur=? AND confrere=?', x.u.organisation, pour)) throw new Refus('Celui qui reprend la pleine n’est plus ton confrère. Accepte la commande pour la poser toi-même.', 409);
      if (db.un("SELECT 1 FROM besoins WHERE commande=? AND statut='ouvert'", c.id)) throw new Refus('Cette commande est déjà proposée à tes confrères.', 409);
      db.ajoute('besoins', { id: randomUUID(), commande: c.id, zone, prix, tonnes, prixSup, pour, taux: tauxConfreres(db), cree: x.t }); note(x, c, 'Proposée aux confrères', `${zone}, ${prix} €${tonnes === null ? '' : `, puis ${prixSup} € la tonne au-delà de ${tonnes} t`}`);
    }],
    reprendre: [interne('commandes', 2), (x, d) => {
      const c = vendue(x, d.id);
      if (!db.fait("UPDATE besoins SET statut='retire' WHERE commande=? AND statut='ouvert'", c.id).changes) throw new Refus('Un confrère a déjà pris cette commande.', 409);
      note(x, c, 'Plus proposée aux confrères');
    }],
    prendre: [interne('commandes', 2), (x, d) => {
      const moi = x.u.organisation, b = db.un(`SELECT b.* FROM besoins b JOIN commandes c ON c.id=b.commande JOIN confreres k ON k.loueur=c.prestataire AND k.confrere=?1 WHERE b.id=?2 AND (b.pour IS NULL OR b.pour=?1)`, moi, String(d.id));
      if (!b) throw new Refus('Cette demande est introuvable.', 404);
      if (b.statut !== 'ouvert') throw new Refus('Trop tard : cette demande n’est plus ouverte.', 409);
      if (db.un('SELECT suspendu FROM organisations WHERE id=?', moi).suspendu) throw new Refus('Ton compte est suspendu : tu ne peux pas prendre de nouvelle commande.', 409);
      const c = db.un('SELECT * FROM commandes WHERE id=?', b.commande), p = planning(db, moi), nouvelle = c.statut === 'attente';
      const o = m.enFile(c, m.jourDe(x.t)) ? m.placeEnFile(p, c, x.t) : { jour: c.jour, creneau: c.creneau };
      if (!o) throw new Refus(`Tu n’as aucune benne de ${c.vol} m³ libre d’ici là.`, 409);
      // Pour un échange, le camion passe déjà ce jour-là : la pleine ne compte pas en plus.
      possible(p, { ...c, ...o, sauf: c.echangeDe }, x.t);
      if (m.disponibles(p, c.vol, o.jour, x.t, { ferme: true }) < 1) throw new Refus(`Tu n’as aucune benne de ${c.vol} m³ libre ce jour-là.`, 409);
      db.change('besoins', b.id, { statut: 'pris', par: moi });
      change(c, { statut: 'acceptee', confieA: moi, ...o }); note(x, c, 'Prise à un confrère');
      if (nouvelle) annonceDate(x, c);
      return { ref: c.ref };
    }],
    rendre: [interne('commandes', 2), (x, d) => {
      const c = terrain(x, d.id, 'acceptee');
      if (!c.confieA) throw new Refus('Cette commande est la tienne.');
      if (c.route || (c.echangeDe && db.un('SELECT route FROM commandes WHERE id=?', c.echangeDe).route)) throw new Refus('Le camion est déjà en route.', 409);
      db.fait("UPDATE besoins SET statut='rendu' WHERE commande=? AND statut='pris'", c.id);
      change(c, { statut: 'attente', confieA: null }); note(x, c, 'Rendue au confrère');
    }],

    // ---- Rachat
    noterCible: [acquereur, (x, d) => { db.change('cibles', cible(x, d.id).id, { prive: JSON.stringify(litPrive(d)) }); }],
    effacerCible: [acquereur, (x, d) => { db.fait('DELETE FROM cibles WHERE id=?', cible(x, d.id).id); }],

    // ---- Répartition des arrêts
    /** chauffeur vide : l'arrêt redevient visible par tous les chauffeurs. */
    attribuer: [repartit, (x, d) => {
      const L = arrets(x, d.ids), qui = d.chauffeur ? chauffeursDe(db, x.u.organisation).find(u => u.id === d.chauffeur) : null;
      if (d.chauffeur && !qui) throw new Refus('Ce chauffeur n’a plus d’accès.', 404);
      for (const c of L) {
        if (c.chauffeur === (qui?.id ?? null)) continue;
        if (c.route) throw new Refus('Le camion est déjà en route vers cet arrêt.', 409);
        change(c, { chauffeur: qui?.id ?? null, rang: null }); note(x, c, qui ? 'Arrêt attribué' : 'Arrêt à attribuer', qui?.nom ?? '');
      }
    }],
    /** ids : tous les arrêts d'un chauffeur pour un jour, dans l'ordre voulu. */
    ordonner: [repartit, (x, d) => {
      const L = arrets(x, d.ids);
      if (L.some(c => c.chauffeur !== L[0].chauffeur)) throw new Refus('La répartition a changé entre-temps. Regarde le nouvel ordre.', 409);
      L.forEach((c, i) => change(c, { rang: i + 1 }));
    }],

    // ---- Tournée
    partir: [interne('camions', 2), (x, d) => {
      const c = terrain(x, d.id, 'acceptee', 'pleine');
      if (c.route) return;
      change(c, { route: x.le, routePar: x.u.id }); note(x, c, 'Camion en route'); previens(x, c, `le camion${c.confieA && reglagesDe(db, c.prestataire).nomConfrere ? ' de ' + db.un('SELECT nom FROM organisations WHERE id=?', c.confieA).nom : ''} est en route vers ton chantier.`);
    }],
    poser: [interne('camions', 2), (x, d) => {
      const c = terrain(x, d.id, 'acceptee'), b = pose(x, c, d.num, d, litSignature(d.signature));
      previens(x, c, `la benne ${b.num} est posée. ${c.joursInclus} jours inclus.`);
    }],
    enlever: [interne('camions', 2), (x, d) => {
      const c = terrain(x, d.id, 'pleine'), b = benneDe(x, d.num), s = litSignature(d.signature);
      if (b.id !== c.benne) throw new Refus(`La benne ${b.num} n’est pas celle de ce chantier.`);
      if (d.numVide) {
        const n = db.un("SELECT * FROM commandes WHERE echangeDe=? AND statut='acceptee' AND coalesce(confieA, prestataire)=?", c.id, x.u.organisation);
        if (!n) throw new Refus('La benne vide de cet échange n’est pas encore accordée.', 409);
        if (benneDe(x, d.numVide).id === c.benne) throw new Refus('La benne vide et la benne pleine ont le même numéro.');
        pose(x, n, d.numVide, d, s);
      }
      change(c, { statut: 'enlevee', enleveLe: x.le, enlevePar: x.u.nom, route: null }); db.change('bennes', b.id, { ancre: null }); passe(x, c, b.id, 'enlevement'); note(x, c, 'Enlèvement', b.num); signe(x, c, 'Enlèvement', s, d.sansSignature);
    }],
    signaler: [interne('camions', 2), (x, d) => {
      const c = terrain(x, d.id, 'acceptee', 'posee', 'pleine');
      db.ajoute('problemes', { commande: c.id, type: parmi(d.type, m.PROBLEMES, 'le problème'), note: libre(d.note), par: x.u.nom, le: x.le });
      change(c, { route: null }); note(x, c, 'Problème signalé', d.type);
      if (d.passage && c.statut !== 'posee' && notePassage(db, x, c, { type: d.type, note: libre(d.note), photo: d.passage.photo })) note(x, c, 'Passage à vide', d.type);
    }],
    /** facture : oui ou non. Le bureau peut changer d'avis tant que la commande n'est pas archivée. */
    deciderPassage: [interne('commandes', 2), (x, d) => {
      const c = vendue(x, d.id), facture = d.facture === true;
      if (c.closLe && c.closLe < m.archivesAvant(x.t)) throw new Refus('Cette commande est archivée. Elle ne se modifie plus.', 409);
      const prixVide = decide(db, x, c, Number(d.passage), facture);
      change(c, { prixVide }); note(x, c, facture ? 'Passage à vide facturé' : 'Passage à vide non facturé');
    }],
    /** La benne signalée par un passant n'est pas pleine. Sans commande, le signalement vient d'une benne au dépôt. */
    ecarterSignalement: [ou(client, interne('commandes', 2)), (x, d) => {
      if (d.id) { const c = vendue(x, d.id, 'posee'); if (!ferme(db, c.id, 'ecarte', x)) throw new Refus('Ce signalement est déjà réglé.', 409); note(x, c, 'Signalement écarté'); return; }
      if (client(x) || !db.fait("UPDATE signalements SET etat='ecarte', par=?, faitLe=? WHERE id=? AND etat='ouvert' AND commande IS NULL AND benne IN (SELECT id FROM bennes WHERE prestataire=?)", x.u.nom, x.t, Number(d.signalement), x.u.organisation).changes) throw new Refus('Ce signalement est déjà réglé.', 409);
    }],
    reglerProblemes: [interne('commandes', 2), (x, d) => {
      const c = commande(x, d.id);
      db.fait('UPDATE problemes SET regle=1 WHERE commande=?', c.id); note(x, c, 'Problème réglé');
    }],

    // ---- Bascule
    peserPlein: [interne('bascule', 2), (x, d) => {
      const c = terrain(x, d.id, 'enlevee'), p = poids(x, d);
      change(c, { plein: p.kg, pleinPar: p.par }); note(x, c, 'Pesée pleine', `${p.kg} kg, ${p.par}`);
    }],
    peserVide: [interne('bascule', 2), (x, d) => {
      const c = terrain(x, d.id, 'enlevee');
      if (!c.plein) throw new Refus('Enregistre d’abord le poids plein.', 409);
      const p = poids(x, d), vide = p.kg;
      if (vide >= c.plein) throw new Refus('Le poids vide doit être plus petit que le poids plein.');
      const r = m.pesee(c, grilleDe(db, c.client), c.plein, vide, parmi(d.constate, Object.keys(m.DECHETS), 'le déchet constaté'));
      change(c, { ...r, videPar: p.par, statut: 'terminee', peseLe: x.le, pesePar: x.u.nom }); peseConfrere(c);
      if (d.bonEtat !== true) { db.change('bennes', c.benne, { etat: 'controle' }); note(x, null, 'Benne à contrôler', '', c.benne); }
      note(x, c, 'Pesée vide', `${vide} kg, ${p.par}`); previens(x, c, `ta benne est pesée, ${r.net} kg net. Le bon est dans l’appli.`);
      return { net: r.net };
    }],
    /** La benne est vidée chez un autre : les deux poids viennent du bon de ce site, et la matière n'entre pas au dépôt. */
    viderExutoire: [ou(interne('camions', 2), interne('bascule', 2)), (x, d) => {
      const c = terrain(x, d.id, 'enlevee'), e = exutoire(x, d.exutoire), plein = entier(d.plein, 1, 60000, 'le poids plein'), vide = entier(d.vide, 1, 60000, 'le poids vide');
      if (c.plein) throw new Refus('La pesée de cette benne a déjà commencé au dépôt.', 409);
      if (vide >= plein) throw new Refus('Le poids vide doit être plus petit que le poids plein.');
      const constate = parmi(d.constate, Object.keys(m.DECHETS), 'le déchet constaté'), r = m.pesee(c, grilleDe(db, c.client), plein, vide, constate);
      change(c, { ...r, pleinPar: 'exutoire', videPar: 'exutoire', exutoire: e.id, ticket: libre(d.ticket, 40), ...traitementDe(e, constate), statut: 'terminee', peseLe: x.le, pesePar: x.u.nom }); peseConfrere(c);
      if (d.bonEtat !== true) { db.change('bennes', c.benne, { etat: 'controle' }); note(x, null, 'Benne à contrôler', '', c.benne); }
      note(x, c, 'Vidage à l’exutoire', `${e.nom}, ${r.net} kg`); previens(x, c, `ta benne est pesée, ${r.net} kg net. Le bon est dans l’appli.`);
      return { net: r.net };
    }],
    enregistrerExutoire: [interne('bascule', 3), (x, d) => {
      const o = litExutoire(d), avant = d.id ? exutoire(x, d.id) : null;
      if (db.tous("SELECT id, nom FROM exutoires WHERE loueur=? AND etat='ok'", x.u.organisation).some(e => e.id !== avant?.id && e.nom.toLowerCase() === o.nom.toLowerCase())) throw new Refus(`Tu as déjà un exutoire ${o.nom}. Si c’est un autre site, ajoute la ville.`);
      if (!avant) { const id = randomUUID(); db.ajoute('exutoires', { id, loueur: x.u.organisation, ...o, cree: x.t }); note(x, null, 'Exutoire ajouté', o.nom, id); return { id }; }
      const quoi = changementsExutoire(avant, o);
      if (!quoi) throw new Refus('Rien n’a changé.');
      db.change('exutoires', avant.id, o); note(x, null, 'Exutoire changé', quoi, avant.id);
      return { id: avant.id };
    }],
    reglerRegistre: [ou(interne('finances', 3), interne('bascule', 3)), (x, d) => {
      const { o, quoi } = litIdentite(identiteDe(db, x.u.organisation), d);
      if (!quoi) throw new Refus('Rien n’a changé.');
      db.change('organisations', x.u.organisation, { registre: JSON.stringify(o) }); note(x, null, 'Registre des déchets réglé', quoi);
    }],
    retirerExutoire: [interne('bascule', 3), (x, d) => { const e = exutoire(x, d.id); db.change('exutoires', e.id, { etat: 'retire' }); note(x, null, 'Exutoire retiré', e.nom, e.id); }],
    corrigerPesee: [interne('bascule', 3), (x, d) => {
      const c = terrain(x, d.id, 'terminee'), plein = entier(d.plein, 1, 60000, 'le poids plein'), vide = entier(d.vide, 1, 60000, 'le poids vide');
      if (c.closLe < m.archivesAvant(x.t)) throw new Refus('Cette commande est archivée. Elle ne se modifie plus.', 409);
      if (vide >= plein) throw new Refus('Le poids vide doit être plus petit que le poids plein.');
      const constate = parmi(d.constate, Object.keys(m.DECHETS), 'le déchet constaté');
      const nomDe = id => db.un('SELECT nom FROM exutoires WHERE id=?', id).nom, e = !c.exutoire ? null : d.exutoire && d.exutoire !== c.exutoire ? exutoire(x, d.exutoire) : db.un('SELECT * FROM exutoires WHERE id=?', c.exutoire), ticket = e && d.ticket !== undefined ? libre(d.ticket, 40) : c.ticket;
      // Le traitement noté le jour du vidage reste, sauf si le site ou le déchet change.
      const traite = e && (e.id !== c.exutoire || constate !== c.constate || !c.traitement || !c.traitementFinal) ? traitementDe(e, constate) : { traitement: c.traitement, traitementFinal: c.traitementFinal };
      trace(db, x, c, { plein: [c.plein, plein], vide: [c.vide, vide], constate: [c.constate, constate], ...(e ? { exutoire: [nomDe(c.exutoire), e.nom], ticket: [c.ticket, ticket], traitement: [c.traitement, traite.traitement] } : {}) });
      note(x, c, 'Bon corrigé', `Avant : ${c.plein} kg plein, ${c.vide} kg vide, ${m.DECHETS[c.constate].toLowerCase()}`);
      change(c, { ...m.pesee(c, grilleDe(db, c.client), plein, vide, constate), ...(e ? { exutoire: e.id, ticket, ...traite } : {}), ...(plein !== c.plein ? { pleinPar: 'main' } : {}), ...(vide !== c.vide ? { videPar: 'main' } : {}) }); peseConfrere(c);
    }],
    brancherBascule: [interne('bascule', 3), x => { const cle = bascule.cree(x.u.organisation); note(x, null, 'Clé de bascule créée'); return { secret: cle }; }],

    // ---- Matière
    sortirMatiere: [interne('matiere', 2), (x, d) => {
      const dechet = parmi(d.dechet, Object.keys(m.DECHETS), 'la matière'), kg = entier(d.kg, 1, 1e7, 'la quantité, en kg'), e = d.exutoire ? exutoire(x, d.exutoire) : null, vers = e?.nom ?? texte(d.vers, 'la destination'), k = d.camion ? camion(x, d.camion) : null, { reste, annonce = 0 } = stock(db, x.u.organisation)[dechet];
      if (kg > reste) throw new Refus(`Il ne reste que ${Math.max(0, reste).toLocaleString('fr-FR')} kg en stock.`);
      if (kg > reste - annonce) throw new Refus(`${annonce.toLocaleString('fr-FR')} kg sont dans tes annonces. Retire l’annonce d’abord.`);
      db.ajoute('sorties', { prestataire: x.u.organisation, dechet, kg, vers, par: x.u.nom, le: x.t, ...(e ? { exutoire: e.id, ticket: libre(d.ticket, 40), ...traitementDe(e, dechet) } : {}), camion: k?.id ?? null }); note(x, null, 'Sortie de matière', `${kg} kg, ${dechet}, vers ${vers}`);
    }],

    // ---- Place de marché
    ...actionsMarche(db, { stock, plateforme, note: (x, organisation, quoi, detail, objet) => db.ajoute('journal', { organisation, commande: null, par: organisation === x.u.organisation ? x.u.nom : x.u.plateforme ? 'Plateforme' : db.un('SELECT nom FROM organisations WHERE id=?', x.u.organisation).nom, quoi, detail, objet, le: x.le, recu: x.t }) }),

    // ---- Plateforme : nous, au-dessus des entreprises
    suspendre: [plateforme, (x, d) => {
      const p = entreprise(x, d.id), motif = texte(d.motif, 'le motif, que l’entreprise verra', 500);
      db.change('organisations', p.id, { suspendu: motif }); note(x, null, 'Entreprise suspendue', motif);
    }],
    reactiver: [plateforme, (x, d) => { const p = entreprise(x, d.id); db.change('organisations', p.id, { suspendu: null }); note(x, null, 'Suspension levée'); }],
    traiterDocument: [plateforme, (x, d) => {
      const f = db.un('SELECT id, prestataire, type, statut FROM documents WHERE id=?', String(d.id));
      if (!f) throw new Refus('Ce document est introuvable.', 404);
      if (f.statut !== 'attente') throw new Refus('Ce document est déjà traité.', 409);
      x.cible = f.prestataire;
      const motif = d.ok === true ? null : texte(d.motif, 'le motif du refus', 500);
      db.change('documents', f.id, { statut: d.ok === true ? 'valide' : 'refuse', motif }); note(x, null, d.ok === true ? 'Document validé' : 'Document refusé', m.DOCUMENTS[f.type]);
    }],
    fixerCommissionConfreres: [plateforme, (x, d) => {
      if (typeof d.taux !== 'number' || !(d.taux >= 0 && d.taux <= 50)) throw new Refus('Entre un pourcentage entre 0 et 50.');
      db.fait("INSERT INTO plateforme VALUES ('commissionConfreres', ?) ON CONFLICT (cle) DO UPDATE SET valeur=excluded.valeur", String(d.taux));
    }],

    // ---- Facturation : des brouillons, rien n'est émis
    fixerAbonnement: [plateforme, (x, d) => F.fixeAbonnement(db, d)],
    choisirGrille: [plateforme, (x, d) => F.choisitGrille(db, d.par, x.t)],
    choisirTarif: [plateforme, (x, d) => { const p = entreprise(x, d.id); F.choisitTarif(db, p.id, d.par, x.t); note(x, null, 'Grille d’abonnement changée', { general: 'grille générale', camion: 'par camion', benne: 'par benne' }[d.par]); }],
    convenirPrix: [plateforme, (x, d) => { const p = entreprise(x, d.id); F.convientPrix(db, p.id, d.prix, d.depuis, x.t); note(x, null, 'Prix d’abonnement convenu', `${d.prix} € HT par mois, dès ${d.depuis}`); }],
    abonner: [plateforme, (x, d) => { const p = entreprise(x, d.id); F.abonne(db, p.id, d.depuis, x.t); note(x, null, 'Abonnement démarré', d.depuis); }],
    arreterAbonnement: [plateforme, (x, d) => { const p = entreprise(x, d.id); F.arreteAbonnement(db, p.id, x.t); note(x, null, 'Abonnement arrêté'); }],
    preparerMois: [plateforme, (x, d) => F.prepareMois(db, d.mois, x.u.nom, x.t)],
    noterFacturation: [ou(plateforme, interne('finances', 3)), (x, d) => { F.noteIdentite(db, x.u.organisation, d); if (x.u.organisation) note(x, null, 'Identité de facturation changée'); }],

    // ---- Parc
    ajouterBennes: [interne('parc', 3), (x, d) => {
      const premier = texte(d.num, 'le premier numéro', 20).toUpperCase(), vol = parmi(d.vol, m.VOLUMES, 'la taille'), nb = entier(d.nb, 1, 200, 'le nombre de bennes');
      const [, tete, n] = premier.match(/^(.*?)(\d*)$/);
      if (nb > 1 && !n) throw new Refus('Termine le premier numéro par un chiffre, par exemple B-101.');
      const pris = new Map(db.tous('SELECT * FROM bennes WHERE prestataire=?', x.u.organisation).map(b => [m.cleBenne(b.num), b]));
      for (let i = 0; i < nb; i++) {
        const num = n ? tete + String(Number(n) + i).padStart(n.length, '0') : premier, k = m.cleBenne(num), b = pris.get(k);
        if (!k || (b && b.etat !== 'retiree')) throw new Refus(`Le numéro ${num} existe déjà.`);
        if (b) db.change('bennes', b.id, { etat: 'ok', vol, num }); else db.ajoute('bennes', { id: randomUUID(), prestataire: x.u.organisation, num, vol, cree: x.t });
      }
      note(x, null, 'Bennes ajoutées', `${nb} de ${vol} m³ à partir de ${premier}`);
    }],
    retirerBenne: [interne('parc', 3), (x, d) => {
      const b = benneDe(x, d.num);
      if (db.un("SELECT 1 FROM commandes WHERE benne=? AND statut IN ('posee','pleine','enlevee')", b.id)) throw new Refus('Cette benne est sortie. Attends son retour.', 409);
      db.change('bennes', b.id, { etat: 'retiree', ancre: null }); db.fait('DELETE FROM traceurs WHERE benne=?', b.id); note(x, null, 'Benne retirée', b.num, b.id);
    }],
    // L'ancien code ne signale plus rien. Les chauffeurs, eux, lisent encore le numéro sur l'ancienne étiquette.
    renouvelerEtiquette: [interne('parc', 3), (x, d) => { const b = benneDe(x, d.num); db.change('bennes', b.id, { jeton: randomBytes(12).toString('hex'), jetonLe: x.t }); note(x, null, 'Étiquette refaite', b.num, b.id); }],
    remettreBenne: [ou(interne('parc', 2), interne('bascule', 2)), (x, d) => { const b = benneDe(x, d.num); db.change('bennes', b.id, { etat: 'ok' }); note(x, null, 'Benne contrôlée', b.num, b.id); }],
    noterEntretien: [ou(interne('parc', 2), interne('bascule', 2), interne('camions', 3)), (x, d) => {
      const fait = texte(d.note, 'ce qui a été fait', 300);
      if (d.camion) { if (x.droits.camions < 3) throw new Refus('Tu n’as pas le droit de faire ça.', 403); note(x, null, 'Entretien', fait, camion(x, d.camion).id); return; }
      note(x, null, 'Entretien', fait, benneDe(x, d.num).id);
    }],

    // ---- Positions
    cleTraceurs: [interne('parc', 3), x => { const cle = positions.cle(x.u.organisation); note(x, null, 'Clé des traceurs créée'); return { secret: cle }; }],
    poserTraceur: [interne('parc', 3), (x, d) => {
      const b = benneDe(x, d.num), ref = libre(d.ref, 60);
      db.fait('DELETE FROM traceurs WHERE benne=?', b.id);
      if (!ref) { note(x, null, 'Traceur retiré', b.num, b.id); return; }
      const pris = db.un('SELECT b.num FROM traceurs t JOIN bennes b ON b.id=t.benne WHERE t.loueur=? AND t.ref=?', x.u.organisation, ref);
      if (pris) throw new Refus(`Ce traceur est déjà sur la benne ${pris.num}. Retire-le d’abord.`, 409);
      db.ajoute('traceurs', { loueur: x.u.organisation, ref, benne: b.id, depuis: x.t }); note(x, null, 'Traceur posé', `${b.num}, ${ref}`, b.id);
    }],
    benneEnPlace: [ou(interne('parc', 2), interne('commandes', 2)), (x, d) => {
      const b = benneDe(x, d.num), p = P.derniere(db, 'benne', b.id);
      if (!p) throw new Refus('Aucune position reçue pour cette benne.', 409);
      db.change('bennes', b.id, { ancre: JSON.stringify({ lat: p.lat, lon: p.lon }) }); note(x, null, 'Nouvel emplacement accepté', b.num, b.id);
    }],
    demarrerSuivi: [interne('camions', 2), x => {
      if (!reglagesDe(db, x.u.organisation).suivi) throw new Refus('Le suivi des camions n’est pas ouvert dans ton entreprise.', 409);
      if (!P.camionDe(db, x.u.id, x.t) && db.un("SELECT 1 FROM camions WHERE loueur=? AND etat='ok'", x.u.organisation)) throw new Refus('Choisis d’abord ton camion.', 409);
      P.demarre(db, x.u, x.t);
    }],
    arreterSuivi: [interne('camions', 2), x => { P.arrete(db, x.u.id, x.t); }],

    // ---- Camions
    ajouterCamion: [interne('camions', 3), (x, d) => {
      const nom = texte(d.nom, 'le nom du camion', 40), plaque = libre(d.plaque, 20).toUpperCase(), k = db.tous('SELECT * FROM camions WHERE loueur=?', x.u.organisation).find(k => k.nom.toLowerCase() === nom.toLowerCase());
      if (k?.etat === 'ok') throw new Refus(`Tu as déjà un camion ${k.nom}.`);
      // Un camion remis en service garde son histoire.
      const id = k?.id ?? randomUUID();
      if (k) db.change('camions', id, { etat: 'ok', plaque: plaque || k.plaque }); else db.ajoute('camions', { id, loueur: x.u.organisation, nom, plaque, cree: x.t });
      note(x, null, k ? 'Camion remis en service' : 'Camion ajouté', nom, id);
      return { id };
    }],
    retirerCamion: [interne('camions', 3), (x, d) => {
      const k = camion(x, d.camion);
      if (db.un('SELECT 1 FROM suivis WHERE camion=? AND fin IS NULL AND debut>?', k.id, x.t - P.SUIVI_MAX)) throw new Refus('Ce camion est en tournée. Attends son retour.', 409);
      db.change('camions', k.id, { etat: 'retire' }); note(x, null, 'Camion retiré', k.nom, k.id);
    }],
    choisirCamion: [interne('camions', 2), (x, d) => {
      const k = camion(x, d.camion);
      db.fait('INSERT INTO conduites VALUES (?,?,?) ON CONFLICT (utilisateur, jour) DO UPDATE SET camion=excluded.camion', x.u.id, m.jourDe(x.le), k.id);
      if (P.suiviDe(db, x.u, x.t)) P.demarre(db, x.u, x.t);
    }],

    // ---- Réglages, clients et équipe
    regler: [interne('finances', 3), (x, d) => {
      const r = {};
      for (const k of Object.keys(m.REGLAGES)) if (d[k] !== undefined) {
        if (!m.reglageValide(k, d[k])) throw new Refus('Un des réglages n’est pas un nombre valable.');
        r[k] = d[k];
      }
      db.change('organisations', x.u.organisation, { reglages: JSON.stringify({ ...reglagesDe(db, x.u.organisation), ...r }) }); note(x, null, 'Réglages changés', JSON.stringify(r));
      if (r.suivi === 0) db.fait('UPDATE suivis SET fin=? WHERE loueur=? AND fin IS NULL', x.t, x.u.organisation);
    }],
    importer: [x => interne('parc', 3)(x) && interne('commandes', 3)(x), (x, d) =>
      importe(db, x.u, { texte: d.texte, location: d.location, essai: d.essai === true }, reglagesDe(db, x.u.organisation), x.t, (c, quoi, detail) => note(x, c, quoi, detail))],
    ajouterClient: [interne('commandes', 2), (x, d) => {
      const nom = texte(d.nom, 'le nom du client'), id = randomUUID(), organisation = randomUUID();
      nomLibre(x, nom);
      db.ajoute('organisations', { id: organisation, nom, gerant: x.u.organisation, cree: x.t }); db.ajoute('roles', { organisation, role: 'chantier' });
      db.ajoute('clients', { id, prestataire: x.u.organisation, organisation, nom, cree: x.t }); note(x, null, 'Client ajouté', nom);
      return { id };
    }],
    /** La fiche d'un client. Seul ce qui est envoyé change, et l'ancienne valeur reste notée. */
    modifierClient: [x => tientClients(x.u), (x, d) => {
      const f = clientDe(x, d.id), objet = v => v !== null && typeof v === 'object' && !Array.isArray(v), o = {};
      if (d.nom !== undefined) { const nom = texte(d.nom, 'le nom du client'); if (nom !== f.nom) { if (nom.toLowerCase() !== f.nom.toLowerCase()) nomLibre(x, nom); o.nom = nom; note(x, null, 'Client renommé', `${nom}, avant ${f.nom}`, f.id); } }
      if (objet(d.facturation)) {
        const avant = JSON.parse(f.facturation), v = db.un('SELECT siren, verifieLe FROM organisations WHERE id=?', f.organisation), apres = litFacturation(avant, d.facturation, v.verifieLe ? v.siren : null), quoi = differences(avant, apres, 'vide');
        const double = apres.siret && db.un("SELECT nom FROM clients WHERE prestataire=? AND id<>? AND json_extract(facturation, '$.siret')=?", x.u.organisation, f.id, apres.siret);
        if (double) throw new Refus(`Ce SIRET est déjà celui de ${double.nom}.`, 409);
        if (quoi) { o.facturation = JSON.stringify(apres); note(x, null, 'Fiche client changée', quoi, f.id); }
      }
      if (objet(d.tarifs)) {
        clientActif(x, f.id);
        const avant = JSON.parse(f.tarifs), apres = litTarifs(avant, d.tarifs, reglagesDe(db, x.u.organisation)), quoi = differences(avant, apres, 'prix de la grille');
        if (quoi) { o.tarifs = JSON.stringify(apres); note(x, null, 'Prix négociés changés', quoi, f.id); }
      }
      if (!Object.keys(o).length) throw new Refus('Rien n’a changé.');
      db.change('clients', f.id, o);
    }],
    // Le code vient du client : un loueur ne peut ni chercher ni deviner les clients des autres.
    relierClient: [interne('commandes', 3), (x, d) => {
      const organisation = comptes.utiliseCode(d.code, 'chantier'), { nom } = db.un('SELECT nom FROM organisations WHERE id=?', organisation);
      if (organisation === x.u.organisation) throw new Refus('Ce code est celui de ta propre entreprise.');
      const deja = db.un('SELECT * FROM clients WHERE prestataire=? AND organisation=?', x.u.organisation, organisation);
      if (deja && (!deja.finLe || (d.client && d.client !== deja.id))) throw new Refus(deja.finLe ? `Tu as déjà une fiche pour ${nom} : ${deja.nom}. Choisis-la.` : `Tu es déjà relié à ${nom}.`);
      // Le client donne un nouveau code : il veut retravailler avec ce loueur, qui retrouve la même fiche.
      if (deja) { db.change('clients', deja.id, { finLe: null, finPar: null }); note(x, null, 'Relation reprise', deja.nom, deja.id); return { id: deja.id }; }
      if (!d.client) {
        nomLibre(x, nom);
        const id = randomUUID();
        db.ajoute('clients', { id, prestataire: x.u.organisation, organisation, nom, cree: x.t }); note(x, null, 'Client relié', nom);
        return { id };
      }
      // Ce loueur avait déjà sa fiche : elle garde ses commandes et rejoint la vraie organisation, le double disparaît.
      const f = clientDe(x, d.client), double = f.organisation;
      if (!gere(x, double)) throw new Refus('Ce client est déjà relié à son propre compte.');
      // La fiche apporte ses commandes et leurs prix : ils ne partent pas chez quelqu'un qui a seulement pris le nom de ce client.
      const verifie = identite.sirenVerifie(organisation), { siren } = JSON.parse(f.facturation);
      if (!verifie) throw new Refus(`L’identité de ${nom} n’est pas vérifiée. Demande-lui de le faire dans son onglet « Loueurs », puis recommence avec le même code.`, 409);
      // Un compte choisit librement son nom : c'est le SIREN qui dit de quelle entreprise il s'agit.
      if (!siren) throw new Refus(`Note d’abord le SIRET de ${f.nom} dans sa fiche, d’après tes factures. L’appli le compare à l’entreprise vérifiée.`, 409);
      if (siren !== verifie) throw new Refus(`Le SIRET de ta fiche ${f.nom} n’est pas celui de l’entreprise qui t’a donné ce code. Vérifie avec ton client, à un numéro que tu connais déjà.`, 409);
      // Le chantier n'a pas choisi ces personnes. À lui de les réinviter : elles retrouveront alors leurs commandes.
      for (const { id } of db.tous('SELECT id FROM utilisateurs WHERE organisation=?', double)) { fermeAcces(id); db.change('utilisateurs', id, { organisation, actif: 0, mdp: null }); }
      db.change('clients', f.id, { organisation });
      // Leurs demandes au support les suivent.
      db.fait('UPDATE tickets SET organisation=? WHERE organisation=?', organisation, double);
      db.fait('DELETE FROM roles WHERE organisation=?', double); db.fait('DELETE FROM organisations WHERE id=?', double);
      note(x, null, 'Client relié', f.nom);
      return { id: f.id };
    }],
    /**
     * Fin de la relation. Aucune nouvelle commande, et ce qui n'était pas accepté est annulé. Les bennes déjà acceptées ou posées vont jusqu'à la pesée.
     * Chacun garde ses commandes, ses bons et son registre.
     */
    finirLien: [ou(x => tientClients(x.u), x => client(x) && x.droits.prix >= 1), (x, d) => {
      const f = lien(x, d);
      if (f.finLe) throw new Refus('Cette relation est déjà terminée.', 409);
      const L = db.tous("SELECT * FROM commandes WHERE client=? AND statut IN ('attente','proposee')", f.id);
      for (const c of L) { change(c, { statut: 'annulee' }); note(x, c, 'Commande annulée', 'Fin de la relation'); }
      db.change('clients', f.id, { finLe: x.t, finPar: x.u.role }); note(x, null, 'Relation terminée', f.nom, f.id);
      return { annulees: L.length, enCours: db.un("SELECT count(*) AS n FROM commandes WHERE client=? AND statut IN ('acceptee','posee','pleine','enlevee')", f.id).n };
    }],
    // Celui qui a mis fin peut revenir dessus. L'autre a besoin de son accord : le client redonne un code.
    reprendreLien: [ou(x => tientClients(x.u), x => client(x) && x.droits.prix >= 1), (x, d) => {
      const f = lien(x, d);
      if (!f.finLe) throw new Refus('Vous travaillez déjà ensemble.', 409);
      if (f.finPar !== x.u.role) throw new Refus(client(x) ? 'C’est le loueur qui a mis fin à la relation. Donne-lui un code pour la reprendre.' : 'C’est le client qui a mis fin à la relation. Demande-lui un code pour la reprendre.', 403);
      db.change('clients', f.id, { finLe: null, finPar: null }); note(x, null, 'Relation reprise', f.nom, f.id);
    }],
    creerCode: [x => client(x) && x.droits.prix >= 1, x => {
      // Avec un deuxième loueur, le premier ne doit plus avoir d'accès qui montrerait les prix de l'autre : voir comptes.reprend.
      if (x.u.gerant) throw new Refus('Reprends d’abord la gestion de tes accès.', 409);
      note(x, null, 'Code pour un loueur');
      return { codeLoueur: comptes.creeCode(x.u.organisation) };
    }],
    demanderVerification: [x => identite.peut(x.u), (x, d) => { identite.demande(x.u, d.siren, x.t); note(x, null, 'Vérification demandée'); }],
    // Pour reprendre ses accès à un loueur, la preuve passe par comptes.reprend, avec un nouveau mot de passe.
    prouverIdentite: [x => identite.peut(x.u), (x, d) => {
      if (x.u.gerant) throw new Refus('Reprends d’abord la gestion de tes accès.', 409);
      identite.prouve(x.u, d.code, x.t);
    }],
    codeIdentite: [plateforme, (x, d) => { const r = identite.code(d.id, d.siren, d.contact, x.t); x.cible = r.organisation; note(x, null, 'Code d’identité donné', `${r.siren}, ${r.contact}`); return { codeIdentite: r.code }; }],
    refuserIdentite: [plateforme, (x, d) => { const r = identite.refuse(d.id, d.motif); x.cible = r.organisation; note(x, null, 'Identité refusée', r.motif); }],
    inviter: [gereAcces, (x, d) => {
      const email = courriel(d.email), nom = texte(d.nom, 'le nom', 100), f = x.u.role === 'loueur' && d.client ? clientActif(x, d.client) : null;
      if (f && !gere(x, f.organisation)) throw new Refus('Ce client gère lui-même ses accès.');
      const organisation = f?.organisation ?? x.u.organisation, role = f ? 'chantier' : x.u.role, p = profils(d.profils, role);
      const deja = db.un('SELECT * FROM utilisateurs WHERE email=?', email);
      // Un collègue d'une autre activité garde son compte et son mot de passe : il pourra passer de l'une à l'autre.
      if (deja?.actif && !f && deja.organisation === organisation) {
        if (db.un(`SELECT 1 FROM ${MEMBRES} WHERE id=? AND role=?`, deja.id, role)) throw new Refus(`${deja.nom} a déjà un accès ici.`, 409);
        db.ajoute('casquettes', { utilisateur: deja.id, role, profils: p }); note(x, null, 'Accès donné', `${deja.nom}, ${p}`);
        return { collegue: deja.nom };
      }
      if (deja && (deja.actif || (deja.organisation !== x.u.organisation && !gere(x, deja.organisation)))) throw new Refus('Cette adresse a déjà un compte.' + (f ? ' Si ce client loue déjà ailleurs, demande-lui un code pour te relier à lui.' : ''));
      const id = deja?.id ?? randomUUID();
      if (deja) db.change('utilisateurs', id, { nom, organisation, role, profils: p, mdp: null, actif: 1 });
      else db.ajoute('utilisateurs', { id, organisation, role, nom, email, profils: p, cree: x.t });
      note(x, null, 'Accès donné', `${nom}, ${p}`);
      return { lien: comptes.creeLien(id) };
    }],
    nouveauLien: [gereAcces, (x, d) => { const p = personne(x, d.id); gereTout(x, p); note(x, null, 'Nouveau lien d’accès', p.nom); return { lien: comptes.creeLien(p.id) }; }],
    changerProfils: [gereAcces, (x, d) => {
      const p = personne(x, d.id), nv = profils(d.profils, p.role);
      changeMembre(p, nv); garderUnPatron(x); if (p.role === 'loueur' && droitsDe({ role: p.role, profils: JSON.parse(nv) }).camions < 2) sansChauffeur(p.id); note(x, null, 'Droits changés', `${p.nom}, ${nv}`);
    }],
    retirerAcces: [gereAcces, (x, d) => {
      const p = personne(x, d.id);
      retireMembre(p); garderUnPatron(x); note(x, null, 'Accès retiré', p.nom);
    }],
    ajouterRole: [gereAcces, (x, d) => { comptes.ajouteRole(x.u, d); note(x, null, 'Activité ajoutée', ROLES[d.role].nom); }],
    placerDepot: [interne('parc', 3), (x, d) => { const depot = texte(d.adresse, 'l’adresse du dépôt'); db.change('organisations', x.u.organisation, { depot }); note(x, null, 'Adresse du dépôt', depot); }],

    // ---- Pistes : le suivi de ce loueur, jamais vu d'un autre. Rien n'est envoyé.
    reglerPistes: [pisteur, (x, d) => {
      const rayon = parmi(d.rayon, RAYONS, 'la distance'), types = Object.keys(TYPES).filter(k => Array.isArray(d.types) && d.types.includes(k));
      if (!types.length) throw new Refus('Garde au moins un type de chantier.');
      db.fait('INSERT INTO zones VALUES (?,?,?) ON CONFLICT (loueur) DO UPDATE SET rayon=excluded.rayon, types=excluded.types', x.u.organisation, rayon, JSON.stringify(types));
    }],
    suivrePiste: [pisteur, (x, d) => {
      const c = piste(x, d.ref), statut = parmi(d.statut, ['contacter', 'contactee', 'sans_interet'], 'le suivi');
      if (statut === 'contactee' && opposee(db, c.siren) && !db.un("SELECT 1 FROM pistes WHERE loueur=? AND chantier=? AND statut='contactee'", x.u.organisation, c.ref)) throw new Refus(OPPOSEE, 409);
      if (statut === 'contacter') { db.fait('DELETE FROM pistes WHERE loueur=? AND chantier=?', x.u.organisation, c.ref); return; }
      db.fait('INSERT INTO pistes VALUES (?,?,?,?,?) ON CONFLICT (loueur, chantier) DO UPDATE SET statut=excluded.statut, note=excluded.note, le=CASE WHEN statut=excluded.statut THEN le ELSE excluded.le END', x.u.organisation, c.ref, statut, libre(d.note, 500), x.t);
    }],
    refusPiste: [pisteur, (x, d) => {
      const c = piste(x, d.ref);
      db.fait('INSERT INTO refus VALUES (?,?,?,?)', x.u.organisation, c.siren, c.nom, x.t);
      db.fait('DELETE FROM pistes WHERE loueur=? AND chantier IN (SELECT ref FROM chantiers WHERE siren=?)', x.u.organisation, c.siren);
    }],
    leverRefus: [pisteur, (x, d) => { if (!db.fait('DELETE FROM refus WHERE loueur=? AND siren=?', x.u.organisation, String(d.siren)).changes) throw new Refus('Ce refus est introuvable.', 404); }],

    // ---- Ventes à surveiller : le suivi et les ajouts de ce loueur, jamais vus d'un autre
    suivreVente: [acquereur, (x, d) => V.suis(db, x.u.organisation, d, x.t)],
    ajouterVente: [acquereur, (x, d) => V.ajoute(db, x.u.organisation, d, x.t)],
    effacerVente: [acquereur, (x, d) => V.efface(db, x.u.organisation, d.ref)],
    // ---- Loueurs à démarcher : la plateforme seulement. Rien n'est envoyé.
    suivreProspect: [plateforme, (x, d) => {
      const p = prospect(d.siren), statut = parmi(d.statut, ['contacter', 'contactee', 'sans_interet'], 'le suivi');
      if (statut !== p.statut && statut !== 'sans_interet' && opposee(db, p.siren)) throw new Refus(OPPOSEE, 409);
      db.fait('UPDATE prospects SET statut=?, note=?, le=? WHERE siren=?', statut, statut === 'contacter' ? '' : libre(d.note, 500), statut === 'contacter' ? null : p.statut === statut ? p.le : x.t, p.siren);
    }],
    refusProspect: [plateforme, (x, d) => {
      const p = prospect(d.siren);
      db.ajoute('prospectsRefus', { siren: p.siren, nom: p.nom, le: x.t }); db.fait('DELETE FROM prospects WHERE siren=?', p.siren);
    }],
    leverRefusProspect: [plateforme, (x, d) => { if (!db.fait('DELETE FROM prospectsRefus WHERE siren=?', String(d.siren)).changes) throw new Refus('Ce refus est introuvable.', 404); }],

    // ---- Support : la personne et la plateforme, personne d'autre
    ouvrirTicket: [x => !x.u.plateforme, (x, d) => {
      if (db.un('SELECT count(*) AS n FROM tickets WHERE auteur=? AND cree>?', x.u.id, x.t - 864e5).n >= DEMANDES) throw new Refus('Tu as déjà envoyé beaucoup de demandes aujourd’hui. Ajoute un message à l’une d’elles.', 429);
      peutEcrire(x);
      const id = randomUUID(), sujet = parmi(d.sujet, m.SUJETS, 'le sujet'), t = texte(d.texte, 'ta demande', 4000);
      db.ajoute('tickets', { id, organisation: x.u.organisation, auteur: x.u.id, commande: d.commande ? visible(x, d.commande) : null, sujet, cree: x.t });
      db.ajoute('messages', { ticket: id, plateforme: 0, par: x.u.nom, texte: t, le: x.t });
      return { id };
    }],
    repondreTicket: [() => true, (x, d) => {
      const k = ticket(x, d.id); peutEcrire(x);
      db.ajoute('messages', { ticket: k.id, plateforme: x.u.plateforme ? 1 : 0, par: x.u.nom, texte: texte(d.texte, 'ton message', 4000), le: x.t });
      db.change('tickets', k.id, { ferme: 0 });
    }],
    fermerTicket: [() => true, (x, d) => { db.change('tickets', ticket(x, d.id).id, { ferme: 1 }); }],
  };

  const agit = function agit(u, { op, type, donnees, faitLe, role }, t = Date.now()) {
    if (typeof op !== 'string' || !/^[\w-]{8,64}$/.test(op)) throw new Refus('Action illisible.');
    if (!Object.hasOwn(LISTE, type)) throw new Refus('Action inconnue.');
    if (!donnees || typeof donnees !== 'object') throw new Refus('Action illisible.');
    const [permis, fait] = LISTE[type];
    return db.transaction(() => {
      const deja = db.un('SELECT reponse FROM operations WHERE utilisateur=? AND id=?', u.id, op);
      if (deja) return JSON.parse(deja.reponse);
      // Changé d'activité dans un autre onglet, ou avant le retour du réseau : l'action ne part pas au nom de la mauvaise activité.
      if (role && role !== u.role) throw new Refus('Tu as changé d’activité entre-temps. Reviens à la première pour faire cette action.', 409);
      const le = Number.isFinite(faitLe) ? Math.round(Math.min(t, Math.max(t - VIEUX, faitLe))) : t;
      const x = { u, droits: droitsDe(u), t, le };
      if (!permis(x)) throw new Refus('Tu n’as pas le droit de faire ça.', 403);
      touches.clear();
      const r = fait(x, donnees) ?? {};
      if (u.role === 'loueur') touches.add(u.organisation);
      for (const loueur of [...touches]) sertFile(loueur, t);
      // Un lien d'accès, un code ou une clé vaut un mot de passe : on ne le garde pas en clair.
      db.ajoute('operations', { id: op, utilisateur: u.id, reponse: JSON.stringify(r.lien || r.codeLoueur || r.codeIdentite || r.secret ? {} : r), le: t });
      return r;
    });
  };
  /** Toutes les actions : test/cloisons.test.js les essaie une par une. */
  agit.types = Object.keys(LISTE);
  /** Le temps qui passe ouvre aussi des dates : à appeler régulièrement. */
  agit.sertFiles = (t = Date.now()) => {
    for (const { prestataire } of db.tous("SELECT DISTINCT prestataire FROM commandes WHERE statut='attente' AND fileMax>=?", m.jourDe(t))) db.transaction(() => sertFile(prestataire, t));
  };
  return agit;
}
