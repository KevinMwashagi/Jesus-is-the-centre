const API = '/api';
const MINISTRY_EMAIL = 'Jesustcentre@gmail.com';
const DEFAULT_CLASS_INFO = { title: 'Foundations of Faith - Physical Bible Class', venue: 'Nairobi - Jesus Is The Centre Church Hall', time: 'Every Saturday - 10:00 AM to 12:30 PM', desc: 'Come and be taught in person. Bring your Bible and notebook. All are welcome - beginners and mature believers.', teacher: 'Teacher: Jesus Is The Centre Team | Contact via WhatsApp / Facebook' };

let visitorId = localStorage.getItem('jitc_visitor');
if (!visitorId) {
  visitorId = (crypto.randomUUID ? crypto.randomUUID() : 'v' + Date.now() + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9\-]/g, '');
  localStorage.setItem('jitc_visitor', visitorId);
}
let adminToken = sessionStorage.getItem('jitc_admin_token') || '';
let clockOffset = 0;
const nowMs = () => Date.now() + clockOffset;

let classInfo = { ...DEFAULT_CLASS_INFO };
let classTitles = [];
let adMedia = '', adType = 'image';
let scheduled = [], deleted = [], devotionals = [], testimonies = [], prayers = [], eventsList = [], regs = [], subs = [], subAlerts = [], notifs = [], interactions = {}, featuredVideos = [];
let regCount = 0, newsCount = 0, stats = null, adminStats = null;
const ALERT_LABELS = { teaching: 'New Teaching', devotional: 'Daily Devotional', event: 'New Event', class: 'New Class' };
let currentPeriod = 'week';

function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fmt(ts) { return ts ? new Date(ts).toLocaleString() : ''; }
function mediaTag(m, type, cls) {
  if (!m) return '';
  if (type === 'video') return '<video class="' + (cls || 'post-vid') + '" controls src="' + esc(m) + '"></video>';
  return '<img class="' + (cls || 'post-img') + '" src="' + esc(m) + '" alt="">';
}

async function request(method, action, payload) {
  const headers = { 'X-Visitor-Id': visitorId };
  if (adminToken) headers.Authorization = 'Bearer ' + adminToken;
  const opts = { method, headers };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify({ action: action, visitorId: visitorId, ...(payload || {}) });
  }
  const res = await fetch(API, opts);
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (!res.ok) {
    if (res.status === 401 && adminToken) {
      adminToken = '';
      sessionStorage.removeItem('jitc_admin_token');
    }
    const err = new Error(data.error || 'Something went wrong. Please try again.');
    err.status = res.status;
    throw err;
  }
  return data;
}

function userIsEditing() {
  const ae = document.activeElement;
  if (ae && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ae.tagName)) return true;
  if (document.querySelector('.commentsBox[style*="block"]')) return true;
  const draftIds = ['tTitle', 'tBody', 'dTitle', 'dBody', 'eTitle', 'eDesc', 'cTitle', 'pReq', 'testBody', 'rName', 'delName'];
  return draftIds.some(id => { const el = document.getElementById(id); return el && el.value && el.offsetParent !== null; });
}
async function loadState(opts) {
  const silent = opts && opts.silent;
  try {
    const st = await request('GET');
    if (opts && opts.poll && userIsEditing()) return true;
    clockOffset = st.serverTime - Date.now();
    classInfo = st.classInfo || { ...DEFAULT_CLASS_INFO };
    classTitles = Array.isArray(st.classTitles) ? st.classTitles : [];
    adMedia = st.ad || '';
    adType = st.adType || 'image';
    const rows = st.teachings || [];
    scheduled = rows.filter(r => !r.deleted);
    deleted = rows.filter(r => r.deleted).map(r => r.id);
    devotionals = st.devotionals || [];
    eventsList = st.events || [];
    interactions = st.interactions || {};
    featuredVideos = st.featuredVideos || [];
    regCount = st.regCount || 0;
    newsCount = st.newsCount || 0;
    notifs = st.notifications || [];
    stats = st.stats || null;
    adminStats = st.admin ? st.admin.stats : null;
    if (st.admin) {
      testimonies = st.admin.testimonies || [];
      prayers = st.admin.prayers || [];
      regs = st.admin.regs || [];
      subs = st.admin.newsletter || [];
      subAlerts = st.admin.newsletterAlerts || [];
    } else {
      testimonies = st.testimonies || [];
      prayers = [];
      regs = [];
      subs = [];
      subAlerts = [];
    }
    renderAll(opts && opts.init);
    return true;
  } catch (e) {
    if (!silent) console.error('[v0] Failed to load site data', e.message);
    return false;
  }
}
async function refresh() { return loadState({ silent: true }); }

async function run(action, payload) {
  try {
    const r = await request('POST', action, payload);
    await refresh();
    return r;
  } catch (e) {
    alert(e.message);
    return null;
  }
}

function renderAll(init) {
  renderClass(!!init);
  updateRegCount();
  render();
  renderNotif();
}

/* ---------- Media previews (images resized before upload so they fit the request limit) ---------- */
function readMediaFile(file, cb) {
  if (!file) return;
  if (file.type.startsWith('video')) {
    if (file.size > 3.2 * 1024 * 1024) { alert('Video is too large (max 3MB). Please trim it or paste a link instead.'); return; }
    const rd = new FileReader();
    rd.onload = e => cb(e.target.result, 'video');
    rd.readAsDataURL(file);
    return;
  }
  if (!file.type.startsWith('image/')) { alert('Please choose a JPG, PNG or video file.'); return; }
  const rd = new FileReader();
  rd.onload = e => {
    const img = new Image();
    img.onload = () => {
      const max = 1280;
      let w = img.width, h = img.height;
      if (w > max || h > max) { const r = Math.min(max / w, max / h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      cb(c.toDataURL('image/jpeg', 0.82), 'image');
    };
    img.onerror = () => alert('Could not read that image. Try another JPG or PNG.');
    img.src = e.target.result;
  };
  rd.readAsDataURL(file);
}

let tempMedia = '', tempType = '';
function previewMedia() {
  readMediaFile(document.getElementById('tMedia').files[0], (data, type) => {
    tempMedia = data; tempType = type;
    document.getElementById('previewBox').innerHTML = mediaTag(data, type, '') || '';
  });
}
let tempDevoMedia = '', tempDevoType = '';
function previewDevoMedia() {
  readMediaFile(document.getElementById('dMedia').files[0], (data, type) => {
    tempDevoMedia = data; tempDevoType = type;
    document.getElementById('previewDevoBox').innerHTML = mediaTag(data, type, '');
  });
}
let tempTestMedia = '', tempTestType = '';
function previewTestMedia() {
  readMediaFile(document.getElementById('testMedia').files[0], (data, type) => {
    tempTestMedia = data; tempTestType = type;
    document.getElementById('testPreview').innerHTML = mediaTag(data, type, '');
  });
}
let tempAd = '', tempAdType = 'image';
function previewAd() {
  readMediaFile(document.getElementById('adMedia').files[0], (data, type) => {
    tempAd = data; tempAdType = type;
    document.getElementById('adPreview').innerHTML = mediaTag(data, type, '');
  });
}
let tempEvAd = '', tempEvAdType = 'image';
function previewEventAd() {
  readMediaFile(document.getElementById('eMedia').files[0], (data, type) => {
    tempEvAd = data; tempEvAdType = type;
    document.getElementById('eventAdPreview').innerHTML = mediaTag(data, type, '');
  });
}

/* ---------- Share ---------- */
function shareHTML(title) {
  const base = location.href.split('#')[0];
  const url = encodeURIComponent(base);
  const txt = encodeURIComponent(title + ' - Jesus Is The Centre ' + base);
  return '<div style="margin-top:10px"><span style="font-size:12px;font-weight:bold">Share this: </span>' +
    '<button class="sharebtn" onclick="window.open(\'https://wa.me/?text=' + txt + '\',\'_blank\')">WhatsApp</button>' +
    '<button class="sharebtn" onclick="window.open(\'https://www.facebook.com/sharer/sharer.php?u=' + url + '\',\'_blank\')">Facebook</button>' +
    '<button class="sharebtn" onclick="window.open(\'https://twitter.com/intent/tweet?text=' + txt + '\',\'_blank\')">X</button>' +
    '<button class="sharebtn" data-title="' + esc(title) + '" onclick="shareTikTok(this.dataset.title)">TikTok</button>' +
    '<button class="sharebtn" onclick="navigator.clipboard.writeText(location.href);alert(\'Link copied!\')">Copy Link</button></div>';
}

function shareTikTok(title) {
  const base = location.href.split('#')[0];
  const text = title + ' - Jesus Is The Centre ' + base;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  // TikTok has no web share URL, so open the app and hand over the invite text to paste into a post or bio.
  window.open(isMobile ? 'https://www.tiktok.com/' : 'https://www.tiktok.com/upload', '_blank');
  navigator.clipboard.writeText(text)
    .then(() => alert('Invite copied! Paste it in your TikTok post caption or bio.'))
    .catch(() => alert('Copy this into TikTok: ' + text));
}

/* ---------- Class info & advert ---------- */
function renderClass(updateInputs) {
  const el = document.getElementById('classAd');
  if (el) el.innerHTML = '<h3>' + esc(classInfo.title) + '</h3><p style="margin:8px 0;line-height:1.6"><b>📍 Venue:</b> ' + esc(classInfo.venue) + '<br><b>🕙 Time:</b> ' + esc(classInfo.time) + '<br>' + esc(classInfo.desc) + '<br><b>' + esc(classInfo.teacher) + '</b></p>';
  const sc = document.getElementById('shareClassBox');
  if (sc) sc.innerHTML = shareHTML(classInfo.title + ' - ' + classInfo.venue);
  renderClassOptions();
  renderAdminClassTitles();
  if (updateInputs) {
    const set = (id, v) => { const i = document.getElementById(id); if (i) i.value = v || ''; };
    set('cTitle', classInfo.title); set('cVenue', classInfo.venue); set('cTime', classInfo.time); set('cDesc', classInfo.desc); set('cTeacher', classInfo.teacher);
  }
}
function classOptionsList() {
  return classTitles.filter(t => typeof t === 'string' && t.trim());
}
function renderClassOptions() {
  const sel = document.getElementById('rClass');
  if (!sel) return;
  const want = classOptionsList();
  const sig = want.join('\u0001');
  if (sel.dataset.optionsSig === sig) return;
  sel.dataset.optionsSig = sig;
  const current = sel.value;
  sel.innerHTML = want.length
    ? want.map(t => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('')
    : '<option value="">No classes available yet</option>';
  if (want.includes(current)) sel.value = current;
}
function renderAdminClassTitles() {
  const box = document.getElementById('classTitleList');
  if (!box) return;
  box.innerHTML = classTitles.length ? classTitles.map((t, i) => '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #eee"><span>' + esc(t) + '</span><button class="del" onclick="delClassTitle(' + i + ')">Remove</button></div>').join('') : '<p style="font-size:13px;color:#777">No classes yet. Add a class title above and it will appear in the visitors\' "Which Class?" list.</p>';
}
async function addClassTitle() {
  if (!adminToken) { alert('Admin only'); return; }
  const input = document.getElementById('newClassTitle');
  const title = input ? input.value.trim() : '';
  if (!title) { alert('Enter a class title'); return; }
  const r = await run('addClassTitle', { title: title });
  if (r) {
    if (input) input.value = '';
    const msg = document.getElementById('classTitleMsg');
    if (msg) msg.textContent = 'Added! "' + title + '" now appears in the class registration form.';
  }
}
async function delClassTitle(index) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Remove this class from the registration form?')) return;
  await run('removeClassTitle', { index: index });
}
async function saveClass() {
  if (!adminToken) { alert('Admin only'); return; }
  const info = {
    title: document.getElementById('cTitle').value,
    venue: document.getElementById('cVenue').value,
    time: document.getElementById('cTime').value,
    desc: document.getElementById('cDesc').value,
    teacher: document.getElementById('cTeacher').value,
  };
  const notifyBox = document.getElementById('cNotify');
  const r = await run('saveClass', { classInfo: info, notify: !notifyBox || notifyBox.checked });
  if (r) {
    renderClass(true);
    document.getElementById('classMsg').textContent = 'Saved! The Events page is updated for everyone.' + (r.alertQueued ? ' Email alert for subscribers is ready in Admin > Newsletter.' : '');
  }
}

function renderAd() {
  const box = document.getElementById('eventAdBox');
  if (!box) return;
  box.innerHTML = adMedia ? '<h3>📢 Advertisement</h3>' + mediaTag(adMedia, adType, '') : '';
}
async function saveAd() {
  if (!tempAd) { alert('Choose JPG/PNG/Video advert first'); return; }
  const r = await run('saveAd', { media: tempAd, mediaType: tempAdType });
  if (r) {
    renderAd();
    document.getElementById('adMsg').textContent = 'Advert saved! It now shows on the Events page for everyone.';
  }
}
async function removeAd() {
  const r = await run('removeAd', {});
  if (r) { tempAd = ''; document.getElementById('adPreview').innerHTML = ''; renderAd(); }
}

/* ---------- Newsletter ---------- */
async function subscribeNewsletter() {
  const n = document.getElementById('newsName').value.trim();
  const e = document.getElementById('newsEmail').value.trim();
  if (!n || !e || !e.includes('@')) { alert('Please add your name and valid email'); return; }
  try {
    const r = await request('POST', 'subscribeNewsletter', { name: n, email: e });
    if (r.already) { document.getElementById('newsMsg').textContent = 'You are already signed up!'; return; }
    document.getElementById('newsMsg').textContent = 'Thank you ' + n + '! You are signed up. You will receive an email alert for every New Event, New Class, New Teaching and Daily Devotional.';
    document.getElementById('newsName').value = '';
    document.getElementById('newsEmail').value = '';
    await refresh();
  } catch (err) { alert(err.message); }
}
function toggleUnsub() {
  const box = document.getElementById('unsubBox');
  if (box) box.style.display = box.style.display === 'block' ? 'none' : 'block';
}
async function unsubscribeNewsletter() {
  const input = document.getElementById('unsubEmail');
  const e = input ? input.value.trim() : '';
  if (!e || !e.includes('@')) { alert('Please add the email you signed up with'); return; }
  try {
    const r = await request('POST', 'unsubscribeNewsletter', { email: e });
    document.getElementById('unsubMsg').textContent = r.message || 'If that email was signed up, it has been unsubscribed from email alerts.';
    input.value = '';
    await refresh();
  } catch (err) { alert(err.message); }
}
function activeSubEmails() { return subs.filter(s => !s.unsubscribed).map(s => s.email); }
function chunkList(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }
function alertById(id) { return subAlerts.find(a => a.id === id); }
function openGmailAlert(id, gi) {
  const a = alertById(id); if (!a) return;
  const group = chunkList(activeSubEmails(), 25)[gi || 0] || [];
  if (!group.length) { alert('No active subscribers yet.'); return; }
  const url = 'https://mail.google.com/mail/?view=cm&fs=1&to=&bcc=' + encodeURIComponent(group.join(',')) + '&su=' + encodeURIComponent(a.subject) + '&body=' + encodeURIComponent(a.body);
  window.open(url, '_blank', 'noopener');
}
function openMailAppAlert(id, gi) {
  const a = alertById(id); if (!a) return;
  const group = chunkList(activeSubEmails(), 25)[gi || 0] || [];
  if (!group.length) { alert('No active subscribers yet.'); return; }
  window.location.href = 'mailto:?bcc=' + encodeURIComponent(group.join(',')) + '&subject=' + encodeURIComponent(a.subject) + '&body=' + encodeURIComponent(a.body);
}
async function copyAlertText(id) {
  const a = alertById(id); if (!a) return;
  try {
    await navigator.clipboard.writeText('Subject: ' + a.subject + '\n\n' + a.body);
    alert('Email subject and text copied. Paste it into your email.');
  } catch (e) { alert('Could not copy automatically. Please select and copy the text shown in the alert.'); }
}
async function copyAlertBcc() {
  const emails = activeSubEmails();
  if (!emails.length) { alert('No active subscribers yet.'); return; }
  try {
    await navigator.clipboard.writeText(emails.join(', '));
    alert('Copied ' + emails.length + ' subscriber emails. Paste them in the BCC field of your email.');
  } catch (e) { alert('Could not copy the emails automatically.'); }
}
async function markAlertSent(id) {
  if (!confirm('Mark this alert as sent? Do this only after you have sent the email to subscribers.')) return;
  const r = await run('markAlertSent', { id });
  if (r) alert('Alert marked as sent.');
}
async function deleteAlert(id) {
  if (!confirm('Dismiss this alert? Subscribers will not be emailed about it.')) return;
  await run('deleteAlert', { id });
}
function alertCardHTML(a) {
  const emails = activeSubEmails();
  const chunks = chunkList(emails, 25);
  const due = a.dueAt <= nowMs();
  let actions;
  if (a.sentAt) {
    actions = '<span class="badge">SENT ' + esc(fmt(a.sentAt)) + '</span>' + (a.sentTo ? ' <small>to ' + a.sentTo + ' subscriber' + (a.sentTo === 1 ? '' : 's') + '</small>' : '');
  } else if (due) {
    if (chunks.length) {
      actions = (chunks.length === 1
        ? '<button class="main" onclick="openGmailAlert(\'' + a.id + '\',0)">Send Email (Gmail) to ' + emails.length + ' Subscriber' + (emails.length === 1 ? '' : 's') + '</button> '
        : chunks.map((c, i) => '<button class="main" onclick="openGmailAlert(\'' + a.id + '\',' + i + ')">Send Group ' + (i + 1) + ' of ' + chunks.length + ' (' + c.length + ' emails)</button> ').join('')) +
        '<button class="smallbtn" onclick="openMailAppAlert(\'' + a.id + '\',0)">Open Mail App</button> ' +
        '<button class="smallbtn" onclick="copyAlertBcc()">Copy BCC List</button> ';
    } else {
      actions = '<small>No active subscribers yet.</small> ';
    }
    actions += '<button class="smallbtn" onclick="copyAlertText(\'' + a.id + '\')">Copy Email Text</button> ' +
      '<button class="smallbtn" onclick="markAlertSent(\'' + a.id + '\')">Mark As Sent</button> ' +
      '<button class="del" onclick="deleteAlert(\'' + a.id + '\')">Dismiss</button>';
  } else {
    actions = '<span class="badge">SCHEDULED ' + esc(fmt(a.dueAt)) + '</span> <small>Ready to send when this post goes live.</small> <button class="del" onclick="deleteAlert(\'' + a.id + '\')">Dismiss</button>';
  }
  return '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><span class="badge">' + esc(ALERT_LABELS[a.kind] || 'Alert') + '</span> <b>' + esc(a.title) + '</b> <small>' + esc(fmt(a.createdAt)) + '</small><br><small>Subject: ' + esc(a.subject) + '</small><div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center">' + actions + '</div></div>';
}
function exportNewsletter() {
  if (!subs.length) { alert('No subscribers to export yet.'); return; }
  const csvCell = v => '"' + String(v || '').replace(/"/g, '""') + '"';
  let csv = 'Name,Email,Date,Status,Unsubscribe Link\n';
  subs.forEach(s => {
    const link = s.token ? location.origin + API + '?unsubscribe=' + s.token : '';
    csv += [csvCell(s.name), csvCell(s.email), csvCell(fmt(s.date)), csvCell(s.unsubscribed ? 'Unsubscribed' : 'Active'), csvCell(link)].join(',') + '\n';
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'JITC-Newsletter-Subscribers.csv';
  a.click();
}

/* ---------- Admin auth ---------- */
async function adminLogin() {
  const pass = document.getElementById('adminPass').value;
  try {
    const r = await request('POST', 'login', { password: pass });
    adminToken = r.token;
    sessionStorage.setItem('jitc_admin_token', adminToken);
    document.getElementById('loginBox').style.display = 'none';
    document.getElementById('postBox').style.display = 'block';
    document.getElementById('loginMsg').textContent = '';
    await refresh();
  } catch (e) {
    document.getElementById('loginMsg').textContent = e.message;
  }
}
async function adminLogout() {
  try { await request('POST', 'logout', {}); } catch (e) { /* ignore */ }
  adminToken = '';
  sessionStorage.removeItem('jitc_admin_token');
  document.getElementById('loginBox').style.display = 'block';
  document.getElementById('postBox').style.display = 'none';
  await refresh();
}
function toggleAdmin() {
  const a = document.getElementById('adminArea');
  a.style.display = a.style.display === 'none' ? 'block' : 'none';
  if (adminToken) {
    document.getElementById('loginBox').style.display = 'none';
    document.getElementById('postBox').style.display = 'block';
    refresh();
  }
}
async function sendPassChangeCode() {
  if (!adminToken) { alert('Admin only'); return; }
  const oldPassword = document.getElementById('oldPass').value;
  const newPassword = document.getElementById('newPass').value;
  const msg = document.getElementById('passMsg');
  if (!newPassword || newPassword.length < 4) { msg.textContent = 'New password must be 4+ characters'; return; }
  try {
    const r = await request('POST', 'changePassword', {
      oldPassword, newPassword,
      question: document.getElementById('secQ').value,
      answer: document.getElementById('secA').value,
    });
    msg.textContent = r.message || 'Password changed and saved.';
    ['oldPass', 'newPass', 'secA'].forEach(id => { document.getElementById(id).value = ''; });
  } catch (e) { msg.textContent = e.message; }
}
async function resetByAnswer() {
  const a = document.getElementById('forgotAns').value;
  const msg = document.getElementById('forgotMsg');
  try {
    const r = await request('POST', 'resetByAnswer', { answer: a });
    msg.textContent = r.message;
  } catch (e) { msg.textContent = e.message; }
}
function showTab(t) {
  ['add', 'devo', 'sched', 'manage', 'reg', 'class', 'event', 'test', 'videos', 'prayerAdmin', 'pass', 'news'].forEach(x => {
    const el = document.getElementById('tab-' + x); if (el) el.style.display = t === x ? 'block' : 'none';
    const btn = document.getElementById('tb-' + x); if (btn) btn.classList.toggle('on', t === x);
  });
}

/* ---------- Notifications ---------- */
function lastReadNotif() { return Number(localStorage.getItem('jitc_notif_read') || 0); }
function renderNotif() {
  const countEl = document.getElementById('notifCount');
  const listEl = document.getElementById('notifList');
  if (!countEl || !listEl) return;
  const lastRead = lastReadNotif();
  const unread = notifs.filter(n => n.id > lastRead).length;
  countEl.textContent = unread;
  countEl.style.display = unread ? '' : 'none';
  listEl.innerHTML = notifs.length
    ? notifs.map(n => '<div class="notif">' + esc(n.text) + '<br><small>' + esc(fmt(n.time)) + '</small></div>').join('')
    : '<p>No notifications yet.</p>';
}
function toggleNotif() {
  const p = document.getElementById('notifPanel');
  if (!p) return;
  p.style.display = p.style.display === 'block' ? 'none' : 'block';
}
function clearNotif() {
  const maxId = notifs.reduce((m, n) => Math.max(m, n.id), 0);
  localStorage.setItem('jitc_notif_read', String(maxId));
  renderNotif();
}

/* ---------- Likes / comments / shares ---------- */
function getInter(id) {
  if (!interactions[id]) interactions[id] = { likes: 0, favs: 0, shares: 0, comments: [], liked: false, faved: false };
  return interactions[id];
}
function interactHTML(id, title) {
  const it = getInter(id);
  const safeTitle = String(title || '').replace(/['"\\<>]/g, '');
  return '<div class="interact">' +
    '<button onclick="doLike(\'' + id + '\')" class="' + (it.liked ? 'active' : '') + '">👍 Like ' + it.likes + '</button>' +
    '<button onclick="toggleComments(\'' + id + '\', this)">💬 Comments ' + it.comments.length + '</button>' +
    '<button onclick="doShare(\'' + id + '\',\'' + safeTitle + '\')">↗️ Share ' + it.shares + '</button>' +
    '<button onclick="doFav(\'' + id + '\')" class="' + (it.faved ? 'active' : '') + '">⭐ Favorite ' + it.favs + '</button></div>' +
    '<div class="commentsBox" data-post="' + id + '"><div>' +
    it.comments.map(c => '<div class="comment"><b>' + esc(c.name) + '</b> <small>' + esc(fmt(c.time)) + '</small>' +
      (c.canDelete ? ' <button class="del" style="padding:2px 8px;font-size:11px" onclick="deleteComment(\'' + c.id + '\')">Delete</button>' : '') +
      '<br>' + esc(c.text) + '</div>').join('') +
    '</div><input class="cName" placeholder="Your name"><textarea class="cText" rows="2" placeholder="Write your comment..."></textarea>' +
    '<button class="main" onclick="addComment(\'' + id + '\', this)">Add Comment</button></div>';
}
async function doLike(id) {
  if (!getInter(id).liked) trackAction('like');
  await run('like', { postId: id });
}
async function doFav(id) {
  if (!getInter(id).faved) trackAction('favorite');
  await run('fav', { postId: id });
}
async function doShare(id, title) {
  const url = location.href.split('#')[0];
  const text = 'Check this from Jesus Is The Centre: ' + title + ' ' + url;
  request('POST', 'share', { postId: id }).then(refresh).catch(() => {});
  if (navigator.share) { navigator.share({ title: title, text: text, url: url }).catch(() => {}); }
  else { window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank'); }
}
function toggleComments(id, btn) {
  const card = btn && btn.closest('.card');
  const el = card && card.querySelector('.commentsBox');
  if (el) el.style.display = el.style.display === 'block' ? 'none' : 'block';
}
async function addComment(id, btn) {
  const card = btn && btn.closest('.card');
  const nameEl = card && card.querySelector('.cName');
  const textEl = card && card.querySelector('.cText');
  const n = (nameEl && nameEl.value.trim()) || 'Visitor';
  const t = textEl && textEl.value.trim();
  if (!t) { alert('Write a comment first'); return; }
  try {
    await request('POST', 'comment', { postId: id, name: n, text: t });
    await refresh();
    document.querySelectorAll('.section.active .commentsBox[data-post="' + id + '"]').forEach(el => { el.style.display = 'block'; });
  } catch (e) { alert(e.message); }
}
async function deleteComment(commentId) {
  if (!confirm('Delete your comment?')) return;
  await run('deleteComment', { commentId: commentId });
}

/* ---------- Registrations ---------- */
function regKindLabel(r) {
  return r.kind === 'deliverance'
    ? 'Deliverance Session' + (r.area ? ' - ' + r.area : '')
    : (r.cls || 'Class');
}
function updateRegCount() {
  const rc = document.getElementById('regCount'); if (rc) rc.textContent = regCount;
  const arc = document.getElementById('adminRegCount'); if (arc) arc.textContent = regs.length;
  const table = document.getElementById('regTable');
  if (!table) return;
  let h = '<table><tr><th>Name</th><th>Phone</th><th>Class / Deliverance Area</th><th>Location</th><th>Date</th><th></th></tr>';
  if (!regs.length) h += '<tr><td colspan="6">No registrations yet</td></tr>';
  regs.forEach(r => {
    h += '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.phone) + '</td><td>' + esc(regKindLabel(r)) + '</td><td>' + esc(r.location || '') + '</td><td>' + esc(fmt(r.date)) + '</td><td><button onclick="delReg(\'' + r.id + '\')">Delete</button></td></tr>';
  });
  table.innerHTML = h + '</table>';
}
function openRegForm(kind) {
  const isDeliv = kind === 'deliverance';
  const cf = document.getElementById('classRegForm');
  const df = document.getElementById('delivRegForm');
  const formCard = document.getElementById('regForm');
  if (!cf || !df || !formCard) return;
  formCard.style.display = 'block';
  cf.style.display = isDeliv ? 'none' : 'block';
  df.style.display = isDeliv ? 'block' : 'none';
  formCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function submitReg(kind) {
  const isDeliv = kind === 'deliverance';
  const form = document.getElementById(isDeliv ? 'delivRegForm' : 'classRegForm');
  if (!form) return;
  const val = f => { const el = form.querySelector('[data-f="' + f + '"]'); return el ? el.value.trim() : ''; };
  const n = val('name'), p = val('phone');
  if (!n || !p) { alert('Please add Name and Phone'); return; }
  const area = val('area');
  if (isDeliv && !area) { alert('Please explain the area you need deliverance'); return; }
  if (!isDeliv && !val('cls')) { alert('Please choose a class'); return; }
  const btn = form.querySelector('.regSubmit');
  if (btn && btn.disabled) return;
  if (btn) btn.disabled = true;
  const payload = {
    kind: isDeliv ? 'deliverance' : 'class',
    name: n, phone: p,
    email: val('email'),
    age: val('age'),
    gender: val('gender'),
    cls: isDeliv ? '' : val('cls'),
    area: isDeliv ? area : '',
    location: val('location'),
    hear: val('hear'),
    msg: val('msg'),
  };
  const msgEl = form.querySelector('.regMsg');
  try {
    const r = await run('register', payload);
    if (r) {
      if (msgEl) msgEl.textContent = 'Thank you ' + n + '! You are registered' + (isDeliv ? ' for the deliverance session' : '') + '. We will contact you on ' + p;
      form.querySelectorAll('input, textarea').forEach(el => { el.value = ''; });
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}
async function delReg(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete this registration?')) return;
  await run('deleteRegistration', { id: id });
}
function exportRegs() {
  if (!regs.length) { alert('No registrations to export yet.'); return; }
  const cell = v => '"' + String(v || '').replace(/"/g, '""') + '"';
  let csv = 'Name,Phone,Email,Age,Gender,Type,Class,Deliverance Area,Location,Heard From,Message,Date\n';
  regs.forEach(r => {
    csv += [r.name, r.phone, r.email, r.age, r.gender, r.kind === 'deliverance' ? 'Deliverance Session' : 'Class', r.cls, r.area, r.location, r.hear, r.msg, fmt(r.date)].map(cell).join(',') + '\n';
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'Jesus-Is-The-Centre-Registrations.csv';
  a.click();
}
function copyRegsLink() { navigator.clipboard.writeText(location.href); alert('Link copied'); }

/* ---------- Navigation / sharing ---------- */
window.addEventListener('load', () => {
  if (location.href.startsWith('http') && !location.href.includes('file:')) {
    const r = location.href.split('#')[0].split('?')[0];
    const sl = document.getElementById('siteLink'); if (sl) sl.value = r;
    const qi = document.getElementById('qrImage'); if (qi) qi.src = 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=' + encodeURIComponent(r);
  }
});
function copyLink() {
  const l = document.getElementById('siteLink').value;
  navigator.clipboard.writeText(l).then(() => { document.getElementById('copyMsg').textContent = 'Link Copied!'; }).catch(() => {
    document.getElementById('siteLink').select(); document.execCommand('copy'); document.getElementById('copyMsg').textContent = 'Link Copied!';
  });
}
function trackVisit(page) { request('POST', 'track', { page: page || 'home' }).catch(() => {}); }
function trackAction(type) { request('POST', 'track', { page: 'action:' + type }).catch(() => {}); }
function show(id) {
  document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
  const el = document.getElementById(id); if (el) el.classList.add('active');
  const n = document.getElementById('btn-' + id); if (n) n.classList.add('active');
  window.scrollTo(0, 0);
  trackVisit(id);
}

/* ---------- Content rendering ---------- */
const defaults = [
  { title: 'THE ACCUSER OF BRETHREN, ACCUSES US DAY AND NIGHT! WOMEN EDITION', preview: 'Accuser (satan) is accusing brethren, BELIEVERS! DAY AND NIGHT!', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def1' },
  { title: 'Adam and Jesus…', preview: 'THROUGH ONE MAN ADAM, SIN AND DEATH ENTERED THE WORLD. BUT ALSO THROUGH ONE MAN, JESUS CHRIST CAME SALVATION AND LIFE EVERLASTING', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def2' },
  { title: 'ONCE SAVED ALWAYS SAVED? LIES!', preview: 'Once saved always saved is the lie that will cause many to be left behind.', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def3' },
  { title: 'THE DAY OF GATHERING TO JESUS IS DIFFERENT FROM BEING CAUGHT UP TO HIM', preview: 'Now, brethren, concerning the coming of our Lord Jesus Christ and our gathering together to Him... - II Thess 2:1-4', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def4' },
  { title: 'THE TEST OF GENUITY AND ENDURANCE', preview: 'Shall we indeed accept good from God, and shall we not accept adversity? - Job 2:10', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def5' },
  { title: 'Demons: do contrary spirits really exist?', preview: 'Now the doings of the flesh are clear: immorality, impurity, idolatry, sorcery, strife, jealousy, anger... - Gal 5:18-21', link: 'https://keziaominde.wordpress.com/', publishAt: 0, media: '', mediaType: '', id: 'def6' },
];

function isVis(t) {
  if (deleted.includes(t.id)) return false;
  if (!t.publishAt || t.publishAt === 0) return true;
  return nowMs() >= t.publishAt;
}
function toLocalInput(ts) {
  const d = new Date(ts); const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function cardHTML(t) {
  return '<div class="card"><h3>' + esc(t.title) + '</h3>' +
    (t.publishAt ? '<span class="badge">' + esc(fmt(t.publishAt)) + '</span>' : '') +
    mediaTag(t.media, t.mediaType, '') +
    '<p style="margin:10px 0;line-height:1.6;white-space:pre-wrap">' + esc(t.preview || '') + '</p>' +
    (t.verse ? '<p style="font-size:13px;color:#888">' + esc(t.verse) + '</p>' : '') +
    (t.link ? '<a href="' + esc(t.link) + '" target="_blank" rel="noopener noreferrer"><button class="main">Read Full Teaching</button></a>' : '') +
    interactHTML(t.id, t.title) + '</div>';
}
function clearDevoSearch() {
  document.getElementById('devoSearchDate').value = '';
  document.getElementById('devoSearchYear').value = '';
  document.getElementById('devoSearchText').value = '';
  render();
}
function filteredDevos() {
  const d = document.getElementById('devoSearchDate') ? document.getElementById('devoSearchDate').value : '';
  const y = document.getElementById('devoSearchYear') ? document.getElementById('devoSearchYear').value : '';
  const txt = document.getElementById('devoSearchText') ? document.getElementById('devoSearchText').value.toLowerCase().trim() : '';
  let list = [...devotionals].sort((a, b) => (b.publishAt || 0) - (a.publishAt || 0));
  if (d) list = list.filter(x => { const dt = new Date(x.publishAt); const p = n => String(n).padStart(2, '0'); return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate()) === d; });
  if (y) list = list.filter(x => new Date(x.publishAt).getFullYear() === parseInt(y, 10));
  if (txt) list = list.filter(x => (x.title || '').toLowerCase().includes(txt) || (x.preview || '').toLowerCase().includes(txt) || (x.verse || '').toLowerCase().includes(txt));
  return list;
}

/* ---------- Videos: uploaded files and video links (YouTube, Vimeo, direct files) ---------- */
function youTubeEmbed(url) {
  const m = String(url || '').match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? 'https://www.youtube.com/embed/' + m[1] : '';
}
function vimeoEmbed(url) {
  const m = String(url || '').match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? 'https://player.vimeo.com/video/' + m[1] : '';
}
function isDirectVideoUrl(url) { return /^https?:\/\/\S+\.(mp4|webm|ogg|mov|m4v)(\?\S*)?$/i.test(String(url || '').trim()); }
function videoSourceOf(item) {
  const media = item.media || '';
  if (media && (item.mediaType === 'video' || /^data:video\//i.test(media) || youTubeEmbed(media) || vimeoEmbed(media) || isDirectVideoUrl(media))) return media;
  const link = item.link || '';
  if (youTubeEmbed(link) || vimeoEmbed(link) || isDirectVideoUrl(link)) return link;
  return '';
}
function videoPlayerHTML(src) {
  const yt = youTubeEmbed(src), vm = vimeoEmbed(src);
  if (yt) return '<iframe class="post-vid" src="' + yt + '" title="Video" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>';
  if (vm) return '<iframe class="post-vid" src="' + vm + '" title="Video" loading="lazy" allowfullscreen></iframe>';
  return '<video class="post-vid" controls preload="metadata" src="' + esc(src) + '"></video>';
}
function collectVideos() {
  const vids = [];
  const add = (item, from) => {
    const src = videoSourceOf(item);
    if (src) vids.push({ id: item.id, title: item.title || 'Video', src: src, from: from });
  };
  [...scheduled, ...defaults].filter(isVis).forEach(t => add(t, 'Teaching'));
  devotionals.filter(isVis).forEach(d => add(d, 'Devotional'));
  testimonies.filter(t => t.approved).forEach(t => add(t, 'Testimony by ' + (t.name || '')));
  eventsList.forEach(e => add({ id: e.id, title: e.title, media: e.ad, mediaType: e.adType }, 'Event'));
  return vids.filter(v => v.id);
}
function videoCardHTML(v, isFeatured) {
  return '<div class="card">' + (isFeatured ? '<span class="badge">⭐ Featured on Home</span> ' : '') + '<span class="badge">' + esc(v.from) + '</span><h3 style="margin-top:8px">' + esc(v.title) + '</h3>' + videoPlayerHTML(v.src) + '</div>';
}

function render() {
  const el = id => document.getElementById(id);
  const all = [...scheduled, ...defaults];
  const vis = all.filter(isVis);
  const up = scheduled.filter(t => !isVis(t) && !deleted.includes(t.id));
  const pub = scheduled.filter(isVis);

  if (el('teachingsList')) el('teachingsList').innerHTML = vis.map(cardHTML).join('') || 'No teachings yet.';
  if (el('homeList')) el('homeList').innerHTML = vis.slice(0, 3).map(t => '<div class="card"><h3>' + esc(t.title) + '</h3>' + mediaTag(t.media, t.mediaType, '') + '<p>' + esc((t.preview || '').substring(0, 140)) + '...</p>' + interactHTML(t.id, t.title) + '</div>').join('');
  const now = nowMs();
  const todayDevo = devotionals.filter(d => d.publishAt && d.publishAt <= now && (now - d.publishAt) < 24 * 60 * 60 * 1000).sort((a, b) => b.publishAt - a.publishAt);
  if (el('homeDevo')) el('homeDevo').innerHTML = todayDevo.length ? todayDevo.slice(0, 1).map(cardHTML).join('') : '<div class="card"><p style="color:#888">Today\'s devotional will appear here. After 24 hours it moves to Daily Devotionals only. <button class="main" onclick="show(\'devotionals\')" style="margin-top:8px">View All Daily Devotionals</button></p></div>';
  const fDevos = filteredDevos();
  if (el('devoCount')) el('devoCount').textContent = fDevos.length;
  if (el('devoList')) el('devoList').innerHTML = fDevos.map(cardHTML).join('') || '<div class="card"><p>No devotionals found for that date / year. Try Clear Search.</p></div>';
  if (el('devoManage')) el('devoManage').innerHTML = devotionals.map(d => '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><b>' + esc(d.title) + '</b><br><span class="badge">' + esc(fmt(d.publishAt)) + '</span><br><label>New Date/Time</label><input type="datetime-local" id="resched-devo-' + d.id + '" value="' + toLocalInput(d.publishAt) + '"><button class="smallbtn" onclick="rescheduleDevo(\'' + d.id + '\')">Reschedule</button><button class="del" onclick="delDevo(\'' + d.id + '\')">Delete</button></div>').join('') || 'None';

  const upDevos = devotionals.filter(d => !isVis(d));
  if (el('scheduledList')) el('scheduledList').innerHTML = (up.length || upDevos.length)
    ? up.map(t => '<div style="padding:10px;border:1px dashed #b45309;border-radius:8px;margin:8px 0"><span class="badge">Teaching Scheduled ' + esc(fmt(t.publishAt)) + '</span><br><b>' + esc(t.title) + '</b><br><label>New Date/Time</label><input type="datetime-local" id="resched-' + t.id + '" value="' + toLocalInput(t.publishAt) + '"><button class="smallbtn" onclick="reschedulePost(\'' + t.id + '\')">Reschedule Post</button><button class="smallbtn" style="background:#111827" onclick="publishNow(\'' + t.id + '\')">Publish Now</button><button class="del" onclick="delAny(\'' + t.id + '\')">Delete</button></div>').join('') +
      upDevos.map(d => '<div style="padding:10px;border:1px dashed #059669;border-radius:8px;margin:8px 0"><span class="badge">Devotion Scheduled ' + esc(fmt(d.publishAt)) + '</span><br><b>' + esc(d.title) + '</b><br><button class="smallbtn" onclick="publishDevoNow(\'' + d.id + '\')">Publish Now</button></div>').join('')
    : '<p>No upcoming scheduled posts</p>';
  if (el('publishedList')) el('publishedList').innerHTML = pub.length ? pub.map(t => '<div style="padding:10px;border-bottom:1px solid #eee"><b>' + esc(t.title) + '</b><br><label>Reschedule to:</label><input type="datetime-local" id="resched-' + t.id + '" value="' + toLocalInput(t.publishAt || now) + '"><button class="smallbtn" onclick="reschedulePost(\'' + t.id + '\')">Reschedule</button></div>').join('') : '<p>No custom yet</p>';
  if (el('manageList')) el('manageList').innerHTML = all.filter(t => !deleted.includes(t.id)).map(t => '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><b>' + esc(t.title) + '</b><br><span class="badge">' + (t.publishAt ? esc(fmt(t.publishAt)) : 'Published') + '</span><br><label>New Date/Time</label><input type="datetime-local" id="manage-resched-' + t.id + '" value="' + toLocalInput(t.publishAt || now) + '"><br><button class="smallbtn" onclick="reschedulePostFromManage(\'' + t.id + '\')">Reschedule Post</button><button class="del" onclick="delAny(\'' + t.id + '\')">Delete</button></div>').join('') || 'None';

  const vids = collectVideos();
  const featuredVids = vids.filter(v => featuredVideos.includes(v.id));
  if (el('allVideosList')) el('allVideosList').innerHTML = vids.length ? vids.map(v => videoCardHTML(v, featuredVideos.includes(v.id))).join('') : '<div class="card"><p>No videos uploaded yet.</p></div>';
  if (el('homeVideosWrap')) el('homeVideosWrap').style.display = featuredVids.length ? 'block' : 'none';
  if (el('homeVideos')) el('homeVideos').innerHTML = featuredVids.map(v => videoCardHTML(v, false)).join('');
  if (el('adminVideoList')) el('adminVideoList').innerHTML = vids.length ? vids.map(v => {
    const on = featuredVideos.includes(v.id);
    return '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><span class="badge">' + esc(v.from) + '</span>' + (on ? ' <span class="badge">FEATURED ON HOME</span>' : '') + '<br><b>' + esc(v.title) + '</b><br><button class="smallbtn" onclick="featureVideo(\'' + esc(v.id) + '\')">' + (on ? 'Remove from Home' : 'Feature on Home') + '</button></div>';
  }).join('') : '<p>No videos yet. Add a video in Teachings, Devotionals, Testimonies or Events.</p>';

  const approved = testimonies.filter(t => t.approved);
  const feat = approved.filter(t => t.featured);
  const testCard = t => '<div class="card ' + (t.featured ? 'feat' : '') + '">' + (t.featured ? '<span class="badge">⭐ FEATURED</span>' : '') + '<h3 style="margin-top:6px">' + esc(t.title) + '</h3>' + mediaTag(t.media, t.mediaType, '') + '<p style="white-space:pre-wrap;line-height:1.6">' + esc(t.body) + '</p><p><b>- ' + esc(t.name) + '</b></p>' + interactHTML(t.id, t.title) + '</div>';
  if (el('featuredTest')) el('featuredTest').innerHTML = feat.length ? feat.map(testCard).join('') : '<div class="card"><p>No featured testimonies yet.</p><button class="gold" onclick="show(\'testimonies\')">Send Your Testimony</button></div>';
  if (el('testimonyList')) el('testimonyList').innerHTML = approved.length ? approved.map(testCard).join('') : '<p>No approved testimonies yet.</p>';
  if (el('adminTestList')) el('adminTestList').innerHTML = testimonies.length ? testimonies.map(t => '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><b>' + esc(t.title) + '</b> by ' + esc(t.name) + ' ' + (t.approved ? '<span class="badge">APPROVED</span>' : '<span class="badge" style="background:#fee2e2;color:#991b1b">PENDING</span>') + ' ' + (t.featured ? '<span class="badge">FEATURED</span>' : '') + '<br><button class="smallbtn" onclick="approveTest(\'' + t.id + '\')">' + (t.approved ? 'Unapprove' : 'Approve') + '</button><button class="smallbtn" onclick="featureTest(\'' + t.id + '\')">' + (t.featured ? 'Unfeature' : 'Feature on Home') + '</button><button class="del" onclick="delTest(\'' + t.id + '\')">Delete</button></div>').join('') : '<p>No testimonies yet</p>';
  if (el('adminPrayerList')) el('adminPrayerList').innerHTML = prayers.length ? prayers.map(p => '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><b>' + esc(p.name) + '</b> - ' + esc(p.phone) + '<br>' + esc(p.req) + '<br><small>' + esc(fmt(p.date)) + ' | Private: ' + (p.private ? 'Yes' : 'No') + '</small><br><button class="del" onclick="delPrayer(\'' + p.id + '\')">Delete</button></div>').join('') : '<p>No prayer requests yet</p>';
  const activeSubs = subs.filter(s => !s.unsubscribed);
  if (el('newsActiveCount')) el('newsActiveCount').textContent = activeSubs.length;
  if (el('newsUnsubCount')) el('newsUnsubCount').textContent = subs.length - activeSubs.length;
  if (el('newsList')) el('newsList').innerHTML = subs.map(s => '<div style="padding:8px;border-bottom:1px solid #eee">' + esc(s.name) + ' - ' + esc(s.email) + ' <small>' + esc(fmt(s.date)) + '</small>' + (s.unsubscribed ? ' <span class="badge" style="background:#fee2e2;color:#991b1b">UNSUBSCRIBED</span>' : '') + '</div>').join('') || 'No subscribers yet';
  if (el('alertList')) el('alertList').innerHTML = subAlerts.length ? subAlerts.map(alertCardHTML).join('') : '<p>No email alerts yet. Add a New Teaching, Daily Devotional, New Event or Class update and the alert will appear here ready to send.</p>';

  renderEvents();
  renderAd();
  renderNotif();
  showAnalytics(currentPeriod, true);
}

function renderEvents() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const current = eventsList.filter(e => { const d = new Date(e.dateTime); return d >= today && d < tomorrow; });
  const upcoming = eventsList.filter(e => e.dateTime >= tomorrow.getTime());
  const evCard = e => '<div class="card"><span class="badge">' + esc(fmt(e.dateTime)) + '</span><h3 style="margin:6px 0">' + esc(e.title) + '</h3>' + (e.ad ? mediaTag(e.ad, e.adType, '') : '') + '<p><b>📍 ' + esc(e.venue) + '</b><br>' + esc(e.desc) + '</p>' + shareHTML(e.title + ' - ' + e.venue) + '</div>';
  const curEl = document.getElementById('eventCurrent');
  const upEl = document.getElementById('eventList');
  if (curEl) curEl.innerHTML = current.length ? current.map(evCard).join('') : '<p>No current event today. See Upcoming Events below.</p>';
  if (upEl) upEl.innerHTML = upcoming.length ? upcoming.map(evCard).join('') : '<p>No upcoming events yet. Main class above is always showing.</p>';
  const al = document.getElementById('adminEventList');
  if (al) al.innerHTML = eventsList.length ? eventsList.map(e => '<div style="padding:10px;border:1px solid #eee;border-radius:8px;margin:8px 0"><b>' + esc(e.title) + '</b><br><span class="badge">' + esc(fmt(e.dateTime)) + '</span> | ' + esc(e.venue) + '<br><label>New Date/Time</label><input type="datetime-local" id="resched-event-' + e.id + '" value="' + toLocalInput(e.dateTime) + '"><br><button class="smallbtn" onclick="rescheduleEvent(\'' + e.id + '\')">Reschedule Event</button><button class="del" onclick="delEvent(\'' + e.id + '\')">Delete Event</button></div>').join('') : '<p>No events yet. Add one above.</p>';
}

/* ---------- Admin publish actions ---------- */
async function scheduleTeaching() {
  const title = document.getElementById('tTitle').value.trim(), body = document.getElementById('tBody').value.trim();
  if (!title || !body) { alert('Add title and write-up'); return; }
  const now = document.getElementById('tPublishNow').checked;
  const dv = document.getElementById('tDate').value;
  const pa = now ? nowMs() : new Date(dv).getTime();
  if (!now && (!dv || isNaN(pa))) { alert('Choose future date for pre-scheduling'); return; }
  const r = await run('addTeaching', {
    title, verse: document.getElementById('tVerse').value, preview: body, body,
    link: document.getElementById('tLink').value, publishAt: pa, media: tempMedia, mediaType: tempType,
  });
  if (!r) return;
  document.getElementById('scheduleMsg').textContent = (now ? 'Teaching added! It is live for everyone now.' : 'Scheduled for ' + fmt(pa) + ' - it will appear automatically for everyone at that time.') + (r.alertQueued ? ' Email alert for subscribers is ready in Admin > Newsletter.' : '');
  ['tTitle', 'tVerse', 'tBody', 'tLink', 'tDate'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('tMedia').value = '';
  document.getElementById('previewBox').innerHTML = '';
  tempMedia = ''; tempType = '';
  showTab('sched');
}
async function addDevotional() {
  const title = document.getElementById('dTitle').value.trim(), body = document.getElementById('dBody').value.trim();
  if (!title || !body) { alert('Add title and write-up'); return; }
  const now = document.getElementById('dNow').checked;
  const dv = document.getElementById('dDate').value;
  const pa = now ? nowMs() : new Date(dv).getTime();
  if (!now && (!dv || isNaN(pa))) { alert('Choose future date for pre-scheduling'); return; }
  const r = await run('addDevotional', {
    title, verse: document.getElementById('dVerse').value, preview: body, body,
    link: document.getElementById('dLink').value, publishAt: pa, media: tempDevoMedia, mediaType: tempDevoType,
  });
  if (!r) return;
  document.getElementById('devoMsg').textContent = (now ? 'Devotional added! It is live for everyone now.' : 'Scheduled for ' + fmt(pa)) + (r.alertQueued ? ' Email alert for subscribers is ready in Admin > Newsletter.' : '');
  ['dTitle', 'dVerse', 'dBody', 'dLink', 'dDate'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('dMedia').value = '';
  document.getElementById('previewDevoBox').innerHTML = '';
  tempDevoMedia = ''; tempDevoType = '';
}
async function rescheduleDevo(id) {
  const inp = document.getElementById('resched-devo-' + id);
  if (!inp || !inp.value) { alert('Pick new date/time'); return; }
  const r = await run('rescheduleDevotional', { id: id, publishAt: new Date(inp.value).getTime() });
  if (r) alert('Devotion rescheduled');
}
async function publishDevoNow(id) { await run('rescheduleDevotional', { id: id, publishAt: nowMs() }); }
async function delDevo(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete devotion?')) return;
  await run('deleteDevotional', { id: id });
}
async function reschedulePost(id) {
  if (!adminToken) { alert('Admin only'); return; }
  const inp = document.getElementById('resched-' + id);
  if (!inp || !inp.value) { alert('Pick new date/time'); return; }
  const nt = new Date(inp.value).getTime();
  const r = await run('rescheduleTeaching', { id: id, publishAt: nt });
  if (r) alert('Post rescheduled to ' + fmt(nt));
}
async function reschedulePostFromManage(id) {
  if (!adminToken) { alert('Admin only'); return; }
  const inp = document.getElementById('manage-resched-' + id);
  if (!inp || !inp.value) { alert('Pick new date/time'); return; }
  const r = await run('rescheduleTeaching', { id: id, publishAt: new Date(inp.value).getTime() });
  if (r) alert('Post rescheduled');
}
async function publishNow(id) {
  const r = await run('rescheduleTeaching', { id: id, publishAt: nowMs() });
  if (r) alert('Published now');
}
async function delAny(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete this teaching for everyone?')) return;
  await run('deleteTeaching', { id: id });
}
async function addEvent() {
  if (!adminToken) { alert('Admin only'); return; }
  const title = document.getElementById('eTitle').value.trim(), venue = document.getElementById('eVenue').value.trim();
  const dt = document.getElementById('eDate').value, desc = document.getElementById('eDesc').value.trim();
  if (!title || !dt) { alert('Add event title and date/time'); return; }
  const r = await run('addEvent', { title, venue, dateTime: new Date(dt).getTime(), desc, ad: tempEvAd, adType: tempEvAdType });
  if (!r) return;
  document.getElementById('eventMsg').textContent = 'Event added! It shows on the Events page for everyone.' + (r.alertQueued ? ' Email alert for subscribers is ready in Admin > Newsletter.' : '');
  ['eTitle', 'eVenue', 'eDate', 'eDesc'].forEach(id => { document.getElementById(id).value = ''; });
  tempEvAd = '';
  document.getElementById('eMedia').value = '';
  document.getElementById('eventAdPreview').innerHTML = '';
}
async function rescheduleEvent(id) {
  if (!adminToken) { alert('Admin only'); return; }
  const inp = document.getElementById('resched-event-' + id);
  if (!inp || !inp.value) { alert('Pick new date/time'); return; }
  const r = await run('rescheduleEvent', { id: id, dateTime: new Date(inp.value).getTime() });
  if (r) alert('Event rescheduled');
}
async function delEvent(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete this event?')) return;
  await run('deleteEvent', { id: id });
}

/* ---------- Prayer / testimony ---------- */
async function submitPrayer() {
  const n = document.getElementById('pName').value.trim() || 'Anonymous';
  const ph = document.getElementById('pPhone').value.trim();
  const rq = document.getElementById('pReq').value.trim();
  if (!rq) { alert('Please write your prayer request'); return; }
  const isPrivate = document.getElementById('pPrivate').checked;
  try {
    await request('POST', 'submitPrayer', { name: n, phone: ph, req: rq, private: isPrivate });
    document.getElementById('pMsg').textContent = 'Thank you ' + n + '! Your prayer request has been sent. We are praying for you.';
    ['pName', 'pPhone', 'pReq'].forEach(id => { document.getElementById(id).value = ''; });
    await refresh();
    const subj = 'Prayer Request from ' + n;
    const body = 'Name: ' + n + '\nPhone: ' + ph + '\nPrivate: ' + (isPrivate ? 'Yes' : 'No') + '\n\nPrayer Request:\n' + rq + '\n\nSent from Jesus Is The Centre Website';
    window.location.href = 'mailto:' + MINISTRY_EMAIL + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  } catch (e) { alert(e.message); }
}
async function delPrayer(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete this prayer request?')) return;
  await run('deletePrayer', { id: id });
}
async function submitTestimony() {
  const n = document.getElementById('testName').value.trim(), t = document.getElementById('testTitle').value.trim(), b = document.getElementById('testBody').value.trim();
  if (!n || !t || !b) { alert('Please add name, title and testimony'); return; }
  try {
    await request('POST', 'submitTestimony', { name: n, title: t, body: b, media: tempTestMedia, mediaType: tempTestType });
    document.getElementById('testMsg').textContent = 'Thank you ' + n + '! Your testimony has been received. It will show after Admin approves it.';
    ['testName', 'testTitle', 'testBody'].forEach(id => { document.getElementById(id).value = ''; });
    document.getElementById('testMedia').value = '';
    document.getElementById('testPreview').innerHTML = '';
    tempTestMedia = ''; tempTestType = '';
    await refresh();
    const subj = 'New Testimony: ' + t + ' from ' + n;
    const body = 'Name: ' + n + '\nTitle: ' + t + '\n\nTestimony:\n' + b + '\n\nSent from Jesus Is The Centre Website - Please approve in Settings > Admin > Testimonies.';
    window.location.href = 'mailto:' + MINISTRY_EMAIL + '?subject=' + encodeURIComponent(subj) + '&body=' + encodeURIComponent(body);
  } catch (e) { alert(e.message); }
}
async function approveTest(id) { if (!adminToken) { alert('Admin only'); return; } await run('approveTestimony', { id: id }); }
async function featureTest(id) { if (!adminToken) { alert('Admin only'); return; } await run('featureTestimony', { id: id }); }
async function featureVideo(id) { if (!adminToken) { alert('Admin only'); return; } await run('featureVideo', { id: id }); }
async function delTest(id) {
  if (!adminToken) { alert('Admin only'); return; }
  if (!confirm('Delete this testimony?')) return;
  await run('deleteTestimony', { id: id });
}

/* ---------- Analytics (shared counts only; personal details are admin-only) ---------- */
function showAnalytics(period, fromRender) {
  if (!fromRender && period) currentPeriod = period;
  const weekBtn = document.getElementById('ana-week'), monthBtn = document.getElementById('ana-month');
  if (weekBtn) weekBtn.classList.toggle('on', currentPeriod === 'week');
  if (monthBtn) monthBtn.classList.toggle('on', currentPeriod === 'month');
  const box = document.getElementById('analyticsBox');
  if (!box) return;
  const st = (adminToken && adminStats ? adminStats[currentPeriod] : null) || (stats ? stats[currentPeriod] : null);
  if (!st) { box.innerHTML = '<p>Loading statistics...</p>'; return; }
  const label = currentPeriod === 'week' ? 'This Week' : 'This Month';
  const a = st.actions || {};
  const tot = st.totals || {};
  let html = '<p><b>' + label + '</b></p>' +
    '<p>Page Views: <b>' + (st.views || 0) + '</b></p>' +
    '<p>Likes: ' + (a.like || 0) + ' | Comments: ' + (a.comment || 0) + ' | Shares: ' + (a.share || 0) + ' | Favorites: ' + (a.favorite || 0) + '</p>' +
    '<p style="margin-top:8px">All-time: ' + (tot.likes || 0) + ' likes, ' + (tot.comments || 0) + ' comments, ' + (tot.shares || 0) + ' shares, ' + (tot.favs || 0) + ' favorites</p>' +
    '<p>People registered for class: <b>' + regCount + '</b></p>';
  if (st.countries) {
    const ch = Object.entries(st.countries).map(([c, n]) => '<div>' + esc(c) + ' - ' + n + ' people <div class="bar"><i style="width:' + Math.min(100, n * 20) + '%"></i></div></div>').join('');
    html += '<p style="margin-top:10px"><b>Registrations by Country</b></p>' + (ch || '<p>No registration data yet.</p>');
  }
  if (st.brackets) {
    html += '<p style="margin-top:10px"><b>Age Groups</b></p>' + Object.entries(st.brackets).map(([k, v]) => '<div>' + esc(k) + ' years: <b>' + v + '</b> <div class="bar"><i style="width:' + Math.min(100, v * 20) + '%"></i></div></div>').join('');
  }
  const pages = Object.entries(st.pages || {}).map(([p, n]) => '<div>' + esc(p) + ' - ' + n + ' views</div>').join('');
  html += '<p style="margin-top:10px"><b>Page Views</b></p>' + (pages || '<p>No page views yet in this period.</p>');
  if (!adminToken && st.countries === undefined) html += '<p style="font-size:12px;color:#888;margin-top:8px">Sign in as Admin to see detailed visitor insights.</p>';
  box.innerHTML = html;
}
function exportAnalytics() {
  const w = (adminStats && adminStats.week) || (stats && stats.week) || {};
  const tot = w.totals || {};
  let csv = 'Metric,Value\nPage Views (7 days),' + (w.views || 0) + '\nRegistrations,' + regCount + '\nTestimonies,' + testimonies.length + '\nNewsletter,' + newsCount + '\nAll-time likes,' + (tot.likes || 0) + '\nAll-time comments,' + (tot.comments || 0) + '\nAll-time shares,' + (tot.shares || 0) + '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'JITC-Website-Analysis.csv';
  a.click();
}

/* ---------- Boot & polling so every device stays in sync ---------- */
async function boot() {
  const ok = await loadState({ init: true });
  if (!ok) {
    const box = document.getElementById('teachingsList');
    if (box) box.innerHTML = '<div class="card"><p>The website could not load its shared data. Please check your connection and refresh.</p></div>';
  }
  const active = document.querySelector('.section.active');
  trackVisit(active ? active.id : 'home');
  if (location.hash === '#newsletter') {
    const box = document.getElementById('unsubBox');
    if (box) box.style.display = 'block';
  }
  setInterval(() => {
    if (document.hidden) return;
    loadState({ silent: true, poll: true });
  }, 8000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) loadState({ silent: true, poll: true }); });
}
boot();
