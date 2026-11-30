/* GENERATED from appreciation/_src/template.html by build.py — do not edit.
   External because the site Content-Security-Policy forbids inline script. */
/* ============ CONFIG ============ */
const CONFIG = {
  brand: 'Chery',
  endpoint: 'PASTE_APPS_SCRIPT_WEB_APP_URL_HERE', // https://script.google.com/macros/s/…/exec
  whatsapp: '12684643345',                         // business WhatsApp number, digits only
  maxGuests: 1,                                    // keep in step with MAX_GUESTS in Code.gs
  venue: {
    name: 'CMS Auto Mall',
    address: "CMS Auto Mall, Scotts Hill Rd, St John's, Antigua",
    plusCode: '457C+RX9',
    lat: 17.11454, lng: -61.82752,
    shareUrl: 'https://maps.app.goo.gl/1bimHCRJ3NfzMdqA7',
  },
};
/* ================================ */

const $ = id => document.getElementById(id);
let token = null;

/* ---------- Directions: open the phone's own maps app ---------- */
function directionsUrl() {
  const { lat, lng, name } = CONFIG.venue, ll = `${lat},${lng}`, ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS) return `https://maps.apple.com/?daddr=${ll}&q=${encodeURIComponent(name)}&dirflg=d`;  // Apple Maps
  return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`;           // Google Maps app on Android, browser on desktop
}
document.querySelectorAll('.js-directions').forEach(a => { a.href = directionsUrl(); });

/* ---------- Copy address + link ---------- */
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }
$('copyBtn').addEventListener('click', async () => {
  const v = CONFIG.venue, text = `${v.address} (${v.plusCode})\n${v.shareUrl}`;
  try { await navigator.clipboard.writeText(text); }
  catch (_) { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
  toast('Address and map link copied');
});

/* ---------- WhatsApp RSVP (pre-filled message) ---------- */
function waLink(extra = {}) {
  const lines = [
    `Hi! I'd like to RSVP for the ${CONFIG.brand} Customer Appreciation Evening on Friday 4 December (5–7pm).`,
    '',
    `Name: ${extra.name || ''}`,
    `Plate / phone on file: ${extra.ref || ''}`,
    `Attending: ${extra.attending || 'Yes'}`,
    `Guests: ${extra.guests ?? '0'}`,
    `Interested in the owners' convoy: ${extra.convoy || 'No'}`,
  ];
  return `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(lines.join('\n'))}`;
}
function refreshWa() { document.querySelectorAll('.js-wa').forEach(a => { a.href = waLink({ ref: $('q').value.trim() }); }); }
$('q').addEventListener('input', refreshWa); refreshWa();

/* ---------- Mobile action bar: hide while typing and while the RSVP card is in view ---------- */
const bar = $('actionbar');
// Hide the bar while the hero buttons or the RSVP card are on screen, so the same buttons don't show twice
const visible = new Set();
const io = new IntersectionObserver(entries => {
  entries.forEach(e => e.isIntersecting ? visible.add(e.target) : visible.delete(e.target));
  bar.classList.toggle('hide', visible.size > 0);
}, { threshold: .15 });
[document.querySelector('.hero-ctas'), document.querySelector('.card'), document.querySelector('.venue-btns')].forEach(el => io.observe(el));

/* ---------- RSVP flow ---------- */
for (let i = 0; i <= CONFIG.maxGuests; i++) {
  const o = document.createElement('option'); o.value = i; o.textContent = i === 0 ? 'Just me' : `Me + ${i} guest${i > 1 ? 's' : ''}`; $('guests').appendChild(o);
}
function show(step) {
  ['s1', 's2', 's3'].forEach(s => $(s).classList.toggle('on', s === step));
  const top = document.querySelector('.card').getBoundingClientRect().top + scrollY - 88;
  if (Math.abs(scrollY - top) > 40) scrollTo({ top, behavior: 'smooth' });
}
function msg(el, html) { el.className = 'msg' + (html ? ' err' : ''); el.innerHTML = html || ''; }
async function call(payload) {
  if (CONFIG.endpoint.startsWith('PASTE')) throw new Error('not_configured');
  const res = await fetch(CONFIG.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) });
  return res.json();
}
const ERR = {
  not_found: () => `We couldn't find that plate or number on our ${CONFIG.brand} owner list. Check it and try again, or use <strong>RSVP on WhatsApp</strong> below.`,
  too_short: () => 'Please enter your full license plate or phone number.',
  expired: () => 'Your session timed out. Please look up your invitation again.',
  not_configured: () => 'RSVP is not connected yet. Add the Apps Script URL to CONFIG.endpoint.',
};
const errHtml = c => (ERR[c] || (() => `Something went wrong on our side. Please try again, or use <strong>RSVP on WhatsApp</strong> below.`))();
function syncYes() { $('yesFields').style.display = $('attY').checked ? '' : 'none'; }
$('attY').addEventListener('change', syncYes); $('attN').addEventListener('change', syncYes);

$('findForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (q.length < 3) return msg($('findMsg'), errHtml('too_short'));
  $('q').blur();
  $('findBtn').disabled = true; $('findBtn').textContent = 'Checking…'; msg($('findMsg'), '');
  try {
    const r = await call({ action: 'lookup', query: q, brand: CONFIG.brand });
    if (!r.ok) return msg($('findMsg'), errHtml(r.error));
    token = r.token;
    $('hello').textContent = `Welcome, ${r.firstName}`;
    if (r.existing) {
      $('helloSub').textContent = "You've already responded. You can update your RSVP below.";
      (r.existing.attending === 'No' ? $('attN') : $('attY')).checked = true;
      $('guests').value = Math.min(CONFIG.maxGuests, +r.existing.guests || 0);
      $('convoy').checked = r.existing.convoy === 'Yes';
    } else $('helloSub').textContent = 'Will you be joining us on Friday?';
    syncYes(); show('s2');
  } catch (err) { msg($('findMsg'), errHtml(err.message)); }
  finally { $('findBtn').disabled = false; $('findBtn').textContent = 'Find my invitation'; }
});

$('rsvpForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('sendBtn').disabled = true; $('sendBtn').textContent = 'Saving…'; msg($('sendMsg'), '');
  try {
    const r = await call({ action: 'rsvp', token, attending: $('attY').checked ? 'Yes' : 'No', guests: $('guests').value, convoy: $('convoy').checked ? 'Yes' : 'No', note: $('note').value.trim() });
    if (!r.ok) {
      if (r.error === 'expired') { show('s1'); return msg($('findMsg'), errHtml('expired')); }
      return msg($('sendMsg'), errHtml(r.error));
    }
    renderDone(r);
  } catch (err) { msg($('sendMsg'), errHtml(err.message)); }
  finally { $('sendBtn').disabled = false; $('sendBtn').textContent = 'Confirm RSVP'; }
});

function renderDone(r) {
  const yes = r.attending === 'Yes';
  $('doneTitle').textContent = yes ? `See you Friday, ${r.firstName}` : `Thanks, ${r.firstName}`;
  $('doneSub').textContent = yes ? 'Your RSVP is confirmed. Just give your name at the door.' : "We're sorry you can't make it. If your plans change, you can update your response here.";
  const rows = yes
    ? [['When', 'Fri 4 Dec · 5–7pm'], ['Where', 'CMS Auto Mall'], ['Party', r.guests ? `You + ${r.guests}` : 'Just you'], ['Convoy', r.convoy === 'Yes' ? "Interested. We'll be in touch" : 'No']]
    : [['Response', 'Not attending']];
  $('doneList').innerHTML = rows.map(([a, b]) => `<li><span>${a}</span><span>${b}</span></li>`).join('');
  $('calBtn').style.display = yes ? '' : 'none';
  show('s3');
}
$('backBtn').addEventListener('click', () => { token = null; $('q').value = ''; refreshWa(); show('s1'); });
$('editBtn').addEventListener('click', () => show('s2'));

$('calBtn').addEventListener('click', () => {
  const v = CONFIG.venue, esc = s => s.replace(/[,;\\]/g, m => '\\' + m);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CMS Auto Mall//RSVP//EN', 'BEGIN:VEVENT',
    `UID:${CONFIG.brand.toLowerCase()}-appreciation-20261204@cms`,
    'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z',
    'DTSTART:20261204T210000Z', 'DTEND:20261204T230000Z', // 5–7pm Antigua (UTC-4)
    `SUMMARY:${CONFIG.brand} Customer Appreciation Evening`,
    `LOCATION:${esc(v.address)}`, `GEO:${v.lat};${v.lng}`,
    `DESCRIPTION:${esc('Directions: ' + v.shareUrl)}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `${CONFIG.brand.toLowerCase()}-appreciation-evening.ics`; a.click();
});
