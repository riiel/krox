import { shareFile } from './docx.js';
import { api, pin, all as koikKulud, get as getKulu, put as putKulu } from './kulud/store.js';
import { compress } from './kulud/pilt.js';
import { isNative } from './native.js';
// Varukoopia: kõik KROX-i andmed, tööriistade pildid ja tšekid failidesse ja tagasi.
// Äpis saadetakse varukoopia ise e-kirjaga firma Gmaili, kui andmed on muutunud.
// Tšekkide andmed on igas varukoopias; tšeki PILT saadetakse ainult üks kord (pildid ei muutu ja neid on palju).
const PREFIX = 'krox.';
const META = 'krox.meta.';
const LAST = 'krox.meta.lastBackup';
const AUTO = 'krox.meta.autoBackup';
const TSEKID = 'krox.meta.tsekiPildid'; // nende tšekkide id-d, mille pilt on juba e-kirjaga saadetud
const FAIL_OSA = 20_000_000; // käsitsi salvestatud faili osa
const MAX_OSA = 3_000_000; // baiti JSON-it ühe kirja kohta (serveri piir ~4,5 MB base64-na)

const stampOf = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const getJ = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };

export function lastBackup() {
  try { return localStorage.getItem(LAST); } catch { return null; }
}
export const autoInfo = () => getJ(AUTO);

// ---- pildid (tööriistad) ----
function pildiDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('krox-pildid', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pildid');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function koikPildid() {
  const db = await pildiDb();
  return new Promise((res, rej) => {
    const out = [];
    const t = db.transaction('pildid', 'readonly');
    const c = t.objectStore('pildid').openCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { out.push([cur.key, cur.value]); cur.continue(); } };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error);
  });
}
async function panePilt(id, blob) {
  const db = await pildiDb();
  return new Promise((res, rej) => {
    const t = db.transaction('pildid', 'readwrite');
    t.objectStore('pildid').put(blob, id);
    t.oncomplete = res; t.onerror = () => rej(t.error);
  });
}
async function vahenda(blob, max = 900) {
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.75));
  } catch { return blob; }
}
const b64 = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });

function koikAndmed() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith(PREFIX) && !k.startsWith(META)) data[k] = localStorage.getItem(k);
  }
  return data;
}
const hashStr = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };

const ilmaPildita = ({ pilt, ...k }) => k;

// Andmete sõrmejälg: kas midagi on pärast viimast varukoopiat muutunud
async function seis() {
  const data = koikAndmed();
  const pildid = await koikPildid().catch(() => []);
  const kulud = await koikKulud(); // viga siin peab välja paistma, muidu jääksid tšekid vaikselt varukoopiast välja
  const pildiHash = pildid.map(([id, b]) => id + ':' + (b?.size || 0)).join(',');
  return { data, pildid, kulud, hash: hashStr(JSON.stringify(data) + pildiHash + JSON.stringify(kulud.map(ilmaPildita))) };
}

// Varukoopia failid: andmed + tööriistade pildid (tavaliselt üks fail) ja eraldi tšekipiltide failid
async function koosta({ data, pildid, kulud }, { piir = MAX_OSA, saadetud = {} } = {}) {
  const created = new Date().toISOString();
  const uus = () => ({ app: 'krox', version: 3, created, pildid: {} });
  const failid = [{ ...uus(), data, kulud: kulud.map(ilmaPildita) }];
  let suurus = JSON.stringify(failid[0]).length;
  for (const [id, blob] of pildid) {
    const s = await b64(await vahenda(blob));
    if (suurus + s.length > piir) { failid.push(uus()); suurus = 0; }
    failid[failid.length - 1].pildid[id] = s;
    suurus += s.length;
  }
  const tsekid = [];
  suurus = Infinity;
  for (const k of kulud) {
    if (!k.pilt || saadetud[k.id]) continue;
    const { blob, w, h } = await compress(k.pilt, 1400, 0.7, 800); // väiksem, aga loetav
    const s = await b64(blob);
    if (suurus + s.length > piir) { tsekid.push({ app: 'krox', version: 3, created, tsekid: {} }); suurus = 0; }
    tsekid[tsekid.length - 1].tsekid[k.id] = { w, h, jpg: s };
    suurus += s.length;
  }
  return { failid, tsekid, pilte: pildid.length };
}
const failiNimi = (stamp, i, n) => `krox-varukoopia-${stamp}${n > 1 ? `-osa${i + 1}` : ''}.json`;

const tsekiNimi = (stamp, i, n) => `krox-tsekid-${stamp}${n > 1 ? `-osa${i + 1}` : ''}.json`;

// Käsitsi varukoopia: alati kõik, ka kõik tšekipildid
export async function exportAll() {
  const { failid, tsekid } = await koosta(await seis(), { piir: FAIL_OSA });
  const stamp = stampOf();
  const koik = [...failid.map((f, i) => [f, failiNimi(stamp, i, failid.length)]), ...tsekid.map((f, i) => [f, tsekiNimi(stamp, i, tsekid.length)])];
  let res;
  for (const [f, nimi] of koik) {
    res = await shareFile(new Blob([JSON.stringify(f)], { type: 'application/json' }), nimi);
    if (res === 'cancel') return res;
  }
  try { localStorage.setItem(LAST, stamp); } catch { /* ignore */ }
  return res;
}

// Automaatne varukoopia e-postiga (ainult äpis). force = saada kohe.
let kaib = false;
export async function autoBackup(force = false) {
  if (kaib || (!isNative && !force) || !pin() || !navigator.onLine) return null;
  const info = getJ(AUTO) || {};
  if (!force && info.t && Date.now() - info.t < 20 * 3600e3) return null; // kõige rohkem kord päevas
  kaib = true;
  try {
    const nyyd = await seis();
    if (!force && nyyd.hash === info.hash) return null; // midagi pole muutunud
    const saadetud = getJ(TSEKID) || {};
    const { failid, tsekid, pilte } = await koosta(nyyd, { saadetud });
    const stamp = stampOf();
    const n = (k) => { try { return JSON.parse(nyyd.data[k] || '[]').length; } catch { return 0; } };
    const kokkuvote = `Tööpäeviku kirjeid: ${n('krox.paevik')}, tööriistu: ${n('krox.tooriistad')}, tööriistade pilte: ${pilte}, tšekke: ${nyyd.kulud.length}.`;
    const saada = async (f, failinimi, i, osi, tekst, liik) => api('varukoopia', { failinimi, base64: await b64(new Blob([JSON.stringify(f)])), osa: i + 1, osi, kokkuvote: tekst, liik });
    let to = '';
    for (let i = 0; i < tsekid.length; i++) {
      const ids = Object.keys(tsekid[i].tsekid);
      await saada(tsekid[i], tsekiNimi(stamp, i, tsekid.length), i, tsekid.length, `Uusi tšekipilte: ${ids.length}.`, 'tsekid');
      ids.forEach((id) => { saadetud[id] = 1; });
      localStorage.setItem(TSEKID, JSON.stringify(saadetud)); // katkestuse järel jätkab poolelijäänud kohast
    }
    for (let i = 0; i < failid.length; i++) to = (await saada(failid[i], failiNimi(stamp, i, failid.length), i, failid.length, kokkuvote, 'andmed')).to;
    const hash = nyyd.hash;
    const uus = { t: Date.now(), hash, to, kp: stamp };
    localStorage.setItem(AUTO, JSON.stringify(uus));
    localStorage.setItem(LAST, stamp);
    return uus;
  } catch (e) {
    if (force) throw e;
    console.warn('Automaatne varukoopia', e);
    return null;
  } finally { kaib = false; }
}

// Loeb faili(d) suvalises järjekorras; tagastab taastatud kirjete ja piltide arvud
export async function importFile(files) {
  const list = files instanceof FileList || Array.isArray(files) ? [...files] : [files];
  const jsonid = [];
  for (const file of list) {
    let json; try { json = JSON.parse(await file.text()); } catch { json = null; }
    if (json?.app !== 'krox') throw new Error(`${file.name} pole KROX-i varukoopia fail`);
    jsonid.push(json);
  }
  jsonid.sort((a, b) => String(a.created || '').localeCompare(String(b.created || ''))); // uuem jääb peale
  const blobiks = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: 'image/jpeg' }); };
  let paevik = 0, pilte = 0, andmed = false, kulud = null;
  const tsekid = {};
  for (const json of jsonid) {
    if (json.data && typeof json.data === 'object') {
      andmed = true;
      Object.entries(json.data).forEach(([k, v]) => { if (k.startsWith(PREFIX) && !k.startsWith(META)) localStorage.setItem(k, v); });
      try { paevik = JSON.parse(json.data['krox.paevik'] || '[]').length; } catch { /* */ }
    }
    if (Array.isArray(json.kulud)) kulud = json.kulud;
    for (const [id, s] of Object.entries(json.pildid || {})) { await panePilt(id, blobiks(s)); pilte++; }
    Object.assign(tsekid, json.tsekid || {});
  }
  // tšekid: telefonis juba olev pilt jääb alles (originaal on parema kvaliteediga)
  for (const k of kulud || []) {
    const vana = await getKulu(k.id);
    await putKulu(vana?.pilt ? { ...k, pilt: vana.pilt, w: vana.w, h: vana.h } : k);
  }
  let tsekipilte = 0;
  for (const [id, t] of Object.entries(tsekid)) {
    const k = await getKulu(id);
    if (!k) continue; // vahepeal kustutatud tšekk
    if (!k.pilt) await putKulu({ ...k, pilt: blobiks(t.jpg), w: t.w, h: t.h });
    tsekipilte++;
  }
  const koik = await koikKulud();
  return { paevik, pilte, andmed, kulusid: kulud ? kulud.length : 0, tsekipilte, piltideta: koik.filter((k) => !k.pilt).length };
}
