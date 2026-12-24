import { viimaneSiht } from '../native.js';
import { toast } from '../toast.js';
// Kulud ja tšekid: pildista -> loe automaatselt -> Merit (kinnitamist ootama) + Drive
import { ico } from '../icons.js';
import * as db from './store.js';
import { compress, toBase64, jpegToPdf, tukid } from './pilt.js';
import { zoom } from '../zoom.js';
import { scan } from './skanner.js';
import * as paevik from '../paevik/store.js';
import { eur } from '../util.js';
import { shareFile, shareFiles } from '../docx.js';

const KUUD = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const kp = (s) => (s ? s.split('-').reverse().join('.') : '');
let month = paevik.today().slice(0, 7);
let pending = null; // värskelt pildistatud tšekk, mida pole veel salvestatud

// Kuhu tšekid saata: 'costpocket' (e-postiga) või 'merit' (vajab Meriti Pro paketti)
export const siht = () => { try { return localStorage.getItem('krox.tsekid.siht') || 'costpocket'; } catch { return 'costpocket'; } };
const SIHT = () => (siht() === 'merit' ? { nimi: 'Merit', sees: 'Meritis', kuhu: 'Meritisse' } : { nimi: 'CostPocket', sees: 'CostPocketis', kuhu: 'CostPocketisse' });
// Varukoopiast taastatud tšekil võib pilt (veel) puududa
const pildiUrl = (k) => (k.pilt ? URL.createObjectURL(k.pilt) : '');
const status = (k) => (k.merit === 'ok' ? `<span class="tag ok">${k.saadetud || 'Meritis'}</span>`
  : k.merit === 'viga' ? '<span class="tag bad">saatmise viga</span>' : '<span class="tag wait">saatmata</span>')
  + (k.drive ? ' <span class="tag ok">Drive\'is</span>' : ' <span class="tag wait">Drive\'i saatmata</span>');
// Kas jagamine läks Drive'i? Android ütleb sihtäpi; kui ei ütle, küsime
const laksDrivei = (res) => {
  if (res !== 'shared') return false;
  const t = viimaneSiht();
  if (t) return /google\.android\.apps\.docs|drive/i.test(t);
  return confirm('Kas laadisid Drive\'i? (Märgin tšeki „Drive\'is“)');
};

// ---------- nimekiri ----------
async function list(el) {
  const items = (await db.all()).filter((k) => k.kuupaev.startsWith(month));
  const [y, m] = month.split('-').map(Number);
  const firma = items.filter((k) => k.makseviis !== 'isiklik'), oma = items.filter((k) => k.makseviis === 'isiklik');
  const sum = (a) => a.reduce((s, k) => s + db.total(k), 0);
  const saatmata = items.filter((k) => k.merit !== 'ok').length;
  const driveta = items.filter((k) => !k.drive && k.pilt);

  el.innerHTML = `
    <label class="btn primary cam">${ico('kaamera')}Pildista tšekk
      <input type="file" id="cam" accept="image/*" capture="environment" hidden>
    </label>
    <label class="btn" style="display:block;text-align:center;margin-top:8px">${ico('pilt')}Vali galeriist
      <input type="file" id="gal" accept="image/*" hidden>
    </label>
    ${db.pin() ? '' : `<a class="card backup-hint" href="#/seaded">${ico('voti')}Automaatseks lugemiseks ja ${SIHT().kuhu} saatmiseks sisesta seadetes PIN →</a>`}

    <div class="month-nav" style="margin-top:18px">
      <button class="btn" id="prev">‹</button><b>${KUUD[m - 1]} ${y}</b><button class="btn" id="next">›</button>
    </div>
    <div class="result">
      <div class="line"><span>Firma kaardiga (${firma.length})</span><b>${eur(sum(firma))}</b></div>
      <div class="line"><span>Oma rahaga (${oma.length})</span><b>${eur(sum(oma))}</b></div>
      <div class="line big"><span>Kokku</span><b>${eur(sum(items))}</b></div>
    </div>
    ${saatmata ? `<button class="btn" id="sendAll" style="width:100%;margin-top:10px">${ico('yles')}Saada ${SIHT().kuhu} saatmata tšekid (${saatmata})</button>` : ''}
    ${driveta.length ? `<div class="actions" style="margin-top:8px"><button class="btn" id="driveAll" style="flex:2">${ico('jaga')}Drive'i saatmata pildid (${driveta.length})</button><button class="btn small" id="driveMark">Märgi ✓</button></div>` : ''}
    <div style="margin-top:12px">
    ${items.length ? items.map((k) => `
      <a class="entry kulu" href="#/kulud/k/${k.id}">
        ${k.pilt ? `<img src="${pildiUrl(k)}" alt="">` : ''}
        <div style="flex:1;min-width:0">
          <div class="entry-top"><b>${esc(k.myyja) || 'Tundmatu'}</b><span>${eur(db.total(k))}</span></div>
          <div class="entry-sub">${kp(k.kuupaev)}${k.objekt ? ' · ' + esc(k.objekt) : ''} · ${k.makseviis === 'isiklik' ? 'oma raha' : 'firma kaart'}</div>
          <div style="margin-top:6px">${status(k)}</div>
        </div>
      </a>`).join('') : '<p class="note">Selle kuu tšekke pole.</p>'}
    </div>
    <a class="btn" href="#/kuu/${month}" style="display:block;text-align:center;margin-top:12px">${ico('maks')}Kuu lõpetamine</a>
    ${items.length ? `<button class="btn" id="csv" style="width:100%;margin-top:6px">${ico('alla')}Kuu nimekiri (CSV / Excel)</button>` : ''}`;

  const $ = (q) => el.querySelector('#' + q);
  const pick = async (input) => {
    const f = input.files[0]; if (!f) return;
    const scanned = await scan(f);
    const { blob, w, h } = await compress(scanned, 1600, 0.85, 1100);
    pending = { pilt: blob, w, h };
    location.hash = '#/kulud/uus';
  };
  $('cam').onchange = () => pick($('cam'));
  $('gal').onchange = () => pick($('gal'));
  const shift = (d) => { const t = new Date(y, m - 1 + d, 1); month = paevik.iso(t).slice(0, 7); list(el); };
  $('prev').onclick = () => shift(-1);
  $('next').onclick = () => shift(1);
  if ($('sendAll')) $('sendAll').onclick = async () => {
    const b = $('sendAll'); b.disabled = true;
    let ok = 0, bad = 0;
    for (const k of items.filter((x) => x.merit !== 'ok')) {
      b.textContent = `Saadan… ${ok + bad + 1}/${saatmata}`;
      try { await sendMerit(k); ok++; } catch { bad++; }
    }
    alert(`Saadetud: ${ok}${bad ? `, ebaõnnestus: ${bad} (ava tšekk, et viga näha)` : ''}`);
    list(el);
  };
  if ($('csv')) $('csv').onclick = () => shareFile(new Blob([kuluCsv(items)], { type: 'text/csv' }), `kulud-${month}.csv`);
  if ($('driveAll')) $('driveAll').onclick = async () => {
    const res = await shareFiles(driveta.map((k) => ({ blob: k.pilt, name: db.failinimi(k, 'jpg') })));
    if (laksDrivei(res)) {
      const t = paevik.iso(new Date());
      for (const k of driveta) { k.drive = t; await db.put(k); }
      toast(`${driveta.length} pilti märgitud Drive'is olevaks`);
      list(el);
    }
  };
  if ($('driveMark')) $('driveMark').onclick = async () => {
    if (!confirm(`Märgin ${driveta.length} tšekki Drive'is olevaks (kui laadisid need juba ise üles)?`)) return;
    const t = paevik.iso(new Date());
    for (const k of driveta) { k.drive = t; await db.put(k); }
    list(el);
  };
}

// Kulude nimekiri Exceli jaoks (kasutab ka „Kuu lõpetamine“)
export function kuluCsv(items) {
  const rows = [['Kuupäev', 'Müüja', 'Reg.kood', 'KMKR', 'Kirjeldus', 'Objekt', 'Makseviis', 'Riik', 'Summa', 'KM (Eesti)', 'Välismaa KM (kulu)', 'Saadetud']];
  items.forEach((k) => rows.push([k.kuupaev, k.myyja, k.regkood, k.kmkr, k.kirjeldus, k.objekt, k.makseviis === 'isiklik' ? 'oma raha' : 'firma kaart', k.riik || 'EE',
    db.total(k).toFixed(2).replace('.', ','), db.kmTotal(k).toFixed(2).replace('.', ','), db.valisKm(k).toFixed(2).replace('.', ','), k.merit === 'ok' ? 'jah' : 'ei']));
  return db.csvTekst(rows);
}

async function sendMerit(k) {
  try {
    if (!k.pilt) throw new Error('tšeki pilt puudub telefonis');
    if (siht() === 'merit') {
      const pdf = await jpegToPdf(k.pilt, k.w, k.h);
      const res = await db.api('merit', { action: 'send', kulu: { ...k, pilt: undefined, failinimi: db.failinimi(k, 'pdf') }, pdf: await toBase64(pdf) });
      k.meritId = res.result?.BillId || '';
    } else {
      const info = [k.objekt && `Objekt: ${k.objekt}`, k.makseviis === 'isiklik' ? 'Makstud isiklike vahenditega (kuluaruanne)' : 'Makstud firma kaardiga',
          db.valis(k) && `${k.riik === 'FI' ? 'Soome' : 'Välismaa'} tšekk – KM ${db.valisKm(k).toFixed(2).replace('.', ',')} € Eestis maha ei arvata (kulu)`, k.kirjeldus, k.markus].filter(Boolean).join('\n');
      await db.api('costpocket', { failinimi: db.failinimi(k, 'jpg'), base64: await toBase64(k.pilt), tyyp: 'image/jpeg', kirjeldus: info });
    }
    k.merit = 'ok'; k.meritViga = ''; k.saadetud = SIHT().sees;
  } catch (e) {
    k.merit = 'viga'; k.meritViga = e.message;
    await db.put(k);
    if (k.merit === 'ok' || !db.pin()) toast('Tšekk salvestatud');
    throw e;
  }
  await db.put(k);
}

// ---------- vorm ----------
async function vorm(el, id) {
  const old = id ? await db.get(id) : null;
  if (!old && !pending) { location.hash = '#/kulud'; return; }
  const k = old || {
    ...pending, kuupaev: paevik.today(), myyja: '', regkood: '', kmkr: '', tsekiNr: '', kirjeldus: '', riik: 'EE',
    objekt: paevik.objektid().slice(-1)[0] || '', makseviis: 'firma', read: [{ maar: 24, kokku: '', km: '' }], markus: '', merit: '',
  };
  pending = null;
  const imgUrl = pildiUrl(k);

  el.innerHTML = `
    <a class="back" href="#/kulud">← Kulud</a>
    <h1>${old ? 'Tšekk' : 'Uus tšekk'}</h1>
    ${imgUrl ? `<img src="${imgUrl}" class="tsekk-pilt" id="pilt" alt="Tšekk" title="Vajuta suurendamiseks">` : '<p class="note">Tšeki pilti pole selles telefonis. Pildi saab tagasi „KROX tšekid“ varukoopia failist.</p>'}
    <p class="note" id="ocr"></p>
    ${k.merit === 'viga' ? `<p class="note" style="color:#ff7a7a">Saatmise viga: ${esc(k.meritViga)}</p>` : ''}

    <div class="card">
      <label>Makstud</label>
      <div class="seg" id="mv"><button data-v="firma">${ico('kaart')}Firma kaardiga</button><button data-v="isiklik">${ico('rahakott')}Oma rahaga</button></div>
      <label>Riik</label>
      <div class="seg" id="riik"><button data-v="EE">Eesti</button><button data-v="FI">Soome</button><button data-v="X">Muu</button></div>
      <label>Müüja</label><input id="myyja" value="${esc(k.myyja)}" placeholder="nt Bauhof Group AS">
      <div class="row">
        <div><label>Kuupäev</label><input type="date" id="kuupaev" value="${k.kuupaev}"></div>
        <div><label>Tšeki nr</label><input id="tsekiNr" value="${esc(k.tsekiNr)}"></div>
      </div>
      <div class="row">
        <div><label>Reg. kood</label><input id="regkood" inputmode="numeric" value="${esc(k.regkood)}"></div>
        <div><label>KMKR</label><input id="kmkr" value="${esc(k.kmkr)}"></div>
      </div>
      <label>Mida osteti</label><input id="kirjeldus" value="${esc(k.kirjeldus)}" placeholder="nt Plaatimisliim, krunt">
      <label>Objekt</label>
      <input id="objekt" list="objList" value="${esc(k.objekt)}">
      <datalist id="objList">${paevik.objektid().map((o) => `<option value="${esc(o)}">`).join('')}</datalist>
    </div>

    <h2>Summa</h2>
    <div class="card">
      <div class="km-head"><span>KM %</span><span>Summa koos KM</span><span>sh KM</span><span></span></div>
      <div id="read"></div>
      <button class="btn small" id="addRow">+ Teine KM määr</button>
    </div>
    <div class="result" id="tot"></div>

    <div class="actions">
      <button class="btn primary" id="save">${k.merit === 'ok' ? 'Salvesta' : 'Salvesta ja saada ' + SIHT().kuhu}</button>
    </div>
    <div class="actions" style="margin-top:8px">
      <button class="btn" id="drive" ${imgUrl ? '' : 'disabled'}>${ico('jaga')}Pilt Drive'i</button>
      ${imgUrl ? '<div style="flex-basis:100%;text-align:center"><button type="button" class="tag" id="driveTag" style="cursor:pointer"></button></div>' : ''}
      ${old ? '<button class="btn danger" id="del">Kustuta</button>' : ''}
    </div>
    <p class="note" id="msg">${k.merit === 'ok' ? '✓ Tšekk on saadetud (' + esc(k.saadetud || 'Meritis') + ').' : ''}</p>`;

  const $ = (q) => el.querySelector('#' + q);
  const fields = ['myyja', 'kuupaev', 'tsekiNr', 'regkood', 'kmkr', 'kirjeldus', 'objekt'];
  const setMv = (v) => { k.makseviis = v; el.querySelectorAll('#mv button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); };
  setMv(k.makseviis);
  el.querySelectorAll('#mv button').forEach((b) => (b.onclick = () => setMv(b.dataset.v)));

  function maarad(cur, riik = k.riik || 'EE') {
    const l = riik === 'FI' ? [25.5, 14, 10, 0] : riik === 'EE' ? [24, 13, 9, 0] : [0];
    return cur != null && cur !== '' && !l.includes(+cur) ? [...l, +cur] : l;
  }
  const drawRows = () => {
    $('read').innerHTML = k.read.map((r, i) => `
      <div class="km-row" data-i="${i}">
        <select data-f="maar">${maarad(r.maar).map((p) => `<option value="${p}" ${+r.maar === p ? 'selected' : ''}>${String(p).replace('.', ',')}</option>`).join('')}</select>
        <input data-f="kokku" inputmode="decimal" placeholder="0,00" value="${esc(String(r.kokku).replace('.', ','))}">
        <input data-f="km" inputmode="decimal" placeholder="auto" value="${esc(String(r.km ?? '').replace('.', ','))}">
        <button class="btn x" data-del="${i}" ${k.read.length < 2 ? 'disabled' : ''}>✕</button>
      </div>`).join('');
    $('read').querySelectorAll('[data-f]').forEach((inp) => inp.addEventListener(inp.tagName === 'SELECT' ? 'change' : 'input', () => {
      k.read[inp.closest('.km-row').dataset.i][inp.dataset.f] = inp.value; tot();
    }));
    $('read').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { k.read.splice(+b.dataset.del, 1); drawRows(); tot(); }));
  };
  const tot = () => {
    $('tot').innerHTML = db.valis(k)
      ? `<div class="line"><span>Välismaa KM (Eestis maha ei arvata)</span><b>${eur(db.valisKm(k))}</b></div>
        <div class="line"><span>Eesti sisendkäibemaks</span><b>${eur(0)}</b></div>
        <div class="line big"><span>Kulu kokku</span><b>${eur(db.total(k))}</b></div>`
      : `<div class="line"><span>Käibemaks</span><b>${eur(db.kmTotal(k))}</b></div>
        <div class="line big"><span>Kokku</span><b>${eur(db.total(k))}</b></div>`;
  };
  const setRiik = (v) => {
    k.riik = v;
    el.querySelectorAll('#riik button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
    // määrad vastavaks riigile, kui praegune määr selle riigi omade hulka ei kuulu
    const ok = maarad(null, v);
    k.read.forEach((r) => { if (!ok.includes(+r.maar)) { r.maar = ok[0]; r.km = ''; } });
    drawRows(); tot();
  };
  el.querySelectorAll('#riik button').forEach((b) => (b.onclick = () => setRiik(b.dataset.v)));
  el.querySelectorAll('#riik button').forEach((b) => b.classList.toggle('on', b.dataset.v === (k.riik || 'EE')));
  const collect = () => { fields.forEach((f) => (k[f] = $(f).value.trim())); };
  const fill = (o) => {
    fields.forEach((f) => { if (o[f] != null && o[f] !== '') $(f).value = o[f]; });
    if (o.riik) { k.riik = ['EE', 'FI'].includes(o.riik) ? o.riik : 'X'; el.querySelectorAll('#riik button').forEach((b) => b.classList.toggle('on', b.dataset.v === k.riik)); }
    const f2 = (v) => (v === '' || v == null || isNaN(+v) ? '' : (+v).toFixed(2));
    if (Array.isArray(o.km) && o.km.length) k.read = o.km.map((x) => ({ maar: x.maar, kokku: f2(x.kokku), km: f2(x.km) }));
    else if (o.kokku) k.read = [{ maar: 24, kokku: f2(o.kokku), km: '' }];
    drawRows(); tot();
  };

  $('addRow').onclick = () => { k.read.push({ maar: maarad(null)[1] ?? 0, kokku: '', km: '' }); drawRows(); };
  $('drive').onclick = async () => {
    collect();
    const res = await shareFile(k.pilt, db.failinimi(k, 'jpg'));
    if (res === 'downloaded') $('msg').textContent = 'Pilt salvestati „Allalaaditud“ kausta.';
    if (laksDrivei(res)) {
      k.drive = paevik.iso(new Date());
      if (old) await db.put(k);
      driveTag();
      toast('Märgitud: Drive\'is');
    }
  };
  const driveTag = () => {
    const b = $('driveTag'); if (!b) return;
    b.className = 'tag ' + (k.drive ? 'ok' : 'wait');
    b.textContent = k.drive ? `Drive'is ✓ (${kp(k.drive)})` : 'Drive\'i saatmata – puuduta, kui on juba üleval';
  };
  if ($('driveTag')) {
    driveTag();
    $('driveTag').onclick = async () => { k.drive = k.drive ? '' : paevik.iso(new Date()); if (old) await db.put(k); driveTag(); };
  }
  $('save').onclick = async () => {
    collect();
    if (!db.total(k)) return alert('Lisa summa');
    if (!k.myyja) return alert('Lisa müüja');
    const b = $('save'); b.disabled = true;
    await db.put(k);
    if (k.merit !== 'ok' && db.pin()) {
      b.textContent = 'Saadan ' + SIHT().kuhu + '…';
      try { await sendMerit(k); toast(`Salvestatud ja saadetud ${SIHT().kuhu}`); } catch (e) { b.disabled = false; b.textContent = 'Proovi uuesti saata'; $('msg').innerHTML = `<span style="color:#ff7a7a">Salvestatud, aga ${SIHT().kuhu} saatmine ebaõnnestus: ${esc(e.message)}</span>`; return; }
    }
    location.hash = '#/kulud';
  };
  if (old) $('del').onclick = async () => { if (confirm('Kustutan selle tšeki äpist? (saadetud koopia jääb alles)')) { await db.remove(k.id); location.hash = '#/kulud'; } };

  drawRows(); tot();
  if ($('pilt')) $('pilt').onclick = () => zoom(imgUrl);

  // automaatne lugemine uue tšeki puhul
  const loe = async () => {
    $('ocr').innerHTML = `${ico('otsi')}Loen tšekki…`;
    try {
      const o = await db.api('loe-tsekk', { images: await tukid(k.pilt) });
      fill(o);
      $('ocr').textContent = '✓ Tšekk loetud. Kontrolli andmed üle.';
    } catch (e) {
      $('ocr').innerHTML = `Automaatne lugemine ei õnnestunud (${esc(e.message)}). <button class="btn small" id="uuesti">${ico('otsi')}Proovi uuesti</button>`;
      $('uuesti').onclick = loe;
    }
  };
  if (!old && db.pin()) {
    loe();
  } else if (!old) {
    $('ocr').textContent = 'Täida andmed käsitsi (automaatseks lugemiseks lisa seadetes PIN).';
  }
}

export default {
  id: 'kulud',
  icon: 'kaamera',
  title: 'Kulud ja tšekid',
  desc: 'Skanni → CostPocket + Drive',
  render(el, rest = []) {
    if (rest[0] === 'uus') return vorm(el, null);
    if (rest[0] === 'kuu' && /^\d{4}-\d{2}$/.test(rest[1] || '')) { month = rest[1]; location.replace('#/kulud'); return; }
    if (rest[0] === 'k') return vorm(el, rest[1]);
    list(el);
  },
};
