import { voitCommande, vueDe } from './visible.js';
import { texte } from './comptes.js';
import { Refus } from './refus.js';

/** Le cadre où l'on signe. Une signature est une liste de traits, chacun une suite x, y, x, y… dans ce cadre. */
export const CADRE = { l: 600, h: 260 };
const TRAITS = 200, POINTS = 4000;
const trait = t => Array.isArray(t) && t.length >= 2 && t.length % 2 === 0 && t.every((n, i) => Number.isInteger(n) && n >= 0 && n <= (i % 2 ? CADRE.h : CADRE.l));

/** Vérifie ce qu'envoie le téléphone. undefined : personne n'a signé. */
export function litSignature(s) {
  if (s === undefined || s === null) return undefined;
  const nom = texte(s.nom, 'le nom de la personne qui signe', 100), T = s.traits;
  if (!Array.isArray(T) || T.length > TRAITS || !T.every(trait)) throw new Refus('Signature illisible.');
  const points = T.reduce((n, t) => n + t.length / 2, 0);
  if (points < 5) throw new Refus('Fais signer dans le cadre.');
  if (points > POINTS) throw new Refus('Cette signature est trop longue. Recommence.');
  return { nom, traits: JSON.stringify(T) };
}
export const creeSignatures = db => ({
  /** Ceux qui suivent la commande : le client, son loueur, et le confrère qui fait le travail. */
  lit(u, commande, moment) {
    const c = voitCommande(db, u, commande), s = c && vueDe(u, c).suivi && db.un('SELECT nom, moment, le, traits FROM signatures WHERE commande=? AND moment=?', c.id, String(moment));
    if (!s) throw new Refus('Cette signature est introuvable.', 404);
    return { ...s, traits: JSON.parse(s.traits), cadre: CADRE, ref: c.ref, adresse: c.adresse };
  },
});
