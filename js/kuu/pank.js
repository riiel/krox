// Panga väljavõtte (CSV) lugemine ja võrdlemine tšekkidega. Töötab ainult telefonis, midagi ei saadeta kuhugi.

// ---------- CSV ----------
// LHV lubab internetipangas eraldajaid valida, seega tuvastame need ise
function eraldaja(rida) {
  const arv = (s) => { let n = 0, q = false; for (const c of rida) { if (c === '"') q = !q; else if (c === s && !q) n++; } return n; };
  return [';', '\t', ',', '|'].map((s) => [s, arv(s)]).sort((a, b) => b[1] - a[1])[0][0];
}

export function csvRead(text) {
  text = text.replace(/^﻿/, '');
  const s = eraldaja(text.slice(0, (text.indexOf('\n') + 1 || text.length + 1) - 1));
  const out = []; let rida = [], v = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { v += '"'; i++; } else q = false; } else v += c; }
    else if (c === '"') q = true;
    else if (c === s) { rida.push(v); v = ''; }
    else if (c === '\n') { rida.push(v); out.push(rida); rida = []; v = ''; }
    else if (c !== '\r') v += c;
  }
  if (v || rida.length) { rida.push(v); out.push(rida); }
  return out.filter((r) => r.some((x) => x.trim()));
}

export function summaks(s) {
  let t = String(s ?? '').replace(/[\s €']/g, '').replace(/[−–]/g, '-');
  if (!t) return NaN;
  const k = t.lastIndexOf(','), p = t.lastIndexOf('.');
  if (k >= 0 && p >= 0) t = k > p ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else t = t.replace(',', '.');
  return /^[+-]?\d*\.?\d+$/.test(t) ? Math.round(+t * 100) / 100 : NaN;
}

export function kuupaevaks(s) {
  const t = String(s ?? '').trim();
  let m = t.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
}

// Lühike räsi: rea tunnus ei sisalda nimesid ega summasid
function rasi(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const VEERUD = {
  kp: [/^kuupäev$/, /^date$/],
  nimi: [/^saaja\/maksja nimi$/, /^sender\/receiver name$/, /saaja.*nimi/],
  dc: [/^deebet\/kreedit/, /^debit\/credit/],
  summa: [/^summa$/, /^amount$/],
  tunnus: [/^konto teenusepakkuja viide$/, /^account servicer reference$/, /^arhiveerimistunnus$/, /^archiving code$/],
  selgitus: [/^selgitus$/, /^description$/],
  valuuta: [/^valuuta$/, /^currency$/],
};

// -> { read: [{id, kp, nimi, summa, selgitus}], vigu } ; ainult väljaminekud, summa positiivne
export function loePank(text) {
  const t = csvRead(text);
  const pais = (t[0] || []).map((x) => x.trim().toLowerCase());
  const leia = (k) => { for (const re of VEERUD[k]) { const i = pais.findIndex((h) => re.test(h)); if (i >= 0) return i; } return -1; };
  const v = Object.fromEntries(Object.keys(VEERUD).map((k) => [k, leia(k)]));
  if (v.kp < 0 || v.summa < 0 || (v.nimi < 0 && v.selgitus < 0)) throw new Error('See ei paista olevat LHV väljavõte CSV-vormingus. Vali LHV-s konto väljavõte ja vorminguks CSV.');
  const read = [], korrad = {}; let vigu = 0;
  t.slice(1).forEach((r) => {
    const kp = kuupaevaks(r[v.kp]), s = summaks(r[v.summa]);
    if (!kp || isNaN(s) || r.length > pais.length + 1) { vigu++; return; }
    const dc = v.dc >= 0 ? (r[v.dc] || '').trim().toUpperCase() : '';
    if (!(s < 0 || (dc === 'D' && s > 0))) return; // laekumised jäävad välja
    const x = { kp, nimi: (r[v.nimi] || '').trim(), summa: Math.abs(s), selgitus: (r[v.selgitus] || '').trim() };
    const val = (r[v.valuuta] || '').trim().toUpperCase();
    if (val && val !== 'EUR') x.valuuta = val;
    const tunnus = (r[v.tunnus] || '').trim();
    const pohi = tunnus ? `${tunnus}:${x.summa}` : `${kp}:${x.summa}:${x.nimi}:${x.selgitus}`;
    korrad[pohi] = (korrad[pohi] || 0) + 1;
    x.id = rasi(`${pohi}#${korrad[pohi]}`);
    read.push(x);
  });
  if (!read.length && vigu) throw new Error('Faili ridu ei õnnestunud lugeda. Kontrolli LHV seadetes, et välja eraldaja oleks semikoolon.');
  return { read, vigu };
}

// UTF-8, vanema faili puhul Balti kodeering
export function dekodeeri(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1257').decode(buf); }
}

// ---------- mis makse tšekki ei vaja ----------
const lihts = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export function eiVaja(x) {
  const n = lihts(x.nimi), s = lihts(x.selgitus);
  if (/maksu-? ?ja tolliamet/.test(n)) return 'maksud';
  if (/(^|\W)(palk|tootasu|puhkusetasu|avanss)(\W|$)/.test(s)) return 'palk';
  if (/paevaraha/.test(s)) return 'päevaraha';
  if (/dividend/.test(s)) return 'dividend';
  if ((!n || /(^|\W)lhv(\W|$)/.test(n)) && /(teenustasu|hooldustasu|kuutasu|haldustasu|makse tasu|intress|fee)/.test(s)) return 'pangatasu';
  return '';
}

// ---------- võrdlus ----------
const paev = (s) => Date.UTC(...s.split('-').map((x, i) => +x - (i === 1 ? 1 : 0))) / 864e5;
const MYRA = new Set(['group', 'eesti', 'estonia', 'finland', 'suomi', 'parnu', 'tallinn', 'tartu', 'helsinki', 'kauplus', 'pood', 'store', 'makse', 'kaart', 'card']);
const sonad = (s) => lihts(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !MYRA.has(w));
export function samaNimi(k, x) {
  const a = sonad(k.myyja), b = sonad(x.nimi + ' ' + x.selgitus);
  return a.some((p) => b.some((q) => p === q || (Math.min(p.length, q.length) >= 4 && (p.startsWith(q) || q.startsWith(p)))));
}
// Kaardimakse selgituses on sageli ostu enda kuupäev
function ostuKp(x) {
  const m = x.selgitus.match(/(\d{4}-\d{2}-\d{2})|(\d{2}\.\d{2}\.\d{4})/);
  const d = m ? kuupaevaks(m[0]) : '';
  return d && paev(x.kp) - paev(d) >= 0 && paev(x.kp) - paev(d) <= 14 ? d : '';
}

// pank: väljaminekud; kulud: [{id, kuupaev, myyja, kokku}] (firma kaardiga); margid: { [pangaId]: {vale: [kuluId]} }
// -> Map pangaId -> { kulu, kindel }
export function vordle(pank, kulud, margid = {}) {
  const paarid = [];
  pank.forEach((x) => {
    const m = margid[x.id] || {};
    if (m.st === 'pole' || m.st === 'arve') return;
    const ost = ostuKp(x);
    kulud.forEach((k) => {
      if (Math.abs(k.kokku - x.summa) > 0.004 || m.vale?.includes(k.id)) return;
      const vahe = paev(x.kp) - paev(k.kuupaev); // pank kannab makse kuni nädal hiljem
      if (vahe < -1 || vahe > 10) return;
      const nimi = samaNimi(k, x), kinnitatud = m.kulu === k.id;
      const hind = (kinnitatud ? -1000 : 0) + (nimi ? 0 : 100) + Math.abs(ost ? paev(ost) - paev(k.kuupaev) : vahe);
      paarid.push({ x, k, hind, kindel: nimi || kinnitatud });
    });
  });
  paarid.sort((a, b) => a.hind - b.hind);
  const out = new Map(), voetud = new Set();
  paarid.forEach((p) => {
    if (out.has(p.x.id) || voetud.has(p.k.id)) return;
    out.set(p.x.id, { kulu: p.k, kindel: p.kindel }); voetud.add(p.k.id);
  });
  return out;
}
