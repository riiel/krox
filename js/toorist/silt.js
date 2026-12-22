// Tööriista silt: QR-kood + logo + number. Eelvaade kuldsena mustal, printimiseks must valgel (P-touch prindib teibi värviga).
import qrcode from '../vendor/qrcode.mjs';
import { firma } from '../firma.js';

qrcode.stringToBytes = (s) => Array.from(new TextEncoder().encode(s)); // UTF-8 (Ü)

export const qrTekst = (t) => {
  const f = firma();
  return [f.nimi || 'KROX OÜ', t.nr, f.telefon || f.email].filter(Boolean).join(' | ');
};

function maatriks(tekst) {
  const q = qrcode(0, 'M');
  q.addData(tekst);
  q.make();
  const n = q.getModuleCount();
  return { n, on: (r, c) => q.isDark(r, c) };
}

let logoImg = null;
const logo = () => logoImg || (logoImg = new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = 'img/logo-header.png'; }));

// Joonistab sildi. H = kõrgus pikslites (prinditav ala), varv = tint, taust = null (läbipaistev) või värv
async function joonista(t, { H = 360, varv = '#000', taust = '#fff', aar = 0, raadius = 0 } = {}) {
  const lg = await logo();
  const m = maatriks(qrTekst(t));
  const qs = H;                       // QR ruut = kõrgus
  const gap = Math.round(H * 0.22);
  const tekstiL = Math.round(H * 1.45);
  const W = aar * 2 + qs + gap + tekstiL;
  const c = document.createElement('canvas');
  c.width = W; c.height = H + aar * 2;
  const x = c.getContext('2d');
  if (taust) {
    x.fillStyle = taust;
    if (raadius) { x.beginPath(); x.roundRect(0, 0, c.width, c.height, raadius); x.fill(); } else x.fillRect(0, 0, c.width, c.height);
  }
  // QR (vaikne ääris tuleb sildi servast / vahest)
  const mod = qs / m.n;
  x.fillStyle = varv;
  for (let r = 0; r < m.n; r++) for (let k = 0; k < m.n; k++) if (m.on(r, k)) x.fillRect(Math.floor(aar + k * mod), Math.floor(aar + r * mod), Math.ceil(mod), Math.ceil(mod));
  // logo ühevärviliseks
  const tx = aar + qs + gap;
  if (lg) {
    const lw = tekstiL, lh = Math.round(lg.height * lw / lg.width);
    const o = document.createElement('canvas'); o.width = lw; o.height = lh;
    const ox = o.getContext('2d');
    ox.drawImage(lg, 0, 0, lw, lh);
    ox.globalCompositeOperation = 'source-in'; ox.fillStyle = varv; ox.fillRect(0, 0, lw, lh);
    x.drawImage(o, tx, aar);
  }
  // number
  x.fillStyle = varv;
  let fs = Math.round(H * 0.3);
  x.font = `800 ${fs}px system-ui, sans-serif`;
  while (x.measureText(t.nr).width > tekstiL && fs > 10) { fs -= 2; x.font = `800 ${fs}px system-ui, sans-serif`; }
  x.textBaseline = 'alphabetic';
  x.fillText(t.nr, tx, aar + H);
  return c;
}

// Teip: valge (must kiri valgel, TZe-251) või kuld (kuldne kiri mustal, TZe-354)
const TKEY = 'krox.silt.teip';
export const teip = () => { try { return localStorage.getItem(TKEY) || 'valge'; } catch { return 'valge'; } };
export const setTeip = (v) => { try { localStorage.setItem(TKEY, v); } catch { /* */ } };
// Eelvaade valitud teibi järgi
export const eelvaade = (t) => (teip() === 'kuld'
  ? joonista(t, { H: 200, varv: '#d4af37', taust: '#111', aar: 34, raadius: 18 })
  : joonista(t, { H: 200, varv: '#000', taust: '#fff', aar: 34, raadius: 18 }));
// Printimiseks: must valgel, ilma servadeta (P-touch äpp lisab teibi servad ise)
export async function printPng(t) {
  const c = await joonista(t, { H: 360, varv: '#000', taust: '#fff', aar: 0 });
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
