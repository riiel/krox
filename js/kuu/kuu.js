// Kuu lõpetamine: LHV väljavõte ↔ tšekid, puuduvad dokumendid, päevarahad ja kiri raamatupidajale
import { ico } from '../icons.js';
import { eur } from '../util.js';
import * as db from '../kulud/store.js';
import { kuluCsv } from '../kulud/kulud.js';
import { toBase64 } from '../kulud/pilt.js';
import { kuuPaevarahad } from '../lahetus/lahetus.js';
import { shareText } from '../native.js';
import { loePank, dekodeeri, eiVaja, vordle } from './pank.js';

const KUUD = ['jaanuar', 'veebruar', 'märts', 'aprill', 'mai', 'juuni', 'juuli', 'august', 'september', 'oktoober', 'november', 'detsember'];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const kp = (s) => (s ? s.split('-').reverse().join('.') : '');
const loe = (k, vaikimisi) => { try { return JSON.parse(localStorage.getItem(k)) ?? vaikimisi; } catch { return vaikimisi; } };
const kirjuta = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { alert('Salvestamine ebaõnnestus'); } };

// Pangaread on ainult selles telefonis: "krox.meta." võtmed ei lähe varukoopiasse
const PANK = 'krox.meta.pank.';
const MARGID = 'krox.kuu.margid', SEADED = 'krox.kuu.seaded';
const pankKuu = (ym) => loe(PANK + ym, null);
const pankKoik = () => Object.keys(localStorage).filter((k) => k.startsWith(PANK)).flatMap((k) => loe(k, []));

const nihe = (ym, d) => { const [y, m] = ym.split('-').map(Number); const t = new Date(y, m - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
const praegu = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
let kuu = nihe(praegu(), -1);
let ava = {}; // millised nimekirjad on lahti

// ---------- arvutus ----------
async function arvuta(ym) {
  const koik = await db.all();
  const kulud = koik.filter((k) => k.kuupaev.startsWith(ym)).reverse();
  const firma = kulud.filter((k) => k.makseviis !== 'isiklik'), oma = kulud.filter((k) => k.makseviis === 'isiklik');
  const pank = pankKuu(ym), margid = loe(MARGID, {});
  const r = { ym, kulud, firma, oma, pank, paevarahad: kuuPaevarahad(ym), saatmata: kulud.filter((k) => k.merit !== 'ok').length,
    puudu: [], kontrolli: [], leitud: [], muu: [], pangata: [] };
  if (!pank) return r;
  const kaardiga = koik.filter((k) => k.makseviis !== 'isiklik').map((k) => ({ id: k.id, kuupaev: k.kuupaev, myyja: k.myyja, kokku: db.total(k) }));
  const paarid = vordle(pankKoik(), kaardiga, margid); // kõik kuud korraga, et üks tšekk ei sobiks kahe kuu maksega
  [...pank].sort((a, b) => a.kp.localeCompare(b.kp)).forEach((x) => {
    const m = margid[x.id] || {}, p = paarid.get(x.id), auto = eiVaja(x);
    if (m.st === 'arve') r.muu.push({ ...x, miks: 'arve olemas' });
    else if (m.st === 'pole') r.muu.push({ ...x, miks: 'ei vaja' });
    else if (p?.kindel) r.leitud.push({ ...x, kulu: p.kulu });
    else if (auto && m.st !== 'vaja') r.muu.push({ ...x, miks: auto });
    else if (p) r.kontrolli.push({ ...x, kulu: p.kulu });
    else r.puudu.push(x);
  });
  const kasutatud = new Set([...paarid.values()].map((p) => p.kulu.id));
  r.pangata = firma.filter((k) => !kasutatud.has(k.id));
  return r;
}

const sum = (a, f) => db.r2(a.reduce((s, x) => s + f(x), 0));
const kuuNimi = (ym) => { const [y, m] = ym.split('-').map(Number); return `${KUUD[m - 1]} ${y}`; };

function kokkuvote(r) {
  const rida = (x) => `- ${kp(x.kp)}  ${x.nimi || x.selgitus}  ${eur(x.summa)}`;
  const t = [`KROX OÜ, ${kuuNimi(r.ym)}`, ''];
  t.push('KULUD (tšekid)', `Firma kaardiga: ${r.firma.length} tk, ${eur(sum(r.firma, db.total))} (sh KM ${eur(sum(r.firma, db.kmTotal))})`,
    `Oma rahaga: ${r.oma.length} tk, ${eur(sum(r.oma, db.total))} (sh KM ${eur(sum(r.oma, db.kmTotal))})`);
  r.oma.forEach((k) => t.push(`- ${kp(k.kuupaev)}  ${k.myyja}  ${eur(db.total(k))}${k.kirjeldus ? '  ' + k.kirjeldus : ''}`));
  t.push('');
  if (r.pank) {
    t.push('MAKSED, MILLEL PUUDUB TŠEKK VÕI ARVE');
    if (r.puudu.length) r.puudu.forEach((x) => t.push(rida(x))); else t.push('Ei ole.');
    if (r.kontrolli.length) t.push('', 'SUMMA KLAPIB, AGA MÜÜJA NIMI ON KONTROLLIMATA', ...r.kontrolli.map((x) => `${rida(x)}  (tšekk: ${x.kulu.myyja})`));
    if (r.pangata.length) t.push('', 'TŠEKK ON, AGA PANGAMAKSET EI LEIDNUD', ...r.pangata.map((k) => `- ${kp(k.kuupaev)}  ${k.myyja}  ${eur(db.total(k))}`));
  } else t.push('Pangaväljavõttega võrdlemata.');
  t.push('', 'LÄHETUSTE PÄEVARAHAD');
  if (r.paevarahad.length) r.paevarahad.forEach((l) => t.push(`- Nr ${l.nr}, ${l.lahetatav}, ${l.sihtkoht}: ${l.vahemik}. ${l.maarad.map(([m, n]) => `${n} päeva × ${m} €`).join(' + ')} = ${eur(l.kokku)}`));
  else t.push('Selles kuus lähetusi ei ole.');
  return t.join('\n');
}

async function failid(r) {
  const csv = async (nimi, tekst) => ({ nimi, base64: await toBase64(new Blob([tekst], { type: 'text/csv' })) });
  const out = [];
  if (r.kulud.length) out.push(await csv(`kulud-${r.ym}.csv`, kuluCsv(r.kulud)));
  if (r.puudu.length) out.push(await csv(`puuduvad-${r.ym}.csv`, db.csvTekst([['Kuupäev', 'Saaja', 'Summa', 'Selgitus'], ...r.puudu.map((x) => [x.kp, x.nimi, x.summa.toFixed(2).replace('.', ','), x.selgitus])])));
  return out;
}

// ---------- leht ----------
const makse = (x, tag, nupud = '') => `
  <div class="entry" data-id="${esc(x.id)}">
    <div class="entry-top"><b>${esc(x.nimi || x.selgitus || 'Nimeta makse')}</b><span>${eur(x.summa)}${x.valuuta ? ' (' + esc(x.valuuta) + ')' : ''}</span></div>
    <div class="entry-sub">${kp(x.kp)}${x.nimi && x.selgitus ? ' · ' + esc(x.selgitus).slice(0, 90) : ''}</div>
    <div class="kuu-act">${tag}<span class="mini">${nupud}</span></div>
  </div>`;
const nupp = (act, t) => `<button class="btn small" data-act="${act}">${t}</button>`;
const ploki = (id, pealkiri, read) => (read.length ? `
  <details class="kuu-plokk" data-p="${id}" ${ava[id] ? 'open' : ''}><summary>${pealkiri}<b>${read.length}</b></summary>${read.join('')}</details>` : '');

async function leht(el) {
  const ym = kuu, r = await arvuta(ym), s = loe(SEADED, {});
  if (ym !== kuu || !el.isConnected) return; // vahepeal liiguti edasi
  const lahti = r.puudu.length + r.kontrolli.length;
  el.innerHTML = `
    <div class="month-nav"><button class="btn" id="prev" aria-label="Eelmine kuu">‹</button><b>${kuuNimi(ym)}</b><button class="btn" id="next" aria-label="Järgmine kuu">›</button></div>

    <h2>1. Pangaväljavõte</h2>
    <div class="card">
      ${r.pank ? `<div class="kuu-act" style="margin:0"><span class="tag ok">sisse loetud, ${r.pank.length} väljaminekut</span><span class="mini">${nupp('eemalda', 'Eemalda')}</span></div>` : ''}
      <button class="btn${r.pank ? '' : ' primary'}" id="vali" style="width:100%;${r.pank ? 'margin-top:12px' : ''}">${ico('yles')}${r.pank ? 'Lae uus väljavõte' : 'Vali LHV väljavõte (CSV)'}</button>
      <input type="file" id="fail" hidden>
      <p class="note" id="pmsg">LHV-s: konto väljavõte → vali kuu → salvesta CSV-na. Väljavõte jääb sellesse telefoni, raamatupidaja kirja lähevad ainult lahtised maksed.</p>
    </div>

    ${r.pank ? `<h2>2. Tšekkide kontroll</h2>
    <div class="result">
      <div class="line"><span>Tšekk olemas</span><b>${r.leitud.length}</b></div>
      ${r.kontrolli.length ? `<div class="line"><span>Vaata üle</span><b>${r.kontrolli.length}</b></div>` : ''}
      <div class="line big"><span>Tšekk või arve puudu</span><b>${r.puudu.length ? `${r.puudu.length} · ${eur(sum(r.puudu, (x) => x.summa))}` : '0'}</b></div>
    </div>
    ${lahti ? '' : `<p class="note">✓ Kõigil maksetel on dokument olemas.</p>`}
    <div style="margin-top:12px">
      ${r.puudu.map((x) => makse(x, '<span class="tag bad">puudu</span>', nupp('arve', 'Arve olemas') + nupp('pole', 'Ei vaja'))).join('')}
      ${r.kontrolli.map((x) => makse(x, `<span class="tag wait">tšekk: ${esc(x.kulu.myyja)}, ${kp(x.kulu.kuupaev)}</span>`, nupp('oige', 'Õige') + nupp('vale', 'Vale'))).join('')}
      ${r.puudu.length ? `<a class="btn" href="#/kulud" style="display:block;text-align:center">${ico('kaamera')}Pildista puuduv tšekk</a>` : ''}
      ${ploki('leitud', 'Tšekk olemas', r.leitud.map((x) => makse(x, `<a class="tag ok" href="#/kulud/k/${esc(x.kulu.id)}">${esc(x.kulu.myyja)}, ${kp(x.kulu.kuupaev)}</a>`, nupp('vale', 'Vale'))))}
      ${ploki('muu', 'Tšekki pole vaja', r.muu.map((x) => makse(x, `<span class="tag">${x.miks}</span>`, nupp('tagasi', 'Vajab siiski'))))}
      ${ploki('pangata', 'Tšekk on, pangamakset pole', r.pangata.map((k) => `<a class="entry" href="#/kulud/k/${esc(k.id)}"><div class="entry-top"><b>${esc(k.myyja)}</b><span>${eur(db.total(k))}</span></div><div class="entry-sub">${kp(k.kuupaev)} · kas maksti oma rahaga või läks makse teise kuusse?</div></a>`))}
    </div>` : ''}

    <h2>${r.pank ? 3 : 2}. Kuu kokku</h2>
    <div class="result">
      <div class="line"><span>Firma kaardiga (${r.firma.length})</span><b>${eur(sum(r.firma, db.total))}</b></div>
      <div class="line"><span>Oma rahaga (${r.oma.length})</span><b>${eur(sum(r.oma, db.total))}</b></div>
      <div class="line"><span>Käibemaks tšekkidel</span><b>${eur(sum(r.kulud, db.kmTotal))}</b></div>
      <div class="line"><span>Päevarahad (${sum(r.paevarahad, (l) => l.paevi)} päeva)</span><b>${eur(sum(r.paevarahad, (l) => l.kokku))}</b></div>
    </div>
    ${r.saatmata ? `<a class="card backup-hint" href="#/kulud/kuu/${ym}">${ico('yles')}${r.saatmata} ${r.saatmata === 1 ? 'tšekk on' : 'tšekki on'} veel CostPocketisse saatmata →</a>` : ''}

    <h2>${r.pank ? 4 : 3}. Raamatupidajale</h2>
    <div class="card">
      <label style="margin-top:0">Raamatupidaja e-post</label>
      <input id="email" type="email" autocapitalize="off" autocomplete="off" placeholder="nimi@näide.ee" value="${esc(s.email)}">
      <details class="kuu-eel"><summary>Vaata kirja enne saatmist</summary><pre class="rp">${esc(kokkuvote(r))}</pre></details>
      <div class="actions">
        <button class="btn primary" id="saada">${ico('yles')}Saada kiri</button>
        <button class="btn" id="jaga">${ico('jaga')}Jaga</button>
      </div>
      <p class="note" id="msg">${s.saadetud?.[ym] ? `✓ Viimati saadetud ${kp(s.saadetud[ym])}` : 'Kirjaga läheb kaasa kulude nimekiri ja puuduvate dokumentide nimekiri (Excel/CSV).'}</p>
    </div>`;

  const $ = (q) => el.querySelector('#' + q);
  $('prev').onclick = () => { kuu = nihe(ym, -1); leht(el); };
  $('next').onclick = () => { kuu = nihe(ym, 1); leht(el); };
  $('vali').onclick = () => $('fail').click();
  $('fail').onchange = async () => {
    const f = $('fail').files[0]; if (!f) return;
    try {
      const { read, vigu } = loePank(dekodeeri(await f.arrayBuffer()));
      const kuud = {};
      read.forEach((x) => { (kuud[x.kp.slice(0, 7)] ||= []).push(x); });
      const loetud = Object.keys(kuud).sort();
      if (!loetud.length) throw new Error('Väljavõttes ei ole ühtegi väljaminekut.');
      // sama kuu uus fail täiendab vana (read tuntakse ära tunnuse järgi)
      loetud.forEach((m) => { const koos = new Map((pankKuu(m) || []).map((x) => [x.id, x])); kuud[m].forEach((x) => koos.set(x.id, x)); kirjuta(PANK + m, [...koos.values()]); });
      if (!kuud[ym]) kuu = loetud[loetud.length - 1];
      await leht(el);
      el.querySelector('#pmsg').textContent = `✓ Loetud ${read.length} väljaminekut (${loetud.map(kuuNimi).join(', ')}).${vigu ? ` ${vigu} rida jäi lugemata, kontrolli faili.` : ''}`;
    } catch (e) { $('pmsg').innerHTML = `<span style="color:#ff7a7a">${esc(e.message)}</span>`; }
    if ($('fail')) $('fail').value = '';
  };
  el.querySelectorAll('details[data-p]').forEach((d) => d.addEventListener('toggle', () => { ava[d.dataset.p] = d.open; }));

  el.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => {
    const act = b.dataset.act;
    if (act === 'eemalda') { if (confirm(`Eemaldan ${kuuNimi(ym)} väljavõtte telefonist?`)) { localStorage.removeItem(PANK + ym); leht(el); } return; }
    const id = b.closest('[data-id]').dataset.id, margid = loe(MARGID, {}), m = margid[id] || {};
    const x = [...r.kontrolli, ...r.leitud].find((y) => y.id === id);
    if (act === 'arve' || act === 'pole') m.st = act;
    if (act === 'tagasi') m.st = 'vaja';
    if (act === 'oige') m.kulu = x.kulu.id;
    if (act === 'vale') { m.vale = [...(m.vale || []), x.kulu.id]; delete m.kulu; }
    margid[id] = m; kirjuta(MARGID, margid);
    const y = window.scrollY; leht(el).then(() => window.scrollTo(0, y));
  }));

  $('email').onchange = () => { kirjuta(SEADED, { ...loe(SEADED, {}), email: $('email').value.trim() }); };
  $('jaga').onclick = async () => { if (await shareText(kokkuvote(r)) === 'copied') $('msg').textContent = '✓ Kokkuvõte kopeeritud.'; };
  $('saada').onclick = async () => {
    const email = $('email').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) { $('msg').textContent = 'Sisesta raamatupidaja e-posti aadress.'; $('email').focus(); return; }
    if (!db.pin()) { $('msg').innerHTML = 'Saatmiseks lisa <a href="#/seaded"><b>Seadetes</b></a> PIN.'; return; }
    if (!confirm(`Saadan ${kuuNimi(ym)} kokkuvõtte aadressile ${email}?${!r.pank ? '\n\nPangaväljavõte on veel lisamata.' : lahti ? `\n\nLahtiseid makseid: ${lahti}.` : ''}`)) return;
    const b = $('saada'); b.disabled = true; $('msg').textContent = 'Saadan…';
    try {
      await db.api('raamatupidajale', { email, kuu: ym, tekst: kokkuvote(r), failid: await failid(r) });
      const d = new Date(), v = loe(SEADED, {});
      kirjuta(SEADED, { ...v, email, saadetud: { ...v.saadetud, [ym]: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` } });
      $('msg').textContent = `✓ Saadetud: ${email}`;
    } catch (e) { $('msg').innerHTML = `<span style="color:#ff7a7a">Saatmine ebaõnnestus: ${esc(e.message)}</span>`; }
    b.disabled = false;
  };
}

export default {
  id: 'kuu',
  icon: 'maks',
  title: 'Kuu lõpetamine',
  desc: 'Pank ↔ tšekid, kiri raamatupidajale',
  render(el, rest = []) {
    if (/^\d{4}-\d{2}$/.test(rest[0] || '')) { kuu = rest[0]; history.replaceState(null, '', '#/kuu'); el.insertAdjacentHTML('beforebegin', `<a class="back" href="#/kulud">← Kulud</a><h1 class="page-h">${ico('maks', 'gold')}Kuu lõpetamine</h1>`); }
    leht(el);
  },
};
