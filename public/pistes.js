import { esc, bouton, option, boite, fermer, champ } from './vues.js';

export const VUES = [['contacter', 'À contacter'], ['contactees', 'Contactées'], ['ecartees', 'Écartées']];
export const jour = j => new Date(typeof j === 'number' ? j : j + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
export const nb = n => Number(n).toLocaleString('fr-FR');
const taille = c => (!c.taille ? '' : c.type === 'logements' ? `, ${nb(c.taille)} logement${c.taille > 1 ? 's' : ''}` : c.type === 'locaux' ? `, ${nb(c.taille)}\u00a0m²` : '');
export const fiche = siren => `<a href="https://annuaire-entreprises.data.gouv.fr/entreprise/${esc(siren)}" target="_blank" rel="noopener noreferrer">Fiche publique de l’entreprise</a>`;

/** Ce que dit la base officielle sur le démarchage de cette entreprise. */
export const demarchage = c => (c.accord === null ? '<p>Refus du démarchage : non vérifié</p>' : c.accord ? '' : '<p class="alerte">Elle refuse le démarchage : ne la relance pas.</p>');
// Un permis nomme le maître d'ouvrage, un marché public l'entreprise retenue.
const marche = c => c.type.startsWith('marche');
function piste(S, c) {
  const P = S.P, gestes = { contacter: bouton('pisteContactee', c.ref, 'Je l’ai contactée', 'fort') + bouton('pisteSansInteret', c.ref, 'Sans intérêt'), contactees: bouton('pisteContactee', c.ref, 'Modifier la note') + bouton('pisteRemettre', c.ref, 'Remettre à contacter'), ecartees: bouton('pisteRemettre', c.ref, 'Remettre à contacter') }[P.vue];
  return `<li><div><h2>${P.types[c.type]}${taille(c)}</h2><p>${c.adresse ? esc(c.adresse) + ', ' : ''}${esc(c.ville)}${c.distance === null ? '' : ` · à ${c.distance < 1 ? 'moins de 1' : c.distance}\u00a0km`}</p>${c.objet ? `<p class="discret">${esc(c.objet)}</p>` : ''}</div>
<div><p><strong>${esc(c.nom)}</strong><br>${marche(c) ? 'Entreprise retenue' : 'Maître d’ouvrage'}</p><p>${fiche(c.siren)}</p>${demarchage(c)}</div>
<p class="discret">${P.vue === 'contacter' && c.raisons.length ? `<strong>Pourquoi ici :</strong> ${c.raisons.join(', ')}.<br>` : ''}${marche(c) ? `Marché attribué le ${jour(c.accorde)}${c.mois ? `, pour ${c.mois} mois` : ''}` : `Permis accordé le ${jour(c.accorde)}`}${c.commence ? `, chantier commencé le ${jour(c.commence)}` : ''}.${c.le ? `<br>${P.vue === 'contactees' ? 'Contactée' : 'Écartée'} le ${jour(c.le)}.` : ''}</p>
${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}<div class="rang">${gestes}${P.vue === 'ecartees' ? '' : bouton('pisteRefus', c.ref, 'L’entreprise refuse', 'lien')}</div></li>`;
}

const zone = (S, P) => `<details id="det-zone"><summary>Ma zone : ${P.zone.rayon}\u00a0km autour du dépôt, ${P.zone.types.length === Object.keys(P.types).length ? 'tous les chantiers' : P.zone.types.map(k => P.types[k].toLowerCase()).join(', ')}</summary><div class="pile"><div class="choix" role="group" aria-label="Distance">${P.rayons.map(r => option('rayon', r, r + '\u00a0km', '', r === P.zone.rayon, false, 'pistesZone')).join('')}</div><div class="choix" role="group" aria-label="Types de chantier">${Object.entries(P.types).map(([k, n]) => option('type', k, n, '', P.zone.types.includes(k), false, 'pistesZone')).join('')}</div><p class="discret">Dépôt : ${esc(P.depot.adresse)}. La distance est à vol d’oiseau, depuis le centre des communes.</p></div></details>`;

export function vuePistes(S) {
  const P = S.P;
  if (!P) return `<h1>Pistes</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir les pistes.' : 'Chargement…'}</p>`;
  if (!P.depot?.trouve) return `<h1>Chantiers autour de toi</h1><section class="carte"><h2>${P.depot ? 'La commune de ton dépôt est introuvable' : 'Où est ton dépôt ?'}</h2><p>Les pistes sont cherchées autour de lui.</p>${S.E.moi.droits.parc >= 3 ? champ(S, 'depot', 'Adresse, avec le code postal', '', P.depot?.adresse ?? '') + bouton('placerDepot', '', 'Enregistrer', 'go') : '<p>Demande à la personne qui gère le parc de l’indiquer dans l’onglet Carte.</p>'}</section>`;
  const n = P.nombres.contacter, vide = { contacter: P.total ? 'Aucun chantier à contacter dans ta zone. Élargis-la pour en voir plus.' : 'La liste des chantiers n’est pas encore chargée. C’est à la plateforme de le faire.', contactees: 'Les entreprises que tu as contactées s’affichent ici, avec ta note.', ecartees: 'Les pistes sans intérêt et les entreprises qui refusent s’affichent ici.' }[P.vue];
  return `<h1>${n ? `${nb(n)} chantier${n > 1 ? 's' : ''} à contacter` : 'Aucun chantier à contacter'}</h1>${zone(S, P)}
<div class="rang" role="group" aria-label="Suivi">${VUES.map(([k, t]) => `<button id="pv-${k}" data-a="pistesVue" data-v="${k}" aria-pressed="${k === P.vue}">${t} (${nb(P.nombres[k])})</button>`).join('')}</div>
${P.vue === 'ecartees' && P.refus.length ? `<section><h2>Ne plus contacter</h2><ul class="pistes">${P.refus.map(r => `<li><p><strong>${esc(r.nom)}</strong></p><p class="discret">Refus noté le ${jour(r.le)}. Aucun de ses chantiers ne t’est proposé.</p><div class="rang">${bouton('leverRefus', r.siren, 'Annuler ce refus')}</div></li>`).join('')}</ul></section>` : ''}
${P.pistes.length ? `${P.vue === 'ecartees' ? '<h2>Sans intérêt</h2>' : ''}<ul class="pistes">${P.pistes.map(c => piste(S, c)).join('')}</ul>` : P.vue === 'ecartees' && P.refus.length ? '' : `<p>${vide}</p>`}
${P.reste ? `<div>${bouton('pistesPlus', '', `Voir la suite (${nb(P.reste)})`)}</div>` : ''}
${P.maj.permis || P.maj.marches ? `<p class="discret">${P.maj.permis ? `Permis : liste publique de l’État (SDES, Sitadel), chargée le ${jour(P.maj.permis)}. Le nom est celui du maître d’ouvrage : demande-lui quelle entreprise commande les bennes. ` : ''}${P.maj.marches ? `Marchés publics : données essentielles de la commande publique (ministère de l’Économie), chargées le ${jour(P.maj.marches)}. Le nom est celui de l’entreprise retenue. « Secteur » veut dire que seul le code postal est connu. ` : ''}Les entreprises qui refusent le démarchage dans la base Sirene (Insee) sont écartées. L’appli n’envoie aucun message, et personne d’autre que ton entreprise ne voit ton suivi.</p>` : ''}`;
}

export const dialoguesPistes = {
  contactee: c => boite(esc(c.nom), `<p>Au premier contact, dis que tu as trouvé le chantier dans la liste publique des ${marche(c) ? 'marchés attribués' : 'permis'}, et que l’entreprise peut te demander de ne plus la contacter.</p><label>Ta note<textarea id="pi-note" rows="3" maxlength="500" placeholder="Rappeler en mars, demander le conducteur de travaux">${esc(c.note ?? '')}</textarea></label>${bouton('pisteContacteeOk', c.ref, 'Enregistrer', 'go')}${fermer}`),
  refus: c => boite('Ne plus contacter ' + esc(c.nom), `<p>Aucun de ses chantiers ne te sera plus proposé, même dans les prochaines listes. Ton suivi et tes notes sur cette entreprise seront effacés.</p><p>Si seul ce chantier ne t’intéresse pas, choisis plutôt « Sans intérêt ».</p>${bouton('pisteRefusOk', c.ref, 'Ne plus la contacter', 'go')}${fermer}`),
};
