import { droitsDe } from './droits.js';

/** Qui fait le travail : le confrère si la commande lui est confiée, sinon le loueur du client. */
export const executant = c => c.confieA ?? c.prestataire;
export const COMMANDE = 'SELECT c.*, k.organisation AS chantier, b.num, e.nom AS exutoireNom FROM commandes c JOIN clients k ON k.id=c.client LEFT JOIN bennes b ON b.id=c.benne LEFT JOIN exutoires e ON e.id=c.exutoire';

/**
 * Ce que la personne voit d'une commande : null si rien, sinon le suivi et la pesée, chacun oui ou non.
 * c.chantier est l'organisation du client : lis la commande avec COMMANDE.
 * C'est la seule règle de visibilité : l'état, les photos et le support passent par elle.
 */
export function vueDe(u, c, d = droitsDe(u)) {
  if (u.role === 'chantier') return c.chantier === u.organisation && (d.prix || c.auteur === u.id) ? { suivi: true, pesee: true } : null;
  if (u.role !== 'loueur' || ![c.prestataire, c.confieA].includes(u.organisation)) return null;
  // Une commande confiée reste suivie au bureau du premier loueur, mais ni par ses chauffeurs ni à sa bascule.
  const ici = executant(c) === u.organisation;
  const tout = d.commandes >= 1 || d.parc >= 1 || d.finances >= 1;
  const suivi = tout || (ici && d.camions >= 1 && ['acceptee', 'pleine', 'enlevee'].includes(c.statut)), pesee = tout || (ici && d.bascule >= 1 && ['enlevee', 'terminee'].includes(c.statut));
  return suivi || pesee ? { suivi, pesee } : null;
}
export function voitCommande(db, u, id) {
  const c = db.un(COMMANDE + ' WHERE c.id=?', String(id));
  return c && vueDe(u, c) ? c : null;
}
