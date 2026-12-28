// Règles du métier, sans base ni réseau.
export const DECHETS = { gravats: 'Gravats', melange: 'Mélange', bois: 'Bois', metaux: 'Métaux', platre: 'Plâtre', cartons: 'Cartons' };
export const VOLUMES = [8, 10, 15, 20, 30];
export const CRENEAUX = [{ nom: '7 h à 9 h', fin: 9 }, { nom: '9 h à 12 h', fin: 12 }, { nom: '14 h à 16 h', fin: 16 }];
export const DOCUMENTS = { kbis: 'Extrait Kbis', transport: 'Récépissé de transport de déchets', assurance: 'Assurance professionnelle', vigilance: 'Attestation de vigilance' };
export const SUJETS = ['Ma commande ou ma benne', 'Contester un poids ou un prix', 'L’appli ne marche pas', 'Une idée ou une remarque', 'Autre demande'];
export const MOMENTS = ['Pose', 'Enlèvement', 'Problème', 'Pesée'];
export const PROBLEMES = ['Accès impossible', 'Personne sur place', 'Benne surchargée', 'Déchet interdit ou mal trié', 'Benne abîmée', 'Autre'];

// Valeurs d'exemple, à remplacer par le prestataire.
export const REGLAGES = {
  v8: 290, v10: 330, v15: 390, v20: 450, v30: 560,
  gravats: 0, melange: 110, bois: 20, metaux: -120, platre: 90, cartons: -60,
  prio: 60, passage: 90, jours: 10, rappel: 3, location: 8,
  incGravats: 10, incAutres: 2, supGravats: 40, supAutres: 160,
  camions: 1, arretsJour: 9, prioMax: 3, auto: 1, sms: 1, suivi: 0, nomConfrere: 1,
};

/** Un nombre acceptable pour ce réglage. Seul l'écart d'un déchet peut être négatif, seules les tonnes ont des décimales. */
export const reglageValide = (k, v) => typeof v === 'number' && Number.isFinite(v) && v >= (Object.hasOwn(DECHETS, k) ? -5000 : 0) && v <= 5000 && (k.startsWith('inc') || Number.isInteger(v));

const FUSEAU = 'Europe/Paris';
// Préparer un format coûte bien plus que s'en servir : un seul de chaque.
const JOUR = new Intl.DateTimeFormat('sv-SE', { timeZone: FUSEAU }), HEURE = new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU, hour: '2-digit', hourCycle: 'h23' });
export const jourDe = t => JOUR.format(t);
export const heureDe = t => Number(HEURE.format(t));
const enDate = j => new Date(j + 'T00:00:00Z');
export const plus = (j, n) => { const d = enDate(j); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/**
 * Une commande close depuis plus de 90 jours passe aux archives, par mois entiers pour que le relevé d'un mois reste complet.
 * Renvoie l'instant avant lequel tout est archivé. Deux heures de marge couvrent le décalage avec l'heure de Paris.
 */
export const archivesAvant = t => Date.parse(jourDe(t - 90 * 864e5).slice(0, 8) + '01T00:00:00Z') - 72e5;
/** Dimanche de Pâques, calendrier grégorien (algorithme de Meeus). */
const paques = a => {
  const g = a % 19, s = Math.floor(a / 100), r = a % 100, e = (19 * g + s - Math.floor(s / 4) - Math.floor((s - Math.floor((s + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (s % 4) + 2 * Math.floor(r / 4) - e - (r % 4)) % 7, n = e + l - 7 * Math.floor((g + 11 * e + 22 * l) / 451) + 114;
  return `${a}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
};
const FIXES = ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'], feries = new Map();
/** Les 11 jours fériés nationaux. Ceux propres à l'Alsace-Moselle et à l'outre-mer n'y sont pas. */
export const ferie = j => {
  const a = j.slice(0, 4);
  if (!feries.has(a)) { const p = paques(Number(a)); feries.set(a, new Set([...FIXES.map(x => a + '-' + x), ...[1, 39, 50].map(n => plus(p, n))])); }
  return feries.get(a).has(j);
};
export const ouvre = j => enDate(j).getUTCDay() % 6 !== 0 && !ferie(j);
export const ecart = (a, b) => Math.round((enDate(b) - enDate(a)) / 864e5);
export const ouvreSuivant = j => { do j = plus(j, 1); while (!ouvre(j)); return j; };

const creneauOuvert = (j, i, t) => j !== jourDe(t) || heureDe(t) < CRENEAUX[i].fin - 1;
export function joursReservables(t, n = 10) {
  const L = [];
  for (let j = jourDe(t); L.length < n; j = plus(j, 1))
    if (ouvre(j) && CRENEAUX.some((_, i) => creneauOuvert(j, i, t))) L.push(j);
  return L;
}

const OCCUPE = ['posee', 'pleine', 'enlevee'], DEMANDE = ['attente', 'proposee', 'acceptee'];
export const occupe = c => OCCUPE.includes(c.statut);
const source = (c, commandes) => c.echangeDe && commandes.find(x => x.id === c.echangeDe && x.statut === 'pleine');

/**
 * Bennes encore promettables pour un volume et un jour.
 * Une benne revient au plus tôt le jour ouvré qui suit son enlèvement ; sans enlèvement demandé, on ne compte pas dessus.
 * On vérifie aussi les jours suivants, pour ne pas prendre une benne déjà promise plus tard.
 * ferme : ne compter que les commandes acceptées, sinon deux demandes en attente se bloquent l'une l'autre.
 */
export function disponibles({ bennes, commandes }, vol, jour, t, { sauf, ferme = false } = {}) {
  const auj = jourDe(t), prises = new Set(commandes.filter(occupe).map(c => c.benne));
  const parc = bennes.filter(b => b.vol === vol && b.etat === 'ok'), libres = parc.filter(b => !prises.has(b.id)).length;
  const ids = new Set(parc.map(b => b.id));
  const retours = commandes.filter(c => ids.has(c.benne) && (c.statut === 'pleine' || c.statut === 'enlevee'))
    .map(c => ouvreSuivant(c.statut === 'pleine' && c.enlJour > auj ? c.enlJour : auj));
  const besoins = commandes.filter(c => c.vol === vol && c.id !== sauf && (ferme ? c.statut === 'acceptee' : DEMANDE.includes(c.statut)));
  return Math.min(...[jour, ...besoins.map(c => c.jour).filter(j => j > jour)]
    .map(j => libres + retours.filter(r => r <= j).length - besoins.filter(c => c.jour <= j).length));
}

/** Le client attend la première benne libre, jusqu'à fileMax. Passé ce jour, la commande redevient une demande à traiter. */
export const enFile = (c, jour) => c.statut === 'attente' && !!c.fileMax && c.fileMax >= jour;
export const FILE_MAX = 60;
/** Commandes qu'un même client peut avoir en file chez un loueur. Chacune est relue à chaque changement du planning. */
export const FILE_CLIENT = 20;
/**
 * Premier passage possible pour une commande en file, ou null. Jamais le jour même : le client doit être prévenu avant.
 * Les demandes arrivées avant elle gardent leur benne, celles arrivées après ne comptent pas.
 */
export function placeEnFile({ bennes, commandes, reglages }, c, t) {
  const devant = commandes.filter(x => x.statut !== 'attente' || x.cree < c.cree || (x.cree === c.cree && x.id < c.id)), p = { bennes, commandes, reglages };
  for (const jour of joursReservables(t)) {
    if (jour === jourDe(t) || jour < c.jour || jour > c.fileMax) continue;
    // La benne d'abord : sans elle, inutile de chercher un créneau.
    if (disponibles({ bennes, commandes: devant }, c.vol, jour, t, { sauf: c.id }) < 1) continue;
    const creneau = CRENEAUX.findIndex((_, i) => !empechement(p, { jour, creneau: i, prio: false, sol: c.sol, sauf: c.id }, t));
    if (creneau >= 0) return { jour, creneau };
  }
  return null;
}

// Un échange plein contre vide ne compte que pour un arrêt. Une commande en file n'a pas encore de jour de passage.
export const arrets = (commandes, jour, sauf) => commandes.filter(c => c.id !== sauf &&
  (c.statut === 'pleine' ? c.enlJour === jour : DEMANDE.includes(c.statut) && !c.fileMax && c.jour === jour && !source(c, commandes))).length;
export const prioritaires = (commandes, jour, sauf) => commandes.filter(c => c.id !== sauf &&
  (c.statut === 'pleine' ? c.enlPrio && c.enlJour === jour : DEMANDE.includes(c.statut) && c.prio && c.jour === jour && !source(c, commandes))).length;

/** Renvoie la raison pour laquelle un passage est impossible, ou null. */
export function empechement({ commandes, reglages }, { jour, creneau, prio, sol, sauf }, t) {
  if (!joursReservables(t).includes(jour)) return 'Cette date n’est pas réservable.';
  if (!CRENEAUX[creneau] || !creneauOuvert(jour, creneau, t)) return 'Ce créneau est passé.';
  if (sol === 'rue' && jour === jourDe(t)) return 'Sur la rue, l’autorisation de la mairie ne s’obtient pas le jour même.';
  if (arrets(commandes, jour, sauf) >= reglages.camions * reglages.arretsJour) return 'Les camions sont complets ce jour-là.';
  if (prio && prioritaires(commandes, jour, sauf) >= reglages.prioMax) return 'Les places prioritaires sont prises ce jour-là.';
  return null;
}

export const prixCommande = (r, { dechet, vol, prio }) => r['v' + vol] + r[dechet] + (prio ? r.prio : 0);
export const termes = (r, dechet) => ({
  joursInclus: r.jours, locJour: r.location,
  tonnesIncluses: dechet === 'gravats' ? r.incGravats : r.incAutres, prixSup: dechet === 'gravats' ? r.supGravats : r.supAutres,
});
export const locationDue = (c, t) => Math.max(0, ecart(jourDe(c.poseLe), jourDe(t)) - c.joursInclus) * c.locJour;

/** Le client paie les termes de sa commande, sauf si le déchet constaté n'est pas celui annoncé. */
export function pesee(c, reglages, plein, vide, constate) {
  const net = plein - vide, juste = constate === c.dechet, x = juste ? c : termes(reglages, constate);
  return {
    plein, vide, net, constate,
    surpoids: Math.round(Math.max(0, net / 1000 - x.tonnesIncluses) * x.prixSup),
    tri: juste ? 0 : Math.max(0, reglages[constate] - reglages[c.dechet]),
  };
}
/** Ce que le poids ajoute au prix du confrère, d'après ce qu'il a accepté. */
export const surpoidsConfrere = (b, net) => (b.tonnes === null ? 0 : Math.round(Math.max(0, net / 1000 - b.tonnes) * b.prixSup));
/** Une commande annulée ne coûte que les passages à vide déjà facturés. */
export const total = c => (c.statut === 'annulee' ? 0 : c.prix + c.location + c.surpoids + c.tri + c.prixPrioEnl) + (c.prixVide ?? 0);
/** Commission sur une affaire apportée, en euros, au centime près. null tant que le taux n'est pas fixé. */
export const commission = (prix, taux) => (taux === null ? null : Math.round(prix * taux) / 100);
export const cleBenne = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Mobile français en format international, ou null. */
export function mobile(tel) {
  const n = String(tel ?? '').replace(/[\s.()-]/g, '').replace(/^(\+|00)33(0)?/, '0');
  return /^0[67]\d{8}$/.test(n) ? '33' + n.slice(1) : null;
}
