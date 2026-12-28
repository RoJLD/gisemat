import { appel, envoieFichier, creeFile, applique, SansReseau } from './reseau.js';
import * as Photos from './photos.js';
import { monte, recadre, zoome } from './carte.js';
import { traceFiche, zoomeFiche } from './carte.js';
import * as Suivi from './suivi.js';
import { scanne } from './scan.js';
import { resultatAchat, champsAchat } from './achat.js';
import { resultatRachat, champsRachat, hypotheses, voitRachat, litMois } from './rachat.js';
import { MODELE } from './importe.js';
import { demandeBilan, tableBilan } from './bilan.js';
import { demande, table, csv } from './registre.js';
import { changements, cleChamp } from './clients.js';
import { peutCorriger, prixCorrige } from './corrections.js';
import { deplace } from './repartir.js';
import { lisFec, decode, nomFec } from './fec.js';
import { VUES, jourPlus, aTracer, onglets, connexion, esc, dateLongue, dialogues, estOuvert, choisi, cleK, lignesReleve, dateReleve, arretEnCours, arretsAFaire } from './vues.js';
// Après vues.js, dont ce module dépend
import * as Signature from './signature.js';

const $ = id => document.getElementById(id), app = $('appli'), dlg = $('dlg');
/** E : état reçu du serveur. V : textes saisis. F : choix faits. K : planning par taille et emplacement. */
const S = { E: null, V: {}, F: { dechet: 'gravats', vol: 8, sol: 'prive', jour: '', creneau: -1, prio: false, source: 'Téléphone', profils: [], qui: 'interne', filtre: '', pistes: 'contacter', pistesN: 30, prospects: 'contacter', prospectsN: 30, region: 'ara', histo: '', histoN: 30, pile: [] }, K: {}, P: null, A: null, X: null, W: null, R: null, Q: null, vue: '', file: null, attente: [], horsLigne: false, entree: 'connexion', lien: null, commandes: [], photos: [] };
// Le numéro change quand la forme de l'état change : un ancien état gardé sur le téléphone n'est pas relu.
const CLE_ETAT = 'uw-etat-7';
let minuteur, eteint = null, attend = false;

const dit = t => { const m = dlg.open && dlg.querySelector('#avis') || $('message'); m.textContent = t; clearTimeout(minuteur); minuteur = setTimeout(() => { m.textContent = ''; }, 5000); };
const garde = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* stockage plein ou bloqué : l'appli marche encore en ligne */ } };

function dessine() {
  attend = false;
  if (!S.E) { app.innerHTML = connexion(S); return; }
  S.attente = S.file.lit(); S.commandes = applique(S.E.commandes, S.attente);
  S.suivi = Suivi.actif();
  const L = onglets(S);
  if (!L.some(o => o[0] === S.vue) && !(estOuvert(S, S.vue))) S.vue = L[0][0];
  const f = document.activeElement?.id, ouverts = [...document.querySelectorAll('details')].filter(d => d.open).map(d => d.id);
  const envoi = S.attente.filter(a => !a.erreur), echecs = S.attente.filter(a => a.erreur);
  const seul = L.length === 1, prenom = esc(S.E.moi.nom.split(/[ ,]/)[0]);
  app.innerHTML = `<header class="barre ${S.menu ? 'ouvert' : ''}">${S.vue === 'tournee' ? `<strong class="ici" aria-hidden="true">${arretEnCours(S).titre}</strong>` : ''}<img src="/logo-negatif.svg" alt="__NOM__"><button id="b-menu" data-a="menu" aria-expanded="${!!S.menu}">${seul ? prenom : 'Menu'}</button>
<div class="menu"><nav aria-label="Principal">${L.map(([k, n, b]) => `<button id="nav-${k}" data-a="va" data-v="${k}" ${k === S.vue ? 'aria-current="page"' : ''}>${n}${b ? `<sup>${b}</sup>` : ''}</button>`).join('')}</nav>
<div id="qui"><span>${prenom}<small>${esc(S.E.moi.entreprise)}</small></span>${S.E.moi.roles?.length > 1 ? `<select id="mon-role" aria-label="Activité">${S.E.moi.roles.map(r => `<option value="${r.role}" ${r.role === S.E.moi.role ? 'selected' : ''}>${r.nom}</option>`).join('')}</select>` : ''}<button data-a="sortir">Quitter</button></div></div></header><main class="v-${S.vue}">
${S.horsLigne ? `<p class="alerte ecran"><strong>Sans réseau.</strong> Tu vois les dernières données reçues${envoi.length ? `. ${envoi.length > 1 ? envoi.length + ' actions partiront' : 'Une action partira'} dès que tu captes` : ''}.</p>` : envoi.length ? `<p class="alerte ecran">${envoi.length > 1 ? envoi.length + ' actions en cours' : 'Une action en cours'} d’envoi.</p>` : ''}
${echecs.map(a => `<div class="alerte rang bords ecran"><span><strong>À revoir : ${esc(a.libelle)}</strong><br>${esc(a.erreur)}</span><button data-a="oublie" data-v="${a.op}">J’ai compris</button></div>`).join('')}
${S.photos.length ? `<p class="alerte ecran">${S.photos.length > 1 ? S.photos.length + ' photos partiront' : 'Une photo partira'} dès que tu captes.</p>` : ''}${S.E.suspendu ? `<p class="alerte ecran"><strong>Compte suspendu :</strong> les nouvelles commandes sont fermées.${S.E.suspendu === true ? '' : ' ' + esc(S.E.suspendu)}</p>` : ''}${VUES[S.vue](S)}</main>`;
  for (const id of ouverts) if (id && $(id)) $(id).open = true;
  if (f && $(f)) $(f).focus({ preventScroll: true });
  if (S.vue === 'carte') monte(S, esc);
  if (S.vue === 'historique' || S.vue === 'trajets') traceFiche(aTracer(S));
}
const occupe = () => dlg.open || (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName ?? '') && app.contains(document.activeElement));

async function planning() {
  const d = S.E?.moi;
  if (!d || !(d.client || d.droits.commandes || d.droits.camions >= 2)) return;
  if (d.client && !choisi(S)) return;
  const k = cleK(S);
  try { S.K[k] = await appel('GET', `/api/calendrier?vol=${S.F.vol}&sol=${S.F.sol}${d.client ? '&loueur=' + choisi(S).id : ''}`); } catch { /* le bandeau sans réseau suffit */ }
}
/** Les pistes ne sont pas gardées sur le téléphone : elles se lisent avec du réseau. */
async function chargePistes() {
  const vue = S.F.pistes, n = S.F.pistesN;
  try { const P = await appel('GET', `/api/pistes?vue=${vue}&n=${n}`); if (vue === S.F.pistes && n === S.F.pistesN) S.P = P; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeVentes() {
  const { ventes: vue = 'regarder', ventesN: n = 30, ventesRayon: r = 100 } = S.F, cle = [vue, n, r].join();
  const W = await appel('GET', `/api/ventes?vue=${vue}&n=${n}&rayon=${r}`); if ([S.F.ventes ?? 'regarder', S.F.ventesN ?? 30, S.F.ventesRayon ?? 100].join() === cle) S.W = W;
}
/** L'activité mesurée pour l'écran « Acheter ». Elle n'est pas gardée sur le téléphone. */
async function chargeAchat() {
  try { S.A = await appel('GET', '/api/achat'); if (voitRachat(S)) { S.X = await appel('GET', '/api/cibles'); await chargeVentes(); } } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeFacturation() {
  try { S.B = await appel('GET', '/api/facturation?mois=' + (S.V['fa-mois'] ?? '')); } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeMarche() {
  const lit = () => new URLSearchParams(S.E.moi.plateforme ? {} : { vue: S.F.marche ?? 'offre', quoi: S.V['ma-filtre'] ?? '' }).toString(), q = lit();
  try { const Q = await appel('GET', '/api/marche?' + q); if (q === lit()) S.Q = Q; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeProspects() {
  const lit = () => new URLSearchParams({ vue: S.F.prospects, region: S.F.region, n: S.F.prospectsN }).toString(), q = lit();
  try { const R = await appel('GET', '/api/prospects?' + q); if (q === lit()) S.R = R; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeClient() { const id = S.F.client; try { const r = await appel('GET', '/api/fiche?type=client&id=' + encodeURIComponent(id)); if (id === S.F.client) S.C = r; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); } }
/** L'historique se lit avec du réseau : il n'est jamais gardé sur le téléphone. S.F.pile : les fiches ouvertes, la dernière est affichée. */
async function chargeHisto() {
  const T = S.E.historique, type = T.includes(S.F.histo) ? S.F.histo : T[0], p = S.F.pile.at(-1), q = new URLSearchParams(p ? { type: p.type, id: p.id } : { type, q: S.V['hi-q'] ?? '', n: S.F.histoN });
  if (p?.trajet) return;
  try { const r = await appel('GET', `/api/${p ? 'fiche' : 'historique'}?${q}`); if (S.F.pile.at(-1) === p) { if (p) S.fiche = r; else S.H = r; } } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else { dit(e.message); if (p) S.F.pile.pop(); } }
}
async function chargeBilan() {
  const lit = () => new URLSearchParams(demandeBilan(S)).toString(), q = lit();
  try { const B = await appel('GET', '/api/bilan?' + q); if (q === lit()) S.B = B; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
/** Le registre se lit avec du réseau : il n'est jamais gardé sur le téléphone. */
async function chargeRegistre() {
  const lit = () => new URLSearchParams(demande(S)).toString(), q = lit();
  try { const G = await appel('GET', '/api/registre?' + q); if (q === lit()) S.G = G; } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); }
}
async function chargeTrajets() { try { S.M = await appel('GET', '/api/mes-trajets'); } catch (e) { if (e instanceof SansReseau) S.horsLigne = true; else dit(e.message); } }
async function ouvreTrajet(d) {
  if (dlg.open) dlg.close();
  try { S.trajet = await appel('POST', '/api/trajet', d); S.F.pile.push({ trajet: true }); dessine(); scrollTo(0, 0); } catch (e) { dit(e.message); }
}
/** Tout ce qui a été chargé ou tapé pour la vue en cours. */
function efface() { S.V = {}; S.K = {}; S.P = S.A = S.B = S.X = S.W = S.R = S.Q = S.H = S.M = S.C = S.G = S.fiche = S.trajet = S.essai = null; S.F.pile = []; S.F.profils = []; S.F.qui = 'interne'; S.F.client = S.F.cible = S.F.brouillon = ''; S.vue = ''; S.menu = false; }
async function recharge(discret) {
  try {
    if (S.file) { await S.file.vide(); for (const r of await Photos.envoie(S.E.moi.id)) dit('Une photo a été refusée : ' + r); }
    const E = await appel('GET', '/api/etat');
    // Une autre activité, choisie ici ou dans un autre onglet : rien de la première ne reste à l'écran.
    if (S.E && S.E.moi.role !== E.moi.role) efface();
    S.E = E; S.file = creeFile(E.moi.id, E.moi.role); S.photos = await Photos.enAttente(E.moi.id); S.horsLigne = false; veilleSuivi(); garde(CLE_ETAT, JSON.stringify(E));
    if (S.vue === 'commander' || !S.vue) await planning();
    if (S.vue === 'pistes') await chargePistes();
    if (S.vue === 'achat') await chargeAchat();
    if (S.vue === 'registre') await chargeRegistre();
    if (S.vue === 'bilan') await chargeBilan();
    if (S.vue === 'facturation') await chargeFacturation();
    if (S.vue === 'prospects') await chargeProspects();
    if (['marche', 'annonces'].includes(S.vue)) await chargeMarche();
    if (S.vue === 'historique' && !discret) await chargeHisto();
  } catch (e) {
    if (e instanceof SansReseau) { S.horsLigne = !!S.E; if (S.E) S.photos = await Photos.enAttente(S.E.moi.id); }
    else if (e.code === 401) { Suivi.arrete(); S.E = null; S.file = null; garde(CLE_ETAT, null); }
    else { dit(e.message); if (!S.E) { dessine(); return; } }
  }
  if (discret && occupe()) attend = true; else dessine();
}
let restait = false;
/** Reprend le partage après un rechargement, et l'arrête après le dernier arrêt du jour. */
function veilleSuivi() {
  const s = S.E.suivi, reste = arretsAFaire(S).some(c => (c.statut === 'pleine' ? c.enlJour : c.jour) <= S.E.jour), fini = restait && !reste;
  restait = reste;
  if (!s?.depuis) { Suivi.arrete(); return; }
  if (fini && Suivi.actif()) { A.arreterSuivi('fin'); return; }
  if (Suivi.aReprendre(S.E.moi.id)) Suivi.demarre(S.E.moi.id, coupe);
}
const coupe = m => { S.file?.agit('arreterSuivi', {}, 'Arrêt du suivi').catch(() => {}); dessine(); dit(m); };
async function agit(type, donnees, libelle, bravo) {
  try {
    const r = await S.file.agit(type, donnees, libelle);
    if (dlg.open) dlg.close();
    if (r.differe) { S.horsLigne = true; dessine(); dit('Noté. Ce sera envoyé dès que tu captes.'); } else { S.K = {}; await recharge(); if (bravo) dit(typeof bravo === 'function' ? bravo(r) : bravo); }
    return r;
  } catch (e) {
    if (e.code === 401) { if (dlg.open) dlg.close(); await recharge(); dit('Ta session a expiré. Reconnecte-toi.'); } else { dit(e.message); if (e.code === 409) { S.K = {}; recharge(true); } }
    return null;
  }
}
const ouvre = html => { dlg.innerHTML = html + '<p id="avis" role="alert"></p>'; if (!dlg.open) dlg.showModal(); };
dlg.addEventListener('close', () => { eteint?.(); eteint = null; if (attend) dessine(); });

const val = id => ($(id)?.value ?? S.V[id] ?? '').trim(), poids = id => Number(val(id).replace(/kg/i, '').replace(/\s/g, '')), par = id => S.commandes.find(c => c.id === id), chantier = ref => S.P.pistes.find(c => c.ref === ref), loueur = siren => S.R.prospects.find(c => c.siren === siren);
const vide = (...ids) => { for (const id of ids) delete S.V[id]; };
const va = v => { S.vue = v; S.menu = false; S.F.client = ''; S.F.pile = []; S.trajet = S.fiche = null; const charge = { commander: planning, pistes: chargePistes, prospects: chargeProspects, marche: chargeMarche, annonces: chargeMarche, historique: chargeHisto, trajets: chargeTrajets, achat: chargeAchat, facturation: chargeFacturation, registre: chargeRegistre, bilan: chargeBilan }[v]; if (charge) charge().then(() => S.vue === v && dessine()); dessine(); scrollTo(0, 0); };
const verifieBenne = (num, vol) => {
  const b = S.E.bennes?.find(b => cle(b.num) === cle(num));
  if (!cle(num)) return 'Scanne ou tape le numéro de la benne.';
  if (S.E.bennes && !b) return `Aucune benne ${num} dans ton parc.`;
  if (vol && b && b.vol !== vol) return `La benne ${b.num} fait ${b.vol} m³, il faut ${vol} m³.`;
  return null;
};
/** Une benne scannée ou tapée pour l'arrêt en cours. v : n-<commande> pour la benne de l'arrêt, x-<commande> pour la vide de l'échange. */
const lue = (v, num) => {
  const c = par(v.slice(2)), pose = c.statut === 'acceptee', vol = v[0] === 'x' ? S.commandes.find(x => x.echangeDe === c.id && x.statut === 'acceptee')?.vol : pose && c.vol;
  const e = verifieBenne(num, vol) ?? (v[0] === 'n' && !pose && cle(num) !== cle(c.num) ? `Ce chantier a la benne ${c.num}, pas ${num}.` : null);
  if (e) { dit(e); return; }
  S.V[v] = S.E.bennes?.find(b => cle(b.num) === cle(num))?.num ?? num; vide('t-' + v); dessine(); dit('Benne ' + S.V[v] + ' lue.');
};
/** La signature sur place. k : vide pour ouvrir le cadre, puis « signe » ou « absent ». Renvoie ce qui part avec l'action, ou null. */
const signe = (a, c, k, quoi) => {
  if (!k) { ouvre(dialogues.signer(a, c, quoi, S.V['r-' + c.id] ?? '')); Signature.prepare(); return null; }
  if (k === 'absent') return { sansSignature: true };
  const nom = val('r-' + c.id), traits = Signature.signature();
  if (!nom) { dit('Tape le nom de la personne qui signe.'); $('r-' + c.id)?.focus(); return null; }
  if (!traits) { dit('Fais signer dans le cadre.'); return null; }
  return { signature: { nom, traits } };
};
const taper = v => { S.V['t-' + v] ??= ''; dessine(); $('t-' + v)?.focus(); };
const cle = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const passage = () => { const [jour, i] = (val('d-date') || '|').split('|'); return { jour, creneau: Number(i) }; };

const auto = v => S.E.basculeBranchee && !S.V['main-' + v];
async function copieTable(T) {
  // Une cellule qui commence par = serait lue comme une formule
  const cel = x => { const s = String(x ?? ''); return (/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/[\t\r\n]+/g, ' '); };
  try { await navigator.clipboard.writeText(T.map(l => l.map(cel).join('\t')).join('\n')); dit('Copié. Colle-le dans ton tableur.'); } catch { dit('La copie est bloquée par ton navigateur.'); }
}

const A = {
  menu: () => { S.menu = !S.menu; dessine(); },
  va,
  mode: v => { S.entree = v; dessine(); },
  async sortir() {
    const n = S.file.lit().length + S.photos.length;
    if (n) { ouvre(dialogues.quitter(n)); return; }
    await A.sortirQuandMeme();
  },
  async sortirQuandMeme() {
    try { await appel('POST', '/api/deconnexion', {}); } catch (e) { if (dlg.open) dlg.close(); dit(e instanceof SansReseau ? 'Il faut du réseau pour quitter ton compte.' : e.message); return; }
    Suivi.arrete(); if (dlg.open) dlg.close();
    garde(CLE_ETAT, null); S.E = null; S.file = null; efface(); S.entree = 'connexion'; dessine();
  },
  async prendRole(role) {
    // Ces actions sont celles de l'activité en cours : elles partent avant d'en changer.
    if (S.file.lit().length + S.photos.length) { dessine(); dit('Des actions attendent encore. Laisse-les partir, ou règle-les, avant de changer d’activité.'); return; }
    try { await appel('POST', '/api/role', { role }); } catch (e) { dessine(); dit(e instanceof SansReseau ? 'Il faut du réseau pour changer d’activité.' : e.message); return; }
    Suivi.arrete(); await recharge(); scrollTo(0, 0);
  },
  async ajouterRole() {
    const role = val('ac-role') || S.E.activites[0].role;
    if (await agit('ajouterRole', { role, code: val('ac-code') }, 'Activité')) await A.prendRole(role);
  },
  oublie: v => { S.file.oublie(v); dessine(); },
  ferme: () => dlg.close(),

  // Choix du formulaire de commande
  choix: async (v, k) => {
    S.F[k] = ['vol', 'creneau'].includes(k) ? Number(v) : ['prio', 'file'].includes(k) ? v === '1' : v;
    if (k === 'dechet' && v === 'gravats' && S.F.vol > 10) S.F.vol = 10;
    if (k === 'jour') S.F.creneau = -1;
    dessine();
    if (['vol', 'sol', 'dechet', 'loueur'].includes(k)) { await planning(); dessine(); }
  },
  async commander() {
    const passageVoulu = () => {
      const j = S.K[cleK(S)]?.find(x => x.jour === F.jour), jour = F.jour || jourPlus(S.E.jour, 1);
      return !j || (F.file && !j.benne) ? { jour, fileMax: jourPlus(jour, Number(val('delai')) || 14) } : { jour, creneau: F.creneau, prio: F.prio };
    };
    const { F } = S, c = !S.E.moi.client, d = { dechet: F.dechet, vol: F.vol, sol: F.sol, ...passageVoulu(), adresse: val('adresse'), contactNom: val('contactNom'), contactTel: val('contactTel'), ...(c ? { client: val('client'), source: val('source') || 'Téléphone' } : { loueur: offre(S).id }) };
    if (c && !d.client) { dit('Choisis le client, ou ajoute-le.'); return; }
    if (!d.adresse) { dit('Indique l’adresse du chantier.'); $('adresse').focus(); return; }
    const r = await agit('commander', d, 'Commande');
    if (r) { vide('adresse', 'contactNom', 'contactTel'); F.jour = ''; F.prio = F.file = false; va(c ? 'commandes' : 'mes'); dit(r.statut === 'acceptee' ? `Commande ${r.ref} acceptée.` : r.file ? `Commande ${r.ref} en file d’attente.` : `Commande ${r.ref} envoyée. La date reste à confirmer.`); }
  },
  recommander: v => { const c = par(v); Object.assign(S.F, { dechet: c.dechet, vol: c.vol, sol: c.sol, jour: '', loueur: c.loueur }); Object.assign(S.V, { adresse: c.adresse, contactNom: c.contactNom, contactTel: c.contactTel }); va('commander'); },
  async ajouterClient() { const nom = val('nouveauClient'); const r = await agit('ajouterClient', { nom }, 'Client', 'Client ajouté.'); if (r) { vide('nouveauClient'); S.V.client = r.id; dessine(); } },

  // Reprise d'un tableur. Changer le tableau efface le bilan : on n'enregistre que ce qui vient d'être vérifié.
  importerModele: () => copieTable(MODELE),
  importerLocation: v => { S.F.location = v; S.essai = null; dessine(); },
  async importerEssai() {
    const texte = $('im-texte').value;
    if (!texte.trim()) { dit('Colle d’abord ton tableau.'); return; }
    try { S.essai = await S.file.agit('importer', { texte, location: S.F.location ?? 'reprise', essai: true }, 'Vérification'); } catch (e) { S.essai = null; dit(e.message); }
    dessine(); $('im-bilan')?.scrollIntoView({ block: 'nearest' });
  },
  async importerOk() {
    const r = await agit('importer', { texte: $('im-texte').value, location: S.F.location ?? 'reprise' }, 'Reprise du parc');
    if (r) { vide('im-texte'); S.essai = null; va('parc'); dit(`Parc repris : ${r.bennes} bennes ajoutées, ${r.posees} sur chantier.`); }
  },

  async relierClient() { if (await agit('relierClient', { code: val('l-code'), client: val('l-client') || null }, 'Relier un client', 'Client relié.')) { vide('l-code', 'l-client'); dessine(); } },
  reprendre: () => ouvre(dialogues.reprendre(S)),
  async demanderVerification() { if (await agit('demanderVerification', { siren: val('id-siren') }, 'Vérification', 'Demande envoyée.')) { vide('id-siren'); dessine(); } },
  async prouverIdentite() { if (await agit('prouverIdentite', { code: val('id-code') }, 'Identité', 'Identité vérifiée.')) { vide('id-code'); dessine(); } },
  // La demande telle qu'elle est affichée : si elle change pendant l'appel, le serveur refuse le code.
  identite: v => { S.appel = S.E.identites.find(x => x.utilisateur === v); ouvre(dialogues.identite(S.appel)); },
  async codeIdentite(v) { const r = await agit('codeIdentite', { id: v, siren: S.appel.siren, contact: val('id-contact') }, 'Identité'); if (r) ouvre(dialogues.code(r.codeIdentite, 'Code à dicter à l’entreprise')); },
  refuserIdentite: v => agit('refuserIdentite', { id: v, motif: val('id-motif') }, 'Identité', 'Demande refusée.'),
  finirLien: v => ouvre(dialogues.finirLien(S, v)),
  async finirLienOui(v) {
    const r = await agit('finirLien', S.E.moi.client ? { loueur: v } : { client: v }, 'Mettre fin à la relation', 'Relation terminée.');
    if (r) { if (S.F.client) await chargeClient(); dessine(); scrollTo(0, 0); }
  },
  async reprendreLien(v) { if (await agit('reprendreLien', S.E.moi.client ? { loueur: v } : { client: v }, 'Reprendre la relation', 'Relation reprise.')) { if (S.F.client) await chargeClient(); dessine(); } },
  async creerCode() { const r = await agit('creerCode', {}, 'Code'); if (r) ouvre(dialogues.code(r.codeLoueur)); },

  // Confrères
  confier: v => { vide('c-zone', 'c-prix', 'c-tonnes', 'c-sup'); ouvre(dialogues.confier(S, par(v))); },
  confierOk(v) {
    const p = val('c-prix'), t = val('c-tonnes').replace(',', '.'), sup = val('c-sup');
    if (!/^\d+$/.test(p)) { dit('Tape le prix pour le confrère, en euros.'); return; }
    if (t && (!Number.isFinite(Number(t)) || !/^\d+$/.test(sup))) { dit('Vérifie les tonnes incluses et le prix de la tonne en plus.'); return; }
    return agit('confier', { id: v, zone: val('c-zone'), prix: Number(p), ...(t ? { tonnes: Number(t), prixSup: Number(sup) } : {}) }, 'Confier', 'Proposition envoyée.');
  },
  reprendre_besoin: v => agit('reprendre', { id: v }, 'Ne plus proposer', 'Elle n’est plus proposée.'),
  prendre: v => agit('prendre', { id: v }, 'Prendre', r => `La commande ${r.ref} est à toi.`),
  rendre: v => agit('rendre', { id: v }, 'Rendre', 'Rendue au confrère.'),
  retirerConfrere: v => agit('retirerConfrere', { id: v }, 'Retirer', 'Confrère retiré.'),
  async relierConfrere() { if (await agit('relierConfrere', { code: val('k-code') }, 'Confrère', 'Confrère ajouté.')) { vide('k-code'); dessine(); } },
  async codeConfrere() { const r = await agit('codeConfrere', {}, 'Code'); if (r) ouvre(dialogues.code(r.codeLoueur)); },

  // Commandes
  accepter: v => agit('accepter', { id: v, ...par(v).place }, 'Accepter', 'Commande acceptée.'),
  attendre: v => agit('attendre', { id: v, fileMax: jourPlus(S.E.jour, 14) }, 'Attendre', 'Ta commande reste en file d’attente.'),
  annuler: v => ouvre(dialogues.annuler(par(v))),
  annulerOui: v => agit('annuler', { id: v }, 'Annuler', 'Commande annulée.'),
  refuser: v => agit('refuser', { id: v, motif: val('motif') }, 'Refuser', 'Commande refusée.'),
  repondre: (v, k) => agit('repondre', { id: v, ok: k === 'oui' }, 'Répondre', r => (k !== 'oui' ? 'Commande annulée.' : r.statut === 'acceptee' ? 'Date acceptée.' : 'Date notée. Le prestataire doit encore trouver une benne.')),
  async dates(v, k) {
    const c = par(v);
    let K; try { K = await appel('GET', `/api/calendrier?vol=${c.vol}&sol=${k === 'enlevement' || c.statut === 'pleine' ? 'prive' : c.sol}&commande=${c.id}`); } catch (e) { dit(e.message); return; }
    S.F.mode = 'enlever'; S.F.prioEnl = false; S.dates = { c, k, K }; ouvre(dialogues.dates(S));
  },
  datesChoix: (v, k) => { S.V['d-date'] = val('d-date'); S.F[k] = k === 'prioEnl' ? v === '1' : v; ouvre(dialogues.dates(S)); const s = $('d-date'); if ([...(s?.options ?? [])].some(o => o.value === S.V['d-date'])) s.value = S.V['d-date']; },
  datesOk() {
    const { c, k } = S.dates, p = passage();
    if (k === 'proposer') return agit('proposer', { id: c.id, ...p }, 'Proposer', 'Proposition envoyée au client.');
    if (k === 'decaler') return agit('decaler', { id: c.id, ...p }, 'Changer la date', 'Date changée.');
    return agit('demanderEnlevement', { id: c.id, ...p, prio: S.F.prioEnl, remplacer: S.F.mode === 'remplacer' }, 'Enlèvement', r => (r.ref ? `Échange demandé. Nouvelle commande ${r.ref}.` : 'Enlèvement demandé.'));
  },
  ecarterSignalement: v => agit('ecarterSignalement', { id: v }, 'Signalement écarté', 'Signalement écarté.'),
  ecarterBenne: v => agit('ecarterSignalement', { signalement: Number(v) }, 'Signalement réglé', 'Signalement réglé.'),
  facturerPassage: v => { const [id, passage] = v.split('|'); return agit('deciderPassage', { id, passage: Number(passage), facture: true }, 'Passage à vide', 'Passage à vide facturé.'); },
  offrirPassage: v => { const [id, passage] = v.split('|'); return agit('deciderPassage', { id, passage: Number(passage), facture: false }, 'Passage à vide', 'Passage à vide non facturé.'); },
  regler_pb: v => agit('reglerProblemes', { id: v }, 'Problème réglé', 'Problème réglé.'),

  commande: v => ouvre(dialogues.commande(S, par(v))),

  // Terrain
  ordonner(v, k) { const ids = deplace(S, v, Number(k)); return ids && agit('ordonner', { ids }, 'Ordre des arrêts'); },
  arret: v => { S.arret = v; dessine(); scrollTo(0, 0); },
  taper,
  valider: v => lue(v, val('t-' + v)),
  relire: v => { vide(v); dessine(); },
  partir: v => agit('partir', { id: v }, 'Départ vers ' + par(v).adresse, 'Le client voit que tu es en route.'),
  async poser(v, k) {
    const c = par(v), num = val('n-' + v), e = verifieBenne(num, c.vol);
    if (e) { dit(e); return; }
    const s = signe('poser', c, k, `Pose de la benne ${esc(num)}, ${c.vol}\u00a0m³.`);
    if (s && await agit('poser', { id: v, num, ...s, ou: Suivi.ici() }, `Pose de ${num}, ${c.adresse}`, 'Pose confirmée.')) vide('n-' + v, 'r-' + v);
  },
  async enlever(v, k) {
    const c = par(v), num = val('n-' + v), numVide = val('x-' + v), n = S.commandes.find(x => x.echangeDe === v && x.statut === 'acceptee');
    const e = verifieBenne(num) ?? (cle(num) !== cle(c.num) ? `Ce chantier a la benne ${c.num}, pas ${num}.` : n && numVide ? verifieBenne(numVide, n.vol) : null);
    if (e) { dit(e); return; }
    if (n && !numVide) { dit('Scanne aussi la benne vide que tu poses.'); return; }
    const s = signe('enlever', c, k, `Enlèvement de la benne ${esc(num)}, ${S.E.dechets[c.dechet].toLowerCase()}.${n ? ` Pose de la benne vide ${esc(numVide)}.` : ''}`);
    if (s && await agit('enlever', { id: v, num, ...s, ...(numVide ? { numVide, ou: Suivi.ici() } : {}) }, `Enlèvement de ${num}, ${c.adresse}`, n ? 'Échange confirmé.' : 'Enlèvement confirmé.')) vide('n-' + v, 'x-' + v, 'r-' + v);
  },
  effacerSignature: () => Signature.efface(),
  async signature(v, k) { try { const s = await appel('GET', '/api/signature?' + new URLSearchParams({ commande: v, moment: k })); ouvre(dialogues.signature(s)); } catch (e) { dit(e.message); } },
  suivi: () => { if (!('geolocation' in navigator) || !isSecureContext) { dit('Ce navigateur ne donne pas la position. Ouvre l’appli en https.'); return; } ouvre(dialogues.suivi()); },
  async suiviOui() { if (await agit('demarrerSuivi', {}, 'Suivi')) { Suivi.demarre(S.E.moi.id, coupe); dessine(); dit('Ta position est partagée.'); } },
  async arreterSuivi(v) { Suivi.arrete(); await agit('arreterSuivi', {}, 'Arrêt du suivi', v === 'fin' ? 'Dernier arrêt du jour fait : ta position n’est plus partagée.' : 'Ta position n’est plus partagée.'); },
  benneEnPlace: v => agit('benneEnPlace', { num: v }, 'Emplacement', 'Nouvel endroit gardé.'),
  poserTraceur: v => { const ref = val('tr-ref'); delete S.V['tr-ref']; return agit('poserTraceur', { num: v, ref }, 'Traceur', ref ? 'Traceur posé sur ' + v + '.' : 'Traceur retiré.'); },
  async cleTraceurs() { const r = await agit('cleTraceurs', {}, 'Traceurs'); if (r) ouvre(dialogues.cle(r.secret, 'Clé des traceurs', 'au fabricant des traceurs')); },
  signaler: v => ouvre(dialogues.probleme(S, par(v))),
  async signalerOk(v) {
    const f = $('p-photo').files[0], adresse = par(v).adresse, d = { id: v, type: val('p-type'), note: val('p-note') }, aVide = val('p-vide') === 'oui';
    if (aVide && !f) { dit('Prends une photo : elle sert de preuve au passage à vide.'); return; }
    if (f) try { const photo = await Photos.garde(S.E.moi.id, v, 'Problème', f); if (aVide) d.passage = { photo }; } catch (e) { dit(e.message); return; }
    await agit('signaler', d, 'Problème à ' + adresse, aVide ? 'Passage à vide noté.' : 'Problème signalé.');
    if (f) S.photos = await Photos.enAttente(S.E.moi.id);
  },
  point: v => { S.F.point = v; dessine(); },
  zoom: v => { v === '0' ? recadre() : zoome(Number(v)); dessine(); },
  async placerDepot() { if (await agit('placerDepot', { adresse: val('depot') }, 'Dépôt', () => (S.E.depot.ou ? 'Dépôt placé à ' + S.E.depot.ou.ville + '.' : 'Adresse enregistrée, mais sa commune est introuvable. Vérifie le code postal.'))) { vide('depot'); recadre(); dessine(); } },
  async ouvrirTicket() { if (await agit('ouvrirTicket', { sujet: val('tn-sujet'), commande: val('tn-commande') || null, texte: val('tn-texte') }, 'Demande', 'Demande envoyée. La réponse arrivera ici.')) { vide('tn-sujet', 'tn-commande', 'tn-texte'); dessine(); } },
  async repondreTicket(v) { if (await agit('repondreTicket', { id: v, texte: val('tk-' + v) }, 'Message', 'Message envoyé.')) { vide('tk-' + v); dessine(); } },
  fermerTicket: v => agit('fermerTicket', { id: v }, 'Demande', 'Demande terminée.'),
  async scan(v) {
    ouvre(dialogues.scan());
    try {
      const arrete = await scanne($('video'), n => { if (!n) return; dlg.close(); lue(v, n); }, dit);
      if (dlg.open && $('video')) eteint = arrete; else arrete();
    } catch (e) { dlg.close(); taper(v); dit(e.message); }
  },
  main: v => { S.V['main-' + v] = '1'; dessine(); $('kg-' + v)?.focus(); },
  async cleBascule() { const r = await agit('brancherBascule', {}, 'Bascule'); if (r) ouvre(dialogues.cle(r.secret)); },
  async peserPlein(v) { if (auto(v)) { await agit('peserPlein', { id: v, bascule: true }, 'Poids plein', 'Poids plein enregistré.'); return; } const kg = poids('kg-' + v); if (!Number.isInteger(kg) || kg < 1) { dit('Tape le poids en kg.'); return; } if (await agit('peserPlein', { id: v, kg }, `Poids plein ${kg} kg`, 'Poids plein enregistré.')) { vide('kg-' + v); dessine(); } },
  async peserVide(v, k) {
    const c = par(v), kg = poids('kg-' + v);
    if (auto(v)) { await agit('peserVide', { id: v, bascule: true, constate: val('dc-' + v) || c.dechet, bonEtat: k === 'oui' }, 'Poids vide', 'Bon de pesée créé.'); return; }
    if (!Number.isInteger(kg) || kg < 1) { dit('Tape le poids en kg.'); return; }
    if (kg >= c.plein) { dit('Le poids vide doit être plus petit que le poids plein.'); return; }
    if (await agit('peserVide', { id: v, kg, constate: val('dc-' + v) || c.dechet, bonEtat: k === 'oui' }, `Poids vide ${kg} kg`, 'Bon de pesée créé.')) vide('kg-' + v, 'dc-' + v);
  },
  correction: v => ouvre(dialogues.correction(S, par(v))),
  correctionOk(v) {
    const c = par(v), p = peutCorriger(S, c), d = { id: v }, met = (id, k, lit = x => x) => { const e = $(id); if (e && lit(e.value.trim()) !== lit(e.defaultValue ?? '')) d[k] = lit(e.value.trim()); };
    if (p.dossier) {
      met('cr-adresse', 'adresse'); met('cr-nom', 'contactNom'); met('cr-tel', 'contactTel');
      if ($('cr-vol') && Number(val('cr-vol')) !== c.vol) d.vol = Number(val('cr-vol'));
      if ($('cr-dechet') && val('cr-dechet') !== c.dechet) d.dechet = val('cr-dechet');
      if ($('cr-prix')) { const n = val('cr-prix').replace(/\s/g, ''); if (!/^\d+$/.test(n)) { dit('Tape le prix en euros entiers.'); return; } if (Number(n) !== c.prix || d.vol || d.dechet) d.prix = Number(n); }
    }
    if (p.pose) { met('cr-num', 'num'); met('cr-jour', 'jourPose'); }
    if (Object.keys(d).length === 1) { dit('Rien n’a changé.'); return; }
    return agit('corriger', d, 'Correction', 'Correction enregistrée.');
  },
  annulerPose: v => ouvre(dialogues.annulerPose(par(v))),
  annulerPoseOk: v => agit('annulerPose', { id: v }, 'Annuler la pose', 'Pose annulée. La benne est libre et la commande est à poser.'),
  vider: v => ouvre(dialogues.vider(S, par(v))),
  viderOk(v) {
    const d = { id: v, exutoire: val('vi-ou'), plein: poids('vi-plein'), vide: poids('vi-vide'), ticket: val('vi-ticket'), constate: val('vi-dechet'), bonEtat: val('vi-etat') === 'oui' };
    if (!d.exutoire) { dit('Choisis où tu as vidé la benne.'); return; }
    if (![d.plein, d.vide].every(n => Number.isInteger(n) && n > 0)) { dit('Tape les deux poids en kg.'); return; }
    if (d.vide >= d.plein) { dit('Le poids vide doit être plus petit que le poids plein.'); return; }
    return agit('viderExutoire', d, `Vidage de ${par(v).num}`, r => `Vidage enregistré, ${r.net} kg net.`);
  },
  exutoire: v => ouvre(dialogues.exutoire(S, S.E.exutoires.find(e => e.id === v))),
  exutoireOk: v => agit('enregistrerExutoire', { ...(v ? { id: v } : {}), nom: val('xu-nom'), siret: val('xu-siret'), adresse: val('xu-adresse'), traitements: Object.fromEntries(Object.keys(S.E.dechets).map(k => [k, { code: val('xu-c-' + k), final: val('xu-f-' + k) }])) }, 'Exutoire', 'Exutoire enregistré.'),
  retirerExutoire: v => agit('retirerExutoire', { id: v }, 'Exutoire', 'Site retiré. Les vidages passés restent.'),
  corriger: v => ouvre(dialogues.corriger(S, par(v))),
  corrigerOk: v => agit('corrigerPesee', { id: v, plein: poids('co-plein'), vide: poids('co-vide'), constate: val('co-dechet'), ...($('co-ticket') ? { exutoire: val('co-exutoire'), ticket: val('co-ticket') } : {}) }, 'Correction', 'Bon corrigé.'),
  // Plateforme, documents, matière et relevé
  suspendre: v => ouvre(dialogues.suspendre(S.E.prestataires.find(p => p.id === v))),
  suspendreOk: v => agit('suspendre', { id: v, motif: val('su-motif') }, 'Suspendre', 'Entreprise suspendue.'),
  reactiver: v => agit('reactiver', { id: v }, 'Suspension', 'Suspension levée.'),
  docOui: v => agit('traiterDocument', { id: v, ok: true }, 'Document', 'Document validé.'),
  docNon: v => ouvre(dialogues.refusDoc(v)),
  docNonOk: v => agit('traiterDocument', { id: v, ok: false, motif: val('rd-motif') }, 'Document', 'Document refusé.'),
  async tauxConfreres() { const t = val('taux-c').replace(',', '.'), n = Number(t); if (!t || !Number.isFinite(n)) { dit('Entre un pourcentage.'); return; } if (await agit('fixerCommissionConfreres', { taux: n }, 'Commission', 'Taux enregistré.')) { vide('taux-c'); dessine(); } },
  // Facturation
  brouillon: v => { S.F.brouillon = v; dessine(); scrollTo(0, 0); },
  preparerMois: v => agit('preparerMois', { mois: v }, 'Facturation', 'Mois préparé.'),
  abonnement: v => ouvre(dialogues.abonnement(S, S.B.loueurs.find(l => l.id === v))),
  tarifLoueur: v => ouvre(dialogues.tarifLoueur(S, S.B.loueurs.find(l => l.id === v))),
  choisirTarif: v => agit('choisirTarif', { id: v, par: val('tl-par') }, 'Abonnement', 'Grille enregistrée.'),
  convenirPrix(v) {
    const p = val('tl-prix');
    if (!/^\d+$/.test(p)) { dit('Tape le prix convenu, sans virgule.'); return; }
    return agit('convenirPrix', { id: v, prix: Number(p), depuis: val('tl-depuis') }, 'Abonnement', 'Prix enregistré.');
  },
  abonner: v => agit('abonner', { id: v, depuis: val('ab-depuis') }, 'Abonnement', 'Abonnement démarré.'),
  arreterAbonnement: v => agit('arreterAbonnement', { id: v }, 'Abonnement', 'Abonnement arrêté.'),
  async fixerAbonnement(par) {
    const K = S.B.exemples.grilles[par].paliers.map((_, i) => [`ab-${par}-max-${i}`, `ab-${par}-prix-${i}`]), fin = `ab-${par}-audela`, ids = [...K.flat(), fin];
    if (ids.some(id => !(id === fin ? /^\d*$/ : /^\d+$/).test(val(id)))) { dit('Remplis chaque palier, sans virgule.'); return; }
    if (await agit('fixerAbonnement', { par, paliers: K.map(([max, prix]) => ({ max: Number(val(max)), prix: Number(val(prix)) })), audela: val(fin) ? Number(val(fin)) : null }, 'Abonnement', 'Prix enregistrés.')) { vide(...ids); dessine(); }
  },
  choisirGrille: v => agit('choisirGrille', { par: v }, 'Abonnement', 'Grille enregistrée.'),
  async noterFacturation() { const K = ['raison', 'siren', 'adresse', 'tva']; if (await agit('noterFacturation', Object.fromEntries(K.map(k => [k, val('fi-' + k)])), 'Facturation', 'Enregistré.')) { vide(...K.map(k => 'fi-' + k)); dessine(); } },
  async deposer(v) {
    const f = $('do-f-' + v).files[0], expire = val('do-d-' + v);
    if (!f) { dit('Choisis le fichier.'); return; }
    if (!expire) { dit('Indique sa date de fin de validité.'); return; }
    if (f.size > 10 * 1024 * 1024) { dit('Ce fichier dépasse 10 Mo.'); return; }
    dit('Envoi du document…');
    try { await envoieFichier('/api/document?' + new URLSearchParams({ type: v, expire, nom: f.name }), f); } catch (e) { dit(e.message); return; }
    vide('do-d-' + v); await recharge(); dit('Document déposé. Il sera contrôlé par la plateforme.');
  },
  async sortirMatiere() { const n = poids('so-kg'); if (!Number.isInteger(n) || n < 1) { dit('Tape la quantité en kg.'); return; } if (await agit('sortirMatiere', { dechet: val('so-d'), kg: n, camion: val('so-c') || null, ...(val('so-x') ? { exutoire: val('so-x'), ticket: val('so-t') } : { vers: val('so-v') }) }, 'Sortie', 'Sortie enregistrée.')) { vide('so-kg', 'so-v', 'so-t'); dessine(); } },
  bilanCopier: () => copieTable(tableBilan(S, S.B)),
  registreCopier: () => copieTable(table(S.G)),
  registreFichier() {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([csv(table(S.G))], { type: 'text/csv;charset=utf-8' }));
    a.href = url; a.download = `registre-${S.G.type}-${S.G.periode}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  async registreIdentite() { const K = ['raison', 'siret', 'adresse', 'recepisse', 'traitement']; if (await agit('reglerRegistre', Object.fromEntries(K.map(k => [k, val('rg-' + k)])), 'Registre', 'Enregistré.')) vide(...K.map(k => 'rg-' + k)); },
  copierReleve() { const { L } = lignesReleve(S), prix = L[0] && 'total' in L[0]; return copieTable([['Chantier', 'Client', 'Bon', 'Date', 'Déchet', 'Net kg', ...(prix ? ['Total HT'] : [])], ...L.map(c => [c.adresse, S.E.clients?.find(x => x.id === c.client)?.nom ?? S.E.moi.entreprise, c.ref, new Date(dateReleve(c)).toLocaleDateString('fr-FR'), c.net ? S.E.dechets[c.constate] : 'Annulée, passage à vide', c.net ?? 0, ...(prix ? [c.total] : [])])]); },
  copier() {
    const L = S.commandes.filter(c => c.net), d = S.E.dechets, prix = L.some(c => 'total' in c);
    return copieTable([['Bon', 'Date', 'Adresse', 'Benne', 'Déchet', 'Plein kg', 'Vide kg', 'Net kg', ...(prix ? ['Total HT'] : [])], ...L.map(c => [c.ref, new Date(c.peseLe).toLocaleDateString('fr-FR'), c.adresse, c.num, d[c.constate], c.plein, c.vide, c.net, ...(prix ? [c.total ?? ''] : [])])]);
  },

  // Clients
  async ouvreClient(v) { S.F.client = v; S.C = null; dessine(); scrollTo(0, 0); if (v) { await chargeClient(); dessine(); } },
  async enregistrerClient(v) {
    const c = S.E.clients.find(x => x.id === v), d = changements(S, c, id => $(id)?.value.trim());
    if (typeof d === 'string') { dit(d); return; }
    if (!await agit('modifierClient', d, 'Fiche client', 'Fiche enregistrée. Les commandes déjà passées gardent leur prix.')) return;
    for (const k of Object.keys({ nom: 1, ...d.facturation, ...d.tarifs })) vide(cleChamp(c, k));
    await chargeClient(); dessine();
  },
  // Historique
  async histo(v) { S.F.histo = v; S.F.histoN = 30; vide('hi-q'); dessine(); await chargeHisto(); dessine(); },
  async histoPlus() { S.F.histoN += 60; await chargeHisto(); dessine(); },
  async histoChantier(v) { S.F.histo = 'commandes'; S.F.histoN = 30; S.V['hi-q'] = v; await chargeHisto(); dessine(); scrollTo(0, 0); },
  async fiche(v, k) {
    if (dlg.open) dlg.close();
    if (S.vue !== 'historique') { S.vue = 'historique'; S.F.pile = []; }
    S.F.pile.push({ type: k, id: v }); S.fiche = S.trajet = null; S.F.jours = 14; dessine(); scrollTo(0, 0);
    await chargeHisto(); dessine();
  },
  async retour() { S.F.pile.pop(); S.trajet = null; if (!S.F.pile.length) S.fiche = null; dessine(); await (S.vue === 'trajets' ? chargeTrajets() : chargeHisto()); dessine(); },
  joursPlus: () => { S.F.jours = (S.F.jours ?? 14) + 30; dessine(); },
  trajet: v => ouvreTrajet({ suivi: v }),
  trajetBenne: (v, k) => ouvreTrajet({ benne: k, jour: v }),
  async noterEntretien(v, k) { const note = $('en-note').value.trim(); if (!note) { dit('Écris ce qui a été fait.'); return; } if (await agit('noterEntretien', { [k]: v, note }, 'Entretien', 'Entretien noté.')) { vide('en-note'); dessine(); } },
  async ajouterCamion() { if (await agit('ajouterCamion', { nom: val('cm-nom'), plaque: val('cm-plaque') }, 'Camion', 'Camion ajouté.')) { vide('cm-nom', 'cm-plaque'); dessine(); } },
  retirerCamion: v => agit('retirerCamion', { camion: v }, 'Camion', 'Camion retiré. Son historique reste ici.'),
  camions: () => ouvre(dialogues.camions(S)),
  choisirCamion: v => agit('choisirCamion', { camion: v }, 'Camion du jour', 'Camion choisi.'),
  zoomTrace: v => zoomeFiche(Number(v)),

  // Pistes
  async pistesVue(v) { S.F.pistes = v; S.F.pistesN = 30; await chargePistes(); dessine(); },
  async pistesPlus() { S.F.pistesN += 30; await chargePistes(); dessine(); },
  pistesZone(v, k) {
    const { rayon, types } = S.P.zone, T = types.includes(v) ? types.filter(x => x !== v) : [...types, v];
    return agit('reglerPistes', k === 'rayon' ? { rayon: Number(v), types } : { rayon, types: T }, 'Ma zone');
  },
  pisteContactee: v => ouvre(dialogues.contactee(chantier(v))),
  pisteContacteeOk: v => agit('suivrePiste', { ref: v, statut: 'contactee', note: val('pi-note') }, 'Piste', 'Enregistré.'),
  pisteSansInteret: v => agit('suivrePiste', { ref: v, statut: 'sans_interet' }, 'Piste', 'Écartée. Tu peux la retrouver dans « Écartées ».'),
  pisteRemettre: v => agit('suivrePiste', { ref: v, statut: 'contacter' }, 'Piste', 'Remise dans « À contacter ».'),
  pisteRefus: v => ouvre(dialogues.refus(chantier(v))),
  pisteRefusOk: v => agit('refusPiste', { ref: v }, 'Refus', 'Refus noté. Cette entreprise ne te sera plus proposée.'),
  leverRefus: v => agit('leverRefus', { siren: v }, 'Refus', 'Refus annulé.'),

  // Place de marché
  async marcheVue(v) { S.F.marche = v; vide('ma-filtre'); await chargeMarche(); dessine(); },
  async lotNouveau() { S.V['ma-d'] = val('so-d'); S.F.maSens = 'offre'; S.F.maObjet = 'matiere'; va('marche'); await chargeMarche(); dessine(); if ($('det-lot')) { $('det-lot').open = true; $('det-lot').scrollIntoView(); } },
  async lotPublier() {
    const objet = $('ma-d') ? 'matiere' : $('ma-vol') ? 'benne' : 'camion', kg = poids('ma-kg'), brut = val('ma-prix').replace(/[\s€]/g, ''), prix = Number(brut), sens = S.F.maSens ?? 'offre';
    if (objet === 'matiere' && (!Number.isInteger(kg) || kg < 1)) { dit('Tape la quantité en kg.'); return; }
    if (!brut || !Number.isInteger(prix) || prix < 0) { dit('Tape le prix du lot en euros, sans centimes. Écris 0 si c’est gratuit.'); return; }
    const nombre = id => { const t = val(id).replace(/\s/g, ''); return t ? Number(t) : null; };
    const quoi = objet === 'matiere' ? { dechet: $('ma-d').value, kg, ...(sens === 'offre' ? { regime: $('ma-regime').value } : {}) } : { ...(objet === 'benne' ? { vol: Number($('ma-vol').value), nombre: nombre('ma-nombre') } : { systeme: $('ma-systeme').value, km: nombre('ma-km') }), ...(sens === 'offre' ? { etat: $('ma-etat').value, annee: nombre('ma-annee') } : {}) };
    const d = { sens, objet, ...quoi, ville: val('ma-ville'), tel: val('ma-tel'), note: val('ma-note'), prix: objet === 'matiere' && S.F.maPaie === 'vendeur' && prix ? -prix : prix, ...(sens === 'offre' ? { portee: S.F.maPortee ?? 'tous' } : {}) };
    if (await agit('publierLot', d, 'Annonce', 'Annonce publiée.')) { vide('ma-kg', 'ma-prix', 'ma-note', 'ma-d', 'ma-nombre', 'ma-annee', 'ma-km'); $('det-lot').open = false; await A.marcheVue('miens'); scrollTo(0, 0); }
  },
  lotReserver: v => ouvre(dialogues.lotReserver(S, S.Q.lots.find(l => l.id === v))),
  async lotReserverOk(v) { if (await agit('reserverLot', { id: v, tel: val('ma-tel2') }, 'Réservation', 'Réservé. Le contact est dans « Mes annonces ».')) await A.marcheVue('miens'); },
  lotParti: v => ouvre(dialogues.lotParti(S, S.Q.lots.find(l => l.id === v))),
  lotPartiOk: v => agit('conclureLot', { id: v, ...($('ma-reel') ? { kg: poids('ma-reel') } : {}) }, 'Départ', 'Départ confirmé.'),
  lotLiberer: v => agit('libererLot', { id: v }, 'Réservation', 'Réservation annulée. L’annonce est de nouveau ouverte.'),
  lotRetirer: v => agit('retirerLot', { id: v }, 'Annonce', 'Annonce retirée.'),
  marcheOuvrir: v => agit('ouvrirMarche', { ouvert: v === '1' }, 'Place de marché', v === '1' ? 'Place de marché ouverte.' : 'Place de marché fermée.'),
  annonceRetirer: v => ouvre(dialogues.annonceRetirer(S, S.Q.lots.find(l => l.id === v))),
  annonceRetirerOk: v => agit('retirerLot', { id: v, motif: val('ma-motif') }, 'Annonce', 'Annonce retirée.'),

  // Loueurs à démarcher
  async prospectsVue(v) { S.F.prospects = v; S.F.prospectsN = 30; await chargeProspects(); dessine(); },
  async prospectsPlus() { S.F.prospectsN += 30; await chargeProspects(); dessine(); },
  prospectContacte: v => ouvre(dialogues.prospectContacte(loueur(v))),
  prospectContacteOk: v => agit('suivreProspect', { siren: v, statut: 'contactee', note: val('pr-note') }, 'Loueur', 'Enregistré.'),
  prospectSansInteret: v => agit('suivreProspect', { siren: v, statut: 'sans_interet' }, 'Loueur', 'Écarté. Tu peux le retrouver dans « Écartés ».'),
  prospectRemettre: v => agit('suivreProspect', { siren: v, statut: 'contacter' }, 'Loueur', 'Remis dans « À contacter ».'),
  prospectRefus: v => ouvre(dialogues.prospectRefus(loueur(v))),
  prospectRefusOk: v => agit('refusProspect', { siren: v }, 'Refus', 'Refus noté. Cette entreprise ne sera plus proposée.'),
  leverRefusProspect: v => agit('leverRefusProspect', { siren: v }, 'Refus', 'Refus annulé. L’entreprise reviendra au prochain chargement de la liste.'),

  // Acheter
  achatVol: v => { S.F.achatVol = Number(v); vide(...champsAchat(false)); dessine(); },
  achatRemettre: () => { vide(...champsAchat(true)); dessine(); },

  // Racheter une exploitation
  achatVue: v => { S.F.achatVue = v; S.F.cible = ''; dessine(); },
  cible: v => { S.F.cible = v; vide(...champsRachat); dessine(); scrollTo(0, 0); },
  async cibleRelire(v) {
    dit('Lecture des registres…');
    try { const { id } = await appel('POST', '/api/cible', { siren: v }); await chargeAchat(); S.F.cible = id; dessine(); dit('Registres lus.'); return id; } catch (e) { dit(e.message); return null; }
  },
  async cibleChercher() { const n = val('ra-siren').replace(/\D/g, ''); if (n.length !== 9) { dit('Le SIREN a 9 chiffres.'); return; } vide(...champsRachat); if (await A.cibleRelire(n)) { vide('ra-siren'); scrollTo(0, 0); } },
  cibleGarder(v, exercices) {
    const c = S.X.cibles.find(x => x.id === v), h = hypotheses(S);
    if (!h) { dit('Un chiffre de la simulation est illisible.'); return null; }
    return agit('noterCible', { id: v, hypotheses: h, exercices: exercices ?? c.prive.exercices ?? [], note: val('ra-note') || (S.V['ra-note'] === undefined ? c.prive.note ?? '' : '') }, 'Simulation', 'Enregistré.');
  },
  cibleSansFec: () => majExercices([]),
  cibleEffacer: v => ouvre(dialogues.effacerCible(S.X.cibles.find(x => x.id === v))),
  async cibleEffacerOui(v) { if (await agit('effacerCible', { id: v }, 'Effacer', 'Exploitation effacée.')) { S.F.cible = ''; vide(...champsRachat); dessine(); } },

  // Ventes à surveiller
  async ventesVue(v) { S.F.ventes = v; S.F.ventesN = 30; await chargeAchat(); dessine(); },
  async ventesPlus() { S.F.ventesN = (S.F.ventesN ?? 30) + 30; await chargeAchat(); dessine(); },
  async ventesRayon(v) { S.F.ventesRayon = Number(v); await chargeAchat(); dessine(); },
  venteSuivre: v => ouvre(dialogues.suivreVente(S.W.ventes.find(x => x.ref === v))),
  venteSuivreOk: v => agit('suivreVente', { ref: v, statut: 'suivie', note: val('ve-note') }, 'Vente', 'Enregistré.'),
  venteEcarter: v => agit('suivreVente', { ref: v, statut: 'ecartee' }, 'Vente', 'Écartée. Tu peux la retrouver dans « Écartées ».'),
  venteRemettre: v => agit('suivreVente', { ref: v, statut: 'regarder' }, 'Vente', 'Remise dans « À regarder ».'),
  async venteAjouter() {
    const p = val('ve-prix').replace(/[\s€]/g, '').replace(',', '.');
    if (p && !Number.isFinite(Number(p))) { dit('Le prix est illisible.'); return; }
    if (await agit('ajouterVente', { nom: val('ve-nom'), lieu: val('ve-lieu'), siren: val('ve-siren'), prix: p ? Number(p) : null, url: val('ve-url') }, 'Vente', 'Vente ajoutée.')) { vide('ve-nom', 've-lieu', 've-siren', 've-prix', 've-url'); S.F.ventes = 'regarder'; await chargeAchat(); dessine(); }
  },
  venteEffacer: v => ouvre(dialogues.effacerVente(S.W.ventes.find(x => x.ref === v))),
  venteEffacerOui: v => agit('effacerVente', { ref: v }, 'Effacer', 'Vente effacée.'),
  async venteEtudier(v) {
    const x = S.W.ventes.find(x => x.ref === v), id = await A.cibleRelire(x.siren);
    if (!id) return;
    S.F.achatVue = 'rachat'; vide(...champsRachat);
    if (x.prix && S.X.cibles.find(c => c.id === id).prive.hypotheses?.prix === undefined) S.V['ra-prix'] = String(x.prix);
    dessine(); scrollTo(0, 0);
  },

  // Parc, équipe, réglages
  filtre: v => { S.F.filtre = S.F.filtre === v ? '' : v; dessine(); },
  async ajouterBennes() { const n = val('b-num'), nb = Number(val('b-nb') || 1); if (await agit('ajouterBennes', { num: n, vol: Number(val('b-vol') || 8), nb }, 'Bennes', nb > 1 ? nb + ' bennes ajoutées.' : 'Benne ajoutée.')) { vide('b-num', 'b-nb'); dessine(); } },
  benne: v => ouvre(dialogues.benne(S, v)),
  etiquetteNeuve: v => ouvre(dialogues.etiquetteNeuve(S, v)),
  renouvelerEtiquette: v => agit('renouvelerEtiquette', { num: v }, 'Étiquette', 'Nouvelle étiquette prête à imprimer.'),
  retirerBenne: v => agit('retirerBenne', { num: v }, 'Retirer', 'Benne retirée du parc.'),
  remettreBenne: v => agit('remettreBenne', { num: v }, 'Contrôle', 'Benne remise au parc.'),
  imprimer: () => print(),
  qui: v => { S.F.qui = v; S.F.profils = []; dessine(); },
  profil: v => { S.F.profils = S.F.qui === 'client' ? [v] : S.F.profils.includes(v) ? S.F.profils.filter(x => x !== v) : [...S.F.profils, v]; if (dlg.open) ouvre(dialogues.personne(S)); else dessine(); },
  async inviter() {
    const cl = S.F.qui === 'client';
    if (cl && !val('i-client')) { dit('Choisis le client.'); return; }
    const r = await agit('inviter', { nom: val('i-nom'), email: val('i-email'), profils: S.F.profils, client: cl ? val('i-client') : null }, 'Invitation');
    if (r) { vide('i-nom', 'i-email'); S.F.profils = []; dessine(); if (r.lien) ouvre(dialogues.lien(r.lien)); else dit(`${r.collegue} a maintenant accès à cette activité, avec son compte habituel.`); }
  },
  personne: v => { S.personne = S.E.equipe.find(p => p.id === v); S.F.qui = S.personne.client ? 'client' : 'interne'; S.F.profils = [...S.personne.profils]; ouvre(dialogues.personne(S)); },
  changerProfils: () => agit('changerProfils', { id: S.personne.id, profils: S.F.profils }, 'Droits', 'Droits enregistrés.'),
  async nouveauLien() { const r = await agit('nouveauLien', { id: S.personne.id }, 'Lien'); if (r) ouvre(dialogues.lien(r.lien)); },
  retirerAcces: () => agit('retirerAcces', { id: S.personne.id }, 'Accès', 'Accès retiré.'),
  async copierLien() { try { await navigator.clipboard.writeText($('lien').value); dit('Copié.'); } catch { $('lien').select(); dit('Copie-le à la main.'); } },
  async regler() {
    const d = {};
    for (const i of document.querySelectorAll('[data-r]')) { const n = Number(i.value.trim().replace(',', '.')); if (i.value.trim() === '' || !Number.isFinite(n)) { dit('Tape un nombre.'); i.focus(); return; } d[i.dataset.r] = n; }
    if (await agit('regler', d, 'Réglages', 'Réglages enregistrés.')) for (const k of Object.keys(d)) vide('t-' + k);
  },
};

/** L'EBE et la marge repartent des nouveaux chiffres, le reste de la simulation ne bouge pas. */
async function majExercices(L) {
  const c = S.X.cibles.find(x => x.id === S.F.cible), h = hypotheses(S);
  if (!h) { dit('Un chiffre de la simulation est illisible.'); return; }
  if (await agit('noterCible', { id: c.id, hypotheses: { ...h, ebe: null, marge: null }, exercices: L, note: S.V['ra-note'] ?? c.prive.note ?? '' }, 'Chiffres du vendeur')) { vide('ra-ebe', 'ra-marge'); dessine(); }
}
async function importeFec(fichiers) {
  const c = S.X.cibles.find(x => x.id === S.F.cible), M = new Map((c.prive.exercices ?? []).map(x => [x.cloture, x]));
  for (const f of fichiers) {
    if (f.size > 200 * 1024 * 1024) throw new Error(`${f.name} dépasse 200 Mo.`);
    const n = nomFec(f.name);
    if (n && n.siren !== c.siren) throw new Error(`${f.name} est celui d’une autre entreprise, SIREN ${n.siren}.`);
    const x = lisFec(decode(await f.arrayBuffer()), f.name);
    if (!x.cloture) throw new Error(`Date de clôture introuvable dans ${f.name}.`);
    M.set(x.cloture, x);
  }
  await majExercices([...M.values()]); dit(fichiers.length > 1 ? fichiers.length + ' années importées.' : 'Année importée.');
}
for (const t of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(t, litMois);

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  // Un double appui ne doit pas envoyer deux fois
  if (b.dataset.occupe) return;
  b.dataset.occupe = '1';
  try { await A[b.dataset.a](b.dataset.v, b.dataset.k); } finally { delete b.dataset.occupe; }
});
document.addEventListener('input', e => { if (e.target.id && !['password', 'file'].includes(e.target.type)) S.V[e.target.id] = e.target.value; if (e.target.id === 'im-texte' && S.essai) { S.essai = null; $('im-bilan')?.remove(); } if (e.target.id.startsWith('ac-') && S.A) $('ac-resultat').innerHTML = resultatAchat(S); if (e.target.id.startsWith('ra-') && $('ra-resultat') && !['ra-note', 'ra-fec'].includes(e.target.id)) $('ra-resultat').innerHTML = resultatRachat(S); });
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.photo && t.files[0]) {
    try { await Photos.garde(S.E.moi.id, t.dataset.photo, t.dataset.moment, t.files[0]); } catch (x) { dit(x.message); return; }
    t.blur(); await recharge(); dit(S.photos.length ? 'Photo gardée. Elle partira dès que tu captes.' : 'Photo envoyée.');
    return;
  }
  if (t.dataset.lot && t.files[0]) {
    dit('Envoi de la photo…');
    try { await Photos.envoieLot(t.dataset.lot, t.files[0]); } catch (x) { dit(x.message); return; }
    t.blur(); await chargeMarche(); dessine(); dit('Photo ajoutée.');
    return;
  }
  if (t.id === 'im-fichier' && t.files[0]) {
    if (t.files[0].size > 250000) { dit('Ce fichier est trop gros. Enregistre seulement la feuille des bennes, en CSV.'); t.value = ''; return; }
    S.V['im-texte'] = decode(new Uint8Array(await t.files[0].arrayBuffer())); S.essai = null; t.blur(); dessine(); return;
  }
  if ((t.id === 'cr-vol' || t.id === 'cr-dechet') && $('cr-prix')) {
    const c = par(dlg.querySelector('[data-a=correctionOk]').dataset.v);
    $('cr-prix').value = prixCorrige(S, c, $('cr-vol') ? Number(val('cr-vol')) : c.vol, val('cr-dechet')); return;
  }
  if (t.id === 'ra-fec' && t.files.length) {
    dit('Lecture du fichier…');
    try { await importeFec([...t.files]); } catch (x) { dit(x.message); } finally { t.value = ''; t.blur(); }
    return;
  }
  if (t.id === 'ma-filtre') { S.V[t.id] = t.value; t.blur(); await chargeMarche(); dessine(); return; }
  if (t.id === 'mon-role') { t.blur(); await A.prendRole(t.value); return; }
  if (t.id === 'pr-region') { S.F.region = t.value; S.F.prospectsN = 30; t.blur(); await chargeProspects(); dessine(); return; }
  if (t.id === 'fa-mois') { S.V[t.id] = t.value; t.blur(); await chargeFacturation(); dessine(); return; }
  if (t.dataset.attribue) { t.blur(); await agit('attribuer', { ids: t.dataset.attribue.split(','), chauffeur: t.value || null }, 'Attribuer un arrêt', t.value ? 'Arrêt attribué.' : 'L’arrêt est de nouveau à attribuer.'); dessine(); return; }
  if (['re-mois', 're-client', 'client', 'rp-jour', 'so-x'].includes(t.id)) { S.V[t.id] = t.value; dessine(); }
  if (['bi-periode', 'bi-chantier', 'bi-client'].includes(t.id)) { S.V[t.id] = t.value; if (t.id === 'bi-client') vide('bi-chantier'); chargeBilan().then(() => S.vue === 'bilan' && dessine()); }
  if (['rg-type', 'rg-periode'].includes(t.id)) { S.V[t.id] = t.value; chargeRegistre().then(() => S.vue === 'registre' && dessine()); dessine(); }
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'f-cherche') { S.F.histoN = 30; document.activeElement?.blur(); await chargeHisto(); dessine(); return; }
  const f = e.target, b = f.querySelector('button[type=submit]'), d = Object.fromEntries(new FormData(f));
  b.disabled = true;
  try {
    if (f.id === 'f-connexion') await appel('POST', '/api/connexion', d);
    if (f.id === 'f-inscription') await appel('POST', '/api/inscription', d);
    if (f.id === 'f-lien') { await appel('POST', '/api/lien/utiliser', { jeton: S.lien.jeton, mdp: d.mdp }); history.replaceState(null, '', '/'); S.lien = null; }
    if (f.id === 'f-mdp') { await appel('POST', '/api/mot-de-passe', d); f.reset(); b.disabled = false; dit('Mot de passe changé. Tes autres appareils sont déconnectés.'); return; }
    if (f.id === 'f-reprise') { await appel('POST', '/api/reprise', d); dlg.close(); await recharge(); await A.creerCode(); return; }
    S.V = {}; S.P = null; S.R = S.Q = null; S.A = S.B = S.X = S.W = null; S.F.cible = S.F.brouillon = ''; S.vue = ''; await recharge();
  } catch (x) { b.disabled = false; dit(x.message); }
});
document.addEventListener('focusout', () => setTimeout(() => { if (attend && !occupe()) dessine(); }, 200));
const reveil = () => { if (S.E && document.visibilityState === 'visible') recharge(true); };
addEventListener('online', reveil); document.addEventListener('visibilitychange', reveil); setInterval(reveil, 20000);
// Les camions bougent : la carte se met à jour plus souvent
setInterval(() => { if (S.vue === 'carte') reveil(); }, 7000);
// Suit la bascule seulement quand son écran est ouvert
setInterval(async () => {
  if (!S.E?.basculeBranchee || S.vue !== 'bascule' || document.visibilityState !== 'visible' || !S.commandes.some(c => c.statut === 'enlevee')) return;
  const avant = JSON.stringify(S.bascule);
  try { S.bascule = await appel('GET', '/api/bascule'); } catch { S.bascule = null; }
  if (JSON.stringify(S.bascule) !== avant && !occupe()) dessine();
}, 1500);
addEventListener('offline', () => { if (S.E) { S.horsLigne = true; if (!occupe()) dessine(); } });
addEventListener('hashchange', demarre);

async function demarre() {
  for (const k of ['uw-etat', 'uw-etat-2', 'uw-etat-3', 'uw-etat-4', 'uw-etat-5']) garde(k, null);
  const jeton = location.hash.match(/^#invitation\/([\w-]+)$/)?.[1];
  if (jeton) {
    try { S.lien = { jeton, ...(await appel('POST', '/api/lien', { jeton })) }; S.entree = 'lien'; } catch (e) { S.entree = 'connexion'; dit(e.message); }
    S.E = null; S.file = null; garde(CLE_ETAT, null); dessine(); return;
  }
  const garde_ = localStorage.getItem(CLE_ETAT);
  if (garde_) { S.E = JSON.parse(garde_); S.file = creeFile(S.E.moi.id, S.E.moi.role); S.photos = await Photos.enAttente(S.E.moi.id); dessine(); }
  await recharge();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
demarre();
