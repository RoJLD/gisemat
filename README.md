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

Le scan demande `localhost` ou une adresse en `https` : sur un téléphone, il faut donc une version en ligne.

## Changer le nom

Le nom est dans `src/marque.js`, les logos et icônes dans `public/`.

## Ce que fait le MVP

- **Organisations :** loueur de bennes, entreprise de chantier, recyclerie ou acheteur de matière. Chacune a son compte et ses profils. Un chantier peut travailler avec plusieurs loueurs, qui ne se voient pas entre eux.
- **Comptes :** chaque personne reçoit un lien, à usage unique, pour choisir son mot de passe.
- **Droits :** les profils s'additionnent, et le serveur vérifie chaque action. Le chef de chantier voit ses propres commandes, sans les prix. Le siège voit celles de toute son entreprise, avec les prix.
- **Accès d'un client :** le loueur les gère tant que ce client n'a que lui. Dès que le client crée un code pour un autre loueur, il les gère seul.
- **Confrères :** un loueur propose une commande aux confrères qu'il a choisis. Le premier qui accepte la prend, sans connaître avant le nom, l'adresse ni le téléphone. Le client et ses prix restent au premier loueur. La commission se règle avec `COMMISSION_CONFRERES` : elle est calculée, pas encore facturée.
- **Commandes :** dates limitées par les bennes et les camions, passage prioritaire payant, échange plein contre vide, acceptation automatique des cas simples.
- **Tournée :** scan des étiquettes, départ, pose, enlèvement et problèmes. Sans réseau, les actions attendent sur le téléphone et repartent dans l'ordre, sans doublon.
- **Bascule :** poids saisis à la main, bon créé automatiquement, surpoids et mauvais tri calculés.
- **SMS au chantier :** notés dans l'appli par défaut, envoyés pour de vrai avec une clé Brevo.

Pas encore fait : rôle ajouté à une organisation déjà inscrite, fin d'un lien entre un client et un loueur, carte, supplément de poids entre confrères, vente de matière, factures, paiement, bascule connectée, photos, vue de l'opérateur de la plateforme. Les jours fériés ne sont pas pris en compte. Tous les tarifs de départ sont des exemples.

## Mettre en ligne

Copie `.env.example` en `.env`, puis lance `node --env-file=.env src/serveur.js`, ou utilise le `Dockerfile` avec un volume sur `/donnees`.

- Mets `PRODUCTION=1` et place l'appli derrière un proxy `https` qui transmet l'en-tête `Host` d'origine.
- Choisis un `CODE_INSCRIPTION`. Sans lui, personne ne peut créer d'entreprise en production.
- Lance un seul serveur à la fois : la base est un fichier SQLite. Sauvegarde-la avec `sqlite3 uberwaste.db ".backup copie.db"`.
- Mot de passe oublié par le patron : `npm run lien -- adresse@exemple.fr`, avec les mêmes variables que le serveur.

## Code

| Fichier | Rôle |
|---|---|
| `src/metier.js` | Règles du métier : dates, bennes disponibles, prix |
| `src/actions.js` | Toutes les actions, avec le droit demandé pour chacune |
| `src/etat.js` | Ce que chaque personne a le droit de recevoir |
| `src/droits.js` | Profils et domaines |
| `public/reseau.js` | File d'attente sans réseau |

`npm test` lance les tests. Ne mets jamais de donnée réelle, de clé ni de mot de passe dans ce dépôt.

Tous droits réservés : le code est visible, mais aucune licence de réutilisation n'est accordée.
