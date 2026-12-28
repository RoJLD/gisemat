import { droitsDe } from './droits.js';

/** Qui fait le travail : le confrère si la commande lui est confiée, sinon le loueur du client. */
export const executant = c => c.confieA ?? c.prestataire;
export const COMMANDE = 'SELECT c.*, k.organisation AS chantier, b.num FROM commandes c JOIN clients k ON k.id=c.client LEFT JOIN bennes b ON b.id=c.benne';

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
  const suivi = tout || (ici && d.camions >= 1 && ['acceptee', 'pleine'].includes(c.statut)), pesee = tout || (ici && d.bascule >= 1 && ['enlevee', 'terminee'].includes(c.statut));
  return suivi || pesee ? { suivi, pesee } : null;
}
export function voitCommande(db, u, id) {
  const c = db.un(COMMANDE + ' WHERE c.id=?', String(id));
  return c && vueDe(u, c) ? c : null;
}

/** Ce qu'une personne peut faire sur la place de marché : 0 rien, 1 voir, 2 publier et réserver. Un chantier n'y a pas accès. */
export const droitMarche = (u, objet, d = droitsDe(u)) => (['loueur', 'recyclerie'].includes(u.role) && objet === 'matiere' ? Math.min(2, d.matiere) : 0);
/**
 * Une annonce : son auteur et celui qui l'a réservée la voient toujours. Les autres seulement tant qu'elle est ouverte,
 * et si elle leur est destinée. confrere : l'auteur a choisi cette organisation comme confrère. l.suspendu vient de l'organisation de l'auteur.
 */
export function voitLot(u, l, confrere, d = droitsDe(u)) {
  if (!droitMarche(u, l.objet, d)) return false;
  if ([l.organisation, l.preneur].includes(u.organisation)) return true;
  return l.statut === 'ouvert' && !l.suspendu && (l.portee === 'tous' || confrere);
}
