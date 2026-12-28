import { randomUUID } from 'node:crypto';
import { droitsDe } from './droits.js';
import { DOCUMENTS, jourDe } from './metier.js';
import { Refus } from './refus.js';

// Le contenu décide du type, pas le nom du fichier.
const genre = b => (b.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? 'image/jpeg' : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png' : null);

export function creeDocuments(db) {
  const journal = (prestataire, par, quoi, detail) => { const t = Date.now(); db.ajoute('journal', { organisation: prestataire, par, quoi, detail, le: t, recu: t }); };
  const droit = (u, n = 3) => { if (u.role !== 'loueur' || droitsDe(u).equipe < n) throw new Refus('Seul le patron gère les documents de l’entreprise.', 403); };
  return {
    droit,
    depose(u, p, contenu) {
      droit(u);
      const type = p.get('type'), expire = p.get('expire') ?? '', mime = genre(contenu), nom = (p.get('nom') ?? '').replace(/[\p{Cc}/\\]/gu, '').trim().slice(0, 120) || 'document';
      if (!Object.hasOwn(DOCUMENTS, type)) throw new Refus('Choisis le document.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(expire) || !Date.parse(expire)) throw new Refus('Indique sa date de fin de validité.');
      if (expire < jourDe(Date.now())) throw new Refus('Ce document n’est plus valable.');
      if (!mime) throw new Refus('Envoie un PDF, un JPEG ou un PNG.');
      db.transaction(() => {
        // Un nouveau dépôt remplace celui qui attend encore. Les documents déjà validés restent.
        db.fait("DELETE FROM documents WHERE prestataire=? AND type=? AND statut<>'valide'", u.organisation, type);
        db.ajoute('documents', { id: randomUUID(), prestataire: u.organisation, type, nom, mime, contenu, expire, par: u.nom, le: Date.now() });
        journal(u.organisation, u.nom, 'Document déposé', DOCUMENTS[type]);
      });
      return {};
    },
    lit(u, id) {
      if (!u.plateforme) droit(u, 1);
      const f = db.un('SELECT * FROM documents WHERE id=?', String(id));
      if (!f || (!u.plateforme && f.prestataire !== u.organisation)) throw new Refus('Ce document est introuvable.', 404);
      if (u.plateforme) journal(f.prestataire, u.nom, 'Document consulté', DOCUMENTS[f.type]);
      return { ...f, contenu: Buffer.from(f.contenu) };
    },
  };
}
