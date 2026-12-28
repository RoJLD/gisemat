import { randomUUID } from 'node:crypto';
import { situe, lieu, distance as km } from './lieux.js';
import { suitCibles, sirenValide } from './cibles.js';
import { jourDe, ecart } from './metier.js';
import { Refus } from './refus.js';

// Des exploitations qui peuvent changer de mains, tirées des annonces légales, et celles que le loueur ajoute lui-même.
// L'appli trouve et classe. Elle ne met pas en relation, ne négocie pas et ne contacte personne.
export const SORTES = { redressement: 'Redressement judiciaire', liquidation: 'Liquidation judiciaire', vente: 'À vendre' };
export const RAYONS = [50, 100, 200, 0];
/** Codes d'activité surveillés, et ce qu'on y trouve. */
export const ACTIVITES = { '38.11Z': 'Collecte de déchets', '38.21Z': 'Tri et traitement de déchets', '38.31Z': 'Démantèlement d’épaves', '38.32Z': 'Récupération de déchets triés', '39.00Z': 'Dépollution', '46.77Z': 'Négoce de ferrailles et déchets' };
const VUES = ['regarder', 'suivies', 'ecartees'], STATUTS = { regarder: null, suivies: 'suivie', ecartees: 'ecartee' }, AGE_MAX = 365, MAX = 100;

/** Chaque règle vérifiée donne des points et une raison, montrée telle quelle. */
export function rang(a, distance, jour) {
  const age = ecart(a.publie, jour);
  const R = [
    a.sorte === 'vente' && [40, 'tu l’as ajoutée toi-même'],
    a.sorte === 'redressement' && [30, 'l’activité tourne encore et peut être reprise'],
    a.sorte === 'liquidation' && [15, 'le matériel et le site peuvent être vendus'],
    ['38.11Z', '38.21Z'].includes(a.activite) && [15, 'c’est ton métier'],
    a.sorte !== 'vente' && (age <= 30 ? [25, 'l’annonce a moins d’un mois'] : age <= 90 && [10, 'l’annonce a moins de 3 mois']),
    distance <= 25 ? [20, 'elle est à moins de 25 km'] : distance <= 50 && [10, 'elle est à moins de 50 km'],
  ].filter(Boolean);
  return { points: R.reduce((n, r) => n + r[0], 0), raisons: R.map(r => r[1]) };
}

/** Ce que ce loueur voit de l'écran « À vendre ». Une vente ajoutée par un autre loueur n'y vient jamais. */
export function ventes(db, u, { vue, n, rayon } = {}, t = Date.now()) {
  if (!suitCibles(u)) throw new Refus('Tu n’as pas le droit de voir les ventes.', 403);
  const org = u.organisation, { depot } = db.un('SELECT depot FROM organisations WHERE id=?', org), ou = depot && lieu(db, depot), jour = jourDe(t);
  const v = VUES.includes(vue) ? vue : VUES[0], max = Math.min(500, Math.max(30, Number(n) || 30)), r = rayon !== null && RAYONS.includes(Number(rayon)) ? Number(rayon) : 100;
  const montre = a => { const d = ou ? km(ou, a) : null, { loueur, maj, ...x } = a; return { ...x, activite: ACTIVITES[a.activite] ?? null, mienne: loueur === org, distance: d === null ? null : Math.round(d), ...rang(a, d ?? Infinity, jour) }; };
  const L = db.tous(`SELECT a.*, s.statut, s.note, s.le FROM annonces a LEFT JOIN suiviVentes s ON s.annonce=a.ref AND s.loueur=? WHERE a.loueur IS NULL OR a.loueur=?`, org, org);
  const G = { regarder: L.filter(a => !a.statut && (a.loueur || ecart(a.publie, jour) <= AGE_MAX) && (!r || !ou || km(ou, a) <= r)).map(montre).sort((a, b) => b.points - a.points || b.publie.localeCompare(a.publie) || a.ref.localeCompare(b.ref)) };
  for (const k of ['suivies', 'ecartees']) G[k] = L.filter(a => a.statut === STATUTS[k]).sort((a, b) => b.le - a.le).map(montre);
  const { maj, total } = db.un('SELECT max(maj) AS maj, count(*) AS total FROM annonces WHERE loueur IS NULL');
  // Des prix passés, pour comparer. Pas de moyenne : ce ne sont pas des affaires semblables.
  const cessions = db.tous('SELECT * FROM cessions ORDER BY publie DESC, ref LIMIT 100');
  return { vue: v, rayon: r, rayons: RAYONS, sortes: SORTES, depot: !!ou, maj, total, nombres: Object.fromEntries(VUES.map(k => [k, G[k].length])), ventes: G[v].slice(0, max), reste: Math.max(0, G[v].length - max), cessions };
}

const txt = (v, n) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, n) : '');
/** Une annonce visible de ce loueur : publique, ou la sienne. */
const visible = (db, org, ref) => { const a = db.un('SELECT * FROM annonces WHERE ref=? AND (loueur IS NULL OR loueur=?)', String(ref), org); if (!a) throw new Refus('Cette vente n’est plus dans la liste.', 404); return a; };
export function suis(db, org, { ref, statut, note }, t) {
  const a = visible(db, org, ref);
  if (statut === 'regarder') { db.fait('DELETE FROM suiviVentes WHERE loueur=? AND annonce=?', org, a.ref); return; }
  if (!['suivie', 'ecartee'].includes(statut)) throw new Refus('Choisis le suivi.');
  db.fait('INSERT INTO suiviVentes VALUES (?,?,?,?,?) ON CONFLICT (loueur, annonce) DO UPDATE SET statut=excluded.statut, note=excluded.note, le=CASE WHEN statut=excluded.statut THEN le ELSE excluded.le END', org, a.ref, statut, txt(note, 500), t);
}
export function ajoute(db, org, d, t) {
  const nom = txt(d.nom, 120), ou = situe(txt(d.lieu, 200)), siren = String(d.siren ?? '').replace(/\s/g, ''), prix = d.prix === null || d.prix === undefined ? null : Number(d.prix), url = txt(d.url, 500);
  if (!nom) throw new Refus('Indique ce qui est à vendre.');
  if (!ou) throw new Refus('Commune introuvable. Tape son code postal et son nom.');
  if (siren && !sirenValide(siren)) throw new Refus('Ce SIREN n’est pas valable. Il a 9 chiffres.');
  if (prix !== null && !(prix >= 0 && prix < 1e10)) throw new Refus('Vérifie le prix.');
  if (url && !/^https?:\/\/[^\s"'<>]+$/.test(url)) throw new Refus('Le lien doit commencer par https://');
  if (db.un('SELECT count(*) AS n FROM annonces WHERE loueur=?', org).n >= MAX) throw new Refus(`Tu as déjà ajouté ${MAX} ventes. Efface-en une d’abord.`, 409);
  const ref = 'moi:' + randomUUID();
  db.ajoute('annonces', { ref, loueur: org, sorte: 'vente', siren: siren || null, nom, activite: '', ville: ou.ville, lat: ou.lat, lon: ou.lon, publie: jourDe(t), jugement: null, tribunal: '', prix, url: url || null, maj: t });
  return { ref };
}
export function efface(db, org, ref) {
  if (!db.un('SELECT 1 FROM annonces WHERE ref=? AND loueur=?', String(ref), org)) throw new Refus('Tu ne peux effacer que les ventes que tu as ajoutées.', 404);
  db.fait('DELETE FROM suiviVentes WHERE annonce=?', String(ref)); db.fait('DELETE FROM annonces WHERE ref=?', String(ref));
}

const objet = v => { try { return (typeof v === 'string' ? JSON.parse(v) : v) ?? {}; } catch { return {}; } };
const date = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const sirens = v => (Array.isArray(v) ? v : String(v ?? '').split(',')).map(x => String(x).replace(/\s/g, '')).filter(x => /^\d{9}$/.test(x));
/** Où en est l'entreprise d'après une annonce de procédure collective. null : elle n'est plus à reprendre, ou l'annonce n'en dit rien. */
export function etape(nature) {
  const n = String(nature).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // Une liste de créances ne change pas l'état de l'entreprise, même si elle cite la liquidation.
  if (/creances/.test(n)) return null;
  if (/resolution du plan.*liquidation/.test(n)) return { sorte: 'liquidation' };
  if (/cloture|mettant fin|plan de (redressement|continuation|cession|sauvegarde)|arretant le plan|infirm|retract/.test(n)) return { fini: true };
  if (/liquidation judiciaire/.test(n)) return { sorte: 'liquidation' };
  if (/redressement judiciaire/.test(n)) return { sorte: 'redressement' };
  return null;
}
/** Les annonces de procédure deviennent une ligne par entreprise : son état le plus récent. entreprises : siren → { nom, activite, lat, lon, ville }. */
export function annoncesDe(records, entreprises) {
  const M = new Map();
  for (const x of [...records].sort((a, b) => String(a.dateparution).localeCompare(String(b.dateparution)))) {
    const siren = sirens(x.registre).find(s => entreprises.has(s)), j = objet(x.jugement), publie = date(x.dateparution), e = x.typeavis === 'annulation' ? { fini: true } : etape(`${j.famille ?? ''} ${j.nature ?? ''}`);
    if (!siren || !publie || !e || typeof x.id !== 'string') continue;
    if (e.fini) { M.delete(siren); continue; }
    const c = entreprises.get(siren);
    M.set(siren, { ref: 'bodacc:' + x.id, loueur: null, sorte: e.sorte, siren, nom: c.nom, activite: c.activite, ville: c.ville, lat: c.lat, lon: c.lon, publie, jugement: date(j.date), tribunal: txt(x.tribunal, 120), prix: null, url: /^https:\/\/www\.bodacc\.fr\//.test(x.url_complete ?? '') ? x.url_complete : null });
  }
  return [...M.values()];
}
const METIER = /location de bennes|bennes? a (dechets|gravats)|ferraill|(collecte|traitement|tri|transport|valorisation|recyclage|gestion|negoce|elimination)[^.;]{0,40}\bdechets|recuperation (et |, )?[^.;]{0,30}(metaux|materiaux|matieres|produits divers)|centre de tri|dechetterie/;
/** Une vente passée du même métier, ou null. Le nom et le SIREN ne sont pas gardés : seul le prix sert. */
export function cessionDe(x) {
  const a = String(x.activite ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), prix = Number(x.prix_eur), publie = date(x.date), m = METIER.exec(a);
  // Une longue liste d'activités où les déchets arrivent loin derrière n'est pas du même métier.
  if (!m || m.index > 120 || /jardin|menage|precieux|bijou/.test(a) || !(prix > 1000) || !publie || !x.id) return null;
  return { ref: String(x.id), publie, activite: txt(x.activite, 300), ville: txt(x.ville, 80), departement: txt(x.departement, 60), prix, url: /^https:\/\/www\.bodacc\.fr\//.test(x.url_bodacc ?? '') ? x.url_bodacc : null };
}

const remplace = (db, table, L) => { for (const o of L) { const k = Object.keys(o); db.fait(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')}) ON CONFLICT (ref) DO UPDATE SET ${k.slice(1).map(x => `${x}=excluded.${x}`).join(',')}`, ...Object.values(o)); } };
/** Remplace la liste publique. Les ventes suivies par un loueur restent, et celles qu'il a ajoutées ne sont pas touchées. */
export function chargeVentes(db, { annonces, cessions }, t = Date.now()) {
  if (!annonces?.length) throw new Refus('Aucune annonce lisible : la liste reste comme avant.');
  db.transaction(() => {
    // Une même entreprise suivie garde son suivi quand une annonce plus récente remplace l'ancienne.
    for (const a of annonces) {
      const v = db.un('SELECT ref FROM annonces WHERE loueur IS NULL AND siren=? AND ref<>?', a.siren, a.ref);
      if (v && !db.un('SELECT 1 FROM annonces WHERE ref=?', a.ref)) { remplace(db, 'annonces', [{ ...a, maj: t }]); db.fait('UPDATE suiviVentes SET annonce=? WHERE annonce=?', a.ref, v.ref); } else remplace(db, 'annonces', [{ ...a, maj: t }]);
    }
    db.fait('DELETE FROM annonces WHERE loueur IS NULL AND maj<>? AND NOT EXISTS (SELECT 1 FROM suiviVentes s WHERE s.annonce=annonces.ref)', t);
    if (cessions?.length) { db.fait('DELETE FROM cessions'); remplace(db, 'cessions', cessions); }
  });
  return { annonces: annonces.length, cessions: cessions?.length ?? 0 };
}
