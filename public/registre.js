// Le registre des déchets : ce que la loi demande de noter, déjà rempli, et ce qui manque.
import { esc, bouton, champ, choisir } from './vues.js';

export const voitRegistre = S => !!S.E.registre;
const deux = n => String(n).padStart(2, '0');
export const periodes = S => { const [a, m] = S.E.jour.split('-').map(Number), L = []; for (let i = 0; i < 12; i++) { const k = a * 12 + m - 1 - i, an = Math.floor(k / 12), mo = k % 12; L.push([`${an}-${deux(mo + 1)}`, new Date(an, mo, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })]); } for (let i = 0; i < 4; i++) L.push([String(a - i), 'Année ' + (a - i)]); return L; };
export const demande = S => ({ type: S.V['rg-type'] ?? '', periode: S.V['rg-periode'] ?? periodes(S)[0][0] });
export const table = G => [G.colonnes, ...G.lignes.map(l => [...l.cases, l.manque.join(', ')])];
/** Un fichier que les tableurs ouvrent en français. Une cellule qui commence par = serait lue comme une formule. */
export const csv = T => '\ufeff' + T.map(l => l.map(x => { const s = String(x ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"`; }).join(';')).join('\r\n');

export function vueRegistre(S) {
  const G = S.G, q = demande(S), types = Object.entries(S.E.registre);
  const choix = `<div class="champs ecran">${types.length > 1 ? choisir(S, 'rg-type', 'Registre', types, types[0][0]) : ''}${choisir(S, 'rg-periode', 'Période', periodes(S), q.periode)}</div>`;
  if (!G || G.periode !== q.periode || G.type !== (q.type || types[0][0])) return `<h1>Registre des déchets</h1>${choix}<p class="discret">${S.horsLigne ? 'Il faut du réseau pour le lire.' : 'Chargement…'}</p>`;
  const n = G.lignes.length, a = G.lignes.filter(l => l.manque.length).length, I = G.identite, vues = [0, 1, ...['Déchet', 'Quantité (t)', 'Destinataire'].map(k => G.colonnes.indexOf(k))], manque = [...new Set(G.lignes.flatMap(l => l.manque))];
  return `<div class="rang bords"><h1>${n ? (a ? `${a} ligne${a > 1 ? 's' : ''} à compléter sur ${n}` : `${n} ligne${n > 1 ? 's' : ''}`) : 'Aucun déchet sur cette période'}</h1>${n ? `<div class="rang ecran">${bouton('registreFichier', '', 'Télécharger (CSV)', 'fort')}${bouton('registreCopier', '', 'Copier pour un tableur')}</div>` : ''}</div>${choix}${S.E.moi.client ? '' : `<div class="ecran">${bouton('va', 'bilan', 'Bilan par client')}</div>`}
${manque.length ? `<details id="rg-manque"><summary>Ce qui manque</summary><ul>${manque.map(m => `<li>${esc(m)}</li>`).join('')}</ul><p class="discret">${S.E.moi.client ? 'Demande à ton loueur de compléter ta fiche et la sienne.' : 'Complète la fiche du client, celle de l’exutoire, ou ton entreprise plus bas. Le registre se met à jour tout seul.'}</p></details>` : ''}
${n ? `<div class="defile"><table><thead><tr>${vues.map(k => `<th>${esc(G.colonnes[k])}</th>`).join('')}<th>À compléter</th></tr></thead><tbody>${G.lignes.map(l => `<tr>${vues.map(k => `<td>${esc(l.cases[k])}</td>`).join('')}<td>${l.manque.length || ''}</td></tr>`).join('')}</tbody></table></div><p>Le fichier contient les ${G.colonnes.length} colonnes du registre, et le détail de ce qui manque à chaque ligne.</p>` : ''}
<p class="discret">Un registre se garde au moins 3 ans. Les déchets dangereux et les terres excavées ont leurs propres règles : ils ne sont pas dans celui-ci. L’appli ne remplit pas le bordereau, l’éco-organisme, le courtier ni les déchets POP : ajoute-les si tu es concerné.</p>
${I ? `<section class="pile large ecran"><h2>Ton entreprise dans les registres</h2><div class="champs">${champ(S, 'rg-raison', 'Nom légal', 'maxlength="200"', I.raison ?? '')}${champ(S, 'rg-siret', 'SIRET du dépôt', 'inputmode="numeric" maxlength="20"', I.siret ?? '')}${champ(S, 'rg-adresse', 'Adresse du dépôt', 'maxlength="300"', I.adresse ?? '')}${champ(S, 'rg-recepisse', 'Numéro de récépissé de transport', 'maxlength="60"', I.recepisse ?? '')}${choisir(S, 'rg-traitement', 'Au dépôt, les déchets sont', [['', 'À choisir'], ...Object.entries(G.traitements).map(([k, t]) => [k, `${k}, ${t.toLowerCase()}`])], I.traitement ?? '')}</div><div>${bouton('registreIdentite', '', 'Enregistrer', 'go')}</div></section>` : ''}`;
}
