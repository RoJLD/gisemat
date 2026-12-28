// Écarte les entreprises qui refusent le démarchage dans la base officielle. À lancer après chaque chargement. Usage : npm run oppositions
import { ouvreBase } from '../src/base.js';
import { verifieOppositions } from '../src/oppositions.js';
import { configEnv } from '../src/serveur.js';

const db = ouvreBase(configEnv().base);
try { const b = await verifieOppositions(db, { dit: console.log }); console.log(`${b.verifiees} entreprises vérifiées : ${b.opposees} refusent le démarchage et sont écartées, ${b.inconnues} sans réponse.`); }
catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
