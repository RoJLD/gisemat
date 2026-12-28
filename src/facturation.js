// Ce que la plateforme facturerait à un loueur : son abonnement et ses commissions. Des brouillons sans numéro : rien n'est émis ni encaissé.
import { droitsDe } from './droits.js';
import { tauxConfreres } from './actions.js';
import { COMMANDE, vueDe } from './visible.js';
import { sirenValide } from './cibles.js';
import { texte } from './comptes.js';
import { jourDe, commission } from './metier.js';
import { Refus } from './refus.js';

/** Des ordres de grandeur, pour aider à choisir. L'appli ne compte rien tant que la plateforme n'a pas fixé ses prix. */
export const EXEMPLES = {
  taux: 5,
  grilles: {
    camion: { paliers: [{ max: 2, prix: 39 }, { max: 5, prix: 99 }, { max: 10, prix: 199 }], audela: null },
    benne: { paliers: [{ max: 30, prix: 39 }], audela: 79 },
  },
};
export const TVA = 20;

const moisDe = t => jourDe(t).slice(0, 7);
const plus = (mois, n) => { const [a, m] = mois.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n)).toISOString().slice(0, 7); };
const reglage = (db, cle, vide) => JSON.parse(db.un('SELECT valeur FROM plateforme WHERE cle=?', cle)?.valeur ?? vide);
const regle = (db, cle, v) => db.fait('INSERT INTO plateforme VALUES (?, ?) ON CONFLICT (cle) DO UPDATE SET valeur=excluded.valeur', cle, JSON.stringify(v));
/** Les prix de chaque grille : { camion, benne }. Une grille absente n'a pas encore de prix. */
const grilles = db => reglage(db, 'grilles', '{}');
/** Les changements de grille, du plus ancien au plus récent : [{ depuis, par }]. Avant le premier, le prix est par camion. */
const choix = db => reglage(db, 'choixGrille', '[]');
const grilleDe = (db, mois) => choix(db).findLast(c => c.depuis <= mois)?.par ?? 'camion';
const dernier = db => db.un('SELECT max(mois) AS m FROM moisPrepares').m;
const compte = (db, loueur, par) => db.un(par === 'camion' ? "SELECT count(*) AS n FROM camions WHERE loueur=? AND etat='ok'" : "SELECT count(*) AS n FROM bennes WHERE prestataire=? AND etat<>'retiree'", loueur).n;
/** Ce qui a été choisi pour ce loueur seul : general, camion, benne ou convenu. */
const propre = (db, loueur, mois) => db.un('SELECT par, prix FROM tarifsLoueur WHERE loueur=? AND depuis<=? ORDER BY depuis DESC LIMIT 1', loueur, mois) ?? { par: 'general' };
/** Ce qu'un loueur paierait un mois donné. prix null : sur devis, ou grille sans prix. */
function tarif(db, loueur, mois) {
  const c = propre(db, loueur, mois);
  if (c.par === 'convenu') return { ...c, devis: false };
  const par = c.par === 'general' ? grilleDe(db, mois) : c.par, n = compte(db, loueur, par), G = grilles(db)[par], palier = G?.paliers.find(p => n <= p.max), prix = palier ? palier.prix : G?.audela ?? null;
  return { par, n, prix, devis: !!G && prix === null };
}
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
  const L = [], { par, n, prix } = tarif(db, loueur, mois);
  if (prix && abonnement(db, loueur, mois)) L.push({ quoi: par === 'convenu' ? 'Abonnement, prix convenu' : `Abonnement, ${n} ${par}${n > 1 ? 's' : ''}`, centimes: prix * 100, besoin: null });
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
  const M = listeMois(debuts[0], t), mois = M.includes(voulu) ? voulu : M[0], L = lignes(db, org, mois, suivant);
  const confreres = moi => faites.filter(c => c[moi] === org && moisDe(c.peseLe) === mois).map(c => ({ ref: c.ref, autre: c.autre, peseLe: c.peseLe, prix: c.prixConfrere }));
  const a = db.un('SELECT depuis, fin FROM abonnements WHERE loueur=? AND (fin IS NULL OR fin>=?) ORDER BY depuis LIMIT 1', org, moisDe(t));
  const o = db.un('SELECT nom, facturation FROM organisations WHERE id=?', org);
  return {
    mois: M, choisi: mois, etat: etatMois(db, mois, t), tva: TVA, nom: o.nom, identite: identite(o.facturation), emetteur: identitePlateforme(db),
    lignes: montre(L), total: somme(L), abonnement: a ? { ...a, ...tarif(db, org, a.depuis > moisDe(t) ? a.depuis : moisDe(t)) } : null,
    recevoir: confreres('confieA'), payer: confreres('prestataire'),
  };
}

function vuePlateforme(db, voulu, t) {
  const suivant = prochain(db, t), d = dernier(db), M = listeMois([db.un('SELECT min(mois) AS m FROM moisPrepares').m ?? suivant, suivant].sort()[0], t), actuel = moisDe(t);
  const mois = M.includes(voulu) ? voulu : suivant < actuel && M.includes(suivant) ? suivant : M[0], C = choix(db).at(-1), change = C?.depuis > actuel ? C : null, apres = plus(actuel, 1);
  const loueurs = db.tous(LOUEURS).map(o => {
    const L = lignes(db, o.id, mois, suivant), a = db.un('SELECT depuis, fin FROM abonnements WHERE loueur=? AND (fin IS NULL OR fin>=?) ORDER BY depuis LIMIT 1', o.id, actuel), vu = tarif(db, o.id, mois);
    return { id: o.id, nom: o.nom, identite: identite(o.facturation), lignes: montre(L), total: somme(L), vu, tarif: tarif(db, o.id, actuel), ensuite: tarif(db, o.id, apres), choix: propre(db, o.id, apres).par, abonnement: a ?? null,
      devis: vu.devis && !!abonnement(db, o.id, mois) && etatMois(db, mois, t) !== 'prepare' };
  });
  return {
    mois: M, choisi: mois, etat: etatMois(db, mois, t), tva: TVA, loueurs, emetteur: identitePlateforme(db), grilles: grilles(db), grille: { actuelle: grilleDe(db, actuel), change, prochain: apres }, taux: tauxConfreres(db), exemples: EXEMPLES,
    peutPreparer: mois === suivant && mois < actuel, peutRefaire: mois === d, suivant, ouverts: [...M.filter(m => m >= suivant).reverse(), apres], debuts: [0, 1, 2, 3].map(i => plus(actuel, i)).filter(m => m >= suivant),
  };
}

// ---- Actions
const montant = (v, max, quoi) => { if (!Number.isInteger(v) || v < 0 || v > max) throw new Refus(`Vérifie ${quoi}.`); return v; };

export function fixeAbonnement(db, d) {
  const X = Object.hasOwn(EXEMPLES.grilles, d.par) && EXEMPLES.grilles[d.par];
  if (!X || !Array.isArray(d.paliers) || d.paliers.length !== X.paliers.length) throw new Refus('Vérifie les paliers.');
  const T = d.paliers.map(p => ({ max: montant(p?.max, 1000, `le nombre de ${d.par}s`), prix: montant(p?.prix, 5000, 'les prix, en euros') }));
  if (T.some((p, i) => p.max <= (T[i - 1]?.max ?? 0))) throw new Refus('Chaque palier doit aller plus loin que le précédent.');
  const audela = d.audela === null ? null : montant(d.audela, 5000, 'le prix au-delà, en euros');
  regle(db, 'grilles', { ...grilles(db), [d.par]: { paliers: T, audela } });
}

/** Le changement vaut à partir du mois suivant. Les mois passés, même pas encore préparés, gardent leur grille. */
export function choisitGrille(db, par, t) {
  if (!Object.hasOwn(EXEMPLES.grilles, par)) throw new Refus('Choisis une grille.');
  if (!grilles(db)[par]) throw new Refus('Fixe d’abord les prix de cette grille.', 409);
  const actuel = moisDe(t), C = choix(db).filter(c => c.depuis <= actuel);
  regle(db, 'choixGrille', par === grilleDe(db, actuel) ? C : [...C, { depuis: plus(actuel, 1), par }]);
}

/** La grille d'un loueur, ou celle de tous : à partir du mois suivant. */
export function choisitTarif(db, loueur, par, t) {
  if (par !== 'general' && !Object.hasOwn(EXEMPLES.grilles, par)) throw new Refus('Choisis une grille.');
  if (par !== 'general' && !grilles(db)[par]) throw new Refus('Fixe d’abord les prix de cette grille.', 409);
  const actuel = moisDe(t);
  db.fait('DELETE FROM tarifsLoueur WHERE loueur=? AND depuis>?', loueur, actuel);
  if (par !== propre(db, loueur, actuel).par) db.ajoute('tarifsLoueur', { loueur, depuis: plus(actuel, 1), par });
}

/** Un prix convenu peut partir d'un mois pas encore préparé : un devis est souvent signé après coup. */
export function convientPrix(db, loueur, prix, depuis, t) {
  montant(prix, 20000, 'le prix convenu, en euros');
  if (typeof depuis !== 'string' || !/^\d{4}-\d{2}$/.test(depuis) || depuis < prochain(db, t) || depuis > plus(moisDe(t), 1)) throw new Refus('Choisis à partir de quel mois.');
  db.fait('DELETE FROM tarifsLoueur WHERE loueur=? AND depuis>=?', loueur, depuis);
  db.ajoute('tarifsLoueur', { loueur, depuis, par: 'convenu', prix });
}

export function abonne(db, loueur, depuis, t) {
  const possibles = [0, 1, 2, 3].map(i => plus(moisDe(t), i)).filter(m => m >= prochain(db, t));
  if (!possibles.includes(depuis)) throw new Refus('Choisis le premier mois.');
  const { prix, devis } = tarif(db, loueur, depuis);
  if (prix === null && !devis) throw new Refus('Fixe d’abord le prix de l’abonnement.', 409);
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
