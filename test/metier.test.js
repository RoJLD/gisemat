import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../src/metier.js';

const T = Date.parse('2026-06-01T06:00:00Z'); // lundi, 8 h à Paris
const benne = id => ({ id, vol: 8, etat: 'ok' }), cmd = o => ({ id: Math.random(), vol: 8, statut: 'acceptee', ...o });

test('les jours réservables sautent le week-end et la fin de journée', () => {
  const J = m.joursReservables(T, 6);
  assert.deepEqual(J, ['2026-06-01', '2026-06-02', '2026-06-03', '2026-06-04', '2026-06-05', '2026-06-08']);
  assert.equal(m.joursReservables(Date.parse('2026-06-01T14:00:00Z'), 1)[0], '2026-06-02');
});
test('les jours fériés nationaux ne se réservent pas', () => {
  const de = a => { const L = []; for (let t = Date.UTC(a, 0, 1); t < Date.UTC(a + 1, 0, 1); t += 864e5) { const j = new Date(t).toISOString().slice(0, 10); if (m.ferie(j)) L.push(j.slice(5)); } return L; };
  assert.deepEqual(de(2026), ['01-01', '04-06', '05-01', '05-08', '05-14', '05-25', '07-14', '08-15', '11-01', '11-11', '12-25']);
  assert.deepEqual(de(2027), ['01-01', '03-29', '05-01', '05-06', '05-08', '05-17', '07-14', '08-15', '11-01', '11-11', '12-25']);
  assert.deepEqual(m.joursReservables(Date.parse('2026-12-31T06:00:00Z'), 2), ['2026-12-31', '2027-01-04']);
  assert.equal(m.empechement({ commandes: [], reglages: m.REGLAGES }, { jour: '2027-01-01', creneau: 1, sol: 'prive' }, Date.parse('2026-12-30T06:00:00Z')), 'Cette date n’est pas réservable.');
  assert.equal(m.ouvreSuivant('2027-03-26'), '2027-03-30', 'une benne enlevée le vendredi avant Pâques revient le mardi');
});
test('le jour suit l’heure de Paris', () => assert.equal(m.jourDe(Date.parse('2026-06-01T22:30:00Z')), '2026-06-02'));
test('une benne sortie sans enlèvement demandé n’est jamais promise', () => {
  const p = { bennes: [benne('a')], commandes: [cmd({ statut: 'posee', benne: 'a', jour: '2026-05-20' })] };
  assert.equal(m.disponibles(p, 8, '2026-06-05', T), 0);
});
test('une benne revient le jour ouvré après son enlèvement', () => {
  const p = { bennes: [benne('a')], commandes: [cmd({ statut: 'pleine', benne: 'a', jour: '2026-05-20', enlJour: '2026-06-05' })] };
  assert.equal(m.disponibles(p, 8, '2026-06-05', T), 0);
  assert.equal(m.disponibles(p, 8, '2026-06-08', T), 1);
});
test('une commande future garde sa benne', () => {
  const p = { bennes: [benne('a')], commandes: [cmd({ jour: '2026-06-04' })] };
  assert.equal(m.disponibles(p, 8, '2026-06-02', T), 0);
});
test('deux demandes en attente ne se bloquent pas au moment d’accepter', () => {
  const a = cmd({ statut: 'attente', jour: '2026-06-02' }), b = cmd({ statut: 'attente', jour: '2026-06-02' }), p = { bennes: [benne('a')], commandes: [a, b] };
  assert.equal(m.disponibles(p, 8, '2026-06-02', T, { sauf: a.id, ferme: true }), 1);
});
test('un échange compte pour un seul arrêt', () => {
  const a = cmd({ id: 'x', statut: 'pleine', benne: 'a', enlJour: '2026-06-02' }), b = cmd({ jour: '2026-06-02', echangeDe: 'x' });
  assert.equal(m.arrets([a, b], '2026-06-02'), 1);
});
test('le client paie les termes figés à la commande', () => {
  const c = { dechet: 'bois', tonnesIncluses: 2, prixSup: 100 }, r = { ...m.REGLAGES, supAutres: 999 };
  assert.deepEqual(m.pesee(c, r, 13500, 10000, 'bois'), { plein: 13500, vide: 10000, net: 3500, constate: 'bois', surpoids: 150, tri: 0 });
  assert.equal(m.pesee(c, r, 11000, 10000, 'melange').tri, 90);
});
test('la location commence après les jours inclus', () => {
  const c = { poseLe: T, joursInclus: 10, locJour: 8 };
  assert.equal(m.locationDue(c, T + 10 * 864e5), 0);
  assert.equal(m.locationDue(c, T + 12 * 864e5), 16);
});
test('seuls les mobiles français reçoivent un SMS', () => {
  for (const t of ['06 12 34 56 78', '+33 6 12 34 56 78', '0033612345678', '+33 (0)6 12 34 56 78']) assert.equal(m.mobile(t), '33612345678');
  for (const t of ['04 72 00 00 00', '', 'Sam', '+1 212 555 0100']) assert.equal(m.mobile(t), null);
});
