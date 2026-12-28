// Répartir les arrêts : à qui, et dans quel ordre.
import { esc, bouton, arretsAFaire, jourArret, creneauArret, urgent, verbe, plaque, titreJour, dateLongue } from './vues.js';

export const peutRepartir = S => S.E.moi.droits.camions >= 3 || S.E.moi.droits.commandes >= 2;
export const nomChauffeur = (S, id) => S.E.chauffeurs?.find(x => x.id === id)?.nom ?? '';
/** Un arrêt en retard se fait aujourd'hui, comme sur l'écran du chauffeur. */
const jour = (S, c) => (jourArret(c) > S.E.jour ? jourArret(c) : S.E.jour);
/** Les arrêts d'un chauffeur ce jour-là, dans l'ordre. qui vaut '' pour ceux que personne n'a. */
const liste = (S, j, qui) => arretsAFaire(S).filter(c => jour(S, c) === j && (c.chauffeur ?? '') === qui);

/** L'ordre demandé en montant ou en descendant un arrêt d'une place. null s'il est déjà au bout. */
export function deplace(S, id, sens) {
  const c = S.commandes.find(x => x.id === id), L = liste(S, jour(S, c), c.chauffeur ?? '').map(x => x.id), i = L.indexOf(id), n = i + sens;
  if (n < 0 || n >= L.length) return null;
  [L[i], L[n]] = [L[n], L[i]];
  return L;
}

const choix = (S, qui, id, ids, nom) => `<select id="${id}" data-attribue="${esc(ids.join())}" aria-label="${esc(nom)}">${[['', qui === null ? 'Tout donner à…' : 'Personne'], ...S.E.chauffeurs.map(x => [x.id, x.nom])].map(([v, n]) => `<option value="${esc(v)}" ${v === (qui ?? '') ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;

export function vueRepartir(S) {
  const L = arretsAFaire(S), J = [...new Set(L.map(c => jour(S, c)))].sort(), j = J.includes(S.V['rp-jour']) ? S.V['rp-jour'] : J[0], retour = `<div>${bouton('va', S.E.moi.droits.commandes ? 'commandes' : 'tournee', 'Retour')}</div>`;
  if (!j) return `${retour}<h1>Aucun arrêt à répartir</h1><p>Les poses acceptées et les enlèvements demandés s’ajoutent ici tout seuls.</p>`;
  const arret = (c, i, C) => `<li><span><strong>${i + 1}. ${verbe(S, c)}</strong><br>${c.vol}\u00a0m³ ${plaque(c)}</span><span>${esc(c.adresse)}<br><span class="discret">${jourArret(c) < j ? 'En retard, prévu ' + dateLongue(jourArret(c)).toLowerCase() : 'Plutôt ' + S.E.creneaux[creneauArret(c)]}${urgent(c) ? ', <strong>prioritaire</strong>' : ''}</span></span>
<span class="ordre">${C.length > 1 ? `<button id="rp-h-${c.id}" data-a="ordonner" data-v="${c.id}" data-k="-1" aria-label="Faire plus tôt : ${esc(c.adresse)}" ${i ? '' : 'disabled'}>↑</button><button id="rp-b-${c.id}" data-a="ordonner" data-v="${c.id}" data-k="1" aria-label="Faire plus tard : ${esc(c.adresse)}" ${i < C.length - 1 ? '' : 'disabled'}>↓</button>` : ''}</span><span>${c.route ? 'En route' : choix(S, c.chauffeur ?? '', 'rp-' + c.id, [c.id], 'Chauffeur pour ' + c.adresse)}</span></li>`;
  const groupe = (qui, nom) => { const C = liste(S, j, qui), libres = C.filter(c => !c.route); return !C.length ? '' : `<section><div class="rang bords"><h2>${esc(nom)}, ${C.length} arrêt${C.length > 1 ? 's' : ''}</h2>${!qui && libres.length > 1 ? choix(S, null, 'rp-tout', libres.map(c => c.id), 'Donner tous ces arrêts à') : ''}</div><ul class="repartir">${C.map(arret).join('')}</ul></section>`; };
  return `${retour}<div class="rang bords"><h1>Répartir les arrêts</h1><label>Jour<select id="rp-jour">${J.map(x => `<option value="${x}" ${x === j ? 'selected' : ''}>${esc(titreJour(S, x))}</option>`).join('')}</select></label></div>
<p class="discret">Un chauffeur voit ses arrêts, dans cet ordre, et ceux que personne n’a encore.</p>${groupe('', 'À attribuer')}${S.E.chauffeurs.map(x => groupe(x.id, x.nom)).join('')}`;
}
