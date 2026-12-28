import { scrypt, randomBytes, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { Refus } from './refus.js';

const scryptAsync = promisify(scrypt);
const derive = (mdp, sel, N) => scryptAsync(mdp.normalize('NFKC'), sel, 32, { N, r: 8, p: 3, maxmem: 256 * N * 8 });
const SESSION = 30 * 864e5, LIEN = 7 * 864e5;
export const empreinte = s => createHash('sha256').update(s).digest('hex');
export const nouveauJeton = () => randomBytes(32).toString('base64url');

// Le coût est gardé avec l'empreinte, pour pouvoir l'augmenter un jour sans bloquer les anciens comptes.
export async function hache(mdp, N = 32768) {
  const sel = randomBytes(16);
  return [N, sel.toString('base64'), (await derive(mdp, sel, N)).toString('base64')].join(':');
}
async function verifie(mdp, stocke) {
  const [N, sel, h] = stocke.split(':');
  return timingSafeEqual(Buffer.from(h, 'base64'), await derive(mdp, Buffer.from(sel, 'base64'), Number(N)));
}

export const courriel = s => {
  const e = String(s ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) throw new Refus('Cette adresse e-mail n’est pas valide.');
  return e;
};
export const texte = (s, quoi, max = 200) => {
  const t = typeof s === 'string' ? s.trim() : '';
  if (!t) throw new Refus(`Indique ${quoi}.`);
  if (t.length > max) throw new Refus(`Le texte est trop long pour ${quoi}.`);
  return t;
};
const motDePasse = s => {
  if (typeof s !== 'string' || s.length < 10) throw new Refus('Choisis un mot de passe d’au moins 10 caractères.');
  if (s.length > 200) throw new Refus('Ce mot de passe est trop long.');
  return s;
};

export function comptes(db, { codeInscription, production, coutMdp }) {
  const leurre = hache(nouveauJeton(), coutMdp);
  const essais = new Map();
  const limite = (cle, max) => {
    const t = Date.now(), e = essais.get(cle);
    if (essais.size > 5000) for (const [k, x] of essais) if (x.fin < t) essais.delete(k);
    if (!e || e.fin < t) essais.set(cle, { n: 1, fin: t + 15 * 60e3 });
    else if (++e.n > max) throw new Refus('Trop d’essais. Recommence dans 15 minutes.', 429);
  };
  const ouvreSession = id => {
    const jeton = nouveauJeton();
    db.fait('DELETE FROM sessions WHERE expire<?', Date.now());
    db.ajoute('sessions', { hash: empreinte(jeton), utilisateur: id, expire: Date.now() + SESSION });
    return jeton;
  };
  const lienValide = jeton => {
    const u = db.un(`SELECT u.*, p.nom AS entreprise FROM liens l JOIN utilisateurs u ON u.id=l.utilisateur LEFT JOIN prestataires p ON p.id=u.prestataire
      WHERE l.hash=? AND l.expire>? AND u.actif=1`, empreinte(String(jeton ?? '')), Date.now());
    if (!u) throw new Refus('Ce lien a expiré ou a déjà servi. Demandes-en un nouveau.', 410);
    return u;
  };

  return {
    /** À appeler avec un compte existant. Remplace les liens précédents. */
    creeLien(id) {
      const jeton = nouveauJeton();
      db.fait('DELETE FROM liens WHERE utilisateur=?', id);
      db.ajoute('liens', { hash: empreinte(jeton), utilisateur: id, expire: Date.now() + LIEN });
      return '/#invitation/' + jeton;
    },
    async inscrit({ entreprise, nom, email, mdp, code }, ip) {
      limite('inscription ' + ip, 10);
      if (codeInscription ? code !== codeInscription : production) throw new Refus('Le code d’inscription n’est pas bon.', 403);
      const e = texte(entreprise, 'le nom de l’entreprise'), n = texte(nom, 'ton nom'), m = courriel(email), h = await hache(motDePasse(mdp), coutMdp);
      return db.transaction(() => {
        if (db.un('SELECT 1 FROM utilisateurs WHERE email=?', m)) throw new Refus('Cette adresse a déjà un compte.');
        const p = randomUUID(), id = randomUUID(), cree = Date.now();
        db.ajoute('prestataires', { id: p, nom: e, cree });
        db.ajoute('utilisateurs', { id, prestataire: p, nom: n, email: m, mdp: h, profils: '["patron"]', cree });
        return ouvreSession(id);
      });
    },
    async connecte({ email, mdp }, ip) {
      const m = String(email ?? '').trim().toLowerCase().slice(0, 200);
      limite('ip ' + ip, 60); limite('compte ' + m + ' ' + ip, 10);
      const u = db.un('SELECT * FROM utilisateurs WHERE email=? AND actif=1', m);
      // Même temps de réponse que le compte existe ou non
      const bon = await verifie(String(mdp ?? '').slice(0, 200), u?.mdp ?? await leurre);
      if (!u?.mdp || !bon) throw new Refus('L’e-mail ou le mot de passe n’est pas bon.', 401);
      essais.delete('compte ' + m + ' ' + ip);
      return ouvreSession(u.id);
    },
    litLien({ jeton }, ip) { limite('lien ' + ip, 60); const u = lienValide(jeton); return { nom: u.nom, email: u.email, entreprise: u.entreprise }; },
    async utiliseLien({ jeton, mdp }, ip) {
      limite('lien ' + ip, 60);
      lienValide(jeton);
      const h = await hache(motDePasse(mdp), coutMdp);
      return db.transaction(() => {
        const u = lienValide(jeton);
        db.change('utilisateurs', u.id, { mdp: h });
        db.fait('DELETE FROM liens WHERE utilisateur=?', u.id);
        db.fait('DELETE FROM sessions WHERE utilisateur=?', u.id);
        return ouvreSession(u.id);
      });
    },
    deconnecte: jeton => db.fait('DELETE FROM sessions WHERE hash=?', empreinte(jeton)),
    utilisateur(jeton) {
      if (!jeton) return null;
      const u = db.un(`SELECT u.id, u.prestataire, u.plateforme, u.client, u.nom, u.email, u.profils, s.chez FROM sessions s JOIN utilisateurs u ON u.id=s.utilisateur
        WHERE s.hash=? AND s.expire>? AND u.actif=1`, empreinte(jeton), Date.now());
      if (!u) return null;
      const { chez, ...qui } = u;
      if (!u.client) return { ...qui, profils: JSON.parse(u.profils) };
      const L = db.tous('SELECT * FROM acces WHERE utilisateur=? AND accepte=1 ORDER BY cree', u.id), a = L.find(x => x.prestataire === chez) ?? L[0];
      return a ? { ...qui, prestataire: a.prestataire, client: a.client, profils: JSON.parse(a.profils) } : null;
    },
    /** Change le prestataire chez qui la personne du client commande, pour cette session seulement. */
    va(jeton, u, prestataire) {
      if (!u.client || !db.un('SELECT 1 FROM acces WHERE utilisateur=? AND prestataire=? AND accepte=1', u.id, String(prestataire))) throw new Refus('Cette entreprise est introuvable.', 404);
      db.fait('UPDATE sessions SET chez=? WHERE hash=?', prestataire, empreinte(jeton));
      return {};
    },
  };
}
