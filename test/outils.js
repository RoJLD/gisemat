import { randomUUID } from 'node:crypto';
import { creeServeur } from '../src/serveur.js';
import { joursReservables } from '../src/metier.js';
import { sirenValide } from '../src/cibles.js';
import { siretValide } from '../src/clients.js';

export const MDP = 'mot-de-passe-test';
export async function lance(config = {}) {
  const s = creeServeur({ base: ':memory:', production: false, proxy: true, coutMdp: 1024, codeInscription: '', sms: { cle: '', expediteur: 'UberWaste' }, ...config });
  await new Promise(o => s.serveur.listen(0, '127.0.0.1', o));
  const url = 'http://127.0.0.1:' + s.serveur.address().port;
  let ips = 0;
  const visiteur = () => {
    let cookie = '';
    const ip = '10.0.0.' + ++ips;
    const appel = async (methode, chemin, corps, entetes = {}) => {
      const r = await fetch(url + chemin, { method: methode, headers: { 'x-forwarded-for': ip, ...(corps ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...entetes }, body: corps && JSON.stringify(corps) });
      const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
      return { code: r.status, ...(await r.json()) };
    };
    const brut = async (method, chemin, body) => {
      const r = await fetch(url + chemin, { method, headers: { cookie, 'x-forwarded-for': ip }, body });
      return { code: r.status, octets: Buffer.from(await r.arrayBuffer()) };
    };
    return {
      brut, appel, post: (c, o, h) => appel('POST', c, o, h), etat: () => appel('GET', '/api/etat'),
      agit: (type, donnees = {}, plus = {}) => appel('POST', '/api/action', { op: randomUUID(), type, donnees, ...plus }),
    };
  };
  let n = 0;
  const entreprise = async (nom = 'Bennes Test', role = 'loueur') => { const v = visiteur(); await v.post('/api/inscription', { entreprise: nom, role, nom: 'Patron', email: `patron${++n}@exemple.fr`, mdp: MDP }); return v; };
  const invite = async (patron, profils, client) => {
    const { lien } = await patron.agit('inviter', { nom: 'Personne ' + ++n, email: `p${n}@exemple.fr`, profils, client }), v = visiteur();
    await v.post('/api/lien/utiliser', { jeton: lien.split('/').at(-1), mdp: MDP });
    return v;
  };
  const operateur = async () => {
    const id = 'op' + ++n, v = visiteur();
    s.db.ajoute('utilisateurs', { id, plateforme: 1, nom: 'Opérateur', email: id + '@exemple.fr', profils: '[]', cree: Date.now() });
    await v.post('/api/lien/utiliser', { jeton: s.comptes.creeLien(id).split('/').at(-1), mdp: MDP });
    return v;
  };
  /** La plateforme a appelé l'entreprise de cette personne : renvoie le code dicté. */
  const codeIdentite = async (v, siren = sirenTest()) => {
    await v.agit('demanderVerification', { siren });
    return (await (await operateur()).agit('codeIdentite', { id: (await v.etat()).moi.id, siren, contact: '01 00 00 00 00, site de l’entreprise' })).codeIdentite;
  };
  return { ...s, url, visiteur, entreprise, invite, operateur, codeIdentite, ferme: () => new Promise(o => { s.serveur.close(o); s.serveur.closeAllConnections(); }) };
}
let nSiren = 0;
/** Un SIREN inventé à chaque appel, avec une clé de contrôle juste. */
export const sirenTest = () => { for (;;) { const s = String(++nSiren).padStart(9, '0'); if (sirenValide(s)) return s; } };
/** Un jour réservable qui n'est jamais aujourd'hui. */
export const demain = (n = 1) => joursReservables(Date.now(), 12).slice(n)[0];
export const demande = (o = {}) => ({ dechet: 'bois', vol: 8, adresse: '1 rue du Test, 69000 Lyon', contactNom: 'Sam', contactTel: '06 12 34 56 78', sol: 'prive', jour: demain(), creneau: 1, prio: false, ...o });
/** Un SIRET inventé pour ce SIREN, avec une clé juste. */
export const siretTest = siren => { for (let n = 1; ; n++) { const s = siren + String(n).padStart(5, '0'); if (siretValide(s)) return s; } };
