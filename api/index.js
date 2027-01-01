const crypto = require('crypto');
const { Pool } = require('pg');

const DEFAULT_PASS = 'JITC2026';
const DEFAULT_ANSWER = 'jesus is the centre';
const DEFAULT_CLASS = {
  title: 'Foundations of Faith - Physical Bible Class',
  venue: 'Nairobi - Jesus Is The Centre Church Hall',
  time: 'Every Saturday - 10:00 AM to 12:30 PM',
  desc: 'Come and be taught in person. Bring your Bible and notebook. All are welcome - beginners and mature believers.',
  teacher: 'Teacher: Jesus Is The Centre Team | Contact via WhatsApp / Facebook',
};
const DEFAULT_CLASS_TITLES = [];
function normalizeClassTitles(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const title = typeof raw === 'string' ? raw.trim().slice(0, 150) : '';
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(title);
    if (out.length >= 30) break;
  }
  return out;
}
const SESSION_DAYS = 7;
const MAX_MEDIA_CHARS = 3600000;

let pool;
function db() {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 3,
      ssl: /sslmode=/.test(process.env.DATABASE_URL || '') ? undefined : { rejectUnauthorized: false },
    });
  }
  return pool;
}
const q = (text, params) => db().query(text, params);

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

function sendHtml(res, status, html) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    if (typeof req.body === 'string') {
      try { return resolve(JSON.parse(req.body)); } catch { return resolve({}); }
    }
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 4800000) { reject(new Error('Payload too large')); req.destroy(); return; }
      raw += chunk;
    });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve({}); } });
    req.on('error', reject);
  });
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const normText = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const normPhone = (v) => {
  const d = String(v || '').replace(/\D/g, '');
  return d.length === 10 && d.startsWith('0') ? '254' + d.slice(1) : d;
};
const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9_\-]{1,80}$/.test(v);
const validUrl = (v) => { const s = str(v, 500); return /^https?:\/\/[^\s]+$/i.test(s) ? s : ''; };
const validMedia = (media, type) => {
  const m = typeof media === 'string' ? media : '';
  if (!m) return { media: '', mediaType: '' };
  if (m.length > MAX_MEDIA_CHARS) return null;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(m)) return { media: m, mediaType: 'image' };
  if (/^data:video\/(mp4|webm|ogg|quicktime);base64,[A-Za-z0-9+/=]+$/.test(m)) return { media: m, mediaType: 'video' };
  return null;
};
const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const hashToken = (t) => hash('session:' + t);

function scrypt(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}
function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const NEWS_KEY = 'newsletter_state';

const escHtml = (s) => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const excerpt = (text, n) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 3).trimEnd() + '...' : t;
};
const fmtNairobi = (ms) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ms));
  } catch (e) { return ''; }
};
const newToken = () => crypto.randomBytes(16).toString('hex');

function siteUrl(req) {
  const h = req.headers || {};
  const host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
  if (!/^[A-Za-z0-9.\-:]{1,200}$/.test(host)) return '';
  const proto = String(h['x-forwarded-proto'] || '').split(',')[0].trim();
  const scheme = proto === 'http' || proto === 'https' ? proto : (/^(localhost|127\.)/.test(host) ? 'http' : 'https');
  return scheme + '://' + host;
}

function alertEmail(kind, d, site) {
  const link = site || 'the Jesus Is The Centre website';
  const footer = '\n\nGod bless you,\nJesus Is The Centre\nNairobi, Kenya\n\n---\nYou received this email because you signed up for the Jesus Is The Centre newsletter.\nTo stop receiving these alerts, unsubscribe here: ' + (site ? site + '/#newsletter' : 'the newsletter section of the website');
  if (kind === 'teaching') {
    return {
      subject: 'New Teaching: ' + d.title,
      body: 'Hello,\n\nA new teaching has just been posted on Jesus Is The Centre.\n\n' + d.title + (d.verse ? '\n' + d.verse : '') + '\n\n' + excerpt(d.body, 450) + '\n\nRead the full teaching here: ' + link + footer,
    };
  }
  if (kind === 'devotional') {
    return {
      subject: 'Daily Devotional: ' + d.title,
      body: 'Hello,\n\nToday\'s Daily Devotional is ready on Jesus Is The Centre.\n\n' + d.title + (d.verse ? '\n' + d.verse : '') + '\n\n' + excerpt(d.body, 450) + '\n\nRead the devotional here: ' + link + footer,
    };
  }
  if (kind === 'event') {
    return {
      subject: 'New Event: ' + d.title + ' - ' + fmtNairobi(d.dateTime),
      body: 'Hello,\n\nA new event has been announced by Jesus Is The Centre.\n\n' + d.title + '\nWhen: ' + fmtNairobi(d.dateTime) + '\nWhere: ' + (d.venue || 'Nairobi - Jesus Is The Centre Church Hall') + (d.desc ? '\n\n' + excerpt(d.desc, 450) : '') + '\n\nSee the full event details here: ' + link + footer,
    };
  }
  return {
    subject: 'New Class: ' + d.title,
    body: 'Hello,\n\nA new class is available at Jesus Is The Centre.\n\n' + d.title + (d.venue ? '\nWhere: ' + d.venue : '') + (d.time ? '\nWhen: ' + d.time : '') + (d.desc ? '\n\n' + excerpt(d.desc, 450) : '') + (d.teacher ? '\n\n' + d.teacher : '') + '\n\nClass details: ' + link + footer,
  };
}

async function readNewsletterState() {
  const r = await q('SELECT value FROM settings WHERE key = $1', [NEWS_KEY]);
  const v = (r.rows[0] && r.rows[0].value) || {};
  return {
    tokens: v.tokens && typeof v.tokens === 'object' ? v.tokens : {},
    unsubscribed: Array.isArray(v.unsubscribed) ? v.unsubscribed : [],
    alerts: Array.isArray(v.alerts) ? v.alerts : [],
  };
}

async function mutateNewsletterState(mutator) {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    await client.query("INSERT INTO settings (key, value, updated_at) VALUES ($1, '{}'::jsonb, now()) ON CONFLICT (key) DO NOTHING", [NEWS_KEY]);
    const r = await client.query('SELECT value FROM settings WHERE key = $1 FOR UPDATE', [NEWS_KEY]);
    const v = r.rows[0].value || {};
    const state = {
      tokens: v.tokens && typeof v.tokens === 'object' ? v.tokens : {},
      unsubscribed: Array.isArray(v.unsubscribed) ? v.unsubscribed : [],
      alerts: Array.isArray(v.alerts) ? v.alerts : [],
    };
    const next = (await mutator(state)) || state;
    await client.query('UPDATE settings SET value = $2::jsonb, updated_at = now() WHERE key = $1', [NEWS_KEY, JSON.stringify(next)]);
    await client.query('COMMIT');
    return next;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (e) { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

async function queueAlert(req, kind, sourceId, details, dueAt) {
  const mail = alertEmail(kind, details, siteUrl(req));
  const alert = {
    id: 'al_' + crypto.randomBytes(6).toString('hex'),
    kind,
    sourceId: String(sourceId),
    title: details.title,
    subject: mail.subject,
    body: mail.body,
    dueAt,
    createdAt: Date.now(),
    sentAt: null,
    sentTo: 0,
  };
  await mutateNewsletterState((st) => {
    st.alerts = st.alerts.filter((a) => !(a.kind === kind && a.sourceId === alert.sourceId && !a.sentAt));
    st.alerts.unshift(alert);
    if (st.alerts.length > 60) st.alerts = st.alerts.slice(0, 60);
    return st;
  });
  return alert;
}

async function safeQueueAlert(req, kind, sourceId, details, dueAt) {
  try {
    return await queueAlert(req, kind, sourceId, details, dueAt);
  } catch (err) {
    console.error('Newsletter alert failed', err && err.message ? err.message : err);
    return null;
  }
}

async function updatePendingAlerts(sourceId, kind, fn) {
  try {
    await mutateNewsletterState((st) => {
      st.alerts = st.alerts.map((a) => (a.sourceId === String(sourceId) && a.kind === kind && !a.sentAt ? fn(a) : a));
      return st;
    });
  } catch (err) {
    console.error('Newsletter alert update failed', err && err.message ? err.message : err);
  }
}

async function removePendingAlerts(sourceId, kind) {
  try {
    await mutateNewsletterState((st) => {
      st.alerts = st.alerts.filter((a) => !(a.sourceId === String(sourceId) && a.kind === kind && !a.sentAt));
      return st;
    });
  } catch (err) {
    console.error('Newsletter alert remove failed', err && err.message ? err.message : err);
  }
}

async function unsubscribeByToken(token) {
  if (!/^[a-f0-9]{32}$/.test(token)) return { ok: false };
  const rows = await q('SELECT email FROM newsletter');
  const state = await readNewsletterState();
  let match = '';
  for (const r of rows.rows) {
    const t = state.tokens[r.email];
    if (t && safeEqual(t, token)) { match = r.email; break; }
  }
  if (!match) return { ok: false };
  await mutateNewsletterState((st) => {
    if (!st.unsubscribed.includes(match)) st.unsubscribed.push(match);
    return st;
  });
  return { ok: true, email: match };
}

function unsubscribePage(result, site) {
  const title = result.ok ? 'You have been unsubscribed' : 'Unsubscribe link not valid';
  const msg = result.ok
    ? 'You have been unsubscribed. ' + result.email + ' will no longer receive email alerts from Jesus Is The Centre. You can sign up again anytime from the website.'
    : 'This unsubscribe link is not valid or the email is no longer on our newsletter list.';
  const back = site ? site + '/' : '/';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escHtml(title) + ' - Jesus Is The Centre</title></head>' +
    '<body style="margin:0;font-family:system-ui,-apple-system,\'Segoe UI\',sans-serif;background:#f6f1e7;color:#2b2118;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px">' +
    '<main style="max-width:520px;background:#fff;border:2px solid #c8a24a;border-radius:16px;padding:28px;text-align:center">' +
    '<h1 style="font-size:22px;margin:0 0 12px">' + escHtml(title) + '</h1><p style="line-height:1.6;margin:0 0 18px">' + escHtml(msg) + '</p>' +
    '<a href="' + escHtml(back) + '" style="color:#8a5a00;font-weight:bold">Return to Jesus Is The Centre</a></main></body></html>';
}

async function getSetting(key, fallback) {
  const r = await q('SELECT value FROM settings WHERE key = $1', [key]);
  return r.rows[0] ? r.rows[0].value : fallback;
}
async function setSetting(key, value) {
  await q(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)]
  );
}

async function ensureAdminAuth() {
  let auth = await getSetting('admin_auth', null);
  if (!auth) {
    const salt = crypto.randomBytes(16).toString('hex');
    const asalt = crypto.randomBytes(16).toString('hex');
    auth = {
      salt,
      hash: scrypt(DEFAULT_PASS, salt),
      question: 'What is the name of our church?',
      answerSalt: asalt,
      answerHash: scrypt(DEFAULT_ANSWER.toLowerCase(), asalt),
    };
    await setSetting('admin_auth', auth);
  }
  return auth;
}

async function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await q('INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, $2)', [hashToken(token), expires]);
  await q("DELETE FROM admin_sessions WHERE expires_at < now()").catch(() => {});
  return token;
}

async function isAdmin(req) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const r = await q('SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND expires_at > now()', [hashToken(token)]);
  return r.rowCount > 0;
}

function requireAdmin(ok) {
  if (!ok) {
    const err = new Error('Unauthorized');
    err.statusCode = 401;
    throw err;
  }
}

const visitorOf = (req, body) => {
  const v = str(req.headers['x-visitor-id'] || (body && body.visitorId), 64);
  return /^[A-Za-z0-9\-]{8,64}$/.test(v) ? v : 'anonymous';
};

async function addNotification(text) {
  await q('INSERT INTO notifications (text) VALUES ($1)', [String(text).slice(0, 300)]);
  await q('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 100)');
}

async function logVisit(page, visitorId) {
  await q('INSERT INTO visits (page, visitor_id) VALUES ($1, $2)', [String(page).slice(0, 80), visitorId]);
}

async function computeStats(days, admin) {
  const cutoff = new Date(Date.now() - days * 86400000);
  const rows = await q(
    `SELECT page, count(*)::int AS n FROM visits WHERE created_at >= $1 GROUP BY page`,
    [cutoff]
  );
  const actions = {};
  const pages = {};
  let views = 0;
  for (const r of rows.rows) {
    if (r.page.startsWith('action:')) actions[r.page.slice(7)] = r.n;
    else { pages[r.page] = r.n; views += r.n; }
  }
  const totals = (await q(
    `SELECT
       (SELECT count(*)::int FROM reactions WHERE kind = 'like') AS likes,
       (SELECT count(*)::int FROM reactions WHERE kind = 'fav') AS favs,
       (SELECT count(*)::int FROM comments WHERE deleted = false) AS comments,
       (SELECT coalesce(sum(value), 0)::int FROM counters WHERE kind = 'share') AS shares`
  )).rows[0];
  const stats = { views, actions, pages, totals };
  if (admin) {
    const regs = await q('SELECT data FROM registrations');
    const countries = {};
    const brackets = { '0-17': 0, '18-25': 0, '26-35': 0, '36-50': 0, '51+': 0, Unknown: 0 };
    for (const row of regs.rows) {
      const r = row.data || {};
      const country = str(r.location || 'Nairobi, Kenya', 100).split(',').pop().trim() || 'Kenya';
      countries[country] = (countries[country] || 0) + 1;
      const age = parseInt(r.age, 10);
      if (isNaN(age)) brackets.Unknown++;
      else if (age <= 17) brackets['0-17']++;
      else if (age <= 25) brackets['18-25']++;
      else if (age <= 35) brackets['26-35']++;
      else if (age <= 50) brackets['36-50']++;
      else brackets['51+']++;
    }
    stats.countries = countries;
    stats.brackets = brackets;
  }
  return stats;
}

async function getState(req) {
  const visitor = visitorOf(req, null);
  const admin = await isAdmin(req);

  const [
  classInfo, classTitleRows, adMedia, adType, featuredVideoRows,
  teachings, devotionals, events, testimonies,
  reactions, counters, comments,
  regCount, newsRows, notifications, newsStateRes,
  ] = await Promise.all([
  getSetting('class_info', DEFAULT_CLASS),
  getSetting('class_titles', DEFAULT_CLASS_TITLES),
  getSetting('ad_media', ''),
  getSetting('ad_type', 'image'),
  getSetting('featured_videos', []),
    q('SELECT id, data, publish_at, deleted FROM teachings ORDER BY created_at DESC'),
    q('SELECT id, data, publish_at, created_at FROM devotionals ORDER BY publish_at DESC'),
    q('SELECT id, data, date_time FROM events ORDER BY created_at DESC'),
    admin
      ? q('SELECT id, data, approved, featured, created_at FROM testimonies ORDER BY created_at DESC')
      : q('SELECT id, data, approved, featured, created_at FROM testimonies WHERE approved = true ORDER BY created_at DESC'),
    q('SELECT post_id, kind, count(*)::int AS n FROM reactions GROUP BY post_id, kind'),
    q("SELECT post_id, value::int AS value FROM counters WHERE kind = 'share'"),
    q('SELECT id, post_id, name, body, owner_id, created_at FROM comments WHERE deleted = false ORDER BY created_at ASC LIMIT 2000'),
    q('SELECT count(*)::int AS n FROM registrations'),
    q('SELECT name, email, created_at FROM newsletter ORDER BY created_at DESC'),
    q('SELECT id, text, created_at FROM notifications ORDER BY id DESC LIMIT 50'),
    readNewsletterState(),
  ]);

  let newsState = newsStateRes;
  const unsubscribedEmails = new Set(newsState.unsubscribed);
  const subscribers = newsRows.rows.map((r) => ({ name: r.name, email: r.email, date: r.created_at, unsubscribed: unsubscribedEmails.has(r.email) }));
  const activeNewsCount = subscribers.filter((s) => !s.unsubscribed).length;

  const interactions = {};
  const getInter = (id) => {
    if (!interactions[id]) interactions[id] = { likes: 0, favs: 0, shares: 0, comments: [], liked: false, faved: false };
    return interactions[id];
  };
  for (const r of reactions.rows) getInter(r.post_id)[r.kind === 'fav' ? 'favs' : 'likes'] = r.n;
  for (const r of counters.rows) getInter(r.post_id).shares = r.value;
  if (visitor !== 'anonymous') {
    const mine = await q('SELECT post_id, kind FROM reactions WHERE visitor_id = $1', [visitor]);
    for (const r of mine.rows) {
      const it = getInter(r.post_id);
      if (r.kind === 'like') it.liked = true;
      if (r.kind === 'fav') it.faved = true;
    }
  }
  for (const c of comments.rows) {
    getInter(c.post_id).comments.push({
      id: c.id,
      name: c.name,
      text: c.body,
      time: c.created_at,
      canDelete: c.owner_id === visitor,
    });
  }

  const state = {
    serverTime: Date.now(),
    classInfo: classInfo || DEFAULT_CLASS,
    classTitles: normalizeClassTitles(classTitleRows),
    ad: adMedia || '',
    adType: adType || 'image',
  featuredVideos: Array.isArray(featuredVideoRows) ? featuredVideoRows.filter((v) => typeof v === 'string' && /^[A-Za-z0-9_\-]{1,80}$/.test(v)) : [],
    teachings: teachings.rows.map((r) => (r.deleted ? { id: r.id, deleted: true } : { ...r.data, id: r.id, publishAt: Number(r.publish_at) })),
    devotionals: devotionals.rows.map((r) => ({ ...r.data, id: r.id, publishAt: Number(r.publish_at) })),
    events: events.rows.map((r) => ({ ...r.data, id: r.id, dateTime: Number(r.date_time) })),
    testimonies: testimonies.rows.map((r) => ({ ...r.data, id: r.id, approved: r.approved, featured: r.featured, date: r.created_at })),
    interactions,
    regCount: regCount.rows[0].n,
    newsCount: activeNewsCount,
    notifications: notifications.rows.map((n) => ({ id: n.id, text: n.text, time: n.created_at })),
    stats: { week: await computeStats(7, false), month: await computeStats(30, false) },
    admin: null,
  };

  if (admin) {
    const [regs, prayers, adminTestimonies] = await Promise.all([
      q('SELECT id, data, created_at FROM registrations ORDER BY created_at DESC'),
      q('SELECT id, data, created_at FROM prayers ORDER BY created_at DESC'),
      q('SELECT id, data, approved, featured, created_at FROM testimonies ORDER BY created_at DESC'),
    ]);
    if (subscribers.some((s) => !newsState.tokens[s.email])) {
      newsState = await mutateNewsletterState((st) => {
        for (const s of subscribers) if (!st.tokens[s.email]) st.tokens[s.email] = newToken();
        return st;
      });
    }
    state.admin = {
      regs: regs.rows.map((r) => ({ ...r.data, id: r.id, date: r.created_at })),
      prayers: prayers.rows.map((r) => ({ ...r.data, id: r.id, date: r.created_at })),
      newsletter: subscribers.map((s) => ({ ...s, token: newsState.tokens[s.email] || '' })),
      newsletterAlerts: [...newsState.alerts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 40),
      newsletterCounts: { active: activeNewsCount, unsubscribed: subscribers.length - activeNewsCount },
      testimonies: adminTestimonies.rows.map((r) => ({ ...r.data, id: r.id, approved: r.approved, featured: r.featured, date: r.created_at })),
      stats: { week: await computeStats(7, true), month: await computeStats(30, true) },
    };
  }
  return state;
}

async function handleAction(req, body) {
  const action = str(body.action, 40);
  const visitor = visitorOf(req, body);
  const admin = await isAdmin(req);
  const needAdmin = () => requireAdmin(admin);

  switch (action) {
    case 'login': {
      const auth = await ensureAdminAuth();
      const pass = str(body.password, 200);
      if (!safeEqual(scrypt(pass, auth.salt), auth.hash)) {
        return { status: 401, body: { error: 'Wrong passcode' } };
      }
      return { body: { ok: true, token: await createSession() } };
    }
    case 'logout': {
      const header = req.headers.authorization || '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (token) await q('DELETE FROM admin_sessions WHERE token_hash = $1', [hashToken(token)]);
      return { body: { ok: true } };
    }
    case 'changePassword': {
      needAdmin();
      const auth = await ensureAdminAuth();
      if (!safeEqual(scrypt(str(body.oldPassword, 200), auth.salt), auth.hash)) {
        return { status: 400, body: { error: 'Wrong current password' } };
      }
      const newPass = str(body.newPassword, 200);
      if (newPass.length < 4) return { status: 400, body: { error: 'New password must be 4+ characters' } };
      const salt = crypto.randomBytes(16).toString('hex');
      const next = { ...auth, salt, hash: scrypt(newPass, salt) };
      const question = str(body.question, 200);
      const answer = str(body.answer, 200).toLowerCase();
      if (question && answer) {
        const asalt = crypto.randomBytes(16).toString('hex');
        next.question = question;
        next.answerSalt = asalt;
        next.answerHash = scrypt(answer, asalt);
      }
      await setSetting('admin_auth', next);
      return { body: { ok: true, message: 'Password changed and saved.' } };
    }
    case 'resetByAnswer': {
      const auth = await ensureAdminAuth();
      const answer = str(body.answer, 200).toLowerCase();
      if (!answer || !safeEqual(scrypt(answer, auth.answerSalt), auth.answerHash)) {
        return { status: 400, body: { error: 'Wrong answer' } };
      }
      const salt = crypto.randomBytes(16).toString('hex');
      await setSetting('admin_auth', { ...auth, salt, hash: scrypt(DEFAULT_PASS, salt) });
      return { body: { ok: true, message: 'Correct! Password reset to ' + DEFAULT_PASS + ' - login then change it again.' } };
    }
    case 'addTeaching': {
      needAdmin();
      const title = str(body.title, 200);
      const writeUp = str(body.body, 20000);
      if (!title || !writeUp) return { status: 400, body: { error: 'Add title and write-up' } };
      const m = validMedia(body.media, body.mediaType);
      if (!m) return { status: 400, body: { error: 'Media file is too large.' } };
      const publishAt = clampInt(body.publishAt, 0, 4102444800000, Date.now());
      const data = {
        title,
        verse: str(body.verse, 300),
        preview: writeUp,
        body: writeUp,
        link: validUrl(body.link) || 'https://keziaominde.wordpress.com/',
        media: m.media,
        mediaType: m.mediaType,
      };
      const id = 't_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO teachings (id, data, publish_at) VALUES ($1, $2::jsonb, $3)', [id, JSON.stringify(data), publishAt]);
      await addNotification('New Teaching: ' + title);
      const alert = await safeQueueAlert(req, 'teaching', id, { title, verse: data.verse, body: writeUp }, publishAt);
      return { body: { ok: true, id, alertQueued: !!alert } };
    }
    case 'rescheduleTeaching': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid post' } };
      const publishAt = clampInt(body.publishAt, 0, 4102444800000, Date.now());
      const r = await q('UPDATE teachings SET publish_at = $2 WHERE id = $1 AND deleted = false', [body.id, publishAt]);
      if (!r.rowCount) return { status: 404, body: { error: 'Default teachings cannot be rescheduled.' } };
      await updatePendingAlerts(body.id, 'teaching', (a) => ({ ...a, dueAt: publishAt }));
      return { body: { ok: true } };
    }
    case 'deleteTeaching': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid post' } };
      if (body.id.startsWith('def')) {
        await q(
          `INSERT INTO teachings (id, data, publish_at, deleted) VALUES ($1, '{}'::jsonb, 0, true)
           ON CONFLICT (id) DO UPDATE SET deleted = true`,
          [body.id]
        );
      } else {
        await q('DELETE FROM teachings WHERE id = $1', [body.id]);
      }
      await q('DELETE FROM comments WHERE post_id = $1', [body.id]);
      await q('DELETE FROM reactions WHERE post_id = $1', [body.id]);
      await q('DELETE FROM counters WHERE post_id = $1', [body.id]);
      await removePendingAlerts(body.id, 'teaching');
      return { body: { ok: true } };
    }
    case 'addDevotional': {
      needAdmin();
      const title = str(body.title, 200);
      const writeUp = str(body.body, 20000);
      if (!title || !writeUp) return { status: 400, body: { error: 'Add title and write-up' } };
      const m = validMedia(body.media, body.mediaType);
      if (!m) return { status: 400, body: { error: 'Media file is too large.' } };
      const publishAt = clampInt(body.publishAt, 0, 4102444800000, Date.now());
      const data = {
        title,
        verse: str(body.verse, 300),
        preview: writeUp,
        body: writeUp,
        link: validUrl(body.link),
        media: m.media,
        mediaType: m.mediaType,
      };
      const id = 'devo_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO devotionals (id, data, publish_at) VALUES ($1, $2::jsonb, $3)', [id, JSON.stringify(data), publishAt]);
      await addNotification('New Devotional: ' + title);
      const alert = await safeQueueAlert(req, 'devotional', id, { title, verse: data.verse, body: writeUp }, publishAt);
      return { body: { ok: true, id, alertQueued: !!alert } };
    }
    case 'rescheduleDevotional': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid devotional' } };
      const publishAt = clampInt(body.publishAt, 0, 4102444800000, Date.now());
      await q('UPDATE devotionals SET publish_at = $2 WHERE id = $1', [body.id, publishAt]);
      await updatePendingAlerts(body.id, 'devotional', (a) => ({ ...a, dueAt: publishAt }));
      return { body: { ok: true } };
    }
    case 'deleteDevotional': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid devotional' } };
      await q('DELETE FROM devotionals WHERE id = $1', [body.id]);
      await removePendingAlerts(body.id, 'devotional');
      return { body: { ok: true } };
    }
    case 'addEvent': {
      needAdmin();
      const title = str(body.title, 200);
      const dateTime = clampInt(body.dateTime, 0, 4102444800000, 0);
      if (!title || !dateTime) return { status: 400, body: { error: 'Add event title and date/time' } };
      const m = validMedia(body.ad, body.adType);
      if (!m) return { status: 400, body: { error: 'Media file is too large.' } };
      const data = {
        title,
        venue: str(body.venue, 200) || 'Nairobi - Jesus Is The Centre Church Hall',
        desc: str(body.desc, 5000),
        ad: m.media,
        adType: m.mediaType,
      };
      const id = 'ev_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO events (id, data, date_time) VALUES ($1, $2::jsonb, $3)', [id, JSON.stringify(data), dateTime]);
      await addNotification('New Event: ' + title);
      const alert = await safeQueueAlert(req, 'event', id, { title, dateTime, venue: data.venue, desc: data.desc }, Date.now());
      return { body: { ok: true, id, alertQueued: !!alert } };
    }
    case 'rescheduleEvent': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid event' } };
      const dateTime = clampInt(body.dateTime, 0, 4102444800000, 0);
      if (!dateTime) return { status: 400, body: { error: 'Pick new date/time' } };
      await q('UPDATE events SET date_time = $2 WHERE id = $1', [body.id, dateTime]);
      const ev = await q('SELECT data FROM events WHERE id = $1', [body.id]);
      if (ev.rowCount) {
        const d = ev.rows[0].data || {};
        const mail = alertEmail('event', { title: d.title, dateTime, venue: d.venue, desc: d.desc }, siteUrl(req));
        await updatePendingAlerts(body.id, 'event', (a) => ({ ...a, subject: mail.subject, body: mail.body }));
      }
      return { body: { ok: true } };
    }
    case 'deleteEvent': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid event' } };
      await q('DELETE FROM events WHERE id = $1', [body.id]);
      await removePendingAlerts(body.id, 'event');
      return { body: { ok: true } };
    }
    case 'saveClass': {
      needAdmin();
      const info = body.classInfo || {};
      const clean = {
        title: str(info.title, 200),
        venue: str(info.venue, 200),
        time: str(info.time, 200),
        desc: str(info.desc, 5000),
        teacher: str(info.teacher, 300),
      };
      if (!clean.title) return { status: 400, body: { error: 'Class title is required' } };
      const prev = await getSetting('class_info', DEFAULT_CLASS);
      await setSetting('class_info', clean);
      const titles = normalizeClassTitles(await getSetting('class_titles', DEFAULT_CLASS_TITLES));
      if (!titles.some((t) => t.toLowerCase() === clean.title.toLowerCase())) {
        const nextTitles = normalizeClassTitles([...titles, clean.title]);
        if (nextTitles.some((t) => t.toLowerCase() === clean.title.toLowerCase())) await setSetting('class_titles', nextTitles);
      }
      await addNotification('Class update: ' + clean.title);
      const changed = ['title', 'venue', 'time', 'desc', 'teacher'].some((k) => String((prev || {})[k] || '') !== clean[k]);
      const alert = body.notify !== false && changed ? await safeQueueAlert(req, 'class', 'class', clean, Date.now()) : null;
      return { body: { ok: true, alertQueued: !!alert } };
    }
    case 'addClassTitle': {
      needAdmin();
      const title = str(body.title, 150).trim();
      if (!title) return { status: 400, body: { error: 'Enter a class title' } };
      const current = normalizeClassTitles(await getSetting('class_titles', DEFAULT_CLASS_TITLES));
      if (current.some((t) => t.toLowerCase() === title.toLowerCase())) {
        return { body: { ok: true, classTitles: current } };
      }
      if (current.length >= 30) return { status: 400, body: { error: 'You can add up to 30 classes' } };
      const next = [...current, title];
      await setSetting('class_titles', next);
      return { body: { ok: true, classTitles: next } };
    }
    case 'removeClassTitle': {
      needAdmin();
      const index = Number(body.index);
      const current = normalizeClassTitles(await getSetting('class_titles', DEFAULT_CLASS_TITLES));
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return { status: 400, body: { error: 'Class not found' } };
      }
      const next = current.filter((_, i) => i !== index);
      await setSetting('class_titles', next);
      return { body: { ok: true, classTitles: next } };
    }
    case 'saveAd': {
      needAdmin();
      const m = validMedia(body.media, body.mediaType);
      if (!m || !m.media) return { status: 400, body: { error: 'Choose an advert first' } };
      await setSetting('ad_media', m.media);
      await setSetting('ad_type', m.mediaType);
      return { body: { ok: true } };
    }
    case 'removeAd': {
      needAdmin();
      await setSetting('ad_media', '');
      return { body: { ok: true } };
    }
    case 'register': {
      const name = str(body.name, 120);
      const phone = str(body.phone, 40);
      if (!name || !phone) return { status: 400, body: { error: 'Please add Name and Phone' } };
      const kind = str(body.kind, 20) === 'deliverance' ? 'deliverance' : 'class';
      const area = str(body.area, 2000);
      if (kind === 'deliverance' && !area) {
        return { status: 400, body: { error: 'Please explain the area you need deliverance' } };
      }
      if (kind === 'class' && !str(body.cls, 150)) {
        return { status: 400, body: { error: 'Please choose a class' } };
      }
      const data = {
        kind,
        name,
        phone,
        email: str(body.email, 150),
        age: str(body.age, 4),
        gender: str(body.gender, 40),
        cls: kind === 'deliverance' ? 'Deliverance Session' : str(body.cls, 150),
        area: kind === 'deliverance' ? area : '',
        location: str(body.location, 150),
        hear: str(body.hear, 100),
        msg: str(body.msg, 2000),
      };
      const clsKey = normText(data.cls);
      const phoneKey = normPhone(phone);
      const nameKey = normText(name);
      const existing = await q(
        "SELECT data FROM registrations WHERE lower(btrim(coalesce(data->>'cls', ''))) = lower(btrim($1))",
        [data.cls]
      );
      const alreadyRegistered = existing.rows.some((row) => {
        const d = row.data || {};
        if (normText(d.cls) !== clsKey) return false;
        return (phoneKey && normPhone(d.phone) === phoneKey) || (nameKey && normText(d.name) === nameKey);
      });
      if (alreadyRegistered) {
        return {
          status: 409,
          body: { error: 'This person is already registered for this ' + (kind === 'deliverance' ? 'deliverance session.' : 'class.') },
        };
      }
      const id = 'reg_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO registrations (id, data) VALUES ($1, $2::jsonb)', [id, JSON.stringify(data)]);
      await addNotification(kind === 'deliverance'
        ? 'New deliverance registration: ' + name + ' - ' + area.slice(0, 120)
        : 'New registration: ' + name + ' for ' + (data.cls || 'class'));
      return { body: { ok: true } };
    }
    case 'deleteRegistration': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid registration' } };
      await q('DELETE FROM registrations WHERE id = $1', [body.id]);
      return { body: { ok: true } };
    }
    case 'subscribeNewsletter': {
      const name = str(body.name, 120);
      const email = str(body.email, 200).toLowerCase();
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { status: 400, body: { error: 'Please add your name and valid email' } };
      }
      const exists = await q('SELECT 1 FROM newsletter WHERE email = $1', [email]);
      let reactivated = false;
      if (exists.rowCount) {
        await mutateNewsletterState((st) => {
          if (st.unsubscribed.includes(email)) { st.unsubscribed = st.unsubscribed.filter((e) => e !== email); reactivated = true; }
          if (!st.tokens[email]) st.tokens[email] = newToken();
          return st;
        });
        return { body: { ok: true, already: !reactivated, reactivated } };
      }
      await q('INSERT INTO newsletter (email, name) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING', [email, name]);
      await mutateNewsletterState((st) => {
        st.unsubscribed = st.unsubscribed.filter((e) => e !== email);
        if (!st.tokens[email]) st.tokens[email] = newToken();
        return st;
      });
      return { body: { ok: true, already: false, reactivated: false } };
    }
    case 'unsubscribeNewsletter': {
      const email = str(body.email, 200).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 400, body: { error: 'Please add a valid email' } };
      const r = await q('SELECT 1 FROM newsletter WHERE email = $1', [email]);
      if (r.rowCount) {
        await mutateNewsletterState((st) => {
          if (!st.unsubscribed.includes(email)) st.unsubscribed.push(email);
          return st;
        });
      }
      return { body: { ok: true, message: 'If that email was signed up, it has been unsubscribed from email alerts.' } };
    }
    case 'markAlertSent': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid alert' } };
      const rows = await q('SELECT email FROM newsletter');
      const st = await readNewsletterState();
      const active = rows.rows.filter((r) => !st.unsubscribed.includes(r.email)).length;
      const sentAt = Date.now();
      await mutateNewsletterState((s) => {
        s.alerts = s.alerts.map((a) => (a.id === body.id && !a.sentAt ? { ...a, sentAt, sentTo: active } : a));
        return s;
      });
      return { body: { ok: true, sentTo: active } };
    }
    case 'deleteAlert': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid alert' } };
      await mutateNewsletterState((s) => {
        s.alerts = s.alerts.filter((a) => a.id !== body.id);
        return s;
      });
      return { body: { ok: true } };
    }
    case 'submitPrayer': {
      const name = str(body.name, 120) || 'Anonymous';
      const req = str(body.req, 4000);
      if (!req) return { status: 400, body: { error: 'Please write your prayer request' } };
      const isPrivate = !!body.private;
      const data = { name, phone: str(body.phone, 40), req, private: isPrivate };
      const id = 'pray_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO prayers (id, data, is_private) VALUES ($1, $2::jsonb, $3)', [id, JSON.stringify(data), isPrivate]);
      await addNotification('New Prayer Request from ' + name);
      return { body: { ok: true, name } };
    }
    case 'deletePrayer': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid prayer request' } };
      await q('DELETE FROM prayers WHERE id = $1', [body.id]);
      return { body: { ok: true } };
    }
    case 'submitTestimony': {
      const name = str(body.name, 120);
      const title = str(body.title, 200);
      const text = str(body.body, 15000);
      if (!name || !title || !text) return { status: 400, body: { error: 'Please add name, title and testimony' } };
      const m = validMedia(body.media, body.mediaType);
      if (!m) return { status: 400, body: { error: 'Media file is too large.' } };
      const data = { name, title, body: text, media: m.media, mediaType: m.mediaType };
      const id = 'test_' + crypto.randomBytes(6).toString('hex');
      await q('INSERT INTO testimonies (id, data) VALUES ($1, $2::jsonb)', [id, JSON.stringify(data)]);
      await addNotification('New Testimony waiting approval from ' + name + ': ' + title);
      return { body: { ok: true, name } };
    }
    case 'approveTestimony': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid testimony' } };
      await q('UPDATE testimonies SET featured = CASE WHEN approved THEN false ELSE featured END, approved = NOT approved WHERE id = $1', [body.id]);
      return { body: { ok: true } };
    }
  case 'featureTestimony': {
  needAdmin();
  if (!validId(body.id)) return { status: 400, body: { error: 'Invalid testimony' } };
  await q('UPDATE testimonies SET featured = NOT featured, approved = true WHERE id = $1', [body.id]);
  return { body: { ok: true } };
  }
  case 'featureVideo': {
  needAdmin();
  if (!validId(body.id)) return { status: 400, body: { error: 'Invalid video' } };
  const current = await getSetting('featured_videos', []);
  const list = Array.isArray(current) ? current.filter(validId) : [];
  const on = list.includes(body.id);
  const next = on ? list.filter((id) => id !== body.id) : [...list, body.id].slice(-40);
  await setSetting('featured_videos', next);
  return { body: { ok: true, featured: !on } };
  }
    case 'deleteTestimony': {
      needAdmin();
      if (!validId(body.id)) return { status: 400, body: { error: 'Invalid testimony' } };
      await q('DELETE FROM testimonies WHERE id = $1', [body.id]);
      await q('DELETE FROM comments WHERE post_id = $1', [body.id]);
      await q('DELETE FROM reactions WHERE post_id = $1', [body.id]);
      await q('DELETE FROM counters WHERE post_id = $1', [body.id]);
      return { body: { ok: true } };
    }
    case 'like':
    case 'fav': {
      if (!validId(body.postId)) return { status: 400, body: { error: 'Invalid post' } };
      if (visitor === 'anonymous') return { status: 400, body: { error: 'Visitor id required' } };
      const exists = await q('SELECT 1 FROM reactions WHERE post_id = $1 AND kind = $2 AND visitor_id = $3', [body.postId, action, visitor]);
      if (exists.rowCount) {
        await q('DELETE FROM reactions WHERE post_id = $1 AND kind = $2 AND visitor_id = $3', [body.postId, action, visitor]);
      } else {
        await q('INSERT INTO reactions (post_id, kind, visitor_id) VALUES ($1, $2, $3)', [body.postId, action, visitor]);
        await logVisit('action:' + (action === 'fav' ? 'favorite' : 'like'), visitor);
      }
      return { body: { ok: true } };
    }
    case 'share': {
      if (!validId(body.postId)) return { status: 400, body: { error: 'Invalid post' } };
      await q(
        `INSERT INTO counters (post_id, kind, value) VALUES ($1, 'share', 1)
         ON CONFLICT (post_id, kind) DO UPDATE SET value = counters.value + 1`,
        [body.postId]
      );
      await logVisit('action:share', visitor);
      return { body: { ok: true } };
    }
    case 'comment': {
      if (!validId(body.postId)) return { status: 400, body: { error: 'Invalid post' } };
      if (visitor === 'anonymous') return { status: 400, body: { error: 'Visitor id required' } };
      const name = str(body.name, 60) || 'Visitor';
      const text = str(body.text, 1000);
      if (!text) return { status: 400, body: { error: 'Write a comment first' } };
      const id = 'c_' + crypto.randomBytes(8).toString('hex');
      await q('INSERT INTO comments (id, post_id, name, body, owner_id) VALUES ($1, $2, $3, $4, $5)', [id, body.postId, name, text, visitor]);
      await logVisit('action:comment', visitor);
      await addNotification('New comment by ' + name + ' on a post');
      return { body: { ok: true, id } };
    }
    case 'deleteComment': {
      if (!validVisitorCheck(visitor)) return { status: 400, body: { error: 'Visitor id required' } };
      if (!validId(body.commentId)) return { status: 400, body: { error: 'Invalid comment' } };
      await q('UPDATE comments SET deleted = true WHERE id = $1 AND owner_id = $2', [body.commentId, visitor]);
      return { body: { ok: true } };
    }
    case 'track': {
      if (visitor === 'anonymous') return { body: { ok: true } };
      const page = /^[a-z:]{1,40}$/i.test(body.page || '') ? body.page : 'home';
      const recent = await q(
        "SELECT 1 FROM visits WHERE visitor_id = $1 AND page = $2 AND created_at > now() - interval '30 seconds' LIMIT 1",
        [visitor, page]
      );
      if (!recent.rowCount) await logVisit(page, visitor);
      return { body: { ok: true } };
    }
    default:
      return { status: 400, body: { error: 'Unknown action' } };
  }
}

const validVisitorCheck = (v) => v !== 'anonymous';

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (req.method === 'GET' && url.searchParams.has('unsubscribe')) {
      const result = await unsubscribeByToken(str(url.searchParams.get('unsubscribe'), 64));
      sendHtml(res, result.ok ? 200 : 404, unsubscribePage(result, siteUrl(req)));
      return;
    }
    if (req.method === 'GET') {
      send(res, 200, await getState(req));
      return;
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const result = await handleAction(req, body || {});
      send(res, result.status || 200, result.body);
      return;
    }
    send(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    if (err && err.statusCode === 401) {
      send(res, 401, { error: 'Unauthorized' });
      return;
    }
    if (err && err.statusCode === 400) {
      send(res, 400, { error: err.message });
      return;
    }
    console.error('API error', err && err.stack ? err.stack : err);
    send(res, 500, { error: 'Server error. Please try again.' });
  }
};
