import { chantiers, parties, distance } from './carte.js';
import { vuePistes, dialoguesPistes } from './pistes.js';
import { vueAchat } from './achat.js';
import { vueVentes, dialoguesVentes } from './ventes.js';
import { vueRachat, voitRachat, dialoguesRachat } from './rachat.js';
import { vueMarche, vueAnnonces, dialoguesMarche } from './marche.js';
import { identite, vueIdentites, dialoguesIdentite } from './identite.js';
import { dialoguesSignature } from './signature.js';
import { vueClients, voitClients, grille } from './clients.js';
import { aVider, vider, vidage, sectionExutoires, dialoguesExutoires } from './exutoires.js';
import { vueRegistre, voitRegistre } from './registre.js';
import { corriger, dialoguesCorrections } from './corrections.js';
import { nomChauffeur, peutRepartir, vueRepartir } from './repartir.js';
import { vueProspects, dialoguesProspects } from './prospects.js';
import { vueFacturation, dialoguesFacturation } from './facturation.js';
import { vueHistorique, vueTrajets, monCamion, dialoguesFiche } from './fiche.js';
// Ce module se charge avant fiche.js : appli.js passe toujours par ici.
import { vueImporter, peutImporter } from './importe.js';
export { aTracer } from './fiche.js';
import qrcode from '/vendor/qrcode.mjs';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const eur = n => Number(n).toLocaleString('fr-FR') + ' €', kg = n => Number(n).toLocaleString('fr-FR') + ' kg', nj = n => n + (n > 1 ? ' jours' : ' jour');
export const heure = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const dateLongue = j => { const s = new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return s[0].toUpperCase() + s.slice(1); };
const jourDit = (S, j) => (j === S.E.jour ? 'aujourd’hui' : dateLongue(j).toLowerCase());
const Maj = s => s[0].toUpperCase() + s.slice(1);
const CADRE = 'M2 18.5L19.32 18.5L37.32 72.5L134.68 72.5L152.68 18.5L170 18.5L170 5.5L143.32 5.5L125.32 59.5L46.68 59.5L28.68 5.5L2 5.5Z';
const PLEIN = { libre: ['', 0], acceptee: ['', 0], posee: ['M42.3 27.37H129.7L120.99 53.5H51.01Z', '#8FA09C'], pleine: ['M35.18 6H136.82L120.99 53.5H51.01Z', 'var(--plein)'], enlevee: ['M35.18 6H136.82L120.99 53.5H51.01Z', 'var(--encre)'], controle: ['', 0] };
const icone = (e, l = 72) => `<svg viewBox="0 0 172 78" width="${l}" height="${Math.round(l * 0.4535)}" aria-hidden="true"><path d="${CADRE}" fill="${e === 'controle' ? 'none' : 'var(--encre)'}" ${e === 'controle' ? 'stroke="var(--discret)" stroke-width="4" stroke-dasharray="10 7"' : ''}/>${PLEIN[e]?.[0] ? `<path d="${PLEIN[e][0]}" fill="${PLEIN[e][1]}"/>` : ''}</svg>`;
const ETATS = { libre: 'Libre', posee: 'Posée', pleine: 'À enlever', enlevee: 'À peser', controle: 'À contrôler' };
export const num = n => `<span class="num">${esc(n)}</span>`;
export const val = (S, id, d = '') => esc(S.V[id] ?? d);
export const champ = (S, id, nom, plus = '', d = '') => `<label>${nom}<input id="${id}" value="${val(S, id, d)}" ${plus}></label>`;
export const choisir = (S, id, nom, L, d = '') => `<label>${nom}<select id="${id}">${L.map(([v, n]) => `<option value="${esc(v)}" ${String(S.V[id] ?? d) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
export const bouton = (a, v, n, c = '', k = '') => `<button class="${c}" data-a="${a}" data-v="${esc(v)}" ${k ? `data-k="${esc(k)}"` : ''}>${n}</button>`;
export const option = (k, v, titre, petit, actif, bloque = false, a = 'choix') => `<button id="o-${k}-${esc(v)}" data-a="${a}" data-k="${esc(k)}" data-v="${esc(v)}" aria-pressed="${actif}" ${bloque ? 'disabled' : ''}>${titre}${petit ? `<small>${petit}</small>` : ''}</button>`;
const problemes = c => (c.problemes ?? []).map(p => `<p class="alerte"><strong>Problème signalé : ${esc(p.type)}</strong>${p.note ? '<br>' + esc(p.note) : ''}</p>`).join('');
const metres = m => (m < 1000 ? m + '\u00a0m' : (m / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + '\u00a0km');
const ilya = le => { const s = Math.max(0, (Date.now() - le) / 1000); return s < 90 ? 'à l’instant' : s < 5400 ? `il y a ${Math.round(s / 60)}\u00a0min` : s < 129600 ? `il y a ${Math.round(s / 3600)}\u00a0h` : `il y a ${Math.round(s / 86400)} jours`; };
const ouDit = o => ({ traceur: `Position du traceur, ${ilya(o.le)}`, pose: 'Position relevée à la pose', adresse: 'Placée à l’adresse exacte', commune: 'Adresse exacte introuvable : placée au centre de la commune' })[o.source] ?? '';
const attendNous = t => !t.ferme && !t.messages.at(-1)?.plateforme;
export const photos = c => (c.photos?.length ? `<div class="photos">${c.photos.map(p => `<a href="/api/photo?id=${esc(p.id)}" target="_blank" rel="noopener"><img src="/api/photo?id=${esc(p.id)}" loading="lazy" alt="${esc(p.moment)}, ${new Date(p.le).toLocaleDateString('fr-FR')} à ${heure(p.le)}"></a>`).join('')}</div>` : '') + (c.signatures?.length ? `<div class="rang">${c.signatures.map(s => bouton('signature', c.id, `Signature à ${s.moment === 'Pose' ? 'la pose' : 'l’enlèvement'} : ${esc(s.nom)}`, 'lien', s.moment)).join('')}</div>` : '');
const prendre = (S, c, moment) => { const n = S.photos.filter(p => p.commande === c.id).length; return `<label class="bt">${n ? `${n} photo${n > 1 ? 's' : ''} à envoyer` : 'Ajouter une photo'}<input class="invisible" id="ph-${c.id}" type="file" accept="image/*" capture="environment" data-photo="${c.id}" data-moment="${moment}"></label>`; };
const AIDE = [
  ['client', 'L’heure du passage est-elle garantie ?', 'Non. La date est confirmée par le prestataire, l’heure dépend de la tournée.'],
  ['client', 'Pourquoi certains jours manquent-ils ?', 'Il n’y a pas de passage le week-end ni les jours fériés. Un jour où les camions sont complets ne peut pas être choisi.'],
  ['client', 'Comment marche la file d’attente ?', 'Quand une benne se libère, elle va à la première commande en attente. La tienne est alors acceptée pour le premier passage possible, au plus tôt le lendemain, et le chantier est prévenu. Tu peux quitter la file tant qu’elle n’est pas acceptée.'],
  ['client', 'Que se passe-t-il après les jours inclus ?', 'Chaque jour en plus est facturé jusqu’à ta demande d’enlèvement.'],
  ['client', 'Quelle différence entre enlever et remplacer ?', 'Avec « Remplacer », le camion pose une benne vide et reprend la pleine au même passage.'],
  ['camions', 'Que faire sans réseau ?', 'Continue normalement. Tes actions et tes photos restent sur ce téléphone et partent quand tu captes.'],
  ['camions', 'Et si personne ne peut signer ?', 'Choisis « Personne ne peut signer », et prends une photo de la benne. L’historique de la commande indique qu’il n’y a pas de signature.'],
  ['camions', 'L’étiquette ne se lit pas', 'Tape le numéro peint sur la benne. Pour refaire l’étiquette, demande à la personne qui gère le parc.'],
  ['camions', 'Qui voit ma position ?', 'Seulement ton entreprise, et seulement quand tu la partages. Tu peux l’arrêter à tout moment dans Tournée. « Mes trajets » montre qui a ouvert tes trajets passés.'],
  ['parc', 'Une benne est signalée comme déplacée', 'Elle est à plus de 300 mètres de l’endroit prévu. Si c’est normal, garde ce nouvel endroit depuis la carte.'],
  ['parc', 'Où retrouver une ancienne commande ?', 'Dans Historique. Une commande close y passe après 90 jours, à la fin du mois. Elle se consulte, mais ne se modifie plus.'],
  ['bascule', 'Le poids de la bascule ne s’affiche pas', 'Choisis « Taper le poids à la main ». Le bon indiquera que le poids a été tapé.'],
  ['parc', 'Pourquoi une benne libre n’est-elle pas proposée ?', 'Elle est sans doute déjà promise à une commande acceptée pour une date à venir.'],
  ['marche', 'Quand mon contact est-il montré sur le marché ?', 'Seulement quand une annonce est réservée, et seulement à l’autre entreprise. Avant, on voit le nom de ton entreprise et la ville.'],
  ['equipe', 'Quelqu’un a perdu son mot de passe', 'Dans Équipe, choisis « Modifier », puis « Créer un nouveau lien d’accès ».'],
];
const suivi = S => monCamion(S) + (!S.E.suivi?.permis ? '' : S.suivi ? `<p class="discret">Ta position est partagée avec ton entreprise. Garde l’appli ouverte à l’écran. ${bouton('arreterSuivi', '', 'Arrêter', 'lien')}</p>` : `<p class="discret">Ta position n’est pas partagée. ${bouton('suivi', '', 'Partager pendant ma tournée', 'lien')}</p>`) + (S.E.suivi?.permis ? `<div>${bouton('va', 'trajets', 'Mes trajets, et qui les a ouverts', 'lien')}</div>` : '');
export const titre = (S, c) => `${S.E.dechets[c.dechet]}, ${c.vol}\u00a0m³`;
const contact = c => [esc(c.contactNom), c.contactTel ? `<a href="tel:${esc(c.contactTel.replace(/[^\d+]/g, ''))}">${esc(c.contactTel)}</a>` : ''].filter(Boolean).join(' · ') || 'Contact non renseigné';
const creneau = (S, i) => S.E.creneaux[i].replaceAll(' h', '\u00a0h');
const quand = (S, j, i) => `${Maj(jourDit(S, j))}, plutôt ${creneau(S, i)}`;
const entre = (S, i) => 'entre ' + creneau(S, i).replace(' à ', ' et ');
const demain = S => { const d = new Date(S.E.jour + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const jourCourt = (S, j) => (j === demain(S) ? 'demain' : jourDit(S, j));
export const titreJour = (S, j) => (j < S.E.jour ? 'En retard, ' + dateLongue(j).toLowerCase() : j === S.E.jour ? 'Aujourd’hui, ' + dateLongue(j).toLowerCase() : j === demain(S) ? 'Demain, ' + dateLongue(j).toLowerCase() : dateLongue(j));
const de = (S, ...s) => S.commandes.filter(c => s.includes(c.statut));
/** Ce que ce loueur fait lui-même : sans les commandes confiées à un confrère. */
const ici = (S, ...s) => de(S, ...s).filter(c => !c.confie);
const enFile = (S, c) => c.statut === 'attente' && !!c.fileMax && c.fileMax >= S.E.jour;
/** Une demande à laquelle le loueur doit répondre. Une commande en file attend une benne, sauf si une place vient de s'ouvrir. */
export const aTraiter = (S, c) => c.statut === 'attente' && (!enFile(S, c) || !!c.place);
const nomClient = (S, c) => (c.recue ? 'Pour ' + c.recue : S.E.clients?.find(x => x.id === c.client)?.nom ?? '');
const delai = c => (c.reste > 0 ? nj(c.reste) + (c.reste > 1 ? ' restants' : ' restant') : c.reste < 0 ? 'Dépassée de ' + nj(-c.reste) : 'Dernier jour inclus');
const supplements = c => [[c.location, 'de location'], [c.surpoids, 'de surpoids'], [c.tri, 'pour le tri'], [c.prixPrioEnl, 'pour l’enlèvement prioritaire']].filter(x => x[0]).map(x => eur(x[0]) + ' ' + x[1]).join(', ');
/** Tarifs et délais du loueur : ceux d'une commande, ou ceux du loueur choisi. Chez un loueur, ce sont les siens. */
export const offre = (S, id) => (S.E.moi.client ? S.E.loueurs.find(l => l.id === id) : S.E);
/** Les loueurs avec qui le chantier travaille encore, et celui à qui il commande. */
export const actifs = L => (L ?? []).filter(x => !x.fin);
export const choisi = S => { const L = actifs(S.E.loueurs); return L.find(l => l.id === S.F.loueur) ?? L.find(l => !l.suspendu) ?? L[0]; };
const plusieurs = S => S.E.loueurs?.length > 1;
const chez = (S, c) => (plusieurs(S) ? ' · ' + esc(offre(S, c.loueur).nom) : '');
export const urgent = c => (c.statut === 'pleine' ? c.enlPrio : c.prio);
/** Un ordre choisi par le bureau passe avant la priorité. */
const enPremier = c => (!urgent(c) ? '' : c.rang ? ', prioritaire' : ', en premier');

export function onglets(S) {
  if (S.E.moi.plateforme) return [['plateforme', 'Entreprises', S.E.prestataires.reduce((t, p) => t + aControler(p).length, 0)], ['identites', 'Identités', S.E.identites.filter(x => x.statut === 'attente').length], ['facturation', 'Facturation'], ['prospects', 'À démarcher'], ['annonces', 'Annonces'], ['aide', 'Support', S.E.tickets.filter(t => attendNous(t)).length], ['decisions', 'Décisions']];
  const { client, droits: d } = S.E.moi, n = (...s) => de(S, ...s).length;
  const aide = ['aide', 'Aide', S.E.tickets.filter(t => !t.ferme && t.messages.at(-1)?.plateforme).length];
  if (client) return [['commander', 'Commander'], ['mes', 'Mes commandes', n('attente', 'proposee', 'acceptee', 'posee', 'pleine', 'enlevee')], ['bons', 'Bons de pesée'], ['carte', 'Carte'], ['historique', 'Historique'], d.prix && ['releve', 'Relevé du mois'], voitRegistre(S) && ['registre', 'Registre des déchets'], d.prix && ['loueurs', 'Loueurs'], d.equipe && ['equipe', 'Équipe'], aide].filter(Boolean);
  const marche = S.E.marche && ['marche', 'Marché', S.E.marche.aConfirmer];
  if (S.E.moi.role === 'recyclerie') return [['accueil', 'Accueil'], marche, d.equipe && ['equipe', 'Équipe'], aide].filter(Boolean);
  return [d.commandes && ['commandes', 'Commandes', S.commandes.filter(c => aTraiter(S, c)).length], d.parc && ['parc', 'Parc'], d.commandes && ['confreres', 'Confrères', S.E.besoins.length], voitClients(S) && ['clients', 'Clients'], d.commandes >= 2 && ['pistes', 'Pistes'], d.camions && ['tournee', 'Tournée', arretsAFaire(S).length], (d.commandes || d.camions || d.parc) && ['carte', 'Carte'], d.bascule && ['bascule', 'Bascule', ici(S, 'enlevee').length], (d.bascule || d.finances) && ['bons', 'Bons de pesée'], d.matiere && ['matiere', 'Matière'], marche, S.E.historique?.length && ['historique', 'Historique'], d.finances && ['releve', 'Relevé du mois'], voitRegistre(S) && ['registre', 'Registre des déchets'], d.finances && ['facturation', 'Facturation'], d.finances && ['achat', 'Acheter'], d.equipe && ['equipe', 'Équipe'], d.equipe && ['documents', 'Documents', Object.values(S.E.documents ?? {}).filter(x => !x.jusque).length], d.finances && ['reglages', 'Réglages'], aide].filter(Boolean);
}
export const estOuvert = (S, v) => { const { client, droits: d } = S.E.moi; return v === 'commander' ? client || d.commandes >= 2 : v === 'etiquettes' ? d.parc >= 1 : v === 'importer' ? peutImporter(S) : v === 'trajets' ? d.camions >= 2 : v === 'repartir' ? !client && peutRepartir(S) : false; };

const POUR = { gravats: 'des gravats', melange: 'du mélange', bois: 'du bois', metaux: 'des métaux', platre: 'du plâtre', cartons: 'des cartons' };
export const jourArret = c => (c.statut === 'pleine' ? c.enlJour : c.jour), creneauArret = c => (c.statut === 'pleine' ? c.enlCreneau : c.creneau);
/** La benne vide demandée en échange d'une pleine : { lie, ech }, ech si elle est accordée. */
const echange = (S, c) => { const lie = c.statut === 'pleine' ? S.commandes.find(x => x.echangeDe === c.id && ['attente', 'acceptee'].includes(x.statut)) : null; return { lie, ech: lie?.statut === 'acceptee' }; };
export const verbe = (S, c) => (c.statut === 'acceptee' ? 'Poser' : echange(S, c).ech ? 'Échanger' : 'Enlever');
/** Le numéro d'une benne. La plaque de couleur veut dire « pleine », et rien d'autre. */
export const plaque = c => (c.num ? `<span class="num ${['pleine', 'enlevee'].includes(c.statut) ? 'plaque' : ''}">${esc(c.num)}</span>` : '');
const ligne = (S, c, debut, fin) => `<li><span>${debut}</span><span>${plaque(c)}</span><span>${c.vol}\u00a0m³, ${S.E.dechets[c.dechet].toLowerCase()}</span><span>${esc(c.adresse)}${nomClient(S, c) ? `<br><span class="discret">${esc(nomClient(S, c))}</span>` : ''}${c.confie ? `<br><strong>Confiée à ${esc(c.confie)}</strong>` : ''}</span><span>${fin}</span></li>`;
/** Où en est la recherche d'un confrère, et le bouton qui la lance ou l'arrête. */
const jourMois = j => new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
/** Jusqu'à quand attendre, compté depuis un jour. */
export const DELAIS = [[7, 'une semaine'], [14, 'deux semaines'], [30, 'un mois']];
export const jourPlus = (j, n) => { const d = new Date(j + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const fenetre = c => `entre le ${jourMois(c.jour)} et le ${jourMois(c.fileMax)}`;
const enPlus = b => (b.tonnes == null ? '' : `, puis ${eur(b.prixSup)} la tonne au-delà de ${b.tonnes.toLocaleString('fr-FR')}\u00a0t`);
const propose = c => (c.besoin?.ouvert ? `<strong>${c.echangeDe ? 'Proposée au même confrère' : 'Proposée à tes confrères'}</strong>, ${esc(c.besoin.zone)}${'prix' in c.besoin ? ', ' + eur(c.besoin.prix) + ' HT' + enPlus(c.besoin) : ''}` : '');
/** La pleine qu'un confrère reprend, si cette commande doit la remplacer au même passage. */
const pleineDe = (S, c) => c.echangeDe && S.commandes.find(x => x.id === c.echangeDe && x.statut === 'pleine'), pleineConfiee = (S, c) => { const p = pleineDe(S, c); return p?.confie ? p : null; };
const confier = (S, c, k = '') => (c.besoin?.ouvert ? bouton('reprendre_besoin', c.id, 'Ne plus proposer', k) : S.E.confreres?.length && (!pleineDe(S, c) || pleineConfiee(S, c)) && !c.confie && !c.recue && !c.route ? bouton('confier', c.id, 'Confier à un confrère', k) : '');
const groupe = (titre, L) => (L.length ? `<section><h2>${titre}</h2><ul class="lignes">${L.join('')}</ul></section>` : '');
const parJour = (S, L, f) => Object.entries(Object.groupBy(L, jourArret)).map(([j, C]) => groupe(titreJour(S, j), C.map(f))).join('');

/** L'arrêt affiché au chauffeur et sa place dans la journée. */
export function arretEnCours(S) {
  // Qui répartit les arrêts les voit tous : les siens viennent en premier.
  const tous = arretsAFaire(S), aMoi = x => x.chauffeur === S.E.moi.id, L = peutRepartir(S) ? [...tous.filter(aMoi), ...tous.filter(x => !aMoi(x))] : tous, c = L.find(x => x.id === S.arret) ?? L[0];
  if (!c) return { L, titre: S.E.arretsFaits ? 'La tournée est terminée' : 'Aucun arrêt pour l’instant' };
  const premier = L.map(jourArret).sort()[0], jour = premier > S.E.jour ? premier : S.E.jour;
  if (jourArret(c) > jour) return { L, c, titre: 'Arrêt de ' + jourCourt(S, jourArret(c)) };
  const envoi = S.commandes.filter(x => x.attend && (x.statut === 'enlevee' || (x.statut === 'posee' && !S.commandes.some(y => y.id === x.echangeDe && y.attend)))).length;
  const faits = jour === S.E.jour ? (S.E.arretsFaits ?? 0) + envoi : 0, J = L.filter(x => jourArret(x) <= jour), n = faits + J.indexOf(c) + 1, total = faits + J.length;
  return { L, c, n, total, titre: `Arrêt ${n} sur ${total}` };
}

const aControler = p => Object.values(p.documents).filter(x => x.dernier?.statut === 'attente');
const dateCourte = j => new Date(j + 'T12:00:00').toLocaleDateString('fr-FR');
const lienDoc = f => `<a class="bt" href="/api/document?id=${esc(f.id)}" download="${esc(f.nom)}">Ouvrir ${esc(f.nom)}</a>`;
/** Commandes pesées, regroupées par mois : [['2026-12', [...]], ...] */
const parMois = S => Object.entries(Object.groupBy(S.commandes.filter(c => c.statut === 'terminee' && c.net && !c.recue), c => { const d = new Date(c.peseLe); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })).sort((a, b) => b[0].localeCompare(a[0]));
const nomMois = m => Maj(new Date(m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }));
export function lignesReleve(S) {
  const M = parMois(S), mois = M.some(x => x[0] === S.V['re-mois']) ? S.V['re-mois'] : M[0]?.[0], cl = S.E.moi.client ? '' : S.V['re-client'] ?? '';
  return { M, mois, L: (M.find(x => x[0] === mois)?.[1] ?? []).filter(c => !cl || c.client === cl).sort((a, b) => a.adresse.localeCompare(b.adresse, 'fr') || a.peseLe - b.peseLe) };
}

const marque = '<div class="logo"><img src="/logo-negatif.svg" alt="__NOM__"></div>';
const mdpNeuf = '<label>Mot de passe, 10 caractères au moins<input name="mdp" type="password" autocomplete="new-password" minlength="10" required></label>';
export function connexion(S) {
  if (S.entree === 'lien' && S.lien) return `<div class="entree">${marque}<h1>Bienvenue ${esc(S.lien.nom)}</h1><p>Choisis ton mot de passe pour rejoindre ${esc(S.lien.entreprise)}. Tu te connecteras avec ${esc(S.lien.email)}.</p><form id="f-lien"><input type="hidden" autocomplete="username" value="${esc(S.lien.email)}">${mdpNeuf}<button class="go" type="submit">Entrer dans l’appli</button></form></div>`;
  if (S.entree === 'inscription') return `<div class="entree">${marque}<h1>Créer ton entreprise</h1><form id="f-inscription"><label>Ton activité<select name="role" id="s-role">${[['loueur', 'Loueur de bennes'], ['chantier', 'Entreprise de chantier'], ['recyclerie', 'Recyclerie ou acheteur de matière']].map(([v, n]) => `<option value="${v}" ${S.V['s-role'] === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${[['entreprise', 'Nom de l’entreprise', 'organization'], ['nom', 'Ton nom', 'name']].map(([n, l, a]) => `<label>${l}<input name="${n}" id="s-${n}" autocomplete="${a}" value="${val(S, 's-' + n)}" required></label>`).join('')}<label>E-mail<input name="email" id="s-email" type="email" autocomplete="username" value="${val(S, 's-email')}" required></label>${mdpNeuf}<label>Code d’inscription, si on t’en a donné un<input name="code" id="s-code" autocomplete="off" value="${val(S, 's-code')}"></label><button class="go" type="submit">Créer l’entreprise</button></form><button class="lien" data-a="mode" data-v="connexion">J’ai déjà un compte</button></div>`;
  return `<div class="entree">${marque}<h1>Connexion</h1><form id="f-connexion"><label>E-mail<input name="email" id="s-email" type="email" autocomplete="username" value="${val(S, 's-email')}" required></label><label>Mot de passe<input name="mdp" type="password" autocomplete="current-password" required></label><button class="go" type="submit">Se connecter</button></form><p class="discret">Mot de passe oublié ? Demande un nouveau lien à ton responsable.</p><button class="lien" data-a="mode" data-v="inscription">Créer une entreprise</button></div>`;
}

const pese = (S, c, n) => {
  if (!S.E.basculeBranchee || S.V['main-' + c.id]) return champ(S, 'kg-' + c.id, n, 'inputmode="numeric"');
  const b = S.bascule;
  return `<div class="pile"><strong>${n}</strong><p class="gros" aria-live="polite">${b?.kg == null ? 'Pas de poids reçu' : kg(b.kg)}</p><p class="discret">${b?.kg == null ? 'La bascule ne répond pas.' : b.stable ? 'Poids stable, lu sur la bascule.' : 'Le poids bouge encore.'}</p>${bouton('main', c.id, 'Taper le poids à la main', 'lien')}</div>`;
};
const proches = (S, c, L) => {
  const cp = a => a.match(/\b\d{5}\b/)?.[0], k = cp(c.adresse), J = L.filter(x => x.id !== c.id && k && cp(x.adresse) === k).map(x => (x.statut === 'pleine' ? x.enlJour : x.jour));
  return J.length ? `<p><strong>À grouper :</strong> ${J.length > 1 ? J.length + ' autres arrêts' : 'un autre arrêt'} dans le ${k}, ${[...new Set(J.sort())].map(j => jourCourt(S, j)).join(' et ')}.</p>` : '';
};

/** Un planning par loueur, taille et emplacement. */
export const cleK = S => (S.E.moi.client ? choisi(S)?.id ?? '' : '') + S.F.vol + S.F.sol;

export const VUES = {
  importer: vueImporter,
  clients: vueClients,
  registre: vueRegistre,
  repartir: vueRepartir,
  achat: S => ((voitRachat(S) && { rachat: vueRachat, ventes: vueVentes }[S.F.achatVue]) || vueAchat)(S),
  facturation: vueFacturation, pistes: vuePistes, prospects: vueProspects, identites: vueIdentites, marche: vueMarche, annonces: vueAnnonces, historique: vueHistorique, trajets: vueTrajets,
  aide(S) {
    const { E } = S, nous = E.moi.plateforme, d = E.moi.droits, Q = nous ? [] : AIDE.filter(([k]) => (k === 'client' ? E.moi.client : k === 'marche' ? E.marche : d[k])), L = E.tickets, n = L.filter(attendNous).length;
    const fil = t => `<article class="carte"><div class="rang bords"><div><h2>${esc(t.sujet)}</h2><p class="discret">${[t.entreprise, t.loueur && 'chez ' + t.loueur, t.ref].filter(Boolean).map(esc).join(' · ')}</p></div><strong>${t.ferme ? 'Terminée' : attendNous(t) ? (nous ? 'À répondre' : 'Réponse attendue') : nous ? 'Réponse envoyée' : 'Le support a répondu'}</strong></div>
<div class="fil">${t.messages.map(m => `<div><strong>${m.plateforme ? 'Support' : esc(m.par)}</strong> <span class="discret">${new Date(m.le).toLocaleDateString('fr-FR')} à ${heure(m.le)}</span><p>${esc(m.texte)}</p></div>`).join('')}</div>
${t.ferme ? '' : `<label>${nous ? 'Ta réponse' : 'Ajouter un message'}<textarea id="tk-${t.id}" rows="3">${val(S, 'tk-' + t.id)}</textarea></label><div class="rang">${bouton('repondreTicket', t.id, 'Envoyer', 'fort')}${bouton('fermerTicket', t.id, 'C’est réglé')}</div>`}</article>`;
    return `<h1>${nous ? (n ? n + (n > 1 ? ' demandes à traiter' : ' demande à traiter') : 'Aucune demande à traiter') : 'Aide'}</h1>${Q.length ? `<section class="pile" style="gap:0">${Q.map(([, q, r], i) => `<details id="faq-${i}"><summary>${q}</summary><p style="padding-bottom:14px">${r}</p></details>`).join('')}</section>` : ''}
${L.length ? `<section class="pile">${nous ? '' : '<h2>Tes demandes</h2>'}${L.map(fil).join('')}</section>` : ''}
${nous ? '' : `<section class="carte"><h2>Écrire au support</h2><p>Seule l’équipe de la plateforme lit ta demande.</p><div class="champs">${choisir(S, 'tn-sujet', 'Sujet', E.sujets.map(x => [x, x]))}${S.commandes.length ? choisir(S, 'tn-commande', 'Commande concernée', [['', 'Aucune'], ...S.commandes.slice().sort((a, b) => b.cree - a.cree).slice(0, 50).map(c => [c.id, c.ref + ', ' + c.adresse])]) : ''}</div><label>Ta demande<textarea id="tn-texte" rows="4">${val(S, 'tn-texte')}</textarea></label>${bouton('ouvrirTicket', '', 'Envoyer', 'go')}</section>`}`;
  },
  carte(S) {
    const { depot: dep, camions = [], bennes = [], moi } = S.E, L = chantiers(S), id = S.F.point ?? '', dit = { attente: 'À confirmer', proposee: 'Autre date proposée', acceptee: 'À poser', posee: 'Posée', pleine: 'À enlever' };
    const perdus = S.commandes.filter(c => !c.ou && !c.confie && dit[c.statut]), choisis = L.filter(c => id.split(',').includes(c.id)), k = camions.find(k => 'camion:' + k.id === id), hors = parties(S), b = hors.find(b => 'benne:' + b.num === id), muettes = bennes.filter(b => b.traceur?.muet), bougees = L.filter(c => c.bouge);
    const loin = o => (dep?.ou && o ? `<p>À environ ${distance(dep.ou, o)} km du dépôt</p>` : ''), normal = n => (moi.droits.parc >= 2 || moi.droits.commandes >= 2 ? bouton('benneEnPlace', n, 'C’est normal, garder cet endroit') : ''), y = (o, n) => `<a class="bt" href="https://www.google.com/maps/dir/?api=1&amp;destination=${o.lat},${o.lon}" target="_blank" rel="noopener">${n}</a>`;
    const alertes = [...bougees.map(c => [c.id, `${c.num} s’est éloignée de ${metres(c.bouge)}`]), ...hors.map(b => ['benne:' + b.num, `${b.num} est à ${metres(b.partie.distance)} du dépôt, sans commande`])];
    return `<div class="rang bords"><h1>${L.length ? L.length + (L.length > 1 ? ' chantiers en cours' : ' chantier en cours') : 'Aucun chantier en cours'}${camions.length ? `, ${camions.length} ${camions.length > 1 ? 'camions suivis' : 'camion suivi'}` : ''}</h1><div class="rang">${bouton('zoom', '2', 'Zoomer')}${bouton('zoom', '0.5', 'Dézoomer')}${bouton('zoom', '0', 'Tout voir')}</div></div>
${alertes.length || muettes.length ? `<div class="alerte pile" style="gap:8px">${alertes.map(([v, t]) => `<p><strong>${esc(t)}.</strong> ${bouton('point', v, 'Voir', 'lien')}</p>`).join('')}${muettes.length ? `<p><strong>Traceur muet depuis plus de 48 heures :</strong> ${muettes.map(b => esc(b.num)).join(', ')}</p>` : ''}</div>` : ''}
<div class="deux"><div class="pile"><svg id="carte" role="group" aria-label="Carte des chantiers"></svg><p class="discret">${[['plein', 'à enlever, en retard ou déplacée'], ['encre', 'posée'], ['bleu', 'à venir']].map(([c, t]) => `<span class="pastille" style="background:var(--${c})"></span> ${t}`).join(', ')}${S.E.camions ? ', <span class="pastille camion" style="background:var(--bleu)"></span> camion' : ''}.</p>${perdus.length ? `<p class="alerte"><strong>Sans position, il manque le code postal :</strong> ${perdus.map(c => esc(c.adresse)).join(' ; ')}</p>` : ''}</div>
<div class="pile">${k ? `<h2>Camion de ${esc(k.nom)}</h2>${k.vehicule ? `<p>${esc(k.vehicule)}</p>` : ''}<p>Position reçue ${ilya(k.le)}${k.precis ? `, à ${k.precis}\u00a0m près` : ''}.</p>${k.vers ? `<p>En route vers ${esc(S.commandes.find(c => c.id === k.vers)?.adresse ?? 'un chantier')}</p>` : ''}${loin(k)}${k.camion && S.E.historique.includes('camions') ? bouton('fiche', k.camion, 'Voir son historique', 'fort', 'camion') : ''}`
    : b ? `<h2>${num(b.num)}</h2><p>À ${metres(b.partie.distance)} du dépôt, sans commande et sans camion en route.</p><p class="discret">Traceur, ${ilya(b.partie.le)}</p><div class="rang">${y(b.partie, 'Aller à la benne')}${normal(b.num)}</div>`
      : choisis.length ? `${loin(choisis[0].ou)}${choisis.map(c => `<div class="carte"><strong>${titre(S, c)}${c.num ? ' · ' + num(c.num) : ''}</strong><p>${esc(c.adresse)}</p><p class="discret">${dit[c.statut]}. ${ouDit(c.ou)}</p>${c.bouge ? `<p class="alerte"><strong>Elle s’est éloignée de ${metres(c.bouge)}.</strong></p><div class="rang">${y(c.ou, 'Aller à la benne')}${normal(c.num)}</div>` : ''}${S.E.historique.includes('commandes') ? bouton('fiche', c.id, 'Voir l’historique', 'lien', 'commande') : ''}</div>`).join('')}` : `<p>Touche un point pour voir ses bennes${S.E.camions ? ' ou le camion' : ''}.</p>`}
${S.E.camions && !camions.length ? `<p class="discret">Aucun camion suivi en ce moment. ${S.E.tarifs && !S.E.tarifs.suivi ? 'Le suivi s’ouvre dans Réglages.' : 'Un chauffeur apparaît quand il partage sa position.'}</p>` : ''}
${moi.droits.parc >= 3 ? `<details id="det-depot" ${dep ? '' : 'open'}><summary>Adresse du dépôt</summary><div class="pile">${champ(S, 'depot', 'Avec le code postal', '', dep?.adresse ?? '')}${dep?.ou?.source === 'commune' ? '<p class="discret">Adresse exacte introuvable : le dépôt est placé au centre de la commune.</p>' : ''}${bouton('placerDepot', '', 'Enregistrer', 'fort')}</div></details>` : ''}</div></div><p class="discret">Fond : IGN, Plan IGN. Adresses : Base Adresse Nationale. Communes : geo.api.gouv.fr. Sans réseau, contours : Natural Earth.</p>`;
  },

  plateforme(S) {
    const { prestataires: P, typesDocuments: T } = S.E, som = k => P.reduce((t, p) => t + p[k], 0), ht = som('ht30');
    const dossier = (p, k) => { const { dernier: f, jusque } = p.documents[k]; return `<tr><td>${T[k]}</td><td>${jusque ? 'Valable jusqu’au ' + dateCourte(jusque) : 'Manquant'}${f?.statut === 'refuse' ? '<br>Dernier dépôt refusé' : ''}</td><td>${f ? lienDoc(f) : ''}</td><td>${f?.statut === 'attente' ? bouton('docOui', f.id, 'Valider', 'fort') + ' ' + bouton('docNon', f.id, 'Refuser') : ''}</td></tr>`; };
    return `<h1>${P.length > 1 ? P.length + ' entreprises' : P.length + ' entreprise'}</h1><div class="defile"><table><thead><tr><th>Entreprise</th><th>À traiter</th><th>Sur chantier</th><th>Bennes</th><th>Terminées</th><th>HT, 30 jours</th></tr></thead><tbody>${P.map(p => `<tr><td><strong>${esc(p.nom)}</strong>${p.suspendu ? '<br>Suspendue' : ''}</td><td>${p.aTraiter}${p.plusVieille && Date.now() - p.plusVieille > 864e5 ? '<br><strong>Attend depuis ' + nj(Math.floor((Date.now() - p.plusVieille) / 864e5)) + '</strong>' : ''}</td><td>${p.surChantier}</td><td>${p.bennes}</td><td>${p.terminees}</td><td>${eur(p.ht30)}</td></tr>`).join('')}</tbody><tfoot><tr><th>Total</th><td>${som('aTraiter')}</td><td>${som('surChantier')}</td><td>${som('bennes')}</td><td>${som('terminees')}</td><td><strong>${eur(ht)}</strong></td></tr></tfoot></table></div>
${P.map(p => `<section class="pile"><div class="rang bords"><h2>${esc(p.nom)}</h2>${p.suspendu ? bouton('reactiver', p.id, 'Lever la suspension', 'fort') : bouton('suspendre', p.id, 'Suspendre')}</div>${p.suspendu ? `<p class="alerte"><strong>Suspendue :</strong> ${esc(p.suspendu)}</p>` : ''}<div class="defile"><table><tbody>${Object.keys(T).map(k => dossier(p, k)).join('')}</tbody></table></div></section>`).join('')}`;
  },
  decisions(S) {
    const J = S.E.journal;
    return `<h1>Nos décisions</h1>${J.length ? `<div class="defile"><table><thead><tr><th>Entreprise</th><th>Décision</th><th>Par</th><th>Date</th></tr></thead><tbody>${J.map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(x.quoi)}${x.detail ? '<br><span class="discret">' + esc(x.detail) + '</span>' : ''}</td><td>${esc(x.par)}</td><td>${new Date(x.recu).toLocaleDateString('fr-FR')} ${heure(x.recu)}</td></tr>`).join('')}</tbody></table></div>` : '<p>Les suspensions et les contrôles de documents s’inscrivent ici.</p>'}`;
  },
  documents(S) {
    const etats = { attente: 'En cours de contrôle', valide: 'Validé', refuse: 'Refusé' }, regle = S.E.moi.droits.equipe >= 3;
    return `<h1>Documents de l’entreprise</h1><p>Seuls le patron et la plateforme peuvent les ouvrir. PDF, JPEG ou PNG, 10 Mo au plus.</p><div class="pile">${Object.entries(S.E.typesDocuments).map(([k, n]) => { const { dernier: f, jusque } = S.E.documents[k]; return `<section class="carte"><div class="rang bords"><h2>${n}</h2><strong>${jusque ? 'Valable jusqu’au ' + dateCourte(jusque) : f ? etats[f.statut] : 'À déposer'}</strong></div>${f ? `<div class="rang">${lienDoc(f)}<span>${etats[f.statut]}${f.motif ? ' : ' + esc(f.motif) : ''}</span></div>` : ''}${regle ? `<div class="champs"><label>Fichier<input id="do-f-${k}" type="file" accept=".pdf,image/jpeg,image/png" style="padding-top:9px"></label><label>Valable jusqu’au<input id="do-d-${k}" type="date" min="${S.E.jour}" value="${val(S, 'do-d-' + k)}"></label></div>${bouton('deposer', k, f ? 'Déposer une nouvelle version' : 'Déposer', 'fort')}` : ''}</section>`; }).join('')}</div>`;
  },
  matiere(S) {
    const { stock, dechets, sorties } = S.E, T = Object.entries(stock).filter(([, x]) => x.entre || x.sorti), agit = S.E.moi.droits.matiere >= 2, D = T.filter(([, x]) => x.reste > 0);
    return `<h1>${kg(T.reduce((t, [, x]) => t + Math.max(0, x.reste), 0))} de matière en stock</h1>${T.length ? `<div class="defile"><table><thead><tr><th>Matière</th><th>Entré</th><th>Sorti</th><th>En stock</th></tr></thead><tbody>${T.map(([k, x]) => `<tr><td>${dechets[k]}</td><td>${kg(x.entre)}</td><td>${kg(x.sorti)}</td><td><strong>${kg(x.reste)}</strong>${x.annonce ? `<br><span class="discret">dont ${kg(x.annonce)} en annonce</span>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p>Le stock se remplit à chaque benne pesée.</p>'}
${agit && D.length ? `<section class="carte"><h2>Enregistrer une sortie</h2><div class="champs">${choisir(S, 'so-d', 'Matière', D.map(([k]) => [k, dechets[k]]))}${champ(S, 'so-kg', 'Quantité, en kg', 'inputmode="numeric"')}${S.E.exutoires?.length ? choisir(S, 'so-x', 'Destination', [['', 'Un autre acheteur'], ...S.E.exutoires.map(e => [e.id, e.nom])]) : ''}${S.V['so-x'] ? champ(S, 'so-t', 'Numéro du bon', 'maxlength="40"') : champ(S, 'so-v', 'Destination ou acheteur')}${S.E.flotte?.length ? choisir(S, 'so-c', 'Camion', [['', 'Pas un camion à nous'], ...S.E.flotte.map(k => [k.id, k.nom])]) : ''}</div><div class="rang">${bouton('sortirMatiere', '', 'Enregistrer la sortie', 'go')}${S.E.marche?.droits.matiere >= 2 ? bouton('lotNouveau', '', 'Mettre un lot en vente') : ''}</div></section>` : ''}
${sorties.length ? `<section class="pile"><h2>Dernières sorties</h2><div class="defile"><table><thead><tr><th>Matière</th><th>Quantité</th><th>Vers</th><th>Par</th><th>Date</th></tr></thead><tbody>${sorties.map(x => `<tr><td>${dechets[x.dechet]}</td><td>${kg(x.kg)}</td><td>${esc(x.vers)}</td><td>${esc(x.par)}</td><td>${new Date(x.le).toLocaleDateString('fr-FR')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  },
  releve(S) {
    const { M, mois, L } = lignesReleve(S), prix = L[0] && 'total' in L[0], cl = S.E.moi.client;
    if (!M.length) return '<h1>Relevé du mois</h1><p>Il se remplit dès qu’une benne est pesée.</p>';
    return `<div class="rang bords"><h1>${nomMois(mois)}${prix ? '\u00a0: ' + eur(L.reduce((t, c) => t + c.total, 0)) + ' HT' : ''}</h1><div class="rang ecran">${bouton('copierReleve', '', 'Copier pour un tableur')}${bouton('imprimer', '', 'Imprimer')}</div></div>
<div class="champs ecran">${choisir(S, 're-mois', 'Mois', M.map(([k]) => [k, nomMois(k)]), mois)}${cl ? '' : choisir(S, 're-client', 'Client', [['', 'Tous'], ...(S.E.clients ?? []).map(c => [c.id, c.nom])])}</div>
${L.length ? `<div class="defile"><table><thead><tr><th>Chantier</th><th>Bon</th><th>Déchet</th><th>Net</th>${prix ? '<th>HT</th>' : ''}</tr></thead><tbody>${L.map(c => `<tr><td>${esc(c.adresse)}${cl ? (plusieurs(S) ? '<br><span class="discret">' + esc(offre(S, c.loueur).nom) + '</span>' : '') : '<br><span class="discret">' + esc(nomClient(S, c)) + '</span>'}</td><td>${esc(c.ref)}<br><span class="discret">${new Date(c.peseLe).toLocaleDateString('fr-FR')}</span></td><td>${S.E.dechets[c.constate]}</td><td>${kg(c.net)}</td>${prix ? `<td>${eur(c.total)}</td>` : ''}</tr>`).join('')}</tbody><tfoot><tr><th>Total</th><td></td><td></td><td><strong>${kg(L.reduce((t, c) => t + c.net, 0))}</strong></td>${prix ? `<td><strong>${eur(L.reduce((t, c) => t + c.total, 0))}</strong></td>` : ''}</tr></tfoot></table></div>` : '<p>Rien pour ce client ce mois-là.</p>'}<p class="discret">Ce relevé récapitule les bons. Ce n’est pas une facture.</p>`;
  },


  commander(S) {
    const { E, F } = S, cl = E.moi.client, o = cl ? choisi(S) : E, lourd = F.dechet === 'gravats';
    if (!o) return `<h1>Commander une benne</h1><p>Ton entreprise n’est reliée à aucun loueur pour l’instant.${E.moi.droits.prix ? ' Donne-lui un code pour qu’il se relie à toi.' : ' Demande à ton siège.'}</p>${E.moi.droits.prix ? bouton('va', 'loueurs', 'Relier un loueur', 'go') : ''}`;
    const t = cl ? o.tarifs : grille(S, S.V.client), K = S.K[cleK(S)], negocie = cl ? o.negocie : Object.keys(E.clients.find(c => c.id === S.V.client)?.tarifs ?? {}).length > 0;
    if (!K) return `<h1>${cl ? 'Commander une benne' : 'Saisir une commande'}</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les dates possibles.' : 'Recherche des dates possibles…'}</p>`;
    let j = K.find(x => x.jour === F.jour && x.creneaux.length);
    if (!j) j = K.find(x => x.creneaux.length && x.benne && x.jour !== E.jour) ?? K.find(x => x.creneaux.length);
    F.jour = j?.jour ?? ''; if (!j?.creneaux.includes(F.creneau)) F.creneau = j?.creneaux[0] ?? -1; if (!j?.prio) F.prio = false;
    // Sans benne ce jour-là, le client choisit entre garder sa date et attendre la première benne. Sans aucun passage possible, il ne reste que la file.
    const plein = !j?.benne, file = plein && (F.file || !j), des = F.jour || demain(S);
    if (file) F.prio = false;
    const prix = t && t['v' + F.vol] + t[F.dechet] + (F.prio ? t.prio : 0), connus = [...new Set(S.commandes.map(c => c.adresse))];
    return `<h1>${cl ? 'Commander une benne' : 'Saisir une commande'}</h1><div class="deux"><div class="pile large">
${cl ? '' : `<section class="pile"><h2>Le client</h2><div class="champs">${choisir(S, 'client', 'Client', [['', 'Choisir'], ...actifs(E.clients).map(c => [c.id, c.nom])])}${choisir(S, 'source', 'Reçue par', ['Téléphone', 'Waste Marketplace', 'Autre'].map(x => [x, x]))}</div><details id="det-client"><summary>Ajouter un client</summary><div class="scan"><input id="nouveauClient" aria-label="Nom du nouveau client" value="${val(S, 'nouveauClient')}">${bouton('ajouterClient', '', 'Ajouter', 'fort')}</div></details></section>`}${actifs(E.loueurs).length > 1 ? `<section class="pile"><h2>Le loueur</h2><div class="choix">${actifs(E.loueurs).map(l => option('loueur', l.id, esc(l.nom), l.suspendu ? 'Ne prend plus de commande' : '', l.id === o.id, !!l.suspendu)).join('')}</div></section>` : ''}
<section class="pile"><h2>Le déchet</h2><div class="choix">${Object.entries(E.dechets).map(([k, n]) => option('dechet', k, n, '', F.dechet === k)).join('')}</div></section>
<section class="pile"><h2>La taille</h2><div class="choix">${E.volumes.map(v => option('vol', v, v + '\u00a0m³', lourd && v > 10 ? 'Trop lourd une fois plein' : t ? eur(t['v' + v] + t[F.dechet]) + ' HT' : '', F.vol === v, lourd && v > 10)).join('')}</div></section>
<section class="pile"><h2>Le chantier</h2><datalist id="adresses">${connus.map(a => `<option value="${esc(a)}"></option>`).join('')}</datalist>${champ(S, 'adresse', 'Adresse', 'list="adresses" autocomplete="street-address"')}<div class="champs">${champ(S, 'contactNom', 'Personne sur place')}${champ(S, 'contactTel', 'Mobile, pour les SMS de suivi', 'type="tel" inputmode="tel"')}</div>
<div class="choix">${option('sol', 'prive', 'Terrain privé', 'Prévois 12 m de long, 4 m de haut', F.sol === 'prive')}${option('sol', 'rue', 'Sur la rue', 'Autorisation de la mairie nécessaire', F.sol === 'rue')}</div></section>
<section class="pile"><h2>La date souhaitée</h2><p class="discret">L’heure est indicative : elle dépend de la tournée.</p><div class="choix">${K.map(x => option('jour', x.jour, Maj(jourDit(S, x.jour)), !x.creneaux.length ? (F.sol === 'rue' && x.jour === E.jour ? 'Trop tôt pour la mairie' : 'Camions complets') : x.benne ? 'Disponible' : 'À confirmer', F.jour === x.jour, !x.creneaux.length)).join('')}</div>
<div class="choix">${j && !file ? E.creneaux.map((_, i) => option('creneau', i, creneau(S, i), '', F.creneau === i, !j.creneaux.includes(i))).join('') : ''}</div></section>
${plein ? `<section class="pile"><h2>${j ? `Aucune benne de ${F.vol}\u00a0m³ libre ce jour-là` : 'Tous les passages sont pris'}</h2><div class="choix">${j ? option('file', '0', 'Garder cette date', cl ? 'Le loueur cherche une solution et te répond' : 'La commande reste à traiter', !file) : ''}${option('file', '1', 'Attendre la première benne', 'Acceptée dès qu’une benne se libère, dans l’ordre d’arrivée', file)}</div>${file ? choisir(S, 'delai', `À partir du ${jourMois(des)}, attendre au plus`, DELAIS.map(([n, t]) => [n, `${Maj(t)}, jusqu’au ${jourMois(jourPlus(des, n))}`]), 14) : ''}</section>` : ''}
${file ? '' : `<section class="pile"><h2>Le passage</h2><div class="choix">${option('prio', '0', 'Standard', 'À son tour dans la tournée', !F.prio)}${option('prio', '1', 'Prioritaire' + (t ? ', + ' + eur(t.prio) : ''), j?.prio ? 'En tête de tournée, heure non garantie' + (t ? '' : ', avec supplément') : 'Places prises ce jour-là', F.prio, !j?.prio)}</div></section>`}</div>
<section class="carte"><h2>${E.dechets[F.dechet]}, ${F.vol}\u00a0m³</h2><p>${file ? `Dès qu’une benne se libère, à partir du ${jourMois(des)}` : quand(S, F.jour, F.creneau)}</p>${t ? `<p class="gros">${eur(prix)}</p><p class="discret">HT${negocie ? ', avec ' + (cl ? 'tes' : 'ses') + ' prix négociés' : ''}. Pose, ${nj(t.jours)} sur place, enlèvement et traitement. Ensuite, ${eur(t.location)} par jour. ${(lourd ? t.incGravats : t.incAutres).toLocaleString('fr-FR')} t incluses, puis ${eur(lourd ? t.supGravats : t.supAutres)} la tonne.</p>` : `<p class="discret">Pose, ${nj(o.joursInclus)} sur place, enlèvement et traitement. Ton siège voit le prix.</p>`}<button class="go" data-a="commander">${file ? 'Entrer dans la file d’attente' : 'Envoyer la commande'}</button>${file ? `<p class="discret">${F.sol === 'rue' ? 'Sur la rue, le loueur confirme lui-même la date, à cause de l’autorisation.' : 'La date est confirmée au plus tard la veille du passage, par SMS si tu as donné un mobile.'}</p>` : plein ? `<p class="discret">${cl ? 'Le prestataire cherche une benne et te confirme la date.' : 'Aucune benne libre ce jour-là : la commande restera à traiter.'}</p>` : ''}</section></div>`;
  },

  mes(S) {
    const L = de(S, 'attente', 'proposee', 'acceptee', 'posee', 'pleine', 'enlevee'), fin = de(S, 'terminee', 'refusee', 'annulee'), rang = { attente: 0, proposee: 0, acceptee: 1, posee: 2, pleine: 3, enlevee: 3, terminee: 4 };
    const dit = c => ({ attente: enFile(S, c) ? 'En file d’attente' : 'Réponse attendue', proposee: 'Autre date proposée', acceptee: c.route ? 'Camion en route depuis ' + heure(c.route) : 'Pose ' + quand(S, c.jour, c.creneau).toLowerCase(), posee: delai(c), pleine: c.route ? 'Camion en route depuis ' + heure(c.route) : 'Enlèvement ' + quand(S, c.enlJour ?? S.E.jour, c.enlCreneau ?? 0).toLowerCase(), enlevee: 'En route vers la pesée' })[c.statut];
    return `<div class="rang bords"><h1>${L.length ? L.length + (L.length > 1 ? ' commandes en cours' : ' commande en cours') : 'Aucune commande en cours'}</h1>${bouton('va', 'commander', 'Commander une benne', L.length ? '' : 'go')}</div>
<div class="pile">${L.map(c => `<article class="carte"><div class="rang bords"><div class="rang">${icone(c.statut, 96)}<div><h2>${titre(S, c)}${c.num ? ' · ' + num(c.num) : ''}</h2><p>${esc(c.adresse)}</p><p class="discret">${esc(c.ref)}${'total' in c ? ' · ' + eur(c.total) + ' HT' : ''}${chez(S, c)}</p></div></div><strong>${dit(c)}</strong></div>
<ol class="suivi">${['Envoyée', 'Acceptée', 'Posée', 'Pleine', 'Pesée'].map((x, i) => `<li class="${i <= rang[c.statut] ? 'ok' : ''}" ${i === rang[c.statut] ? 'aria-current="step"' : ''}>${x}</li>`).join('')}</ol>${c.confrere ? `<p>${c.confrere === true ? 'Un confrère de ton loueur' : `<strong>${esc(c.confrere)}</strong>, confrère de ton loueur,`} ${['acceptee', 'posee', 'pleine'].includes(c.statut) ? 'assure le passage' : 'a repris la benne'}. Ton contact et ton prix ne changent pas.</p>` : ''}${problemes(c)}${photos(c)}
${c.statut === 'posee' ? `${c.reste <= offre(S, c.loueur).rappel ? '<p class="alerte">Demande l’enlèvement avant la fin des jours inclus pour éviter un supplément.</p>' : ''}${bouton('dates', c.id, 'Faire enlever ou remplacer', 'fort', 'enlevement')}` : ''}
${c.statut === 'proposee' ? `<p>Le prestataire propose <strong>${quand(S, c.jour, c.creneau).toLowerCase()}</strong>, ${c.jourDemande ? `au lieu de ${jourDit(S, c.jourDemande)}` : 'sans attendre plus longtemps'}.</p><div class="rang">${bouton('repondre', c.id, 'Accepter cette date', 'go', 'oui')}${bouton('repondre', c.id, 'Annuler la commande', '', 'non')}</div>` : ''}${c.statut === 'attente' && c.fileMax ? (enFile(S, c) ? `<p>Première benne libre ${fenetre(c)}. La date s’affichera ici.</p>` : `<p class="alerte"><strong>Aucune benne ne s’est libérée avant le ${jourMois(c.fileMax)}.</strong> Tu peux attendre encore ou annuler.</p>${bouton('attendre', c.id, 'Attendre deux semaines de plus', 'fort')}`) : ''}${c.statut === 'attente' ? bouton('annuler', c.id, enFile(S, c) ? 'Quitter la file d’attente' : 'Annuler la commande') : ''}</article>`).join('')}</div>
${fin.length ? `<section class="pile"><h2>Terminées</h2><div class="defile"><table><thead><tr><th>Commande</th><th>Déchet</th><th>Résultat</th><th></th></tr></thead><tbody>${fin.map(c => `<tr><td>${esc(c.adresse)}<br><span class="discret">${esc(c.ref)}</span></td><td>${titre(S, c)}</td><td>${c.net ? kg(c.net) : c.statut === 'refusee' ? 'Refusée' + (c.motif ? '<br>' + esc(c.motif) : '') : 'Annulée'}</td><td>${bouton('recommander', c.id, 'Recommander', 'lien')}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  },

  accueil(S) {
    return `<h1>Bienvenue ${esc(S.E.moi.entreprise)}</h1><p>Ton entreprise est inscrite.${S.E.moi.droits.equipe ? ' Tu peux déjà inviter ton équipe.' : ''}</p>${S.E.marche ? `<p>Vends tes lots, ou trouve de la matière et du matériel d’occasion chez les loueurs et les autres recycleries.</p><div>${bouton('va', 'marche', 'Voir le marché', 'go')}</div>` : '<p class="discret">L’achat et la vente de matière ne sont pas encore ouverts.</p>'}`;
  },
  loueurs(S) {
    const L = actifs(S.E.loueurs), finis = S.E.loueurs.filter(l => l.fin), enCours = id => de(S, 'acceptee', 'posee', 'pleine', 'enlevee').filter(c => c.loueur === id).length;
    return `<h1>${L.length ? L.length + (L.length > 1 ? ' loueurs' : ' loueur') : 'Aucun loueur'}</h1><div class="pile">${L.map(l => `<div class="carte rang bords" style="display:flex"><strong>${esc(l.nom)}</strong>${bouton('finirLien', l.id, 'Mettre fin à la relation', 'lien')}</div>`).join('')}</div>
${finis.length ? `<section class="pile"><h2>Relations terminées</h2>${finis.map(l => `<div class="carte rang bords" style="display:flex"><div><strong>${esc(l.nom)}</strong><p>${finie(l, enCours(l.id), 'Le loueur')}</p></div>${l.finParMoi ? bouton('reprendreLien', l.id, 'Reprendre') : ''}</div>`).join('')}<p class="discret">Tes commandes et tes bons restent dans l’historique. ${finis.some(l => !l.finParMoi) ? 'Pour retravailler avec un loueur qui a mis fin à la relation, donne-lui un code.' : ''}</p></section>` : ''}
<section class="carte"><h2>Relier un autre loueur</h2><p>Crée un code et donne-le au loueur. Il pourra ensuite recevoir tes commandes. Il ne verra ni tes autres loueurs, ni ce que tu leur commandes.</p>${S.E.gereParLoueur ? '<p>Ton loueur actuel gère encore tes accès. Fais d’abord vérifier ton entreprise ci-dessous.</p>' : bouton('creerCode', '', 'Créer un code', 'go')}</section>${identite(S)}`;
  },

  commandes(S) {
    const ok = S.E.moi.droits.commandes >= 2, tri = (a, b) => b.prio - a.prio || (a.jour + a.creneau).localeCompare(b.jour + b.creneau), [c, ...suite] = de(S, 'attente').filter(x => aTraiter(S, x)).map(x => ({ ...x, ...x.place })).sort(tri), pb = S.commandes.filter(x => x.problemes?.length);
    const statuts = { attente: 'En attente', simule: 'Non envoyé, mode test', envoye: 'Envoyé', echec: 'Échec' };
    const demande = x => `${x.vol}\u00a0m³ pour ${POUR[x.dechet] ?? S.E.dechets[x.dechet].toLowerCase()}, ${jourCourt(S, x.jour)} ${entre(S, x.creneau)}`;
    const precisions = x => [x.place ? `En file d’attente : une benne se libère. Le client accepte jusqu’au ${jourMois(x.fileMax)}` : x.fileMax && `Aucune benne avant le ${jourMois(x.fileMax)} : propose une autre date`, x.echangeDe && (pleineConfiee(S, x) ? `Échange contre la pleine que reprend ${esc(pleineConfiee(S, x).confie)}.${x.besoin?.ouvert ? '' : ' Confie-lui aussi cette benne pour un seul passage.'}` : 'Échange contre une pleine'), x.prio && 'Prioritaire', x.sol === 'rue' && 'Sur la rue : autorisation à vérifier', propose(x)].filter(Boolean).join('<br>');
    const precisionsFile = x => [x.sol === 'rue' && 'Sur la rue : autorisation à vérifier', propose(x)].filter(Boolean).join('<br>');
    const repond = (x, k) => (ok ? `<div class="rang">${x.fileMax && !x.place ? '' : bouton('accepter', x.id, 'Accepter', k)}${bouton('dates', x.id, 'Autre date ou refus', x.fileMax && !x.place ? k : 'lien', 'proposer')}${corriger(S, x)}${confier(S, x, 'lien')}</div>` : '');
    const modifier = x => (ok ? '<br>' + bouton('commande', x.id, 'Modifier', 'lien') : corriger(S, x) && '<br>' + corriger(S, x));
    return `${c ? `<section class="decision"><h1>${demande(c)}\u00a0?</h1><div><p>${esc(c.adresse)}<br>${esc(nomClient(S, c))}</p><p>${contact(c)}</p><p>${precisions(c)}</p></div>${'total' in c ? `<p class="gros">${eur(c.total)}</p>` : ''}${repond(c, 'go')}</section>` : '<h1>Aucune commande à traiter</h1>'}
<div class="planning">${ok ? `<div class="outils">${bouton('va', 'commander', 'Saisir une commande', 'fort')}${arretsAFaire(S).length ? bouton('va', 'repartir', 'Répartir les arrêts') : ''}</div>` : ''}
${groupe(suite.length > 1 ? suite.length + ' autres demandes à traiter' : 'Une autre demande à traiter', suite.map(x => ligne(S, x, `${Maj(jourCourt(S, x.jour))}<br>${creneau(S, x.creneau)}`, `${'total' in x ? `<strong>${eur(x.total)}</strong><br>` : ''}${precisions(x)}${repond(x, 'fort')}`)))}
${groupe('File d’attente', de(S, 'attente').filter(x => !aTraiter(S, x)).sort((a, b) => a.cree - b.cree).map(x => ligne(S, x, `Du ${jourMois(x.jour)}<br>au ${jourMois(x.fileMax)}`, `${'total' in x ? `<strong>${eur(x.total)}</strong><br>` : ''}${precisionsFile(x)}${ok ? `<div class="rang">${bouton('dates', x.id, 'Proposer une date ou refuser', 'lien', 'proposer')}${corriger(S, x)}${confier(S, x, 'lien')}</div>` : ''}`)))}
${groupe('Problèmes à régler', pb.map(x => ligne(S, x, x.problemes.map(p => `<strong>${esc(p.type)}</strong>${p.note ? '<br>' + esc(p.note) : ''}`).join('<br>') + photos(x), `${contact(x)}${ok ? '<br>' + bouton('regler_pb', x.id, 'C’est réglé', 'lien') : ''}`)))}
${groupe('Réponse du client attendue', de(S, 'proposee').map(x => ligne(S, x, Maj(jourCourt(S, x.jour)) + ' proposé', ok ? bouton('repondre', x.id, 'Le client est d’accord', 'lien', 'oui') + corriger(S, x) + bouton('annuler', x.id, 'Annuler', 'lien') : '')))}
${parJour(S, arretsAFaire(S), x => ligne(S, x, verbe(S, x), `${x.route ? 'En route depuis ' + heure(x.route) : creneau(S, creneauArret(x)) + enPremier(x)}${x.chauffeur ? '<br>' + esc(nomChauffeur(S, x.chauffeur)) : ''}${propose(x) ? '<br>' + propose(x) : ''}${modifier(x)}`))}
${groupe('Chez un confrère', de(S, 'acceptee', 'pleine').filter(x => x.confie).map(x => ligne(S, x, verbe(S, x), `${Maj(jourCourt(S, jourArret(x)))}, ${creneau(S, creneauArret(x))}${ok && x.statut === 'acceptee' ? '<br>' + bouton('annuler', x.id, 'Annuler', 'lien') : ''}`)))}
${groupe('Sur chantier', de(S, 'posee').sort((a, b) => a.reste - b.reste).map(x => ligne(S, x, x.attend ? 'Pose en cours d’envoi' : x.reste <= S.E.rappel ? `<strong>${delai(x)}</strong>` : delai(x), ok && !x.attend && !x.recue ? bouton('dates', x.id, 'Programmer l’enlèvement', 'lien', 'enlevement') + '<br>' + corriger(S, x) : corriger(S, x))))}
${groupe('À vider ou à peser', de(S, 'enlevee').map(x => ligne(S, x, 'À peser', '')))}</div>
${S.E.sms?.length ? `<details id="det-sms"><summary>Derniers SMS au chantier</summary><div class="defile"><table><thead><tr><th>Message</th><th>Numéro</th><th>État</th></tr></thead><tbody>${S.E.sms.map(s => `<tr><td>${esc(s.texte)}</td><td>+${esc(s.vers)}</td><td>${statuts[s.statut]}</td></tr>`).join('')}</tbody></table></div></details>` : ''}`;
  },

  confreres(S) {
    const { besoins: B, confreres: K } = S.E, d = S.E.moi.droits, com = c => (c.taux === null ? 'taux pas encore fixé' : eur(c.commission));
    const faites = S.commandes.filter(c => c.recue && c.statut === 'terminee' && 'prixConfrere' in c);
    return `<h1>${B.length ? B.length + (B.length > 1 ? ' demandes de confrères' : ' demande d’un confrère') : 'Aucune demande de confrère'}</h1>
<div class="pile">${B.map(b => `<article class="carte"><div class="rang bords"><div><h2>Besoin d’une ${b.vol}\u00a0m³ à ${esc(b.zone)}</h2><p>${b.fileMax ? `Dès que possible, ${fenetre(b)}` : quand(S, b.jour, b.creneau)}</p><p class="discret">${S.E.dechets[b.dechet]}${b.sol === 'rue' ? ' · sur la rue' : ''}${b.prio ? ' · prioritaire' : ''} · demandé par ${esc(b.de)}</p>${b.echange ? `<p><strong>Échange :</strong> tu poses cette benne en reprenant ta pleine ${num(b.echange)}, au même passage.</p>` : ''}</div>${'prix' in b ? `<div><p class="gros" style="font-size:28px">${eur(b.prix)}</p><p class="discret">HT pour toi${enPlus(b)}. Commission : ${com(b)}</p></div>` : ''}</div>${d.commandes >= 2 ? bouton('prendre', b.id, 'Je prends cette commande', 'go') : ''}</article>`).join('')}</div>
<p class="discret">Le premier qui accepte prend la commande. L’adresse et le contact s’affichent ensuite. Le client reste celui du confrère.</p>
<section class="pile"><h2>Tes confrères</h2>${K.map(k => `<div class="carte rang bords" style="display:flex"><strong>${esc(k.nom)}</strong>${d.commandes >= 3 ? bouton('retirerConfrere', k.id, 'Retirer') : ''}</div>`).join('') || '<p class="discret">Eux seuls voient les commandes que tu proposes. Ajoute un loueur en qui tu as confiance.</p>'}</section>
${d.commandes >= 3 ? `<section class="carte"><h2>Ajouter un confrère</h2><p>L’un crée un code, l’autre le tape ici.</p><div class="scan"><input id="k-code" aria-label="Code du confrère" autocapitalize="characters" autocomplete="off" value="${val(S, 'k-code')}">${bouton('relierConfrere', '', 'Ajouter', 'fort')}</div>${bouton('codeConfrere', '', 'Créer un code pour un confrère')}</section>` : ''}
${faites.length ? `<section class="pile"><h2>Travail fait pour des confrères</h2><div class="defile"><table><thead><tr><th>Commande</th><th>Pour</th><th>Pesée le</th><th>À recevoir HT</th><th>Commission</th></tr></thead><tbody>${faites.map(c => `<tr><td>${esc(c.ref)}</td><td>${esc(c.recue)}</td><td>${new Date(c.peseLe).toLocaleDateString('fr-FR')}</td><td>${eur(c.prixConfrere + c.surpoidsConfrere)}${c.surpoidsConfrere ? `<br><span class="discret">dont ${eur(c.surpoidsConfrere)} de surpoids</span>` : ''}</td><td>${com(c)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}`;
  },

  parc(S) {
    const B = S.E.bennes, regle = S.E.moi.droits.parc >= 3, n = k => B.filter(b => b.etat === k).length, L = B.filter(b => !S.F.filtre || b.etat === S.F.filtre).sort((a, b) => a.num.localeCompare(b.num, 'fr', { numeric: true }));
    const chantiers = Object.entries(Object.groupBy(ici(S, 'posee', 'pleine'), c => c.adresse)).sort((a, b) => b[1].length - a[1].length);
    const ajout = regle ? `<section class="carte"><h2>Ajouter des bennes</h2><div class="champs">${champ(S, 'b-num', 'Premier numéro', 'placeholder="B-101" autocapitalize="characters"')}${choisir(S, 'b-vol', 'Taille', S.E.volumes.map(v => [v, v + '\u00a0m³']), 8)}${champ(S, 'b-nb', 'Combien ?', 'inputmode="numeric"', '1')}</div>${bouton('ajouterBennes', '', 'Ajouter au parc', B.length ? 'fort' : 'go')}</section>` : '';
    if (!B.length) return `<h1>Ton parc est vide</h1><p>Entre tes bennes une fois. Leur état suit ensuite chaque pose, enlèvement et pesée.</p>${peutImporter(S) ? `<section class="carte"><h2>Tu as déjà une liste ?</h2><p>Reprends d’un coup tes bennes, tes clients et les bennes déjà posées.</p>${bouton('va', 'importer', 'Reprendre depuis un tableur', 'go')}</section>` : ''}${ajout}`;
    return `<div class="rang bords"><h1>${n('libre')} ${n('libre') > 1 ? 'bennes libres' : 'benne libre'} sur ${B.length}</h1><div class="rang">${peutImporter(S) ? bouton('va', 'importer', 'Reprendre depuis un tableur') : ''}${bouton('va', 'etiquettes', 'Imprimer les étiquettes')}</div></div>
<div class="choix">${Object.entries(ETATS).map(([k, x]) => `<button id="fi-${k}" data-a="filtre" data-v="${k}" aria-pressed="${S.F.filtre === k}"><span style="font-size:26px">${n(k)}</span><small>${x}</small></button>`).join('')}</div>
<div class="deux"><div class="bennes">${L.map(b => `<button data-a="benne" data-v="${esc(b.num)}" aria-label="${esc(b.num)}, ${b.vol}\u00a0m³, ${ETATS[b.etat]}">${icone(b.etat)}${num(b.num)}${b.vol}\u00a0m³</button>`).join('') || '<p class="discret">Aucune benne dans cet état.</p>'}</div>
<section class="pile"><h2>Par chantier</h2>${chantiers.length ? `<table><thead><tr><th>Chantier</th><th>Bennes</th><th>Pleines</th></tr></thead><tbody>${chantiers.map(([a, c]) => `<tr><td>${esc(a)}</td><td>${c.length}</td><td>${c.filter(x => x.statut === 'pleine').length}</td></tr>`).join('')}</tbody></table>` : '<p class="discret">Aucune benne posée.</p>'}</section></div>${ajout}${regle ? `<section class="carte"><h2>Traceurs</h2><p>${B.filter(b => b.traceur).length} ${B.filter(b => b.traceur).length > 1 ? 'bennes ont' : 'benne a'} un traceur. Pour en poser un, touche la benne et tape son numéro de série.</p><p>${S.E.traceursBranches ? 'La réception des positions est ouverte.' : 'Pour recevoir les positions, crée une clé et donne-la au fabricant.'}</p>${bouton('cleTraceurs', '', S.E.traceursBranches ? 'Changer la clé' : 'Créer la clé')}</section>` : ''}`;
  },
  etiquettes(S) {
    return `<div class="rang bords ecran"><h1>Étiquettes à coller sur les bennes</h1><div class="rang">${bouton('va', 'parc', 'Retour au parc')}${bouton('imprimer', '', 'Imprimer', 'go')}</div></div><div class="etiquettes">${S.E.bennes.slice().sort((a, b) => a.num.localeCompare(b.num, 'fr', { numeric: true })).map(b => { const q = qrcode(0, 'Q'); q.addData('UW:' + b.num); q.make(); return `<div>${q.createSvgTag({ scalable: true, margin: 8 })}<span class="num">${esc(b.num)}</span>${b.vol}\u00a0m³</div>`; }).join('')}</div>`;
  },

  tournee(S) {
    const { L, c, n, total, titre: t } = arretEnCours(S), agit = S.E.moi.droits.camions >= 2;
    if (!c) return `<h1>${t}</h1><p>Les poses acceptées et les enlèvements demandés s’ajoutent ici tout seuls.</p>${aVider(S)}${suivi(S)}`;
    const pose = c.statut === 'acceptee', { lie, ech } = echange(S, c), N = 'n-' + c.id, X = 'x-' + c.id, lu = S.V[N], luVide = S.V[X], attendu = !lu ? N : ech && !luVide ? X : '', tel = c.contactTel?.replace(/[^\d+]/g, '');
    const relire = v => bouton('relire', v, 'Changer', 'lien');
    const action = !agit ? '' : attendu && S.V['t-' + attendu] !== undefined
      ? `<label for="t-${attendu}">${attendu === X ? 'Numéro de la benne vide' : 'Numéro de la benne'}</label><div class="scan"><input id="t-${attendu}" autocapitalize="characters" autocomplete="off" value="${val(S, 't-' + attendu)}">${bouton('valider', attendu, 'Valider', 'go')}</div>`
      : attendu ? bouton('scan', attendu, attendu === X ? 'Scanner la vide' : pose ? 'Scanner la benne à poser' : 'Scanner ' + esc(c.num), 'go grand')
        : bouton(pose ? 'poser' : 'enlever', c.id, pose ? 'Confirmer la pose' : ech ? 'Confirmer l’échange' : 'Confirmer l’enlèvement', 'go grand');
    return `<h1>${t}</h1><div class="tour"><article class="arret">${n ? `<div class="fait" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i class="${i < n ? 'ok' : ''}"></i>`).join('')}</div>` : ''}
${pose ? `<div class="sujet"><strong>Poser une vide</strong><p class="num">${lu ? esc(lu) : c.vol + '\u00a0m³'}</p></div>${lu ? `<div class="contre"><span>${c.vol}\u00a0m³, ${S.E.dechets[c.dechet].toLowerCase()}</span>${relire(N)}</div>` : ''}`
    : `<div class="sujet pleine"><strong>Reprendre la pleine</strong><p class="num">${esc(c.num)}</p></div>${lu ? `<div class="contre"><span>${esc(c.num)} est lue</span>${relire(N)}</div>` : ''}${ech ? `<div class="contre"><span>${luVide ? 'Laisser la vide ' + num(luVide) : `Laisser une vide de ${lie.vol}\u00a0m³`}</span>${luVide ? relire(X) : icone('libre', 62)}</div>` : ''}`}
<div class="ou"><h2>${esc(c.adresse).replace(/,\s*(?=\d{5}\b)/, '<br>')}</h2><p>${Maj(jourCourt(S, jourArret(c)))}, ${entre(S, creneauArret(c))}.${c.contactNom ? ` Sur place : ${esc(c.contactNom)}.` : ''}</p>${urgent(c) ? `<p><strong>${c.rang ? 'Prioritaire.' : 'Prioritaire : en premier ce jour-là.'}</strong></p>` : ''}${c.chauffeur && c.chauffeur !== S.E.moi.id ? `<p>Prévu pour ${esc(nomChauffeur(S, c.chauffeur))}.</p>` : ''}${proches(S, c, L)}${lie && !ech ? '<p class="alerte">Le client demande un échange. La benne vide n’est pas encore accordée.</p>' : ''}${problemes(c)}${photos(c)}</div>
<div class="gestes"><a href="https://www.google.com/maps/dir/?api=1&amp;destination=${encodeURIComponent(c.adresse)}" target="_blank" rel="noopener">Itinéraire</a>${tel ? `<a href="tel:${esc(tel)}">Appeler ${esc(c.contactNom?.split(/[ ,]/)[0]) || 'le chantier'}</a>` : ''}${c.route ? `<span>En route depuis ${heure(c.route)}</span>` : agit ? bouton('partir', c.id, 'Je pars') : ''}${agit ? prendre(S, c, pose ? 'Pose' : 'Enlèvement') : ''}</div>
${agit ? `<div class="bas">${action}<div class="rang">${attendu && S.V['t-' + attendu] === undefined ? bouton('taper', attendu, 'Taper le numéro', 'lien') : ''}${bouton('signaler', c.id, pose ? 'Je ne peux pas la poser' : 'Je ne peux pas la prendre', 'lien')}</div></div>` : ''}</article>
<div class="planning">${aVider(S)}${suivi(S)}${peutRepartir(S) ? `<div>${bouton('va', 'repartir', 'Répartir les arrêts')}</div>` : ''}${parJour(S, L.filter(x => x !== c), x => ligne(S, x, verbe(S, x), `${creneau(S, creneauArret(x))}${enPremier(x)}${x.chauffeur && x.chauffeur !== S.E.moi.id ? '<br>' + esc(nomChauffeur(S, x.chauffeur)) : ''}<br>${bouton('arret', x.id, 'Voir cet arrêt', 'lien')}`))}</div></div>`;
  },

  bascule(S) {
    const L = ici(S, 'enlevee'), agit = S.E.moi.droits.bascule >= 2, ctl = S.E.bennes?.filter(b => b.etat === 'controle') ?? [];
    return `<h1>${L.length ? L.length + (L.length > 1 ? ' bennes à peser' : ' benne à peser') : 'Rien à peser'}</h1>${L.length ? '' : '<p>Une benne arrive ici dès que le chauffeur confirme l’enlèvement.</p>'}<div class="pile">${L.map(c => `<article class="carte"><div class="rang">${icone('enlevee', 96)}<div><h2>${num(c.num)}</h2><p>${titre(S, c)}, ${esc(c.adresse)}</p></div></div>${photos(c)}${agit ? `<div class="rang">${prendre(S, c, 'Pesée')}${vider(S, c, '')}</div>` : ''}${!agit ? '' : c.plein ? `<p>Camion plein : <strong>${kg(c.plein)}</strong></p>${pese(S, c, 'Camion après vidage, en kg')}${choisir(S, 'dc-' + c.id, 'Déchet constaté', Object.entries(S.E.dechets), c.dechet)}<div class="rang">${bouton('peserVide', c.id, 'Peser, benne en bon état', 'go', 'oui')}${bouton('peserVide', c.id, 'Peser, benne à contrôler', '', 'non')}</div>` : `${pese(S, c, 'Camion plein, en kg')}${bouton('peserPlein', c.id, 'Enregistrer le poids plein', 'fort')}`}</article>`).join('')}</div>
${ctl.length ? `<section class="pile"><h2>À contrôler avant retour au parc</h2>${ctl.map(b => `<div class="carte rang bords" style="display:flex"><div class="rang">${icone('controle')}${num(b.num)}</div>${agit ? bouton('remettreBenne', b.num, 'Bon état, remettre au parc', 'fort') : ''}</div>`).join('')}</section>` : ''}${S.E.moi.droits.bascule >= 3 ? `<section class="carte"><h2>${S.E.basculeBranchee ? 'Boîtier de bascule autorisé' : 'Relier la bascule'}</h2><p>Le boîtier branché sur la bascule envoie le poids à l’appli avec une clé.</p>${bouton('cleBascule', '', S.E.basculeBranchee ? 'Remplacer la clé' : 'Créer la clé')}</section>` : ''}${sectionExutoires(S)}`;
  },

  bons(S) {
    const L = S.commandes.filter(c => c.net).sort((a, b) => b.peseLe - a.peseLe), corrige = S.E.moi.droits.bascule >= 3;
    if (!L.length) return `<h1>Aucun bon de pesée</h1><p>${S.E.moi.client ? 'Ton bon arrive ici dès que ta benne est pesée.' : 'Le bon se crée seul quand les deux pesées sont faites.'}</p>`;
    return `<div class="rang bords"><h1>${kg(L.reduce((t, c) => t + c.net, 0))} pesés</h1>${bouton('copier', '', 'Copier pour un tableur')}</div><div class="defile"><table><thead><tr><th>Bon</th><th>Date</th><th>Benne</th><th>Déchet</th><th>Plein</th><th>Vide</th><th>Net</th>${L.some(c => 'total' in c) ? '<th>Total HT</th>' : ''}</tr></thead><tbody>${L.map(c => `<tr><td>${esc(c.ref)}<br><span class="discret">${esc(c.adresse)}</span>${photos(c)}</td><td>${new Date(c.peseLe).toLocaleDateString('fr-FR')}</td><td>${esc(c.num)}</td><td>${S.E.dechets[c.constate]}${c.constate === c.dechet ? '' : `<br><span class="discret">Annoncé : ${S.E.dechets[c.dechet].toLowerCase()}</span>`}${c.exutoireNom ? `<br><span class="discret">${vidage(c)}</span>` : ''}</td><td>${kg(c.plein)}</td><td>${kg(c.vide)}</td><td><strong>${kg(c.net)}</strong>${corrige && !c.attend && !c.confie ? '<br>' + bouton('corriger', c.id, 'Corriger', 'lien') : ''}</td>${'total' in c ? `<td>${eur(c.total)}${supplements(c) ? `<br><span class="discret">dont ${supplements(c)}</span>` : ''}</td>` : c.recue && L.some(x => 'total' in x) ? '<td class="discret">Chez le confrère</td>' : ''}</tr>`).join('')}</tbody></table></div>`;
  },

  equipe(S) {
    const { E, F } = S, loueur = E.moi.role === 'loueur', cl = loueur && F.qui === 'client', geres = actifs(E.clients).filter(c => c.gere), regle = E.moi.droits.equipe >= 3, P = cl ? E.profilsClient : E.profils;
    return `<h1>${E.equipe.length > 1 ? E.equipe.length + ' personnes ont un accès' : loueur ? 'Invite ton équipe et tes clients' : 'Invite ton équipe'}</h1><div class="pile">${E.equipe.map(p => `<div class="carte rang bords" style="display:flex"><div><strong>${esc(p.nom)}</strong><p>${p.profils.map(k => (p.client ? E.profilsClient : E.profils)[k]?.nom).join(' + ')}${p.client ? ', ' + esc(E.clients.find(c => c.id === p.client)?.nom) : ''}</p><p class="discret">${esc(p.email)}${p.pret ? '' : ' · n’a pas encore ouvert son lien'}</p></div>${regle ? bouton('personne', p.id, 'Modifier') : ''}</div>`).join('')}</div>
${regle ? `<section class="carte"><h2>Inviter une personne</h2>${loueur ? `<div class="choix">${option('qui', 'interne', 'De ton entreprise', '', !cl, false, 'qui')}${option('qui', 'client', 'Chez un client', '', cl, false, 'qui')}</div>` : ''}<div class="champs">${champ(S, 'i-nom', 'Nom')}${champ(S, 'i-email', 'E-mail', 'type="email"')}${cl ? choisir(S, 'i-client', 'Client', [['', 'Choisir'], ...geres.map(c => [c.id, c.nom])]) : ''}</div>${cl ? `<details id="det-client2"><summary>Ajouter un client</summary><div class="scan"><input id="nouveauClient" aria-label="Nom du nouveau client" value="${val(S, 'nouveauClient')}">${bouton('ajouterClient', '', 'Ajouter', 'fort')}</div></details><p>Le chef de chantier voit ses propres commandes, sans les prix. Le siège voit tous les chantiers, avec les prix. Un client relié à plusieurs loueurs gère lui-même ses accès.</p>` : '<p>Les profils s’additionnent.</p>'}<div class="choix">${Object.entries(P).map(([k, p]) => option('profil', k, p.nom, '', F.profils.includes(k), false, 'profil')).join('')}</div>${bouton('inviter', '', 'Créer son lien d’accès', 'go')}</section>` : ''}
${loueur && E.moi.droits.commandes >= 3 ? `<section class="carte"><h2>Relier un client déjà inscrit</h2><p>Demande-lui un code : il le crée dans son onglet « Loueurs ».</p><div class="champs">${champ(S, 'l-code', 'Code du client', 'autocapitalize="characters" autocomplete="off"')}${choisir(S, 'l-client', 'Sa fiche chez toi', [['', 'Nouvelle fiche'], ...geres.map(c => [c.id, c.nom])])}</div><p class="discret">Pour reprendre avec un ancien client, laisse « Nouvelle fiche » : tu retrouves la sienne. Si tu choisis une fiche existante, elle garde ses commandes. Les accès que tu y avais créés sont fermés : c’est au client de les rouvrir. Il faut aussi que son identité soit vérifiée par la plateforme.</p>${E.clients.some(c => c.verifie) ? `<p class="discret">Identité vérifiée : ${E.clients.filter(c => c.verifie).map(c => esc(c.nom)).join(', ')}.</p>` : ''}${bouton('relierClient', '', 'Relier', 'fort')}</section>` : ''}
${regle && E.activites?.length ? `<section class="carte"><h2>Ajouter une activité</h2><p>Ton entreprise a une autre activité ? Ajoute-la ici, sans créer un deuxième compte. Tu passes de l’une à l’autre à côté de ton nom, et chacune garde ses propres accès.</p><div class="champs">${choisir(S, 'ac-role', 'Activité', E.activites.map(a => [a.role, a.nom]))}${champ(S, 'ac-code', 'Code d’inscription, si on t’en a donné un', 'autocomplete="off"')}</div>${bouton('ajouterRole', '', 'Ajouter cette activité', 'fort')}</section>` : ''}`;
  },

  reglages(S) {
    const t = S.E.tarifs, regle = S.E.moi.droits.finances >= 3, c = (k, n) => `<label>${n}<input id="t-${k}" data-r="${k}" inputmode="decimal" value="${val(S, 't-' + k, String(t[k]).replace('.', ','))}"></label>`, bloc = (n, L) => `<section class="pile"><h2>${n}</h2><div class="champs">${L.map(x => c(...x)).join('')}</div></section>`;
    const oui = (k, n) => `<label>${n}<select id="t-${k}" data-r="${k}">${[[1, 'Oui'], [0, 'Non']].map(([v, x]) => `<option value="${v}" ${String(S.V['t-' + k] ?? t[k]) === String(v) ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`;
    return `<h1>Tarifs et capacité</h1><p>Les valeurs de départ sont des exemples. Une commande garde les tarifs du jour où elle est passée.</p><fieldset style="border:0;padding:0;margin:0" class="pile large" ${regle ? '' : 'disabled'}>
${bloc('Prix HT par taille', S.E.volumes.map(v => ['v' + v, v + '\u00a0m³']))}${bloc('À ajouter ou retirer selon le déchet', Object.entries(S.E.dechets))}${bloc('Durée et priorité', [['jours', 'Jours inclus'], ['location', 'Jour en plus'], ['rappel', 'Prévenir combien de jours avant ?'], ['prio', 'Supplément prioritaire'], ['prioMax', 'Places prioritaires par jour']])}
${bloc('Poids', [['incGravats', 'Tonnes de gravats incluses'], ['supGravats', 'Tonne de gravats en plus'], ['incAutres', 'Tonnes incluses, autres déchets'], ['supAutres', 'Tonne en plus, autres déchets']])}${bloc('Camions', [['camions', 'Camions disponibles'], ['arretsJour', 'Arrêts par camion et par jour']])}
<section class="pile"><h2>Automatismes</h2><div class="champs">${oui('auto', 'Accepter seul les commandes simples')}${oui('sms', 'Prévenir le chantier par SMS')}${oui('nomConfrere', 'Donner au client le nom du confrère qui intervient')}</div></section><section class="pile"><h2>Suivi des camions</h2><div class="champs">${oui('suivi', 'Permettre aux chauffeurs de partager leur position')}</div><p>Avant de répondre oui, informe chaque chauffeur par écrit, et le CSE s’il y en a un. Le chauffeur démarre et arrête lui-même le partage. Le trajet est effacé au bout de 60 jours.</p></section>${regle ? bouton('regler', '', 'Enregistrer', 'go') : ''}</fieldset>`;
  },
};

export function arretsAFaire(S) {
  // Le jour, puis les urgences et les retards pas encore classés, puis l'ordre choisi, puis l'heure. Un retard se fait aujourd'hui.
  const cle = c => { const j = jourArret(c), retard = j < S.E.jour; return (retard ? S.E.jour : j) + (c.rang ? '1' + String(c.rang).padStart(3, '0') : urgent(c) || retard ? '0' + j : '2') + creneauArret(c); };
  // Une pose liée à un enlèvement encore à faire est le même arrêt
  return S.commandes.filter(c => !c.confie).filter(c => c.statut === 'pleine' || (c.statut === 'acceptee' && !S.commandes.some(x => x.id === c.echangeDe && x.statut === 'pleine'))).sort((a, b) => cle(a).localeCompare(cle(b)));
}

/** Où en est une relation terminée. */
export const finie = (x, n, autre) => `${x.finParMoi ? 'Tu as' : autre + ' a'} mis fin à la relation le ${new Date(x.fin).toLocaleDateString('fr-FR')}.${n ? ` ${n} commande${n > 1 ? 's' : ''} encore en cours, jusqu’à la pesée.` : ''}`;

export const fermer = '<button data-a="ferme">Fermer</button>', boite = (t, c) => `<div class="pile" style="gap:18px"><h2>${t}</h2>${c}</div>`;
export const dialogues = {
  ...dialoguesFiche,
  ...dialoguesPistes,
  ...dialoguesFacturation,
  ...dialoguesRachat,
  ...dialoguesVentes,
  ...dialoguesProspects,
  ...dialoguesMarche,
  ...dialoguesIdentite,
  ...dialoguesSignature,
  ...dialoguesCorrections,
  ...dialoguesExutoires,
  quitter: n => boite('Des actions ne sont pas parties', `<p>${n > 1 ? n + ' actions restent' : 'Une action reste'} sur ce téléphone. Elles partiront quand tu te reconnecteras ici avec ton compte.</p><button data-a="sortirQuandMeme">Quitter quand même</button>${fermer}`),
  annuler: c => boite('Annuler cette commande ?', `<p>${esc(c.adresse)}<br>${esc(c.ref)}</p>${bouton('annulerOui', c.id, 'Oui, annuler la commande', 'go')}${fermer}`),
  commande(S, c) {
    const { lie } = echange(S, c);
    return boite(`${verbe(S, c)} : ${titre(S, c)}`, `<p>${esc(c.adresse)}<br>${contact(c)}<br><span class="discret">${esc(c.ref)}</span></p>${bouton('dates', c.id, 'Changer la date', 'fort', 'decaler')}${corriger(S, c) && bouton('correction', c.id, 'Corriger la commande')}${c.recue ? (c.statut === 'acceptee' && !c.route ? bouton('rendre', c.id, 'Rendre au confrère') : lie?.recue && lie.statut === 'acceptee' && !c.route ? bouton('rendre', lie.id, 'Rendre la benne vide de l’échange au confrère') : '') : c.statut === 'acceptee' ? confier(S, c) + bouton('annuler', c.id, 'Annuler la commande') : lie ? bouton('annuler', lie.id, 'Annuler la benne vide demandée en échange') : ''}${fermer}`);
  },
  scan: () => boite('Vise l’étiquette de la benne', `<video id="video" playsinline muted></video>${fermer}`),
  probleme: (S, c) => boite('Signaler un problème', `<p>${esc(c.adresse)}</p><label>Quel problème ?<select id="p-type">${S.E.problemes.map(p => `<option>${esc(p)}</option>`).join('')}</select></label><label>Précision<input id="p-note"></label><label>Photo<input id="p-photo" type="file" accept="image/*" capture="environment" style="padding-top:9px"></label>${bouton('signalerOk', c.id, 'Envoyer', 'go')}${bouton('dates', c.id, 'Changer plutôt la date', '', 'decaler')}${fermer}`),
  corriger: (S, c) => boite('Corriger le bon ' + esc(c.ref), `<label>Camion plein, en kg<input id="co-plein" inputmode="numeric" value="${c.plein}"></label><label>Camion vide, en kg<input id="co-vide" inputmode="numeric" value="${c.vide}"></label><label>Déchet constaté<select id="co-dechet">${Object.entries(S.E.dechets).map(([k, n]) => `<option value="${k}" ${k === c.constate ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${c.exutoire ? `<label>Exutoire<select id="co-exutoire">${[...(S.E.exutoires.some(e => e.id === c.exutoire) ? [] : [{ id: c.exutoire, nom: c.exutoireNom }]), ...S.E.exutoires].map(e => `<option value="${esc(e.id)}" ${e.id === c.exutoire ? 'selected' : ''}>${esc(e.nom)}</option>`).join('')}</select></label><label>Numéro du bon<input id="co-ticket" maxlength="40" value="${esc(c.ticket ?? '')}"></label>` : ''}${bouton('corrigerOk', c.id, 'Corriger', 'go')}${fermer}`),
  dates(S) {
    const { c, k, K } = S.dates, { F } = S, t = S.E.moi.client ? offre(S, c.loueur).tarifs : c.recue ? undefined : grille(S, c.client), enl = k === 'enlevement', L = K.filter(x => x.creneaux.length && (!enl || !F.prioEnl || x.prio)).flatMap(x => x.creneaux.map(i => [x.jour + '|' + i, quand(S, x.jour, i) + (!x.benne && (k === 'proposer' || (enl && F.mode === 'remplacer')) ? ' (benne à confirmer)' : '')]));
    const termine = !!(S.E.moi.client ? offre(S, c.loueur) : S.E.clients?.find(x => x.id === c.client))?.fin; if (termine) F.mode = 'enlever';
    return boite(enl ? 'Faire enlever la benne ' + num(c.num) : k === 'proposer' ? 'Proposer une autre date' : 'Changer la date', `<p>${esc(c.adresse)}</p>
${enl ? `<div class="choix">${option('mode', 'enlever', 'Enlever', '', F.mode === 'enlever', false, 'datesChoix')}${termine ? '' : option('mode', 'remplacer', 'Remplacer', 'Par une benne vide', F.mode === 'remplacer', false, 'datesChoix')}</div><div class="choix">${option('prioEnl', '0', 'Standard', '', !F.prioEnl, false, 'datesChoix')}${option('prioEnl', '1', 'Prioritaire', t ? '+ ' + eur(t.prio) + ' HT' : 'Avec supplément', F.prioEnl, !K.some(x => x.prio), 'datesChoix')}</div>` : ''}
${L.length ? `<label>Date, heure indicative<select id="d-date">${L.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></label><button class="go" data-a="datesOk">${enl ? 'Demander le passage' : k === 'proposer' ? 'Proposer au client' : 'Changer la date'}</button>` : '<p class="alerte">Aucune date possible dans les deux semaines.</p>'}
${k === 'proposer' ? `<label>Motif, en cas de refus<input id="motif"></label>${bouton('refuser', c.id, 'Refuser la commande')}` : ''}${fermer}`);
  },
  benne(S, n) {
    const b = S.E.bennes.find(x => x.num === n), c = S.commandes.find(x => x.num === n && ['posee', 'pleine', 'enlevee'].includes(x.statut)), d = S.E.moi.droits.parc;
    return boite(num(n), `<div>${icone(b.etat, 120)}</div><p><strong>${ETATS[b.etat]}</strong>, ${b.vol}\u00a0m³</p>${c ? `<p>${S.E.dechets[c.dechet]}, ${esc(c.adresse)}</p>` : ''}${b.etat === 'controle' && d >= 2 ? bouton('remettreBenne', n, 'Bon état, remettre au parc', 'fort') : ''}${b.traceur ? `<p class="${b.traceur.muet ? 'alerte' : ''}">Traceur ${esc(b.traceur.ref)} : ${b.traceur.vu ? 'dernier signal ' + ilya(b.traceur.vu) : 'aucun signal reçu'}${b.traceur.pile == null ? '' : `, pile à ${b.traceur.pile}\u00a0%`}.</p>` : ''}${d >= 3 ? `<label>Numéro de série du traceur<input id="tr-ref" autocomplete="off" value="${esc(b.traceur?.ref ?? '')}"></label>${bouton('poserTraceur', n, b.traceur ? 'Changer ou retirer le traceur' : 'Poser ce traceur')}` : ''}${S.E.historique.includes('bennes') ? bouton('fiche', n, 'Voir tout son historique', 'fort', 'benne') : ''}${!c && d >= 3 ? bouton('retirerBenne', n, 'Retirer du parc') : ''}${fermer}`);
  },
  confier(S, c) {
    const s = pleineConfiee(S, c), b = s?.besoin ?? {}, k = c.dechet === 'gravats' ? 'Gravats' : 'Autres', chez = s ? esc(s.confie) : '', n = x => (x == null ? '' : String(x).replace('.', ','));
    return boite(s ? `Confier l’échange à ${chez}` : 'Confier à un confrère', `<p>${s ? `${chez} pose cette benne vide en reprenant la pleine ${num(s.num)}, au même passage. Lui seul reçoit la proposition.` : 'Tes confrères voient la zone, la date, la taille, le déchet et le prix. Celui qui accepte reçoit ensuite l’adresse et le contact.'} Ton client reste le tien, et tu lui factures comme d’habitude. ${S.E.tarifs?.nomConfrere === 0 ? 'Il apprend qu’un confrère intervient, sans son nom.' : 'Il voit le nom du confrère qui intervient.'}</p>
<label>Zone, sans l’adresse<input id="c-zone" value="${esc(b.zone ?? c.adresse.match(/\b\d{5}\b.*$/)?.[0] ?? '')}"></label><label>Ce que tu paies au confrère, en € HT<input id="c-prix" inputmode="numeric" value="${n(b.prix)}"></label>
<div class="champs"><label>Tonnes incluses<input id="c-tonnes" inputmode="decimal" value="${n(s ? b.tonnes : S.E.tarifs?.['inc' + k])}"></label><label>Tonne en plus, en € HT<input id="c-sup" inputmode="numeric" value="${n(s ? b.prixSup : S.E.tarifs?.['sup' + k])}"></label></div><p class="discret">${s ? 'Repris de la commande précédente.' : 'Repris de tes tarifs habituels, pas des prix négociés avec ton client.'} Laisse les tonnes vides pour un prix ferme, quel que soit le poids.</p>${bouton('confierOk', c.id, s ? 'Proposer à ' + chez : 'Proposer à mes confrères', 'go')}${fermer}`);
  },
  finirLien(S, id) {
    const cl = S.E.moi.client, x = (cl ? S.E.loueurs : S.E.clients).find(l => l.id === id), L = S.commandes.filter(c => (cl ? c.loueur : c.client) === id), n = (...s) => L.filter(c => s.includes(c.statut)).length, a = n('attente', 'proposee'), b = n('acceptee', 'posee', 'pleine', 'enlevee');
    return boite(`Mettre fin à la relation avec ${esc(x.nom)} ?`, `<ul><li>${cl ? 'Tu ne pourras plus lui commander de benne.' : 'Ce client ne pourra plus te commander de benne, et tu ne pourras plus en saisir pour lui.'}</li>${a ? `<li><strong>${a > 1 ? a + ' demandes pas encore acceptées seront annulées' : 'Une demande pas encore acceptée sera annulée'}.</strong></li>` : ''}${b ? `<li>${b > 1 ? b + ' commandes déjà acceptées vont' : 'Une commande déjà acceptée va'} jusqu’à la pesée.</li>` : ''}<li>Vous gardez tous les deux les commandes, les bons et le registre.</li>${!cl && x.gere ? '<li>Ses accès restent ouverts pour relire son historique, mais tu ne les gères plus.</li>' : ''}</ul><p>Tu peux revenir sur cette décision. ${cl ? 'Le loueur' : 'Le client'} ne le peut pas sans toi.</p>${bouton('finirLienOui', id, 'Mettre fin', 'go')}${fermer}`);
  },
  reprendre: S => boite('Gérer mes accès', `<p>Pour travailler avec plusieurs loueurs, c’est toi qui gères les accès de ton entreprise. Ton loueur actuel ne pourra plus en ajouter ni en modifier.</p><p><strong>Tous les autres accès de ton entreprise seront fermés.</strong> Réinvite ensuite ton équipe dans l’onglet « Équipe » : chacun retrouvera ses commandes.</p><form id="f-reprise"><label>Code reçu par téléphone<input name="code" autocapitalize="characters" autocomplete="off" required></label><input type="hidden" autocomplete="username" value="${esc(S.E.moi.email)}">${mdpNeuf}<button class="go" type="submit">Fermer les autres accès et créer le code</button></form>${fermer}`),
  code: (c, t = 'Ton code') => (c ? boite(t, `<p class="gros" style="font-size:30px">${esc(c)}</p><p>Il sert une seule fois, dans les 7 jours. Il ne sera plus affiché.</p>${fermer}`) : boite('Code créé', `<p>Le code n’a pas pu s’afficher à cause d’une coupure. Crée-en un nouveau.</p>${fermer}`)),
  suspendre: p => boite('Suspendre ' + esc(p.nom), `<p>Elle ne recevra plus de nouvelle commande. Celles en cours continuent.</p><label>Motif, visible par l’entreprise<input id="su-motif"></label>${bouton('suspendreOk', p.id, 'Suspendre', 'go')}${fermer}`),
  refusDoc: id => boite('Refuser ce document', `<label>Motif, visible par l’entreprise<input id="rd-motif"></label>${bouton('docNonOk', id, 'Refuser', 'go')}${fermer}`),
  suivi: () => boite('Partager ta position ?', `<p>Ton responsable verra ton camion sur la carte pendant ta tournée. Les clients ne le voient pas.</p><p>Le patron et le responsable camions peuvent aussi ouvrir ton trajet. Tu vois qui l’a fait dans « Mes trajets ».</p><p>Tu l’arrêtes quand tu veux, par exemple pendant ta pause. Il s’arrête aussi seul après ton dernier arrêt, ou au bout de 10 heures. Le trajet est effacé après 60 jours.</p><p>Ta position part seulement si l’appli reste ouverte à l’écran.</p>${bouton('suiviOui', '', 'Partager ma position', 'go')}${fermer}`),
  cle: (c, quoi = 'Clé de la bascule', qui = 'à la personne qui installe le boîtier') => boite(quoi, c ? `<p>Donne-la ${qui}. Elle ne sera plus affichée, et l’ancienne ne marche plus.</p><input id="lien" readonly value="${esc(c)}" aria-label="Clé"><button class="go" data-a="copierLien">Copier la clé</button>${fermer}` : `<p>La clé n’a pas pu s’afficher à cause d’une coupure. Crée-en une nouvelle.</p>${fermer}`),
  lien: l => (l ? boite('Son lien d’accès', `<p>Envoie-lui ce lien. Il sert une seule fois, dans les 7 jours, pour choisir son mot de passe. Il ne sera plus affiché.</p><input id="lien" readonly value="${esc(location.origin + l)}" aria-label="Lien d’accès"><button class="go" data-a="copierLien">Copier le lien</button>${fermer}`) : boite('Accès créé', `<p>Le lien n’a pas pu s’afficher à cause d’une coupure. Ouvre « Modifier » sur cette personne, puis crée un nouveau lien.</p>${fermer}`)),
  personne: S => boite(esc(S.personne.nom), `<p>${esc(S.personne.email)}</p><div class="choix">${Object.entries(S.personne.client ? S.E.profilsClient : S.E.profils).map(([k, p]) => option('profil', k, p.nom, '', S.F.profils.includes(k), false, 'profil')).join('')}</div><button class="go" data-a="changerProfils">Enregistrer les droits</button><button data-a="nouveauLien">Créer un nouveau lien d’accès</button><button data-a="retirerAcces">Retirer l’accès</button>${fermer}`),
};
