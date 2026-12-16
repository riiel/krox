// Kuu kokkuvõte raamatupidajale e-kirjaga (firma Gmailist). Vajab Vercelis: APP_PIN, GMAIL_USER, GMAIL_APP_PASSWORD
const { checkPin, onlyPost } = require('./_util');
const { smtpSend, buildMail, gmailConf } = require('./_mail');

module.exports = async (req, res) => {
  if (!onlyPost(req, res) || !checkPin(req, res)) return;
  const c = gmailConf();
  if (!c.user || !c.pass) return res.status(500).json({ error: 'GMAIL_USER / GMAIL_APP_PASSWORD pole Vercelis seadistatud' });
  const { email, kuu, tekst, failid } = req.body || {};
  const to = String(email || '').trim();
  if (!/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(to)) return res.status(400).json({ error: 'Raamatupidaja e-posti aadress on vigane' });
  if (!/^\d{4}-\d{2}$/.test(String(kuu)) || !tekst) return res.status(400).json({ error: 'Andmed puudu' });
  const files = (Array.isArray(failid) ? failid : []).slice(0, 3)
    .filter((f) => f && /^[\w-]+\.csv$/.test(f.nimi) && typeof f.base64 === 'string')
    .map((f) => ({ name: f.nimi, type: 'text/csv', base64: f.base64 }));
  try {
    const raw = buildMail({ from: c.user, to, subject: `KROX OÜ kuu kokkuvõte ${kuu.split('-').reverse().join('.')}`, text: String(tekst).slice(0, 50000), files });
    await smtpSend({ ...c, from: c.user, to, raw });
    res.status(200).json({ ok: true, to });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
};
