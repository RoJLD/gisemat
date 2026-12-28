// Corriger une commande ou une pose. L'ancienne valeur, l'auteur et la date restent dans l'historique.
import { esc, bouton, boite, fermer, num } from './vues.js';
import { grille } from './clients.js';

const PARIS = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
/** Ce que cette personne peut corriger : le dossier du client, et la pose si c'est son camion qui l'a faite. */
export const peutCorriger = (S, c) => {
  const d = S.E.moi.droits, ouverte = ['attente', 'proposee', 'acceptee', 'posee', 'pleine'].includes(c.statut) && !c.attend;
  return { dossier: ouverte && d.commandes >= 2 && !c.recue, pose: ouverte && (d.commandes >= 2 || d.camions >= 3) && !c.confie && ['posee', 'pleine'].includes(c.statut) };
};
export const corriger = (S, c) => { const p = peutCorriger(S, c); return p.dossier || p.pose ? bouton('correction', c.id, 'Corriger', 'lien') : ''; };
/** Le prix suit la grille quand la taille ou le déchet change. La personne peut encore le modifier. */
export const prixCorrige = (S, c, vol, dechet) => { const t = grille(S, c.client), g = (v, k) => t['v' + v] + t[k]; return Math.max(0, c.prix + g(vol, dechet) - g(c.vol, c.dechet)); };

export const dialoguesCorrections = {
  correction(S, c) {
    const p = peutCorriger(S, c), choix = (id, nom, L, d) => `<label>${nom}<select id="${id}">${L.map(([v, n]) => `<option value="${v}" ${String(v) === String(d) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`;
    const texte = (id, nom, v, plus = '') => `<label>${nom}<input id="${id}" value="${esc(v ?? '')}" autocomplete="off" ${plus}></label>`;
    return boite('Corriger ' + esc(c.ref), `${p.dossier ? `${texte('cr-adresse', 'Adresse du chantier', c.adresse, 'maxlength="200"')}${texte('cr-nom', 'Personne sur place', c.contactNom, 'maxlength="100"')}${texte('cr-tel', 'Mobile', c.contactTel, 'type="tel" maxlength="30"')}
${c.confie ? '' : `${c.num || c.route ? '' : choix('cr-vol', 'Taille', S.E.volumes.map(v => [v, v + '\u00a0m³']), c.vol)}${choix('cr-dechet', 'Déchet', Object.entries(S.E.dechets), c.dechet)}`}${'prix' in c && S.E.tarifs ? texte('cr-prix', 'Prix HT, hors location et suppléments', c.prix, 'inputmode="numeric"') + '<p class="discret">Si tu changes la taille ou le déchet, le prix suit la grille de ce client. Tu peux encore le modifier.</p>' : ''}` : ''}
${p.pose ? `${texte('cr-num', 'Benne posée', c.num, 'autocapitalize="characters"')}${c.statut === 'posee' ? `<label>Posée le<input id="cr-jour" type="date" max="${S.E.jour}" value="${PARIS.format(c.poseLe)}"></label>` : ''}` : ''}
${bouton('correctionOk', c.id, 'Enregistrer la correction', 'go')}${p.pose && c.statut === 'posee' ? bouton('annulerPose', c.id, 'Cette pose n’a pas eu lieu') : ''}<p class="discret">L’ancienne valeur reste dans l’historique, avec ton nom et la date.</p>${fermer}`);
  },
  annulerPose: c => boite('Annuler cette pose ?', `<p>La benne ${num(c.num)} redevient libre. La commande ${esc(c.ref)}, ${esc(c.adresse)}, revient dans les bennes à poser.</p><p>Si le chantier a un mobile, il reçoit un SMS qui dit que la pose annoncée était une erreur.</p>${bouton('annulerPoseOk', c.id, 'Oui, annuler la pose', 'go')}${fermer}`),
};
