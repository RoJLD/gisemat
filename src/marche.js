import { randomUUID } from 'node:crypto';
import { DECHETS, VOLUMES, jourDe } from './metier.js';
import { droitsDe } from './droits.js';
import { voitLot, droitMarche, OBJETS } from './visible.js';
import { lieu, situe, distance as km } from './lieux.js';
import { Refus } from './refus.js';
import { texte } from './comptes.js';

// Une seule annonce pour tout : une offre ou une recherche. La plateforme met en relation, elle n'encaisse rien.
/** Ce que l'auteur déclare sur la matière. Le statut juridique est à confirmer par un avocat : l'appli l'affiche, elle ne le vérifie pas. */
export const REGIMES = { inconnu: 'Pas encore établi', dechet: 'Déchet', produit: 'Produit, sorti du statut de déchet' };
export const VUES_MARCHE = ['offre', 'recherche', 'miens'];
export const ETATS = { bon: 'Bon état', use: 'Usé, mais en service', reparer: 'À réparer' };
export const SYSTEMES = { bras: 'Bras hydraulique', chaine: 'Multibenne à chaînes', autre: 'Autre' };
const PRIX_MAX = 1e6;

/** Fermée au départ : la plateforme l'ouvre quand elle a le droit d'exercer. */
export const marcheOuvert = db => db.un("SELECT valeur FROM plateforme WHERE cle='marche'")?.valeur === '1';
/** Celui qui remet la matière, et celui qui la reçoit. prix est ce que le receveur paie. Négatif : c'est le vendeur qui paie. */
export const vendeur = l => (l.sens === 'offre' ? l.organisation : l.preneur);
export const receveur = l => (l.sens === 'offre' ? l.preneur : l.organisation);

const VENDEUR = "CASE sens WHEN 'offre' THEN organisation ELSE preneur END", RECEVEUR = "CASE sens WHEN 'offre' THEN preneur ELSE organisation END";
/** Matière encore en stock, mais déjà dans une annonce ouverte ou réservée de cette organisation. */
export const enAnnonce = (db, org, dechet) => db.un(`SELECT coalesce(sum(kg),0) AS kg FROM lots WHERE objet='matiere' AND dechet=? AND statut IN ('ouvert','reserve') AND ${VENDEUR}=?`, dechet, org).kg;
/** Matière achetée ici et déjà partie de chez le vendeur. */
export const achete = (db, org, dechet) => db.un(`SELECT coalesce(sum(kgReel),0) AS kg FROM lots WHERE objet='matiere' AND dechet=? AND statut='conclu' AND ${RECEVEUR}=?`, dechet, org).kg;

const LOT = 'SELECT l.*, (SELECT f.le FROM photosLots f WHERE f.lot=l.id) AS photo, o.nom AS de, o.suspendu, p.nom AS par FROM lots l JOIN organisations o ON o.id=l.organisation LEFT JOIN organisations p ON p.id=l.preneur';
const confreres = (db, org) => new Set(db.tous('SELECT confrere FROM confreres WHERE loueur=?', org).map(k => k.confrere));
/** L'annonce en une ligne, pour le journal. */
const decrit = l => { const x = JSON.parse(l.details ?? '{}'); return l.objet === 'matiere' ? `${DECHETS[l.dechet]}, ${l.kg} kg` : l.objet === 'benne' ? `${x.nombre} benne${x.nombre > 1 ? 's' : ''} de ${x.vol} m³` : `Camion, ${SYSTEMES[x.systeme].toLowerCase()}`; };
const personne = (db, id, tel) => { const u = db.un('SELECT nom, email FROM utilisateurs WHERE id=?', id); return { ...u, tel }; };

/** Avant la réservation, l'autre partie voit l'annonce et le nom de l'entreprise, sans personne à contacter. */
function montre(db, u, d, l, depot) {
  const mien = l.organisation === u.organisation, engage = ['reserve', 'conclu'].includes(l.statut), partie = mien || l.preneur === u.organisation, ou = !mien && depot && lieu(db, l.ville);
  return {
    id: l.id, sens: l.sens, objet: l.objet, ...(l.objet === 'matiere' ? { dechet: l.dechet, kg: l.kg, regime: l.regime } : JSON.parse(l.details)), photo: l.photo, prix: l.prix, ville: l.ville, note: l.note, statut: l.statut, cree: l.cree, de: l.de, mien,
    agit: droitMarche(u, l.objet, d) >= 2, distance: ou ? Math.round(km(depot, ou)) : null,
    ...(mien ? { portee: l.portee, motif: l.motif } : {}),
    ...(partie && engage ? { avec: mien ? l.par : l.de, contact: mien ? personne(db, l.preneurPar, l.preneurTel) : personne(db, l.auteur, l.tel), vend: vendeur(l) === u.organisation, reserveLe: l.reserveLe, concluLe: l.concluLe, kgReel: l.kgReel } : {}),
  };
}

/** Annonces où cette organisation doit confirmer le départ. null : l'écran ne s'affiche pas pour cette personne. */
export function resumeMarche(db, u, d = droitsDe(u)) {
  const droits = Object.fromEntries(OBJETS.map(o => [o, droitMarche(u, o, d)]));
  if (!Object.values(droits).some(Boolean)) return null;
  const enCours = db.tous(`${LOT} WHERE l.statut='reserve' AND (l.organisation=?1 OR l.preneur=?1)`, u.organisation).filter(l => voitLot(u, l, false, d));
  return marcheOuvert(db) || enCours.length ? { droits, aConfirmer: enCours.filter(l => vendeur(l) === u.organisation).length } : null;
}

export function marche(db, u, { vue, quoi }) {
  if (u.plateforme) return { ouvert: marcheOuvert(db), lots: db.tous(`${LOT} WHERE l.statut IN ('ouvert','reserve') ORDER BY l.cree DESC LIMIT 200`).map(l => ({ ...montre(db, u, {}, l), par: l.par })) };
  const d = droitsDe(u), org = u.organisation;
  if (!OBJETS.some(o => droitMarche(u, o, d))) throw new Refus('Tu n’as pas accès à la place de marché.', 403);
  const v = VUES_MARCHE.includes(vue) ? vue : 'offre', ouvert = marcheOuvert(db), amis = confreres(db, org), adresse = db.un('SELECT depot FROM organisations WHERE id=?', org).depot, depot = adresse && lieu(db, adresse);
  const autres = ouvert ? db.tous(`${LOT} WHERE l.statut='ouvert' AND l.organisation<>? ORDER BY l.cree DESC`, org).filter(l => voitLot(u, l, amis.has(l.organisation), d)) : [];
  const miens = db.tous(`${LOT} WHERE l.organisation=?1 OR l.preneur=?1 ORDER BY coalesce(l.concluLe, l.reserveLe, l.cree) DESC LIMIT 200`, org).filter(l => voitLot(u, l, false, d));
  const lots = (v === 'miens' ? miens : autres.filter(l => l.sens === v && (OBJETS.includes(quoi) ? l.objet === quoi : !Object.hasOwn(DECHETS, quoi ?? '') || l.dechet === quoi))).map(l => montre(db, u, d, l, depot));
  if (v !== 'miens') lots.sort((a, b) => (a.distance ?? 1e6) - (b.distance ?? 1e6));
  const actif = l => ['ouvert', 'reserve'].includes(l.statut);
  return {
    vue: v, ouvert, lots: lots.slice(0, 200), regimes: REGIMES, etats: ETATS, systemes: SYSTEMES, confreres: amis.size, depot: !!depot,
    nombres: { offre: autres.filter(l => l.sens === 'offre').length, recherche: autres.filter(l => l.sens === 'recherche').length, miens: miens.filter(actif).length },
  };
}

/** Les actions de la place de marché. stock : ce qui reste chez un loueur, par matière. */
export function actionsMarche(db, { note, stock, plateforme }) {
  const ouvert = () => { if (!marcheOuvert(db)) throw new Refus('La place de marché n’est pas encore ouverte.', 409); };
  const actif = x => { if (db.un('SELECT suspendu FROM organisations WHERE id=?', x.u.organisation).suspendu) throw new Refus('Ton compte est suspendu : tu ne peux ni publier ni réserver.', 409); };
  const peut = (x, objet) => { if (droitMarche(x.u, objet, x.droits) < 2) throw new Refus('Tu n’as pas le droit de faire ça.', 403); };
  const agit = x => OBJETS.some(o => droitMarche(x.u, o, x.droits) >= 2);
  /** Une annonce hors de portée répond comme une annonce qui n'existe pas. */
  const lot = (x, id, ...statuts) => {
    const l = db.un(`${LOT} WHERE l.id=?`, String(id));
    if (!l || !voitLot(x.u, l, confreres(db, x.u.organisation).has(l.organisation), x.droits)) throw new Refus('Cette annonce est introuvable.', 404);
    peut(x, l.objet);
    if (!statuts.includes(l.statut)) throw new Refus('Cette annonce a changé entre-temps. Regarde son nouvel état.', 409);
    return l;
  };
  /** Une entreprise à la fois loueur et recyclerie n'a qu'un stock : celui de ses pesées. */
  const estLoueur = x => !!db.un("SELECT 1 FROM roles WHERE organisation=? AND role='loueur'", x.u.organisation);
  const enStock = (x, dechet, kg) => {
    // Une recyclerie n'a pas de pesée dans l'appli : son stock n'est pas connu.
    if (!estLoueur(x)) return;
    const s = stock(db, x.u.organisation)[dechet], libre = Math.max(0, s.reste - (s.annonce ?? 0));
    if (kg > libre) throw new Refus(`Il te reste ${libre.toLocaleString('fr-FR')} kg en stock hors annonces.`);
  };
  const entier = (v, min, max, quoi) => { if (!Number.isInteger(v) || v < min || v > max) throw new Refus(`Vérifie ${quoi}.`); return v; };
  const court = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  /** La ligne du journal va chez les deux parties. */
  const ecrit = (x, l, quoi) => { for (const o of new Set([l.organisation, l.preneur])) if (o) note(x, o, quoi, `${decrit(l)}, ${l.ville}`, l.id); };
  const matiere = (x, d, offre) => {
    if (!Object.hasOwn(DECHETS, d.dechet)) throw new Refus('Choisis la matière.');
    const kg = entier(d.kg, 1, 1e7, 'la quantité, en kg');
    if (offre && !Object.hasOwn(REGIMES, d.regime)) throw new Refus('Indique le statut de la matière.');
    if (offre) enStock(x, d.dechet, kg);
    return { dechet: d.dechet, kg, regime: offre ? d.regime : null };
  };
  /** etat et annee ne servent qu'à décrire ce qu'on vend. L'année est facultative : une benne n'en porte pas toujours. */
  const materiel = (x, d, offre) => {
    const annee = offre && d.annee != null ? entier(d.annee, 1950, Number(jourDe(x.t).slice(0, 4)) + 1, 'l’année') : null;
    if (offre && !Object.hasOwn(ETATS, d.etat)) throw new Refus('Indique l’état.');
    const commun = offre ? { etat: d.etat, annee } : {};
    if (d.objet === 'benne') { if (!VOLUMES.includes(d.vol)) throw new Refus('Choisis la taille.'); return { details: JSON.stringify({ vol: d.vol, nombre: entier(d.nombre, 1, 200, 'le nombre de bennes'), ...commun }) }; }
    if (!Object.hasOwn(SYSTEMES, d.systeme)) throw new Refus('Choisis l’équipement du camion.');
    return { details: JSON.stringify({ systeme: d.systeme, ...commun, ...(offre && d.km != null ? { km: entier(d.km, 0, 3e6, 'le kilométrage') } : {}) }) };
  };

  return {
    ouvrirMarche: [plateforme, (x, d) => { db.fait("INSERT INTO plateforme VALUES ('marche', ?) ON CONFLICT (cle) DO UPDATE SET valeur=excluded.valeur", d.ouvert === true ? '1' : '0'); }],
    publierLot: [agit, (x, d) => {
      ouvert(); actif(x);
      if (!OBJETS.includes(d.objet)) throw new Refus('Choisis ce que tu vends ou cherches.');
      peut(x, d.objet);
      const loueur = x.u.role === 'loueur';
      if (!['offre', 'recherche'].includes(d.sens)) throw new Refus('Choisis si tu proposes ou si tu cherches.');
      const offre = d.sens === 'offre', quoi = d.objet === 'matiere' ? matiere(x, d, offre) : materiel(x, d, offre);
      // Une recherche d'un loueur est un « besoin de… » : ses confrères seuls la voient.
      const portee = loueur && (!offre || d.portee === 'confreres') ? 'confreres' : 'tous';
      if (portee === 'confreres' && !confreres(db, x.u.organisation).size) throw new Refus('Ajoute d’abord un confrère : eux seuls verraient cette annonce.');
      const ville = texte(d.ville, 'le code postal et la ville', 60);
      if (!situe(ville)) throw new Refus('Commence par le code postal, par exemple 69200 Vénissieux.');
      const l = {
        id: randomUUID(), organisation: x.u.organisation, auteur: x.u.id, sens: d.sens, objet: d.objet, ...quoi,
        ville, note: court(d.note, 500), tel: court(d.tel, 30), prix: entier(d.prix, d.objet === 'matiere' ? -PRIX_MAX : 0, PRIX_MAX, 'le prix, en euros'), portee, cree: x.t,
      };
      db.ajoute('lots', l); ecrit(x, l, offre ? 'Annonce de vente publiée' : 'Recherche publiée');
      return { id: l.id };
    }],
    retirerLot: [x => plateforme(x) || agit(x), (x, d) => {
      if (plateforme(x)) {
        const l = db.un("SELECT * FROM lots WHERE id=? AND statut='ouvert'", String(d.id)), motif = texte(d.motif, 'le motif, que l’auteur verra', 500);
        if (!l) throw new Refus('Cette annonce n’est plus ouverte.', 409);
        db.change('lots', l.id, { statut: 'retire', motif }); ecrit(x, l, 'Annonce retirée par la plateforme'); return;
      }
      const l = lot(x, d.id, 'ouvert');
      if (l.organisation !== x.u.organisation) throw new Refus('Cette annonce n’est pas la tienne.', 403);
      db.change('lots', l.id, { statut: 'retire' }); ecrit(x, l, 'Annonce retirée');
    }],
    /** Le premier qui répond a le lot. Le contact s'affiche alors des deux côtés. */
    reserverLot: [agit, (x, d) => {
      ouvert(); actif(x);
      const l = lot(x, d.id, 'ouvert');
      if (l.organisation === x.u.organisation) throw new Refus('Cette annonce est la tienne.');
      if (l.sens === 'recherche' && l.objet === 'matiere') enStock(x, l.dechet, l.kg);
      const o = { statut: 'reserve', preneur: x.u.organisation, preneurPar: x.u.id, preneurTel: court(d.tel, 30), reserveLe: x.t };
      db.change('lots', l.id, o); ecrit(x, { ...l, ...o }, 'Annonce réservée');
    }],
    /** Chaque partie peut se dédire tant que rien n'est parti. L'annonce s'ouvre de nouveau. */
    libererLot: [agit, (x, d) => {
      const l = lot(x, d.id, 'reserve');
      db.change('lots', l.id, { statut: 'ouvert', preneur: null, preneurPar: null, preneurTel: null, reserveLe: null }); ecrit(x, l, 'Réservation annulée');
    }],
    conclureLot: [agit, (x, d) => {
      const l = lot(x, d.id, 'reserve');
      if (vendeur(l) !== x.u.organisation) throw new Refus('C’est à celui qui vend de confirmer le départ.', 403);
      if (l.objet !== 'matiere') { db.change('lots', l.id, { statut: 'conclu', concluLe: x.t }); ecrit(x, l, 'Matériel parti'); return; }
      const kg = entier(d.kg, 1, 1e7, 'le poids parti, en kg');
      if (estLoueur(x) && kg > stock(db, x.u.organisation)[l.dechet].reste) throw new Refus('Ce poids dépasse ton stock.');
      db.change('lots', l.id, { statut: 'conclu', kgReel: kg, concluLe: x.t });
      db.ajoute('sorties', { prestataire: x.u.organisation, dechet: l.dechet, kg, vers: l.organisation === x.u.organisation ? l.par : l.de, par: x.u.nom, le: x.t, lot: l.id });
      ecrit(x, l, 'Lot parti');
    }],
  };
}

/** La photo d'une annonce : déposée par son auteur, vue de ceux qui voient l'annonce. */
export const creePhotosLots = db => ({
  depose(u, id, contenu) {
    if (contenu.length < 4 || contenu[0] !== 0xff || contenu[1] !== 0xd8 || contenu[2] !== 0xff) throw new Refus('Envoie une photo JPEG.');
    const l = db.un("SELECT * FROM lots WHERE id=? AND statut='ouvert'", String(id));
    if (!l || l.organisation !== u.organisation || droitMarche(u, l.objet) < 2) throw new Refus('Cette annonce est introuvable.', 404);
    db.fait('INSERT INTO photosLots VALUES (?,?,?) ON CONFLICT (lot) DO UPDATE SET contenu=excluded.contenu, le=excluded.le', l.id, contenu, Date.now());
    return {};
  },
  lit(u, id) {
    const l = db.un(`${LOT} WHERE l.id=?`, String(id)), vu = l && (u.plateforme || (voitLot(u, l, confreres(db, u.organisation).has(l.organisation)) && (marcheOuvert(db) || [l.organisation, l.preneur].includes(u.organisation)))), f = vu && db.un('SELECT contenu FROM photosLots WHERE lot=?', l.id);
    if (!f) throw new Refus('Cette photo est introuvable.', 404);
    return { contenu: Buffer.from(f.contenu), mime: 'image/jpeg', nom: 'photo.jpg', montre: true };
  },
});
