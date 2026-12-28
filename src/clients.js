import { droitsDe } from './droits.js';
import { courriel } from './comptes.js';
import { sirenValide } from './cibles.js';
import { Refus } from './refus.js';
import * as m from './metier.js';

/** Ce qu'un prix négocié peut remplacer dans la grille du loueur. La capacité et les automatismes restent les mêmes pour tous. */
export const NEGOCIABLES = [...m.VOLUMES.map(v => 'v' + v), ...Object.keys(m.DECHETS), 'prio', 'passage', 'jours', 'location', 'incGravats', 'supGravats', 'incAutres', 'supAutres'];
const TITRES = { raison: 'Nom légal', siret: 'SIRET', adresse: 'Adresse de facturation', tva: 'Numéro de TVA', contact: 'Contact', tel: 'Téléphone', email: 'E-mail de facturation', delai: 'Délai de paiement',
  ...Object.fromEntries(m.VOLUMES.map(v => ['v' + v, `${v} m³`])), ...m.DECHETS, prio: 'Supplément prioritaire', passage: 'Passage à vide', jours: 'Jours inclus', location: 'Jour en plus', incGravats: 'Tonnes de gravats incluses', supGravats: 'Tonne de gravats en plus', incAutres: 'Tonnes incluses, autres déchets', supAutres: 'Tonne en plus, autres déchets' };
const unite = k => (k === 'delai' || k === 'jours' ? ' jours' : k.startsWith('inc') ? ' t' : ' €');

export const tientClients = u => { const d = droitsDe(u); return u.role === 'loueur' && (d.commandes >= 3 || d.finances >= 3); };
export const voitClients = u => { const d = droitsDe(u); return u.role === 'loueur' && (d.commandes >= 1 || d.finances >= 1); };

const luhn = s => [...s].reverse().reduce((t, c, i) => { const n = Number(c) * (i % 2 ? 2 : 1); return t + (n > 9 ? n - 9 : n); }, 0) % 10 === 0;
/** Les établissements de La Poste suivent leur propre règle : la somme des chiffres est un multiple de 5. */
export const siretValide = s => /^\d{14}$/.test(s) && sirenValide(s.slice(0, 9)) && (luhn(s) || (s.startsWith('356000000') && [...s].reduce((t, c) => t + Number(c), 0) % 5 === 0));
function tvaValide(s, siren) {
  if (!s.startsWith('FR')) return /^[A-Z]{2}[0-9A-Z+*]{2,12}$/.test(s);
  const [, cle, n] = s.match(/^FR([0-9A-Z]{2})(\d{9})$/) ?? [];
  return !!n && sirenValide(n) && (!siren || n === siren) && (!/^\d\d$/.test(cle) || Number(cle) === (12 + 3 * (Number(n) % 97)) % 97);
}

const LIT = {
  siret(v) { const s = v.replace(/[\s.]/g, ''); if (s && !siretValide(s)) throw new Refus('Ce SIRET n’est pas valable. Il a 14 chiffres.'); return s; },
  tva: v => v.replace(/[\s.]/g, '').toUpperCase(),
  email: v => (v ? courriel(v) : ''),
};
const TEXTES = { raison: 200, siret: 30, adresse: 300, tva: 30, contact: 100, tel: 30, email: 200 };

/** Seuls les champs envoyés changent. siren se déduit toujours du SIRET. verifie : le SIREN que la plateforme a vérifié pour ce client, s'il y en a un. */
export function litFacturation(avant, d, verifie) {
  const o = { ...avant };
  for (const [k, max] of Object.entries(TEXTES)) if (d[k] !== undefined) {
    if (typeof d[k] !== 'string' || d[k].trim().length > max) throw new Refus(`Vérifie ce champ : ${TITRES[k]}.`);
    const v = LIT[k] ? LIT[k](d[k].trim()) : d[k].trim();
    if (v) o[k] = v; else delete o[k];
  }
  if (d.delai === null) delete o.delai;
  else if (d.delai !== undefined) { if (!Number.isInteger(d.delai) || d.delai < 0 || d.delai > 60) throw new Refus('Le délai de paiement va de 0 à 60 jours.'); o.delai = d.delai; }
  if (o.siret) o.siren = o.siret.slice(0, 9); else delete o.siren;
  if (verifie && o.siren && o.siren !== verifie) throw new Refus('Ce SIRET n’est pas celui de l’entreprise vérifiée par la plateforme.');
  if (o.tva && !tvaValide(o.tva, o.siren)) throw new Refus('Ce numéro de TVA n’est pas valable, ou ne correspond pas au SIRET.');
  return o;
}

/** null rend la ligne à la grille. grille : celle du loueur, pour vérifier qu'aucune benne ne sort à un prix négatif. */
export function litTarifs(avant, d, grille) {
  const o = { ...avant };
  for (const [k, v] of Object.entries(d)) {
    if (!NEGOCIABLES.includes(k)) throw new Refus('Ce prix ne se négocie pas par client.');
    if (v === null) { delete o[k]; continue; }
    if (!m.reglageValide(k, v)) throw new Refus(`Vérifie ce prix : ${TITRES[k]}.`);
    o[k] = v;
  }
  const r = { ...grille, ...o };
  for (const vol of m.VOLUMES) for (const dechet of Object.keys(m.DECHETS)) if (m.prixCommande(r, { vol, dechet }) < 0) throw new Refus(`Avec ces prix, une benne de ${vol} m³ (${m.DECHETS[dechet].toLowerCase()}) coûterait moins de 0 €.`);
  return o;
}

/** Ce qui a changé, avec l'ancienne valeur. vide : ce qu'on lit quand il n'y a rien. */
export const differences = (avant, apres, vide) => Object.keys(TITRES).filter(k => (avant[k] ?? null) !== (apres[k] ?? null)).map(k => {
  const dit = v => (v === undefined ? vide : typeof v === 'number' ? v.toLocaleString('fr-FR') + unite(k) : v);
  return `${TITRES[k]} : ${dit(apres[k])}, avant ${dit(avant[k])}`;
}).join('. ');
