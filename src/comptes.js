import { scrypt, randomBytes, randomInt, timingSafeEqual, createHash, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import { Refus } from './refus.js';
import { ROLES, droitsDe } from './droits.js';

const scryptAsync = promisify(scrypt);
const derive = (mdp, sel, N) => scryptAsync(mdp.normalize('NFKC'), sel, 32, { N, r: 8, p: 3, maxmem: 256 * N * 8 });
const SESSION = 30 * 864e5, LIEN = 7 * 864e5;
export const empreinte = s => createHash('sha256').update(s).digest('hex');
// Sans les lettres et chiffres qui se confondent : ce code se dicte au téléphone.
const LETTRES = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const creeCodeSecret = () => { const c = Array.from({ length: 10 }, () => LETTRES[randomInt(LETTRES.length)]).join(''); return c.slice(0, 5) + '-' + c.slice(5); };
/** Tolère les minuscules, les espaces et l'absence de tiret. */
export const empreinteCode = code => empreinte(String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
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

/** Une ligne par personne et par rôle tenu : son premier rôle, puis les autres. */
export const MEMBRES = `(SELECT id, organisation, role, nom, email, mdp, profils, actif, 1 AS premier FROM utilisateurs WHERE role IS NOT NULL
  UNION ALL SELECT u.id, u.organisation, k.role, u.nom, u.email, u.mdp, k.profils, u.actif, 0 FROM casquettes k JOIN utilisateurs u ON u.id=k.utilisateur)`;

export function comptes(db, { codeInscription, production, coutMdp }, identite) {
  const leurre = hache(nouveauJeton(), coutMdp);
  const essais = new Map();
  const limite = (cle, max) => {
    const t = Date.now(), e = essais.get(cle);
    if (essais.size > 5000) for (const [k, x] of essais) if (x.fin < t) essais.delete(k);
    if (!e || e.fin < t) essais.set(cle, { n: 1, fin: t + 15 * 60e3 });
    else if (++e.n > max) throw new Refus('Trop d’essais. Recommence dans 15 minutes.', 429);
  };
  const verifieCode = code => { if (codeInscription ? code !== codeInscription : production) throw new Refus('Le code d’inscription n’est pas bon.', 403); };
  const ouvreSession = (id, role = null) => {
    const jeton = nouveauJeton();
    db.fait('DELETE FROM sessions WHERE expire<?', Date.now());
    db.ajoute('sessions', { hash: empreinte(jeton), utilisateur: id, expire: Date.now() + SESSION, role });
    return jeton;
  };
  const lienValide = jeton => {
    const u = db.un(`SELECT u.*, o.nom AS entreprise FROM liens l JOIN utilisateurs u ON u.id=l.utilisateur LEFT JOIN organisations o ON o.id=u.organisation
      WHERE l.hash=? AND l.expire>? AND u.actif=1`, empreinte(String(jeton ?? '')), Date.now());
    if (!u) throw new Refus('Ce lien a expiré ou a déjà servi. Demandes-en un nouveau.', 410);
    return u;
  };

  return {
    limite,
    /** À appeler avec un compte existant. Remplace les liens précédents. */
    creeLien(id) {
      const jeton = nouveauJeton();
      db.fait('DELETE FROM liens WHERE utilisateur=?', id);
      db.ajoute('liens', { hash: empreinte(jeton), utilisateur: id, expire: Date.now() + LIEN });
      return '/#invitation/' + jeton;
    },
    /** Remplace le code précédent. */
    creeCode(organisation) {
      const code = creeCodeSecret();
      db.fait('DELETE FROM codes WHERE organisation=?', organisation);
      db.ajoute('codes', { hash: empreinteCode(code), organisation, expire: Date.now() + LIEN });
      return code;
    },
    /** Renvoie l'organisation qui a donné ce code, si elle a ce rôle. Il ne sert qu'une fois. */
    utiliseCode(code, role) {
      const hash = empreinteCode(code), c = db.un('SELECT c.organisation FROM codes c JOIN roles r ON r.organisation=c.organisation AND r.role=? WHERE c.hash=? AND c.expire>?', role, hash, Date.now());
      if (!c) throw new Refus('Ce code n’est pas bon, a expiré ou a déjà servi. Demandes-en un nouveau.');
      db.fait('DELETE FROM codes WHERE hash=?', hash);
      return c.organisation;
    },
    async inscrit({ entreprise, nom, email, mdp, code, role = 'loueur' }, ip) {
      limite('inscription ' + ip, 10);
      verifieCode(code);
      if (!Object.hasOwn(ROLES, role)) throw new Refus('Choisis ton activité.');
      const e = texte(entreprise, 'le nom de l’entreprise'), n = texte(nom, 'ton nom'), m = courriel(email), h = await hache(motDePasse(mdp), coutMdp);
      return db.transaction(() => {
        if (db.un('SELECT 1 FROM utilisateurs WHERE email=?', m)) throw new Refus('Cette adresse a déjà un compte. Si c’est le tien, connecte-toi : tu peux ajouter une activité à ton entreprise dans l’onglet « Équipe ».');
        const o = randomUUID(), id = randomUUID(), cree = Date.now();
        db.ajoute('organisations', { id: o, nom: e, cree });
        db.ajoute('roles', { organisation: o, role });
        db.ajoute('utilisateurs', { id, organisation: o, role, nom: n, email: m, mdp: h, profils: JSON.stringify([ROLES[role].premier]), cree });
        return ouvreSession(id);
      });
    },
    /** L'organisation prend une activité de plus, et la personne qui l'ajoute la dirige. Mêmes conditions qu'une inscription. */
    ajouteRole(u, { role, code }) {
      limite('activité ' + u.id, 10);
      verifieCode(code);
      if (!Object.hasOwn(ROLES, role)) throw new Refus('Choisis ton activité.');
      if (db.un('SELECT 1 FROM roles WHERE organisation=? AND role=?', u.organisation, role)) throw new Refus('Ton entreprise a déjà cette activité.', 409);
      db.ajoute('roles', { organisation: u.organisation, role });
      db.ajoute('casquettes', { utilisateur: u.id, role, profils: JSON.stringify([ROLES[role].premier]) });
    },
    /** La personne passe à un autre de ses rôles, sur cet appareil seulement. */
    prendRole(jeton, role) {
      if (!this.utilisateur(jeton)?.roles.some(r => r.role === role)) throw new Refus('Tu n’as pas accès à cette activité.', 403);
      db.fait('UPDATE sessions SET role=? WHERE hash=?', role, empreinte(jeton));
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
    /**
     * Le chantier reprend la gestion de ses accès. Le loueur a pu ouvrir des comptes et connaître des mots de passe :
     * tous les autres accès sont fermés, et la personne qui reprend choisit un nouveau mot de passe.
     * Le compte peut lui-même être un faux ouvert par le loueur : il faut le code que la plateforme a dicté à l'entreprise.
     */
    async reprend(jeton, { mdp, code }) {
      const peut = () => {
        const u = this.utilisateur(jeton);
        if (!u) throw new Refus('Reconnecte-toi.', 401);
        if (u.role !== 'chantier' || droitsDe(u).prix < 1) throw new Refus('Tu n’as pas le droit de faire ça.', 403);
        if (!u.gerant) throw new Refus('Ton entreprise gère déjà ses accès.', 409);
        return u;
      };
      const avant = peut();
      limite('reprise ' + avant.id, 10);
      identite.controle(avant, code, Date.now());
      if (await verifie(motDePasse(mdp), db.un('SELECT mdp FROM utilisateurs WHERE id=?', avant.id).mdp)) throw new Refus('Choisis un mot de passe différent de l’ancien.');
      const h = await hache(mdp, coutMdp);
      return db.transaction(() => {
        const u = peut(), t = Date.now();
        identite.prouve(u, code, t);
        for (const x of ['sessions', 'liens']) db.fait(`DELETE FROM ${x} WHERE utilisateur IN (SELECT id FROM utilisateurs WHERE organisation=?)`, u.organisation);
        db.fait('UPDATE utilisateurs SET actif=0, mdp=NULL WHERE organisation=? AND id<>?', u.organisation, u.id);
        db.change('utilisateurs', u.id, { mdp: h });
        db.change('organisations', u.organisation, { gerant: null });
        db.ajoute('journal', { organisation: u.organisation, par: u.nom, quoi: 'Accès repris en main', detail: '', le: t, recu: t });
        return ouvreSession(u.id);
      });
    },
    /** La personne change son mot de passe elle-même. Ses autres appareils sont déconnectés. */
    async changeMdp(jeton, { ancien, mdp }) {
      const qui = () => { const u = this.utilisateur(jeton); if (!u) throw new Refus('Reconnecte-toi.', 401); return u; };
      const avant = qui(), stocke = () => db.un('SELECT mdp FROM utilisateurs WHERE id=?', avant.id).mdp, garde = stocke();
      limite('mot de passe ' + avant.id, 10);
      motDePasse(mdp);
      if (!garde || !await verifie(String(ancien ?? '').slice(0, 200), garde)) throw new Refus('Ton mot de passe actuel n’est pas bon.', 403);
      if (await verifie(mdp, garde)) throw new Refus('Choisis un mot de passe différent de l’ancien.');
      const h = await hache(mdp, coutMdp);
      return db.transaction(() => {
        const u = qui();
        // Changé entre-temps, par un lien par exemple : l'ancien mot de passe vérifié plus haut ne vaut plus rien.
        if (stocke() !== garde) throw new Refus('Ton mot de passe vient déjà de changer.', 409);
        db.change('utilisateurs', u.id, { mdp: h });
        for (const x of ['sessions', 'liens']) db.fait(`DELETE FROM ${x} WHERE utilisateur=?`, u.id);
        return ouvreSession(u.id, u.role);
      });
    },
    deconnecte: jeton => db.fait('DELETE FROM sessions WHERE hash=?', empreinte(jeton)),
    /** La personne avec le rôle qu'elle tient en ce moment. roles : tous ceux qu'elle peut prendre. */
    utilisateur(jeton) {
      if (!jeton) return null;
      const u = db.un(`SELECT u.id, u.organisation, u.role, u.plateforme, u.nom, u.email, u.profils, o.gerant, s.role AS choisi FROM sessions s
        JOIN utilisateurs u ON u.id=s.utilisateur LEFT JOIN organisations o ON o.id=u.organisation
        WHERE s.hash=? AND s.expire>? AND u.actif=1`, empreinte(jeton), Date.now());
      if (!u) return null;
      const { choisi, ...moi } = u, roles = db.tous(`SELECT role, profils FROM ${MEMBRES} WHERE id=? ORDER BY premier DESC, role`, u.id).map(r => ({ role: r.role, profils: JSON.parse(r.profils) }));
      // Un rôle retiré entre-temps : la personne revient au premier.
      return { ...moi, profils: JSON.parse(u.profils), ...(roles.find(r => r.role === choisi) ?? roles[0]), roles };
    },
  };
}
