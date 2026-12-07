// Töölise tunnipalk: kliendi tunnihinnast maha firma kasum, päevaraha ja kulud, ülejäänust palk koos maksudega
import { eur, num, val, line, load, save, rates, round2 } from '../util.js';
import { fromGross } from './palk.js';

export default {
  id: 'tooline',
  icon: 'inimesed',
  short: 'Tööline',
  title: 'Töölise tunnipalk',
  desc: 'Kliendi hinnast: maksud, päevaraha, kasum',
  render(el) {
    const r = rates();
    const st = load('tooline', { hind: '30', tunde: '168', kmSees: false, kasumT: 'pr', kasum: '15', lpaevi: '0', korge: '75', madal: '40', kulud: '0', sammas: '2', maksuvaba: true });
    el.innerHTML = `
      <div class="card">
        <div class="row">
          <div><label>Kliendi tunnihind (€)</label><input id="hind" inputmode="decimal" value="${st.hind}"></div>
          <div><label>Tunde kuus</label><input id="tunde" inputmode="decimal" value="${st.tunde}"></div>
        </div>
        <label class="check" style="margin-top:10px"><input type="checkbox" id="kmSees" ${st.kmSees ? 'checked' : ''}> Hind sisaldab käibemaksu (${num(r.km)}%)</label>
      </div>

      <h2>Sinu kasum</h2>
      <div class="card">
        <div class="seg" id="kasumT"><button data-v="pr">% käibest</button><button data-v="h">€ tunnis</button></div>
        <input id="kasum" inputmode="decimal" value="${st.kasum}" style="margin-top:8px">
      </div>

      <h2>Lähetus ja kulud</h2>
      <div class="card">
        <div class="row3">
          <div><label>Lähetuspäevi kuus</label><input id="lpaevi" inputmode="numeric" value="${st.lpaevi}"></div>
          <div><label>Päevaraha (1.–15.)</label><input id="korge" inputmode="decimal" value="${st.korge}"></div>
          <div><label>Alates 16.</label><input id="madal" inputmode="decimal" value="${st.madal}"></div>
        </div>
        <label>Muud kulud töölise kohta kuus (€)</label>
        <input id="kulud" inputmode="decimal" value="${st.kulud}" placeholder="majutus, sõit, tööriistad, kindlustus">
      </div>

      <h2>Töötaja</h2>
      <div class="card">
        <div class="row" style="align-items:end">
          <div><label>II sammas (%)</label><select id="sammas">${[0, 2, 4, 6].map((v) => `<option ${+st.sammas === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
          <label class="check"><input type="checkbox" id="maksuvaba" ${st.maksuvaba ? 'checked' : ''}> Maksuvaba tulu ${num(r.maksuvaba)} €</label>
        </div>
      </div>

      <div class="result" id="out"></div>
      <div class="result" id="out2" style="margin-top:10px"></div>
      <p class="note">Päevaraha on maksuvaba (kõrgem määr kuni 15 päeva kuus). Kui töötajal on mujal põhitöö, kus maksuvaba tulu juba arvestatakse, võta „Maksuvaba tulu“ linnuke ära. Arvutus on Eesti maksudega; Soomes pikemalt töötades võivad kehtida Soome maksud – küsi raamatupidajalt.</p>`;
    const $ = (id) => el.querySelector('#' + id);
    const F = ['hind', 'tunde', 'kasum', 'lpaevi', 'korge', 'madal', 'kulud', 'sammas'];

    const calc = () => {
      F.forEach((f) => (st[f] = $(f).value));
      st.kmSees = $('kmSees').checked; st.maksuvaba = $('maksuvaba').checked;
      save('tooline', st);
      const T = val($('tunde'));
      let H = val($('hind'));
      if (st.kmSees) H = H / (1 + r.km / 100);
      if (!H || !T) { $('out').innerHTML = line('Sisesta tunnihind ja tunnid', '—'); $('out2').innerHTML = ''; return; }
      const kaive = H * T;
      const kasum = st.kasumT === 'pr' ? kaive * val($('kasum')) / 100 : val($('kasum')) * T;
      const d = Math.max(0, Math.round(val($('lpaevi'))));
      const paevaraha = Math.min(d, 15) * val($('korge')) + Math.max(0, d - 15) * val($('madal'));
      const kulud = val($('kulud'));
      const palgaks = kaive - kasum - paevaraha - kulud; // tööandja palgakulu kokku
      if (palgaks <= 0) {
        $('out').innerHTML = line('Palgaks ei jää midagi', eur(palgaks), true);
        $('out2').innerHTML = line('Käive kuus', eur(kaive)) + line('Kasum', eur(kasum)) + line('Päevaraha', eur(paevaraha)) + line('Muud kulud', eur(kulud));
        return;
      }
      const tegur = 1 + (r.sotsiaalmaks + r.tkTooandja) / 100;
      let bruto = round2(palgaks / tegur);
      let p = fromGross(bruto, { sammas: +st.sammas, maksuvaba: st.maksuvaba ? r.maksuvaba : 0, tk: true });
      while (p.kulu > palgaks + 0.001 && bruto > 0) { bruto = round2(bruto - 0.01); p = fromGross(bruto, { sammas: +st.sammas, maksuvaba: st.maksuvaba ? r.maksuvaba : 0, tk: true }); }
      const katte = p.neto + paevaraha;
      $('out').innerHTML =
        line('Bruto tunnipalk', `${eur(p.bruto / T)} / h`, true) +
        line('Kätte tunnis (neto)', `${eur(p.neto / T)} / h`) +
        (paevaraha ? line('Kätte tunnis koos päevarahaga', `${eur(katte / T)} / h`, true) : '') +
        line('Bruto kuus', eur(p.bruto)) +
        line('Kätte kuus', eur(p.neto)) +
        (paevaraha ? line('+ päevaraha (maksuvaba)', eur(paevaraha)) + line('Töötaja saab kokku', eur(katte), true) : '');
      $('out2').innerHTML =
        line(`Käive kuus (${num(T)} h × ${eur(H)})`, eur(kaive)) +
        line('Sinu kasum', `${eur(kasum)}  (${eur(kasum / T)} / h)`, true) +
        (paevaraha ? line(`Päevaraha (${d} päeva)`, eur(paevaraha)) : '') +
        (kulud ? line('Muud kulud', eur(kulud)) : '') +
        line(`Sotsiaalmaks ${num(r.sotsiaalmaks)}% + töötuskindlustus ${num(r.tkTooandja)}%`, eur(p.sots + p.tkAndja)) +
        line('Töötaja maksud (tulumaks, tk, II sammas)', eur(p.tulumaks + p.tk + p.pension)) +
        line('Maksud riigile kokku', eur(p.sots + p.tkAndja + p.tulumaks + p.tk + p.pension));
    };
    el.querySelectorAll('#kasumT button').forEach((b) => {
      b.classList.toggle('on', b.dataset.v === st.kasumT);
      b.onclick = () => {
        st.kasumT = b.dataset.v;
        el.querySelectorAll('#kasumT button').forEach((x) => x.classList.toggle('on', x === b));
        $('kasum').value = st.kasumT === 'pr' ? '15' : '4';
        calc();
      };
    });
    F.forEach((f) => $(f).addEventListener('input', calc));
    $('sammas').addEventListener('change', calc);
    $('kmSees').addEventListener('change', calc);
    $('maksuvaba').addEventListener('change', calc);
    calc();
  },
};
