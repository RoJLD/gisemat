// Lit un fichier des écritures comptables (FEC) sur l'appareil. Il n'est jamais envoyé : seuls les totaux sortent d'ici.
const nombre = t => { const n = Number(String(t ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const cle = t => t.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

export function decode(octets) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(octets); } catch { return new TextDecoder('windows-1252').decode(octets); }
}
/** Le nom officiel : SIREN, « FEC », date de clôture. */
export function nomFec(nom) {
  const m = String(nom).match(/(\d{9})FEC(\d{4})(\d{2})(\d{2})/i);
  return m ? { siren: m[1], cloture: `${m[2]}-${m[3]}-${m[4]}` } : null;
}

/** EBE : comptes 70 à 72 et 74, moins 60 à 64. Marge : ventes moins achats. clients : nombre, et part des trois premiers dans les factures. */
export function lisFec(texte, nom = '') {
  const lignes = texte.replace(/^\ufeff/, '').split(/\r?\n/), tete = lignes[0] ?? '', sep = ['\t', '|', ';'].sort((a, b) => tete.split(b).length - tete.split(a).length)[0];
  const T = tete.split(sep).map(x => cle(x.replace(/"/g, ''))), col = n => T.indexOf(n), iC = col('comptenum'), iJ = col('journalcode'), iN = col('ecriturenum'), iD = col('ecrituredate'), iA = col('compauxnum');
  const iDe = col('debit'), iCr = col('credit'), iM = col('montant'), iS = col('sens');
  if (iC < 0 || iN < 0 || iD < 0 || ((iDe < 0 || iCr < 0) && (iM < 0 || iS < 0))) throw new Error('Ce fichier n’est pas un FEC : il manque des colonnes obligatoires.');
  const E = [], resultat = new Set(); let fin = '';
  for (let i = 1; i < lignes.length; i++) {
    if (!lignes[i]) continue;
    const c = lignes[i].split(sep).map(x => x.replace(/^"|"$/g, '')), compte = (c[iC] ?? '').trim(), ecriture = `${c[iJ] ?? ''}|${c[iN]}`;
    // solde : crédit moins débit
    const m = iM >= 0 ? nombre(c[iM]) : 0, solde = iDe >= 0 && iCr >= 0 ? nombre(c[iCr]) - nombre(c[iDe]) : /^(c|-)/i.test((c[iS] ?? '').trim()) ? m : -m, d = (c[iD] ?? '').replace(/\D/g, '');
    if (d.length === 8 && d > fin) fin = d;
    if (compte.startsWith('12')) resultat.add(ecriture);
    if (/^([67]|411)/.test(compte)) E.push([compte, solde, ecriture, (c[iA] ?? '').trim()]);
  }
  // L'écriture de clôture remet les comptes 6 et 7 à zéro en passant par le compte 12 : on ne la compte pas.
  const som = {}, clients = new Map();
  for (const [compte, solde, ecriture, aux] of E) {
    if (compte[0] === '4') { if (solde < 0 && !/^(an|ran|anouv)/i.test(ecriture)) clients.set(aux || compte, (clients.get(aux || compte) ?? 0) - solde); continue; }
    if (!resultat.has(ecriture)) som[compte.slice(0, 2)] = (som[compte.slice(0, 2)] ?? 0) + solde;
  }
  const s = (...K) => K.reduce((t, k) => t + (som[k] ?? 0), 0), ca = s('70');
  if (!Object.keys(som).length) throw new Error('Ce fichier ne contient ni charge ni produit.');
  const C = [...clients.values()].sort((a, b) => b - a), total = C.reduce((a, b) => a + b, 0), r = Math.round;
  return {
    cloture: nomFec(nom)?.cloture ?? (fin ? `${fin.slice(0, 4)}-${fin.slice(4, 6)}-${fin.slice(6)}` : null),
    ca: r(ca), marge: r(s('70', '71', '72', '60')), ebe: r(s('70', '71', '72', '74', '60', '61', '62', '63', '64')),
    clients: C.length || null, top3: total > 0 && C.length > 1 ? r(100 * (C[0] + (C[1] ?? 0) + (C[2] ?? 0)) / total) : null,
  };
}
