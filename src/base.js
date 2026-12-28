import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { norme } from './lieux.js';

// Chaque entrée fait passer la base à la version suivante. On ajoute, on ne modifie jamais une entrée publiée.
const MIGRATIONS = [`
CREATE TABLE prestataires (
  id TEXT PRIMARY KEY, nom TEXT NOT NULL, reglages TEXT NOT NULL DEFAULT '{}', cree INTEGER NOT NULL
) STRICT;
CREATE TABLE clients (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), nom TEXT NOT NULL, cree INTEGER NOT NULL,
  UNIQUE (prestataire, nom)
) STRICT;
CREATE TABLE utilisateurs (
  id TEXT PRIMARY KEY, prestataire TEXT REFERENCES prestataires(id), client TEXT REFERENCES clients(id),
  -- 1 : opérateur de la plateforme, au-dessus de toutes les entreprises. Ses écrans ne sont pas encore faits.
  plateforme INTEGER NOT NULL DEFAULT 0,
  nom TEXT NOT NULL, email TEXT NOT NULL UNIQUE, mdp TEXT, profils TEXT NOT NULL, actif INTEGER NOT NULL DEFAULT 1, cree INTEGER NOT NULL,
  CHECK ((plateforme = 1) = (prestataire IS NULL)), CHECK (client IS NULL OR plateforme = 0)
) STRICT;
CREATE TABLE sessions (hash TEXT PRIMARY KEY, utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), expire INTEGER NOT NULL) STRICT;
CREATE TABLE liens (hash TEXT PRIMARY KEY, utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), expire INTEGER NOT NULL) STRICT;
CREATE TABLE bennes (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), num TEXT NOT NULL, vol INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'ok' CHECK (etat IN ('ok','controle','retiree')), cree INTEGER NOT NULL,
  UNIQUE (prestataire, num)
) STRICT;
CREATE TABLE commandes (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), client TEXT NOT NULL REFERENCES clients(id),
  auteur TEXT NOT NULL REFERENCES utilisateurs(id), ref TEXT NOT NULL, source TEXT NOT NULL,
  statut TEXT NOT NULL CHECK (statut IN ('attente','proposee','acceptee','posee','pleine','enlevee','terminee','refusee','annulee')),
  dechet TEXT NOT NULL, vol INTEGER NOT NULL, adresse TEXT NOT NULL, contactNom TEXT NOT NULL, contactTel TEXT NOT NULL, sol TEXT NOT NULL,
  jour TEXT NOT NULL, creneau INTEGER NOT NULL, jourDemande TEXT, prio INTEGER NOT NULL DEFAULT 0, echangeDe TEXT REFERENCES commandes(id),
  prix INTEGER NOT NULL, joursInclus INTEGER NOT NULL, locJour INTEGER NOT NULL, tonnesIncluses REAL NOT NULL, prixSup INTEGER NOT NULL,
  location INTEGER NOT NULL DEFAULT 0, surpoids INTEGER NOT NULL DEFAULT 0, tri INTEGER NOT NULL DEFAULT 0, prixPrioEnl INTEGER NOT NULL DEFAULT 0,
  benne TEXT REFERENCES bennes(id), route INTEGER, motif TEXT,
  poseLe INTEGER, posePar TEXT, receptionne TEXT, enlJour TEXT, enlCreneau INTEGER, enlPrio INTEGER NOT NULL DEFAULT 0,
  enleveLe INTEGER, enlevePar TEXT, plein INTEGER, vide INTEGER, net INTEGER, constate TEXT, peseLe INTEGER, pesePar TEXT,
  cree INTEGER NOT NULL
) STRICT;
CREATE INDEX commandesParPrestataire ON commandes(prestataire, statut);
-- Une benne ne peut pas être à deux endroits, même si deux chauffeurs valident en même temps.
CREATE UNIQUE INDEX uneBenneUnLieu ON commandes(benne) WHERE statut IN ('posee','pleine','enlevee');
CREATE TABLE problemes (
  id INTEGER PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), type TEXT NOT NULL, note TEXT NOT NULL,
  par TEXT NOT NULL, le INTEGER NOT NULL, regle INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE journal (
  id INTEGER PRIMARY KEY, prestataire TEXT NOT NULL, commande TEXT, par TEXT NOT NULL, quoi TEXT NOT NULL, detail TEXT NOT NULL,
  le INTEGER NOT NULL, recu INTEGER NOT NULL
) STRICT;
-- Mémoire des actions reçues : un téléphone qui renvoie la même action après une coupure ne la rejoue pas.
CREATE TABLE operations (id TEXT NOT NULL, utilisateur TEXT NOT NULL, reponse TEXT NOT NULL, le INTEGER NOT NULL, PRIMARY KEY (utilisateur, id)) STRICT;
CREATE TABLE sms (
  id INTEGER PRIMARY KEY, prestataire TEXT NOT NULL, commande TEXT NOT NULL REFERENCES commandes(id), vers TEXT NOT NULL, texte TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'attente', essais INTEGER NOT NULL DEFAULT 0, prochain INTEGER NOT NULL DEFAULT 0, erreur TEXT, cree INTEGER NOT NULL
) STRICT;
CREATE INDEX smsAEnvoyer ON sms(statut, prochain);
`, `
ALTER TABLE prestataires ADD COLUMN suspendu TEXT;
ALTER TABLE commandes ADD COLUMN pleinPar TEXT NOT NULL DEFAULT 'main';
ALTER TABLE commandes ADD COLUMN videPar TEXT NOT NULL DEFAULT 'main';
CREATE TABLE plateforme (cle TEXT PRIMARY KEY, valeur TEXT NOT NULL) STRICT;
-- Dernier poids envoyé par le boîtier de la bascule. On ne garde que l'empreinte de sa clé.
CREATE TABLE bascules (
  prestataire TEXT PRIMARY KEY REFERENCES prestataires(id), hash TEXT NOT NULL UNIQUE, kg INTEGER, stable INTEGER NOT NULL DEFAULT 0, recu INTEGER
) STRICT;
CREATE TABLE documents (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), type TEXT NOT NULL, nom TEXT NOT NULL, mime TEXT NOT NULL,
  contenu BLOB NOT NULL, expire TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente' CHECK (statut IN ('attente','valide','refuse')),
  motif TEXT, par TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX documentsParPrestataire ON documents(prestataire, type);
CREATE TABLE sorties (
  id INTEGER PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), dechet TEXT NOT NULL, kg INTEGER NOT NULL,
  vers TEXT NOT NULL, par TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
`, `
-- Une personne d'un client peut commander chez plusieurs prestataires. Pour elle, ses droits sont ici, un par prestataire.
CREATE TABLE acces (
  utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), client TEXT NOT NULL REFERENCES clients(id), prestataire TEXT NOT NULL REFERENCES prestataires(id),
  profils TEXT NOT NULL, accepte INTEGER NOT NULL, cree INTEGER NOT NULL, PRIMARY KEY (utilisateur, prestataire)
) STRICT;
INSERT INTO acces SELECT id, client, prestataire, profils, 1, cree FROM utilisateurs WHERE client IS NOT NULL AND actif=1;
ALTER TABLE sessions ADD COLUMN chez TEXT;
ALTER TABLE prestataires ADD COLUMN depot TEXT;
CREATE TABLE photos (
  id TEXT PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), moment TEXT NOT NULL, contenu BLOB NOT NULL, par TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX photosParCommande ON photos(commande);
CREATE TABLE tickets (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES prestataires(id), auteur TEXT NOT NULL REFERENCES utilisateurs(id),
  commande TEXT REFERENCES commandes(id), sujet TEXT NOT NULL, ferme INTEGER NOT NULL DEFAULT 0, cree INTEGER NOT NULL
) STRICT;
CREATE INDEX ticketsParAuteur ON tickets(auteur);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY, ticket TEXT NOT NULL REFERENCES tickets(id), plateforme INTEGER NOT NULL, par TEXT NOT NULL, texte TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX messagesParTicket ON messages(ticket);
`, `
-- Chaque acteur est une organisation indépendante, avec un ou plusieurs rôles.
ALTER TABLE prestataires RENAME TO organisations;
-- gerant : le loueur qui gère les accès d'un client, tant que ce client ne les a pas repris en main.
ALTER TABLE organisations ADD COLUMN gerant TEXT REFERENCES organisations(id);
CREATE TABLE roles (
  organisation TEXT NOT NULL REFERENCES organisations(id), role TEXT NOT NULL CHECK (role IN ('loueur','chantier','recyclerie')),
  PRIMARY KEY (organisation, role)
) STRICT;
INSERT INTO roles SELECT id, 'loueur' FROM organisations;
INSERT INTO organisations (id, nom, cree, gerant) SELECT id, nom, cree, prestataire FROM clients;
INSERT INTO roles SELECT id, 'chantier' FROM clients;
-- Chaque client garde sa propre organisation : on ne réunit pas deux clients sans l'accord du chantier. Il se relie avec un code.
-- La fiche d'un client chez un loueur. Deux loueurs ont chacun leur fiche, vers la même organisation.
CREATE TABLE clients2 (
  id TEXT PRIMARY KEY, prestataire TEXT NOT NULL REFERENCES organisations(id), organisation TEXT NOT NULL REFERENCES organisations(id),
  nom TEXT NOT NULL, cree INTEGER NOT NULL, UNIQUE (prestataire, nom), UNIQUE (prestataire, organisation)
) STRICT;
INSERT INTO clients2 SELECT id, prestataire, id, nom, cree FROM clients;
DROP TABLE clients;
ALTER TABLE clients2 RENAME TO clients;
CREATE INDEX clientsParOrganisation ON clients(organisation);
CREATE TABLE utilisateurs2 (
  id TEXT PRIMARY KEY, organisation TEXT, role TEXT,
  -- 1 : opérateur de la plateforme, au-dessus de toutes les organisations.
  plateforme INTEGER NOT NULL DEFAULT 0,
  nom TEXT NOT NULL, email TEXT NOT NULL UNIQUE, mdp TEXT, profils TEXT NOT NULL, actif INTEGER NOT NULL DEFAULT 1, cree INTEGER NOT NULL,
  CHECK ((plateforme = 1) = (organisation IS NULL)), CHECK ((organisation IS NULL) = (role IS NULL)),
  FOREIGN KEY (organisation, role) REFERENCES roles(organisation, role)
) STRICT;
INSERT INTO utilisateurs2 SELECT id, coalesce(client, prestataire), CASE WHEN plateforme = 1 THEN NULL WHEN client IS NULL THEN 'loueur' ELSE 'chantier' END,
  plateforme, nom, email, mdp, coalesce((SELECT a.profils FROM acces a WHERE a.utilisateur=utilisateurs.id AND a.client=utilisateurs.client), profils), actif, cree FROM utilisateurs;
DROP TABLE acces;
ALTER TABLE sessions DROP COLUMN chez;
DROP TABLE utilisateurs;
ALTER TABLE utilisateurs2 RENAME TO utilisateurs;
CREATE INDEX utilisateursParOrganisation ON utilisateurs(organisation);
CREATE INDEX commandesParClient ON commandes(client);
-- Une demande au support vient de l'organisation de son auteur.
ALTER TABLE tickets RENAME COLUMN prestataire TO organisation;
UPDATE tickets SET organisation=(SELECT organisation FROM utilisateurs WHERE id=tickets.auteur);
ALTER TABLE journal RENAME COLUMN prestataire TO organisation;
-- Code qu'un chantier donne à un autre loueur pour se relier à lui.
CREATE TABLE codes (hash TEXT PRIMARY KEY, organisation TEXT NOT NULL UNIQUE REFERENCES organisations(id), expire INTEGER NOT NULL) STRICT;
`, `
-- Deux loueurs qui se font confiance. Une ligne dans chaque sens.
CREATE TABLE confreres (
  loueur TEXT NOT NULL REFERENCES organisations(id), confrere TEXT NOT NULL REFERENCES organisations(id), cree INTEGER NOT NULL,
  PRIMARY KEY (loueur, confrere), CHECK (loueur <> confrere)
) STRICT;
-- Le loueur qui fait le travail, s'il n'est pas celui du client. Le client et ses prix restent à prestataire.
ALTER TABLE commandes ADD COLUMN confieA TEXT REFERENCES organisations(id);
CREATE INDEX commandesConfiees ON commandes(confieA) WHERE confieA IS NOT NULL;
-- « Besoin de… » : une commande proposée aux confrères. prix : ce que le confrère reçoit, HT. taux : commission en %, NULL si elle n'est pas fixée.
CREATE TABLE besoins (
  id TEXT PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), zone TEXT NOT NULL, prix INTEGER NOT NULL, taux REAL,
  statut TEXT NOT NULL DEFAULT 'ouvert' CHECK (statut IN ('ouvert','pris','retire','rendu')), par TEXT REFERENCES organisations(id), cree INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX unBesoinParCommande ON besoins(commande) WHERE statut IN ('ouvert','pris');
`, `
-- Position d'une adresse, cherchée une fois. lat NULL : introuvable.
CREATE TABLE adresses (adresse TEXT PRIMARY KEY, lat REAL, lon REAL) STRICT;
-- Journal des positions : on ajoute, on ne réécrit pas. objet 'benne' : ref est la benne. objet 'suivi' : ref est la tournée suivie d'un chauffeur.
-- commande : le chantier où la benne est posée à ce moment, vide pendant un transport.
CREATE TABLE positions (
  id INTEGER PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), objet TEXT NOT NULL CHECK (objet IN ('benne','suivi')), ref TEXT NOT NULL,
  commande TEXT REFERENCES commandes(id), source TEXT NOT NULL CHECK (source IN ('traceur','pose','telephone')),
  lat REAL NOT NULL, lon REAL NOT NULL, precis INTEGER, le INTEGER NOT NULL, recu INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX positionsParObjet ON positions(objet, ref, le, source);
CREATE INDEX positionsParDate ON positions(le);
CREATE TABLE traceurs (
  loueur TEXT NOT NULL REFERENCES organisations(id), ref TEXT NOT NULL, benne TEXT NOT NULL UNIQUE REFERENCES bennes(id),
  depuis INTEGER NOT NULL, vu INTEGER, pile INTEGER, PRIMARY KEY (loueur, ref)
) STRICT;
CREATE TABLE clesTraceurs (loueur TEXT PRIMARY KEY REFERENCES organisations(id), hash TEXT NOT NULL UNIQUE) STRICT;
-- Le chauffeur partage sa position du début à la fin de sa tournée, jamais en dehors.
CREATE TABLE suivis (
  id TEXT PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), debut INTEGER NOT NULL, fin INTEGER
) STRICT;
CREATE INDEX suivisOuverts ON suivis(loueur) WHERE fin IS NULL;
-- Endroit où la benne doit rester. Vide : l'adresse du chantier, ou du dépôt.
ALTER TABLE bennes ADD COLUMN ancre TEXT;
ALTER TABLE commandes ADD COLUMN routePar TEXT;
`, `
-- Chantiers à démarcher, tirés des permis publics. La même liste pour tous les loueurs.
CREATE TABLE chantiers (
  ref TEXT PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('demolition','locaux','logements')), siren TEXT NOT NULL, nom TEXT NOT NULL,
  adresse TEXT NOT NULL, cp TEXT NOT NULL, ville TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
  accorde TEXT NOT NULL, commence TEXT, taille REAL, maj INTEGER NOT NULL
) STRICT;
CREATE INDEX chantiersParLieu ON chantiers(lat, lon);
-- Ce qui suit appartient à un seul loueur.
CREATE TABLE zones (loueur TEXT PRIMARY KEY REFERENCES organisations(id), rayon INTEGER NOT NULL, types TEXT NOT NULL) STRICT;
CREATE TABLE pistes (
  loueur TEXT NOT NULL REFERENCES organisations(id), chantier TEXT NOT NULL REFERENCES chantiers(ref),
  statut TEXT NOT NULL CHECK (statut IN ('contactee','sans_interet')), note TEXT NOT NULL DEFAULT '', le INTEGER NOT NULL, PRIMARY KEY (loueur, chantier)
) STRICT;
CREATE INDEX pistesParChantier ON pistes(chantier);
-- Liste d'opposition : une entreprise qui refuse n'est plus proposée à ce loueur, quel que soit le chantier.
CREATE TABLE refus (loueur TEXT NOT NULL REFERENCES organisations(id), siren TEXT NOT NULL, nom TEXT NOT NULL, le INTEGER NOT NULL, PRIMARY KEY (loueur, siren)) STRICT;
`, `
-- Les camions d'un loueur, et celui que chaque chauffeur conduit un jour donné.
CREATE TABLE camions (
  id TEXT PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), nom TEXT NOT NULL, plaque TEXT NOT NULL DEFAULT '',
  etat TEXT NOT NULL DEFAULT 'ok' CHECK (etat IN ('ok','retire')), cree INTEGER NOT NULL, UNIQUE (loueur, nom)
) STRICT;
CREATE TABLE conduites (
  utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), jour TEXT NOT NULL, camion TEXT NOT NULL REFERENCES camions(id), PRIMARY KEY (utilisateur, jour)
) STRICT;
ALTER TABLE suivis ADD COLUMN camion TEXT REFERENCES camions(id);
-- Les arrêts faits. Ils restent quand le trajet détaillé est effacé. utilisateur est vide pour les arrêts d'avant cette table.
CREATE TABLE passages (
  id INTEGER PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), commande TEXT NOT NULL REFERENCES commandes(id), benne TEXT NOT NULL REFERENCES bennes(id),
  type TEXT NOT NULL CHECK (type IN ('pose','enlevement')), camion TEXT REFERENCES camions(id), utilisateur TEXT REFERENCES utilisateurs(id), par TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
INSERT INTO passages (loueur, commande, benne, type, par, le) SELECT coalesce(confieA, prestataire), id, benne, 'pose', coalesce(posePar, ''), poseLe FROM commandes WHERE benne IS NOT NULL AND poseLe IS NOT NULL;
INSERT INTO passages (loueur, commande, benne, type, par, le) SELECT coalesce(confieA, prestataire), id, benne, 'enlevement', coalesce(enlevePar, ''), enleveLe FROM commandes WHERE benne IS NOT NULL AND enleveLe IS NOT NULL;
CREATE INDEX passagesParCamion ON passages(camion, le);
CREATE INDEX passagesParBenne ON passages(benne, le);
CREATE INDEX commandesParBenne ON commandes(benne);
-- Qui a ouvert le trajet d'un chauffeur. Lui seul peut lire cette liste.
CREATE TABLE consultations (
  id INTEGER PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), chauffeur TEXT NOT NULL REFERENCES utilisateurs(id), par TEXT NOT NULL, jour TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX consultationsParChauffeur ON consultations(chauffeur);
-- La benne ou le camion dont parle une ligne du journal, quand ce n'est pas une commande.
ALTER TABLE journal ADD COLUMN objet TEXT;
UPDATE journal SET objet=(SELECT b.id FROM bennes b WHERE b.prestataire=journal.organisation AND (b.num=journal.detail OR (journal.quoi='Traceur posé' AND journal.detail LIKE b.num || ', %')))
  WHERE commande IS NULL AND quoi IN ('Benne retirée','Benne contrôlée','Traceur posé','Traceur retiré','Nouvel emplacement accepté');
CREATE INDEX journalParObjet ON journal(objet) WHERE objet IS NOT NULL;
CREATE INDEX journalParCommande ON journal(commande) WHERE commande IS NOT NULL;
-- Date où une commande s'est terminée, a été refusée ou annulée : elle passe ensuite aux archives.
ALTER TABLE commandes ADD COLUMN closLe INTEGER;
UPDATE commandes SET closLe=coalesce(peseLe, cree) WHERE statut IN ('terminee','refusee','annulee');
CREATE INDEX commandesCloses ON commandes(closLe) WHERE closLe IS NOT NULL;
`, `
-- Loueurs à qui proposer l'appli : vus de la plateforme seulement. faits : ce que disent les listes publiques et leur site.
CREATE TABLE prospects (
  siren TEXT PRIMARY KEY, nom TEXT NOT NULL, cp TEXT NOT NULL, ville TEXT NOT NULL, faits TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'contacter' CHECK (statut IN ('contacter','contactee','sans_interet')), note TEXT NOT NULL DEFAULT '', le INTEGER, maj INTEGER NOT NULL
) STRICT;
-- Liste d'opposition : on ne garde que de quoi reconnaître l'entreprise.
CREATE TABLE prospectsRefus (siren TEXT PRIMARY KEY, nom TEXT NOT NULL, le INTEGER NOT NULL) STRICT;
-- Ce que dit la base officielle : 1, l'entreprise refuse d'être démarchée. NULL : pas de réponse.
CREATE TABLE oppositions (siren TEXT PRIMARY KEY, oppose INTEGER CHECK (oppose IN (0,1)), verifie INTEGER NOT NULL) STRICT;
`, `
-- Exploitations que ce loueur songe à racheter. fiche : registres publics. prive : chiffres du vendeur et hypothèses, jamais montrés à un autre.
CREATE TABLE cibles (
  id TEXT PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), siren TEXT NOT NULL, nom TEXT NOT NULL,
  fiche TEXT NOT NULL, prive TEXT NOT NULL DEFAULT '{}', cree INTEGER NOT NULL, UNIQUE (loueur, siren)
) STRICT;
`, `
-- Exploitations qui peuvent changer de mains. loueur vide : annonce légale, vue de tous. Sinon : ajoutée par ce loueur, vue de lui seul.
CREATE TABLE annonces (
  ref TEXT PRIMARY KEY, loueur TEXT REFERENCES organisations(id), sorte TEXT NOT NULL CHECK (sorte IN ('redressement','liquidation','vente')), siren TEXT, nom TEXT NOT NULL, activite TEXT NOT NULL,
  ville TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, publie TEXT NOT NULL, jugement TEXT, tribunal TEXT NOT NULL, prix REAL, url TEXT, maj INTEGER NOT NULL
) STRICT;
CREATE INDEX annoncesParSiren ON annonces(siren);
CREATE TABLE suiviVentes (
  loueur TEXT NOT NULL REFERENCES organisations(id), annonce TEXT NOT NULL REFERENCES annonces(ref),
  statut TEXT NOT NULL CHECK (statut IN ('suivie','ecartee')), note TEXT NOT NULL DEFAULT '', le INTEGER NOT NULL, PRIMARY KEY (loueur, annonce)
) STRICT;
CREATE INDEX suiviParAnnonce ON suiviVentes(annonce);
-- Prix publiés de ventes passées du même métier, sans le nom de l'entreprise.
CREATE TABLE cessions (ref TEXT PRIMARY KEY, publie TEXT NOT NULL, activite TEXT NOT NULL, ville TEXT NOT NULL, departement TEXT NOT NULL, prix REAL NOT NULL, url TEXT) STRICT;
`, `
-- SIREN d'une entreprise dont la plateforme a vérifié l'identité. Un seul compte vérifié par entreprise.
ALTER TABLE organisations ADD COLUMN siren TEXT;
ALTER TABLE organisations ADD COLUMN verifieLe INTEGER;
CREATE UNIQUE INDEX uneEntrepriseVerifiee ON organisations(siren) WHERE verifieLe IS NOT NULL;
-- Demandes en cours, une par personne. hash : empreinte du code dicté à l'entreprise. contact : comment la plateforme l'a jointe.
CREATE TABLE verifications (
  utilisateur TEXT PRIMARY KEY REFERENCES utilisateurs(id), organisation TEXT NOT NULL REFERENCES organisations(id), siren TEXT NOT NULL,
  statut TEXT NOT NULL DEFAULT 'attente' CHECK (statut IN ('attente','code','refuse')), hash TEXT, expire INTEGER, contact TEXT, motif TEXT, le INTEGER NOT NULL
) STRICT;
`, `
-- File d'attente : la commande attend une benne entre jour et fileMax, le dernier jour accepté par le client. Vide : elle a une date précise.
ALTER TABLE commandes ADD COLUMN fileMax TEXT;
CREATE INDEX commandesEnFile ON commandes(prestataire) WHERE fileMax IS NOT NULL;
`, `
-- Ce que la plateforme facturerait à un loueur. Des brouillons sans numéro : aucune facture n'est émise ici.
-- facturation : nom légal, SIREN, adresse du siège et numéro de TVA, tapés par ce loueur.
ALTER TABLE organisations ADD COLUMN facturation TEXT;
-- depuis et fin : des mois entiers, « 2026-12 ». Sans abonnement, rien n'est compté.
CREATE TABLE abonnements (id INTEGER PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), depuis TEXT NOT NULL, fin TEXT) STRICT;
CREATE INDEX abonnementsParLoueur ON abonnements(loueur);
CREATE TABLE moisPrepares (mois TEXT PRIMARY KEY, par TEXT NOT NULL, le INTEGER NOT NULL) STRICT;
-- Une commission n'est comptée qu'une fois, quel que soit le mois.
CREATE TABLE lignes (
  id INTEGER PRIMARY KEY, mois TEXT NOT NULL REFERENCES moisPrepares(mois), loueur TEXT NOT NULL REFERENCES organisations(id),
  besoin TEXT UNIQUE REFERENCES besoins(id), quoi TEXT NOT NULL, centimes INTEGER NOT NULL
) STRICT;
CREATE INDEX lignesParLoueur ON lignes(loueur, mois);
`, `
-- Signature sur l'écran du chauffeur. traits : les tracés, en JSON. On ajoute, on ne modifie pas : une pose annulée puis refaite en a deux.
CREATE TABLE signatures (
  id INTEGER PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), benne TEXT NOT NULL REFERENCES bennes(id), moment TEXT NOT NULL CHECK (moment IN ('Pose','Enlèvement')),
  nom TEXT NOT NULL, traits TEXT NOT NULL, par TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX signaturesParCommande ON signatures(commande);
`, `
-- Chaque correction d'une commande, d'une pose ou d'une pesée. On ajoute, on ne modifie ni n'efface jamais.
CREATE TABLE corrections (
  id INTEGER PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), organisation TEXT NOT NULL REFERENCES organisations(id), utilisateur TEXT NOT NULL REFERENCES utilisateurs(id),
  par TEXT NOT NULL, champ TEXT NOT NULL, avant TEXT NOT NULL, apres TEXT NOT NULL, le INTEGER NOT NULL
) STRICT;
CREATE INDEX correctionsParCommande ON corrections(commande);
CREATE TRIGGER correctionsFigees BEFORE UPDATE ON corrections BEGIN SELECT raise(ABORT, 'Une correction ne se modifie pas.'); END;
CREATE TRIGGER correctionsGardees BEFORE DELETE ON corrections BEGIN SELECT raise(ABORT, 'Une correction ne s''efface pas.'); END;
`, `
-- La fiche d'un client chez son loueur, en JSON. facturation : raison, siret, siren, adresse, tva, email, contact, tel, delai (jours).
-- tarifs : seulement les prix négociés, le reste suit la grille du loueur. Ni le chef de chantier ni un confrère ne les lisent.
ALTER TABLE clients ADD COLUMN facturation TEXT NOT NULL DEFAULT '{}';
ALTER TABLE clients ADD COLUMN tarifs TEXT NOT NULL DEFAULT '{}';
`, `
`, `
-- Le chauffeur prévu pour le prochain arrêt de la commande, la pose puis l'enlèvement, et sa place dans la journée.
ALTER TABLE commandes ADD COLUMN chauffeur TEXT REFERENCES utilisateurs(id);
ALTER TABLE commandes ADD COLUMN rang INTEGER;
`, `
-- Étape vide, gardée pour ne pas décaler les suivantes.
`, `
-- Au-delà de tonnes, le confrère reçoit prixSup par tonne. tonnes NULL : prix ferme. surpoids : ce que la pesée ajoute, HT.
ALTER TABLE besoins ADD COLUMN tonnes REAL;
ALTER TABLE besoins ADD COLUMN prixSup INTEGER;
ALTER TABLE besoins ADD COLUMN surpoids INTEGER NOT NULL DEFAULT 0;
-- Un échange se fait au même passage : la benne vide est proposée au seul confrère qui reprend la pleine.
ALTER TABLE besoins ADD COLUMN pour TEXT REFERENCES organisations(id);
`, `
-- Place de marché. sens 'offre' : l'auteur remet l'objet. sens 'recherche' : il le reçoit. prix : ce que paie celui qui reçoit, en euros HT, pour tout le lot.
-- Un prix négatif veut dire que celui qui remet paie. details : ce qui décrit une benne ou un camion, en JSON.
CREATE TABLE lots (
  id TEXT PRIMARY KEY, organisation TEXT NOT NULL REFERENCES organisations(id), auteur TEXT NOT NULL REFERENCES utilisateurs(id),
  sens TEXT NOT NULL CHECK (sens IN ('offre','recherche')), objet TEXT NOT NULL CHECK (objet IN ('matiere','benne','camion')),
  dechet TEXT, kg INTEGER, regime TEXT CHECK (regime IN ('inconnu','dechet','produit')), details TEXT NOT NULL DEFAULT '{}',
  ville TEXT NOT NULL, note TEXT NOT NULL, tel TEXT NOT NULL, prix INTEGER NOT NULL, portee TEXT NOT NULL CHECK (portee IN ('tous','confreres')),
  statut TEXT NOT NULL DEFAULT 'ouvert' CHECK (statut IN ('ouvert','reserve','conclu','retire')), motif TEXT,
  preneur TEXT REFERENCES organisations(id), preneurPar TEXT REFERENCES utilisateurs(id), preneurTel TEXT, reserveLe INTEGER, concluLe INTEGER, kgReel INTEGER, cree INTEGER NOT NULL,
  CHECK ((objet='matiere') = (dechet IS NOT NULL AND kg IS NOT NULL)), CHECK ((statut IN ('reserve','conclu')) = (preneur IS NOT NULL)), CHECK (preneur IS NULL OR preneur<>organisation)
) STRICT;
CREATE INDEX lotsOuverts ON lots(cree) WHERE statut='ouvert';
CREATE INDEX lotsParOrganisation ON lots(organisation);
CREATE INDEX lotsParPreneur ON lots(preneur) WHERE preneur IS NOT NULL;
`, `
-- Une photo par annonce, réduite sur l'appareil.
CREATE TABLE photosLots (lot TEXT PRIMARY KEY REFERENCES lots(id), contenu BLOB NOT NULL, le INTEGER NOT NULL) STRICT;
`, `
-- Les sites où ce loueur vide ses bennes. traitements, en JSON : par déchet, le code de traitement et le traitement final. On retire un site, on ne l'efface pas.
CREATE TABLE exutoires (
  id TEXT PRIMARY KEY, loueur TEXT NOT NULL REFERENCES organisations(id), nom TEXT NOT NULL, siret TEXT NOT NULL DEFAULT '', adresse TEXT NOT NULL,
  traitements TEXT NOT NULL DEFAULT '{}', etat TEXT NOT NULL DEFAULT 'ok' CHECK (etat IN ('ok','retire')), cree INTEGER NOT NULL
) STRICT;
CREATE INDEX exutoiresParLoueur ON exutoires(loueur);
-- exutoire vide : la benne est vidée au dépôt et sa matière entre en stock. ticket : le numéro du bon de pesée du site.
ALTER TABLE commandes ADD COLUMN exutoire TEXT REFERENCES exutoires(id);
ALTER TABLE commandes ADD COLUMN ticket TEXT;
ALTER TABLE commandes ADD COLUMN traitement TEXT;
ALTER TABLE commandes ADD COLUMN traitementFinal TEXT;
ALTER TABLE sorties ADD COLUMN exutoire TEXT REFERENCES exutoires(id);
ALTER TABLE sorties ADD COLUMN ticket TEXT;
ALTER TABLE sorties ADD COLUMN traitement TEXT;
ALTER TABLE sorties ADD COLUMN traitementFinal TEXT;
ALTER TABLE sorties ADD COLUMN camion TEXT REFERENCES camions(id);
`, `
-- Ce que le registre des déchets dit du loueur, en JSON : raison, siret, adresse, recepisse, traitement au dépôt.
ALTER TABLE organisations ADD COLUMN registre TEXT NOT NULL DEFAULT '{}';
`, `
-- Le tarif propre à un loueur, à partir d'un mois. general : la grille de la plateforme. convenu : prix, en euros HT par mois, sans compter camions ni bennes.
CREATE TABLE tarifsLoueur (
  loueur TEXT NOT NULL REFERENCES organisations(id), depuis TEXT NOT NULL, par TEXT NOT NULL CHECK (par IN ('general','camion','benne','convenu')), prix INTEGER,
  PRIMARY KEY (loueur, depuis), CHECK ((par='convenu') = (prix IS NOT NULL))
) STRICT;
`, `
`, `
-- La vente d'où vient une sortie, pour connaître le statut de la matière. Les ventes déjà conclues se retrouvent par leur vendeur, leur poids et leur heure.
ALTER TABLE sorties ADD COLUMN lot TEXT REFERENCES lots(id);
UPDATE sorties SET lot=(SELECT l.id FROM lots l WHERE l.objet='matiere' AND l.statut='conclu' AND l.dechet=sorties.dechet AND l.kgReel=sorties.kg AND l.concluLe=sorties.le
  AND CASE l.sens WHEN 'offre' THEN l.organisation ELSE l.preneur END=sorties.prestataire);
`, `
-- Le code secret de l'étiquette collée sur la benne : lui seul permet de la signaler pleine sans compte. jetonLe : quand il a été refait. commande vide : la benne n'était sur aucun chantier.
ALTER TABLE bennes ADD COLUMN jeton TEXT;
ALTER TABLE bennes ADD COLUMN jetonLe INTEGER NOT NULL DEFAULT 0;
UPDATE bennes SET jeton=lower(hex(randomblob(12)));
CREATE UNIQUE INDEX bennesParJeton ON bennes(jeton);
CREATE TRIGGER bennesJeton AFTER INSERT ON bennes WHEN NEW.jeton IS NULL BEGIN UPDATE bennes SET jeton=lower(hex(randomblob(12))) WHERE id=NEW.id; END;
CREATE TABLE signalements (
  id INTEGER PRIMARY KEY, benne TEXT NOT NULL REFERENCES bennes(id), commande TEXT REFERENCES commandes(id), nom TEXT NOT NULL, note TEXT NOT NULL, le INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'ouvert' CHECK (etat IN ('ouvert','vu','ecarte')), par TEXT, faitLe INTEGER
) STRICT;
CREATE INDEX signalementsParBenne ON signalements(benne, le);
CREATE INDEX signalementsParCommande ON signalements(commande) WHERE etat='ouvert';
`, `
-- Un camion venu pour rien. photo : la preuve, choisie par le téléphone, qui peut arriver après. metres : distance au chantier, si le chauffeur partageait sa position.
CREATE TABLE passagesVides (
  id INTEGER PRIMARY KEY, commande TEXT NOT NULL REFERENCES commandes(id), type TEXT NOT NULL, note TEXT NOT NULL, photo TEXT NOT NULL UNIQUE, metres INTEGER,
  utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), par TEXT NOT NULL, le INTEGER NOT NULL, recu INTEGER NOT NULL,
  etat TEXT NOT NULL DEFAULT 'declare' CHECK (etat IN ('declare','facture','offert')), montant INTEGER, decidePar TEXT, decideLe INTEGER, CHECK ((etat='facture') = (montant IS NOT NULL))
) STRICT;
CREATE INDEX passagesVidesParCommande ON passagesVides(commande);
-- fraisVide : le tarif connu quand la commande a été passée. Vide pour les commandes d'avant. prixVide : la somme facturée.
ALTER TABLE commandes ADD COLUMN fraisVide INTEGER;
ALTER TABLE commandes ADD COLUMN prixVide INTEGER NOT NULL DEFAULT 0;
`, `
-- Fin de la relation entre un client et un loueur. La fiche et ses commandes restent. finPar : le rôle de celui qui l'a décidée, seul à pouvoir revenir dessus sans code.
ALTER TABLE clients ADD COLUMN finLe INTEGER;
ALTER TABLE clients ADD COLUMN finPar TEXT CHECK (finPar IN ('loueur','chantier'));
`, `
-- Une personne peut tenir plusieurs rôles dans son organisation. Son premier rôle reste dans utilisateurs, les autres sont ici.
CREATE TABLE casquettes (
  utilisateur TEXT NOT NULL REFERENCES utilisateurs(id), role TEXT NOT NULL CHECK (role IN ('loueur','chantier','recyclerie')), profils TEXT NOT NULL, PRIMARY KEY (utilisateur, role)
) STRICT;
-- Le rôle choisi sur cet appareil. Vide : le premier.
ALTER TABLE sessions ADD COLUMN role TEXT;
`, `
-- Les marchés publics attribués, à côté des permis. objet et mois ne servent qu'à eux. Qui suivait tous les permis voit aussi les marchés.
CREATE TABLE chantiers2 (
  ref TEXT PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('demolition','locaux','logements','marcheDemolition','marcheGrosOeuvre')), siren TEXT NOT NULL, nom TEXT NOT NULL,
  adresse TEXT NOT NULL, cp TEXT NOT NULL, ville TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL,
  accorde TEXT NOT NULL, commence TEXT, taille REAL, maj INTEGER NOT NULL, objet TEXT, mois INTEGER
) STRICT;
INSERT INTO chantiers2 SELECT *, NULL, NULL FROM chantiers;
DROP TABLE chantiers;
ALTER TABLE chantiers2 RENAME TO chantiers;
CREATE INDEX chantiersParLieu ON chantiers(lat, lon);
UPDATE zones SET types='["demolition","locaux","logements","marcheDemolition","marcheGrosOeuvre"]' WHERE types='["demolition","locaux","logements"]';
`];

/** jusqua : version à atteindre, pour tester le passage d'une ancienne base à la nouvelle. */
export function ouvreBase(chemin, jusqua = MIGRATIONS.length) {
  if (chemin !== ':memory:') mkdirSync(dirname(chemin), { recursive: true });
  const db = new DatabaseSync(chemin);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000;');
  db.function('norme', { deterministic: true }, norme);
  const cache = new Map();
  const req = sql => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const base = {
    un: (sql, ...p) => req(sql).get(...p),
    tous: (sql, ...p) => req(sql).all(...p),
    fait: (sql, ...p) => req(sql).run(...p),
    ajoute(table, o) {
      const k = Object.keys(o);
      return req(`INSERT INTO ${table} (${k.join(',')}) VALUES (${k.map(() => '?').join(',')})`).run(...Object.values(o));
    },
    change(table, id, o) {
      const k = Object.keys(o);
      return req(`UPDATE ${table} SET ${k.map(x => x + '=?').join(',')} WHERE id=?`).run(...Object.values(o), id);
    },
    transaction(f) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    /** Copie complète et cohérente, même pendant que l'appli tourne. */
    copie: chemin => db.prepare('VACUUM INTO ?').run(chemin),
    ferme: () => db.close(),
  };
  for (let v = db.prepare('PRAGMA user_version').get().user_version; v < jusqua; v++)
    base.transaction(() => {
      db.exec(MIGRATIONS[v]); db.exec(`PRAGMA user_version=${v + 1}`);
      if (db.prepare('PRAGMA foreign_key_check').all().length) throw new Error(`Migration ${v + 1} : des liens entre tables sont cassés, la base reste comme avant.`);
    });
  // Coupé pendant les migrations, qui reconstruisent des tables, puis vérifié à chaque écriture.
  db.exec('PRAGMA foreign_keys=ON');
  return base;
}
