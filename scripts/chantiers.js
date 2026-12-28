// Charge la liste publique des chantiers dans l'appli. Usage : npm run chantiers -- chemin/chantiers.json
import { readFileSync } from 'node:fs';
import { ouvreBase } from '../src/base.js';
import { chargeChantiers } from '../src/pistes.js';
import { configEnv } from '../src/serveur.js';

const db = ouvreBase(configEnv().base);
try {
  const { charges, ignores } = chargeChantiers(db, JSON.parse(readFileSync(process.argv[2] ?? '', 'utf8')).records);
  console.log(`${charges} chantiers chargés, ${ignores} lignes ignorées. Lance maintenant « npm run oppositions » pour écarter les entreprises qui refusent le démarchage.`);
} catch (e) { console.error(e.message); process.exitCode = 1; }
db.ferme();
