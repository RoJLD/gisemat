import { droitsDe } from './droits.js';
import { MOMENTS, archivesAvant } from './metier.js';
import { voitCommande, executant } from './visible.js';
import { Refus } from './refus.js';

const MAX = 20;
export const creePhotos = db => ({
  /** Le téléphone choisit le numéro : renvoyer la même photo après une coupure n'en crée pas une deuxième. */
  depose(u, p, contenu) {
    const id = p.get('id') ?? '', moment = p.get('moment'), le = Number(p.get('le')), d = droitsDe(u), t = Date.now();
    if (u.role !== 'loueur' || (d.camions < 2 && d.bascule < 2)) throw new Refus('Tu n’as pas le droit d’ajouter une photo.', 403);
    if (!/^[0-9a-f-]{36}$/.test(id) || !MOMENTS.includes(moment)) throw new Refus('Photo illisible.');
    if (contenu.length < 4 || contenu[0] !== 0xff || contenu[1] !== 0xd8 || contenu[2] !== 0xff) throw new Refus('Envoie une photo JPEG.');
    return db.transaction(() => {
      const c = db.un('SELECT id, prestataire, confieA, closLe FROM commandes WHERE id=?', p.get('commande') ?? '');
      if (!c || executant(c) !== u.organisation) throw new Refus('Cette commande est introuvable.', 404);
      if (db.un('SELECT 1 FROM photos WHERE id=?', id)) return {};
      if (c.closLe && c.closLe < archivesAvant(t)) throw new Refus('Cette commande est archivée. Elle ne se modifie plus.', 409);
      if (db.un('SELECT count(*) AS n FROM photos WHERE commande=?', c.id).n >= MAX) throw new Refus(`Cette commande a déjà ${MAX} photos.`);
      db.ajoute('photos', { id, commande: c.id, moment, contenu, par: u.nom, le: Number.isFinite(le) && le > t - 7 * 864e5 && le < t ? Math.round(le) : t });
      return {};
    });
  },
  lit(u, id) {
    const f = db.un('SELECT * FROM photos WHERE id=?', String(id));
    if (!f || !voitCommande(db, u, f.commande)) throw new Refus('Cette photo est introuvable.', 404);
    return { contenu: Buffer.from(f.contenu), mime: 'image/jpeg', nom: 'photo.jpg', montre: true };
  },
});
