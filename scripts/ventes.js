// Charge les exploitations qui peuvent changer de mains, et des prix de ventes passées. Usage : npm run ventes -- 01,38,69 [ventes-passees.csv…]
// Seuls des codes d'activité, des départements et des SIREN d'entreprises sont envoyés aux registres publics.
import { readFileSync } from 'node:fs';
import { ouvreBase } from '../src/base.js';
import { ACTIVITES, annoncesDe, cessionDe, chargeVentes } from '../src/ventes.js';
import { configEnv } from '../src/serveur.js';

const ANNUAIRE = 'https://recherche-entreprises.api.gouv.fr/search', BODACC = 'https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records';
const attends = ms => new Promise(f => setTimeout(f, ms));
async function json(url, params, essais = 4) {
  for (let i = 1; ; i++) {
    let raison;
    try { const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(20e3) }); if (r.ok) return await r.json(); raison = r.status; if (r.status < 500 && r.status !== 429) i = essais; } catch (e) { raison = e.message; }
    if (i >= essais) throw new Error(`${new URL(url).host} ne répond pas : ${raison}`);
    await attends(1000 * 2 ** i);
  }
}
async function entreprises(departements) {
  const M = new Map();
  for (const activite of Object.keys(ACTIVITES)) for (let page = 1, pages = 1; page <= pages; page++) {
    // Une entreprise fermée au registre peut encore avoir une liquidation en cours : on ne filtre pas.
    const r = await json(ANNUAIRE, { activite_principale: activite, departement: departements, per_page: '25', page: String(page) }); pages = Math.min(400, r.total_pages ?? 1);
    for (const e of r.results ?? []) {
      if (e.complements?.est_entrepreneur_individuel || (e.statut_diffusion ?? 'O') !== 'O' || !e.nom_raison_sociale) continue;
      const s = departements.split(',').includes(e.siege?.departement) ? e.siege : e.matching_etablissements?.[0] ?? e.siege, lat = Number(s?.latitude), lon = Number(s?.longitude);
      if (lat && lon) M.set(e.siren, { nom: e.nom_raison_sociale, activite, ville: s.libelle_commune ?? '', lat, lon });
    }
    // L'annuaire accepte 7 demandes par seconde
    await attends(160);
  }
  return M;
}
async function procedures(S) {
  const L = [], depuis = new Date(Date.now() - 730 * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < S.length; i += 40) {
    const where = `familleavis="collective" and dateparution>=date'${depuis}' and (${S.slice(i, i + 40).map(s => `registre="${s}"`).join(' or ')})`;
    for (let offset = 0, total = 1; offset < total && offset < 9900; offset += 100) { const r = await json(BODACC, { where, order_by: 'dateparution', limit: '100', offset: String(offset) }); total = r.total_count ?? 0; L.push(...r.results ?? []); }
  }
  return L;
}
/** Lecture d'un CSV avec guillemets. */
function csv(t) {
  const L = [[]]; let champ = '', dans = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dans) { if (c === '"' && t[i + 1] === '"') { champ += '"'; i++; } else if (c === '"') dans = false; else champ += c; }
    else if (c === '"') dans = true; else if (c === ',') { L.at(-1).push(champ); champ = ''; } else if (c === '\n') { L.at(-1).push(champ.replace(/\r$/, '')); champ = ''; L.push([]); } else champ += c;
  }
  if (champ || L.at(-1).length) L.at(-1).push(champ);
  const [tete, ...R] = L.filter(l => l.length > 1);
  return R.map(l => Object.fromEntries(tete.map((k, i) => [k.replace('\ufeff', ''), l[i]])));
}

const [departements = '', ...fichiers] = process.argv.slice(2);
if (!/^(\d[\dAB]\d?)(,\d[\dAB]\d?)*$/.test(departements)) { console.error('Usage : npm run ventes -- 01,38,69 [ventes-passees.csv…]'); process.exit(1); }
try {
  const cessions = fichiers.flatMap(f => csv(readFileSync(f, 'utf8'))).map(cessionDe).filter(Boolean);
  const E = await entreprises(departements); console.log(`${E.size} entreprises du métier.`);
  const annonces = annoncesDe(await procedures([...E.keys()]), E), db = ouvreBase(configEnv().base);
  try { const r = chargeVentes(db, { annonces, cessions }); console.log(`${r.annonces} annonces et ${r.cessions} prix de vente chargés.`); } finally { db.ferme(); }
} catch (e) { console.error(e.message); process.exitCode = 1; }
