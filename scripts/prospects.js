// Charge des loueurs à qui proposer l'appli. Usage : npm run prospects -- liste.csv sites-lus.csv
import { readFileSync } from 'node:fs';
import { ouvreBase } from '../src/base.js';
import { chargeProspects } from '../src/prospects.js';
import { verifieOppositions } from '../src/oppositions.js';
import { configEnv } from '../src/serveur.js';

const db = ouvreBase(configEnv().base);
try {
  if (!process.argv[2]) throw new Error('Indique au moins un fichier CSV.');
  for (const f of process.argv.slice(2)) { const b = chargeProspects(db, readFileSync(f, 'utf8')); console.log(`${f} : ${b.charges} entreprises chargées, ${b.refuses} laissées de côté après un refus, ${b.opposees} opposées au démarchage, ${b.ignores} lignes ignorées.`); }
  const o = await verifieOppositions(db, { seulement: 'prospects' }); console.log(`Base officielle : ${o.verifiees} entreprises vérifiées, ${o.opposees} écartées car elles refusent le démarchage.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
