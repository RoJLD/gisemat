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
/**
 * Celles à montrer : la plus récente de chaque étape faite. Annuler une pose écarte sa signature. Corriger un numéro
 * de benne mal tapé la garde : la livraison signée a bien eu lieu, et la correction se lit dans les étapes. À compléter avec AND, sur la table commandes nommée c.
 */
export const SIGNATURES = `FROM signatures s JOIN commandes c ON c.id=s.commande WHERE CASE s.moment WHEN 'Pose' THEN c.poseLe ELSE c.enleveLe END IS NOT NULL
  AND s.id=(SELECT max(z.id) FROM signatures z WHERE z.commande=s.commande AND z.moment=s.moment)
  AND NOT (s.moment='Pose' AND EXISTS (SELECT 1 FROM corrections k WHERE k.commande=s.commande AND k.champ='pose' AND k.le>=s.le))`;
export const creeSignatures = db => ({
  /** Ceux qui suivent la commande : le client, son loueur, et le confrère qui fait le travail. */
  lit(u, commande, moment) {
    const c = voitCommande(db, u, commande), s = c && vueDe(u, c).suivi && db.un(`SELECT s.nom, s.moment, s.le, s.traits ${SIGNATURES} AND s.commande=? AND s.moment=?`, c.id, String(moment));
    if (!s) throw new Refus('Cette signature est introuvable.', 404);
    return { ...s, traits: JSON.parse(s.traits), cadre: CADRE, ref: c.ref, adresse: c.adresse };
  },
});
