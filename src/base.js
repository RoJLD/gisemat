import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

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
`];

export function ouvreBase(chemin) {
  if (chemin !== ':memory:') mkdirSync(dirname(chemin), { recursive: true });
  const db = new DatabaseSync(chemin);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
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
  for (let v = db.prepare('PRAGMA user_version').get().user_version; v < MIGRATIONS.length; v++)
    base.transaction(() => { db.exec(MIGRATIONS[v]); db.exec(`PRAGMA user_version=${v + 1}`); });
  return base;
}
