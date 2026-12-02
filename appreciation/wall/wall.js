/* "Built by you" owner wall for the Appreciation Evening screen.
   Staff sign in once; owner names load from appr_customers (cached in this browser in case the venue internet drops).
   Keys: F full screen · Space start · C countdown · B black · R reset · H timing info. External file: the site CSP forbids inline script. */
const SUPABASE_URL = 'https://wqlvyeuqaejbtsrlbpvt.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndxbHZ5ZXVxYWVqYnRzcmxicHZ0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzkxNTAyMTcsImV4cCI6MjA5NDcyNjIxN30.VUpoxQHiEaz9gmZNLLikIcjAfSW5LpqVkRfdrOkKMcM';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = id => document.getElementById(id);
const CACHE = 'apprWallNames';
// Background film: Higgsfield clips + soundtrack, assembled into one MP4 (set FILM to '' to run silent on black).
const FILM = 'https://d2ol7oe51mr4n9.cloudfront.net/user_3Coj28Hvvx9Ol2SDc9klUPDT2SF/997758ca-b091-496a-827a-5e13c8d98a65.mp4';
const FILM_CACHE = 'appr-wall-media-v1';
// Beats, in seconds, matched to the soundtrack: the big hit at 30.4s, the cars light up from 40s, peaks at 47s and 50s.
const T = { burst: 30.4, logos: 40, launched: 47, thanks: 49.6 };

const GOLD = [201, 173, 143];
const FONT = '"Helvetica Neue", Arial, sans-serif';
const COPY = {
  a: 'Before Chery and GAC were official in Antigua,',
  b: 'you chose them.',
  count: n => `${n} owners`,
  c: n => `${n} owners believed in us before it was official.`,
  built: 'BUILT BY YOU',
  launched: 'Officially launched in Antigua.',
  thanks: 'Thank you.',
};

/* ---------- names ---------- */
const COMPANY = /\b(ltd|limited|inc|rental|company|co\.|corp|group|services)\b/i;
function label(c) {
  const name = String(c.name || '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  if (COMPANY.test(name)) return name;
  const parts = name.split(' ').filter(p => !/^[A-Z]\.?$/.test(p) && !/^[A-Z]\.[A-Z.]*$/.test(p)); // drop middle initials
  const first = (c.greeting || parts[0] || name).trim();
  const last = parts.length > 1 ? parts[parts.length - 1] : '';
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}
const SAMPLE = 'Aaliyah,Marcus,Keisha,Andre,Natalie,Jerome,Shanice,Devon,Tamara,Kevin,Alicia,Ricardo,Monique,Damian,Latoya,Trevor,Simone,Jason,Kimberly,Omar,Renee,Dwayne,Chantal,Rohan,Petra,Glenroy,Sasha,Nigel,Antoinette,Kirk,Melissa,Junior,Patrice,Andrew,Claudette,Shawn,Tricia,Garfield,Nadia,Clive,Zara,Delroy,Janelle,Wendell,Krystal,Leon,Camille,Hugh,Tasha,Calvin,Rochelle,Jermaine,Sharon,Errol,Danielle,Winston,Kerry-Ann,Neville,Lisa,Rawle,Joanne,Elvis,Yvette,Darren,Marsha,Lennox,Charmaine,Curtis,Gail,Desmond,Ingrid,Royston,Paula,Everton,Dionne,Ainsley,Beverley,Ruel,Celia,Vernon,Annette,Dexter,Carla,Michael,Joy,Stephen,Valerie,Brian,Elaine,Kareem,Shelly,Rudolph,Gloria,Anthony,Jacqueline,Fitzroy,Pamela,Ian,Marjorie,Rhys,Sonia,Colin,Faith,Gregory,Hazel,Mario,Deborah,Kurt,Lorna,Wayne'
  .split(',').map((n, i) => `${n} ${'ABCDEFGHJKLMNPRSTW'[i % 18]}.`);

function shuffle(a, seed = 7) {
  a = a.slice(); let s = seed;
  for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor(s / 233280 * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- auth (same emailed code as the door page) ---------- */
function show(v) { ['signinView', 'readyView'].forEach(x => { $(x).hidden = x !== v; }); }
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
    $('codeBtn').textContent = 'Sign in'; say(`If ${email} is on the staff list, a code is on its way.`); $('staffCode').focus();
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
$('changeEmail').onclick = () => { $('staffEmail').readOnly = false; $('codeStep').hidden = true; $('changeEmail').hidden = true; $('codeBtn').textContent = 'Email me a code'; };
$('demoBtn').onclick = () => ready(SAMPLE, 'Rehearsal with sample names. Sign in on the night to use the real owner list.');
$('goBtn').onclick = () => { $('readyView').hidden = true; mode = 'black'; };

async function boot() {
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch (_) {}
  const { data: { session } } = await sb.auth.getSession().catch(() => ({ data: {} }));
  if (!session) {
    if (cached?.names?.length && !navigator.onLine) return ready(cached.names, `Offline: using ${cached.names.length} names saved ${new Date(cached.at).toLocaleString()}.`);
    return show('signinView');
  }
  const { data, error } = await sb.from('appr_customers').select('name, greeting').order('name');
  if (error || !data?.length) {
    if (cached?.names?.length) return ready(cached.names, `Couldn't reach the guest list, so using ${cached.names.length} names saved ${new Date(cached.at).toLocaleString()}.`);
    $('signinMsg').textContent = error ? error.message : 'No owner names found.'; return show('signinView');
  }
  const names = shuffle(data.map(label).filter(Boolean));
  try { localStorage.setItem(CACHE, JSON.stringify({ names, at: Date.now() })); } catch (_) {}
  ready(names, `${names.length} owners loaded and saved on this computer, so the wall still works if the internet drops.`);
}

/* ---------- canvas ---------- */
const cv = $('c'), ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
let NAMES = [], slots = [], P = [], targets = {}, logos = {}, mode = 'idle', t0 = 0, cd0 = 0, built = false;

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = Math.round(innerWidth * DPR); H = Math.round(innerHeight * DPR);
  cv.width = W; cv.height = H;
  if (NAMES.length) layout();
}
addEventListener('resize', resize);

function loadImg(src) { return new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); }

const video = document.createElement('video');
video.playsInline = true; video.preload = 'auto'; video.muted = false;
video.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;object-fit:cover;z-index:0;opacity:0;transition:opacity .4s;background:#000';
document.body.prepend(video);
let hasFilm = false;
async function loadFilm(say) {
  if (!FILM) return false;
  try {
    let res;
    const cache = 'caches' in window ? await caches.open(FILM_CACHE) : null;
    if (cache) res = await cache.match(FILM);
    if (!res) {
      say('Downloading the film and soundtrack…');
      res = await fetch(FILM, { mode: 'cors' });
      if (!res.ok) throw new Error(res.status);
      if (cache) { await cache.put(FILM, res.clone()); }
    }
    const blob = await res.blob();
    video.src = URL.createObjectURL(blob);
    await new Promise((ok, bad) => { video.onloadeddata = ok; video.onerror = bad; });
    return true;
  } catch (e) { console.warn('film', e); return false; }
}

async function ready(names, info) {
  NAMES = names;
  $('readyInfo').textContent = info;
  show('readyView');
  hasFilm = await loadFilm(t => { $('readyInfo').textContent = info + ' ' + t; });
  info += hasFilm ? ' Film and soundtrack saved on this computer, ready offline.' : (FILM ? ' The film could not load, so the wall will run silent on black.' : '');
  logos.chery = logos.chery || await loadImg('/appreciation/wall/chery-logo-white.png');
  logos.gac = logos.gac || await loadImg('/appreciation/wall/gac-logo-white.png');
  $('readyInfo').textContent = info;
  show('readyView'); layout();
}

/* names on a jittered grid that fills the screen */
function layout() {
  const n = NAMES.length, ar = W / H;
  const cols = Math.max(3, Math.round(Math.sqrt(n * ar * 0.42)));
  const rows = Math.ceil(n / cols);
  const mx = W * 0.05, top = H * 0.07, bottom = H * 0.14;
  const cw = (W - mx * 2) / cols, ch = (H - top - bottom) / rows;
  const longest = Math.max(...NAMES.map(s => s.length));
  const fs = Math.max(10 * DPR, Math.min(ch * 0.42, cw / (Math.min(longest, 16) * 0.56)));
  const order = shuffle([...Array(cols * rows).keys()], 11);
  slots = NAMES.map((s, i) => {
    const k = order[i], c = k % cols, r = Math.floor(k / cols);
    return { s, x: mx + cw * (c + 0.5) + (Math.random() - 0.5) * cw * 0.25, y: top + ch * (r + 0.5) + (Math.random() - 0.5) * ch * 0.3, fs: fs * (0.85 + Math.random() * 0.3) };
  });
  // reveal times: a few slowly, then faster and faster
  const slow = Math.min(5, n), rest = n - slow, span = 12.5;
  slots.forEach((sl, i) => { sl.at = i < slow ? 7 + i * 0.85 : 7 + slow * 0.85 + span * Math.pow((i - slow + 1) / rest, 0.62); });
  buildTargets();
}

function sample(draw, want) {
  const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
  const o = oc.getContext('2d'); draw(o);
  const d = o.getImageData(0, 0, W, H).data;
  let step = Math.max(2, Math.round(Math.sqrt((W * H * 0.03) / want))), pts = [];
  for (let tries = 0; tries < 6; tries++) {
    pts = [];
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (d[(y * W + x) * 4 + 3] > 140) pts.push([x, y]);
    if (pts.length >= want * 0.8 || step <= 2) break;
    step = Math.max(2, Math.floor(step * 0.75));
  }
  return pts;
}

function logoBoxes() {
  if (hasFilm && W > H) { // small, in the dark space above the cars
    const cw = W * 0.15, ch = cw * logos.chery.height / logos.chery.width, gw = W * 0.15, gh = gw * logos.gac.height / logos.gac.width;
    const gap = W * 0.05, x0 = (W - cw - gap - gw) / 2, cy = H * 0.12;
    return { chery: [x0, cy - ch / 2, cw, ch], gac: [x0 + cw + gap, cy - gh / 2, gw, gh] };
  }
  const portrait = H > W, gap = portrait ? H * 0.06 : W * 0.07;
  const cw = portrait ? W * 0.62 : W * 0.3;
  const ch = cw * logos.chery.height / logos.chery.width;
  const gw = portrait ? W * 0.62 : W * 0.3;
  const gh = gw * logos.gac.height / logos.gac.width;
  if (portrait) {
    const total = ch + gap + gh, y0 = H * 0.42 - total / 2;
    return { chery: [(W - cw) / 2, y0, cw, ch], gac: [(W - gw) / 2, y0 + ch + gap, gw, gh] };
  }
  const total = cw + gap + gw, x0 = (W - total) / 2, cy = H * 0.42;
  return { chery: [x0, cy - ch / 2, cw, ch], gac: [x0 + cw + gap, cy - gh / 2, gw, gh] };
}

const NP = () => Math.min(7000, Math.max(3500, Math.round(W * H / 330)));
function buildTargets() {
  const want = NP();
  const big = Math.min(W / 7.8, H / 3.2);
  targets.built = sample(o => {
    o.fillStyle = '#fff'; o.textAlign = 'center'; o.textBaseline = 'middle';
    if (W / H < 1.2) { o.font = `900 ${Math.min(W / 4.2, H / 5)}px ${FONT}`; o.fillText('BUILT', W / 2, H * 0.3); o.fillText('BY', W / 2, H * 0.47); o.fillText('YOU', W / 2, H * 0.64); }
    else { o.font = `900 ${big}px ${FONT}`; o.fillText(COPY.built, W / 2, hasFilm ? H * 0.27 : H * 0.45); }
  }, want);
  if (logos.chery && logos.gac) {
    const b = logoBoxes();
    targets.logos = sample(o => { o.drawImage(logos.chery, ...b.chery); o.drawImage(logos.gac, ...b.gac); }, want);
  } else targets.logos = targets.built;
  built = false;
}

/* particles: each name bursts into dots, which fly to BUILT BY YOU, then to the two logos */
function makeParticles() {
  const n = NP(), per = Math.ceil(n / slots.length);
  P = [];
  slots.forEach(sl => {
    const w = sl.s.length * sl.fs * 0.5;
    for (let k = 0; k < per; k++) P.push({ x: sl.x + (Math.random() - 0.5) * w, y: sl.y + (Math.random() - 0.5) * sl.fs * 0.7, sx: 0, sy: 0, gold: Math.random() < 0.7, r: (1.3 + Math.random() * 1.5) * Math.max(1, U() / 720), d: Math.random() * 0.6 });
  });
  const assign = (pts, key) => {
    const order = shuffle([...Array(P.length).keys()], key === 'b' ? 3 : 5);
    order.forEach((pi, i) => { const p = pts[Math.floor(i * pts.length / P.length) % pts.length]; P[pi][key] = [p[0] + (Math.random() - 0.5) * DPR, p[1] + (Math.random() - 0.5) * DPR]; });
  };
  assign(targets.built, 'b'); assign(targets.logos, 'l');
  P.forEach(p => { p.sx = p.x; p.sy = p.y; });
  built = true;
}

/* ---------- drawing helpers ---------- */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const fade = (t, a, b, f = 0.8) => clamp((t - a) / f) * clamp((b - t) / f);
function text(s, x, y, size, alpha, color = '255,255,255', weight = 600) {
  if (alpha <= 0) return;
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = `rgba(${color},${alpha})`;
  let fs = size; while (ctx.measureText(s).width > W * 0.9 && fs > 10) { fs *= 0.92; ctx.font = `${weight} ${fs}px ${FONT}`; }
  ctx.fillText(s, x, y);
}
const U = () => Math.min(W, H);

function frame(now) {
  requestAnimationFrame(frame);
  ctx.clearRect(0, 0, W, H);
  if (!(hasFilm && mode === 'run')) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
  if (mode === 'idle' || mode === 'black' || !slots.length) return hud('');
  if (mode === 'countdown') return countdown((now - cd0) / 1000);
  const t = hasFilm && !video.paused ? video.currentTime : (now - t0) / 1000;
  hud(`t ${t.toFixed(1)}s`);

  // 1. opening lines
  text(COPY.a, W / 2, H / 2, U() * 0.055, fade(t, 0.3, 3.6), '255,255,255', 300);
  text(COPY.b, W / 2, H / 2, U() * 0.085, fade(t, 3.9, 6.6), GOLD.join(','), 700);

  // 2. names appear; 3. they burst into particles at 27s
  const BURST = T.burst;
  if (t < BURST + 0.6) {
    const dim = t > T.burst - 6 ? 1 - 0.55 * clamp((t - (T.burst - 6)) / 1.5) : 1;
    let shown = 0;
    for (const sl of slots) {
      if (t < sl.at) continue; shown++;
      const a = clamp((t - sl.at) / 0.5), glow = 1 - clamp((t - sl.at) / 1.4);
      const out = t > BURST ? 1 - clamp((t - BURST) / 0.5) : 1;
      const size = sl.fs * (1 + glow * 0.5);
      const col = glow > 0.05 ? '255,255,255' : GOLD.join(',');
      text(sl.s, sl.x, sl.y, size, a * (0.55 + glow * 0.45) * dim * out, col, glow > 0.3 ? 700 : 500);
    }
    // counter
    const ca = fade(t, 7.2, T.burst - 5.5, 0.6);
    if (ca > 0) text(COPY.count(shown), W / 2, H - H * 0.065, U() * 0.04, ca, '255,255,255', 700);
    // the line over the full wall
    const la = fade(t, T.burst - 5, BURST, 0.7);
    if (la > 0) {
      ctx.fillStyle = `rgba(0,0,0,${la * 0.55})`; ctx.fillRect(0, H * 0.4, W, H * 0.2);
      if (W < H * 1.1) {
        text(`${slots.length} owners believed in us`, W / 2, H / 2 - U() * 0.045, U() * 0.07, la, '255,255,255', 700);
        text('before it was official.', W / 2, H / 2 + U() * 0.045, U() * 0.07, la, '255,255,255', 700);
      } else text(COPY.c(slots.length), W / 2, H / 2, U() * 0.06, la, '255,255,255', 700);
    }
  }

  // particles
  if (t >= BURST) {
    if (!built) makeParticles();
    const toBuilt = ease(clamp((t - BURST - 0.2) / 3.2));
    const toLogo = ease(clamp((t - T.logos) / 3.2));
    const settle = clamp((t - T.logos - 3.4) / 1.4); // particles fade as crisp logos appear
    const shimmer = Math.sin(now / 260);
    for (const p of P) {
      const tb = clamp((toBuilt - p.d * 0.25) / 0.75), tl = clamp((toLogo - p.d * 0.25) / 0.75);
      const bx = p.sx + (p.b[0] - p.sx) * tb, by = p.sy + (p.b[1] - p.sy) * tb;
      const x = bx + (p.l[0] - bx) * tl, y = by + (p.l[1] - by) * tl;
      const a = (0.9 + 0.1 * shimmer * (p.gold ? 1 : -1)) * (1 - settle * 0.95);
      ctx.fillStyle = p.gold ? `rgba(${GOLD},${a})` : `rgba(255,255,255,${a})`;
      ctx.fillRect(x - p.r / 2, y - p.r / 2, p.r, p.r);
    }
    if (settle > 0 && logos.chery && logos.gac) {
      const b = logoBoxes(); ctx.globalAlpha = settle;
      ctx.drawImage(logos.chery, ...b.chery); ctx.drawImage(logos.gac, ...b.gac); ctx.globalAlpha = 1;
    }
    const film = hasFilm && W > H;
    const ly = film ? H * 0.235 : H > W ? H * 0.72 : H * 0.68;
    text(COPY.launched, W / 2, ly, U() * (film ? 0.038 : 0.05), clamp((t - T.launched) / 1.2), '255,255,255', 300);
    text(COPY.thanks, W / 2, ly + U() * (film ? 0.075 : 0.1), U() * (film ? 0.06 : 0.075), clamp((t - T.thanks) / 1.2), GOLD.join(','), 700);
  }
}

function countdown(s) {
  hud(`countdown ${s.toFixed(1)}s`);
  const n = 10 - Math.floor(s);
  if (n >= 1) {
    const f = s % 1;
    ctx.strokeStyle = `rgba(${GOLD},0.6)`; ctx.lineWidth = U() * 0.008;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, U() * 0.3, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - s / 10)); ctx.stroke();
    text(String(n), W / 2, H / 2 + U() * 0.02, U() * 0.34 * (1.12 - f * 0.12), 1 - f * 0.3, '255,255,255', 800);
  } else {
    const a = clamp(1 - (s - 10) / 1.6); // white flash, then black for the unveil
    if (a > 0) { ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.fillRect(0, 0, W, H); }
  }
}

function hud(s) { $('hud').textContent = `${mode} ${s}  ·  ${NAMES.length} names  ·  Space start · C countdown · B black · R reset · F full screen`; }

addEventListener('keydown', e => {
  if (!$('signinView').hidden || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === 'f') { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); }
  if (!slots.length) return;
  const stopFilm = () => { video.pause(); video.style.opacity = 0; };
  if (k === ' ' || k === 'enter') {
    e.preventDefault(); $('readyView').hidden = true; built = false; mode = 'run'; t0 = performance.now(); document.body.classList.add('running');
    if (hasFilm) { video.currentTime = 0; video.style.opacity = 1; video.play().catch(() => {}); }
  }
  if (k === 'c') { stopFilm(); $('readyView').hidden = true; mode = 'countdown'; cd0 = performance.now(); }
  if (k === 'b') { stopFilm(); $('readyView').hidden = true; mode = 'black'; }
  if (k === 'r') { stopFilm(); mode = 'idle'; built = false; document.body.classList.remove('running'); $('readyView').hidden = false; }
  if (k === 'h') document.body.classList.toggle('showhud');
});

resize();
requestAnimationFrame(frame);
boot();
