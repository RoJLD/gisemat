// Ce que sont devenus les déchets d'un client. Une destination inconnue est dite, jamais devinée.
import { esc, bouton, choisir, kg } from './vues.js';
import { periodes } from './registre.js';

const COLONNES = ['reutilisation', 'recyclage', 'valorisation', 'elimination', 'inconnu'], COURTS = { reutilisation: 'Réutilisé', recyclage: 'Recyclé', valorisation: 'Autre valorisation', elimination: 'Éliminé', inconnu: 'Destination inconnue' };
export const demandeBilan = S => ({ periode: S.V['bi-periode'] ?? String(S.E.jour.slice(0, 4)), chantier: S.V['bi-chantier'] ?? '', client: S.V['bi-client'] ?? '' });
const valorise = x => x.reutilisation + x.recyclage + x.valorisation;
/** Arrondi vers le bas : un taux affiché ne dépasse jamais le vrai. */
const part = (a, b) => (b ? Math.floor(a / b * 100) : 0) + '\u00a0%';
export const taux = x => (x.kg === x.inconnu ? 'inconnu' : (x.inconnu ? 'au moins ' : '') + part(valorise(x), x.kg));
export const tableBilan = (S, B) => [['Déchet', 'Bennes', 'Total kg', ...COLONNES.map(k => COURTS[k] + ' kg'), 'Taux de valorisation'], ...[...B.lignes, { ...B.total, dechet: null }].map(x => [x.dechet ? S.E.dechets[x.dechet] : 'Total', x.bennes, x.kg, ...COLONNES.map(k => x[k]), taux(x)])];

export function vueBilan(S) {
  const B = S.B, q = demandeBilan(S), retour = S.E.moi.client ? '' : bouton('va', 'registre', 'Retour au registre');
  const choix = `<div class="champs ecran">${B?.clients ? choisir(S, 'bi-client', 'Client', B.clients.map(k => [k.id, k.nom]), B.client) : ''}${choisir(S, 'bi-periode', 'Période', periodes(S), q.periode)}${B?.chantiers.length > 1 ? choisir(S, 'bi-chantier', 'Chantier', [['', 'Tous'], ...B.chantiers.map(a => [a, a])], B.chantier) : ''}</div>`;
  if (!B || B.periode !== q.periode) return `<h1>Bilan des déchets</h1>${choix}<p class="discret">${S.horsLigne ? 'Il faut du réseau pour le lire.' : 'Chargement…'}</p>`;
  const T = B.total, connu = T.kg - T.inconnu, M = B.manques;
  if (!T.kg) return `<div class="rang bords"><h1>Aucun déchet pesé sur cette période</h1>${retour}</div>${choix}`;
  const titre = !connu ? `${kg(T.kg)} pesés, destination finale inconnue` : `${T.inconnu ? 'Au moins ' : ''}${part(valorise(T), T.kg)} des déchets valorisés`;
  const raisons = [M.depot && `${M.depot} benne${M.depot > 1 ? 's ont été vidées' : ' a été vidée'} au dépôt du loueur, où les déchets de plusieurs clients se mélangent`, M.site && `pour ${M.site} benne${M.site > 1 ? 's' : ''}, le site n’a pas dit ce qu’il fait du déchet`].filter(Boolean);
  const nom = B.clients?.find(k => k.id === B.client)?.nom ?? S.E.moi.entreprise;
  return `<div class="rang bords"><h1>${titre}</h1><div class="rang ecran">${retour}${bouton('bilanCopier', '', 'Copier pour un tableur')}${bouton('imprimer', '', 'Imprimer')}</div></div><p>${esc(nom)}, ${esc(periodes(S).find(x => x[0] === B.periode)?.[1] ?? B.periode).toLowerCase()}${B.chantier ? ', ' + esc(B.chantier) : ''}. ${kg(T.kg)} dans ${T.bennes} benne${T.bennes > 1 ? 's' : ''}.</p>${choix}
${T.inconnu ? `<div class="alerte"><p><strong>La destination finale manque pour ${kg(T.inconnu)}, soit ${Math.ceil(T.inconnu / T.kg * 100)}\u00a0% du poids.</strong> ${raisons.join(', et ')}. ${connu ? `Sur les ${kg(connu)} dont la destination est connue, ${part(valorise(T), connu)} sont valorisés.` : 'Aucun taux ne peut être calculé.'}</p></div>` : ''}
<div class="defile"><table><thead><tr><th>Déchet</th><th>Bennes</th><th>Total</th>${COLONNES.map(k => `<th>${COURTS[k]}</th>`).join('')}<th>Valorisé</th></tr></thead><tbody>${B.lignes.map(x => `<tr><td>${S.E.dechets[x.dechet]}</td><td>${x.bennes}</td><td>${kg(x.kg)}</td>${COLONNES.map(k => `<td>${x[k] ? kg(x[k]) : ''}</td>`).join('')}<td>${taux(x)}</td></tr>`).join('')}</tbody><tfoot><tr><th>Total</th><td>${T.bennes}</td><td><strong>${kg(T.kg)}</strong></td>${COLONNES.map(k => `<td>${T[k] ? kg(T[k]) : ''}</td>`).join('')}<td><strong>${taux(T)}</strong></td></tr></tfoot></table></div>
<p class="discret">Valorisé veut dire réutilisé, recyclé ou valorisé autrement, par exemple brûlé pour produire de l’énergie. Les destinations sont celles que les sites ont déclarées au loueur. Ce bilan ne remplace ni le registre des déchets, ni une attestation du site.</p>`;
}
