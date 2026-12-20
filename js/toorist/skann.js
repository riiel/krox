// QR-skanner: kaamera → leiab „KROX-06“ → avab tööriista. Loeb ka tagurpidi (hele kood tumedal teibil).
let jsqrP = null;
const jsQR = () => jsqrP || (jsqrP = new Promise((res, rej) => {
  if (window.jsQR) return res(window.jsQR);
  const s = document.createElement('script');
  s.src = 'js/vendor/jsQR.js';
  s.onload = () => res(window.jsQR);
  s.onerror = () => rej(new Error('QR-lugeja laadimine ebaõnnestus'));
  document.head.append(s);
}));

// onLeid(tekst) → true kui sobis (skanner suletakse)
export async function skanni(onLeid) {
  const wrap = document.createElement('div');
  wrap.className = 'qr-wrap';
  wrap.innerHTML = `<video playsinline muted></video><div class="qr-frame"></div>
    <div class="qr-hint">Suuna kaamera tööriista sildile</div>
    <button class="qr-x" aria-label="Sulge">✕</button>`;
  document.body.append(wrap);
  const video = wrap.querySelector('video');
  let stream = null, stop = false, timer = null;
  const close = () => {
    stop = true; clearTimeout(timer);
    stream?.getTracks().forEach((tr) => tr.stop());
    wrap.remove();
    window.removeEventListener('hashchange', close);
  };
  wrap.querySelector('.qr-x').onclick = close;
  window.addEventListener('hashchange', close);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    wrap.querySelector('.qr-hint').textContent = 'Kaamera ei avanenud: ' + (e.name === 'NotAllowedError' ? 'luba kaamera kasutamine' : e.message);
    return close;
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  const det = 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
  const lugeja = await jsQR().catch(() => null);
  const c = document.createElement('canvas');
  const x = c.getContext('2d', { willReadFrequently: true });
  let vahel = 0;
  const tsykkel = async () => {
    if (stop) return;
    if (video.readyState >= 2) {
      const w = video.videoWidth, h = video.videoHeight;
      const s = Math.min(1, 720 / Math.max(w, h));
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      x.drawImage(video, 0, 0, c.width, c.height);
      let tekst = null;
      if (det && vahel++ % 2 === 0) { try { const r = await det.detect(c); tekst = r[0]?.rawValue || null; } catch { /* */ } }
      if (!tekst && lugeja) {
        const img = x.getImageData(0, 0, c.width, c.height);
        tekst = lugeja(img.data, c.width, c.height, { inversionAttempts: 'attemptBoth' })?.data || null;
      }
      if (tekst && onLeid(tekst)) { navigator.vibrate?.(40); close(); return; }
      if (tekst) wrap.querySelector('.qr-hint').textContent = 'See pole KROX-i tööriista silt';
    }
    timer = setTimeout(tsykkel, 150);
  };
  tsykkel();
  return close;
}
