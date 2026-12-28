import { readFileSync } from 'node:fs';

/** Tout ce qui change d'une marque à l'autre est dans le dossier marque/ : le nom, les couleurs, les logos et les icônes. */
export const DOSSIER = new URL('../marque/', import.meta.url);
export const { nom: NOM, couleurs: COULEURS } = JSON.parse(readFileSync(new URL('marque.json', DOSSIER), 'utf8'));
const MOTS = { __NOM__: NOM, __BARRE__: COULEURS.barre, __PLEINE__: COULEURS.pleine, __PLEINE_SOMBRE__: COULEURS.pleineSombre };
/** Remplace le nom et les couleurs dans un fichier de public/. */
export const habille = texte => texte.replace(/__(?:NOM|BARRE|PLEINE|PLEINE_SOMBRE)__/g, m => MOTS[m]);
