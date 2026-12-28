import { esc, eur, kg, champ, choisir, bouton, option, boite, fermer } from './vues.js';

const VUES = [['offre', 'À vendre'], ['recherche', 'Recherches'], ['miens', 'Mes annonces']];
const jour = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
/** Le système d'un camion se lit dans la réponse du marché. L'écran de la plateforme ne l'a pas : il a son propre libellé. */
const SYSTEMES = { bras: 'à bras', chaine: 'multibenne à chaînes', autre: 'autre équipement' };
const nom = (S, l) => (l.objet === 'matiere' ? `${S.E.dechets[l.dechet]}, ${kg(l.kg)}` : l.objet === 'benne' ? `${l.nombre} benne${l.nombre > 1 ? 's' : ''} de ${l.vol}\u00a0m³` : `Camion ${SYSTEMES[l.systeme]}`);
const ETATS = { bon: 'Bon état', use: 'Usé, mais en service', reparer: 'À réparer' };
const materiel = l => [ETATS[l.etat], l.annee && 'année ' + l.annee, l.km != null && Number(l.km).toLocaleString('fr-FR') + '\u00a0km'].filter(Boolean).join(', ');
const photo = (l, S) => (l.photo ? `<div class="photos"><a href="/api/photo-lot?id=${esc(l.id)}&amp;v=${l.photo}" target="_blank" rel="noopener"><img src="/api/photo-lot?id=${esc(l.id)}&amp;v=${l.photo}" loading="lazy" alt="${esc(nom(S, l))}"></a></div>` : '');
const parti = l => (l.objet === 'matiere' ? 'La matière est partie' : l.objet === 'benne' ? 'Les bennes sont parties' : 'Le camion est parti');
/** Est-ce moi qui reçois la matière ? Le prix positif est payé par celui qui la reçoit. */
const recois = l => (l.sens === 'offre') !== l.mien;
const montant = l => (l.prix ? eur(Math.abs(l.prix)) + ' HT' : 'Gratuit');
const sensPrix = l => (!l.prix ? '' : (l.prix > 0) === recois(l) ? 'à payer' : 'que tu reçois');
const tonne = l => (l.objet === 'benne' && l.nombre > 1 && l.prix ? `soit ${eur(Math.round(l.prix / l.nombre))} la benne` : l.objet === 'matiere' && l.prix ? `soit ${eur(Math.round(Math.abs(l.prix) / l.kg * 1000))} la tonne` : '');
const prix = l => `<strong>${montant(l)}</strong> ${sensPrix(l)}${tonne(l) ? `<br><span class="discret">${tonne(l)}</span>` : ''}`;
const REGIMES = { inconnu: 'Statut pas encore établi : à vérifier avec le vendeur avant le transport', dechet: 'Déclaré comme déchet : son transport et son suivi restent ceux d’un déchet', produit: 'Déclaré comme produit par le vendeur, qui doit pouvoir le prouver' };
const tel = t => (t ? `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>` : '');
const contact = c => [esc(c.nom), tel(c.tel), `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`].filter(Boolean).join(' · ');

function ligne(S, l) {
  const etat = l.statut === 'reserve' ? `<p class="note"><strong>${l.mien ? 'Réservée par' : 'Réservée chez'} ${esc(l.avec)}</strong> le ${jour(l.reserveLe)}\n${contact(l.contact)}</p>` : '';
  const gestes = !l.agit ? '' : l.statut === 'reserve' ? (l.vend ? bouton('lotParti', l.id, parti(l), 'fort') : '') + bouton('lotLiberer', l.id, 'Annuler la réservation')
    : l.mien ? (l.sens === 'recherche' ? '' : `<label class="bt">${l.photo ? 'Changer la photo' : 'Ajouter une photo'}<input class="invisible" id="pl-${l.id}" type="file" accept="image/*" data-lot="${l.id}"></label>`) + bouton('lotRetirer', l.id, 'Retirer l’annonce') : bouton('lotReserver', l.id, l.sens === 'offre' ? 'Réserver' : 'J’ai ce qu’il faut', 'fort');
  return `<li><div><h2>${l.mien ? (l.sens === 'offre' ? 'À vendre : ' : 'Recherche : ') : ''}${nom(S, l)}</h2><p>${esc(l.ville)}${l.distance === null ? '' : ` · à ${l.distance < 1 ? 'moins de 1' : l.distance}\u00a0km`}${l.mien ? '' : ' · ' + esc(l.de)}</p></div><div><p>${prix(l)}</p></div>
${photo(l, S)}${materiel(l) ? `<p>${materiel(l)}</p>` : ''}${l.note ? `<p class="discret">${esc(l.note)}</p>` : ''}<p class="discret">${l.regime ? (l.mien && l.regime === 'inconnu' ? 'Statut pas encore établi' : REGIMES[l.regime]) + '. ' : ''}${l.mien ? (l.portee === 'confreres' ? 'Vue de tes confrères seulement. ' : 'Vue des loueurs et des recycleries. ') : ''}Publiée le ${jour(l.cree)}.</p>${etat}${gestes ? `<div class="rang">${gestes}</div>` : ''}</li>`;
}

function formulaire(S) {
  const { F } = S, D = S.E.marche.droits, O = [['matiere', 'De la matière'], ['benne', 'Des bennes'], ['camion', 'Un camion']].filter(([k]) => D[k] >= 2), objet = O.some(([k]) => k === F.maObjet) ? F.maObjet : O[0][0], mat = objet === 'matiere';
  const loueur = S.E.moi.role === 'loueur', offre = (F.maSens ?? 'offre') === 'offre', seuls = loueur && (!offre || F.maPortee === 'confreres'), M = Object.entries(S.E.dechets).filter(([k]) => !mat || !loueur || !offre || S.E.stock[k].reste - (S.E.stock[k].annonce ?? 0) > 0);
  const paie = F.maPaie ?? 'receveur', stock = k => (loueur && offre ? `, ${kg(S.E.stock[k].reste - (S.E.stock[k].annonce ?? 0))} en stock` : '');
  return `<details id="det-lot"><summary>Publier une annonce</summary><div class="pile large" style="padding-top:12px"><div class="choix">${option('maSens', 'offre', 'Je vends', 'Ce que tu as déjà', offre)}${option('maSens', 'recherche', 'Je cherche', loueur ? 'Vue de tes confrères seulement' : 'Ce que tu veux acheter', !offre)}</div>
${O.length > 1 ? `<div class="choix">${O.map(([k, t]) => option('maObjet', k, t, '', k === objet)).join('')}</div>` : ''}
${!M.length ? '<p>Tu n’as pas de matière en stock hors annonces. Le stock se remplit à chaque benne pesée.</p>' : seuls && !S.Q.confreres ? `<p>Seuls tes confrères verraient cette annonce, et tu n’en as pas encore.</p>` : `<div class="champs">${mat ? choisir(S, 'ma-d', 'Matière', M.map(([k, n]) => [k, n + stock(k)])) + champ(S, 'ma-kg', 'Quantité, en kg', 'inputmode="numeric"')
    : objet === 'benne' ? choisir(S, 'ma-vol', 'Taille', S.E.volumes.map(v => [v, v + '\u00a0m³'])) + champ(S, 'ma-nombre', 'Combien ?', 'inputmode="numeric"', '1') : choisir(S, 'ma-systeme', 'Équipement', Object.entries(S.Q.systemes))}${champ(S, 'ma-ville', 'Code postal et ville, sans l’adresse')}</div>
${!mat && offre ? `<div class="champs">${choisir(S, 'ma-etat', 'État', Object.entries(S.Q.etats))}${champ(S, 'ma-annee', 'Année, si tu la connais', 'inputmode="numeric"')}${objet === 'camion' ? champ(S, 'ma-km', 'Kilométrage, si tu le connais', 'inputmode="numeric"') : ''}</div>` : ''}
<div class="champs">${champ(S, 'ma-prix', mat ? 'Prix de tout le lot, en € HT' : objet === 'benne' ? 'Prix pour toutes, en € HT' : 'Prix, en € HT', 'inputmode="numeric" placeholder="0 si c’est gratuit"')}${champ(S, 'ma-tel', 'Téléphone, montré après une réservation', 'type="tel"')}</div>
${!mat ? '' : `<div class="choix">${option('maPaie', 'receveur', offre ? 'L’acheteur me paie' : 'Je paie le vendeur', '', paie === 'receveur')}${option('maPaie', 'vendeur', offre ? 'Je paie pour qu’on le prenne' : 'On me paie pour le prendre', '', paie === 'vendeur')}</div>`}
${mat && offre ? choisir(S, 'ma-regime', 'Statut de la matière', Object.entries(S.Q.regimes)) : ''}
${loueur && offre ? `<div class="choix">${option('maPortee', 'tous', 'Tous les loueurs et recycleries', '', !seuls)}${option('maPortee', 'confreres', 'Mes confrères seulement', '', seuls)}</div>` : ''}
<label>Précisions<textarea id="ma-note" rows="2" maxlength="500" placeholder="${mat ? 'Qualité, conditionnement, horaires de chargement' : 'Marque, défauts, contrôle technique, visite possible'}">${esc(S.V['ma-note'] ?? '')}</textarea></label><div>${bouton('lotPublier', '', 'Publier l’annonce', 'go')}</div>`}</div></details>`;
}

export function vueMarche(S) {
  const Q = S.Q;
  if (!Q) return `<h1>Marché</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les annonces.' : 'Chargement…'}</p>`;
  const conclus = Q.lots.filter(l => l.statut === 'conclu'), L = Q.lots.filter(l => ['ouvert', 'reserve'].includes(l.statut)).sort((a, b) => (b.statut === 'reserve') - (a.statut === 'reserve')), n = Q.nombres[Q.vue];
  const refusees = Q.lots.filter(l => l.motif), dit = { offre: ['annonce de vente', 'annonces de vente'], recherche: ['recherche', 'recherches'], miens: ['annonce en cours', 'annonces en cours'] }[Q.vue];
  return `<h1>${n ? `${n} ${dit[n > 1 ? 1 : 0]}` : { offre: 'Rien à vendre pour l’instant', recherche: 'Aucune recherche', miens: 'Aucune annonce en cours' }[Q.vue]}</h1>
${Q.ouvert ? '' : '<p class="alerte">La place de marché est fermée pour l’instant. Tu peux terminer tes réservations en cours.</p>'}
<div class="rang" role="group" aria-label="Annonces">${VUES.map(([k, t]) => `<button id="ma-v-${k}" data-a="marcheVue" data-v="${k}" aria-pressed="${k === Q.vue}">${t} (${Q.nombres[k]})</button>`).join('')}</div>
${Q.vue === 'miens' ? '' : `<div class="champs">${choisir(S, 'ma-filtre', 'Montrer', [['', 'Tout'], ...(S.E.marche.droits.matiere ? Object.entries(S.E.dechets) : []), ...[['benne', 'Bennes'], ['camion', 'Camions']].filter(([k]) => S.E.marche.droits[k])])}</div>`}
${refusees.map(l => `<p class="alerte"><strong>Annonce retirée par la plateforme : ${nom(S, l)}.</strong> ${esc(l.motif)}</p>`).join('')}
${L.length ? `<ul class="pistes">${L.map(l => ligne(S, l)).join('')}</ul>` : n ? '<p>Rien pour ce choix.</p>' : `<p>${{ offre: 'Ce que vendent les autres loueurs et les recycleries s’affiche ici.', recherche: 'Les recherches des recycleries et de tes confrères s’affichent ici.', miens: 'Tes annonces et celles que tu réserves s’affichent ici.' }[Q.vue]}</p>`}
${Object.values(S.E.marche.droits).includes(2) && Q.ouvert ? formulaire(S) : ''}
${conclus.length ? `<section class="pile"><h2>Ventes et achats terminés</h2><div class="defile"><table><thead><tr><th>Quoi</th><th>Poids parti</th><th>Avec</th><th>Prix HT</th><th>Date</th></tr></thead><tbody>${conclus.map(l => `<tr><td>${l.vend ? 'Vendu' : 'Acheté'} : ${l.objet === 'matiere' ? S.E.dechets[l.dechet].toLowerCase() : nom(S, l).toLowerCase()}</td><td>${l.kgReel ? kg(l.kgReel) : ''}</td><td>${esc(l.avec)}</td><td>${montant(l)} ${sensPrix(l)}</td><td>${jour(l.concluLe)}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
<p class="discret">Le prix est fixe et vaut pour toute l’annonce. Le paiement et le transport se règlent directement entre vous : l’appli n’encaisse rien.</p>`;
}

/** Côté plateforme : ouvrir ou fermer le marché, retirer une annonce avec un motif. */
export function vueAnnonces(S) {
  const Q = S.Q;
  if (!Q) return `<h1>Annonces</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les annonces.' : 'Chargement…'}</p>`;
  return `<h1>${Q.lots.length ? Q.lots.length + (Q.lots.length > 1 ? ' annonces en cours' : ' annonce en cours') : 'Aucune annonce en cours'}</h1>
<section class="carte"><h2>${Q.ouvert ? 'La place de marché est ouverte' : 'La place de marché est fermée'}</h2><p>${Q.ouvert ? 'Loueurs et recycleries peuvent publier et réserver. La fermer cache les annonces, sans toucher aux réservations en cours.' : 'Avant de l’ouvrir avec de vraies données, fais confirmer par l’avocat le statut de courtier et celui de la matière.'}</p><div>${bouton('marcheOuvrir', Q.ouvert ? '0' : '1', Q.ouvert ? 'Fermer la place de marché' : 'Ouvrir la place de marché', Q.ouvert ? '' : 'fort')}</div></section>
${Q.lots.length ? `<div class="defile"><table><thead><tr><th>Annonce</th><th>Entreprise</th><th>Prix HT</th><th>Statut déclaré</th><th></th></tr></thead><tbody>${Q.lots.map(l => `<tr><td>${l.sens === 'offre' ? 'Vend' : 'Cherche'} : ${nom(S, l)}<br><span class="discret">${esc(l.ville)}${[materiel(l), l.note].filter(Boolean).map(x => '. ' + esc(x)).join('')}${l.photo ? `<br><a class="ext" href="/api/photo-lot?id=${esc(l.id)}" target="_blank" rel="noopener">Voir la photo</a>` : ''}</span></td><td>${esc(l.de)}${l.par ? `<br><span class="discret">Réservée par ${esc(l.par)}</span>` : ''}</td><td>${montant(l)}${l.prix < 0 ? '<br><span class="discret">payé par le vendeur</span>' : ''}</td><td>${{ inconnu: 'Pas établi', dechet: 'Déchet', produit: 'Produit' }[l.regime] ?? ''}</td><td>${l.statut === 'ouvert' ? bouton('annonceRetirer', l.id, 'Retirer') : ''}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

export const dialoguesMarche = {
  lotReserver: (S, l) => boite(l.sens === 'offre' ? `Réserver ${l.objet === 'matiere' ? 'ce lot' : l.objet === 'benne' ? (l.nombre > 1 ? 'ces bennes' : 'cette benne') : 'ce camion'} ?` : 'Répondre à cette recherche ?', `<p>${nom(S, l)}, à ${esc(l.ville)}<br>${esc(l.de)}</p><p>${prix(l)}</p>${materiel(l) ? `<p>${materiel(l)}</p>` : ''}${l.regime ? `<p class="${l.regime === 'produit' ? 'discret' : 'alerte'}">${REGIMES[l.regime]}.</p>` : ''}<p>L’annonce n’est plus proposée aux autres. Vous voyez chacun le nom, l’e-mail et le téléphone de l’autre pour organiser ${l.objet === 'matiere' ? '' : 'la visite, '}le transport et le paiement.</p><label>Ton téléphone<input id="ma-tel2" type="tel" value="${esc(S.V['ma-tel2'] ?? '')}"></label>${bouton('lotReserverOk', l.id, l.sens === 'offre' ? 'Réserver' : 'J’ai ce qu’il faut', 'go')}${fermer}`),
  lotParti: (S, l) => boite(parti(l) + ' ?', `<p>${nom(S, l)}, vers ${esc(l.avec)}</p>${l.objet !== 'matiere' ? (S.E.moi.role === 'loueur' ? `<p>Pense à ${l.objet === 'benne' ? 'retirer ces bennes de ton parc' : 'retirer ce camion dans Historique'} : l’appli ne le fait pas seule.</p>` : '') : `<label>Poids parti, en kg<input id="ma-reel" inputmode="numeric" value="${l.kg}"></label><p class="discret">Le prix du lot ne change pas.${S.E.moi.role === 'loueur' ? ' Ce poids sort de ton stock.' : ''}</p>`}${bouton('lotPartiOk', l.id, 'Confirmer le départ', 'go')}${fermer}`),
  annonceRetirer: (S, l) => boite('Retirer cette annonce ?', `<p>${nom(S, l)}, de ${esc(l.de)}</p><label>Motif, visible par l’entreprise<input id="ma-motif"></label>${bouton('annonceRetirerOk', l.id, 'Retirer', 'go')}${fermer}`),
};
