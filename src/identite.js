import { droitsDe } from './droits.js';
import { sirenValide } from './cibles.js';
import { creeCodeSecret, empreinteCode, texte } from './comptes.js';
import { Refus } from './refus.js';

const VALIDE = 7 * 864e5;
const DEJA = 'Cette entreprise a déjà un compte vérifié. Il ne peut y en avoir deux.';
/**
 * Un loueur ouvre les premiers accès de son client : il peut donc créer un faux « siège ».
 * Avant qu'un compte dirige l'entreprise, la plateforme appelle celle-ci à un numéro public et lui dicte un code.
 * Seule la personne qui a demandé peut s'en servir.
 */
export function identites(db) {
  const org = id => db.un('SELECT siren, verifieLe FROM organisations WHERE id=?', id);
  const libre = siren => { if (db.un('SELECT 1 FROM organisations WHERE siren=? AND verifieLe IS NOT NULL', siren)) throw new Refus(DEJA, 409); };
  const peut = u => u.role === 'chantier' && droitsDe(u).prix >= 1;
  const demandeDe = id => {
    const d = db.un('SELECT * FROM verifications WHERE utilisateur=?', String(id));
    if (!d) throw new Refus('Cette demande est introuvable.', 404);
    return d;
  };
  return {
    peut,
    demande(u, siren, t) {
      if (org(u.organisation).verifieLe) throw new Refus('Ton entreprise est déjà vérifiée.', 409);
      const s = String(siren ?? '').replace(/\s/g, '');
      if (!sirenValide(s)) throw new Refus('Ce SIREN n’est pas valable. Il a 9 chiffres.');
      db.fait('DELETE FROM verifications WHERE utilisateur=?', u.id);
      db.ajoute('verifications', { utilisateur: u.id, organisation: u.organisation, siren: s, le: t });
    },
    /** siren : celui que la plateforme avait sous les yeux en appelant. contact : le numéro public appelé et où il a été trouvé. Remplace le code précédent. */
    code(id, siren, contact, t) {
      const d = demandeDe(id);
      if (d.siren !== String(siren ?? '')) throw new Refus('Le SIREN de cette demande a changé. Ferme cette fenêtre, regarde la nouvelle demande, puis appelle l’entreprise qu’elle indique.', 409);
      const joint = texte(contact, 'le numéro public appelé, et où tu l’as trouvé');
      libre(d.siren);
      const code = creeCodeSecret();
      db.fait("UPDATE verifications SET statut='code', hash=?, expire=?, contact=?, motif=NULL WHERE utilisateur=?", empreinteCode(code), t + VALIDE, joint, d.utilisateur);
      return { code, organisation: d.organisation, siren: d.siren, contact: joint };
    },
    refuse(id, motif) {
      const d = demandeDe(id), m = texte(motif, 'le motif, que la personne verra', 500);
      db.fait("UPDATE verifications SET statut='refuse', hash=NULL, expire=NULL, motif=? WHERE utilisateur=?", m, d.utilisateur);
      return { organisation: d.organisation, motif: m };
    },
    /** Refuse un mauvais code, sans rien changer. Une entreprise déjà vérifiée n'en a plus besoin. */
    controle(u, code, t) {
      if (org(u.organisation).verifieLe) return null;
      const d = db.un("SELECT * FROM verifications WHERE utilisateur=? AND organisation=? AND statut='code'", u.id, u.organisation);
      if (!d || d.expire <= t || d.hash !== empreinteCode(code)) throw new Refus('Ce code n’est pas bon ou a expiré. La plateforme le donne à ton entreprise, par téléphone.', 403);
      libre(d.siren);
      return d;
    },
    prouve(u, code, t) {
      const d = this.controle(u, code, t);
      if (!d) return;
      db.change('organisations', u.organisation, { siren: d.siren, verifieLe: t });
      db.fait('DELETE FROM verifications WHERE organisation=?', u.organisation);
      db.ajoute('journal', { organisation: u.organisation, par: u.nom, quoi: 'Identité vérifiée', detail: d.siren, le: t, recu: t });
    },
    /** Le SIREN vérifié de cette organisation, ou null. */
    sirenVerifie: id => { const o = org(id); return o.verifieLe ? o.siren : null; },
    /** Ce que voit la personne qui demande. */
    etat(u, t) {
      const o = org(u.organisation);
      if (o.verifieLe) return { siren: o.siren, le: o.verifieLe };
      const d = db.un('SELECT siren, statut, motif, le, expire FROM verifications WHERE utilisateur=? AND organisation=?', u.id, u.organisation);
      return { demande: d ? { siren: d.siren, motif: d.motif, le: d.le, statut: d.statut === 'code' && d.expire <= t ? 'attente' : d.statut } : null };
    },
    /** Ce que voit la plateforme. gerant : le loueur qui a ouvert ce compte. */
    liste: t => db.tous(`SELECT v.utilisateur, v.siren, v.statut, v.contact, v.le, v.expire, u.nom, u.email, o.nom AS entreprise, g.nom AS gerant,
        EXISTS (SELECT 1 FROM organisations x WHERE x.siren=v.siren AND x.verifieLe IS NOT NULL) AS deja
      FROM verifications v JOIN utilisateurs u ON u.id=v.utilisateur AND u.actif=1 JOIN organisations o ON o.id=v.organisation LEFT JOIN organisations g ON g.id=o.gerant
      WHERE v.statut<>'refuse' ORDER BY v.le`).map(({ expire, ...v }) => ({ ...v, deja: !!v.deja, statut: v.statut === 'code' && expire <= t ? 'attente' : v.statut })),
  };
}
