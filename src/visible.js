import { droitsDe } from './droits.js';

/**
 * Ce que la personne voit d'une commande : null si rien, sinon le suivi et la pesée, chacun oui ou non.
 * C'est la seule règle de visibilité : l'état, les photos et le support passent par elle.
 */
export function vueDe(u, c, d = droitsDe(u)) {
  if (u.plateforme || c.prestataire !== u.prestataire) return null;
  if (u.client) return c.client === u.client && (d.prix || c.auteur === u.id) ? { suivi: true, pesee: true } : null;
  const tout = d.commandes >= 1 || d.parc >= 1 || d.finances >= 1;
  const suivi = tout || (d.camions >= 1 && ['acceptee', 'pleine'].includes(c.statut)), pesee = tout || (d.bascule >= 1 && ['enlevee', 'terminee'].includes(c.statut));
  return suivi || pesee ? { suivi, pesee } : null;
}
export function voitCommande(db, u, id) {
  const c = db.un('SELECT * FROM commandes WHERE id=?', String(id));
  return c && vueDe(u, c) ? c : null;
}
