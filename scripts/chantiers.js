// Charge les listes publiques, permis et marchés attribués, dans l'appli. Usage : npm run chantiers -- chemin/chantiers.json [chemin/marches.json]
import { readFileSync } from 'node:fs';
import { ouvreBase } from '../src/base.js';
import { chargeChantiers } from '../src/pistes.js';
import { configEnv } from '../src/serveur.js';

const db = ouvreBase(configEnv().base);
try {
  const { charges, ignores } = chargeChantiers(db, (process.argv.length > 2 ? process.argv.slice(2) : ['']).flatMap(f => JSON.parse(readFileSync(f, 'utf8')).records));
  console.log(`${charges} chantiers chargés, ${ignores} lignes ignorées. Lance maintenant « npm run oppositions » pour écarter les entreprises qui refusent le démarchage.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
