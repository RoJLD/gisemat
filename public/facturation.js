import { esc, champ, bouton, boite, fermer, choisir } from './vues.js';

const euros = c => (c / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '\u00a0€';
const jour = t => new Date(t).toLocaleDateString('fr-FR');
const nomMois = (m, seul) => new Date(m + '-15T12:00:00').toLocaleDateString('fr-FR', { month: 'long', ...(seul ? {} : { year: 'numeric' }) });
const Maj = s => s[0].toUpperCase() + s.slice(1);
/** Ce qu'on compte pour un loueur. */
const base = x => (x.par === 'convenu' ? 'prix convenu' : nb(x.n, x.par));
const nb = (n, par) => `${n} ${par}${n > 1 ? 's' : ''}`;
const pct = n => String(n).replace('.', ',') + '\u00a0%';
const choixMois = (S, B) => `<div class="court ecran">${choisir(S, 'fa-mois', 'Mois', B.mois.map(m => [m, Maj(nomMois(m))]), B.choisi)}</div>`;

const partie = (titre, p, defaut) => `<div><h3>${titre}</h3><p>${p ? `${esc(p.raison)}<br>${esc(p.adresse)}<br>SIREN ${esc(p.siren)}${p.tva ? `<br>TVA ${esc(p.tva)}` : ''}` : defaut}</p></div>`;
/** Le détail d'un mois pour un loueur. La même page pour lui et pour la plateforme. */
function brouillon(B, l) {
  if (!l.lignes.length) return `<p>Rien à compter pour ${nomMois(B.choisi)}.</p>`;
  return `<div class="champs">${partie('De', B.emetteur, 'La plateforme')}${partie('Pour', l.identite, esc(l.nom))}</div>
<table><thead><tr><th>Désignation</th><th>Montant HT</th></tr></thead><tbody>${l.lignes.map(x => `<tr><td>${esc(x.quoi)}${x.ref ? `<br><span class="discret">${esc(x.ref)}, pesée le ${jour(x.peseLe)}. ${pct(x.taux)} de ${euros(x.prix * 100)}</span>` : ''}</td><td>${euros(x.centimes)}</td></tr>`).join('')}</tbody>
<tfoot><tr><td>Total HT</td><td>${euros(l.total.ht)}</td></tr><tr><td>TVA à ${pct(B.tva)}</td><td>${euros(l.total.tva)}</td></tr><tr><th>Total TTC</th><td><strong>${euros(l.total.ttc)}</strong></td></tr></tfoot></table>`;
}
const identite = (B, p, titre, pourquoi) => `<details id="det-identite" class="ecran" ${p ? '' : 'open'}><summary>${titre}</summary><div class="pile"><p>${pourquoi}</p><div class="champs">${[['raison', 'Nom de la société'], ['siren', 'SIREN', 'inputmode="numeric"'], ['adresse', 'Adresse du siège'], ['tva', 'Numéro de TVA, si tu en as un']].map(([k, n, plus]) => champ(B.S, 'fi-' + k, n, plus, p?.[k])).join('')}</div><div>${bouton('noterFacturation', '', 'Enregistrer', 'fort')}</div></div></details>`;

function entreConfreres(titre, L, qui) {
  return L.length ? `<section class="pile"><h2>${titre}\u00a0: ${euros(L.reduce((n, c) => n + c.prix, 0) * 100)} HT</h2><div class="defile"><table class="histo"><thead><tr><th>Commande</th><th>${qui}</th><th>Pesée le</th><th>Prix HT</th></tr></thead><tbody>${L.map(c => `<tr>${[['Commande', esc(c.ref)], [qui, esc(c.autre)], ['Pesée le', jour(c.peseLe)], ['Prix HT', euros(c.prix * 100)]].map(([n, v]) => `<td data-l="${n}"><span>${v}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : '';
}

export function vueFacturation(S) {
  const B = S.B && { ...S.B, S };
  if (!B) return `<h1>Facturation</h1><p>${S.horsLigne ? 'Il faut du réseau pour voir cet écran.' : 'Calcul en cours…'}</p>`;
  return S.E.moi.plateforme ? plateforme(S, B) : loueur(S, B);
}

function loueur(S, B) {
  const a = B.abonnement, regle = S.E.moi.droits.finances >= 3;
  return `<div class="rang bords"><h1>${Maj(nomMois(B.choisi))}\u00a0: ${euros(B.total.ht)} HT à la plateforme</h1>${bouton('imprimer', '', 'Imprimer', 'ecran')}</div>${choixMois(S, B)}
<p class="alerte"><strong>Brouillon, ce n’est pas une facture.</strong> Rien n’est à payer.${B.etat === 'encours' ? ' Le mois n’est pas fini : le montant peut encore changer.' : ''}</p>
${brouillon(B, B)}
${entreConfreres('À recevoir de tes confrères', B.recevoir, 'De')}${entreConfreres('À payer à tes confrères', B.payer, 'À')}
${B.recevoir.length || B.payer.length ? '<p class="discret">Entre confrères, celui qui a fait le travail facture l’autre directement. L’appli ne le fait pas à sa place et ne prélève rien.</p>' : ''}
<p>${a ? `Abonnement depuis ${nomMois(a.depuis)}${a.fin ? `, arrêté fin ${nomMois(a.fin)}` : ''}\u00a0: ${a.prix === null ? 'prix sur devis' : `${euros(a.prix * 100)} HT par mois`}${a.par === 'convenu' ? ', prix convenu' : ` pour ${base(a)}`}${a.par === 'camion' ? ', bennes illimitées' : ''}.` : 'Tu n’as pas d’abonnement en cours.'} La commission est due par le loueur qui prend la commande d’un confrère. Tes propres clients n’en génèrent aucune.</p>
${regle ? identite(B, B.identite, 'Qui facturer', 'Ces informations iront sur tes factures. Seules ton entreprise et la plateforme les voient.') : ''}`;
}

const CHOIX = { general: 'Grille générale', camion: 'Toujours par camion', benne: 'Toujours par benne', convenu: 'Modifier le prix' };
/** Les prix d'une grille. Les deux restent modifiables, même celle qui ne sert pas. */
function grille(S, B, par) {
  const X = B.exemples.grilles[par], T = B.grilles[par], id = (k, i) => `ab-${par}-${k}-${i}`, chiffre = x => `inputmode="numeric" placeholder="Exemple : ${x}"`;
  return `<h3>Grille par ${par}${par === B.grille.actuelle ? ', en cours' : ''}</h3><p>${par === 'camion' ? 'Compte les camions en service. Les bennes sont illimitées.' : 'Compte les bennes du parc. Les camions sont illimités.'}</p>
${X.paliers.map((p, i) => `<div class="champs">${champ(S, id('max', i), `Palier ${i + 1}\u00a0: jusqu’à combien de ${par}s\u00a0?`, chiffre(p.max), T?.paliers[i].max)}${champ(S, id('prix', i), `Prix du palier ${i + 1}, en €`, chiffre(p.prix), T?.paliers[i].prix)}</div>`).join('')}
<div class="court">${champ(S, `ab-${par}-audela`, 'Prix au-delà, en €. Vide\u00a0: sur devis', X.audela === null ? 'inputmode="numeric" placeholder="Sur devis"' : chiffre(X.audela), T?.audela ?? '')}</div>
<div>${bouton('fixerAbonnement', par, `${T ? 'Changer' : 'Fixer'} les prix par ${par}`, 'fort')}</div>${JSON.stringify(T) === JSON.stringify(X) ? '<p class="discret">Ce sont les valeurs d’exemple, pas des prix décidés.</p>' : ''}`;
}

function plateforme(S, B) {
  const X = B.exemples, G = B.grille, autre = G.actuelle === 'camion' ? 'benne' : 'camion', ouvert = B.loueurs.find(l => l.id === S.F.brouillon), fini = B.etat === 'prepare';
  if (ouvert) return `<div class="rang bords"><h1>${esc(ouvert.nom)}, ${nomMois(B.choisi)}</h1><div class="rang ecran">${bouton('brouillon', '', 'Retour')}${bouton('imprimer', '', 'Imprimer')}</div></div><p class="alerte"><strong>Brouillon, ce n’est pas une facture.</strong> Il n’a pas de numéro et n’a pas été envoyé.</p>${brouillon(B, ouvert)}`;
  const tot = B.loueurs.reduce((n, l) => n + l.total.ht, 0), com = l => l.lignes.filter(x => x.ref).reduce((n, x) => n + x.centimes, 0), c30 = S.E.confreres30;
  const manque = [!B.emetteur && 'l’identité de ta société', B.loueurs.some(l => l.lignes.length && !l.identite) && 'le SIREN et l’adresse de chaque loueur, tapés par lui', 'les délais de paiement, les pénalités de retard et l’indemnité de 40 €', 'une plateforme agréée par l’État pour envoyer les factures électroniques'].filter(Boolean);
  return `<h1>${Maj(nomMois(B.choisi))}\u00a0: ${euros(tot)} HT à facturer</h1>${choixMois(S, B)}
<div class="rang bords"><p>${fini ? 'Mois préparé : ces montants ne changent plus.' : B.etat === 'encours' ? 'Le mois n’est pas fini. Les montants suivent l’activité.' : B.peutPreparer ? 'Mois fini. Prépare-le pour figer les montants.' : `Prépare d’abord ${nomMois(B.suivant)}.`}</p>${B.peutPreparer ? bouton('preparerMois', B.choisi, `Préparer ${nomMois(B.choisi, true)}`, 'go') : B.peutRefaire ? bouton('preparerMois', B.choisi, 'Recalculer ce mois') : ''}</div>
<div class="defile"><table class="histo"><thead><tr><th>Loueur</th><th>Compté sur</th><th>Abonnement</th><th>Commissions</th><th>Total HT</th><th></th></tr></thead><tbody>${B.loueurs.map(l => { const a = l.abonnement; return `<tr><td data-l="Loueur"><strong>${esc(l.nom)}</strong>${l.identite ? '' : '<br><span class="discret">SIREN manquant</span>'}</td><td data-l="Compté sur"><span>${Maj(base(l.vu))}</span><br>${bouton('tarifLoueur', l.id, CHOIX[l.choix], 'lien')}</td><td data-l="Abonnement"><span>${l.devis ? 'Sur devis' : euros(l.total.ht - com(l))}</span><br>${a?.fin ? `<span class="discret">Arrêté fin ${nomMois(a.fin)}</span>` : bouton('abonnement', l.id, a ? `Depuis ${nomMois(a.depuis)}` : 'Démarrer', 'lien')}</td><td data-l="Commissions"><span>${euros(com(l))}</span></td><td data-l="Total HT"><strong>${euros(l.total.ht)}</strong></td><td data-l="">${l.lignes.length ? bouton('brouillon', l.id, 'Voir le brouillon', 'lien') : ''}</td></tr>`; }).join('')}</tbody></table></div>${B.loueurs.some(l => l.devis) ? `<p class="alerte"><strong>Sur devis\u00a0: ${B.loueurs.filter(l => l.devis).map(l => esc(l.nom)).join(', ')}.</strong> Au-delà du dernier palier, l’abonnement n’est pas compté dans le total. Saisis le prix convenu en ouvrant sa grille.</p>` : ''}
<section class="pile"><h2>Prix de l’abonnement, HT par mois</h2><p>${G.change ? `Prix par ${G.actuelle} jusqu’à fin ${nomMois(B.mois[0])}, puis par ${G.change.par}.` : `Prix par ${G.actuelle}.`} Un changement de grille part toujours du mois suivant. Il ne touche pas les loueurs qui ont leur propre grille ou un prix convenu.</p><div>${G.change ? bouton('choisirGrille', G.actuelle, `Garder le prix par ${G.actuelle}`) : bouton('choisirGrille', autre, `Passer au prix par ${autre} en ${nomMois(G.prochain)}`)}</div>
${grille(S, B, 'camion')}${grille(S, B, 'benne')}<p class="discret">Un nouveau prix vaut pour tous les mois qui ne sont pas encore préparés.</p></section>
<section class="pile"><h2>Commission entre confrères</h2><div class="court">${champ(S, 'taux-c', 'Taux, en %', `inputmode="decimal" placeholder="Exemple : ${X.taux}"`, B.taux === null ? '' : String(B.taux).replace('.', ','))}</div><div>${bouton('tauxConfreres', '', B.taux === null ? 'Fixer le taux' : 'Changer le taux', 'fort')}</div><p class="discret">${B.taux === X.taux ? 'C’est la valeur d’exemple, pas un taux décidé. ' : ''}Payée par le loueur qui prend la commande, sur le prix convenu. Le taux s’applique aux prochaines commandes proposées. Sur 30 jours\u00a0: ${c30.n} ${c30.n > 1 ? 'commandes terminées' : 'commande terminée'}, ${euros(c30.prix * 100)} HT entre confrères, ${euros(c30.commission * 100)} de commission.</p></section>
<section class="pile"><h2>Avant de vraies factures</h2><p>L’appli prépare les montants. Il manque encore\u00a0:</p><ul>${manque.map(x => `<li>${x}</li>`).join('')}</ul></section>
${identite(B, B.emetteur, 'Identité de ta société', 'Elle figurera en haut de chaque facture.')}`;
}

const dit = x => (x.prix === null ? `${Maj(base(x))}\u00a0: sur devis, non compté par l’appli.` : `${euros(x.prix * 100)} HT par mois${x.par === 'convenu' ? ', prix convenu' : `, pour ${base(x)}`}.`);
const ditTarif = (B, l) => dit(l.tarif) + (l.ensuite.par !== l.tarif.par || l.ensuite.prix !== l.tarif.prix ? `<br>Dès ${nomMois(B.grille.prochain)}\u00a0: ${dit(l.ensuite)}` : '');

export const dialoguesFacturation = {
  tarifLoueur(S, l) {
    const B = S.B, defaut = l.devis ? B.choisi : l.tarif.devis ? B.mois[0] : B.grille.prochain, general = B.grille.change?.par ?? B.grille.actuelle;
    const sansPrix = !B.grilles[l.tarif.par] && l.tarif.par !== 'convenu';
    return boite('Tarif d’un loueur', `<p>${esc(l.nom)}<br>${sansPrix ? 'La grille n’a pas encore de prix.' : ditTarif(B, l)}</p>
<label>Grille de ce loueur, dès ${nomMois(B.grille.prochain)}<select id="tl-par">${[['general', `Grille générale, par ${general}`], ['camion', 'Toujours par camion'], ['benne', 'Toujours par benne']].map(([v, n]) => `<option value="${v}" ${v === l.choix ? 'selected' : ''}>${n}</option>`).join('')}</select></label>${bouton('choisirTarif', l.id, 'Choisir cette grille', 'fort')}
<div class="champs"><label>Ou un prix convenu, en € HT par mois<input id="tl-prix" inputmode="numeric" value="${l.ensuite.par === 'convenu' ? l.ensuite.prix : ''}"></label><label>À partir de<select id="tl-depuis">${B.ouverts.map(m => `<option value="${m}" ${m === defaut ? 'selected' : ''}>${Maj(nomMois(m))}</option>`).join('')}</select></label></div><p class="discret">Il remplace la grille, quel que soit le nombre de camions ou de bennes.</p>${bouton('convenirPrix', l.id, 'Enregistrer ce prix', 'fort')}${fermer}`);
  },
  abonnement(S, l) {
    const a = l.abonnement, B = S.B, prix = ditTarif(B, l);
    if (l.tarif.par !== 'convenu' && !B.grilles[l.tarif.par]) return boite('Démarrer un abonnement', `<p>Fixe d’abord le prix de l’abonnement, plus bas sur cette page.</p>${fermer}`);
    return a ? boite('Arrêter l’abonnement', `<p>${esc(l.nom)}<br>${prix}</p><p>Le mois commencé reste compté en entier.</p>${bouton('arreterAbonnement', l.id, 'Arrêter l’abonnement', 'go')}${fermer}`)
      : boite('Démarrer un abonnement', `<p>${esc(l.nom)}<br>${prix}</p><label>Premier mois compté<select id="ab-depuis">${B.debuts.map(m => `<option value="${m}">${Maj(nomMois(m))}</option>`).join('')}</select></label>${bouton('abonner', l.id, 'Démarrer', 'go')}${fermer}`);
  },
};
