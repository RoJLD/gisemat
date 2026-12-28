import { droitsDe } from './droits.js';
import { jourDe } from './metier.js';
import { COMMANDE, executant } from './visible.js';
import { siretValide } from './clients.js';
import { finalDe, FINALS, TRAITEMENTS } from './exutoires.js';
import { reglagesDe } from './actions.js';
import { receveur, vendeur } from './marche.js';
import { Refus } from './refus.js';

// Les colonnes suivent l'arrêté du 31 mai 2021 : article 1 (entrants), article 2 (sortants), article 3 (transport).
// https://aida.ineris.fr/reglementation/arrete-310521-fixant-contenu-registres-dechets-terres-excavees-sediments-mentionnes

/** Les codes et leurs titres dans la liste européenne des déchets. Aucun n'est dangereux : l'appli ne prend pas ces déchets. */
export const CODES = {
  gravats: ['17 01 07', 'Mélanges de béton, briques, tuiles et céramiques'], melange: ['17 09 04', 'Déchets de construction et de démolition en mélange'], bois: ['17 02 01', 'Bois'],
  metaux: ['17 04 07', 'Métaux en mélange'], platre: ['17 08 02', 'Matériaux de construction à base de gypse'], cartons: ['15 01 01', 'Emballages en papier ou carton'],
};
/** Ce qu'un dépôt peut faire de ce qu'il reçoit avant de l'envoyer ailleurs. */
export const AU_DEPOT = ['R12', 'R13', 'D13', 'D15'];
const CHAMPS = { raison: ['Nom légal', 200], siret: ['SIRET', 20], adresse: ['Adresse du dépôt', 300], recepisse: ['Numéro de récépissé de transport', 60], traitement: ['Traitement au dépôt', 3] };

export const identiteDe = (db, org) => JSON.parse(db.un('SELECT registre FROM organisations WHERE id=?', org).registre);
/** Seuls les champs envoyés changent. Rend la nouvelle identité et ce qui a changé, avec l'ancienne valeur. */
export function litIdentite(avant, d) {
  const o = { ...avant };
  for (const [k, [nom, max]] of Object.entries(CHAMPS)) if (d[k] !== undefined) {
    if (typeof d[k] !== 'string' || d[k].trim().length > max) throw new Refus(`Vérifie ce champ : ${nom}.`);
    const v = k === 'siret' ? d[k].replace(/[\s.]/g, '') : d[k].trim();
    if (v) o[k] = v; else delete o[k];
  }
  if (o.siret && !siretValide(o.siret)) throw new Refus('Ce SIRET n’est pas valable. Il a 14 chiffres.');
  if (o.traitement && !AU_DEPOT.includes(o.traitement)) throw new Refus('Choisis ce que ton dépôt fait des déchets.');
  return { o, quoi: Object.entries(CHAMPS).filter(([k]) => o[k] !== avant[k]).map(([k, [nom]]) => `${nom} : ${o[k] ?? 'vide'}, avant ${avant[k] ?? 'vide'}`).join('. ') };
}

const TYPES = { transport: 'Transport', entrants: 'Entrées au dépôt', sortants: 'Sorties du dépôt' };
export const typesDe = u => {
  const d = droitsDe(u);
  if (u.role === 'chantier') return d.prix ? { sortants: 'Déchets de mes chantiers' } : {};
  return u.role === 'loueur' && (d.finances >= 1 || d.commandes >= 3 || d.bascule >= 3) ? TYPES : {};
};
export const tientRegistre = u => { const d = droitsDe(u); return u.role === 'loueur' && (d.finances >= 3 || d.bascule >= 3); };

const date = t => (t ? new Date(t).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : ''), tonnes = kg => (kg == null ? '' : (kg / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 3, useGrouping: false }));
const dechet = k => [['Déchet', CODES[k][1], 1], ['Code déchet', CODES[k][0], 1], ['Déchet POP (si oui)', '']];
/** Avec des espaces, un tableur garde les zéros du début. */
const siret = s => (s ?? '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');
const qui = (titre, o) => [[titre, o.raison ?? o.nom ?? '', 1], [`SIRET (${titre.toLowerCase()})`, siret(o.siret), 1], [`Adresse (${titre.toLowerCase()})`, o.adresse ?? '', 1]];
const transporteur = o => [...qui('Transporteur', o), ['Récépissé du transporteur', o.recepisse ?? '', 1]];
const traite = (code, final) => [['Code de traitement', code ?? '', 1], ['Traitement final', FINALS[final] ?? '', 1]];
const PARTICULIERS = [['Éco-organisme (si filière REP)', ''], ['Courtier ou négociant (s’il y en a un)', '']];

/** periode : AAAA ou AAAA-MM, à l'heure de Paris. Rien n'est recopié : une correction se lit aussitôt dans le registre. */
export function registre(db, u, { type, periode }) {
  const types = typesDe(u), org = u.organisation, choisi = type || Object.keys(types)[0];
  if (!Object.keys(types).length) throw new Refus('Tu n’as pas accès au registre.', 403);
  if (!Object.hasOwn(types, choisi)) throw new Refus('Ce registre n’existe pas.', 404);
  if (!/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(periode ?? '')) throw new Refus('Choisis une période.');
  const an = Number(periode.slice(0, 4)), du = Date.UTC(an, 0, 1) - 864e5, au = Date.UTC(an + 1, 0, 1) + 864e5, dans = t => t != null && jourDe(t).startsWith(periode);
  const identites = new Map(), loueur = id => identites.get(id) ?? identites.set(id, { nom: db.un('SELECT nom FROM organisations WHERE id=?', id).nom, ...identiteDe(db, id) }).get(id);
  const site = id => { const e = db.un('SELECT nom, siret, adresse FROM exutoires WHERE id=?', id); return { raison: e.nom, siret: e.siret, adresse: e.adresse }; };
  const plaqueDe = c => db.un("SELECT k.plaque FROM passages p JOIN camions k ON k.id=p.camion WHERE p.commande=? AND p.type='enlevement' ORDER BY p.le DESC", c.id)?.plaque;
  const producteur = c => { const k = db.un('SELECT nom, facturation FROM clients WHERE id=?', c.client), f = JSON.parse(k.facturation); return { nom: k.nom, raison: f.raison, siret: f.siret, adresse: f.adresse }; };
  // Un confrère ne connaît pas le client de l'autre loueur : la case reste vide et marquée à compléter.
  const vuProducteur = c => (c.prestataire === org || u.role === 'chantier' ? producteur(c) : {});
  const depot = c => loueur(executant(c)), arrivee = c => (c.exutoire ? site(c.exutoire) : c.statut === 'terminee' ? depot(c) : {});
  const traitement = c => (c.exutoire ? traite(c.traitement, c.traitementFinal) : traite(c.statut === 'terminee' ? depot(c).traitement : '', finalDe(depot(c).traitement)));
  const commandes = (ou, quand) => db.tous(`${COMMANDE} WHERE ${ou} AND c.${quand}>=? AND c.${quand}<? ORDER BY c.${quand}`, org, du, au).filter(c => dans(c[quand]));
  // Une matière vendue comme produit n'est plus un déchet : elle ne va pas au registre.
  const sorties = () => db.tous("SELECT s.*, k.plaque FROM sorties s LEFT JOIN camions k ON k.id=s.camion LEFT JOIN lots l ON l.id=s.lot WHERE l.regime IS NOT 'produit' AND s.prestataire=? AND s.le>=? AND s.le<? ORDER BY s.le", org, du, au).filter(s => dans(s.le));
  // La matière achetée à un autre professionnel, sauf si le vendeur la déclare sortie du statut de déchet.
  const achats = () => db.tous("SELECT * FROM lots WHERE objet='matiere' AND statut='conclu' AND (organisation=?1 OR preneur=?1) AND regime IS NOT 'produit'", org).filter(l => receveur(l) === org && dans(l.concluLe));
  const versDe = s => (s.exutoire ? site(s.exutoire) : { nom: s.vers }), bordereau = ['Bordereau (s’il y en a un)', ''], plusieurs = [...qui('Producteur', { nom: 'Plusieurs producteurs' }).slice(0, 1), ['Communes d’origine (codes INSEE)', '', 1]];
  let L;
  if (u.role === 'chantier') L = commandes('k.organisation=?', 'enleveLe').map(c => {
    // Le loueur choisit si son client connaît le confrère. Sinon, ces cases restent à compléter.
    const cache = !!c.confieA && !reglagesDe(db, c.prestataire).nomConfrere, vide = cache ? {} : null;
    return [c.ref, [['Date d’expédition', date(c.enleveLe), 1], ...dechet(c.constate ?? c.dechet), ['Quantité (t)', tonnes(c.net), 1], bordereau, ...qui('Producteur', producteur(c)), ['Lieu de prise en charge', c.adresse, 1], ...transporteur(vide ?? depot(c)), ...qui('Destinataire', vide ?? arrivee(c)), ...(cache ? traite() : traitement(c)), ...PARTICULIERS]];
  });
  else if (choisi === 'transport') L = [
    ...commandes('coalesce(c.confieA, c.prestataire)=?', 'enleveLe').map(c => [c.ref, [['Date d’enlèvement', date(c.enleveLe), 1], ['Date de déchargement', date(c.peseLe), 1], ...dechet(c.constate ?? c.dechet), ['Quantité (t)', tonnes(c.net), 1], bordereau, ['Immatriculation', plaqueDe(c) ?? '', 1], ...qui('Producteur', vuProducteur(c)), ['Communes d’origine (codes INSEE)', ''], ...qui('Remis par', vuProducteur(c)), ['Lieu de prise en charge', c.adresse, 1], ...qui('Destinataire', arrivee(c)), ...PARTICULIERS], c.enleveLe]),
    ...sorties().filter(s => s.camion).map(s => [s.ticket || 'Sortie ' + s.id, [['Date d’enlèvement', date(s.le), 1], ['Date de déchargement', date(s.le), 1], ...dechet(s.dechet), ['Quantité (t)', tonnes(s.kg), 1], bordereau, ['Immatriculation', s.plaque ?? '', 1], ['Producteur', 'Plusieurs producteurs', 1], ['SIRET (producteur)', ''], ['Adresse (producteur)', ''], plusieurs[1], ...qui('Remis par', loueur(org)), ['Lieu de prise en charge', loueur(org).adresse ?? '', 1], ...qui('Destinataire', versDe(s)), ...PARTICULIERS], s.le]),
  ].sort((a, b) => a[2] - b[2]);
  else if (choisi === 'entrants') L = [...commandes("c.exutoire IS NULL AND c.statut='terminee' AND coalesce(c.confieA, c.prestataire)=?", 'peseLe').map(c => [c.ref, [['Date de réception', date(c.peseLe), 1], ...dechet(c.constate), ['Quantité (t)', tonnes(c.net), 1], bordereau, ...qui('Producteur', vuProducteur(c)), ...qui('Expéditeur', vuProducteur(c)), ['Lieu de prise en charge', c.adresse, 1], ...transporteur(loueur(org)), ['Code de traitement', loueur(org).traitement ?? '', 1], ...PARTICULIERS], c.peseLe]),
    ...achats().map(l => ['Achat ' + l.id.slice(0, 8), [['Date de réception', date(l.concluLe), 1], ...dechet(l.dechet), ['Quantité (t)', tonnes(l.kgReel), 1], bordereau, ['Producteur', 'Plusieurs producteurs', 1], ['SIRET (producteur)', ''], ['Adresse (producteur)', ''], ...qui('Expéditeur', loueur(vendeur(l))), ['Lieu de prise en charge', l.sens === 'offre' ? l.ville : loueur(vendeur(l)).adresse ?? '', 1], ...transporteur({}), ['Code de traitement', loueur(org).traitement ?? '', 1], ...PARTICULIERS], l.concluLe]),
  ].sort((a, b) => a[2] - b[2]);
  else L = sorties().map(s => [s.ticket || 'Sortie ' + s.id, [['Date d’expédition', date(s.le), 1], ...dechet(s.dechet), ['Quantité (t)', tonnes(s.kg), 1], bordereau, ['Adresse du dépôt', loueur(org).adresse ?? '', 1], ...plusieurs, ...transporteur(s.camion ? loueur(org) : {}), ...qui('Destinataire', versDe(s)), ...traite(s.traitement, s.traitementFinal), ...PARTICULIERS]]);
  return {
    types, type: choisi, periode, colonnes: ['Bon', ...(L[0]?.[1] ?? []).map(x => x[0]), 'À compléter'],
    lignes: L.map(([ref, C]) => { const manque = C.filter(x => x[2] && !x[1]).map(x => x[0]); return { cases: [ref, ...C.map(x => x[1])], manque }; }),
    ...(tientRegistre(u) ? { identite: identiteDe(db, org), traitements: Object.fromEntries(AU_DEPOT.map(k => [k, TRAITEMENTS[k]])) } : {}),
  };
}
