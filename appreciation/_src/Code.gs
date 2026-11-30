/**
 * Chery & GAC Customer Appreciation Evening: RSVP backend
 * Friday 4 December 2026, 5:00pm – 7:00pm
 *
 * Setup:
 *  1. Create a new Google Sheet, then Extensions > Apps Script. Paste this file.
 *  2. Run `setup` once (authorise when asked). It creates the Customers, RSVPs and Summary tabs.
 *  3. Paste the customer list into the Customers tab. Columns are found by header name,
 *     so order doesn't matter: Name | Phone | Email | Plate | Brand (Brand is optional).
 *  4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone.
 *  5. Copy the /exec URL into CONFIG.endpoint in both index.html files.
 *  6. Upload each page to its site as /appreciation/index.html (chery.ag/appreciation, gacmotor.ag/appreciation).
 *  7. Optional: run `buildWhatsAppInvites` to add one-tap WhatsApp invite links to the Customers tab.
 *
 * Privacy: the pages never receive the list. A lookup returns only the customer's first name and
 * a short-lived token. Phone, email and plate stay in the Sheet.
 */

const TAB_CUSTOMERS = 'Customers';
const TAB_RSVPS = 'RSVPs';
const TAB_SUMMARY = 'Summary';
const BRANDS = ['Chery', 'GAC'];
const MAX_GUESTS = 1;          // plus-ones allowed per customer. Keep in step with CONFIG.maxGuests in the pages
const TOKEN_TTL_SECONDS = 1800; // 30 minutes between lookup and submitting the RSVP
const RSVP_HEADERS = ['Updated', 'Brand page', 'Name', 'Phone', 'Email', 'Plate',
  'Attending', 'Guests', 'Total party', 'Convoy interest', 'Note', 'Customer key', 'First RSVP'];

/* ---------- one-time setup ---------- */
function setup() {
  const ss = SpreadsheetApp.getActive();
  let c = ss.getSheetByName(TAB_CUSTOMERS);
  if (!c) {
    c = ss.insertSheet(TAB_CUSTOMERS);
    c.getRange(1, 1, 1, 5).setValues([['Name', 'Phone', 'Email', 'Plate', 'Brand']]).setFontWeight('bold');
    c.setFrozenRows(1);
  }
  let r = ss.getSheetByName(TAB_RSVPS);
  if (!r) {
    r = ss.insertSheet(TAB_RSVPS);
    r.getRange(1, 1, 1, RSVP_HEADERS.length).setValues([RSVP_HEADERS]).setFontWeight('bold');
    r.setFrozenRows(1);
  }
  let s = ss.getSheetByName(TAB_SUMMARY);
  if (!s) s = ss.insertSheet(TAB_SUMMARY);
  s.clear();
  const rows = [['', 'Chery', 'GAC', 'Total'],
    ['Customers attending'], ['Total headcount (incl. guests)'], ['Declined'], ['Convoy volunteers']];
  s.getRange(1, 1, 1, 4).setValues([rows[0]]).setFontWeight('bold');
  const f = (brandCol, kind) => {
    const b = `"${brandCol}"`;
    switch (kind) {
      case 1: return `=COUNTIFS(RSVPs!B:B,${b},RSVPs!G:G,"Yes")`;
      case 2: return `=SUMIFS(RSVPs!I:I,RSVPs!B:B,${b},RSVPs!G:G,"Yes")`;
      case 3: return `=COUNTIFS(RSVPs!B:B,${b},RSVPs!G:G,"No")`;
      case 4: return `=COUNTIFS(RSVPs!B:B,${b},RSVPs!J:J,"Yes",RSVPs!G:G,"Yes")`;
    }
  };
  for (let k = 1; k <= 4; k++) {
    s.getRange(k + 1, 1, 1, 4).setValues([[rows[k][0], f('Chery', k), f('GAC', k), `=B${k + 1}+C${k + 1}`]]);
  }
  s.getRange('A1:A5').setFontWeight('bold');
  s.autoResizeColumns(1, 4);
}

/* ---------- web endpoints ---------- */
function doGet() {
  return json({ ok: true, service: 'appreciation-rsvp' });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (_) { return json({ ok: false, error: 'bad_request' }); }
  try {
    if (req.action === 'lookup') return json(lookup(req));
    if (req.action === 'rsvp') return json(rsvp(req));
    return json({ ok: false, error: 'unknown_action' });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: 'server_error' });
  }
}

/* ---------- lookup: plate or phone -> first name + token ---------- */
function lookup(req) {
  const q = String(req.query || '').trim();
  const brand = cleanBrand(req.brand);
  if (q.length < 3) return { ok: false, error: 'too_short' };

  const cust = findCustomer(q);
  if (!cust) return { ok: false, error: 'not_found' };

  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('t:' + token, JSON.stringify({ key: cust.key, brand }), TOKEN_TTL_SECONDS);

  const existing = findRsvpRow(cust.key, brand);
  return {
    ok: true,
    token,
    firstName: firstName(cust.name),
    existing: existing ? { attending: existing.values[6], guests: existing.values[7], convoy: existing.values[9] } : null,
  };
}

/* ---------- rsvp: token + answers -> upsert row ---------- */
function rsvp(req) {
  const raw = CacheService.getScriptCache().get('t:' + String(req.token || ''));
  if (!raw) return { ok: false, error: 'expired' };
  const t = JSON.parse(raw);
  const cust = findCustomerByKey(t.key);
  if (!cust) return { ok: false, error: 'not_found' };

  const attending = req.attending === 'Yes' ? 'Yes' : 'No';
  const guests = attending === 'Yes' ? Math.max(0, Math.min(MAX_GUESTS, parseInt(req.guests, 10) || 0)) : 0;
  const convoy = attending === 'Yes' && req.convoy === 'Yes' ? 'Yes' : 'No';
  const note = String(req.note || '').slice(0, 300).replace(/^[=+\-@]/, "'$&"); // stop formula injection

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_RSVPS);
    const now = new Date();
    const existing = findRsvpRow(cust.key, t.brand);
    const row = [now, t.brand, cust.name, cust.phone, cust.email, cust.plate,
      attending, guests, attending === 'Yes' ? 1 + guests : 0, convoy, note, cust.key,
      existing ? existing.values[12] : now];
    if (existing) sheet.getRange(existing.row, 1, 1, row.length).setValues([row]);
    else sheet.appendRow(row);
  } finally {
    lock.releaseLock();
  }
  return { ok: true, firstName: firstName(cust.name), attending, guests, convoy };
}

/* ---------- WhatsApp invites: one-tap send links for your team ----------
 * Run `buildWhatsAppInvites` after the Customers tab is filled in. It adds a "WhatsApp invite" column.
 * Each cell is a link that opens WhatsApp (or WhatsApp Business) with that customer's number and a
 * pre-written invite. A staff member taps it, checks the message and presses send.
 * The brand comes from the Brand column. Customers with no brand get a link to both pages.
 */
const RSVP_PAGES = {
  Chery: 'https://chery.ag/appreciation/',
  GAC: 'https://gacmotor.ag/appreciation/',
};

function buildWhatsAppInvites() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_CUSTOMERS);
  const data = sheet.getDataRange().getValues();
  const head = data[0].map(h => String(h).trim().toLowerCase());
  const iName = head.findIndex(h => /^(name|customer)/.test(h));
  const iPhone = head.findIndex(h => /^(phone|mobile|cell|tel)/.test(h));
  const iBrand = head.findIndex(h => /^(brand|make)/.test(h));
  let iOut = head.indexOf('whatsapp invite');
  if (iOut < 0) { iOut = head.length; sheet.getRange(1, iOut + 1).setValue('WhatsApp invite').setFontWeight('bold'); }

  const out = data.slice(1).map(r => {
    const num = waNumber(r[iPhone]);
    if (!num) return ['(no valid phone)'];
    const brandRaw = iBrand >= 0 ? String(r[iBrand]).trim() : '';
    const brand = BRANDS.find(b => b.toLowerCase() === brandRaw.toLowerCase());
    const first = firstName(r[iName]);
    const link = brand ? RSVP_PAGES[brand] : `${RSVP_PAGES.Chery} or ${RSVP_PAGES.GAC}`;
    const msg = `Hi ${first}, this is CMS Auto Mall. As a valued ${brand || 'Chery / GAC'} owner, you're invited to our ` +
      `${brand ? brand + ' ' : ''}Customer Appreciation Evening, where we officially launch the brand in Antigua.\n\n` +
      `Friday 4 December, 5–7pm, CMS Auto Mall, Scotts Hill Rd.\n\n` +
      `Please RSVP here (just enter your license plate or phone number): ${link}\n\n` +
      `Or simply reply to this message with "Yes" and how many guests you're bringing.`;
    const url = `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
    return [`=HYPERLINK("${url.replace(/"/g, '""')}","Send to ${first.replace(/"/g, '')}")`];
  });
  if (out.length) sheet.getRange(2, iOut + 1, out.length, 1).setValues(out);
}

// Antigua numbers: a 7-digit local number becomes 1268XXXXXXX, and 268XXXXXXX becomes 1268XXXXXXX
function waNumber(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.length === 7) d = '1268' + d;
  else if (d.length === 10) d = '1' + d;
  return d.length >= 11 ? d : '';
}

/* ---------- helpers ---------- */
function readCustomers() {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_CUSTOMERS);
  const data = sheet.getDataRange().getValues();
  const head = data.shift().map(h => String(h).trim().toLowerCase());
  const col = names => head.findIndex(h => names.some(n => h.indexOf(n) === 0));
  const iName = col(['name', 'customer']), iPhone = col(['phone', 'mobile', 'cell', 'tel']),
        iEmail = col(['email', 'e-mail']), iPlate = col(['plate', 'license', 'licence', 'reg']);
  return data.filter(r => r.join('').trim()).map(r => {
    const c = {
      name: iName >= 0 ? String(r[iName]).trim() : '',
      phone: iPhone >= 0 ? String(r[iPhone]).trim() : '',
      email: iEmail >= 0 ? String(r[iEmail]).trim() : '',
      plate: iPlate >= 0 ? String(r[iPlate]).trim() : '',
    };
    c.nPlate = normPlate(c.plate);
    c.nPhone = normPhone(c.phone);
    c.key = c.nPlate || c.nPhone || c.email.toLowerCase();
    return c;
  });
}

function findCustomer(q) {
  const list = readCustomers();
  const p = normPlate(q), ph = normPhone(q);
  return list.find(c => p && c.nPlate && c.nPlate === p) ||
         list.find(c => ph && ph.length >= 7 && c.nPhone && c.nPhone === ph) || null;
}

function findCustomerByKey(key) {
  return readCustomers().find(c => c.key === key) || null;
}

function findRsvpRow(key, brand) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(TAB_RSVPS);
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][11] === key && data[i][1] === brand) return { row: i + 1, values: data[i] };
  }
  return null;
}

// "P 1234", "p-1234" -> "P1234"
function normPlate(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
// Compare the last 7 digits, so "+1 (268) 555-1234", "268-555-1234" and "5551234" all match
function normPhone(s) { const d = String(s || '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-7) : ''; }
function firstName(n) { return String(n || '').trim().split(/\s+/)[0] || 'there'; }
function cleanBrand(b) { return BRANDS.indexOf(b) >= 0 ? b : 'Unknown'; }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
