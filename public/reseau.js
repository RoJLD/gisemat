// Envoi des actions. Sans réseau, celles du terrain attendent sur le téléphone et repartent dans l'ordre.
const TERRAIN = ['choisirCamion', 'partir', 'poser', 'enlever', 'signaler', 'peserPlein', 'peserVide', 'viderExutoire', 'arreterSuivi'];
export class SansReseau extends Error {}
export class Refuse extends Error { constructor(message, code) { super(message); this.code = code; } }

export async function envoieFichier(chemin, fichier) {
  let r, o;
  try { r = await fetch(chemin, { method: 'POST', body: fichier, signal: AbortSignal.timeout(120000) }); o = await r.json(); } catch { throw new SansReseau('Le fichier n’est pas parti. Recommence quand tu captes.'); }
  if (!r.ok) throw new Refuse(o.erreur ?? 'L’appli a eu un problème.', r.status);
}
export async function appel(methode, chemin, corps) {
  let r, o;
  try {
    r = await fetch(chemin, { method: methode, signal: AbortSignal.timeout(15000), headers: corps ? { 'content-type': 'application/json' } : {}, body: corps && JSON.stringify(corps) });
    o = await r.json();
  } catch { throw new SansReseau('Pas de réseau. Recommence quand tu captes.'); }
  if (!r.ok) throw new Refuse(o.erreur ?? 'L’appli a eu un problème.', r.status);
  return o;
}
export const passager = e => e instanceof SansReseau || e.code >= 500 || e.code === 429 || e.code === 401;

export function creeFile(utilisateur, role) {
  const cle = 'uw-file-' + utilisateur, lit = () => JSON.parse(localStorage.getItem(cle) ?? '[]');
  const ecrit = L => (L.length ? localStorage.setItem(cle, JSON.stringify(L)) : localStorage.removeItem(cle));
  const envoie = ({ op, type, donnees, faitLe, role }) => appel('POST', '/api/action', { op, type, donnees, faitLe, role, utilisateur });
  // Tant qu'on n'a pas de réponse, renvoyer la même demande garde le même numéro : elle ne sera pas faite deux fois.
  const enCours = new Map();

  const vide = () => navigator.locks.request(cle, async () => {
    for (;;) {
      const a = lit().find(x => !x.erreur);
      if (!a) return;
      try { await envoie(a); ecrit(lit().filter(x => x.op !== a.op)); } catch (e) {
        if (passager(e)) return;
        ecrit(lit().map(x => (x.op === a.op ? { ...x, erreur: e.message } : x)));
      }
    }
  });
  return {
    lit, vide,
    oublie: op => ecrit(lit().filter(x => x.op !== op)),
    /** Renvoie la réponse du serveur, ou { differe: true } si l'action attend le réseau. */
    async agit(type, donnees, libelle) {
      const sujet = type + JSON.stringify({ ...donnees, ou: undefined }), a = enCours.get(sujet) ?? { op: crypto.randomUUID(), type, donnees, faitLe: Date.now(), role, libelle };
      enCours.set(sujet, a);
      if (!lit().some(x => !x.erreur)) {
        try { const r = await envoie(a); enCours.delete(sujet); return r; } catch (e) {
          if (!passager(e)) { enCours.delete(sujet); throw e; }
          if (!TERRAIN.includes(type)) throw e;
        }
      } else if (!TERRAIN.includes(type)) { const r = await envoie(a); enCours.delete(sujet); return r; }
      enCours.delete(sujet); ecrit([...lit(), a]);
      await vide();
      const reste = lit().find(x => x.op === a.op);
      if (reste?.erreur) { this.oublie(a.op); throw new Refuse(reste.erreur, 400); }
      return reste ? { differe: true } : {};
    },
  };
}

/** Montre tout de suite le résultat des actions qui attendent. */
export function applique(commandes, file) {
  const C = commandes.map(c => ({ ...c })), par = id => C.find(c => c.id === id);
  for (const { type, donnees: d, faitLe, erreur } of file) {
    const c = !erreur && par(d.id);
    if (!c) continue;
    if (type === 'partir') c.route = faitLe;
    if (type === 'poser') Object.assign(c, { statut: 'posee', num: d.num, poseLe: faitLe, route: null, attend: true });
    if (type === 'enlever') {
      Object.assign(c, { statut: 'enlevee', route: null, attend: true });
      const n = d.numVide && C.find(x => x.echangeDe === c.id && x.statut === 'acceptee');
      if (n) Object.assign(n, { statut: 'posee', num: d.numVide, poseLe: faitLe, attend: true });
    }
    if (type === 'signaler') { c.problemes = [...(c.problemes ?? []), { type: d.type, note: d.note, le: faitLe }]; c.route = null; }
    if (type === 'peserPlein') c.plein = d.kg;
    if (type === 'peserVide') Object.assign(c, { statut: 'terminee', vide: d.kg, net: c.plein - d.kg, constate: d.constate, peseLe: faitLe, attend: true });
    if (type === 'viderExutoire') Object.assign(c, { statut: 'terminee', plein: d.plein, vide: d.vide, net: d.plein - d.vide, constate: d.constate, peseLe: faitLe, attend: true });
  }
  return C;
}
