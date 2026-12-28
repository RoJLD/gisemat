import { empreinte, nouveauJeton } from './comptes.js';
import { droitsDe } from './droits.js';
import { distance, exacte, lieu } from './lieux.js';
import { jourDe } from './metier.js';
import { Refus } from './refus.js';

const JOUR = 864e5, ECART = 300, MUET = 2 * JOUR;
/** Un suivi oublié s'arrête seul au bout de 10 heures. */
export const SUIVI_MAX = 10 * 36e5;
const VISIBLE = 30 * 60e3, GARDE_TRAJET = 60 * JOUR, GARDE_PHOTO = 365 * JOUR;
const nombre = (v, min, max) => typeof v === 'number' && v >= min && v <= max;

export const position = (d, t) => {
  const le = d?.le === undefined ? t : typeof d.le === 'string' ? Date.parse(d.le) : d.le;
  if (!nombre(d?.lat, -90, 90) || !nombre(d?.lon, -180, 180) || !nombre(le, t - 30 * JOUR, t + 5 * 60e3)) return null;
  return { lat: d.lat, lon: d.lon, precis: nombre(d.precision, 0, 1e6) ? Math.round(d.precision) : null, le: Math.round(Math.min(le, t)) };
};
/** Une ligne par position reçue, jamais réécrite. La position actuelle est la plus récente. */
const ajoute = (db, o) => db.fait('INSERT OR IGNORE INTO positions (loueur, objet, ref, commande, source, lat, lon, precis, le, recu) VALUES (?,?,?,?,?,?,?,?,?,?)', o.loueur, o.objet, o.ref, o.commande ?? null, o.source, o.lat, o.lon, o.precis, o.le, o.recu).changes;
export const derniere = (db, objet, ref, depuis = 0) => db.un('SELECT lat, lon, precis, le, source FROM positions WHERE objet=? AND ref=? AND le>=? ORDER BY le DESC, id DESC LIMIT 1', objet, ref, depuis);
const surPlace = (db, benne) => db.un("SELECT * FROM commandes WHERE benne=? AND statut IN ('posee','pleine')", benne);

/** Le téléphone du chauffeur donne l'endroit exact de la pose. C'est de là qu'on mesure si la benne bouge. */
export function posee(db, c, benne, ou, t) {
  const p = ou && position({ ...ou, le: c.poseLe }, t), bonne = p && p.precis !== null && p.precis <= 100;
  if (bonne) ajoute(db, { ...p, loueur: benne.prestataire, objet: 'benne', ref: benne.id, commande: c.id, source: 'pose', recu: t });
  db.change('bennes', benne.id, { ancre: bonne ? JSON.stringify({ lat: p.lat, lon: p.lon }) : null });
}
/** Pose annulée : ce que la benne a envoyé n'est plus celui de ce chantier, et le relevé du téléphone était faux. */
export function detache(db, c) {
  db.fait("DELETE FROM positions WHERE objet='benne' AND commande=? AND source='pose'", c.id);
  db.fait("UPDATE positions SET commande=NULL WHERE objet='benne' AND commande=?", c.id);
  db.change('bennes', c.benne, { ancre: null });
}
/** Mauvais numéro : le relevé fait à la pose passe à la bonne benne, avec ce que son traceur a envoyé depuis. */
export function echange(db, c, benne) {
  const { ancre } = db.un('SELECT ancre FROM bennes WHERE id=?', c.benne);
  db.fait("UPDATE OR IGNORE positions SET ref=? WHERE objet='benne' AND commande=? AND source='pose'", benne.id, c.id);
  db.fait("UPDATE positions SET commande=NULL WHERE objet='benne' AND commande=? AND ref=?", c.id, c.benne);
  db.fait("UPDATE positions SET commande=? WHERE objet='benne' AND ref=? AND commande IS NULL AND le>=?", c.id, benne.id, c.poseLe);
  db.change('bennes', c.benne, { ancre: null }); db.change('bennes', benne.id, { ancre });
}
const ecart = (p, ancre) => { const d = Math.round(distance(p, ancre) * 1000); return d > ECART + Math.min(p.precis ?? 0, 1000) ? d : null; };
const ancreDe = (db, benne, adresse) => (benne.ancre ? JSON.parse(benne.ancre) : adresse ? exacte(db, adresse) : null);

/** Où est la benne d'une commande : traceur, sinon relevé à la pose, sinon adresse, sinon commune. */
export function ouEst(db, c) {
  const a = lieu(db, c.adresse);
  if (!c.benne || !['posee', 'pleine'].includes(c.statut)) return { ou: a };
  const p = derniere(db, 'benne', c.benne, c.poseLe);
  if (!p) return { ou: a };
  const ancre = ancreDe(db, db.un('SELECT * FROM bennes WHERE id=?', c.benne), c.adresse);
  // Un camion en route va peut-être déjà la reprendre : ce n'est pas une alerte.
  return { ou: { ville: a?.ville ?? '', ...p }, bouge: p.source === 'traceur' && ancre && !c.route ? ecart(p, ancre) : null };
}
/** Traceur de la benne, et benne libre partie loin du dépôt alors qu'aucun camion n'est en route pour en poser une. */
export function suitBenne(db, b, libre, depot, poses, t) {
  const r = {}, x = db.un('SELECT ref, depuis, vu, pile FROM traceurs WHERE benne=?', b.id);
  if (x) r.traceur = { ref: x.ref, vu: x.vu, pile: x.pile, muet: t - (x.vu ?? x.depuis) > MUET };
  if (!libre || poses.some(c => c.vol === b.vol)) return r;
  const rentree = db.un('SELECT max(coalesce(peseLe, enleveLe)) AS le FROM commandes WHERE benne=?', b.id).le ?? 0;
  const p = derniere(db, 'benne', b.id, rentree), ancre = p?.source === 'traceur' && ancreDe(db, b, depot), d = ancre && ecart(p, ancre);
  if (d) r.partie = { ...p, distance: d };
  return r;
}
export const voitCamions = d => d.camions >= 3 || d.parc >= 3 || d.commandes >= 2;
const ouvert = (db, utilisateur, t) => db.un('SELECT * FROM suivis WHERE utilisateur=? AND fin IS NULL AND debut>? ORDER BY debut DESC', utilisateur, t - SUIVI_MAX);
export const suiviDe = (db, u, t) => ouvert(db, u.id, t)?.debut ?? null;
export const arrete = (db, utilisateur, t) => db.fait('UPDATE suivis SET fin=? WHERE utilisateur=? AND fin IS NULL', t, utilisateur);
/** Le camion choisi par ce chauffeur ce jour-là. */
export const camionDe = (db, utilisateur, t) => db.un('SELECT k.id, k.nom FROM conduites c JOIN camions k ON k.id=c.camion WHERE c.utilisateur=? AND c.jour=?', utilisateur, jourDe(t));
export function demarre(db, u, t) {
  const camion = camionDe(db, u.id, t)?.id ?? null, s = ouvert(db, u.id, t);
  // Un autre camion : le trajet du premier s'arrête ici.
  if (s && s.camion === camion) return;
  arrete(db, u.id, t);
  db.ajoute('suivis', { id: crypto.randomUUID(), loueur: u.organisation, utilisateur: u.id, camion, debut: t });
}
/** Les camions suivis en ce moment. Sans nouvelle depuis 30 minutes, un camion disparaît de la carte. */
export const camions = (db, loueur, t) => db.tous('SELECT s.id, s.debut, s.utilisateur, s.camion, u.nom, k.nom AS vehicule FROM suivis s LEFT JOIN camions k ON k.id=s.camion JOIN utilisateurs u ON u.id=s.utilisateur WHERE s.loueur=? AND s.fin IS NULL AND s.debut>?', loueur, t - SUIVI_MAX).flatMap(s => {
  const p = derniere(db, 'suivi', s.id);
  if (!p || t - p.le > VISIBLE) return [];
  const c = db.un('SELECT id FROM commandes WHERE coalesce(confieA, prestataire)=? AND routePar=? AND route IS NOT NULL ORDER BY route DESC LIMIT 1', loueur, s.utilisateur);
  return [{ id: s.id, nom: s.nom.split(/[ ,]/)[0], camion: s.camion, vehicule: s.vehicule, lat: p.lat, lon: p.lon, precis: p.precis, le: p.le, vers: c?.id ?? null }];
});

export function creePositions(db) {
  return {
    cle(loueur) {
      const cle = nouveauJeton();
      db.fait('INSERT INTO clesTraceurs VALUES (?,?) ON CONFLICT (loueur) DO UPDATE SET hash=excluded.hash', loueur, empreinte(cle));
      return cle;
    },
    /** Une position ou une liste, quel que soit le fabricant : { traceur, lat, lon, precision?, le?, pile? }. */
    recoit(autorisation, corps, t = Date.now()) {
      const k = db.un('SELECT loueur FROM clesTraceurs WHERE hash=?', empreinte(String(autorisation ?? '').replace(/^Bearer /, '')));
      if (!k) throw new Refus('Clé de traceurs inconnue.', 401);
      const L = Array.isArray(corps) ? corps : [corps];
      if (L.length > 100) throw new Refus('Envoie 100 positions au plus à la fois.');
      const P = L.map(d => { const p = position(d, t); if (!p || typeof d.traceur !== 'string') throw new Refus('Envoie traceur, lat et lon, et si possible precision en mètres, le et pile en %.'); return { ...p, traceur: d.traceur, pile: nombre(d.pile, 0, 100) ? Math.round(d.pile) : null }; });
      return db.transaction(() => {
        let recues = 0; const inconnus = new Set();
        for (const { traceur, pile, ...p } of P.sort((a, b) => a.le - b.le)) {
          const x = db.un('SELECT * FROM traceurs WHERE loueur=? AND ref=?', k.loueur, traceur);
          if (!x) { inconnus.add(traceur); continue; }
          db.fait('UPDATE traceurs SET vu=max(coalesce(vu,0),?), pile=coalesce(?,pile) WHERE loueur=? AND ref=?', p.le, pile, k.loueur, traceur);
          // Une position d'avant la pose du traceur appartient à la benne précédente.
          if (p.le < x.depuis) continue;
          const c = surPlace(db, x.benne), ici = c && p.le >= c.poseLe ? c : null;
          recues += ajoute(db, { ...p, loueur: k.loueur, objet: 'benne', ref: x.benne, commande: ici?.id, source: 'traceur', recu: t });
          // Adresse introuvable et aucun relevé à la pose : la première position sert de repère.
          if (ici && !ancreDe(db, db.un('SELECT * FROM bennes WHERE id=?', x.benne), ici.adresse)) db.change('bennes', x.benne, { ancre: JSON.stringify({ lat: p.lat, lon: p.lon }) });
        }
        return { recues, inconnus: [...inconnus] };
      });
    },
    /** Le téléphone du chauffeur. Refusé dès que le suivi est arrêté. */
    camion(u, corps, t = Date.now()) {
      const s = u.role === 'loueur' && droitsDe(u).camions >= 2 && ouvert(db, u.id, t);
      if (!s) throw new Refus('Le suivi est arrêté.', 409);
      const p = position(corps, t);
      if (!p || p.le < s.debut - 60e3) throw new Refus('Position illisible.');
      const d = derniere(db, 'suivi', s.id);
      if (!d || p.le - d.le >= 5000) ajoute(db, { ...p, loueur: s.loueur, objet: 'suivi', ref: s.id, source: 'telephone', recu: t });
      return {};
    },
    /** Le trajet d'un camion, ou d'une benne en transport, est aussi celui d'un chauffeur : effacé après 60 jours. */
    purge(t = Date.now()) {
      db.fait("DELETE FROM positions WHERE le<? AND (objet='suivi' OR commande IS NULL)", t - GARDE_TRAJET);
      // Les heures de tournée partent avec le trajet. Les arrêts faits restent, dans passages.
      db.fait('DELETE FROM suivis WHERE debut<?', t - GARDE_TRAJET - SUIVI_MAX);
      db.fait('DELETE FROM conduites WHERE jour<?', jourDe(t - GARDE_TRAJET));
      db.fait('DELETE FROM consultations WHERE le<?', t - GARDE_PHOTO);
      // Une photo sert de preuve : elle reste tant qu'un problème ou une demande au support concerne sa commande.
      db.fait(`DELETE FROM photos WHERE le<? AND commande NOT IN (SELECT commande FROM problemes WHERE regle=0) AND commande NOT IN (SELECT commande FROM tickets WHERE commande IS NOT NULL)
        AND commande IN (SELECT id FROM commandes WHERE closLe IS NOT NULL)`, t - GARDE_PHOTO);
      // Même règle pour une signature, un an après la fin de la commande.
      db.fait(`DELETE FROM signatures WHERE commande IN (SELECT id FROM commandes WHERE closLe<?) AND commande NOT IN (SELECT commande FROM problemes WHERE regle=0)
        AND commande NOT IN (SELECT commande FROM tickets WHERE commande IS NOT NULL)`, t - GARDE_PHOTO);
      db.fait('UPDATE suivis SET fin=debut+? WHERE fin IS NULL AND debut<?', SUIVI_MAX, t - SUIVI_MAX);
    },
  };
}
