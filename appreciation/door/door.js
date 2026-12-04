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
    if (token.length < 8) return say('Enter the 8-digit code from your email.');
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
  view('doorView'); $('countBox').hidden = false; $('kioskBtn').hidden = false;
  try { if (localStorage.getItem('apprKiosk') === '1') document.body.classList.add('kiosk'); } catch (_) {}
  syncKioskLabel();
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
  // Listed customers with no RSVP: offer a walk-in
  const safe = q.replace(/[%_,()]/g, '');
  const cq = /\d/.test(plate) ? sb.from('appr_customers').select('id, name, brand, plate, vehicles').ilike('plate', `%${plate}%`).limit(5)
    : safe.length >= 3 ? sb.from('appr_customers').select('id, name, brand, plate, vehicles').ilike('name', `%${safe}%`).limit(8) : Promise.resolve({ data: [] });
  const { data: custs } = await cq;
  let walk = [];
  if (custs?.length) {
    const { data: had } = await sb.from('appr_guests').select('customer_id').in('customer_id', custs.map(c => c.id));
    const seen = new Set((had || []).map(h => h.customer_id));
    walk = custs.filter(c => !seen.has(c.id));
  }
  const walkHtml = walk.map(c => `<button class="res" data-walk="${esc(c.id)}" data-wname="${esc(c.name)}" data-wbrand="${esc(c.brand)}">
      <span><strong>${esc(c.name)}</strong><small>${esc(c.brand)} owner · ${esc(c.plate || 'no plate')} · no RSVP</small></span>
      <span class="tag walk">Walk-in</span></button>`).join('');
  if (!rows.length && walk.length) { $('results').innerHTML = walkHtml; return; }
  $('results').innerHTML = (rows.length ? rows.map(r => `<button class="res" data-t="${esc(r.ticket)}">
      <span><strong>${esc(r.name)}</strong>${r.plus_one_name ? ` <span style="color:var(--muted)">+ ${esc(r.plus_one_name)}</span>` : ''}
      <small>${esc(r.ticket)} · ${r.type === 'Stakeholder' ? esc(r.appr_orgs?.name || 'Stakeholder') : esc(r.brand)}${r.attending ? '' : ' · declined'}</small>${r.park_inside ? '<span class="park-chip">P · Park inside</span>' : ''}</span>
      ${r.checked_in_at ? '<span class="tag in">In</span>' : '<span class="tag">Not in</span>'}</button>`).join('') + walkHtml
    : '<p style="color:var(--muted);margin:0">No one found. Check the spelling or try their plate. Not on the list? Use Walk-in.</p>');
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-t]'); if (b) { closePanel(); return handleTicket(b.dataset.t); }
  const w = e.target.closest('[data-walk]'); if (w) openWalkIn({ id: w.dataset.walk, name: w.dataset.wname, brand: w.dataset.wbrand });
});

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
  const label = g ? (g.type === 'Stakeholder' ? (org || 'Stakeholder') : g.type === 'Walk-in' ? 'Walk-in' : `${g.brand} owner`) : '';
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

/* ---------- panel (walk-in, park inside list) ---------- */
function openPanel(title, html) { $('pTitle').textContent = title; $('pBody').innerHTML = html; $('panel').hidden = false; busy = true; }
function closePanel() { if ($('panel').hidden) return; $('panel').hidden = true; busy = false; }
$('pClose').onclick = closePanel;
$('panel').addEventListener('click', e => { if (e.target === $('panel')) closePanel(); });

/* Walk-in: a listed customer with no RSVP (cust given) or someone not on the list */
$('walkInBtn').onclick = () => openWalkIn(null);
function openWalkIn(cust) {
  const brands = ['Chery', 'GAC', 'Both'];
  const b0 = cust ? (cust.brand === 'GAC' ? 'GAC' : cust.brand === 'Chery' ? 'Chery' : 'Chery') : 'Chery';
  openPanel('Walk-in', `
    ${cust ? `<p class="gname">${esc(cust.name)}</p><p class="meta">On the ${esc(cust.brand)} customer list · no RSVP</p>`
      : `<p class="meta" style="margin-top:0">Someone not on the customer list. Check with the event lead before admitting.</p>
         <div class="field"><label for="wName">Full name</label><input id="wName" autocomplete="off" autocapitalize="words"></div>`}
    <div class="field"><label>Brand</label><div class="seg" id="wBrand">${brands.map(b => `<button type="button" class="btn small${b === b0 ? ' on' : ''}" data-b="${b}">${b === 'Both' ? 'Guest / other' : b}</button>`).join('')}</div></div>
    <div class="field"><label for="wPlus">+1 name (optional)</label><input id="wPlus" autocomplete="off" autocapitalize="words" placeholder="Leave blank if alone"></div>
    <div class="acts"><button class="btn primary" type="button" id="wGo">Admit</button></div>
    <p class="meta" id="wMsg"></p>`);
  let brand = b0;
  $('wBrand').onclick = e => { const x = e.target.closest('[data-b]'); if (!x) return; brand = x.dataset.b; [...$('wBrand').children].forEach(c => c.classList.toggle('on', c === x)); };
  $('wGo').onclick = async () => {
    const name = cust ? null : $('wName').value.trim();
    if (!cust && name.split(/\s+/).length < 2) { $('wMsg').textContent = 'Enter their first and last name.'; return; }
    $('wGo').disabled = true;
    const { data, error } = await sb.rpc('appr_walk_in', { p_brand: brand, p_customer_id: cust ? cust.id : null, p_name: name, p_plus_one_name: $('wPlus').value.trim() || null });
    $('wGo').disabled = false;
    if (error) { $('wMsg').textContent = error.message; return; }
    const r = data[0]; closePanel(); refreshCount(); $('results').innerHTML = '';
    if (r.status === 'already_in') { beep(false); return show('warn', 'Already checked in', `at ${time(r.checked_in_at)} by ${esc(who(r.checked_in_by))}`, r, null); }
    beep(true);
    show('ok', 'Walk-in admitted', r.arrived_guests ? 'Party of 2' : 'Admits one', r, [['Undo', async () => { await sb.rpc('appr_undo_check_in', { p_ticket: r.ticket }); refreshCount(); closeSheet(); }]]);
  };
  setTimeout(() => (cust ? $('wPlus') : $('wName')).focus(), 50);
}

/* Park inside list */
$('parkListBtn').onclick = async () => {
  openPanel('Park inside', '<p class="meta">Loading…</p>');
  const { data, error } = await sb.from('appr_guests').select('ticket, name, plus_one_name, type, brand, checked_in_at, appr_orgs(name), appr_customers(plate)')
    .eq('park_inside', true).eq('attending', true).order('name');
  if (error) return ($('pBody').innerHTML = `<p class="meta">${esc(error.message)}</p>`);
  const inN = data.filter(r => r.checked_in_at).length;
  $('pBody').innerHTML = `<p class="meta" style="margin-top:0">${data.length} guests · ${inN} arrived. Tap a name to check them in.</p>
    <div class="plist">${data.map(r => `<button class="res" data-t="${esc(r.ticket)}">
      <span><strong>${esc(r.name)}</strong>${r.plus_one_name ? ` <span style="color:var(--muted)">+ ${esc(r.plus_one_name)}</span>` : ''}
      <small>${r.type === 'Stakeholder' ? esc(r.appr_orgs?.name || 'Stakeholder') : esc(r.brand)}${r.appr_customers?.plate ? ' · plate ' + esc(r.appr_customers.plate) : ''} · ${esc(r.ticket)}</small></span>
      ${r.checked_in_at ? '<span class="tag in">In</span>' : '<span class="tag">Not in</span>'}</button>`).join('') || '<p class="meta">No one is marked yet. Mark guests in the admin page.</p>'}</div>`;
};

/* Scan from photo (screenshot or picture of a ticket) */
$('photoIn').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let code = null;
  try {
    const bmp = await createImageBitmap(f);
    if ('BarcodeDetector' in window) { try { code = (await new BarcodeDetector({ formats: ['qr_code'] }).detect(bmp))[0]?.rawValue || null; } catch (_) {} }
    if (!code && window.jsQR) {
      for (const w of [Math.min(1600, bmp.width), 900]) {
        const h = Math.round(w * bmp.height / bmp.width);
        canvas.width = w; canvas.height = h; ctx.drawImage(bmp, 0, 0, w, h);
        code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' })?.data || null;
        if (code) break;
      }
    }
  } catch (_) {}
  if (!code) { beep(false); return show('bad', 'No QR found', 'Try a clearer photo, or type the ticket code.', '', null); }
  handleTicket(code.trim().toUpperCase().replace(/^.*#TICKET=/, ''));
};

/* Tablet mode: full screen, larger type, camera beside the list in landscape */
$('kioskBtn').onclick = async () => {
  const on = !document.body.classList.contains('kiosk');
  document.body.classList.toggle('kiosk', on); syncKioskLabel();
  try { localStorage.setItem('apprKiosk', on ? '1' : '0'); } catch (_) {}
  try { if (on) await document.documentElement.requestFullscreen?.(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch (_) {}
  try { wakeLock = wakeLock || await navigator.wakeLock?.request('screen'); } catch (_) {}
  if (on && !stream) startCamera();
};

function syncKioskLabel() { const l = $('kioskBtn').querySelector('.lbl'); if (l) l.textContent = document.body.classList.contains('kiosk') ? ' Exit tablet mode' : ' Tablet mode'; }

const time = t => t ? new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Antigua' }) : '';
const who = s => String(s || '').split('@')[0];
const first = n => String(n || '').split(' ')[0];

boot();
