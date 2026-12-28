import { esc, bouton, boite, fermer, choisir } from './vues.js';
import { VUES, jour, nb, fiche, demarchage } from './pistes.js';

function prospect(P, c) {
  const gestes = { contacter: bouton('prospectContacte', c.siren, 'Je l’ai contacté', 'fort') + bouton('prospectSansInteret', c.siren, 'Sans intérêt'), contactees: bouton('prospectContacte', c.siren, 'Modifier la note') + bouton('prospectRemettre', c.siren, 'Remettre à contacter'), ecartees: bouton('prospectRemettre', c.siren, 'Remettre à contacter') }[P.vue];
  return `<li><div><h2>${esc(c.nom)}</h2><p>${esc(c.cp)} ${esc(c.ville)}</p></div>
<div>${c.tel ? `<p><a href="tel:${esc(c.tel.replace(/ /g, ''))}">${esc(c.tel)}</a></p>` : ''}${c.email ? `<p>${esc(c.email)}</p>` : ''}${c.site ? `<p><a href="${esc(c.site)}" target="_blank" rel="noopener noreferrer">Son site</a></p>` : ''}<p>${fiche(c.siren)}</p>${demarchage(c)}</div>
<p class="discret">${c.raisons.length ? `<strong>Pourquoi ici :</strong> ${c.raisons.map(esc).join(', ')}.` : ''}${c.freins.length ? ` <strong>À savoir :</strong> ${c.freins.map(esc).join(', ')}.` : ''}${c.lu ? '' : ' Son site n’a pas été lu : son rang peut monter.'}${c.le ? `<br>${P.vue === 'contactees' ? 'Contacté' : 'Écarté'} le ${jour(c.le)}.` : ''}</p>
${c.note ? `<p class="note">${esc(c.note)}</p>` : ''}<div class="rang">${gestes}${P.vue === 'ecartees' ? '' : bouton('prospectRefus', c.siren, 'L’entreprise refuse', 'lien')}</div></li>`;
}

export function vueProspects(S) {
  const P = S.R;
  if (!P) return `<h1>Loueurs à démarcher</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir cette liste.' : 'Chargement…'}</p>`;
  const n = P.nombres.contacter, vide = { contacter: P.maj ? 'Aucun loueur à contacter ici. Choisis une autre région.' : 'La liste n’est pas encore chargée. Demande-le à la personne qui installe l’appli.', contactees: 'Les loueurs contactés s’affichent ici, avec ta note.', ecartees: 'Les loueurs sans intérêt et ceux qui refusent s’affichent ici.' }[P.vue];
  return `<div class="rang bords"><h1>${n ? `${nb(n)} loueur${n > 1 ? 's' : ''} à contacter` : 'Aucun loueur à contacter'}</h1>${choisir(S, 'pr-region', 'Région', [...P.regions, ['france', 'Toute la France']], P.region)}</div>
<div class="rang" role="group" aria-label="Suivi">${VUES.map(([k, t]) => `<button id="prv-${k}" data-a="prospectsVue" data-v="${k}" aria-pressed="${k === P.vue}">${{ contactees: 'Contactés', ecartees: 'Écartés' }[k] ?? t} (${nb(P.nombres[k])})</button>`).join('')}</div>
${P.refus.length ? `<section class="pile"><h2>Ne plus contacter</h2><ul class="pistes">${P.refus.map(r => `<li><p><strong>${esc(r.nom)}</strong></p><p class="discret">Refus noté le ${jour(r.le)}, valable pour toutes les prochaines listes.</p><div class="rang">${bouton('leverRefusProspect', r.siren, 'Annuler ce refus')}</div></li>`).join('')}</ul></section>` : ''}
${P.prospects.length ? `${P.vue === 'ecartees' ? '<h2>Sans intérêt</h2>' : ''}<ul class="pistes">${P.prospects.map(c => prospect(P, c)).join('')}</ul>` : P.refus.length ? '' : `<p>${vide}</p>`}
${P.reste ? `<div>${bouton('prospectsPlus', '', `Voir la suite (${nb(P.reste)})`)}</div>` : ''}
<p class="discret">${P.maj ? `Liste chargée le ${jour(P.maj)}, à partir des sites des entreprises, de la base Sirene (Insee) et du registre national des transporteurs (ministère chargé des transports${P.registre ? ', ' + jour(P.registre) : ''}), sous Licence Ouverte 2.0. Les entreprises qui refusent le démarchage sont écartées. ` : ''}Seule la plateforme voit cette liste. L’appli n’envoie aucun message.</p>`;
}

export const dialoguesProspects = {
  prospectContacte: c => boite(esc(c.nom), `<p>Au premier contact, dis que tu as trouvé l’entreprise dans des registres publics ou sur son site, et qu’elle peut te demander de ne plus la contacter.</p><label>Ta note<textarea id="pr-note" rows="3" maxlength="500">${esc(c.note ?? '')}</textarea></label>${bouton('prospectContacteOk', c.siren, 'Enregistrer', 'go')}${fermer}`),
  prospectRefus: c => boite('Ne plus contacter ' + esc(c.nom), `<p>Sa fiche et tes notes seront effacées. On garde seulement son nom, son numéro SIREN et la date, pour ne plus jamais la proposer.</p>${bouton('prospectRefusOk', c.siren, 'Ne plus la contacter', 'go')}${fermer}`),
};
