import { isIPv6 } from 'node:net';

/**
 * L'adresse qui compte pour les limites d'essais.
 * Une box ou un téléphone reçoit tout un bloc IPv6 (/64) et peut changer d'adresse à chaque essai : tout le bloc compte pour une seule.
 */
export function groupe(ip) {
  const s = String(ip ?? '').trim().replace(/%.*$/, '');
  if (!isIPv6(s)) return s;
  // Une adresse IPv4 écrite en IPv6 reste une seule adresse.
  const v4 = s.match(/^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (v4) return v4;
  const [debut, fin] = s.replace(/\d+\.\d+\.\d+\.\d+$/, '0:0').split('::'), a = debut ? debut.split(':') : [], b = fin ? fin.split(':') : [];
  const mots = fin === undefined ? a : [...a, ...Array(8 - a.length - b.length).fill('0'), ...b];
  return mots.slice(0, 4).map(x => parseInt(x, 16).toString(16)).join(':') + '::/64';
}

/** entete : celui que l'hébergeur remplit lui-même, et qu'un visiteur ne peut pas choisir. Sinon, la dernière adresse ajoutée par le proxy. */
export function adresseDe(req, { proxy, enteteIp }) {
  return groupe((enteteIp && req.headers[enteteIp]) || (proxy && req.headers['x-forwarded-for']?.split(',').at(-1)) || req.socket.remoteAddress);
}
