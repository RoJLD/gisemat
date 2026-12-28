import { esc, eur, kg, champ, choisir, bouton, option, boite, fermer } from './vues.js';

const VUES = [['offre', 'À vendre'], ['recherche', 'Recherches'], ['miens', 'Mes annonces']];
const jour = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const nom = (S, l) => `${S.E.dechets[l.dechet]}, ${kg(l.kg)}`;
/** Est-ce moi qui reçois la matière ? Le prix positif est payé par celui qui la reçoit. */
const recois = l => (l.sens === 'offre') !== l.mien;
const montant = l => (l.prix ? eur(Math.abs(l.prix)) + ' HT' : 'Gratuit');
const sensPrix = l => (!l.prix ? '' : (l.prix > 0) === recois(l) ? 'à payer' : 'que tu reçois');
const tonne = l => (l.prix ? `soit ${eur(Math.round(Math.abs(l.prix) / l.kg * 1000))} la tonne` : '');
const prix = l => `<strong>${montant(l)}</strong> ${sensPrix(l)}${l.prix ? `<br><span class="discret">${tonne(l)}</span>` : ''}`;
const REGIMES = { inconnu: 'Statut pas encore établi : à vérifier avec le vendeur avant le transport', dechet: 'Déclaré comme déchet : son transport et son suivi restent ceux d’un déchet', produit: 'Déclaré comme produit par le vendeur, qui doit pouvoir le prouver' };
const tel = t => (t ? `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>` : '');
const contact = c => [esc(c.nom), tel(c.tel), `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`].filter(Boolean).join(' · ');

function ligne(S, l) {
  const etat = l.statut === 'reserve' ? `<p class="note"><strong>${l.mien ? 'Réservée par' : 'Réservée chez'} ${esc(l.avec)}</strong> le ${jour(l.reserveLe)}\n${contact(l.contact)}</p>` : '';
  const gestes = !l.agit ? '' : l.statut === 'reserve' ? (l.vend ? bouton('lotParti', l.id, 'La matière est partie', 'fort') : '') + bouton('lotLiberer', l.id, 'Annuler la réservation')
    : l.mien ? bouton('lotRetirer', l.id, 'Retirer l’annonce') : bouton('lotReserver', l.id, l.sens === 'offre' ? 'Réserver ce lot' : 'J’ai ce qu’il faut', 'fort');
  return `<li><div><h2>${l.mien ? (l.sens === 'offre' ? 'À vendre : ' : 'Recherche : ') : ''}${nom(S, l)}</h2><p>${esc(l.ville)}${l.distance === null ? '' : ` · à ${l.distance < 1 ? 'moins de 1' : l.distance}\u00a0km`}${l.mien ? '' : ' · ' + esc(l.de)}</p></div><div><p>${prix(l)}</p></div>
${l.note ? `<p class="discret">${esc(l.note)}</p>` : ''}<p class="discret">${l.regime ? (l.mien && l.regime === 'inconnu' ? 'Statut pas encore établi' : REGIMES[l.regime]) + '. ' : ''}${l.mien ? (l.portee === 'confreres' ? 'Vue de tes confrères seulement. ' : 'Vue des loueurs et des recycleries. ') : ''}Publiée le ${jour(l.cree)}.</p>${etat}${gestes ? `<div class="rang">${gestes}</div>` : ''}</li>`;
}

function formulaire(S) {
  const { F } = S, loueur = S.E.moi.role === 'loueur', offre = (F.maSens ?? 'offre') === 'offre', seuls = loueur && (!offre || F.maPortee === 'confreres'), M = Object.entries(S.E.dechets).filter(([k]) => !loueur || !offre || S.E.stock[k].reste - (S.E.stock[k].annonce ?? 0) > 0);
  const paie = F.maPaie ?? 'receveur', stock = k => (loueur && offre ? `, ${kg(S.E.stock[k].reste - (S.E.stock[k].annonce ?? 0))} en stock` : '');
  return `<details id="det-lot"><summary>Publier une annonce</summary><div class="pile large" style="padding-top:12px"><div class="choix">${option('maSens', 'offre', 'Je vends', 'Un lot que tu as déjà', offre)}${option('maSens', 'recherche', 'Je cherche', loueur ? 'Vue de tes confrères seulement' : 'Une matière à acheter', !offre)}</div>
${!M.length ? '<p>Tu n’as pas de matière en stock hors annonces. Le stock se remplit à chaque benne pesée.</p>' : seuls && !S.Q.confreres ? `<p>Seuls tes confrères verraient cette annonce, et tu n’en as pas encore.</p>` : `<div class="champs">${choisir(S, 'ma-d', 'Matière', M.map(([k, n]) => [k, n + stock(k)]))}${champ(S, 'ma-kg', 'Quantité, en kg', 'inputmode="numeric"')}${champ(S, 'ma-ville', 'Code postal et ville, sans l’adresse')}</div>
<div class="champs">${champ(S, 'ma-prix', 'Prix de tout le lot, en € HT', 'inputmode="numeric" placeholder="0 si c’est gratuit"')}${champ(S, 'ma-tel', 'Téléphone, montré après une réservation', 'type="tel"')}</div>
<div class="choix">${option('maPaie', 'receveur', offre ? 'L’acheteur me paie' : 'Je paie le vendeur', '', paie === 'receveur')}${option('maPaie', 'vendeur', offre ? 'Je paie pour qu’on le prenne' : 'On me paie pour le prendre', '', paie === 'vendeur')}</div>
${offre ? choisir(S, 'ma-regime', 'Statut de la matière', Object.entries(S.Q.regimes)) : ''}
${loueur && offre ? `<div class="choix">${option('maPortee', 'tous', 'Tous les loueurs et recycleries', '', !seuls)}${option('maPortee', 'confreres', 'Mes confrères seulement', '', seuls)}</div>` : ''}
<label>Précisions<textarea id="ma-note" rows="2" maxlength="500" placeholder="Qualité, conditionnement, horaires de chargement">${esc(S.V['ma-note'] ?? '')}</textarea></label><div>${bouton('lotPublier', '', 'Publier l’annonce', 'go')}</div>`}</div></details>`;
}

export function vueMarche(S) {
  const Q = S.Q;
  if (!Q) return `<h1>Marché de la matière</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les annonces.' : 'Chargement…'}</p>`;
  const conclus = Q.lots.filter(l => l.statut === 'conclu'), L = Q.lots.filter(l => ['ouvert', 'reserve'].includes(l.statut)).sort((a, b) => (b.statut === 'reserve') - (a.statut === 'reserve')), n = Q.nombres[Q.vue];
  const refusees = Q.lots.filter(l => l.motif), dit = { offre: ['lot à vendre', 'lots à vendre'], recherche: ['matière recherchée', 'matières recherchées'], miens: ['annonce en cours', 'annonces en cours'] }[Q.vue];
  return `<h1>${n ? `${n} ${dit[n > 1 ? 1 : 0]}` : { offre: 'Aucun lot à vendre', recherche: 'Aucune matière recherchée', miens: 'Aucune annonce en cours' }[Q.vue]}</h1>
${Q.ouvert ? '' : '<p class="alerte">La place de marché est fermée pour l’instant. Tu peux terminer tes réservations en cours.</p>'}
<div class="rang" role="group" aria-label="Annonces">${VUES.map(([k, t]) => `<button id="ma-v-${k}" data-a="marcheVue" data-v="${k}" aria-pressed="${k === Q.vue}">${t} (${Q.nombres[k]})</button>`).join('')}</div>
${Q.vue === 'miens' ? '' : `<div class="champs">${choisir(S, 'ma-filtre', 'Matière', [['', 'Toutes'], ...Object.entries(S.E.dechets)])}</div>`}
${refusees.map(l => `<p class="alerte"><strong>Annonce retirée par la plateforme : ${nom(S, l)}.</strong> ${esc(l.motif)}</p>`).join('')}
${L.length ? `<ul class="pistes">${L.map(l => ligne(S, l)).join('')}</ul>` : n ? '<p>Rien pour cette matière.</p>' : `<p>${{ offre: 'Les lots proposés par les autres loueurs et les recycleries s’affichent ici.', recherche: 'Les recherches des recycleries et de tes confrères s’affichent ici.', miens: 'Tes annonces et celles que tu réserves s’affichent ici.' }[Q.vue]}</p>`}
${Q.agit && Q.ouvert ? formulaire(S) : ''}
${conclus.length ? `<section class="pile"><h2>Lots partis</h2><div class="defile"><table><thead><tr><th>Matière</th><th>Poids parti</th><th>Avec</th><th>Prix HT</th><th>Date</th></tr></thead><tbody>${conclus.map(l => `<tr><td>${l.vend ? 'Vendu' : 'Acheté'} : ${S.E.dechets[l.dechet].toLowerCase()}</td><td>${kg(l.kgReel)}</td><td>${esc(l.avec)}</td><td>${montant(l)} ${sensPrix(l)}</td><td>${jour(l.concluLe)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<p class="discret">Le prix est fixe et vaut pour tout le lot. Le paiement et le transport se règlent directement entre vous : l’appli n’encaisse rien.</p>`;
}

/** Côté plateforme : ouvrir ou fermer le marché, retirer une annonce avec un motif. */
export function vueAnnonces(S) {
  const Q = S.Q;
  if (!Q) return `<h1>Annonces</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les annonces.' : 'Chargement…'}</p>`;
  return `<h1>${Q.lots.length ? Q.lots.length + (Q.lots.length > 1 ? ' annonces en cours' : ' annonce en cours') : 'Aucune annonce en cours'}</h1>
<section class="carte"><h2>${Q.ouvert ? 'La place de marché est ouverte' : 'La place de marché est fermée'}</h2><p>${Q.ouvert ? 'Loueurs et recycleries peuvent publier et réserver. La fermer cache les annonces, sans toucher aux réservations en cours.' : 'Avant de l’ouvrir avec de vraies données, fais confirmer par l’avocat le statut de courtier et celui de la matière.'}</p><div>${bouton('marcheOuvrir', Q.ouvert ? '0' : '1', Q.ouvert ? 'Fermer la place de marché' : 'Ouvrir la place de marché', Q.ouvert ? '' : 'fort')}</div></section>
${Q.lots.length ? `<div class="defile"><table><thead><tr><th>Annonce</th><th>Entreprise</th><th>Prix HT</th><th>Statut déclaré</th><th></th></tr></thead><tbody>${Q.lots.map(l => `<tr><td>${l.sens === 'offre' ? 'Vend' : 'Cherche'} : ${nom(S, l)}<br><span class="discret">${esc(l.ville)}${l.note ? '. ' + esc(l.note) : ''}</span></td><td>${esc(l.de)}${l.par ? `<br><span class="discret">Réservée par ${esc(l.par)}</span>` : ''}</td><td>${montant(l)}${l.prix < 0 ? '<br><span class="discret">payé par le vendeur</span>' : ''}</td><td>${{ inconnu: 'Pas établi', dechet: 'Déchet', produit: 'Produit' }[l.regime] ?? ''}</td><td>${l.statut === 'ouvert' ? bouton('annonceRetirer', l.id, 'Retirer') : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

export const dialoguesMarche = {
  lotReserver: (S, l) => boite(l.sens === 'offre' ? 'Réserver ce lot ?' : 'Proposer ta matière ?', `<p>${nom(S, l)}, à ${esc(l.ville)}<br>${esc(l.de)}</p><p>${prix(l)}</p>${l.regime ? `<p class="${l.regime === 'produit' ? 'discret' : 'alerte'}">${REGIMES[l.regime]}.</p>` : ''}<p>L’annonce n’est plus proposée aux autres. Vous voyez chacun le nom, l’e-mail et le téléphone de l’autre pour organiser le transport et le paiement.</p><label>Ton téléphone<input id="ma-tel2" type="tel" value="${esc(S.V['ma-tel2'] ?? '')}"></label>${bouton('lotReserverOk', l.id, l.sens === 'offre' ? 'Réserver le lot' : 'Proposer ma matière', 'go')}${fermer}`),
  lotParti: (S, l) => boite('La matière est partie ?', `<p>${nom(S, l)}, vers ${esc(l.avec)}</p><label>Poids parti, en kg<input id="ma-reel" inputmode="numeric" value="${l.kg}"></label><p class="discret">Le prix du lot ne change pas.${S.E.moi.role === 'loueur' ? ' Ce poids sort de ton stock.' : ''}</p>${bouton('lotPartiOk', l.id, 'Confirmer le départ', 'go')}${fermer}`),
  annonceRetirer: (S, l) => boite('Retirer cette annonce ?', `<p>${nom(S, l)}, de ${esc(l.de)}</p><label>Motif, visible par l’entreprise<input id="ma-motif"></label>${bouton('annonceRetirerOk', l.id, 'Retirer', 'go')}${fermer}`),
};
