// Ajoute des loueurs à qui proposer l'appli, depuis des fichiers ou l'annuaire public des entreprises. Ne contacte personne.
// Usage : npm run prospects -- liste.csv sites-lus.csv, ou npm run prospects -- --cherche ara,idf
import { readFileSync } from 'node:fs';
import { ouvreBase } from '../src/base.js';
import { chargeProspects, chercheLoueurs } from '../src/prospects.js';
import { verifieOppositions } from '../src/oppositions.js';
import { configEnv } from '../src/serveur.js';

const db = ouvreBase(configEnv().base);
try {
  const [premier, ...suite] = process.argv.slice(2);
  if (!premier) throw new Error('Indique au moins un fichier CSV, ou --cherche et des régions.');
  if (premier === '--cherche') {
    const b = await chercheLoueurs(db, suite.join(',').split(',').filter(Boolean));
    console.log(`Annuaire : ${b.trouvees} entreprises trouvées, ${b.charges} chargées, ${b.ecartees} laissées de côté car elles refusent le démarchage.`);
    if (b.coupees.length) console.log(`L'annuaire n'a pas tout donné pour : ${b.coupees.join(', ')}.`);
  } else for (const f of [premier, ...suite]) { const b = chargeProspects(db, readFileSync(f, 'utf8')); console.log(`${f} : ${b.charges} entreprises chargées, ${b.refuses} laissées de côté après un refus, ${b.opposees} opposées au démarchage, ${b.ignores} lignes ignorées.`); }
  const o = await verifieOppositions(db, { seulement: 'prospects' }); console.log(`Base officielle : ${o.verifiees} entreprises vérifiées, ${o.opposees} écartées car elles refusent le démarchage.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
