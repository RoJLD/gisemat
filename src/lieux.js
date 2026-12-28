import { readFileSync } from 'node:fs';

// Une adresse est placée au centre de sa commune. Rien n'est envoyé à un service extérieur.
export const norme = t => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').trim();
let parCode;
const memoire = new Map();
function charge() {
  parCode = new Map();
  for (const [nom, codes, lon, lat, pop] of JSON.parse(readFileSync(new URL('../data/communes.json', import.meta.url)))) {
    // « Lyon 3e Arrondissement » et « Lyon » ont le même code : le nom écrit dans l'adresse ne départage pas, le nombre de codes si.
    const x = { nom, cle: norme(nom.replace(/ \d+er? Arrondissement$/, '')), nb: codes.length, lat, lon, pop };
    for (const c of codes) parCode.has(c) ? parCode.get(c).push(x) : parCode.set(c, [x]);
  }
}
export function situe(adresse) {
  if (memoire.has(adresse)) return memoire.get(adresse);
  if (!parCode) charge();
  const n = ` ${norme(adresse)} `, L = (adresse.match(/\b\d{5}\b/g) ?? []).flatMap(c => parCode.get(c) ?? []), M = L.filter(x => n.includes(` ${x.cle} `));
  const x = (M.length ? M : L).sort((a, b) => a.nb - b.nb || b.pop - a.pop)[0], r = x ? { ville: x.nom, lat: x.lat, lon: x.lon } : null;
  if (memoire.size > 20000) memoire.clear();
  memoire.set(adresse, r);
  return r;
}

/** La commune d'un code postal, seulement si elle est sûre : la seule de ce code, ou nommée dans le texte. Sinon son nom est null et la position approchée. */
export function secteur(cp, texte) {
  if (!parCode) charge();
  const x = situe(`${cp} ${texte}`);
  return x && ((parCode.get(cp)?.length ?? 0) === 1 || ` ${norme(texte)} `.includes(` ${norme(x.ville)} `) ? x : { ...x, ville: null });
}

/** Kilomètres à vol d'oiseau. */
export const distance = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
export const exacte = (db, adresse) => db.un('SELECT lat, lon FROM adresses WHERE adresse=? AND lat IS NOT NULL', adresse) ?? null;
/** L'adresse exacte si elle est connue, sinon le centre de la commune. */
export function lieu(db, adresse) {
  const c = situe(adresse), x = exacte(db, adresse);
  return x ? { ville: c?.ville ?? '', ...x, source: 'adresse' } : c && { ...c, source: 'commune' };
}

export const GEOCODEUR = 'https://data.geopf.fr/geocodage/search';
/** Cherche une seule fois chaque adresse, dans la Base Adresse Nationale. Seul le texte de l'adresse est envoyé. */
export function geocodeur(db, { url, requete = fetch }) {
  let enCours = false;
  return async function cherche() {
    if (!url || enCours) return;
    enCours = true;
    try {
      const L = db.tous(`SELECT adresse FROM (SELECT adresse FROM commandes WHERE statut IN ('attente','proposee','acceptee','posee','pleine') UNION SELECT depot FROM organisations WHERE depot IS NOT NULL)
        WHERE adresse NOT IN (SELECT adresse FROM adresses) LIMIT 20`);
      for (const { adresse } of L) {
        const r = await requete(`${url}?${new URLSearchParams({ q: adresse.slice(0, 200), limit: '1' })}`, { signal: AbortSignal.timeout(10e3) });
        // Une panne ou une limite de débit : on réessaie à la minute suivante.
        if (r.status >= 500 || r.status === 429) return;
        const f = r.ok ? (await r.json()).features?.[0] : null, [lon, lat] = f?.geometry?.coordinates ?? [], c = situe(adresse);
        const bon = f?.properties?.type === 'housenumber' && f.properties.score >= 0.7 && Number.isFinite(lat) && Number.isFinite(lon) && (!c || distance(c, { lat, lon }) < 30);
        db.fait('INSERT OR REPLACE INTO adresses VALUES (?,?,?)', adresse, bon ? lat : null, bon ? lon : null);
      }
    } catch (e) { console.error('Adresses', e.message); } finally { enCours = false; }
  };
}
