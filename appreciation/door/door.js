/* Staff door page for the Appreciation Evening. External because the site CSP forbids inline script. */
/* ============ CONFIG ============ */
const SUPABASE_URL = 'https://wqlvyeuqaejbtsrlbpvt.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxbHZ5ZXVxYWVqYnRzcmxicHZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxNTAyMTcsImV4cCI6MjA5NDcyNjIxN30.VUpoxQHiEaz9gmZNLLikIcjAfSW5LpqVkRfdrOkKMcM';
/* ================================ */
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TICKET_RE = /^[CGS]-[A-HJ-NP-Z2-9]{6}$/;
let scanning = false, busy = false, stream = null, detector = null, lastCode = '', lastAt = 0, wakeLock = null;

/* ---------- auth ---------- */
function view(v) { ['signinView', 'deniedView', 'doorView'].forEach(x => { $(x).hidden = x !== v; }); }
$('codeForm').onsubmit = async e => {
  e.preventDefault();
  const say = t => { $('signinMsg').textContent = t; };
  if ($('codeStep').hidden) {
    const email = $('staffEmail').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return say('Enter your work email.');
    $('codeBtn').disabled = true; say('Sending…');
    let r;
    try {
      r = await fetch(`${SUPABASE_URL}/functions/v1/appreciation`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
        body: JSON.stringify({ action: 'staff_send_code', email }),
      }).then(x => x.json());
    } catch (_) { r = { ok: false }; }
    $('codeBtn').disabled = false;
    if (!r.ok) return say(r.error === 'locked' ? 'Too many codes requested. Try again in an hour.' : 'Could not send a code. Try again.');
    $('staffEmail').readOnly = true; $('codeStep').hidden = false; $('changeEmail').hidden = false;
    $('codeBtn').textContent = 'Sign in';
    say(`If ${email} is on the staff list, a code is on its way. Check your inbox.`);
    $('staffCode').focus();
  } else {
    const token = $('staffCode').value.replace(/\D/g, '');
    if (token.length < 6) return say('Enter the code from your email.');
    $('codeBtn').disabled = true; say('Checking…');
    const { error } = await sb.auth.verifyOtp({ email: $('staffEmail').value.trim().toLowerCase(), token, type: 'email' });
    $('codeBtn').disabled = false;
    if (error) return say('That code is wrong or has expired. Request a new one.');
    say(''); boot();
  }
};
$('changeEmail').onclick = () => {
  $('staffEmail').readOnly = false; $('codeStep').hidden = true; $('changeEmail').hidden = true;
  $('staffCode').value = ''; $('codeBtn').textContent = 'Email me a code'; $('signinMsg').textContent = ''; $('staffEmail').focus();
};
const signOut = async () => { await sb.auth.signOut(); location.reload(); };
$('signOut').onclick = signOut; $('signOut2').onclick = signOut;

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return view('signinView');
  const { data: staff } = await sb.from('appr_staff').select('email').limit(1);
  if (!staff || !staff.length) return view('deniedView');
  view('doorView'); $('countBox').hidden = false;
  refreshCount(); setInterval(refreshCount, 20000);
  $('manual').focus();
}


async function refreshCount() {
  const { data } = await sb.from('appr_summary').select('*');
  if (!data) return;
  const exp = data.reduce((n, r) => n + r.expected_headcount, 0);
  const inn = data.reduce((n, r) => n + r.checked_in + r.plus_ones_arrived, 0);
  $('inRoom').textContent = inn; $('expected').textContent = exp;
}

/* ---------- feedback ---------- */
let audio;
function beep(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 880 : 220; o.connect(g); g.connect(audio.destination);
    g.gain.setValueAtTime(.15, audio.currentTime); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + (ok ? .15 : .4));
    o.start(); o.stop(audio.currentTime + (ok ? .15 : .4));
  } catch (_) {}
  if (navigator.vibrate) navigator.vibrate(ok ? 60 : [120, 80, 120]);
}

/* ---------- camera ---------- */
$('startCam').onclick = startCamera;
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    $('video').srcObject = stream; await $('video').play();
    $('camStart').hidden = true; $('reticle').hidden = false; $('camHint').hidden = false;
    if ('BarcodeDetector' in window) { try { detector = new BarcodeDetector({ formats: ['qr_code'] }); } catch (_) { detector = null; } }
    scanning = true; requestAnimationFrame(tick);
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {}
  } catch (e) {
    $('camStart').innerHTML = `<div>Camera unavailable (${esc(e.name || e.message)}).<br>Use the box below, or allow camera access and reload.</div>`;
  }
}
document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && stream) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch (_) {} } });

const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
let lastFrame = 0;
async function tick(t) {
  if (!scanning) return;
  if (!busy && t - lastFrame > 180 && $('video').readyState >= 2) {
    lastFrame = t;
    let code = null;
    if (detector) {
      try { const r = await detector.detect($('video')); code = r[0]?.rawValue || null; } catch (_) {}
    } else if (window.jsQR) {
      const v = $('video'), w = 640, h = Math.round(640 * v.videoHeight / v.videoWidth);
      canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h);
      const r = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
      code = r?.data || null;
    }
    if (code) {
      const c = code.trim().toUpperCase().replace(/^.*#TICKET=/, '');
      if (c !== lastCode || Date.now() - lastAt > 4000) { lastCode = c; lastAt = Date.now(); handleTicket(c); }
    }
  }
  requestAnimationFrame(tick);
}

/* ---------- manual / handheld scanner ---------- */
$('manualForm').onsubmit = async e => {
  e.preventDefault();
  const q = $('manual').value.trim(); if (!q) return;
  const code = q.toUpperCase().replace(/\s+/g, '').replace(/^.*#TICKET=/, '');
  if (TICKET_RE.test(code)) { $('manual').value = ''; $('results').innerHTML = ''; return handleTicket(code); }
  search(q);
};
async function search(q) {
  const plate = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const byName = sb.from('appr_guests').select('ticket, name, plus_one_name, type, brand, attending, checked_in_at, park_inside, appr_orgs(name)').or(`name.ilike.%${q.replace(/[%_,()]/g, '')}%,plus_one_name.ilike.%${q.replace(/[%_,()]/g, '')}%`).limit(10);
  const [n, c] = await Promise.all([byName, /\d/.test(plate) ? sb.from('appr_customers').select('id').ilike('plate', `%${plate}%`).limit(5) : Promise.resolve({ data: [] })]);
  let rows = n.data || [];
  if (c.data?.length) {
    const { data } = await sb.from('appr_guests').select('ticket, name, plus_one_name, type, brand, attending, checked_in_at, park_inside, appr_orgs(name)').in('customer_id', c.data.map(x => x.id));
    rows = rows.concat((data || []).filter(d => !rows.some(r => r.ticket === d.ticket)));
  }
  $('results').innerHTML = rows.length ? rows.map(r => `<button class="res" data-t="${esc(r.ticket)}">
      <span><strong>${esc(r.name)}</strong>${r.plus_one_name ? ` <span style="color:var(--muted)">+ ${esc(r.plus_one_name)}</span>` : ''}
      <small>${esc(r.ticket)} · ${r.type === 'Stakeholder' ? esc(r.appr_orgs?.name || 'Stakeholder') : esc(r.brand)}${r.attending ? '' : ' · declined'}</small>${r.park_inside ? '<span class="park-chip">P · Park inside</span>' : ''}</span>
      ${r.checked_in_at ? '<span class="tag in">In</span>' : '<span class="tag">Not in</span>'}</button>`).join('')
    : '<p style="color:var(--muted);margin:0">No one found. Check the spelling or try their plate.</p>';
}
document.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) handleTicket(b.dataset.t); });

/* ---------- check-in ---------- */
async function handleTicket(code) {
  if (busy) return; busy = true;
  if (!TICKET_RE.test(code)) { busy = false; beep(false); return show('bad', 'Not a ticket', 'This code isn\'t an event ticket.', '', null); }
  const { data: g, error } = await sb.from('appr_guests').select('ticket, type, brand, name, plus_one_name, guests, arrived_guests, attending, checked_in_at, checked_in_by, park_inside, appr_orgs(name)').eq('ticket', code).maybeSingle();
  if (error) { busy = false; return show('bad', 'Connection problem', esc(error.message), '', null); }
  if (!g) { beep(false); return show('bad', 'Not on the list', `No ticket <span class="mono">${esc(code)}</span>.`, '', null); }
  if (!g.attending) { beep(false); return show('bad', 'Declined', '', g, null); }
  if (!g.checked_in_at && !g.guests) return doCheckIn(code, 'guest');      // single ticket: admit straight away
  if (g.checked_in_at) {
    beep(false);
    const plusPending = g.guests > 0 && g.arrived_guests < g.guests;
    return show('warn', 'Already checked in', `at ${time(g.checked_in_at)} by ${esc(who(g.checked_in_by))}`, g,
      plusPending ? [[`+1 ${first(g.plus_one_name)} has arrived`, () => doCheckIn(code, 'plus_one'), 'primary']] : null);
  }
  // Ticket with a +1, not in yet: ask who's here
  show('ok', 'Valid ticket', 'Who is here?', g, [
    [`Both: ${first(g.name)} + ${first(g.plus_one_name) || 'guest'}`, () => doCheckIn(code, 'with_plus_one'), 'primary'],
    [`${first(g.name)} only (+1 later)`, () => doCheckIn(code, 'guest')],
  ], true);
}
async function doCheckIn(code, mode) {
  busy = true;
  const { data, error } = await sb.rpc('appr_check_in', { p_ticket: code, p_mode: mode });
  if (error) return show('bad', 'Not checked in', esc(error.message), '', null);
  const r = data[0];
  const g = { ...r, organisation: r.organisation };
  refreshCount();
  if (r.status === 'checked_in' || r.status === 'plus_one_in') {
    beep(true); if (r.park_inside && navigator.vibrate) setTimeout(() => navigator.vibrate([200, 100, 200]), 200);
    const what = r.status === 'plus_one_in' ? `+1 ${esc(r.plus_one_name || '')} admitted` : r.arrived_guests ? 'Party of 2 admitted' : 'Admitted';
    return show('ok', 'Welcome', what, g, [['Undo', async () => { await sb.rpc('appr_undo_check_in', { p_ticket: code }); refreshCount(); closeSheet(); }]]);
  }
  beep(false);
  if (r.status === 'already_in') return show('warn', 'Already checked in', `at ${time(r.checked_in_at)} by ${esc(who(r.checked_in_by))}`, g, null);
  if (r.status === 'not_attending') return show('bad', 'Declined', '', g, null);
  return show('bad', 'Not on the list', '', g, null);
}

/* ---------- result sheet ---------- */
let autoClose;
function show(kind, status, metaHtml, g, actions, sticky) {
  clearTimeout(autoClose);
  $('card').className = 'card ' + kind;
  $('sStatus').textContent = status;
  $('sName').textContent = g ? g.name : '';
  const org = g?.appr_orgs?.name || g?.organisation;
  const label = g ? (g.type === 'Stakeholder' ? (org || 'Stakeholder') : `${g.brand} owner`) : '';
  $('sMeta').innerHTML = [label && esc(label), g?.ticket && `<span class="mono">${esc(g.ticket)}</span>`, metaHtml].filter(Boolean).join(' · ');
  const park = !!(g && g.park_inside && g.attending !== false && kind !== 'bad');
  $('sPark').hidden = !park;
  const hasPlus = g && g.guests > 0;
  $('sPlus').hidden = !hasPlus;
  if (hasPlus) $('sPlus').innerHTML = `+1: <strong>${esc(g.plus_one_name || 'guest (unnamed)')}</strong> · ${g.arrived_guests >= g.guests ? 'arrived' : 'not arrived yet'}`;
  const acts = (actions || []).map(([text, fn, cls], i) => `<button class="btn ${cls || ''}" data-act="${i}">${esc(text)}</button>`).join('');
  $('sActs').innerHTML = acts + `<button class="btn ${actions && actions.some(a => a[2] === 'primary') ? '' : 'primary'}" data-act="next">Next guest</button>`;
  $('sActs').onclick = e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'next') return closeSheet();
    actions[+a.dataset.act][1]();
  };
  $('sheet').hidden = false;
  if (!sticky && !park && kind === 'ok') autoClose = setTimeout(closeSheet, 3500);   // keep the queue moving
}
function closeSheet() { clearTimeout(autoClose); $('sheet').hidden = true; busy = false; $('manual').value = ''; if (!stream) $('manual').focus(); }
$('sheet').addEventListener('click', e => { if (e.target === $('sheet')) closeSheet(); });

const time = t => t ? new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Antigua' }) : '';
const who = s => String(s || '').split('@')[0];
const first = n => String(n || '').split(' ')[0];

boot();
