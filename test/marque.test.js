import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { COULEURS, DOSSIER, NOM, habille } from '../src/marque.js';

const lum = h => { const [r, v, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * v + 0.0722 * b; };
const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

test('la marque est complète et lisible', () => {
  assert.ok(NOM);
  for (const f of ['logo.svg', 'logo-negatif.svg', 'icone.svg', 'icone-192.png', 'icone-512.png']) assert.ok(existsSync(new URL(f, DOSSIER)), f);
  for (const k of ['barre', 'pleine']) assert.ok(contraste(COULEURS[k], '#FFFFFF') >= 4.5, `du blanc sur « ${k} » doit rester lisible`);
  assert.ok(contraste(COULEURS.pleineSombre, '#111917') >= 3);
});

test('le nom et les couleurs de la marque ne sont écrits que dans marque/', () => {
  const D = new URL('../public/', import.meta.url);
  for (const f of readdirSync(D)) {
    const t = readFileSync(new URL(f, D), 'utf8');
    assert.ok(!t.includes(NOM), `${NOM} est écrit dans public/${f}`);
    for (const x of Object.values(COULEURS)) assert.ok(!t.toLowerCase().includes(x.toLowerCase()), `${x} est écrit dans public/${f}`);
    assert.ok(!/__[A-Z_]+__/.test(habille(t).replace(/__(VERSION|COQUILLE)__/g, '')), f);
  }
});
