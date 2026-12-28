import { droitsDe } from './droits.js';
import { situe, secteur, lieu, distance as km } from './lieux.js';
import { accord, ecarte } from './oppositions.js';
import { jourDe, ecart } from './metier.js';
import { Refus } from './refus.js';

// Des chantiers à démarcher autour du loueur, tirés des permis et des marchés publics. L'appli trouve et classe, elle ne contacte personne.
export const TYPES = { demolition: 'Démolition', locaux: 'Construction de locaux', logements: 'Construction de logements', marcheDemolition: 'Marché public de démolition', marcheGrosOeuvre: 'Marché public de gros œuvre' };
// Un permis nomme le maître d'ouvrage. Un marché public nomme l'entreprise retenue pour les travaux.
const MARCHES = ['marcheDemolition', 'marcheGrosOeuvre'], marche = type => MARCHES.includes(type);
export const RAYONS = [10, 20, 30, 50, 100];
const ZONE = { rayon: 30, types: Object.keys(TYPES) };
const SORTES = { demolition: 'demolition', premises: 'locaux', housing: 'logements' }, SORTES_MARCHES = { demolition: 'marcheDemolition', shell: 'marcheGrosOeuvre' };
const VUES = ['contacter', 'contactees', 'ecartees'];

/** Le même droit pour lire et pour agir : suivre des chantiers, chez un loueur. */
export const suitPistes = u => u.role === 'loueur' && droitsDe(u).commandes >= 2;

export const zoneDe = (db, loueur) => { const z = db.un('SELECT rayon, types FROM zones WHERE loueur=?', loueur); return z ? { rayon: z.rayon, types: JSON.parse(z.types) } : ZONE; };

/** Chaque règle vérifiée donne des points et une raison, montrée telle quelle au loueur. */
export function rang(c, distance, jour) {
  const age = ecart(c.commence ?? c.accorde, jour), grand = c.type === 'locaux' ? c.taille >= 5000 : c.type === 'logements' && c.taille >= 50;
  const R = [
    ['demolition', 'marcheDemolition'].includes(c.type) && [35, 'une démolition sort beaucoup de gravats'],
    marche(c.type) && [15, 'c’est l’entreprise retenue pour les travaux'],
    grand && [20, 'c’est un grand chantier'],
    c.commence && age <= 90 && [25, 'il a commencé il y a moins de 3 mois'],
    !c.commence && age <= 90 && [20, marche(c.type) ? 'le marché a été attribué il y a moins de 3 mois' : 'le permis a moins de 3 mois'],
    !c.commence && age > 90 && age <= 180 && [10, marche(c.type) ? 'le marché a été attribué il y a moins de 6 mois' : 'le permis a moins de 6 mois'],
    distance <= 10 ? [20, 'il est à moins de 10 km'] : distance <= 25 && [10, 'il est à moins de 25 km'],
  ].filter(Boolean);
  return { points: R.reduce((n, r) => n + r[0], 0), raisons: R.map(r => r[1]) };
}

/** Ce que ce loueur voit de l'écran « Pistes ». Rien n'y vient d'un autre loueur. */
export function pistes(db, u, { vue, n } = {}, t = Date.now()) {
  if (!suitPistes(u)) throw new Refus('Tu n’as pas le droit de voir les pistes.', 403);
  const org = u.organisation, zone = zoneDe(db, org), { depot } = db.un('SELECT depot FROM organisations WHERE id=?', org), ou = depot && lieu(db, depot), jour = jourDe(t);
  const v = VUES.includes(vue) ? vue : VUES[0], max = Math.min(500, Math.max(30, Number(n) || 30));
  const total = db.un('SELECT count(*) AS n FROM chantiers').n, maj = db.un("SELECT max(CASE WHEN type LIKE 'marche%' THEN NULL ELSE maj END) AS permis, max(CASE WHEN type LIKE 'marche%' THEN maj END) AS marches FROM chantiers");
  const refus = db.tous('SELECT siren, nom, le FROM refus WHERE loueur=? ORDER BY le DESC', org);
  const montre = c => { const d = ou && km(ou, c), { points, raisons } = rang(c, d ?? Infinity, jour), { oppose, ...x } = c; return { ...x, accord: accord(oppose), distance: d === null || d === undefined ? null : Math.round(d), points, raisons }; };
  const SUIVI = `SELECT c.*, s.statut, s.note, s.le, o.oppose FROM pistes s JOIN chantiers c ON c.ref=s.chantier LEFT JOIN oppositions o ON o.siren=c.siren WHERE s.loueur=? AND s.statut=?`;
  const suivis = statut => db.tous(SUIVI + ' ORDER BY s.le DESC', org, statut).map(montre);
  // Un carré autour du dépôt d'abord, le cercle exact ensuite.
  const dLat = zone.rayon / 111, dLon = ou ? dLat / Math.cos(ou.lat * Math.PI / 180) : 0;
  const aContacter = ou ? db.tous(`SELECT c.*, o.oppose FROM chantiers c LEFT JOIN oppositions o ON o.siren=c.siren WHERE o.oppose IS NOT 1 AND c.lat BETWEEN ? AND ? AND c.lon BETWEEN ? AND ?
      AND NOT EXISTS (SELECT 1 FROM pistes s WHERE s.loueur=? AND s.chantier=c.ref) AND NOT EXISTS (SELECT 1 FROM refus r WHERE r.loueur=? AND r.siren=c.siren)`,
  ou.lat - dLat, ou.lat + dLat, ou.lon - dLon, ou.lon + dLon, org, org)
    .filter(c => zone.types.includes(c.type) && km(ou, c) <= zone.rayon).map(montre).sort((a, b) => b.points - a.points || a.distance - b.distance || a.ref.localeCompare(b.ref)) : [];
  const contactees = suivis('contactee'), sansInteret = suivis('sans_interet'), L = { contacter: aContacter, contactees, ecartees: sansInteret }[v];
  return {
    vue: v, zone, types: TYPES, rayons: RAYONS, depot: depot ? { adresse: depot, trouve: !!ou } : null, maj, total,
    nombres: { contacter: aContacter.length, contactees: contactees.length, ecartees: sansInteret.length + refus.length },
    pistes: L.slice(0, max), reste: Math.max(0, L.length - max), refus: v === 'ecartees' ? refus : [],
  };
}

// Le fichier d'origine a parfois des accents lus deux fois : « Ã\x89 » pour « É ».
const accents = s => { const t = String(s ?? '').trim(); if (!/[ÃÂ]/.test(t) || /[^\0-\xff]/.test(t)) return t; const r = Buffer.from(t, 'latin1').toString('utf8'); return r.includes('\ufffd') ? t : r; };
const date = s => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && Date.parse(s) ? s : null);

/** Une ligne de la liste publique devient un chantier, ou null si elle est inutilisable. On ne garde que ce qui sert à l'écran. */
function chantier(x, maj) {
  if (x.source_family === 'waste.contract') return attribue(x, maj);
  const type = Object.hasOwn(SORTES, x.kind) && SORTES[x.kind], accorde = date(x.granted), cp = String(x.postcode ?? ''), ville = accents(x.town), nom = accents(x.owner);
  if (!type || !accorde || !/^\d{9}$/.test(x.siren ?? '') || !nom || typeof x.entity_id !== 'string') return null;
  const ou = situe(`${cp} ${ville}`);
  return ou && { ref: x.entity_id, type, siren: x.siren, nom, adresse: accents(x.address), cp, ville: ou.ville, lat: ou.lat, lon: ou.lon, accorde, commence: date(x.begun), taille: Number.isFinite(x.size) ? x.size : null, maj, objet: null, mois: null };
}

/** Un marché public attribué. Sans code postal, il n'a pas de distance : on le laisse de côté. */
function attribue(x, maj) {
  const type = Object.hasOwn(SORTES_MARCHES, x.kind) && SORTES_MARCHES[x.kind], accorde = date(x.notified), nom = String(x.name ?? '').trim(), objet = String(x.title ?? '').replace(/\s+/g, ' ').trim();
  if (!type || !accorde || !/^\d{9}$/.test(x.siren ?? '') || !nom || typeof x.entity_id !== 'string' || !/^\d{5}$/.test(x.postcode ?? '')) return null;
  const ou = secteur(x.postcode, objet);
  return ou && { ref: x.entity_id, type, siren: x.siren, nom, adresse: '', cp: x.postcode, ville: ou.ville ?? `secteur ${x.postcode}`, lat: ou.lat, lon: ou.lon, accorde, commence: null, taille: null, maj, objet: objet.length > 200 ? objet.slice(0, 199) + '…' : objet || null, mois: Number.isInteger(x.months) && x.months > 0 ? x.months : null };
}

/** Remplace la liste par la nouvelle, les permis et les marchés chacun de leur côté. Les chantiers qu'un loueur suit restent, même s'ils ont quitté la liste. */
export function chargeChantiers(db, records, t = Date.now()) {
  if (!Array.isArray(records)) throw new Refus('Ce fichier n’est pas une liste de chantiers.');
  const L = records.map(x => chantier(x ?? {}, t)).filter(Boolean);
  if (!L.length) throw new Refus('Aucun chantier lisible dans ce fichier : la liste reste comme avant.');
  db.transaction(() => {
    for (const c of L) {
      const k = Object.keys(c);
      db.fait(`INSERT INTO chantiers (${k.join(',')}) VALUES (${k.map(() => '?').join(',')}) ON CONFLICT (ref) DO UPDATE SET ${k.slice(1).map(x => `${x}=excluded.${x}`).join(',')}`, ...Object.values(c));
    }
    // La liste des marchés dit déjà quelles entreprises refusent le démarchage, et quand on l'a lu.
    for (const x of records) if (x?.source_family === 'waste.contract' && typeof x.no_prospecting === 'boolean' && /^\d{9}$/.test(x.siren ?? '') && Date.parse(x.company_read))
      db.fait('INSERT INTO oppositions VALUES (?,?,?) ON CONFLICT (siren) DO UPDATE SET oppose=excluded.oppose, verifie=excluded.verifie WHERE excluded.verifie>oppositions.verifie', x.siren, x.no_prospecting ? 1 : 0, Date.parse(x.company_read));
    ecarte(db);
    for (const m of new Set(L.map(c => marche(c.type)))) db.fait(`DELETE FROM chantiers WHERE maj<>? AND type ${m ? '' : 'NOT '}LIKE 'marche%' AND NOT EXISTS (SELECT 1 FROM pistes s WHERE s.chantier=chantiers.ref)`, t);
  });
  return { charges: L.length, ignores: records.length - L.length };
}
