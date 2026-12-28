import { randomUUID, randomInt } from 'node:crypto';
import { Refus } from './refus.js';
import { norme } from './lieux.js';
import * as m from './metier.js';

// Reprendre le parc d'un loueur depuis son tableur : une ligne par benne, avec son chantier si elle est dehors.
export const LIGNES_MAX = 1000, TEXTE_MAX = 250000;
const ANCIEN = 3 * 366;
/** Les colonnes, dans l'ordre attendu quand le tableau n'a pas de titres. */
const COLONNES = {
  num: ['benne', 'numero', 'numero de benne', 'n benne', 'no benne', 'num'], vol: ['taille', 'volume', 'm3', 'taille m3', 'volume m3'],
  client: ['client', 'nom du client', 'entreprise'], adresse: ['adresse', 'chantier', 'adresse du chantier'], pose: ['posee le', 'pose le', 'date de pose', 'date', 'pose'],
  dechet: ['dechet', 'matiere', 'type de dechet'], contactNom: ['contact', 'personne sur place'], contactTel: ['mobile', 'telephone', 'tel', 'portable'], prix: ['prix', 'prix ht', 'prix convenu'],
};
const cleDe = t => Object.keys(COLONNES).find(k => COLONNES[k].includes(norme(t)));

/** Découpe un tableau collé ou un fichier CSV. Une cellule entre guillemets peut contenir le séparateur ou un retour à la ligne. */
export function decoupe(texte) {
  const t = texte.replace(/^\uFEFF/, ''), tete = t.slice(0, t.search(/[\r\n]|$/)), sep = ['\t', ';', ','].find(s => tete.includes(s)) ?? '\t';
  const L = []; let ligne = 1, debut = 1, cel = '', R = [], dans = false;
  const finCellule = () => { R.push(cel.trim()); cel = ''; };
  const finLigne = () => { finCellule(); if (R.some(Boolean)) L.push({ n: debut, cellules: R }); R = []; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\n') ligne++;
    if (dans) { if (c !== '"') cel += c === '\n' ? ' ' : c === '\r' ? '' : c; else if (t[i + 1] === '"') { cel += '"'; i++; } else dans = false; }
    else if (c === '"' && !cel.trim()) { cel = ''; dans = true; }
    else if (c === sep) finCellule();
    else if (c === '\n') { finLigne(); debut = ligne; }
    else if (c !== '\r') cel += c;
  }
  finLigne();
  return L;
}

/** 3/12/2026, 03-12-26 ou 2026-12-03. null si ce jour n'existe pas. */
export function litJour(s) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T].*)?$/.exec(s), fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?: .*)?$/.exec(s);
  const [a, mo, j] = iso ? iso.slice(1) : fr ? [fr[3].length === 2 ? '20' + fr[3] : fr[3], fr[2], fr[1]] : [];
  if (!a) return null;
  const x = [a, mo.padStart(2, '0'), j.padStart(2, '0')].join('-'), d = new Date(x + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x ? x : null;
}
const DECHET = { ...Object.fromEntries(Object.entries(m.DECHETS).map(([k, n]) => [norme(n), k])), metal: 'metaux', ferraille: 'metaux', carton: 'cartons', gravat: 'gravats', dib: 'melange', 'tout venant': 'melange' };

/** Lit le texte sans la base : les lignes comprises, et ce qui ne l'est pas, avec son numéro de ligne. */
export function lisTableau(texte, auj) {
  const T = decoupe(texte), erreurs = [], lignes = [], refuse = (n, message) => { erreurs.push({ ligne: n, message }); };
  const titres = (T[0]?.cellules ?? []).map(cleDe), aTitres = titres.filter(Boolean).length >= 2 || (T[0]?.cellules.length === 1 && !!titres[0]);
  const ordre = aTitres ? titres : Object.keys(COLONNES), ignorees = aTitres ? T[0].cellules.filter((c, i) => c && !titres[i]) : [];
  if (aTitres) T.shift();
  const double = ordre.find((k, i) => k && ordre.indexOf(k) !== i);
  if (double) return { lignes, ignorees, erreurs: [{ ligne: 1, message: `Deux colonnes ont le même sens : « ${COLONNES[double][0]} ». Gardes-en une.` }] };
  if (T.length > LIGNES_MAX) return { lignes, ignorees, erreurs: [{ ligne: T[LIGNES_MAX].n, message: `Il y a plus de ${LIGNES_MAX} lignes. Fais-le en plusieurs fois.` }] };
  const vues = new Map();
  for (const { n, cellules } of T) {
    const x = Object.fromEntries(Object.keys(COLONNES).map(k => [k, ''])), avant = erreurs.length;
    cellules.forEach((c, i) => { if (ordre[i]) x[ordre[i]] = c; });
    const o = { n, num: x.num.toUpperCase(), client: x.client, contactNom: x.contactNom.slice(0, 100), contactTel: x.contactTel.slice(0, 30) };
    for (const [k, quoi, max] of [['num', 'Le numéro de benne', 20], ['client', 'Le nom du client', 200], ['adresse', 'L’adresse', 200]]) if (x[k].length > max) refuse(n, `${quoi} est trop long.`);
    if (!x.num) {
      if (x.vol || x.adresse || x.pose) refuse(n, 'Il manque le numéro de la benne.');
      else if (!x.client) refuse(n, 'Aucune benne ni client sur cette ligne.');
      if (erreurs.length === avant) lignes.push(o);
      continue;
    }
    const cle = m.cleBenne(x.num);
    if (!cle) refuse(n, `« ${x.num} » n’est pas un numéro de benne.`);
    else if (vues.has(cle)) refuse(n, `La benne ${o.num} est déjà à la ligne ${vues.get(cle)}.`);
    else vues.set(cle, n);
    o.vol = Number(norme(x.vol).replace(/ ?m ?3?$/, ''));
    if (!m.VOLUMES.includes(o.vol)) refuse(n, x.vol ? `La taille « ${x.vol} » n’existe pas dans l’appli. Tailles possibles : ${m.VOLUMES.join(', ')} m³.` : 'Il manque la taille.');
    if (x.adresse || x.pose) {
      o.adresse = x.adresse; o.jour = litJour(x.pose);
      if (!x.client) refuse(n, 'Il manque le client.');
      if (!x.adresse) refuse(n, 'Il manque l’adresse du chantier.');
      if (!o.jour) refuse(n, x.pose ? `La date « ${x.pose} » est illisible. Écris-la comme 03/12/2026.` : 'Il manque la date de pose.');
      else if (o.jour > auj) refuse(n, 'La date de pose est dans le futur.');
      else if (m.ecart(o.jour, auj) > ANCIEN) refuse(n, 'La date de pose a plus de trois ans. Vérifie-la.');
      o.dechet = DECHET[norme(x.dechet)]; o.sansDechet = !x.dechet;
      if (o.sansDechet) o.dechet = 'melange';
      else if (!o.dechet) refuse(n, `Le déchet « ${x.dechet} » n’existe pas dans l’appli. Choix possibles : ${Object.values(m.DECHETS).join(', ')}.`);
      const prix = x.prix.replace(/(€|euros?|ht)/gi, '').replace(/\s/g, '').replace(/[.,]00?$/, '');
      o.prix = prix ? Number(prix) : null;
      if (prix && !(/^\d{1,5}$/.test(prix) && o.prix <= 20000)) refuse(n, `Le prix « ${x.prix} » est illisible. Écris un nombre entier d’euros HT.`);
    } else if (x.client) refuse(n, 'Une benne chez un client a besoin de son adresse et de sa date de pose.');
    if (erreurs.length === avant) lignes.push(o);
  }
  return { lignes, erreurs, ignorees };
}

/**
 * Vérifie tout, puis écrit tout ou rien. essai : dire ce qui se passerait, sans rien écrire.
 * location : 'pose', les jours comptent depuis la pose ; 'reprise', les jours déjà passés ne seront pas facturés.
 */
export function importe(db, u, { texte, location, essai }, reglages, t, note) {
  if (typeof texte !== 'string' || !texte.trim()) throw new Refus('Colle d’abord ton tableau.');
  if (texte.length > TEXTE_MAX) throw new Refus('Ce tableau est trop long. Fais-le en plusieurs fois.');
  if (!['pose', 'reprise'].includes(location)) throw new Refus('Choisis comment compter la location.');
  const org = u.organisation, auj = m.jourDe(t), { lignes, erreurs, ignorees } = lisTableau(texte, auj);
  const parc = new Map(db.tous('SELECT * FROM bennes WHERE prestataire=?', org).map(b => [m.cleBenne(b.num), b]));
  const sorties = new Set(db.tous("SELECT benne FROM commandes WHERE benne IS NOT NULL AND statut IN ('posee','pleine','enlevee')").map(c => c.benne));
  const clients = new Map(db.tous('SELECT id, nom FROM clients WHERE prestataire=?', org).map(c => [c.nom.toLowerCase(), c.id]));
  const finis = new Set(db.tous('SELECT nom FROM clients WHERE prestataire=? AND finLe IS NOT NULL', org).map(c => c.nom.toLowerCase()));
  const nouveaux = new Map(), bilan = { bennes: 0, connues: 0, posees: 0, clients: 0, sansDechet: 0, sansPrix: 0 };
  for (const l of lignes) {
    const nom = l.client.toLowerCase();
    // La première façon d'écrire le nom est gardée.
    if (nom && !clients.has(nom) && !nouveaux.has(nom)) nouveaux.set(nom, l.client);
    if (finis.has(nom)) erreurs.push({ ligne: l.n, message: `La relation avec ${l.client} est terminée. Reprends-la d’abord dans sa fiche.` });
    if (!l.num) continue;
    const b = parc.get(m.cleBenne(l.num)), la = b && b.etat !== 'retiree';
    if (la && b.vol !== l.vol) erreurs.push({ ligne: l.n, message: `La benne ${b.num} est déjà dans ton parc, en ${b.vol} m³.` });
    else if (la && l.adresse && sorties.has(b.id)) erreurs.push({ ligne: l.n, message: `La benne ${b.num} est déjà sur un chantier dans l’appli.` });
    else if (la && l.adresse && b.etat !== 'ok') erreurs.push({ ligne: l.n, message: `La benne ${b.num} attend un contrôle dans l’appli.` });
    bilan[la ? 'connues' : 'bennes']++;
    if (l.adresse) { bilan.posees++; if (l.sansDechet) bilan.sansDechet++; if (l.prix === null) bilan.sansPrix++; }
  }
  bilan.clients = nouveaux.size; erreurs.sort((a, b) => a.ligne - b.ligne);
  if (!lignes.length && !erreurs.length) erreurs.push({ ligne: 1, message: 'Il n’y a que des titres, aucune ligne.' });
  if (essai) return { ...bilan, ignorees, nbErreurs: erreurs.length, erreurs: erreurs.slice(0, 50) };
  if (erreurs.length) throw new Refus(`Ligne ${erreurs[0].ligne} : ${erreurs[0].message}`, 409);

  for (const [cle, nom] of nouveaux) {
    const id = randomUUID(), organisation = randomUUID();
    db.ajoute('organisations', { id: organisation, nom, gerant: org, cree: t }); db.ajoute('roles', { organisation, role: 'chantier' });
    db.ajoute('clients', { id, prestataire: org, organisation, nom, cree: t }); clients.set(cle, id);
  }
  for (const l of lignes) {
    if (!l.num) continue;
    let b = parc.get(m.cleBenne(l.num));
    if (!b) { b = { id: randomUUID(), num: l.num }; db.ajoute('bennes', { id: b.id, prestataire: org, num: l.num, vol: l.vol, cree: t }); }
    else if (b.etat === 'retiree') db.change('bennes', b.id, { etat: 'ok', vol: l.vol, num: l.num });
    if (!l.adresse) continue;
    // Midi à Paris environ : on connaît le jour, pas l'heure.
    const poseLe = Math.min(t, Date.parse(l.jour + 'T11:00:00Z')), client = clients.get(l.client.toLowerCase()), r = { ...reglages, ...JSON.parse(db.un('SELECT tarifs FROM clients WHERE id=?', client).tarifs) }, termes = m.termes(r, l.dechet), passes = m.ecart(l.jour, auj);
    if (location === 'reprise') termes.joursInclus = Math.max(termes.joursInclus, passes);
    const c = {
      id: randomUUID(), ref: 'UW-' + randomInt(36 ** 5, 36 ** 6).toString(36).toUpperCase(), prestataire: org, client, auteur: u.id, source: 'Import',
      statut: 'posee', dechet: l.dechet, vol: l.vol, adresse: l.adresse, contactNom: l.contactNom, contactTel: l.contactTel, sol: 'prive', jour: l.jour, creneau: 0,
      prix: l.prix ?? m.prixCommande(r, { dechet: l.dechet, vol: l.vol, prio: false }), ...termes, benne: b.id, poseLe, cree: poseLe,
    };
    db.ajoute('commandes', c); db.change('bennes', b.id, { ancre: null });
    note(c, 'Reprise du tableur', b.num);
  }
  note(null, 'Parc repris du tableur', `${bilan.bennes} bennes ajoutées, ${bilan.posees} sur chantier, ${bilan.clients} clients ajoutés`);
  return bilan;
}
