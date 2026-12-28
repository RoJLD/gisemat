import { executant } from './visible.js';
import { Refus } from './refus.js';

const J = 864e5, PAR_JOUR = 3;
/** Un signalement attend une réponse tant que la benne est posée sur ce chantier. Sans commande, il s'éteint après une semaine. */
const ACTIF = "s.etat='ouvert' AND CASE WHEN s.commande IS NULL THEN s.le>? ELSE EXISTS (SELECT 1 FROM commandes c WHERE c.id=s.commande AND c.statut='posee') END";

/**
 * Une personne sans compte a scanné l'étiquette et dit que la benne est pleine. Rien n'est enlevé pour autant : le loueur ou son client décide.
 * La réponse est la même que la benne soit sur un chantier ou au dépôt : l'étiquette est à la vue de tous.
 */
export function creeSignalements(db, limite) {
  return {
    recoit({ jeton, nom, note }, ip, t = Date.now()) {
      limite('benne ' + ip, 20);
      const b = typeof jeton === 'string' && /^[0-9a-f]{24}$/.test(jeton) && db.un("SELECT * FROM bennes WHERE jeton=? AND etat<>'retiree'", jeton);
      if (!b) throw new Refus('Cette étiquette n’est plus valable. Appelle le loueur de la benne.', 404);
      // Les caractères invisibles peuvent retourner le sens d'un texte ou cacher un mot.
      const court = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, max) : '');
      return db.transaction(() => {
        const c = db.un("SELECT * FROM commandes WHERE benne=? AND statut='posee'", b.id);
        // Deux personnes signalent souvent la même benne : le loueur ne lit qu'une ligne.
        if (db.un(`SELECT 1 FROM signalements s WHERE s.benne=? AND s.commande IS ? AND ${ACTIF}`, b.id, c?.id ?? null, t - 7 * J)) return { num: b.num };
        if (db.un('SELECT count(*) AS n FROM signalements WHERE benne=? AND le>?', b.id, Math.max(t - J, b.jetonLe)).n >= PAR_JOUR) throw new Refus('Cette benne a déjà été signalée plusieurs fois aujourd’hui. Appelle le loueur.', 429);
        db.ajoute('signalements', { benne: b.id, commande: c?.id ?? null, nom: court(nom, 60), note: court(note, 200), le: t });
        if (c) db.ajoute('journal', { organisation: executant(c), commande: c.id, par: 'Étiquette scannée', quoi: 'Benne signalée pleine', detail: '', objet: null, le: t, recu: t });
        return { num: b.num };
      });
    },
    /** Le nom et le mot laissés par un passant ne servent plus une fois la benne reprise. */
    purge: (t = Date.now()) => db.fait('DELETE FROM signalements WHERE le<?', t - 90 * J),
  };
}
/** Le signalement qui attend une réponse sur cette commande. */
export const signaleeDe = (db, c) => (c.statut === 'posee' ? db.un("SELECT nom, note, le FROM signalements WHERE commande=? AND etat='ouvert' ORDER BY id DESC", c.id) ?? null : null);
/** Les bennes signalées pleines alors qu'aucun chantier ne les a. */
export const signaleesAilleurs = (db, org, t) => db.tous(`SELECT s.id, s.nom, s.note, s.le, b.num FROM signalements s JOIN bennes b ON b.id=s.benne WHERE b.prestataire=? AND s.commande IS NULL AND ${ACTIF} ORDER BY s.le DESC`, org, t - 7 * J);
/** Le numéro de la benne posée était faux : le signalement reste avec la benne scannée, et quitte ce chantier. */
export const detacheSignalement = (db, commande) => db.fait("UPDATE signalements SET commande=NULL WHERE commande=? AND etat='ouvert'", commande);
/** etat : 'vu' si l'enlèvement est demandé, 'ecarte' si la benne n'est pas pleine. */
export const ferme = (db, commande, etat, x) => db.fait("UPDATE signalements SET etat=?, par=?, faitLe=? WHERE commande=? AND etat='ouvert'", etat, x.u.nom, x.t, commande).changes;
