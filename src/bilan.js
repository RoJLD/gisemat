import { DECHETS, jourDe } from './metier.js';
import { COMMANDE, executant } from './visible.js';
import { FINALS } from './exutoires.js';
import { partage } from './depot.js';
import { typesDe } from './registre.js';
import { Refus } from './refus.js';

/** Ce que sont devenus les déchets d'un client. Une benne vidée dans un site suit ce que ce site a déclaré. Une benne vidée au dépôt suit la règle de depot.js. */
export function bilan(db, u, { periode, chantier, client }) {
  if (!Object.keys(typesDe(u)).length) throw new Refus('Tu n’as pas accès au bilan des déchets.', 403);
  if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(periode ?? '')) throw new Refus('Choisis une période.');
  const loueur = u.role === 'loueur', an = Number(periode.slice(0, 4)), du = Date.UTC(an, 0, 1) - 864e5, au = Date.UTC(an + 1, 0, 1) + 864e5;
  // Chez le loueur : ses propres clients, jamais ceux d'un confrère.
  const clients = loueur ? db.tous('SELECT id, nom FROM clients WHERE prestataire=? ORDER BY nom COLLATE NOCASE', u.organisation) : null, choisi = loueur ? clients.find(k => k.id === client) ?? clients[0] : null;
  const toutes = loueur && !choisi ? [] : db.tous(`${COMMANDE} WHERE ${loueur ? 'c.client' : 'k.organisation'}=? AND c.statut='terminee' AND c.net>0 AND c.peseLe>=? AND c.peseLe<?`, loueur ? choisi.id : u.organisation, du, au).filter(c => jourDe(c.peseLe).startsWith(periode));
  const chantiers = [...new Set(toutes.map(c => c.adresse))].sort((a, b) => a.localeCompare(b, 'fr')), ici = chantiers.includes(chantier) ? chantier : '';
  const L = toutes.filter(c => !ici || c.adresse === ici), depots = new Map(), cles = [...Object.keys(FINALS), 'inconnu', 'depot'];
  const depot = org => depots.get(org) ?? depots.set(org, partage(db, org)).get(org);
  const parts = c => (c.exutoire ? { [Object.hasOwn(FINALS, c.traitementFinal ?? '') ? c.traitementFinal : 'inconnu']: c.net } : depot(executant(c)).get(c.id));
  // calcul : la part du total qui passe par un dépôt. Elle est répartie par une règle, pas suivie.
  const vide = () => Object.fromEntries(cles.map(k => [k, 0]));
  const compte = L => { const r = { bennes: L.length, kg: 0, ...vide(), calcul: { kg: 0, ...vide() } }; for (const c of L) { r.kg += c.net; if (!c.exutoire) r.calcul.kg += c.net; for (const [k, n] of Object.entries(parts(c))) { r[k] += n; if (!c.exutoire) r.calcul[k] += n; } } return r; };
  return {
    periode, chantier: ici, chantiers, ...(loueur ? { clients, client: choisi?.id ?? '' } : {}), total: compte(L), finals: FINALS,
    lignes: Object.keys(DECHETS).flatMap(k => { const D = L.filter(c => c.constate === k); return D.length ? [{ dechet: k, ...compte(D) }] : []; }),
  };
}
