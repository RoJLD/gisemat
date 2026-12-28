import { empreinte, nouveauJeton } from './comptes.js';
import { droitsDe } from './droits.js';
import { Refus } from './refus.js';

const FRAIS = 10e3;
/** Poids envoyé en continu par un boîtier relié à l'indicateur de la bascule, quelle que soit sa marque. */
export function creeBascule(db) {
  const dernier = prestataire => db.un('SELECT kg, stable, recu FROM bascules WHERE prestataire=?', prestataire);
  return {
    cree(prestataire) {
      const cle = nouveauJeton();
      db.fait('INSERT INTO bascules (prestataire, hash) VALUES (?,?) ON CONFLICT (prestataire) DO UPDATE SET hash=excluded.hash, kg=NULL, stable=0, recu=NULL', prestataire, empreinte(cle));
      return cle;
    },
    recoit(autorisation, { kg, stable }) {
      const b = db.un('SELECT prestataire FROM bascules WHERE hash=?', empreinte(String(autorisation ?? '').replace(/^Bearer /, '')));
      if (!b) throw new Refus('Clé de bascule inconnue.', 401);
      if (!Number.isInteger(kg) || kg < 0 || kg > 60000 || typeof stable !== 'boolean') throw new Refus('Envoie un poids entier en kg, entre 0 et 60000, et stable à true ou false.');
      db.fait('UPDATE bascules SET kg=?, stable=?, recu=? WHERE prestataire=?', kg, stable ? 1 : 0, Date.now(), b.prestataire);
      return {};
    },
    montre(u) {
      if (droitsDe(u).bascule < 2) throw new Refus('Tu n’as pas le droit de voir la bascule.', 403);
      const b = dernier(u.organisation);
      return b?.recu && Date.now() - b.recu < FRAIS ? { kg: b.kg, stable: !!b.stable } : { kg: null, stable: false };
    },
    lit(prestataire) {
      const b = dernier(prestataire);
      if (!b?.recu || Date.now() - b.recu > FRAIS) throw new Refus('La bascule n’envoie plus de poids. Tape-le à la main.', 409);
      if (!b.stable) throw new Refus('Le poids bouge encore. Attends qu’il se stabilise.', 409);
      return b.kg;
    },
  };
}
