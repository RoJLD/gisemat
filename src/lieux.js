import { readFileSync } from 'node:fs';

// Une adresse est placée au centre de sa commune. Rien n'est envoyé à un service extérieur.
const norme = t => String(t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte').trim();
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
