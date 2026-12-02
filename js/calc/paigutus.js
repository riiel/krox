// Plaatide paigutus joonisega: sein või põrand, avad (uks, aken), väljalõiked (välisnurk, vann),
// joondus keskele / ava järgi, muster (otse, ½ ja ⅓ nihkega), lõigete kontroll ja plaatide arv.
import { ico } from '../icons.js';
import { num, load, save } from '../util.js';
import { addMany } from '../ostud/store.js';
import { shareFile } from '../docx.js';

const KEY = 'joonised';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (v) => { const x = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

const UUS = () => ({ id: uid(), nimi: 'Sein 1', tyyp: 'sein', W: '2400', H: '2600', aavad: [], tw: '600', th: '600', j: '2', muster: '0', min: '30',
  ax: { ref: 'pind', mode: 'vuuk' }, ay: { ref: 'pind', mode: 'algus' }, dx: 0, dy: 0 });
const LIIGID = {
  uks: { n: 'Uks', ikoon: '▯', def: (W, H, t) => ({ x: 200, y: 0, w: 900, h: t === 'sein' ? 2100 : 300 }) },
  aken: { n: 'Aken', def: () => ({ x: 600, y: 1000, w: 1200, h: 1200 }) },
  nurk: { n: 'Välisnurk / väljalõige', def: (W, H) => ({ x: Math.max(0, W - 800), y: Math.max(0, H - 800), w: 800, h: 800 }) },
  muu: { n: 'Vann / dušš / muu', def: () => ({ x: 0, y: 0, w: 1700, h: 700 }) },
};
const MUSTER = [['0', 'Otse'], ['0.5', '½ nihe'], ['0.333', '⅓ nihe']];
const MODES = [['vuuk', 'Vuuk keskel'], ['plaat', 'Plaat keskel'], ['algus', 'Täis algusest'], ['lopp', 'Täis lõpust']];

// ---------- arvutus ----------
function origin(ax, a, b, t, j) {
  const c = (a + b) / 2;
  if (ax === 'vuuk') return c + j / 2;
  if (ax === 'plaat') return c - t / 2;
  if (ax === 'lopp') return b - t;
  return a;
}
function refRange(ref, J, telg) {
  if (ref === 'pind') return telg === 'x' ? [0, n(J.W)] : [0, n(J.H)];
  const a = J.aavad.find((x) => x.id === ref);
  if (!a) return telg === 'x' ? [0, n(J.W)] : [0, n(J.H)];
  return telg === 'x' ? [n(a.x), n(a.x) + n(a.w)] : [n(a.y), n(a.y) + n(a.h)];
}
const ov = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

export function arvuta(J, ax = J.ax, ay = J.ay, dx = J.dx, dy = J.dy) {
  const W = n(J.W), H = n(J.H), tw = n(J.tw), th = n(J.th), j = n(J.j);
  if (!(W > 0 && H > 0 && tw > 0 && th > 0)) return null;
  const px = tw + j, py = th + j, shift = n(J.muster);
  const [xa, xb] = refRange(ax.ref, J, 'x'), [ya, yb] = refRange(ay.ref, J, 'y');
  const x0 = origin(ax.mode, xa, xb, tw, j) + (dx || 0);
  const y0 = origin(ay.mode, ya, yb, th, j) + (dy || 0);
  const augud = J.aavad.map((a) => ({ x0: n(a.x), y0: n(a.y), x1: n(a.x) + n(a.w), y1: n(a.y) + n(a.h) })).filter((a) => a.x1 > a.x0 && a.y1 > a.y0);
  const tiles = [];
  const r0 = Math.floor((0 - y0) / py) - 1, r1 = Math.ceil((H - y0) / py) + 1;
  let taisi = 0, loike = 0, minLoige = Infinity, kitsad = 0;
  for (let r = r0; r <= r1; r++) {
    const ty = y0 + r * py;
    if (ty >= H || ty + th <= 0) continue;
    const off = shift ? (((r * shift) % 1) + 1) % 1 * px : 0;
    const c0 = Math.floor((0 - x0 - off) / px) - 1, c1 = Math.ceil((W - x0 - off) / px) + 1;
    for (let c = c0; c <= c1; c++) {
      const tx = x0 + off + c * px;
      if (tx >= W || tx + tw <= 0) continue;
      // lõige pinna piiridega
      const cx0 = Math.max(0, tx), cx1 = Math.min(W, tx + tw), cy0 = Math.max(0, ty), cy1 = Math.min(H, ty + th);
      if (cx1 - cx0 < 0.5 || cy1 - cy0 < 0.5) continue;
      let pind = (cx1 - cx0) * (cy1 - cy0);
      let mitte = Infinity;
      for (const a of augud) {
        const o = ov(cx0, cx1, a.x0, a.x1) * ov(cy0, cy1, a.y0, a.y1);
        if (o > 0) {
          pind -= o;
          // kitsaim allesjääv riba ava kõrval
          [a.x0 - cx0, cx1 - a.x1, a.y0 - cy0, cy1 - a.y1].forEach((s) => { if (s > 0.5) mitte = Math.min(mitte, s); });
        }
      }
      if (pind < tw * th * 0.002) continue;
      const full = pind > tw * th - 1;
      const mõõt = Math.min(cx1 - cx0, cy1 - cy0, mitte);
      const kitsas = !full && mõõt < Math.min(tw, th) * n(J.min) / 100;
      if (full) taisi++; else { loike++; minLoige = Math.min(minLoige, mõõt); if (kitsas) kitsad++; }
      tiles.push({ tx, ty, cx0, cx1, cy0, cy1, full, kitsas, auk: mitte < Infinity });
    }
  }
  const avadePind = augud.reduce((s, a) => s + ov(0, W, a.x0, a.x1) * ov(0, H, a.y0, a.y1), 0);
  // servatükid (otse mustri puhul): vasak/all = esimese täisplaadi ees, parem/üleval = viimane tükk
  const mX = ((x0 % px) + px) % px, mY = ((y0 % py) + py) % py;
  const servad = {
    vasak: mX - j > 0.5 ? mX - j : tw,
    parem: Math.min(tw, (W - x0) - Math.floor((W - x0) / px) * px) || tw,
    all: mY - j > 0.5 ? mY - j : th,
    yles: Math.min(th, (H - y0) - Math.floor((H - y0) / py) * py) || th,
  };
  // esimese täisplaadi serv (märgistamiseks)
  const algX = mX, algY = mY;
  return { W, H, tw, th, j, tiles, taisi, loike, kitsad, minLoige: minLoige === Infinity ? 0 : minLoige, m2: (W * H - avadePind) / 1e6, servad, algX, algY, shift };
}

function parim(J) {
  const refs = ['pind', ...J.aavad.map((a) => a.id)];
  let best = null;
  for (const rx of refs) for (const [mx] of MODES) for (const ry of refs) for (const [my] of MODES) {
    const ax = { ref: rx, mode: mx }, ay = { ref: ry, mode: my };
    const r = arvuta(J, ax, ay, 0, 0);
    if (!r) continue;
    const skoor = (r.loike ? r.minLoige : 1e6) - r.kitsad * 1000 - r.loike * 0.5 + (rx === 'pind' ? 1 : 0) + (ry === 'pind' ? 1 : 0);
    if (!best || skoor > best.skoor) best = { skoor, ax, ay };
  }
  return best;
}

// ---------- joonis ----------
function svg(J, R, laius = 360) {
  const pad = 26;
  const s = Math.min((laius - pad * 2) / R.W, 420 / R.H);
  const w = R.W * s + pad * 2, h = R.H * s + pad * 2;
  const X = (x) => pad + x * s, Y = (y) => pad + (R.H - y) * s; // y alt üles
  const id = 'c' + J.id;
  const augud = J.aavad.map((a) => `<rect x="${X(n(a.x))}" y="${Y(n(a.y) + n(a.h))}" width="${n(a.w) * s}" height="${n(a.h) * s}"/>`).join('');
  const tl = R.tiles.map((t) => `<rect x="${X(t.tx)}" y="${Y(t.ty + R.th)}" width="${R.tw * s}" height="${R.th * s}" class="${t.full ? 'pf' : t.kitsas ? 'pk' : 'pc'}"/>`).join('');
  const silt = (x, y, txt, rot = 0) => `<text x="${x}" y="${y}" ${rot ? `transform="rotate(${rot} ${x} ${y})"` : ''} class="pl">${txt}</text>`;
  const aSildid = J.aavad.map((a) => {
    const cx = X(n(a.x) + n(a.w) / 2), cy = Y(n(a.y) + n(a.h) / 2);
    return `<text x="${cx}" y="${cy + 4}" class="pa">${esc(a.nimi || LIIGID[a.liik]?.n || '')}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" class="pj-svg" xmlns="http://www.w3.org/2000/svg">
    <style>.pf{fill:#e8e2d4;stroke:#7d7563;stroke-width:.6}.pc{fill:#d9b86a;stroke:#7d7563;stroke-width:.6}.pk{fill:#e06a5a;stroke:#7d7563;stroke-width:.6}
    .pl{font:600 11px system-ui,sans-serif;fill:#9a9a9a;text-anchor:middle}.pa{font:600 11px system-ui,sans-serif;fill:#ddd;text-anchor:middle}</style>
    <defs><clipPath id="${id}"><rect x="${X(0)}" y="${Y(R.H)}" width="${R.W * s}" height="${R.H * s}"/></clipPath>
      <pattern id="h${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#222"/><line x1="0" y1="0" x2="0" y2="6" stroke="#444" stroke-width="2"/></pattern></defs>
    <rect x="${X(0)}" y="${Y(R.H)}" width="${R.W * s}" height="${R.H * s}" fill="#1a1a1a"/>
    <g clip-path="url(#${id})">${tl}<g fill="url(#h${id})" stroke="#888" stroke-width="1">${augud}</g></g>
    <rect x="${X(0)}" y="${Y(R.H)}" width="${R.W * s}" height="${R.H * s}" fill="none" stroke="#c4a96b" stroke-width="1.6"/>
    ${aSildid}
    ${silt(X(R.W / 2), 15, num(R.W, 0) + ' mm')}
    ${silt(12, Y(R.H / 2), num(R.H, 0) + ' mm', -90)}
  </svg>`;
}

// ---------- vaade ----------
export default {
  id: 'paigutus',
  icon: 'paigutus',
  short: 'Paigutus',
  title: 'Plaatide paigutus',
  desc: 'Joonis: avad, välisnurgad, muster',
  render(el) {
    const st = load(KEY, { list: [], akt: null });
    if (!st.list.length) { const u = UUS(); st.list.push(u); st.akt = u.id; }
    let J = st.list.find((x) => x.id === st.akt) || st.list[0];
    const salv = () => { st.akt = J.id; save(KEY, st); };

    const draw = () => {
      const R = arvuta(J);
      el.innerHTML = `
        <div class="row" style="align-items:center">
          <select id="valik">${st.list.map((x) => `<option value="${x.id}" ${x.id === J.id ? 'selected' : ''}>${esc(x.nimi)}</option>`).join('')}</select>
          <div class="actions" style="margin:0"><button class="btn small" id="uus">${ico('lisa')}Uus</button><button class="btn small" id="kopi">${ico('kopeeri')}</button></div>
        </div>

        <div class="card" style="margin-top:10px">
          <div class="row">
            <div><label>Nimi</label><input id="nimi" value="${esc(J.nimi)}"></div>
            <div><label>Pind</label><div class="seg" id="tyyp"><button data-v="sein">Sein</button><button data-v="porand">Põrand</button></div></div>
          </div>
          <div class="row">
            <div><label>Laius (mm)</label><input id="W" inputmode="decimal" value="${esc(J.W)}"></div>
            <div><label>${J.tyyp === 'sein' ? 'Kõrgus' : 'Pikkus'} (mm)</label><input id="H" inputmode="decimal" value="${esc(J.H)}"></div>
          </div>
          <div class="row3">
            <div><label>Plaat L (mm)</label><input id="tw" inputmode="decimal" value="${esc(J.tw)}"></div>
            <div><label>Plaat K (mm)</label><input id="th" inputmode="decimal" value="${esc(J.th)}"></div>
            <div><label>Vuuk (mm)</label><input id="j" inputmode="decimal" value="${esc(J.j)}"></div>
          </div>
        </div>

        <h2>Avad ja väljalõiked</h2>
        <div id="aavad">${J.aavad.map((a, i) => `
          <div class="card pj-ava" data-i="${i}">
            <div class="row" style="align-items:center"><input data-f="nimi" value="${esc(a.nimi)}"><button class="btn small" data-x>${ico('prugi')}</button></div>
            <div class="pj-4">
              <div><label>Vasakult</label><input data-f="x" inputmode="decimal" value="${esc(a.x)}"></div>
              <div><label>${J.tyyp === 'sein' ? 'Põrandast' : 'Alt'}</label><input data-f="y" inputmode="decimal" value="${esc(a.y)}"></div>
              <div><label>Laius</label><input data-f="w" inputmode="decimal" value="${esc(a.w)}"></div>
              <div><label>${J.tyyp === 'sein' ? 'Kõrgus' : 'Pikkus'}</label><input data-f="h" inputmode="decimal" value="${esc(a.h)}"></div>
            </div>
          </div>`).join('')}</div>
        <div class="pj-add">${Object.entries(LIIGID).map(([k, v]) => `<button class="btn small" data-add="${k}">+ ${v.n}</button>`).join('')}</div>

        <h2>Paigutus</h2>
        <div class="card">
          <label style="margin-top:0">Muster</label>
          <div class="seg" id="muster">${MUSTER.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</div>
          <label>Laiuses joonda</label>
          <div class="row"><select id="axr">${refOpts(J, 'x')}</select><select id="axm">${MODES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
          <label>${J.tyyp === 'sein' ? 'Kõrguses' : 'Pikkuses'} joonda</label>
          <div class="row"><select id="ayr">${refOpts(J, 'y')}</select><select id="aym">${MODES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>
          <div class="actions" style="margin-top:10px"><button class="btn primary" id="parim">${ico('otsi')}Leia parim</button><button class="btn" id="null">Nihe 0</button></div>
        </div>

        <div class="pj-wrap" id="pj">${R ? svg(J, R) : '<p class="note">Sisesta mõõdud.</p>'}</div>
        <p class="note" style="margin-top:4px">Lohista joonisel sõrmega, et plaate nihutada${J.dx || J.dy ? ` (nihe ${num(J.dx, 0)} / ${num(J.dy, 0)} mm)` : ''}. <span class="pj-leg"><i class="f"></i>täis <i class="c"></i>lõigatud <i class="k"></i>liiga kitsas</span></p>
        <div class="result" id="out">${R ? tulemus(J, R) : ''}</div>
        <div class="row" style="margin-top:8px"><div><label>Min. lõige (% plaadist)</label><input id="min" inputmode="decimal" value="${esc(J.min)}"></div><div><label>Varu (%)</label><input id="varu" inputmode="decimal" value="${esc(J.varu ?? '10')}"></div></div>
        <div class="actions" style="margin-top:12px">
          <button class="btn" id="jaga">${ico('jaga')}Jaga joonist</button>
          <button class="btn" id="list">${ico('ostukorv')}Nimekirja</button>
        </div>
        <button class="btn danger" id="kustuta" style="width:100%;margin-top:8px">${ico('prugi')}Kustuta see joonis</button>
        <p class="note" id="msg"></p>`;
      bind(R);
    };

    function refOpts(J, telg) {
      return [['pind', telg === 'x' ? 'Pinna järgi' : 'Pinna järgi'], ...J.aavad.map((a) => [a.id, (a.nimi || 'Ava') + ' järgi'])]
        .map(([v, t]) => `<option value="${v}" ${(telg === 'x' ? J.ax.ref : J.ay.ref) === v ? 'selected' : ''}>${esc(t)}</option>`).join('');
    }
    function tulemus(J, R) {
      const varu = 1 + n(J.varu ?? 10) / 100;
      const kokku = R.taisi + R.loike;
      const telgX = J.ax.ref === 'pind' ? 'vasakust seinast' : 'vasakust seinast';
      return [
        ['Täisplaate', `${R.taisi} tk`],
        ['Lõigatud tükke', `${R.loike} tk`],
        ['Väikseim lõige', R.loike ? `${num(R.minLoige, 0)} mm${R.kitsad ? ` ✗ (${R.kitsad} liiga kitsast)` : ' ✓'}` : '—', true],
        ['Servad: vasak / parem', R.shift ? 'muster nihkega' : `${num(R.servad.vasak, 0)} / ${num(R.servad.parem, 0)} mm`],
        [`Servad: ${J.tyyp === 'sein' ? 'all / üleval' : 'ees / taga'}`, `${num(R.servad.all, 0)} / ${num(R.servad.yles, 0)} mm`],
        ['Märgi täisplaadi serv', `${num(R.algX, 0)} mm ${telgX}, ${num(R.algY, 0)} mm ${J.tyyp === 'sein' ? 'põrandast' : 'alt'}`],
        ['Plaaditav pind', `${num(R.m2, 2)} m²`],
        [`Plaate kokku (+${num(n(J.varu ?? 10), 0)}%)`, `${Math.ceil(kokku * varu)} tk`, true],
      ].map(([a, b, big]) => `<div class="line${big ? ' big' : ''}"><span>${a}</span><b>${b}</b></div>`).join('');
    }

    function bind(R) {
      const $ = (id) => el.querySelector('#' + id);
      $('valik').onchange = () => { J = st.list.find((x) => x.id === $('valik').value); salv(); draw(); };
      $('uus').onclick = () => { const u = UUS(); u.nimi = `${J.tyyp === 'sein' ? 'Sein' : 'Põrand'} ${st.list.length + 1}`; u.tyyp = J.tyyp; u.tw = J.tw; u.th = J.th; u.j = J.j; st.list.push(u); J = u; salv(); draw(); };
      $('kopi').onclick = () => { const c = JSON.parse(JSON.stringify(J)); c.id = uid(); c.nimi = J.nimi + ' (koopia)'; c.aavad.forEach((a) => (a.id = uid())); st.list.push(c); J = c; salv(); draw(); };
      el.querySelectorAll('#tyyp button').forEach((b) => { b.classList.toggle('on', b.dataset.v === J.tyyp); b.onclick = () => { J.tyyp = b.dataset.v; salv(); draw(); }; });
      el.querySelectorAll('#muster button').forEach((b) => { b.classList.toggle('on', b.dataset.v === String(J.muster)); b.onclick = () => { J.muster = b.dataset.v; salv(); draw(); }; });
      $('axm').value = J.ax.mode; $('aym').value = J.ay.mode;
      const live = () => { salv(); const R2 = arvuta(J); $('pj').innerHTML = R2 ? svg(J, R2) : ''; $('out').innerHTML = R2 ? tulemus(J, R2) : ''; bindDrag(); };
      ['nimi', 'W', 'H', 'tw', 'th', 'j', 'min', 'varu'].forEach((f) => $(f).addEventListener('input', () => { J[f] = $(f).value; live(); }));
      $('nimi').addEventListener('change', () => draw());
      $('axr').onchange = () => { J.ax.ref = $('axr').value; J.dx = 0; live(); };
      $('ayr').onchange = () => { J.ay.ref = $('ayr').value; J.dy = 0; live(); };
      $('axm').onchange = () => { J.ax.mode = $('axm').value; J.dx = 0; live(); };
      $('aym').onchange = () => { J.ay.mode = $('aym').value; J.dy = 0; live(); };
      $('null').onclick = () => { J.dx = 0; J.dy = 0; draw(); salv(); };
      $('parim').onclick = () => { const p = parim(J); if (p) { J.ax = p.ax; J.ay = p.ay; J.dx = 0; J.dy = 0; salv(); draw(); $('msg').textContent = 'Valitud paigutus, kus lõiked on kõige laiemad.'; } };
      el.querySelectorAll('.pj-ava').forEach((c) => {
        const a = J.aavad[+c.dataset.i];
        c.querySelectorAll('[data-f]').forEach((i) => i.addEventListener('input', () => { a[i.dataset.f] = i.value; live(); }));
        c.querySelector('[data-f=nimi]').addEventListener('change', () => draw());
        c.querySelector('[data-x]').onclick = () => { J.aavad.splice(+c.dataset.i, 1); if (J.ax.ref === a.id) J.ax.ref = 'pind'; if (J.ay.ref === a.id) J.ay.ref = 'pind'; salv(); draw(); };
      });
      el.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => {
        const L = LIIGID[b.dataset.add];
        const d = L.def(n(J.W), n(J.H), J.tyyp);
        J.aavad.push({ id: uid(), liik: b.dataset.add, nimi: L.n.split(' /')[0], x: String(d.x), y: String(d.y), w: String(d.w), h: String(d.h) });
        salv(); draw();
        el.querySelector('.pj-ava:last-child [data-f=x]')?.focus();
      }));
      $('jaga').onclick = async () => {
        const R2 = arvuta(J); if (!R2) return;
        try { const blob = await png(J, R2); await shareFile(blob, `${J.nimi || 'paigutus'}.png`); } catch (e) { $('msg').textContent = 'Jagamine ebaõnnestus: ' + e.message; }
      };
      $('list').onclick = () => {
        const R2 = arvuta(J); if (!R2) return;
        const tk = Math.ceil((R2.taisi + R2.loike) * (1 + n(J.varu ?? 10) / 100));
        const l = addMany(J.nimi || 'Üldine', [{ nimi: `Plaat ${num(n(J.tw), 0)}×${num(n(J.th), 0)} (${J.nimi})`, kogus: tk, yhik: 'tk' }]);
        $('msg').innerHTML = `✓ Lisatud ${tk} plaati nimekirja „${esc(l.nimi)}“. <a href="#/ostud" style="color:var(--accent)">Ava →</a>`;
      };
      $('kustuta').onclick = () => {
        if (!confirm(`Kustutan joonise „${J.nimi}“?`)) return;
        st.list = st.list.filter((x) => x.id !== J.id);
        if (!st.list.length) st.list.push(UUS());
        J = st.list[0]; salv(); draw();
      };
      bindDrag();
    }

    // lohistamine nihutab plaate
    function bindDrag() {
      const svgEl = el.querySelector('.pj-svg');
      if (!svgEl) return;
      svgEl.style.touchAction = 'none';
      let s0 = null;
      svgEl.onpointerdown = (e) => {
        const R = arvuta(J); if (!R) return;
        const rect = svgEl.getBoundingClientRect();
        const vb = svgEl.viewBox.baseVal;
        const k = (vb.width / rect.width) / ((vb.width - 52) / R.W); // px → mm
        s0 = { x: e.clientX, y: e.clientY, dx: J.dx || 0, dy: J.dy || 0, k };
        svgEl.setPointerCapture(e.pointerId);
      };
      svgEl.onpointermove = (e) => {
        if (!s0) return;
        J.dx = Math.round(s0.dx + (e.clientX - s0.x) * s0.k);
        J.dy = Math.round(s0.dy - (e.clientY - s0.y) * s0.k);
        const R = arvuta(J);
        if (R) { el.querySelector('#pj').innerHTML = svg(J, R); el.querySelector('#out').innerHTML = tulemus(J, R); bindDrag(); el.querySelector('.pj-svg').setPointerCapture?.(e.pointerId); }
      };
      svgEl.onpointerup = svgEl.onpointercancel = () => { if (s0) { s0 = null; salv(); } };
    }

    draw();
  },
};

// Joonis PNG-ks jagamiseks (valge taustaga, mõõtude ja kokkuvõttega)
async function png(J, R) {
  const W = 1200;
  const s = svg(J, R, W).replace('width="100%"', `width="${W}"`).replace('fill="#1a1a1a"', 'fill="#ffffff"').replace(/#9a9a9a/g, '#333').replace('fill:#ddd', 'fill:#222')
    .replace('<rect width="6" height="6" fill="#222"/>', '<rect width="6" height="6" fill="#f0f0f0"/>').replace('stroke="#444"', 'stroke="#bbb"');
  const img = new Image();
  const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('joonis')); img.src = url; });
  const extra = 160;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height + extra;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0);
  x.fillStyle = '#222'; x.font = '600 30px system-ui, sans-serif';
  x.fillText(`${J.nimi} · ${num(R.W, 0)} × ${num(R.H, 0)} mm · plaat ${num(R.tw, 0)}×${num(R.th, 0)}, vuuk ${num(R.j, 1)} mm`, 30, img.height + 45);
  x.font = '26px system-ui, sans-serif';
  x.fillText(`Täisplaate ${R.taisi}, lõigatud ${R.loike}, väikseim lõige ${num(R.minLoige, 0)} mm`, 30, img.height + 90);
  x.fillText(`Märgi täisplaadi serv ${num(R.algX, 0)} mm vasakult, ${num(R.algY, 0)} mm ${J.tyyp === 'sein' ? 'põrandast' : 'alt'}`, 30, img.height + 130);
  URL.revokeObjectURL(url);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
