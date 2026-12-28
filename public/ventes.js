import { esc, champ, bouton, option, boite, fermer } from './vues.js';
import { choixAchat } from './rachat.js';

const VUES = [['regarder', 'À regarder'], ['suivies', 'Suivies'], ['ecartees', 'Écartées']];
const jour = j => new Date(typeof j === 'number' ? j : j + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const nb = n => Number(n).toLocaleString('fr-FR'), lien = (u, t) => `<a class="ext" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${t}</a>`, zone = r => (r ? `à moins de ${r}\u00a0km` : 'partout');

function vente(S, a) {
  const W = S.W, gestes = { regarder: bouton('venteSuivre', a.ref, 'Suivre') + bouton('venteEcarter', a.ref, 'Écarter'), suivies: bouton('venteSuivre', a.ref, 'Modifier la note') + bouton('venteRemettre', a.ref, 'Ne plus suivre'), ecartees: bouton('venteRemettre', a.ref, 'Remettre à regarder') }[W.vue];
  return `<li><div><h2>${esc(a.nom)}</h2><p>${esc(a.ville)}${a.distance === null ? '' : ` · à ${a.distance < 1 ? 'moins de 1' : a.distance}\u00a0km`}</p></div>
<div><p><strong>${W.sortes[a.sorte]}</strong>${a.prix ? ` : ${nb(a.prix)}\u00a0€` : ''}</p>${a.activite ? `<p>${esc(a.activite)}</p>` : ''}</div>
<p class="discret">${W.vue === 'regarder' && a.raisons.length ? `<strong>Pourquoi ici :</strong> ${a.raisons.join(', ')}.<br>` : ''}${a.mienne ? 'Ajoutée' : 'Annonce publiée'} le ${jour(a.publie)}.${a.tribunal ? ' ' + esc(a.tribunal) + '.' : ''}${a.url ? ' ' + lien(a.url, 'Voir l’annonce') : ''}</p>
${a.note ? `<p class="note">${esc(a.note)}</p>` : ''}<div class="rang">${a.siren ? bouton('venteEtudier', a.ref, 'Étudier le rachat', 'fort') : ''}${gestes}${a.mienne ? bouton('venteEffacer', a.ref, 'Effacer', 'lien') : ''}</div></li>`;
}

export function vueVentes(S) {
  const W = S.W;
  if (!W) return `<h1>Ventes à surveiller</h1>${choixAchat(S)}<p>${S.horsLigne ? 'Il faut du réseau pour voir les ventes.' : 'Chargement…'}</p>`;
  const n = W.nombres.regarder, vide = { regarder: W.total ? 'Rien à regarder dans cette zone. Élargis-la pour en voir plus.' : 'La liste des annonces légales n’est pas encore chargée. C’est à la plateforme de le faire.', suivies: 'Les ventes que tu suis s’affichent ici, avec ta note.', ecartees: 'Les ventes écartées s’affichent ici.' }[W.vue];
  return `<h1>${n ? `${nb(n)} vente${n > 1 ? 's' : ''} à regarder` : 'Aucune vente à regarder'}</h1>${choixAchat(S)}
<p>Une entreprise en redressement ou en liquidation peut être reprise. L’offre se dépose auprès de l’administrateur ou du liquidateur nommé dans l’annonce, avant la date fixée par le tribunal.</p>
${W.depot ? `<details id="det-ventes"><summary>Ma zone : ${W.rayon ? W.rayon + '\u00a0km autour du dépôt' : 'toute la liste'}</summary><div class="choix" role="group" aria-label="Distance">${W.rayons.map(r => option('ventesRayon', r, r ? r + '\u00a0km' : 'Toute la liste', '', r === W.rayon, false, 'ventesRayon')).join('')}</div></details>` : '<p class="alerte">Indique l’adresse de ton dépôt dans l’onglet Carte pour classer les ventes par distance.</p>'}
<div class="rang" role="group" aria-label="Suivi">${VUES.map(([k, t]) => `<button id="vv-${k}" data-a="ventesVue" data-v="${k}" aria-pressed="${k === W.vue}">${t} (${nb(W.nombres[k])})</button>`).join('')}</div>
${W.ventes.length ? `<ul class="pistes">${W.ventes.map(a => vente(S, a)).join('')}</ul>` : `<p>${vide}</p>`}
${W.reste ? `<div>${bouton('ventesPlus', '', `Voir la suite (${nb(W.reste)})`)}</div>` : ''}
<details id="det-ajout"><summary>Ajouter une vente que tu as trouvée</summary><div class="pile"><p>Un terrain, un site ou une entreprise, vu chez un notaire, un confrère ou sur un site d’annonces. Toi seul la vois.</p><div class="champs">${champ(S, 've-nom', 'Ce qui est à vendre')}${champ(S, 've-lieu', 'Code postal et commune')}${champ(S, 've-prix', 'Prix demandé, si tu le sais', 'inputmode="decimal"')}${champ(S, 've-siren', 'SIREN, si tu le sais', 'inputmode="numeric"')}${champ(S, 've-url', 'Lien de l’annonce', 'type="url"')}</div><div>${bouton('venteAjouter', '', 'Ajouter', 'go')}</div></div></details>
${W.cessions.length ? `<details id="det-cessions"><summary>À quel prix se sont vendues des affaires du métier</summary><div class="pile"><p>Prix publiés dans toute la France. Ils aident à situer une demande, pas à fixer une valeur : l’état du site, les contrats et les camions changent tout.</p><div class="defile"><table><thead><tr><th>Date</th><th>Prix</th><th>Lieu</th><th>Activité</th></tr></thead><tbody>${W.cessions.map(c => `<tr><td>${jour(c.publie)}</td><td><strong>${nb(c.prix)}\u00a0€</strong></td><td>${esc(c.ville)} (${esc(c.departement)})</td><td>${esc(c.activite)}${c.url ? ' ' + lien(c.url, 'L’annonce') : ''}</td></tr>`).join('')}</tbody></table></div></div></details>` : ''}
<p class="discret">${W.maj ? `Sources : annonces légales du Bodacc et Annuaire des entreprises, liste chargée le ${jour(W.maj)}. La situation a pu changer depuis : vérifie l’annonce. ` : ''}L’appli ne contacte personne et ne sert pas d’intermédiaire. Personne d’autre que ton entreprise ne voit ton suivi.</p>`;
}
export const dialoguesVentes = {
  suivreVente: a => boite(esc(a.nom), `<label>Ta note<textarea id="ve-note" rows="3" maxlength="500" placeholder="Appeler l’administrateur lundi, demander la date limite des offres">${esc(a.note ?? '')}</textarea></label>${bouton('venteSuivreOk', a.ref, 'Enregistrer', 'go')}${fermer}`),
  effacerVente: a => boite('Effacer cette vente ?', `<p>${esc(a.nom)}, avec ta note.</p>${bouton('venteEffacerOui', a.ref, 'Effacer', 'go')}${fermer}`),
};
