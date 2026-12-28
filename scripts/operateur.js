// Donne un accès à la vue de la plateforme. Usage : npm run operateur -- adresse@exemple.fr "Prénom Nom"
import { randomUUID } from 'node:crypto';
import { ouvreBase } from '../src/base.js';
import { comptes, courriel, texte } from '../src/comptes.js';
import { configEnv } from '../src/serveur.js';

const config = configEnv(), db = ouvreBase(config.base);
try {
  const email = courriel(process.argv[2]), nom = texte(process.argv[3], 'le nom, après l’adresse');
  if (db.un('SELECT 1 FROM utilisateurs WHERE email=?', email)) throw new Error('Cette adresse a déjà un compte.');
  const id = randomUUID();
  db.ajoute('utilisateurs', { id, plateforme: 1, nom, email, profils: '[]', cree: Date.now() });
  console.log('À ouvrir à la suite de l’adresse de l’appli, valable 7 jours :\n' + comptes(db, config).creeLien(id));
} catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
