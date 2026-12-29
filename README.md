# UberWaste

Location et suivi de bennes, de la commande au bon de pesée. MVP en cours de construction.

## Essayer

Il faut [Node.js](https://nodejs.org) 22.13 ou plus récent (24 conseillé).

```sh
npm install
npm run demo
```

Ouvre l'adresse affichée. La démo utilise une entreprise fictive avec un compte par rôle, et repart de zéro à chaque lancement.

## Essayer sur un téléphone

[Lancer la démo sur Render](https://render.com/deploy?repo=https://github.com/RoJLD/uberwaste). C'est gratuit : `render.yaml` décrit le service, et Render demande un mot de passe pour les comptes de démo. La démo s'endort après 15 minutes sans visite, se réveille en une minute environ et repart alors de zéro. N'y mets aucune vraie donnée.

Une fois en ligne, sur le téléphone :

1. Ouvre l'adresse en `.onrender.com`, connecte-toi avec `chauffeur@demo.test` et le mot de passe choisi, puis ajoute l'appli à l'écran d'accueil.
2. Sur un ordinateur, connecte-toi avec `patron@demo.test` et ouvre Parc, puis « Imprimer les étiquettes » : le téléphone peut scanner l'écran.
3. Dans Tournée, partage ta position, scanne la benne demandée, prends une photo et confirme la pose. Le patron voit le camion et la benne sur sa carte.
4. Coupe le réseau, fais l'arrêt suivant, puis remets-le : l'action part toute seule.

L'adresse est publique, mais protégée par le mot de passe et invisible pour les moteurs de recherche. Le mot de passe est le même pour tous les comptes de démo, y compris celui de la plateforme : ne le donne qu'à des personnes de confiance.

Le scan demande `localhost` ou une adresse en `https` : sur un téléphone, il faut donc une version en ligne.

## Changer la marque

Tout est dans le dossier `marque/` : le nom et les couleurs dans `marque.json`, les logos et les icônes à côté, sous les mêmes noms de fichiers. `barre` colore la barre du haut, le texte et les boutons principaux. `pleine` veut dire « benne pleine » et ne sert à rien d'autre. Un test vérifie que le blanc reste lisible sur ces deux couleurs.

## Ce que fait le MVP

- **Organisations :** loueur de bennes, entreprise de chantier, recyclerie ou acheteur de matière. Chacune a son compte et ses profils. Un chantier peut travailler avec plusieurs loueurs, qui ne se voient pas entre eux.
- **Comptes :** chaque personne reçoit un lien, à usage unique, pour choisir son mot de passe. Elle le change ensuite elle-même dans « Aide » : ses autres appareils sont déconnectés.
- **Droits :** les profils s'additionnent, et le serveur vérifie chaque action. Le chef de chantier voit ses propres commandes, sans les prix. Le siège voit celles de toute son entreprise, avec les prix.
- **Accès d'un client :** le loueur les gère tant que ce client n'a que lui. Avant de donner un code à un autre loueur, le client fait vérifier son identité, puis reprend cette gestion : il choisit un nouveau mot de passe, tous les autres accès de son entreprise sont fermés, et il réinvite son équipe.
- **Identité d'un chantier :** un loueur pourrait ouvrir un faux compte « siège » au nom de son client. La personne donne donc le SIREN de son entreprise, la plateforme appelle celle-ci à un numéro public, et lui dicte un code. Seule la personne qui a demandé peut s'en servir. Un loueur ne peut relier une fiche qu'il tient déjà qu'à une entreprise vérifiée, dont le SIREN est celui du SIRET noté dans la fiche.
- **Confrères :** un loueur propose une commande aux confrères qu'il a choisis. Le premier qui accepte la prend, sans connaître avant le nom, l'adresse ni le téléphone. Le client et ses prix restent au premier loueur, et le client voit quel confrère intervient, sauf si le loueur coupe ce réglage. Le prix du confrère suit la pesée au-delà des tonnes convenues, sans commission sur ce surpoids. Un échange plein contre vide se confie au même confrère, pour un seul passage. La plateforme règle le taux de commission : elle est due par celui qui prend la commande.
- **Commandes :** pas de passage le week-end ni les 11 jours fériés nationaux, dates limitées par les bennes et les camions, passage prioritaire payant, échange plein contre vide, acceptation automatique des cas simples.
- **Répartition :** le bureau ou le responsable camions donne chaque arrêt à un chauffeur et choisit l'ordre du jour. Un chauffeur voit ses arrêts et ceux que personne n'a. Une benne échangée compte pour un seul arrêt. Si le passage change de jour, il est de nouveau à attribuer.
- **File d'attente :** sans benne libre, le client peut attendre la première qui se libère, entre deux dates qu'il choisit. Les commandes sont servies dans l'ordre d'arrivée et acceptées seules, au plus tard la veille du passage. Sur la rue, ou si l'acceptation automatique est coupée, le loueur confirme lui-même. Passé le délai, la commande redevient une demande à traiter. Un client peut avoir 20 commandes en file chez un loueur.
- **Reprise d'un tableur :** le patron colle son tableau ou ouvre un CSV, voit le bilan ligne par ligne, puis reprend d'un coup ses bennes, ses clients et les bennes déjà posées avec leur vraie date. Une seule erreur, et rien n'est écrit. Les jours de location déjà passés sont comptés ou non, au choix. Mille lignes au plus à la fois.
- **Corrections :** adresse, contact, taille, déchet, prix, numéro de benne et date de pose se corrigent, et une pose confirmée par erreur s'annule. L'ancienne valeur, l'auteur et la date restent dans l'historique, et la base refuse de les modifier. C'est vrai aussi pour un bon de pesée. Le client voit les corrections de sa commande, le chef de chantier sans les prix.
- **Clients :** chaque client a sa fiche chez son loueur, avec nom légal, SIRET, TVA, adresse et e-mail de facturation, délai de paiement et prix négociés. Un prix laissé vide suit la grille. Les prix négociés sont lus par le loueur et par le siège du client, jamais par un chef de chantier ni par un confrère. Chaque changement garde l'ancienne valeur, l'auteur et la date.
- **Fin d'une relation :** le loueur, ou le siège du client, peut y mettre fin. Les demandes pas encore acceptées sont annulées, les autres vont jusqu'à la pesée, et plus aucune commande n'est possible. Chacun garde ses commandes, ses bons et son registre. Celui qui a mis fin peut revenir dessus, l'autre a besoin de son accord : le client redonne un code.
- **Plusieurs activités :** une entreprise peut être à la fois loueur, entreprise de chantier et recyclerie. Celui qui gère les accès ajoute l'activité dans « Équipe », avec le même code que pour une inscription. Une personne passe d'une activité à l'autre à côté de son nom, et ne voit que ce que l'activité en cours lui permet. Chaque activité a ses propres accès et garde quelqu'un pour les gérer. Un loueur qui est aussi recyclerie a un seul stock de matière, celui de ses pesées. Un loueur ne peut pas être son propre client.
- **Passage à vide :** le chauffeur qui repart sans avoir pu travailler le note avec une photo, même sans réseau. L'appli garde l'heure et, s'il partage sa position, sa distance au chantier. Le bureau décide ensuite de facturer ou non. Le montant de départ, 90 €, est un exemple.
- **Bilan des déchets :** par client, chantier et période, ce qui est réutilisé, recyclé, valorisé autrement ou éliminé. Une destination finale inconnue est affichée, et le taux devient un minimum. Au dépôt, les matières se mélangent : leur destination est répartie par calcul, premier entré, premier sorti, et l'écran le dit. Ce n'est pas la trace de chaque benne.
- **Benne pleine, sans compte :** l'étiquette ouvre une page publique qui prévient le loueur et son client. Elle ne montre que le numéro de la benne. L'un des deux confirme avant tout enlèvement. L'étiquette contient l'adresse de l'appli : choisis l'adresse définitive avant d'imprimer.
- **Tournée :** scan des étiquettes, départ, pose, enlèvement et problèmes. Sans réseau, les actions attendent sur le téléphone et repartent dans l'ordre, sans doublon.
- **Bascule :** poids tapé à la main ou envoyé par la bascule, bon créé automatiquement, surpoids et mauvais tri calculés.
- **Vidage à l'exutoire :** le chauffeur choisit le site et recopie les poids et le numéro du bon, même sans réseau. Le bon du client se crée seul, et la matière n'entre pas dans le stock du dépôt. Chaque site a son SIRET, son adresse et ses codes de traitement par déchet.
- **Registre des déchets :** transport, entrées et sorties du dépôt, déchets d'un client. Les colonnes suivent l'arrêté du 31 mai 2021, se remplissent avec les passages et les pesées, et disent ce qui manque. Téléchargement en CSV. À faire relire par un avocat avant de s'en servir devant l'administration.
- **SMS au chantier :** notés dans l'appli par défaut, envoyés pour de vrai avec une clé Brevo. Un loueur en envoie au plus 30 par jour vers un même numéro, et 500 en tout.
- **Matière :** stock par matière et registre des sorties.
- **Marché :** matière, bennes et camions d'occasion. Loueurs et recycleries publient une annonce, offre ou recherche, à prix fixe pour tout le lot. Le prix va dans les deux sens : l'acheteur paie, ou se fait payer. Le premier qui réserve a le lot, et les contacts s'affichent alors des deux côtés. Le vendeur confirme le départ, ce qui met à jour les stocks des loueurs. Une annonce peut avoir une photo. Vendre ou acheter du matériel demande de gérer le parc, les camions ou les finances. Le parc n'est pas mis à jour tout seul après une vente. La recherche d'un loueur n'est vue que par ses confrères. L'appli affiche le statut déclaré de la matière, déchet ou produit, sans le vérifier. Elle n'encaisse rien. Le marché est fermé tant que la plateforme ne l'ouvre pas dans « Annonces ».
- **Relevé du mois :** par client et par chantier. Ce n'est pas une facture.
- **Plateforme :** suivi de toutes les entreprises, contrôle de leurs documents, suspension motivée.
- **Facturation :** la plateforme facturerait à chaque loueur son abonnement et ses commissions entre confrères, jamais une part de ses propres clients. L'abonnement suit l'une de deux grilles, au choix de la plateforme : par camion en service, au départ, ou par benne du parc. Les paliers et les prix de chacune se règlent. Un prix laissé vide au-delà du dernier palier veut dire sur devis : l'appli ne compte alors pas l'abonnement. Changer de grille vaut à partir du mois suivant. Un loueur peut avoir sa propre grille, ou un prix convenu qui remplace la grille dès un mois pas encore préparé. La plateforme fixe les prix : tant qu'ils sont vides, rien n'est compté. Un mois fini se prépare, ce qui fige ses montants. Le loueur voit ses lignes, et ce qu'il doit à ses confrères ou en attend. Ce sont des brouillons sans numéro : l'appli n'émet aucune facture et n'encaisse rien. Une vraie facture passera par une plateforme agréée par l'État : toute entreprise doit déjà pouvoir en recevoir, et les PME devront en émettre au format électronique au plus tard le 1er septembre 2027.
- **Pistes :** le loueur voit les chantiers autour de son dépôt, tirés des permis (démolitions, locaux, logements) et des marchés publics attribués (démolition, gros œuvre), classés avec la raison du rang. Un permis nomme le maître d'ouvrage, un marché l'entreprise retenue pour les travaux : l'écran le dit. Il note qui il a contacté, écarte ce qui ne l'intéresse pas, et une entreprise qui refuse ne lui est plus proposée. Son suivi n'est vu d'aucun autre loueur, et l'appli n'envoie aucun message.
- **Acheter :** le simulateur part de l'activité des 90 derniers jours et dit ce qui bloque, les bennes, les camions ou la demande. Il compare l'achat de bennes, de camions ou des deux, avec le gain par mois et le délai de remboursement. Réservé à ceux qui voient les finances. Rien n'est enregistré.
- **Racheter une exploitation :** à partir d'un SIREN, l'appli réunit les comptes publiés, les installations classées, la parcelle et l'urbanisme, et liste ce qui peut bloquer la vente. L'export comptable du vendeur (FEC) est lu sur l'appareil, sans être envoyé : seuls les totaux sont gardés. La simulation compare trois scénarios de fusion avec l'exploitation laissée seule. Visible du patron et du responsable financier de ce loueur seulement. `REGISTRES=0` coupe la lecture des registres.
- **Ventes à surveiller :** les entreprises du déchet en redressement ou en liquidation autour du dépôt, d'après les annonces légales, classées avec la raison du rang. Le loueur ajoute aussi les ventes qu'il trouve ailleurs, vues de lui seul. Des prix de ventes passées servent de repère. L'appli ne met pas en relation et ne négocie pas.
- **Loueurs à démarcher :** réservé à la plateforme. Les entreprises à qui proposer l'appli, par région, classées avec la raison du rang. Même suivi que les pistes. Après un refus, seuls le nom, le SIREN et la date sont gardés, et l'entreprise ne revient pas.
- **Signature :** la personne sur place signe sur le téléphone du chauffeur à la pose et à l'enlèvement, même sans réseau. Si personne ne peut signer, l'historique l'indique. Elle est vue du client, de son loueur et du confrère qui fait le travail, ne se modifie pas, et est effacée un an après la fin de la commande, avec les mêmes exceptions que les photos. C'est un tracé avec un nom et une heure, pas une signature électronique certifiée.
- **Photos :** réduites sur le téléphone, sans position GPS, gardées jusqu’au retour du réseau. Elles sont stockées dans la base : 3 Mo et 20 photos par commande au plus.
- **Aide et support :** les demandes ne sont lues que par leur auteur et la plateforme.
- **Carte en direct :** les bennes sont placées par leur traceur, sinon à l’endroit de la pose, sinon à l’adresse exacte. Une benne qui s’éloigne de plus de 300 m sans camion en route, ou un traceur muet depuis 48 h, est signalé. Le fond vient du Plan IGN et les adresses de la Base Adresse Nationale : l’IGN reçoit le texte des adresses et la zone affichée. `GEOCODAGE=0` coupe la recherche d’adresses.
- **Historique :** chaque benne, camion, commande, chantier et traceur a sa fiche ou sa ligne, avec une recherche. Une commande close passe aux archives après 90 jours, à la fin du mois : elle se consulte, mais ne se modifie plus.
- **Qui voit l'historique :** `acces` dans `src/historique.js` fixe les droits, et un test les vérifie pour chaque profil. Le trajet d'un camion s'ouvre pour le patron, le responsable camions et le chauffeur concerné, qui voit aussi qui l'a ouvert. Le client voit ses bennes de la pose à l'enlèvement, sans nom de chauffeur. La plateforme ne voit aucun historique.
- **Durées :** trajets effacés après 60 jours, liste des consultations et photos après un an. Une photo reste si un problème n'est pas réglé ou si une demande au support cite la commande. Le reste n'est pas effacé automatiquement.
- **Camions :** le chauffeur choisit son camion du jour, puis démarre et arrête le partage de sa position. Il faut d’abord l’ouvrir dans Réglages, après avoir informé les chauffeurs. Les clients ne voient jamais les camions. Le trajet est effacé après 60 jours. Une appli web ne donne la position que si elle reste ouverte à l’écran.

Pas encore fait : retrait d’une activité à une organisation, supplément pour mauvais tri entre confrères, enchères, envoi de factures, paiement. Les jours fériés propres à l'Alsace-Moselle et à l'outre-mer ne sont pas pris en compte. Tous les tarifs de départ sont des exemples.

## Brancher des traceurs

Dans Parc, crée la clé des traceurs, puis touche chaque benne pour y noter le numéro de série de son traceur. Le fabricant, ou un petit relais, envoie ensuite une position ou une liste de 100 au plus :

```
POST /api/traceurs
Authorization: Bearer <clé>
Content-Type: application/json

[{ "traceur": "numéro de série", "lat": 45.75, "lon": 4.85, "precision": 15, "le": "2026-12-28T10:00:00Z", "pile": 88 }]
```

`precision` est en mètres et `pile` en pourcentage. Seuls `traceur`, `lat` et `lon` sont obligatoires. La réponse donne le nombre de positions gardées et les traceurs inconnus.

## Mettre en ligne

Copie `.env.example` en `.env`, puis lance `node --env-file=.env src/serveur.js`, ou utilise le `Dockerfile` avec un volume sur `/donnees`.

- Mets `PRODUCTION=1` et place l'appli derrière un proxy `https` qui transmet l'en-tête `Host` d'origine.
- Mets `PROXY=1`, et `IP_ENTETE=cf-connecting-ip` sur Render ou derrière Cloudflare. Sans la vraie adresse des visiteurs, les limites d'essais bloquent tout le monde à la fois.
- Choisis un `CODE_INSCRIPTION`. Sans lui, personne ne peut créer d'entreprise en production.
- Lance un seul serveur à la fois : la base est un fichier SQLite.
- Une copie de la base est faite chaque jour dans `sauvegardes/`, à côté d'elle, et les 7 dernières sont gardées. Copie-les aussi ailleurs : elles sont sur le même disque et contiennent les documents déposés.
- Accès à la vue de la plateforme : `npm run operateur -- adresse@exemple.fr "Prénom Nom"`.
- Listes de l'écran « Pistes » : `npm run chantiers -- chemin/chantiers.json chemin/marches.json`, avec les mêmes variables que le serveur. Le second fichier, les marchés publics, est facultatif : charger l'un ne touche pas à l'autre. Un marché sans code postal est ignoré. À relancer à chaque nouvelle liste : le suivi des loueurs est gardé. Ces fichiers ne vont jamais dans ce dépôt.
- Liste de l'écran « Ventes à surveiller » : `npm run ventes -- 01,03,07,15,26,38,42,43,63,69,73,74 [ventes-passees.csv…]`, à relancer chaque semaine. Le premier argument donne les départements à surveiller. Les fichiers facultatifs sont ceux des [cessions de fonds de commerce](https://www.data.gouv.fr/) (Licence Ouverte), à ne pas mettre dans ce dépôt.
- Loueurs à démarcher : `npm run prospects -- liste.csv sites.csv`. Les fichiers se complètent par SIREN et ne vont jamais dans ce dépôt. `npm run prospects -- --cherche ara,idf` ajoute les collecteurs et récupérateurs de déchets d'une ou plusieurs régions, trouvés dans l'annuaire public des entreprises, sans ceux qui refusent le démarchage. Rien ne leur est envoyé.
- Refus du démarchage : `npm run oppositions` interroge l'API Recherche d'entreprises et écarte les sociétés qui s'opposent au démarchage. À lancer après chaque liste de chantiers, et une fois par mois. Compte environ 5 entreprises par seconde. Tant qu'une société n'est pas vérifiée, l'écran l'indique.
- Mot de passe oublié par le patron : `npm run lien -- adresse@exemple.fr`, avec les mêmes variables que le serveur.

## Relier une bascule

Dans l'écran Bascule, crée la clé, puis fais envoyer le poids par un boîtier branché sur l'indicateur, environ une fois par seconde :

```sh
curl -X POST https://adresse-de-l-appli/api/bascule \
  -H "Authorization: Bearer CLE" -H "Content-Type: application/json" \
  -d '{"kg": 14200, "stable": true}'
```

L'appli n'accepte qu'un poids stable reçu depuis moins de 10 secondes. La lecture de l'indicateur dépend de sa marque et reste à écrire avec le premier pilote.

## Fusionner une PR

Quand les tests d'une PR sont verts, Claude la relit : accès, argent, données, tests affaiblis. Il écrit son avis dans la PR. La règle est dans `.github/revue/regle.json` :

- `fusion` : `a-blanc` dit seulement ce qui aurait été fusionné, `active` fusionne pour de bon.
- `accord` : les sujets où Robin décide toujours, même si la revue ne trouve rien.
- `zones` : les fichiers qui relèvent de chaque sujet. Claude peut en ajouter pour une PR, jamais en retirer.
- `libres` : les fichiers du serveur sans risque particulier. Un fichier de `src/` qui n'est classé nulle part demande un accord.

Une PR n'est jamais fusionnée seule si elle s'appuie sur une autre PR, si elle n'est pas à jour avec `main`, si elle vient d'une copie du dépôt ou si la revue est incomplète. Une PR ne peut pas changer sa propre revue : tout est lu dans `main`.

**Mise en route :** crée l'environnement `revue` dans les réglages du dépôt, limité à la branche `main`, avec le secret `CLAUDE_CODE_OAUTH_TOKEN` donné par `claude setup-token`. Sans ce secret, rien ne se lance. Lance ensuite « Essai de la revue » dans l'onglet Actions : elle rejoue des défauts déjà corrigés (`.github/revue/cas-connus.json`) et dit si la revue les voit. Ajoutes-y chaque défaut qui passe entre les mailles. Pour tout arrêter, désactive « Revue » dans l'onglet Actions.

## Code

| Fichier | Rôle |
|---|---|
| `src/metier.js` | Règles du métier : dates, bennes disponibles, prix |
| `src/actions.js` | Toutes les actions, avec le droit demandé pour chacune |
| `src/importe.js` | Reprise d'un tableur : lecture, contrôle, écriture |
| `src/clients.js`, `public/clients.js` | Fiche client et prix négociés |
| `src/signalements.js`, `public/benne.js`, `public/etiquette.js` | Étiquette et signalement sans compte |
| `src/passages.js` | Passages à vide : preuve et facturation |
| `src/depot.js` | Répartition des départs du dépôt entre les bennes arrivées |
| `src/bilan.js`, `public/bilan.js` | Bilan des déchets et taux de valorisation |
| `src/registre.js`, `public/registre.js` | Registre des déchets, codes et colonnes |
| `src/exutoires.js`, `public/exutoires.js` | Sites de vidage et codes de traitement |
| `src/corrections.js` | Trace des corrections : ancienne valeur, auteur, date |
| `src/etat.js` | Ce que chaque personne a le droit de recevoir |
| `src/pistes.js` | Chantiers publics : chargement, zone du loueur, classement |
| `src/achat.js`, `public/calcul-achat.js` | Simulateur d'achat : mesures de l'activité, puis calcul |
| `src/cibles.js`, `public/calcul-rachat.js`, `public/fec.js` | Rachat : registres publics et points bloquants, simulation, lecture de l'export comptable |
| `src/ventes.js`, `scripts/ventes.js` | Ventes à surveiller : lecture des annonces légales, classement, suivi |
| `src/marche.js` | Place de marché : annonces, réservation, départ d'un lot |
| `src/prospects.js` | Loueurs à démarcher : chargement et classement |
| `src/kit/prospects.js` | Recherche dans l'annuaire des entreprises, copiée d'[app-kit](https://github.com/RoJLD/app-kit) : ne pas la modifier ici |
| `src/oppositions.js` | Refus du démarchage : contrôle auprès de la base officielle |
| `src/facturation.js` | Abonnements, commissions et brouillons du mois |
| `src/identite.js` | Vérification de l'identité d'un chantier |
| `public/repartir.js` | Arrêts par chauffeur et ordre du jour |
| `src/signatures.js`, `public/signature.js` | Signature sur place |
| `src/droits.js` | Profils et domaines |
| `public/reseau.js` | File d'attente sans réseau |

`npm test` lance les tests. `test/cloisons.test.js` crée deux entreprises et fait essayer chaque lecture et chaque action par chaque profil, sur ce qui est à une autre entreprise, à un autre client ou à une autre activité. Une action nouvelle y est essayée d'office. Une activité nouvelle demande d'y écrire qui peut lire et changer quoi. Ne mets jamais de donnée réelle, de clé ni de mot de passe dans ce dépôt.

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE.md) : tu peux lire, essayer, modifier et partager ce code pour tout usage non commercial. Pour t'en servir dans une activité payante ou le vendre, demande d'abord une licence commerciale en ouvrant une issue dans ce dépôt.

Le code copié dans `src/kit` est sous [licence MIT](src/kit/LICENSE). Les bibliothèques installées, les polices et les données publiques gardent leur propre licence. Les centres des communes (`data/communes.json`) viennent de geo.api.gouv.fr, sous [Licence Ouverte](https://www.etalab.gouv.fr/licence-ouverte-open-licence).
