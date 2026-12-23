// Loodis (vaterpass) telefoni anduritega: automaatne asend, kalibreerimine 180° pööramisega,
// kraadid / % / suhe / mm pikkuse kohta, helisignaal, lukustus, salvestatud mõõtmised, kaamera tõelise vertikaaliga.
import { ico } from '../icons.js';
import { load, save } from '../util.js';
import { toast } from '../toast.js';
import { isNative, saveToPhone } from '../native.js';
import { shareFile } from '../docx.js';
import * as paevik from '../paevik/store.js';

const DEG = 180 / Math.PI;
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',').replace('-0,0', '0,0');
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ASEND = { flat: 'Ekraan üleval', flatDown: 'Ekraan all', bottom: 'Alumine serv', top: 'Ülemine serv', left: 'Vasak pikk külg', right: 'Parem pikk külg' };

let cleanup = null;

export default {
  id: 'vaterpass',
  icon: 'vaterpass',
  short: 'Loodis',
  title: 'Loodis',
  desc: 'Kalle kraadides, % ja mm, kalibreerimine, heli',
  render(el) {
    if (cleanup) cleanup();
    const st = load('vaterpass2', { mode: 'auto', L: 1, tol: 0.1, heli: false, kal: {} });
    let mootmised = (() => { try { const v = JSON.parse(localStorage.getItem('krox.loodis')); return Array.isArray(v) ? v : []; } catch { return []; } })();

    el.innerHTML = `
      <div class="seg vp-modes" id="mode">
        <button data-v="auto">Auto</button><button data-v="serv">Serval</button><button data-v="lame">Lamedalt</button><button data-v="kaamera">${ico('kaamera')}</button>
      </div>
      <div id="main">
        <div class="vp2">
          <div class="vp2-top"><span id="asend" class="vp2-asend"></span><span id="lukk" class="vp2-lukk" hidden></span></div>
          <div class="vp2-deg" id="deg">—</div>
          <div class="vp2-tube" id="tube"><i class="t1"></i><i class="t2"></i><div class="vp2-bub" id="b1"></div></div>
          <div class="vp2-disc" id="disc">
            <i class="r r10"></i><i class="r r5"></i><i class="r r2"></i><i class="r r1"></i>
            <span class="lab l10">10°</span><span class="lab l5">5°</span><span class="lab l2">2°</span>
            <div class="vp2-bub" id="b2"></div>
          </div>
          <div class="vp2-dir" id="dir">Pane telefon pinnale</div>
          <div class="vp2-xy" id="xy" hidden><div><b id="xv">0,0°</b><small id="xt">↔ vasak–parem</small></div><div><b id="yv">0,0°</b><small id="yt">↕ üles–alla</small></div></div>
          <div class="vp2-chips">
            <div><b id="c1">0,0°</b><small>kraadid</small></div>
            <div><b id="c2">0,0 %</b><small>kalle</small></div>
            <div><b id="c3">—</b><small>suhe</small></div>
            <button id="cL"><b id="c4">0 mm</b><small id="c4t">1 m kohta ✎</small></button>
          </div>
        </div>
        <div class="vp2-btns">
          <button class="btn" id="nulli">${ico('otsi')}Kalibreeri</button>
          <button class="btn ${st.heli ? 'primary' : ''}" id="heli">🔊</button>
          <button class="btn" id="salv">${ico('salvesta')}</button>
          <button class="btn primary" id="lukusta">Lukusta</button>
        </div>
        <div id="kalBox"></div>
        <h2>Mõõtmised</h2>
        <div id="list"></div>
      </div>
      <div id="cam" hidden></div>`;
    const $ = (id) => el.querySelector('#' + id);

    // ---------- andur ----------
    let g = null, lukus = null, sai = false, cur = null, ajalugu = [];
    const onMotion = (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x == null) return;
      sai = true;
      const k = 0.12;
      g = g ? { x: g.x + (a.x - g.x) * k, y: g.y + (a.y - g.y) * k, z: g.z + (a.z - g.z) * k } : { x: a.x, y: a.y, z: a.z };
    };
    window.addEventListener('devicemotion', onMotion);
    let wake = null;
    navigator.wakeLock?.request('screen').then((w) => (wake = w)).catch(() => {});

    const scrA = () => (((screen.orientation?.angle ?? window.orientation ?? 0) % 360) + 360) % 360;
    const toScreen = (x, y) => { const a = scrA(); return a === 90 ? [-y, x] : a === 180 ? [-x, -y] : a === 270 ? [y, -x] : [x, y]; };

    function arvuta() {
      if (!g) return null;
      const n = Math.hypot(g.x, g.y, g.z) || 9.81;
      const flatAuto = Math.abs(g.z) / n > 0.75;
      const mode = st.mode === 'auto' ? (flatAuto ? 'lame' : 'serv') : st.mode;
      if (mode === 'lame') {
        const key = g.z >= 0 ? 'flat' : 'flatDown';
        const o = st.kal[key] || { x: 0, y: 0 };
        let rx = Math.atan2(g.x, Math.abs(g.z)) * DEG, ry = Math.atan2(g.y, Math.abs(g.z)) * DEG;
        const [sx, sy] = toScreen(rx - o.x, ry - o.y);
        return { mode, key, raw: { x: rx, y: ry }, x: sx, y: sy, t: Math.hypot(sx, sy) };
      }
      // serval: milline serv on all
      const key = Math.abs(g.y) >= Math.abs(g.x) ? (g.y >= 0 ? 'bottom' : 'top') : (g.x >= 0 ? 'left' : 'right');
      const raw = Math.atan2(g.x, g.y) * DEG; // täisnurk seadme tasandis
      const base = { bottom: 0, left: 90, top: 180, right: -90 }[key];
      let d = raw - base; d = ((d + 540) % 360) - 180;          // kõrvalekalle
      const off = st.kal[key]?.a || 0;
      const corr = d - off;
      // suund ekraanil: parandatud „üles“ vektor ekraani koordinaatides
      const r = (raw - off) / DEG;
      const [sx] = toScreen(Math.sin(r), Math.cos(r));
      return { mode, key, raw: d, a: corr, t: Math.abs(corr), vasakKorgem: sx < 0 };
    }

    // ---------- heli ----------
    let ctx = null, osc = null, gain = null, piiksT = 0;
    const heli = (t) => {
      if (!st.heli || lukus) { if (gain) gain.gain.value = 0; return; }
      if (!ctx) { try { ctx = new AudioContext(); osc = ctx.createOscillator(); gain = ctx.createGain(); osc.frequency.value = 1200; osc.connect(gain).connect(ctx.destination); gain.gain.value = 0; osc.start(); } catch { return; } }
      const now = performance.now();
      if (t <= st.tol) { gain.gain.value = 0.15; return; }          // loodis: ühtlane toon
      const vahe = t > 3 ? 700 : 120 + (t / 3) * 580;                // lähemal → kiirem piiks
      if (now - piiksT > vahe) { piiksT = now; gain.gain.setValueAtTime(0.15, ctx.currentTime); gain.gain.setValueAtTime(0, ctx.currentTime + 0.05); }
    };

    // ---------- kuva ----------
    const disc = (deg) => { const a = Math.min(Math.abs(deg), 10); const r = a <= 1 ? a * 30 : a <= 2 ? 30 + (a - 1) * 25 : a <= 5 ? 55 + (a - 2) * 10 : 85 + (a - 5) * 4; return Math.sign(deg) * r; };
    function kuva(m) {
      const ok = m.t <= st.tol;
      $('deg').textContent = f1(m.t) + '°';
      $('deg').classList.toggle('ok', ok);
      $('asend').textContent = (st.mode === 'auto' ? 'Auto · ' : '') + ASEND[m.key] + (st.kal[m.key] ? ' ✓' : '');
      $('asend').classList.toggle('kal', !!st.kal[m.key]);
      const serv = m.mode === 'serv';
      $('tube').hidden = !serv; $('disc').hidden = serv; $('xy').hidden = serv;
      if (serv) {
        const s = m.vasakKorgem ? -1 : 1;
        $('b1').style.left = `${50 + Math.max(-1, Math.min(1, s * m.t / 3)) * 40}%`;
        $('b1').classList.toggle('ok', ok);
        $('dir').innerHTML = ok ? 'Loodis ✓' : m.vasakKorgem ? '← Vasak ots on kõrgem' : 'Parem ots on kõrgem →';
      } else {
        $('b2').style.transform = `translate(${disc(m.x)}px, ${-disc(m.y)}px)`;
        $('b2').classList.toggle('ok', ok);
        $('xv').textContent = f1(Math.abs(m.x)) + '°'; $('xt').textContent = Math.abs(m.x) < st.tol ? '↔ loodis' : m.x > 0 ? '↔ parem serv kõrgem' : '↔ vasak serv kõrgem';
        $('yv').textContent = f1(Math.abs(m.y)) + '°'; $('yt').textContent = Math.abs(m.y) < st.tol ? '↕ loodis' : m.y > 0 ? '↕ ülaserv kõrgem' : '↕ alaserv kõrgem';
        $('dir').textContent = ok ? 'Loodis ✓' : 'Mull liigub kõrgema serva poole';
      }
      const tan = Math.tan(m.t / DEG);
      $('c1').textContent = f1(m.t) + '°';
      $('c2').textContent = f2(tan * 100) + ' %';
      $('c3').textContent = tan > 0.0005 ? '1 : ' + Math.round(1 / tan) : '—';
      $('c4').textContent = Math.round(tan * st.L * 1000) + ' mm';
      $('c4t').textContent = `${String(st.L).replace('.', ',')} m kohta ✎`;
    }

    let raf = null;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (lukus) return;
      const m = arvuta();
      if (!m) return;
      cur = m;
      ajalugu.push(m); if (ajalugu.length > 40) ajalugu.shift();
      kuva(m); heli(m.t);
    };
    loop();
    setTimeout(() => { if (!sai) $('dir').textContent = 'Andurit ei leitud (töötab telefonis).'; }, 1500);

    // ---------- režiimid ----------
    const setMode = (v) => {
      st.mode = v; save('vaterpass2', st);
      el.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
      $('main').hidden = v === 'kaamera'; $('cam').hidden = v !== 'kaamera';
      if (v === 'kaamera') kaamera(); else stopCam();
    };
    el.querySelectorAll('#mode button').forEach((b) => (b.onclick = () => setMode(b.dataset.v)));

    // ---------- nupud ----------
    $('lukusta').onclick = () => {
      if (lukus) { lukus = null; $('lukusta').textContent = 'Lukusta'; $('lukk').hidden = true; return; }
      if (!cur) return;
      lukus = { ...cur, aeg: new Date() };
      $('lukusta').textContent = 'Vabasta';
      $('lukk').hidden = false; $('lukk').textContent = '🔒 LUKUS · ' + lukus.aeg.toTimeString().slice(0, 5);
      if (gain) gain.gain.value = 0;
    };
    $('heli').onclick = () => {
      st.heli = !st.heli; save('vaterpass2', st);
      $('heli').classList.toggle('primary', st.heli);
      if (!st.heli && gain) gain.gain.value = 0;
      if (st.heli) { ctx?.resume?.(); toast('Heli sees: aeglane piiks kaugel, kiire lähedal, ühtlane toon = loodis'); }
    };
    $('cL').onclick = () => {
      const v = prompt('Pikkus meetrites (nt 1,2 – loodi või laua pikkus):', String(st.L).replace('.', ','));
      const n = parseFloat(String(v || '').replace(',', '.'));
      if (n > 0) { st.L = n; save('vaterpass2', st); if (lukus) kuva(lukus); }
    };

    // kalibreerimine 180° pööramisega (loodis pinda pole vaja)
    const keskmine = () => new Promise((res) => {
      const proov = []; const t0 = performance.now();
      const iv = setInterval(() => {
        const m = arvuta(); if (m) proov.push(m);
        if (performance.now() - t0 > 1500) { clearInterval(iv); res(proov); }
      }, 50);
    });
    $('nulli').onclick = () => {
      const m = cur;
      if (!m) return;
      const box = $('kalBox');
      box.innerHTML = `<div class="card vp2-kal">
        <b>Kalibreerimine: ${ASEND[m.key]}</b>
        <p class="note">1. Pane telefon pinnale ja hoia paigal.<br>2. Vajuta <b>Mõõda 1</b>.<br>3. Pööra telefon <b>samas kohas 180°</b> (otsad vahetavad kohad) ja vajuta <b>Mõõda 2</b>.<br>Pind ei pea olema loodis.</p>
        <div class="actions"><button class="btn primary" id="k1">Mõõda 1</button><button class="btn" id="k2" disabled>Mõõda 2</button><button class="btn" id="kx">Tühista</button></div>
        ${st.kal[m.key] ? `<button class="btn small" id="kdel" style="margin-top:8px">Eemalda selle asendi kalibreering</button>` : ''}
      </div>`;
      let A = null;
      const pane = (proov) => (m.mode === 'serv'
        ? { a: proov.reduce((s, x) => s + x.raw, 0) / proov.length }
        : { x: proov.reduce((s, x) => s + x.raw.x, 0) / proov.length, y: proov.reduce((s, x) => s + x.raw.y, 0) / proov.length });
      $('k1').onclick = async () => { $('k1').textContent = 'Mõõdan…'; A = pane(await keskmine()); $('k1').textContent = '✓ 1'; $('k2').disabled = false; };
      $('k2').onclick = async () => {
        $('k2').textContent = 'Mõõdan…';
        const B = pane(await keskmine());
        st.kal[m.key] = m.mode === 'serv' ? { a: (A.a + B.a) / 2, aeg: Date.now() } : { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, aeg: Date.now() };
        save('vaterpass2', st); box.innerHTML = '';
        toast(`${ASEND[m.key]} kalibreeritud`);
      };
      $('kx').onclick = () => (box.innerHTML = '');
      if ($('kdel')) $('kdel').onclick = () => { delete st.kal[m.key]; save('vaterpass2', st); box.innerHTML = ''; toast('Kalibreering eemaldatud'); };
    };

    // salvestamine
    const joonista = () => {
      $('list').innerHTML = mootmised.length ? `<div class="card vp2-list">${mootmised.slice().reverse().map((x, i) => `
        <div class="vp2-row"><div><b>${f1(x.deg)}°</b> · ${f2(x.pct)} % · ${x.mm} mm/${String(x.L).replace('.', ',')} m
          <small>${new Date(x.aeg).toLocaleString('et-EE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${x.objekt ? ' · ' + esc(x.objekt) : ''}${x.markus ? ' · ' + esc(x.markus) : ''}</small></div>
          <button class="btn small" data-del="${mootmised.length - 1 - i}">${ico('prugi')}</button></div>`).join('')}</div>`
        : '<p class="note">Salvesta mõõtmine nupuga 💾 – lisa märkus ja objekt.</p>';
      el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { mootmised.splice(+b.dataset.del, 1); save('loodis', mootmised); joonista(); }));
    };
    joonista();
    $('salv').onclick = () => {
      const m = lukus || cur; if (!m) return;
      const markus = prompt('Märkus (nt „Köögi tööpind, vasak nurk“):', '');
      if (markus === null) return;
      const tan = Math.tan(m.t / DEG);
      mootmised.push({ aeg: Date.now(), deg: m.t, pct: tan * 100, mm: Math.round(tan * st.L * 1000), L: st.L, asend: ASEND[m.key], markus, objekt: paevik.objektid().slice(-1)[0] || '' });
      save('loodis', mootmised); joonista(); toast('Mõõtmine salvestatud');
    };

    // ---------- kaamera tõelise vertikaaliga ----------
    let stream = null, camRaf = null;
    function stopCam() { cancelAnimationFrame(camRaf); stream?.getTracks().forEach((t) => t.stop()); stream = null; }
    async function kaamera() {
      $('cam').innerHTML = `<div class="vp2-cam"><video playsinline muted></video><canvas></canvas>
        <div class="vp2-camdeg" id="camdeg">0,0°</div>
        <div class="vp2-cambar"><button class="btn" id="camPilt">${ico('kaamera')}Pildista</button></div></div>
        <p class="note">Kuldne joon on tõeline vertikaal (loodijoon). Võrdle seda posti, seina või ukseleng­iga. Pildile lisatakse kalle, kuupäev ja objekt.</p>`;
      const video = $('cam').querySelector('video'), cv = $('cam').querySelector('canvas'), cx = cv.getContext('2d');
      try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false }); }
      catch (e) { $('camdeg').textContent = 'Kaamera ei avanenud'; return; }
      video.srcObject = stream; await video.play().catch(() => {});
      const nurk = () => { if (!g) return 0; const [sx, sy] = toScreen(g.x, g.y); return Math.atan2(sx, sy); }; // ekraani pööre
      const joon = (c, w, h, a) => {
        c.save(); c.translate(w / 2, h / 2); c.rotate(-a);
        c.strokeStyle = '#d4af37'; c.lineWidth = Math.max(2, w / 300); c.shadowColor = '#000'; c.shadowBlur = 4;
        c.beginPath(); c.moveTo(0, -h); c.lineTo(0, h); c.stroke();
        c.lineWidth /= 1.5; c.beginPath(); c.moveTo(-w / 30, 0); c.lineTo(w / 30, 0); c.stroke();
        c.restore();
      };
      const tick = () => {
        camRaf = requestAnimationFrame(tick);
        const r = cv.getBoundingClientRect(); cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio;
        cx.clearRect(0, 0, cv.width, cv.height);
        const a = nurk(); joon(cx, cv.width, cv.height, a);
        $('camdeg').textContent = 'telefon ' + f1(Math.abs(a * DEG)) + '°';
      };
      tick();
      $('camPilt').onclick = async () => {
        const w = video.videoWidth, h = video.videoHeight; if (!w) return;
        const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d');
        x.drawImage(video, 0, 0, w, h);
        joon(x, w, h, nurk());
        const d = new Date(), obj = paevik.objektid().slice(-1)[0] || '';
        const rida1 = `KROX OÜ · ${d.toLocaleDateString('et-EE')} ${d.toTimeString().slice(0, 5)}`, rida2 = `Telefoni kalle ${f1(Math.abs(nurk() * DEG))}° · ${obj}`;
        const fs = Math.round(w / 40);
        x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(0, h - fs * 3.4, w, fs * 3.4);
        x.fillStyle = '#fff'; x.font = `600 ${fs}px system-ui, sans-serif`;
        x.fillText(rida1, fs, h - fs * 1.9); x.fillText(rida2, fs, h - fs * 0.6);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const name = `loodis-${d.toISOString().slice(0, 16).replace(/[:T]/g, '-')}.jpg`;
        try {
          if (isNative) { const k = await saveToPhone([{ blob, name }], 'KROX-loodis'); toast(`Pilt salvestatud: ${k}`); }
          else await shareFile(blob, name);
        } catch (e) { toast('Ei õnnestunud: ' + (e.message || e), 'err'); }
      };
    }

    // ---------- koristus ----------
    const lahku = () => {
      cancelAnimationFrame(raf); stopCam();
      window.removeEventListener('devicemotion', onMotion);
      try { osc?.stop(); ctx?.close(); } catch { /* */ }
      wake?.release?.().catch(() => {});
      window.removeEventListener('hashchange', onHash);
      document.body.classList.remove('vp-on');
      cleanup = null;
    };
    const onHash = () => { if (!location.hash.startsWith('#/vaterpass')) lahku(); };
    window.addEventListener('hashchange', onHash);
    cleanup = lahku;
    document.body.classList.add('vp-on');
    setMode(st.mode);
  },
};
