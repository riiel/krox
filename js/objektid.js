// Objektid: üks nimekiri, kust igal pool menüüst valida. Lisa, muuda, kustuta.
import { ico } from './icons.js';
import { toast } from './toast.js';
import { kohtVali, mapUrl } from './koht.js';
import * as paevik from './paevik/store.js';
import * as kulud from './kulud/store.js';
import * as ostud from './ostud/store.js';

const KEY = 'krox.objektid';
const TKEY = 'krox.tooriistad';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const sama = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const tooriistad = () => { try { return JSON.parse(localStorage.getItem(TKEY)) || []; } catch { return []; } };
const kirjas = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
const kirjuta = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { alert('Salvestamine ebaõnnestus'); } };
const lisaPuuduvad = (l, nimed) => { nimed.forEach((n) => { n = String(n || '').trim(); if (n && !l.some((o) => sama(o.nimi, n))) l.push({ id: uid(), nimi: n, aadress: '' }); }); return l; };

// Enne esimest salvestust: objektid, mis on juba päevikus ja tööriistadel kirjas
const vanad = () => lisaPuuduvad([], [...paevik.objektid(), ...tooriistad().filter((t) => t.asukoht === 'objekt').map((t) => t.kohtLisa)]);
export const objektid = () => kirjas() || vanad();
export const nimed = () => objektid().map((o) => o.nimi).sort((a, b) => a.localeCompare(b, 'et', { numeric: true }));

// Ühekordne ülevõtmine äpi avamisel (tšekid on IndexedDB-s, seega eraldi)
export async function alusta() {
  if (kirjas()) return;
  try {
    const k = await kulud.all();
    const l = lisaPuuduvad(objektid(), k.map((x) => x.objekt));
    if (l.length) kirjuta(l);
  } catch { /* proovib järgmisel avamisel uuesti */ }
}

export function lisa(nimi, aadress = '') {
  const l = objektid();
  const on = l.find((o) => sama(o.nimi, nimi));
  if (on) return on;
  const o = { id: uid(), nimi: nimi.trim(), aadress: aadress.trim() };
  l.push(o); kirjuta(l);
  return o;
}

// Vaikimisi valik: viimati päevikus kasutatud objekt, kui see on veel nimekirjas
export function viimane() {
  const l = nimed();
  const e = paevik.all().filter((x) => x.objekt && l.some((n) => sama(n, x.objekt))).sort((a, b) => a.date.localeCompare(b.date)).pop();
  return e ? e.objekt : '';
}

// ---------- valikumenüü vormidele ----------
export function objektMenyy(id, value = '') {
  const l = nimed();
  const v = String(value || '').trim();
  const cur = l.find((n) => sama(n, v));
  return `<select id="${id}" data-objekt>
    <option value="">— vali objekt —</option>
    ${v && !cur ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : ''}
    ${l.map((n) => `<option value="${esc(n)}" ${n === cur ? 'selected' : ''}>${esc(n)}</option>`).join('')}
    <option value="__uus">+ Lisa uus objekt…</option></select>`;
}
// Kutsu kohe pärast vormi joonistamist, enne teisi kuulajaid
export function seoMenyy(el) {
  el.querySelectorAll('select[data-objekt]').forEach((s) => {
    let enne = s.value, kysib = false;
    const f = (ev) => {
      if (s.value !== '__uus') { enne = s.value; return; }
      ev.stopImmediatePropagation();
      if (kysib) return;
      kysib = true;
      s.value = enne;
      const nimi = (prompt('Uue objekti nimi (nt Tamme 5):') || '').trim();
      kysib = false;
      if (!nimi) return;
      const o = lisa(nimi);
      if (![...s.options].some((x) => x.value === o.nimi)) s.insertBefore(new Option(o.nimi, o.nimi), s.lastElementChild);
      s.value = enne = o.nimi;
      s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change'));
      toast(`Objekt lisatud: ${o.nimi}`);
    };
    s.addEventListener('input', f); s.addEventListener('change', f);
  });
}

// Uus nimi ka juba tehtud kirjetesse, et päevik, kulud ja tööriistad jääksid kokku
async function nimetaYmber(vana, uus) {
  paevik.all().filter((e) => sama(e.objekt || '', vana)).forEach((e) => paevik.upsert({ ...e, objekt: uus }));
  const t = tooriistad();
  t.forEach((x) => { if (x.asukoht === 'objekt' && sama(x.kohtLisa || '', vana)) x.kohtLisa = uus; });
  if (t.length) localStorage.setItem(TKEY, JSON.stringify(t));
  const d = ostud.load();
  const n = d.listid.find((x) => sama(x.nimi, vana));
  if (n && !d.listid.some((x) => x !== n && sama(x.nimi, uus))) { n.nimi = uus; ostud.save(d); }
  for (const k of await kulud.all()) if (sama(k.objekt || '', vana)) await kulud.put({ ...k, objekt: uus });
}

// ---------- leht ----------
let muudan = null;
function render(el) {
  const l = objektid().sort((a, b) => a.nimi.localeCompare(b.nimi, 'et', { numeric: true }));
  const m = l.find((o) => o.id === muudan || o.nimi === muudan);
  el.innerHTML = `
    <div class="card">
      <label>${m ? 'Objekti nimi' : 'Uus objekt'}</label><input id="nimi" placeholder="nt Tamme 5 vannituba" value="${esc(m?.nimi)}" autocomplete="off">
      <label>Aadress (valikuline)</label><input id="aadress" placeholder="nt Tamme 5, Pärnu" value="${esc(m?.aadress)}">
      <div class="actions" style="margin-top:12px">
        <button class="btn primary" id="salv">${m ? ico('salvesta') + 'Salvesta' : ico('lisa') + 'Lisa objekt'}</button>
        ${m ? '<button class="btn" id="loobu">Loobu</button>' : ''}
      </div>
    </div>
    <h2>Objektid (${l.length})</h2>
    ${l.length ? `<div class="nav-list">${l.map((o, i) => `
      <div class="obj-row">
        <span class="nr-text"><span class="t">${esc(o.nimi)}</span>${o.aadress ? `<a class="d" href="${esc(mapUrl(o.aadress))}" target="_blank" rel="noopener">${esc(o.aadress)}</a>` : ''}</span>
        <button class="btn" data-muuda="${i}" aria-label="Muuda">${ico('pliiats')}</button>
        <button class="btn danger" data-del="${i}" aria-label="Kustuta">${ico('prugi')}</button>
      </div>`).join('')}</div>` : '<p class="note">Objekte pole veel. Lisa esimene üleval.</p>'}
    <p class="note">Siin olevad objektid on valikus päevikus, kuludes, tööriistadel, nimekirjas, pakkumistes ja kalkulaatorites.</p>`;
  const $ = (q) => el.querySelector('#' + q);
  kohtVali($('aadress'));
  $('salv').onclick = async () => {
    const nimi = $('nimi').value.trim(), aadress = $('aadress').value.trim();
    if (!nimi) return $('nimi').focus();
    if (l.some((o) => o !== m && sama(o.nimi, nimi))) return alert(`Objekt „${nimi}“ on juba olemas.`);
    if (m) {
      const vana = m.nimi;
      $('salv').disabled = true;
      m.nimi = nimi; m.aadress = aadress; kirjuta(l);
      try { if (vana !== nimi) await nimetaYmber(vana, nimi); } catch { toast('Nimi muudetud, aga kõiki vanu kirjeid ei saanud uuendada', 'err'); }
      muudan = null;
    } else lisa(nimi, aadress);
    toast(m ? 'Objekt salvestatud' : `Objekt lisatud: ${nimi}`);
    if (el.isConnected) render(el);
  };
  if (m) $('loobu').onclick = () => { muudan = null; render(el); };
  el.querySelectorAll('[data-muuda]').forEach((b) => (b.onclick = () => { kirjuta(l); muudan = l[+b.dataset.muuda].id; render(el); window.scrollTo(0, 0); }));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const o = l[+b.dataset.del];
    const t = tooriistad().filter((x) => x.asukoht === 'objekt' && sama(x.kohtLisa || '', o.nimi)).length;
    if (!confirm(`Kustutan objekti „${o.nimi}“ valikust?\n\nPäeviku kirjed ja tšekid jäävad alles.${t ? `\n\nNB! Sellel objektil on kirjas ${t} tööriist${t > 1 ? 'a' : ''}.` : ''}`)) return;
    kirjuta(l.filter((x) => x !== o));
    if (muudan === o.id) muudan = null;
    toast(`Kustutatud: ${o.nimi}`); render(el);
  }));
}

export default { id: 'objektid', icon: 'asukoht', title: 'Objektid', desc: 'Lisa, muuda, kustuta', render(el) { muudan = null; render(el); } };
