// Reprendre le parc et les clients depuis un tableur. Rien n'est écrit avant que la personne ait vu le bilan.
import { esc, val, bouton, option } from './vues.js';

export const peutImporter = S => S.E.moi.role === 'loueur' && S.E.moi.droits.parc >= 3 && S.E.moi.droits.commandes >= 3;
export const MODELE = [['Benne', 'Taille', 'Client', 'Adresse', 'Posée le', 'Déchet', 'Contact', 'Mobile', 'Prix HT']];
const n = (k, un, plusieurs) => `<strong>${k}</strong> ${k > 1 ? plusieurs : un}`;

export function vueImporter(S) {
  const r = S.essai, loc = S.F.location ?? 'reprise';
  const bilan = !r ? '' : r.nbErreurs ? `<section class="pile" id="im-bilan"><h2>${r.nbErreurs > 1 ? r.nbErreurs + ' points à corriger' : 'Un point à corriger'}</h2><p>Rien n’a été enregistré. Corrige ton tableau, puis vérifie à nouveau.</p>${r.erreurs.map(e => `<p><strong>Ligne ${e.ligne} :</strong> ${esc(e.message)}</p>`).join('')}${r.nbErreurs > r.erreurs.length ? `<p class="discret">Les ${r.erreurs.length} premiers seulement.</p>` : ''}</section>`
    : `<section class="carte" id="im-bilan"><h2>Tout est lisible</h2><p>${n(r.bennes, 'benne à ajouter', 'bennes à ajouter')}, dont celles déjà posées. ${n(r.posees, 'benne sur chantier', 'bennes sur chantier')}. ${n(r.clients, 'client à ajouter', 'clients à ajouter')}.</p>
${[r.connues && `${r.connues > 1 ? r.connues + ' bennes sont' : 'Une benne est'} déjà dans ton parc et ne ${r.connues > 1 ? 'seront' : 'sera'} pas ajoutée${r.connues > 1 ? 's' : ''} en double.`, r.sansPrix && `Sans prix dans le tableau : ${r.sansPrix}. L’appli prend celui de tes réglages.`, r.sansDechet && `Sans déchet dans le tableau : ${r.sansDechet}. L’appli note « Mélange ».`, r.ignorees.length && `Colonnes non reprises : ${r.ignorees.map(esc).join(', ')}.`].filter(Boolean).map(t => `<p>${t}</p>`).join('')}
${bouton('importerOk', '', 'Tout enregistrer', 'go')}<p class="discret">Aucun message n’est envoyé aux chantiers.</p></section>`;
  return `<div class="rang bords"><h1>Reprendre ton parc depuis un tableur</h1>${bouton('va', 'parc', 'Retour au parc')}</div>
<p>Une ligne par benne. Pour une benne au dépôt, le numéro et la taille suffisent. Pour une benne déjà posée, ajoute le client, l’adresse et la date de pose. Une ligne avec seulement un client l’ajoute à ta liste.</p>
<section class="pile large"><div class="rang">${bouton('importerModele', '', 'Copier les titres des colonnes')}<label class="bt">Ouvrir un fichier CSV<input class="invisible" id="im-fichier" type="file" accept=".csv,.txt,.tsv"></label></div>
<label>Colle ton tableau ici, avec ses titres<textarea id="im-texte" rows="10" spellcheck="false" placeholder="Benne&#9;Taille&#9;Client&#9;Adresse&#9;Posée le">${val(S, 'im-texte')}</textarea></label>
<h2>La location des bennes déjà posées</h2><div class="choix">${option('location', 'reprise', 'À partir d’aujourd’hui', 'Tu as déjà facturé les jours passés', loc === 'reprise', false, 'importerLocation')}${option('location', 'pose', 'Depuis la pose', 'Rien n’a encore été facturé', loc === 'pose', false, 'importerLocation')}</div>
${bouton('importerEssai', '', 'Vérifier', r && !r.nbErreurs ? '' : 'go')}</section>${bilan}`;
}
