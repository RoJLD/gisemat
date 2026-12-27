// Dépannage : crée un lien pour choisir un nouveau mot de passe. Usage : npm run lien -- adresse@exemple.fr
import { ouvreBase } from '../src/base.js';
import { comptes } from '../src/comptes.js';
import { configEnv } from '../src/serveur.js';

const config = configEnv(), db = ouvreBase(config.base), email = String(process.argv[2] ?? '').trim().toLowerCase();
const u = db.un('SELECT id FROM utilisateurs WHERE email=? AND actif=1', email);
if (!u) { console.error('Aucun compte actif avec cette adresse.'); process.exitCode = 1; }
else console.log('À ouvrir à la suite de l’adresse de l’appli, valable 7 jours :\n' + comptes(db, config).creeLien(u.id));
db.ferme();
