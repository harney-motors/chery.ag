/* Staff admin page for the Appreciation Evening. External because the site CSP forbids inline script. */
/* ============ CONFIG ============ */
const SUPABASE_URL = 'https://wqlvyeuqaejbtsrlbpvt.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxbHZ5ZXVxYWVqYnRzcmxicHZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxNTAyMTcsImV4cCI6MjA5NDcyNjIxN30.VUpoxQHiEaz9gmZNLLikIcjAfSW5LpqVkRfdrOkKMcM';
/* ================================ */

const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SEATS = { Financial: 3, Insurance: 1, Other: 1 };
let guests = [], orgs = [], picked = null, timer = null, isAdmin = false, me = '';

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600); }
function view(name) { ['signinView', 'deniedView', 'appView'].forEach(v => { $(v).hidden = v !== name; }); }

async function fn(action, body = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/appreciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify({ action, ...body }),
  });
  return res.json();
}

/* ---------- auth ---------- */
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
  if (!session) { $('who').hidden = true; return view('signinView'); }
  $('whoEmail').textContent = session.user.email; $('who').hidden = false;
  me = session.user.email.toLowerCase();
  const { data: mine } = await sb.from('appr_staff').select('email, role').eq('email', me).maybeSingle();
  if (!mine) return view('deniedView');
  isAdmin = mine.role === 'admin';
  $('teamTab').hidden = !isAdmin;
  view('appView');
  await loadAll();
  clearInterval(timer); timer = setInterval(loadAll, 30000);
}


/* ---------- data ---------- */
async function loadAll() {
  const [g, o, s] = await Promise.all([
    sb.from('appr_guests').select('id, customer_id, ticket, type, brand, name, email, attending, guests, party_size, plus_one_name, email_status, email_updated, checked_in_at, checked_in_by, arrived_guests, note, source, org_id, park_inside, appr_orgs(name)').order('updated_at', { ascending: false }).limit(5000),
    sb.from('appr_orgs').select('*').order('name'),
    sb.from('appr_summary').select('*'),
  ]);
  if (g.error) return toast(g.error.message);
  guests = g.data; orgs = o.data || [];
  renderStats(s.data || []); renderGuests(); renderOrgs();
  if (isAdmin) { loadStaff(); loadInvites(); loadNudges(); loadReminders(); loadThanks(); }
}

function renderStats(rows) {
  const by = Object.fromEntries(rows.map(r => [r.segment, r]));
  const seg = (k, label) => {
    const r = by[k] || { attending: 0, expected_headcount: 0, declined: 0, checked_in: 0, plus_ones_arrived: 0, new_emails: 0 };
    return `<div class="stat"><h3>${label}</h3><div class="big">${r.expected_headcount}<small>expected</small></div>
      <div class="rows"><span><b>${r.attending}</b> RSVPs · <b>${r.declined}</b> declined</span><span><b>${r.checked_in}</b> checked in · <b>${r.plus_ones_arrived}</b> +1s</span>${k !== 'Stakeholders' ? `<span><b>${r.new_emails}</b> new emails</span>` : ''}</div></div>`;
  };
  const tot = rows.reduce((a, r) => ({ e: a.e + r.expected_headcount, i: a.i + r.checked_in + r.plus_ones_arrived }), { e: 0, i: 0 });
  $('stats').innerHTML = seg('Chery', 'Chery') + seg('GAC', 'GAC') + seg('Stakeholders', 'Stakeholders') +
    `<div class="stat"><h3>Total</h3><div class="big">${tot.e}<small>expected</small></div><div class="rows"><span><b>${tot.i}</b> people in the room</span></div></div>`;
}

function filtered() {
  const q = $('search').value.trim().toLowerCase(), t = $('fType').value, a = $('fAtt').value;
  return guests.filter(g => {
    if (t === 'Stakeholder' ? g.type !== 'Stakeholder' : t === 'Walk-in' ? g.type !== 'Walk-in' : t && (g.type === 'Stakeholder' || g.brand !== t)) return false;
    if (a === 'yes' && !g.attending) return false;
    if (a === 'no' && g.attending) return false;
    if (a === 'in' && !g.checked_in_at) return false;
    if (a === 'park' && !g.park_inside) return false;
    if (!q) return true;
    return [g.name, g.ticket, g.email, g.appr_orgs?.name].some(v => String(v || '').toLowerCase().includes(q));
  });
}
const brandPill = g => g.type === 'Stakeholder' ? '<span class="pill stake">Stakeholder</span>' : g.type === 'Walk-in' ? '<span class="pill warn">Walk-in</span>' : `<span class="pill ${g.brand === 'GAC' ? 'gac' : 'chery'}">${esc(g.brand)}</span>`;
const parkPill = g => g.park_inside ? '<span class="pill park">Park inside</span>' : '';
const parkBtn = g => isAdmin && g.attending ? `<button class="btn small${g.park_inside ? ' on' : ''}" data-park="${g.id}" data-v="${g.park_inside ? 0 : 1}">${g.park_inside ? '✓ Park inside' : 'Park inside'}</button>` : '';
const emailPill = g => !g.attending ? '' : /^Sent/.test(g.email_status || '') ? '<span class="pill ok">Ticket emailed</span>' : g.email_status ? `<span class="pill no" title="${esc(g.email_status)}">Email failed</span>` : '<span class="pill warn">Not emailed</span>';

function renderGuests() {
  const list = filtered();
  $('count').textContent = `${list.length} ${list.length === 1 ? 'row' : 'rows'} · ${list.reduce((n, g) => n + (g.attending ? g.party_size : 0), 0)} people`;
  if (editing && $('guestList').querySelector('form.editg')) return; // don't redraw under an open edit
  $('guestList').innerHTML = list.length ? list.map(g => `
    <div class="row" data-gid="${g.id}">
      <div><span class="name">${esc(g.name)}</span> ${brandPill(g)} ${g.attending ? '' : '<span class="pill no">Declined</span>'} ${g.checked_in_at ? `<span class="pill ok" title="by ${esc(g.checked_in_by || '')}">Checked in ${new Date(g.checked_in_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>` : ''} ${parkPill(g)}</div>
      <div class="acts"><button class="btn small" data-edit="${g.id}">Edit</button>${isAdmin && g.checked_in_at ? ` <button class="btn small" data-checkout="${esc(g.ticket)}" data-cname="${esc(g.name)}">Check out</button>` : ''} ${parkBtn(g)} ${g.attending ? `<button class="btn small" data-resend="${g.id}">Resend ticket</button>` : ''}${isAdmin ? ` <button class="btn small danger" data-delrsvp="${g.id}">Remove RSVP</button>` : ''}</div>
      <div class="sub">
        <span class="mono">${esc(g.ticket)}</span>
        ${g.attending ? `<span>Party of ${g.party_size}${g.plus_one_name ? ` (+ ${esc(g.plus_one_name)})` : ''}${g.arrived_guests ? ' · +1 arrived' : ''}</span>` : ''}
        ${g.appr_orgs?.name ? `<span>${esc(g.appr_orgs.name)}</span>` : ''}
        <span>${esc(g.email || 'no email')}${g.email_updated ? ' <span class="pill warn">new</span>' : ''}</span>
        ${emailPill(g)}
        ${g.source && g.source.startsWith('staff') ? '<span>via WhatsApp/phone</span>' : ''}${g.source === 'walk-in' ? '<span class="pill warn">Walk-in at gate</span>' : ''}
        ${g.note ? `<span>“${esc(g.note)}”</span>` : ''}
      </div>
    </div>`).join('') : '<div class="empty">No guests match.</div>';
}
['search', 'fType', 'fAtt'].forEach(id => $(id).addEventListener('input', renderGuests));
$('refreshBtn').onclick = () => loadAll().then(() => toast('Updated'));

document.addEventListener('click', async e => {
  const id = e.target.dataset?.resend;
  if (!id) return;
  e.target.disabled = true;
  const r = await fn('resend', { guest_id: id });
  e.target.disabled = false;
  toast(r.ok ? 'Ticket sent' : `Not sent (${r.error || 'email failed'})`);
  loadAll();
});

$('exportBtn').onclick = () => {
  const cols = ['ticket', 'type', 'brand', 'organisation', 'name', 'park_inside', 'plus_one_name', 'email', 'email_updated', 'attending', 'party_size', 'checked_in_at', 'arrived_guests', 'email_status', 'note'];
  const rows = filtered().map(g => ({ ...g, organisation: g.appr_orgs?.name || '' }));
  const csv = [cols.join(',')].concat(rows.map(r => cols.map(c => {
    let v = String(r[c] ?? ''); if (/^[=+\-@]/.test(v)) v = "'" + v;
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  }).join(','))).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `appreciation-guests-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
};

/* ---------- stakeholders ---------- */
$('oCat').onchange = () => { $('oSeats').value = SEATS[$('oCat').value]; };
$('orgForm').onsubmit = async e => {
  e.preventDefault();
  const { error } = await sb.from('appr_orgs').insert({
    name: $('oName').value.trim(), category: $('oCat').value, seats: +$('oSeats').value || 1, brand: $('oBrand').value,
    contact_name: $('oContact').value.trim() || null, contact_email: $('oEmail').value.trim() || null,
  });
  if (error) return toast(error.message);
  e.target.reset(); $('oSeats').value = 3; toast('Organisation added'); loadAll();
};

function renderOrgs() {
  if (editing && $('orgList').querySelector('form.editg')) return; // don't redraw under an open edit
  // Keep anything typed into the Add attendee boxes (and the cursor) across the 30-second refresh.
  const typed = {}, act = document.activeElement;
  let focus = null;
  document.querySelectorAll('#orgList form.addatt').forEach(f => {
    typed[f.dataset.org] = { n: f.n.value, e: f.e.value };
    if (f.contains(act)) focus = { org: f.dataset.org, name: act.name, start: act.selectionStart, end: act.selectionEnd };
  });
  $('orgList').innerHTML = orgs.length ? orgs.map(o => {
    const people = guests.filter(g => g.org_id === o.id);
    const unsent = people.filter(p => p.attending && !/^Sent/.test(p.email_status || '')).length;
    return `<div class="org">
      <div class="org-head">
        <div><h4>${esc(o.name)}</h4><div class="meta">${esc(o.category)} · <span class="mono">${people.length}/${o.seats}</span> seats named ${o.seats < 10 ? `<button class="btn small" data-seat="${o.id}" data-n="${o.seats + 1}" title="Add a seat">+ Seat</button>` : ''}${o.seats > Math.max(1, people.length) ? ` <button class="btn small" data-seat="${o.id}" data-n="${o.seats - 1}" title="Remove an empty seat">− Seat</button>` : ''} · ${esc(o.contact_name || 'no contact')}${o.contact_email ? ' · ' + esc(o.contact_email) : ''}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          ${unsent ? `<button class="btn small primary" data-send="${o.id}">Send ${unsent} ticket${unsent > 1 ? 's' : ''}</button>` : ''}
          <button class="btn small danger" data-delorg="${o.id}">Remove</button>
        </div>
      </div>
      ${people.map(p => `<div class="att" data-gid="${p.id}"><div class="who2"><div><strong>${esc(p.name)}</strong> <span class="mono note">${esc(p.ticket)}</span> ${parkPill(p)}</div><div class="note">${esc(p.email || 'uses contact email')} ${emailPill(p)}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
          <button class="btn small" data-edit="${p.id}">Edit</button>
          ${parkBtn(p)}
          ${p.attending ? `<button class="btn small" data-resend="${p.id}">${/^Sent/.test(p.email_status || '') ? 'Resend ticket' : 'Send ticket'}</button>` : ''}
${isAdmin && p.checked_in_at ? ` <button class="btn small" data-checkout="${esc(p.ticket)}" data-cname="${esc(p.name)}">Check out</button>` : ''}
          ${p.checked_in_at ? '<span class="pill ok">In</span>' : `<button class="btn small danger" data-delatt="${p.id}">Remove</button>`}
        </div></div>`).join('')}
      ${people.length < o.seats ? `<form class="addatt" data-org="${o.id}" data-brand="${esc(o.brand)}">
        <input name="n" placeholder="Attendee name" required><input name="e" type="email" placeholder="Attendee email (optional)">
        <button class="btn small" type="submit">Add attendee</button></form>` : ''}
    </div>`;
  }).join('') : '<div class="empty">No organisations yet. Add banks and insurers above.</div>';
  document.querySelectorAll('#orgList form.addatt').forEach(f => {
    const t = typed[f.dataset.org]; if (!t) return;
    f.n.value = t.n; f.e.value = t.e;
    if (focus && focus.org === f.dataset.org && f[focus.name]) {
      const el = f[focus.name]; el.focus();
      try { el.setSelectionRange(focus.start, focus.end); } catch (_) {}
    }
  });
}

document.addEventListener('submit', async e => {
  const f = e.target; if (!f.classList.contains('addatt')) return;
  e.preventDefault();
  const { error } = await sb.from('appr_guests').insert({
    type: 'Stakeholder', brand: f.dataset.brand, org_id: f.dataset.org, name: f.n.value.trim(),
    email: f.e.value.trim() || null, attending: true, source: 'stakeholder',
  });
  if (error) return toast(error.message);
  f.reset();
  toast('Attendee added. Tap Send ticket when ready.'); loadAll();
});
document.addEventListener('click', async e => {
  const d = e.target.dataset || {};
  if (d.send) {
    e.target.disabled = true;
    const r = await fn('send_tickets', { org_id: d.send });
    const failed = (r.results || []).filter(x => !x.ok);
    toast(!r.ok ? `Not sent (${r.error})` : failed.length ? `${failed.length} not sent: ${failed.map(f => f.name).join(', ')}` : 'Tickets sent');
    loadAll();
  }
  if (d.delatt && confirmInline(e.target)) { const { error } = await sb.from('appr_guests').delete().eq('id', d.delatt); toast(error ? error.message : 'Removed'); loadAll(); }
  if (d.delrsvp && confirmInline(e.target)) {
    const { error, count } = await sb.from('appr_guests').delete({ count: 'exact' }).eq('id', d.delrsvp);
    toast(error ? error.message : count ? 'RSVP removed. Their ticket no longer works; they can RSVP again.' : 'Not removed'); loadAll();
  }
  if (d.delstaff && confirmInline(e.target)) {
    const { error, count } = await sb.from('appr_staff').delete({ count: 'exact' }).eq('email', d.delstaff);
    toast(error ? error.message : count ? 'User removed' : 'Not removed'); loadStaff();
  }
  if (d.park) {
    e.target.disabled = true;
    const { error } = await sb.from('appr_guests').update({ park_inside: d.v === '1' }).eq('id', d.park);
    toast(error ? error.message : d.v === '1' ? 'Marked: park inside' : 'Park inside removed'); loadAll();
  }
  if (d.seat) {
    const { error } = await sb.from('appr_orgs').update({ seats: +d.n }).eq('id', d.seat);
    toast(error ? error.message : `Seats set to ${d.n}`); loadAll();
  }
  if (d.delorg && confirmInline(e.target)) { const { error } = await sb.from('appr_orgs').delete().eq('id', d.delorg); toast(error ? error.message : 'Organisation removed'); loadAll(); }
});
// Two-tap confirm without browser dialogs
function confirmInline(btn) {
  if (btn.dataset.armed) return true;
  const label = btn.textContent; btn.dataset.armed = '1'; btn.textContent = 'Tap again to confirm';
  setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; }, 3000);
  return false;
}

/* ---------- Add RSVP (WhatsApp / phone) ---------- */
let searchT;
$('cSearch').addEventListener('input', () => {
  clearTimeout(searchT);
  searchT = setTimeout(async () => {
    const q = $('cSearch').value.trim();
    if (q.length < 2) { $('cResults').innerHTML = ''; return; }
    const digits = q.replace(/\D/g, ''), plate = q.toUpperCase().replace(/[^A-Z0-9]/g, '');
    let query = sb.from('appr_customers').select('id, name, phone, email, plate, brand').limit(8);
    query = digits.length >= 4 && !/[a-z]/i.test(q) ? query.like('n_phone', `%${digits.slice(-7)}%`)
      : /\d/.test(q) ? query.ilike('plate', `%${plate}%`)
      : query.ilike('name', `%${q.replace(/[%_]/g, '')}%`);
    const { data } = await query;
    $('cResults').innerHTML = (data || []).map(c => `<button type="button" class="result" data-pick='${esc(JSON.stringify(c))}'>
      <strong>${esc(c.name)}</strong> <span class="note">${esc(c.plate || '')} · ${esc(c.phone || '')} · ${esc(c.brand || '')}</span></button>`).join('') || '<div class="note">No customers found.</div>';
  }, 250);
});
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-pick]'); if (!btn) return;
  picked = JSON.parse(btn.dataset.pick);
  document.querySelectorAll('.result').forEach(r => r.classList.toggle('sel', r === btn));
  $('cPicked').textContent = picked.name; $('aEmail').value = picked.email || '';
  if (picked.brand) $('aBrand').value = picked.brand;
  $('addForm').hidden = false;
});
$('aGuests').onchange = () => { $('aPlusField').hidden = $('aGuests').value === '0'; };
$('addForm').onsubmit = async e => {
  e.preventDefault();
  if (!picked) return;
  $('addBtn').disabled = true;
  const r = await fn('staff_rsvp', { customer_id: picked.id, brand: $('aBrand').value, attending: $('aAtt').value, guests: $('aGuests').value, plus_one_name: $('aPlus').value.trim(), email: $('aEmail').value.trim(), note: $('aNote').value.trim() || 'RSVP by WhatsApp/phone' });
  $('addBtn').disabled = false;
  if (!r.ok) return toast(r.error === 'email_required' ? 'Add an email so we can send the ticket' : r.error === 'guest_name_required' ? "Add the guest's first and last name" : `Not saved (${r.error})`);
  toast(r.attending === 'Yes' ? `Saved · ticket ${r.ticket}${r.emailSent ? ' emailed' : ' (email failed)'}` : 'Saved as not attending');
  picked = null; e.target.reset(); e.target.hidden = true; $('aPlusField').hidden = true; $('cResults').innerHTML = ''; $('cSearch').value = '';
  loadAll();
};

/* ---------- invitation emails (admins only) ---------- */
async function loadInvites() {
  const [c, s] = await Promise.all([
    sb.from('appr_customers').select('brand, email'),
    sb.from('appr_invites').select('brand, status, test, customer_id, campaign'),
  ]);
  const cust = c.data || [], sent = (s.data || []).filter(r => !r.test && r.status === 'Sent' && (r.campaign || 'invite') === 'invite');
  $('inviteBox').innerHTML = ['Chery', 'GAC'].map(b => {
    const withEmail = cust.filter(x => (x.brand === b || x.brand === 'Both') && x.email).length;
    const done = new Set(sent.filter(r => r.brand === b).map(r => r.customer_id)).size;
    const left = Math.max(0, withEmail - done);
    return `<div class="row"><div><span class="name">${b}</span> <span class="pill">${done}/${withEmail} sent</span></div>
      <div class="acts"><button class="btn small" data-invtest="${b}">Send test to me</button>
      ${left ? `<button class="btn small primary" data-invall="${b}">Send to ${left} customer${left > 1 ? 's' : ''}</button>` : ''}</div></div>`;
  }).join('');
}
document.addEventListener('click', async e => {
  const d = e.target.dataset || {};
  if (d.invtest) {
    e.target.disabled = true;
    const r = await fn('send_invites', { brand: d.invtest, test_to: me, first_name: 'Asbert' });
    e.target.disabled = false;
    toast(r.ok ? `Test sent to ${me}` : `Not sent (${r.error || 'failed'})`);
  }
  if (d.invall && confirmInline(e.target)) {
    e.target.disabled = true; e.target.textContent = 'Sending…';
    const r = await fn('send_invites', { brand: d.invall });
    toast(r.ok ? `Sent ${r.sent} invitation${r.sent === 1 ? '' : 's'}` : `${r.sent || 0} sent, ${r.failed || 0} failed (${r.error || 'see log'})`);
    loadInvites();
  }
});

/* ---------- check out (admins): clears the check-in, the ticket works at the door again ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-checkout]'); if (!b || !confirmInline(b)) return;
  b.disabled = true;
  const { error } = await sb.rpc('appr_undo_check_in', { p_ticket: b.dataset.checkout });
  toast(error ? error.message : `${b.dataset.cname} checked out. Their ticket can be scanned again.`); loadAll();
});

/* ---------- edit a guest ---------- */
let editing = null;
function openEdit(id, rowEl) {
  document.querySelectorAll('form.editg').forEach(f => f.remove());
  const g = guests.find(x => x.id === id); if (!g) return;
  editing = id;
  const plus = g.type !== 'Stakeholder' && g.attending;
  rowEl.insertAdjacentHTML('afterend', `<form class="editg panel" data-id="${g.id}" style="margin:8px 0 14px">
    <div class="grid2">
      <div class="field"><label>Name</label><input name="gname" required maxlength="80" value="${esc(g.name)}"></div>
      <div class="field"><label>Email</label><input name="email" type="email" autocapitalize="none" value="${esc(g.email || '')}" placeholder="${g.type === 'Stakeholder' ? 'Blank = organisation contact' : ''}"></div>
      ${plus ? `<div class="field"><label>+1 name (blank = no guest)</label><input name="plus" maxlength="80" value="${esc(g.plus_one_name || '')}"></div>` : ''}
      <div class="field"><label>Note</label><input name="note" maxlength="300" value="${esc(g.note || '')}"></div>
    </div>
    ${g.attending ? `<label class="note" style="display:flex;gap:8px;align-items:center;margin:4px 0 12px"><input type="checkbox" name="send" checked style="width:auto"> If the email changes, send the ticket to the new address</label>` : ''}
    <div style="display:flex;gap:8px"><button class="btn small primary" type="submit">Save</button><button class="btn small" type="button" data-editcancel="1">Cancel</button></div>
    <p class="note" data-msg></p>
  </form>`);
  rowEl.nextElementSibling.querySelector('input[name=gname]').focus();
}
function closeEdit() { editing = null; document.querySelectorAll('form.editg').forEach(f => f.remove()); loadAll(); }
document.addEventListener('submit', async e => {
  const f = e.target; if (!f.classList.contains('editg')) return;
  e.preventDefault();
  const g = guests.find(x => x.id === f.dataset.id); if (!g) return closeEdit();
  const msg = t => (f.querySelector('[data-msg]').textContent = t);
  const name = f.elements.gname.value.replace(/\s+/g, ' ').trim(), email = f.elements.email.value.trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return msg('Check the email address.');
  if (g.type === 'Customer' && g.attending && !email) return msg('Attending customers need an email for their ticket.');
  const upd = { name, email: email || null, note: f.elements.note.value.trim() || null };
  if (f.elements.plus) {
    const plus = f.elements.plus.value.replace(/\s+/g, ' ').trim();
    if (plus && plus.split(' ').length < 2) return msg("Add the guest's first and last name.");
    upd.plus_one_name = plus || null; upd.guests = plus ? 1 : 0;
    if (!plus && g.arrived_guests) upd.arrived_guests = 0;
  }
  const changed = (email || '') !== String(g.email || '').toLowerCase();
  f.querySelector('[type=submit]').disabled = true;
  const { error } = await sb.from('appr_guests').update(upd).eq('id', g.id);
  if (error) { f.querySelector('[type=submit]').disabled = false; return msg(error.message); }
  let note = 'Saved';
  if (changed && g.attending) {
    if (f.elements.send && f.elements.send.checked) {
      const r = await fn('resend', { guest_id: g.id });
      note = r.ok ? 'Saved · ticket sent to the new email' : `Saved · ticket not sent (${r.error || 'failed'})`;
    } else note = 'Saved · email changed, ticket not yet sent';
  }
  toast(note); closeEdit();
});
document.addEventListener('click', e => {
  const b = e.target.closest('[data-edit]');
  if (b) return openEdit(b.dataset.edit, b.closest('[data-gid]'));
  if (e.target.closest('[data-editcancel]')) closeEdit();
});

/* ---------- RSVP nudge: invited customers with no answer yet (admins only) ---------- */
async function loadNudges() {
  const { data } = await sb.from('appr_invites').select('brand, status, test, customer_id, campaign').eq('test', false).eq('status', 'Sent');
  const rows = data || [];
  const answered = new Set(guests.filter(g => g.customer_id).map(g => g.customer_id));
  $('nudgeBox').innerHTML = ['Chery', 'GAC'].map(b => {
    const invited = new Set(rows.filter(r => r.brand === b && (r.campaign || 'invite') === 'invite').map(r => r.customer_id));
    const nudged = new Set(rows.filter(r => r.brand === b && r.campaign === 'rsvp_nudge').map(r => r.customer_id));
    const waiting = [...invited].filter(id => !answered.has(id));
    const left = waiting.filter(id => !nudged.has(id)).length;
    return `<div class="row"><div><span class="name">${b}</span> <span class="pill">${waiting.length} not answered</span> <span class="pill">${nudged.size} nudged</span></div>
      <div class="acts"><button class="btn small" data-nudgetest="${b}">Send test to me</button>
      ${left ? `<button class="btn small primary" data-nudgeall="${b}">Send to ${left} customer${left > 1 ? 's' : ''}</button>` : ''}</div></div>`;
  }).join('');
}
document.addEventListener('click', async e => {
  const d = e.target.dataset || {};
  if (d.nudgetest) {
    e.target.disabled = true;
    const r = await fn('send_rsvp_nudge', { brand: d.nudgetest, test_to: me, first_name: 'Asbert' });
    e.target.disabled = false;
    toast(r.ok ? `Test sent to ${me}` : `Not sent (${r.error || 'failed'})`);
  }
  if (d.nudgeall && confirmInline(e.target)) {
    e.target.disabled = true; e.target.textContent = 'Sending…';
    const r = await fn('send_rsvp_nudge', { brand: d.nudgeall });
    toast(r.ok ? `Sent ${r.sent} nudge${r.sent === 1 ? '' : 's'}` : `${r.sent || 0} sent, ${r.failed || 0} failed (${r.error || 'see log'})`);
    loadNudges();
  }
});

/* ---------- event-day reminders (admins only) ---------- */
async function loadReminders() {
  const { data } = await sb.from('appr_reminders').select('guest_id, status, test, sent_at').eq('test', false).eq('status', 'Sent');
  const done = new Set((data || []).map(r => r.guest_id));
  const eligible = guests.filter(g => g.attending && (g.email || orgs.find(o => o.id === g.org_id)?.contact_email));
  const left = eligible.filter(g => !done.has(g.id)).length;
  const noEmail = guests.filter(g => g.attending && !eligible.includes(g)).length;
  $('reminderBox').innerHTML = `<div class="row"><div><span class="name">Reminder</span> <span class="pill">${done.size}/${eligible.length} sent</span>${noEmail ? ` <span class="pill warn">${noEmail} attending with no email</span>` : ''}</div>
    <div class="acts"><button class="btn small" data-remtest="GAC">Test (GAC)</button> <button class="btn small" data-remtest="Chery">Test (Chery)</button> <button class="btn small" data-remtest="Both" data-park="1">Test (stakeholder, park inside)</button>
    ${left ? ` <button class="btn small primary" data-remall="1">Send to ${left} guest${left > 1 ? 's' : ''}</button>` : ''}</div></div>`;
}
document.addEventListener('click', async e => {
  const d = e.target.dataset || {};
  if (d.remtest) {
    e.target.disabled = true;
    const r = await fn('send_reminders', { test_to: me, brand: d.remtest, ...(d.park ? { park: true } : {}) });
    e.target.disabled = false;
    toast(r.ok ? `Test sent to ${me}` : `Not sent (${r.error || 'failed'})`);
  }
  if (d.remall && confirmInline(e.target)) {
    e.target.disabled = true; e.target.textContent = 'Sending…';
    const r = await fn('send_reminders', {});
    toast(r.ok ? `Sent ${r.sent} reminder${r.sent === 1 ? '' : 's'}` : `${r.sent || 0} sent, ${r.failed || 0} failed (${r.error || 'see log'})`);
    loadReminders();
  }
});

/* ---------- post-event thank-you (admins only) ---------- */
async function loadThanks() {
  const { data } = await sb.from('appr_thanks').select('guest_id, email').eq('test', false).eq('status', 'Sent');
  const doneG = new Set((data || []).map(r => r.guest_id));
  const doneE = new Set((data || []).map(r => (r.email || '').toLowerCase()));
  const addr = g => (g.email || orgs.find(o => o.id === g.org_id)?.contact_email || '').toLowerCase();
  const came = guests.filter(g => g.checked_in_at);
  const withEmail = came.filter(g => addr(g));
  const seen = new Set(); let left = 0;
  for (const g of withEmail) { const a = addr(g); if (doneG.has(g.id) || doneE.has(a) || seen.has(a)) continue; seen.add(a); left++; }
  const noEmail = came.length - withEmail.length;
  $('thanksBox').innerHTML = `<div class="row"><div><span class="name">Thank you</span> <span class="pill">${doneE.size} sent</span> <span class="pill">${came.length} checked in</span>${noEmail ? ` <span class="pill warn">${noEmail} with no email</span>` : ''}</div>
    <div class="acts"><button class="btn small" data-thxtest="customer">Test (customer)</button> <button class="btn small" data-thxtest="stakeholder">Test (stakeholder)</button>
    ${left ? ` <button class="btn small primary" data-thxall="1">Send to ${left} guest${left > 1 ? 's' : ''}</button>` : ''}</div></div>`;
}
document.addEventListener('click', async e => {
  const d = e.target.dataset || {};
  if (d.thxtest) {
    e.target.disabled = true;
    const r = await fn('send_thanks', { test_to: me, kind: d.thxtest });
    e.target.disabled = false;
    toast(r.ok ? `Test sent to ${me}` : `Not sent (${r.error || 'failed'})`);
  }
  if (d.thxall && confirmInline(e.target)) {
    e.target.disabled = true; e.target.textContent = 'Sending…';
    const r = await fn('send_thanks', {});
    toast(r.ok ? `Sent ${r.sent} thank-you email${r.sent === 1 ? '' : 's'}` : `${r.sent || 0} sent, ${r.failed || 0} failed (${r.error || 'see log'})`);
    loadThanks();
  }
});

/* ---------- users (admins only) ---------- */
async function loadStaff() {
  const { data, error } = await sb.from('appr_staff').select('email, name, role, created_at').order('role').order('name');
  if (error) return toast(error.message);
  $('staffList').innerHTML = (data || []).map(s => `<div class="row">
      <div><span class="name">${esc(s.name || s.email)}</span> ${s.role === 'admin' ? '<span class="pill ok">Admin</span>' : '<span class="pill">Staff</span>'}</div>
      <div class="acts">${s.role === 'staff' && s.email !== me ? `<button class="btn small danger" data-delstaff="${esc(s.email)}">Remove</button>` : ''}</div>
      <div class="sub"><span>${esc(s.email)}</span></div>
    </div>`).join('');
}
$('staffForm').onsubmit = async e => {
  e.preventDefault();
  const email = $('sEmail').value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return toast('Enter a valid email');
  const { error } = await sb.from('appr_staff').insert({ email, name: $('sName').value.trim(), role: 'staff' });
  if (error) return toast(error.code === '23505' ? 'That email is already a user' : error.message);
  e.target.reset(); toast(`${email} added. They can sign in now.`); loadStaff();
};

/* ---------- tabs ---------- */
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.setAttribute('aria-selected', String(x === t)));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== t.dataset.tab; });
});

boot();
