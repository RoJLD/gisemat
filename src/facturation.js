// Ce que la plateforme facturerait à un loueur : son abonnement et ses commissions. Des brouillons sans numéro : rien n'est émis ni encaissé.
import { droitsDe } from './droits.js';
import { tauxConfreres } from './actions.js';
import { COMMANDE, vueDe } from './visible.js';
import { sirenValide } from './cibles.js';
import { texte } from './comptes.js';
import { jourDe, commission } from './metier.js';
import { Refus } from './refus.js';

/** Des ordres de grandeur, pour aider à choisir. L'appli ne compte rien tant que la plateforme n'a pas fixé ses prix. */
export const EXEMPLES = { petit: 39, grand: 79, seuil: 30, taux: 5 };
export const TVA = 20;

const moisDe = t => jourDe(t).slice(0, 7);
const plus = (mois, n) => { const [a, m] = mois.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n)).toISOString().slice(0, 7); };
const tarifs = db => JSON.parse(db.un("SELECT valeur FROM plateforme WHERE cle='abonnement'")?.valeur ?? 'null');
const dernier = db => db.un('SELECT max(mois) AS m FROM moisPrepares').m;
const bennes = (db, loueur) => db.un("SELECT count(*) AS n FROM bennes WHERE prestataire=? AND etat<>'retiree'", loueur).n;
const prixPour = (T, n) => (T ? (n <= T.seuil ? T.petit : T.grand) : null);
const abonnement = (db, loueur, mois) => db.un('SELECT * FROM abonnements WHERE loueur=? AND depuis<=? AND (fin IS NULL OR fin>=?)', loueur, mois, mois);
const LOUEURS = "SELECT o.id, o.nom, o.facturation FROM organisations o JOIN roles r ON r.organisation=o.id AND r.role='loueur' ORDER BY o.nom COLLATE NOCASE";

/** Le prochain mois à préparer. Les mois se préparent dans l'ordre, pour ne rien oublier ni compter deux fois. */
function prochain(db, t) {
  const d = dernier(db);
  if (d) return plus(d, 1);
  const p = db.un("SELECT min(c.peseLe) AS le FROM besoins b JOIN commandes c ON c.id=b.commande WHERE b.statut='pris' AND b.taux IS NOT NULL AND c.statut='terminee'").le;
  return [p && moisDe(p), db.un('SELECT min(depuis) AS m FROM abonnements').m, moisDe(t)].filter(Boolean).sort()[0];
}

/** Les lignes d'un loueur pour un mois : celles gardées si le mois est préparé, sinon un calcul à cet instant. */
function lignes(db, loueur, mois, suivant) {
  if (db.un('SELECT 1 FROM moisPrepares WHERE mois=?', mois))
    return db.tous('SELECT l.quoi, l.centimes, l.besoin, b.prix, b.taux, c.ref, c.peseLe FROM lignes l LEFT JOIN besoins b ON b.id=l.besoin LEFT JOIN commandes c ON c.id=b.commande WHERE l.mois=? AND l.loueur=? ORDER BY l.id', mois, loueur);
  const L = [], n = bennes(db, loueur), prix = abonnement(db, loueur, mois) && prixPour(tarifs(db), n);
  if (prix) L.push({ quoi: `Abonnement, parc de ${n} ${n > 1 ? 'bennes' : 'benne'}`, centimes: prix * 100, besoin: null });
  const dus = db.tous(`SELECT b.id AS besoin, b.prix, b.taux, c.ref, c.peseLe FROM besoins b JOIN commandes c ON c.id=b.commande
    WHERE b.par=? AND b.statut='pris' AND b.taux>0 AND c.statut='terminee' AND NOT EXISTS (SELECT 1 FROM lignes l WHERE l.besoin=b.id) ORDER BY c.peseLe`, loueur);
  for (const b of dus) {
    // Une pesée arrivée après la préparation de son mois, faute de réseau, passe sur le mois suivant.
    const m = moisDe(b.peseLe), centimes = Math.round(commission(b.prix, b.taux) * 100);
    if (centimes && (m === mois || (mois === suivant && m < mois))) L.push({ quoi: 'Commission entre confrères', centimes, ...b });
  }
  return L;
}
const somme = L => { const ht = L.reduce((n, l) => n + l.centimes, 0), tva = Math.round(ht * TVA / 100); return { ht, tva, ttc: ht + tva }; };
const montre = L => L.map(({ besoin, ...l }) => l);
const identite = brut => JSON.parse(brut ?? 'null');
const identitePlateforme = db => identite(db.un("SELECT valeur FROM plateforme WHERE cle='identite'")?.valeur);

/** Du plus récent au plus ancien, deux ans au plus. */
function listeMois(premier, t) {
  const L = [];
  for (let m = moisDe(t); m >= premier && L.length < 24; m = plus(m, -1)) L.push(m);
  return L.length ? L : [moisDe(t)];
}
const etatMois = (db, mois, t) => (db.un('SELECT 1 FROM moisPrepares WHERE mois=?', mois) ? 'prepare' : mois === moisDe(t) ? 'encours' : 'apreparer');

export function facturation(db, u, { mois } = {}, t = Date.now()) {
  if (u.plateforme) return vuePlateforme(db, mois, t);
  if (u.role !== 'loueur' || droitsDe(u).finances < 1) throw new Refus('Tu n’as pas le droit de voir les chiffres de l’entreprise.', 403);
  return vueLoueur(db, u, mois, t);
}

function vueLoueur(db, u, voulu, t) {
  const org = u.organisation, d = droitsDe(u), suivant = prochain(db, t);
  const faites = db.tous(`SELECT x.*, b.prix+b.surpoids AS prixConfrere, o.nom AS autre FROM (${COMMANDE}) x JOIN besoins b ON b.commande=x.id AND b.statut='pris'
    JOIN organisations o ON o.id=CASE WHEN x.prestataire=?1 THEN x.confieA ELSE x.prestataire END
    WHERE x.statut='terminee' AND x.confieA IS NOT NULL AND (x.prestataire=?1 OR x.confieA=?1) ORDER BY x.peseLe`, org).filter(c => vueDe(u, c, d));
  const debuts = [...faites.slice(0, 1).map(c => moisDe(c.peseLe)), db.un('SELECT min(depuis) AS m FROM abonnements WHERE loueur=?', org).m, moisDe(t)].filter(Boolean).sort();
  const M = listeMois(debuts[0], t), mois = M.includes(voulu) ? voulu : M[0], L = lignes(db, org, mois, suivant), T = tarifs(db), n = bennes(db, org);
  const confreres = moi => faites.filter(c => c[moi] === org && moisDe(c.peseLe) === mois).map(c => ({ ref: c.ref, autre: c.autre, peseLe: c.peseLe, prix: c.prixConfrere }));
  const a = db.un('SELECT depuis, fin FROM abonnements WHERE loueur=? AND (fin IS NULL OR fin>=?) ORDER BY depuis LIMIT 1', org, moisDe(t));
  const o = db.un('SELECT nom, facturation FROM organisations WHERE id=?', org);
  return {
    mois: M, choisi: mois, etat: etatMois(db, mois, t), tva: TVA, nom: o.nom, identite: identite(o.facturation), emetteur: identitePlateforme(db),
    lignes: montre(L), total: somme(L), abonnement: a ? { ...a, prix: prixPour(T, n), bennes: n } : null,
    recevoir: confreres('confieA'), payer: confreres('prestataire'),
  };
}

function vuePlateforme(db, voulu, t) {
  const suivant = prochain(db, t), d = dernier(db), M = listeMois([db.un('SELECT min(mois) AS m FROM moisPrepares').m ?? suivant, suivant].sort()[0], t), actuel = moisDe(t);
  const mois = M.includes(voulu) ? voulu : suivant < actuel && M.includes(suivant) ? suivant : M[0], T = tarifs(db);
  const loueurs = db.tous(LOUEURS).map(o => {
    const L = lignes(db, o.id, mois, suivant), n = bennes(db, o.id), a = db.un('SELECT depuis, fin FROM abonnements WHERE loueur=? AND (fin IS NULL OR fin>=?) ORDER BY depuis LIMIT 1', o.id, actuel);
    return { id: o.id, nom: o.nom, identite: identite(o.facturation), lignes: montre(L), total: somme(L), bennes: n, prix: prixPour(T, n), abonnement: a ?? null };
  });
  return {
    mois: M, choisi: mois, etat: etatMois(db, mois, t), tva: TVA, loueurs, emetteur: identitePlateforme(db), tarifs: T, taux: tauxConfreres(db), exemples: EXEMPLES,
    peutPreparer: mois === suivant && mois < actuel, peutRefaire: mois === d, suivant, debuts: [0, 1, 2, 3].map(i => plus(actuel, i)).filter(m => m >= suivant),
  };
}

// ---- Actions
const montant = (v, max, quoi) => { if (!Number.isInteger(v) || v < 0 || v > max) throw new Refus(`Vérifie ${quoi}.`); return v; };

export function fixeAbonnement(db, d) {
  const T = { petit: montant(d.petit, 5000, 'le prix d’un petit parc, en euros'), grand: montant(d.grand, 5000, 'le prix d’un grand parc, en euros'), seuil: montant(d.seuil, 1000, 'le nombre de bennes') };
  db.fait("INSERT INTO plateforme VALUES ('abonnement', ?) ON CONFLICT (cle) DO UPDATE SET valeur=excluded.valeur", JSON.stringify(T));
}

export function abonne(db, loueur, depuis, t) {
  if (!tarifs(db)) throw new Refus('Fixe d’abord le prix de l’abonnement.', 409);
  const possibles = [0, 1, 2, 3].map(i => plus(moisDe(t), i)).filter(m => m >= prochain(db, t));
  if (!possibles.includes(depuis)) throw new Refus('Choisis le premier mois.');
  if (db.un('SELECT 1 FROM abonnements WHERE loueur=? AND (fin IS NULL OR fin>=?)', loueur, depuis)) throw new Refus('Cette entreprise a déjà un abonnement sur ce mois.', 409);
  db.ajoute('abonnements', { loueur, depuis });
}

/** Le mois commencé reste dû. Un abonnement qui n'a pas commencé est effacé. */
export function arreteAbonnement(db, loueur, t) {
  const a = db.un('SELECT * FROM abonnements WHERE loueur=? AND fin IS NULL', loueur), actuel = moisDe(t);
  if (!a) throw new Refus('Cette entreprise n’a pas d’abonnement à arrêter.', 409);
  if (a.depuis > actuel) db.fait('DELETE FROM abonnements WHERE id=?', a.id);
  else db.change('abonnements', a.id, { fin: actuel });
}

/** Garde les lignes du mois : elles ne changent plus. Le dernier mois préparé peut être refait, tant qu'aucune facture n'est émise. */
export function prepareMois(db, mois, par, t) {
  if (typeof mois !== 'string' || mois !== dernier(db)) {
    const s = prochain(db, t);
    if (mois !== s) throw new Refus('Les mois se préparent dans l’ordre.', 409);
    if (mois >= moisDe(t)) throw new Refus('Ce mois n’est pas fini.', 409);
  } else { db.fait('DELETE FROM lignes WHERE mois=?', mois); db.fait('DELETE FROM moisPrepares WHERE mois=?', mois); }
  // Tout est calculé avant de noter le mois comme préparé.
  const L = db.tous(LOUEURS).flatMap(o => lignes(db, o.id, mois, mois).map(l => ({ mois, loueur: o.id, besoin: l.besoin, quoi: l.quoi, centimes: l.centimes })));
  db.ajoute('moisPrepares', { mois, par, le: t });
  for (const l of L) db.ajoute('lignes', l);
}

/** Qui facturer, ou qui facture. Une facture électronique s'adresse avec le SIREN. */
export function noteIdentite(db, organisation, d) {
  const siren = String(d.siren ?? '').replace(/\s/g, ''), tva = String(d.tva ?? '').replace(/\s/g, '').toUpperCase();
  if (!sirenValide(siren)) throw new Refus('Vérifie le SIREN : 9 chiffres.');
  if (tva && (!/^FR[0-9A-Z]{2}\d{9}$/.test(tva) || tva.slice(4) !== siren)) throw new Refus('Vérifie le numéro de TVA : FR, 2 caractères, puis le SIREN.');
  const v = JSON.stringify({ raison: texte(d.raison, 'le nom de la société'), siren, adresse: texte(d.adresse, 'l’adresse du siège'), tva });
  if (organisation) db.change('organisations', organisation, { facturation: v });
  else db.fait("INSERT INTO plateforme VALUES ('identite', ?) ON CONFLICT (cle) DO UPDATE SET valeur=excluded.valeur", v);
}
