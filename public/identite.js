import { esc, bouton, champ, boite, fermer } from './vues.js';

const jour = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }), siren = s => esc(s.replace(/(\d{3})(?=\d)/g, '$1 '));

/** Côté chantier : où en est la vérification, et le geste suivant. */
export function identite(S) {
  const i = S.E.identite, d = i?.demande, attend = d && d.statut !== 'refuse';
  if (!i) return '';
  if (i.siren && !S.E.gereParLoueur) return `<section class="carte"><h2>Identité vérifiée</h2><p>SIREN ${siren(i.siren)}, depuis le ${jour(i.le)}.</p></section>`;
  const demander = `<div class="champs">${champ(S, 'id-siren', attend ? 'Corriger le SIREN' : 'SIREN de ton entreprise', 'inputmode="numeric" autocomplete="off"')}</div>${bouton('demanderVerification', '', attend ? 'Envoyer une nouvelle demande' : 'Demander la vérification', attend ? '' : 'go')}`;
  return `<section class="carte"><h2>Faire vérifier ton entreprise</h2>
<p>${S.E.gereParLoueur ? 'C’est ce qui empêche quelqu’un d’autre de prendre la main sur tes accès.' : 'Un loueur qui a déjà une fiche à ton nom pourra alors la relier, avec ses anciennes commandes.'}</p>
${d?.statut === 'refuse' ? `<p class="alerte"><strong>Demande refusée :</strong> ${esc(d.motif)}</p>` : ''}
${attend ? `<p>Demande envoyée le ${jour(d.le)} pour le SIREN ${siren(d.siren)}. La plateforme appelle ton entreprise à son numéro public et lui donne un code. <strong>Préviens la personne qui répond au téléphone.</strong></p>` : ''}
${d?.statut === 'code' ? (S.E.gereParLoueur ? bouton('reprendre', '', 'J’ai reçu le code', 'go') : `<div class="champs">${champ(S, 'id-code', 'Code reçu par téléphone', 'autocapitalize="characters" autocomplete="off"')}</div>${bouton('prouverIdentite', '', 'Valider', 'go')}`) : ''}
${attend ? `<details id="det-siren"><summary>Le SIREN n’est pas le bon</summary><div class="pile">${demander}</div></details>` : demander}</section>`;
}

/** Côté plateforme : qui appeler. */
export function vueIdentites(S) {
  const L = S.E.identites, n = L.filter(x => x.statut === 'attente').length;
  return `<h1>${n ? n + (n > 1 ? ' entreprises à appeler' : ' entreprise à appeler') : 'Aucune entreprise à appeler'}</h1><div class="pile">${L.map(x => `<article class="carte"><div class="rang bords"><div><h2>${esc(x.entreprise)}</h2><p class="discret">SIREN ${siren(x.siren)}, demandé le ${jour(x.le)}</p></div><strong>${x.statut === 'code' ? 'Code donné' : 'À appeler'}</strong></div>
<p>Demande de ${esc(x.nom)}, ${esc(x.email)}.${x.gerant ? ` Compte ouvert par ${esc(x.gerant)}.` : ''}</p>${x.deja ? '<p class="alerte"><strong>Ce SIREN a déjà un compte vérifié.</strong> C’est à ce compte de donner un code au loueur.</p>' : ''}${x.contact ? `<p class="discret">Jointe par : ${esc(x.contact)}</p>` : ''}
<div class="rang"><a class="bt" href="https://annuaire-entreprises.data.gouv.fr/entreprise/${esc(x.siren)}" target="_blank" rel="noopener noreferrer">Fiche publique</a>${bouton('identite', x.utilisateur, x.statut === 'code' ? 'Redonner un code ou refuser' : 'Donner un code ou refuser', 'fort')}</div></article>`).join('')}</div>
<p class="discret">Cherche le numéro toi-même, sur le site de l’entreprise ou dans un annuaire. N’utilise jamais un numéro reçu avec la demande.</p>`;
}
export const dialoguesIdentite = {
  identite: x => boite(esc(x.entreprise), `<p>SIREN <strong>${siren(x.siren)}</strong></p><p>1. Appelle l’entreprise à un numéro public.<br>2. Demande si ${esc(x.nom)} y travaille, et si l’adresse <strong>${esc(x.email)}</strong> est bien la sienne.<br>3. Si oui, crée le code et dicte-le. Sinon, refuse.</p>
${x.deja ? '' : `<label>Numéro appelé, et où tu l’as trouvé<input id="id-contact" autocomplete="off"></label>${bouton('codeIdentite', x.utilisateur, 'Créer le code', 'go')}`}
<label>Motif, en cas de refus<input id="id-motif" autocomplete="off"></label>${bouton('refuserIdentite', x.utilisateur, 'Refuser')}${fermer}`),
};
