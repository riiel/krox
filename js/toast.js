// Lühike teade ekraani allservas („✓ Salvestatud“). Jääb nähtavaks ka lehe vahetusel.
let el = null, t = null;
export function toast(tekst = 'Salvestatud', tyyp = 'ok') {
  if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.append(el); }
  el.className = `toast ${tyyp}`;
  el.innerHTML = `<span>${tyyp === 'ok' ? '✓' : '!'}</span>${String(tekst).replace(/</g, '&lt;')}`;
  requestAnimationFrame(() => el.classList.add('on'));
  navigator.vibrate?.(10);
  clearTimeout(t);
  t = setTimeout(() => el.classList.remove('on'), 2200);
}
