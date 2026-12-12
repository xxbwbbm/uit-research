'use strict';
/* =====================================================================
 * Web quẹt đánh giá video ngắn (prototype)
 * - Mọi tham số nằm trong config.json (số giây xem tối thiểu, câu hỏi, hạng thẻ...)
 * - Dữ liệu lưu ở dạng "dài": 1 dòng cho mỗi (người, video, câu hỏi)
 * - backend: "local" (localStorage) hoặc "supabase" (xem supabase.sql)
 * ===================================================================== */

/* ---------- tiện ích ---------- */
const $ = (sel, root = document) => root.querySelector(sel);

const render = (...nodes) => (root().classList.remove('wide', 'cine'), root().replaceChildren(...nodes.flat(Infinity).filter(n => n != null && n !== false)));

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv;
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

const MEM = {};
const lsKey = k => (window.DEMO ? k.replace(/^swipe:/, 'demo:') : k);
const LS = {
  get(k, d) { k = lsKey(k);
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }
    catch { return k in MEM ? MEM[k] : d; }
  },
  set(k, v) { k = lsKey(k);
    try { localStorage.setItem(k, JSON.stringify(v)); } catch { MEM[k] = v; }
  },
  push(k, items) { const a = LS.get(k, []); a.push(...items); LS.set(k, a); },
};

function randInt(n) { // số nguyên ngẫu nhiên đều trong [0, n)
  const a = new Uint32Array(1);
  const lim = Math.floor(0x100000000 / n) * n;
  do { crypto.getRandomValues(a); } while (a[0] >= lim);
  return a[0] % n;
}
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const x = [...b].map(v => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}
async function sha256(s) {
  if (crypto.subtle) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  }
  let n = 0; for (const c of s) n = (n * 31 + c.charCodeAt(0)) | 0;
  return 'weak' + (n >>> 0).toString(16);
}
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function makeCode() { let s = ''; for (let i = 0; i < 8; i++) s += CODE_ALPHABET[randInt(CODE_ALPHABET.length)]; return s; }
const fmtCode = c => c.slice(0, 4) + '-' + c.slice(4);
const normCode = s => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
function deviceInfo() {
  return {
    mobile: /Mobi|Android/i.test(navigator.userAgent),
    touch: 'ontouchstart' in window,
    w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1,
  };
}
function toast(msg, ms = 2200) {
  const t = h('div', { class: 'toast' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/* ---------- lưu trữ ---------- */
function localStore() {
  return {
    name: 'local',
    async flush() {},
    async registerParticipant(p) { LS.push('swipe:participants', [p]); },
    async addRatings(rows) { LS.push('swipe:ratings', rows); },
    async addReport(r) { LS.push('swipe:reports', [r]); },
    async addInventory(rows) { LS.push('swipe:inventory', rows); },
    async videoCounts(study, qid) {
      const o = {}, seen = {};
      for (const r of LS.get('swipe:ratings', [])) {
        if (r.study_id !== study || r.question_id !== qid) continue;
        const k = r.rater_id + '|' + r.video_id;
        if (seen[k]) continue; seen[k] = 1;
        o[r.video_id] = (o[r.video_id] || 0) + 1;
      }
      return o;
    },
    async restore() { return null; },
    async videoStats(study) { // thời gian trung bình để chấm MỘT video (bỏ < 3 giây hoặc > 5 phút)
      const ms = LS.get('swipe:ratings', []).filter(r => r.study_id === study && r.question_id === (S.cfg.swipe && S.cfg.swipe.id)
        && r.dwell_ms >= 3000 && r.dwell_ms <= 300000).map(r => r.dwell_ms);
      return { n: ms.length, avg_ms: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0 };
    },
  };
}

function supabaseStore(b) {
  const base = b.supabase_url.replace(/\/$/, '');
  const H = { apikey: b.supabase_anon_key, Authorization: 'Bearer ' + b.supabase_anon_key, 'Content-Type': 'application/json' };
  async function post(table, rows) {
    const r = await fetch(`${base}/rest/v1/${table}`, { method: 'POST', headers: { ...H, Prefer: 'return=minimal' }, body: JSON.stringify(rows) });
    if (!r.ok) throw new Error(`${table} ${r.status}`);
  }
  async function send(table, rows) {
    try { await post(table, rows); } catch { LS.push('swipe:pending', [{ table, rows }]); }
  }
  async function rpc(fn, args) {
    const r = await fetch(`${base}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) });
    if (!r.ok) throw new Error(`${fn} ${r.status}`);
    return r.json();
  }
  return {
    name: 'supabase',
    async flush() { // gửi lại dữ liệu bị lỗi mạng trước đó
      const q = LS.get('swipe:pending', []);
      if (!q.length) return;
      LS.set('swipe:pending', []);
      for (const it of q) await send(it.table, it.rows);
    },
    registerParticipant: p => send('participants', [p]),
    addRatings: rows => send('ratings', rows),
    addReport: r => send('video_reports', [r]),
    addInventory: rows => send('inventory', rows),
    async videoCounts(study, qid) {
      try {
        const rows = await rpc('video_counts', { p_study: study, p_question: qid });
        const o = {}; rows.forEach(r => { o[r.video_id] = Number(r.n); }); return o;
      } catch { return {}; }
    },
    async loadVideos(study) { // danh sách video trong bảng videos (không có đáp án, nhãn AI)
      try { return (await rpc('get_videos', { p_study: study })).map(v => ({ id: v.id, platform: v.platform, duration_s: v.duration_s, channel_id: v.channel_id, gold: !!v.gold, target_votes: v.target_votes })); }
      catch { return []; }
    },
    async loadCards() {
      try {
        const r = await fetch(`${base}/rest/v1/cards?select=id,file,tier,image_path&order=id`, { headers: H });
        return r.ok ? await r.json() : [];
      } catch { return []; }
    },
    async restore(hash) { try { return await rpc('restore_participant', { p_code_hash: hash }); } catch { return null; } },
    async videoStats(study) {
      try { const r = await rpc('video_time_stats', { p_study: study, p_question: S.cfg.swipe.id }); return { n: Number(r.n), avg_ms: Number(r.avg_ms) }; }
      catch { return { n: 0, avg_ms: 0 }; }
    },
  };
}

/* ---------- trình phát video ---------- */
// Trình duyệt chỉ cho phát có tiếng sau khi người dùng đã bấm vào trang (nút "Bắt đầu" là lần bấm đó).
const userActivated = () => !!(navigator.userActivation ? navigator.userActivation.hasBeenActive : true);
class BasePlayer {
  constructor(video) {
    this.video = video; this.acc = 0; this.playing = false; this.failed = false;
    this.last = performance.now();
    this.onFail = () => {}; this.onNeedTap = () => {}; this.onMuteChange = () => {};
    this._t = setInterval(() => this._tick(), 200);
  }
  _tick() {
    const n = performance.now();
    if (this.playing && !document.hidden) this.acc += n - this.last;
    this.last = n;
  }
  watchedMs() { this._tick(); return this.acc; }
  fail(reason) { if (this.failed) return; this.failed = true; this.onFail(reason); }
  muted() { return null; }
  toggleMute() {}
  destroy() { clearInterval(this._t); }
}

class DemoPlayer extends BasePlayer { // video giả để thử luồng, không cần mạng
  mount(box) {
    const v = this.video;
    const hue = [...String(v.id)].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
    const emojis = ['🐱', '🎈', '🚗', '🦖', '🎵', '🍕', '🌈', '🤖'];
    const timeEl = h('div', { class: 'demo-time' }, '0:00');
    this.node = h('div', { class: 'demo-video', style: { '--h': hue } },
      h('div', { class: 'demo-emoji' }, emojis[hue % emojis.length]),
      h('div', null, `Video demo ${v.id}`),
      timeEl);
    box.append(this.node);
    this.playing = true; this.last = performance.now();
    this._u = setInterval(() => { timeEl.textContent = fmtTime((this.watchedMs() / 1000) % (v.duration_s || 30)); }, 250);
  }
  destroy() { super.destroy(); clearInterval(this._u); this.node && this.node.remove(); }
}

let ytLoader = null;
function loadYT() {
  if (ytLoader) return ytLoader;
  ytLoader = new Promise(res => {
    if (window.YT && window.YT.Player) return res(true);
    window.onYouTubeIframeAPIReady = () => res(true);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => res(false);
    document.head.append(s);
    setTimeout(() => res(!!(window.YT && window.YT.Player)), 8000);
  });
  return ytLoader;
}

class YouTubePlayer extends BasePlayer {
  async mount(box) {
    const ok = await loadYT();
    if (this.destroyed) return;
    if (!ok) return this.fail('yt_api');
    const holder = h('div'); box.append(holder);
    this.p = new YT.Player(holder, {
      videoId: this.video.id, width: '100%', height: '100%',
      playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, modestbranding: 1, iv_load_policy: 3 },
      events: {
        onReady: e => { try { e.target.playVideo(); } catch {} },
        onStateChange: e => {
          const st = e.data;
          this.playing = st === 1;
          if (st === 1) {
            this.last = performance.now(); this.onNeedTap(false);
            try {
              if (!this._triedSound && this.p.isMuted() && userActivated()) { this._triedSound = true; this._soundAt = performance.now(); this.p.unMute(); this.p.setVolume(100); }
              this.onMuteChange(this.p.isMuted());
            } catch {}
          }
          if (st === 2 && this._soundAt && performance.now() - this._soundAt < 2000) { // bật tiếng bị chặn làm video dừng: quay lại phát không tiếng
            this._soundAt = 0; try { this.p.mute(); this.p.playVideo(); this.onMuteChange(true); } catch {}
          }
          if (st === 0) { this.ended = true; try { this.p.seekTo(0); this.p.playVideo(); } catch {} } // lặp lại để người xem xem đủ thời gian
        },
        onError: e => this.fail('yt_' + e.data),
      },
    });
    this._tapTimer = setTimeout(() => { if (!this.playing && !this.failed) this.onNeedTap(true); }, 3500);
  }
  tap() { try { this.p.playVideo(); } catch {} }
  muted() { try { return this.p.isMuted(); } catch { return null; } }
  toggleMute() { try { const m = this.p.isMuted(); m ? this.p.unMute() : this.p.mute(); this.onMuteChange(!m); } catch {} }
  destroy() {
    this.destroyed = true; super.destroy(); clearTimeout(this._tapTimer);
    try { this.p && this.p.destroy(); } catch {}
  }
}

/* TikTok: dùng trình phát nhúng chính thức (https://www.tiktok.com/player/v1/<id>), nhận trạng thái qua postMessage */
class TikTokPlayer extends BasePlayer {
  mount(box) {
    const q = 'autoplay=1&loop=1&controls=0&progress_bar=0&play_button=0&volume_control=0&fullscreen_button=0' +
      '&timestamp=0&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
    this.f = h('iframe', { src: `https://www.tiktok.com/player/v1/${this.video.id}?${q}`,
      allow: 'autoplay; encrypted-media; fullscreen', referrerpolicy: 'strict-origin-when-cross-origin' });
    this._isMuted = false;
    this._msg = e => {
      if (!this.f || e.source !== this.f.contentWindow) return;
      let d = e.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      if (!d || !d['x-tiktok-player']) return;
      if (d.type === 'onPlayerReady') this.send('play');
      if (d.type === 'onStateChange') {
        this.playing = d.value === 1;
        if (d.value === 1) {
          this.last = performance.now(); this.onNeedTap(false);
          if (!this._triedSound && userActivated()) { this._triedSound = true; this._soundAt = performance.now(); this.send('unMute'); }
        }
        if (d.value === 2 && this._soundAt && performance.now() - this._soundAt < 2000) { this._soundAt = 0; this.send('mute'); this.send('play'); }
        if (d.value === 0) { // hết video: coi như đã xem trọn video (video ngắn hơn 15 giây), rồi phát lại
          this.ended = true; this.send('seekTo', 0); this.send('play');
          setTimeout(() => { if (!this.playing && !this.destroyed) this.onNeedTap(true); }, 1500);
        }
        if (d.value === 2 && !this._soundAt) this.onNeedTap(true); // bị tạm dừng (TikTok hiện "More videos"): cho chạm để phát tiếp
      }
      if (d.type === 'onMute') { this._isMuted = !!d.value; this.onMuteChange(this._isMuted); }
      if (d.type === 'onPlayerError') {
        const code = d.value && d.value.errorCode;
        if (code === 3002) this.onNeedTap(true); // trình duyệt chặn tự phát
        else if (code === 2005 && !this._retried) { // TikTok giới hạn lượt tải theo tên miền: đợi rồi thử lại 1 lần
          this._retried = true;
          setTimeout(() => { if (this.f && !this.destroyed) this.f.src = this.f.src; }, 3000);
        } else { console.warn('TikTok embed lỗi', d.value); this.fail('tt_' + (code || 'err')); }
      }
    };
    window.addEventListener('message', this._msg);
    box.append(this.f);
    this._tapTimer = setTimeout(() => { if (!this.playing && !this.failed) this.onNeedTap(true); }, 4000);
  }
  send(type, value) { try { this.f.contentWindow.postMessage(value === undefined ? { type, 'x-tiktok-player': true } : { type, value, 'x-tiktok-player': true }, '*'); } catch {} }
  tap() { this.send('play'); }
  muted() { return this._isMuted; }
  toggleMute() { this.send(this._isMuted ? 'unMute' : 'mute'); this._isMuted = !this._isMuted; this.onMuteChange(this._isMuted); }
  destroy() { this.destroyed = true; super.destroy(); clearTimeout(this._tapTimer); window.removeEventListener('message', this._msg); this.f && this.f.remove(); }
}

/* File video trên máy (mp4/webm đặt trong thư mục swipe-web, ví dụ videos/abc.mp4) */
class FilePlayer extends BasePlayer {
  mount(box) {
    this.el = h('video', { src: this.video.id, autoplay: true, loop: true, playsinline: true, class: 'demo-video', style: { objectFit: 'cover', background: '#000' } });
    this.el.addEventListener('playing', () => { this.playing = true; this.last = performance.now(); this.onNeedTap(false); });
    this.el.addEventListener('pause', () => { this.playing = false; });
    this.el.addEventListener('waiting', () => { this.playing = false; });
    this.el.addEventListener('error', () => this.fail('file'));
    this.el.addEventListener('volumechange', () => this.onMuteChange(this.el.muted));
    box.append(this.el);
    this.el.play().catch(() => { this.el.muted = true; this.el.play().catch(() => this.onNeedTap(true)); }); // trình duyệt chặn tự phát có tiếng thì phát không tiếng
  }
  tap() { this.el.play().catch(() => {}); }
  muted() { return this.el ? this.el.muted : null; }
  toggleMute() { if (this.el) this.el.muted = !this.el.muted; }
  destroy() { super.destroy(); if (this.el) { this.el.pause(); this.el.remove(); } }
}

// Nhận cả link đầy đủ: youtube.com/shorts/<id>, youtu.be/<id>, tiktok.com/@user/video/<id>
function normVideo(v) {
  const s = String(v.id || '');
  let m;
  if ((m = s.match(/tiktok\.com\/.*\/video\/(\d+)/)) || (v.platform === 'tiktok' && (m = s.match(/(\d{10,})/)))) return { ...v, id: m[1], platform: 'tiktok' };
  if ((m = s.match(/(?:youtube\.com\/(?:shorts\/|watch\?v=)|youtu\.be\/)([\w-]{11})/))) return { ...v, id: m[1], platform: 'youtube' };
  if (/\.(mp4|webm|mov)(\?|$)/i.test(s)) return { ...v, platform: 'file' };
  return v;
}

const makePlayer = v => (v.platform === 'youtube' ? new YouTubePlayer(v) : v.platform === 'tiktok' ? new TikTokPlayer(v) : v.platform === 'file' ? new FilePlayer(v) : new DemoPlayer(v));

/* ---------- trạng thái ứng dụng ---------- */
const S = { cfg: null, videos: [], cards: [], store: null, me: null, inv: {}, session: null, admin: false, tiers: {} };
const root = () => $('#app');

async function boot() {
  const qs = new URLSearchParams(location.search);
  const wantDebug = !!window.DEMO || qs.get('debug') === '1' || qs.get('admin') === '1';
  try {
    const [cfg, videos, cards] = await Promise.all(['config.json', 'videos.json', 'cards.json'].map(f => fetch(f, { cache: 'no-cache' }).then(r => { // luôn kiểm tra bản mới của config/videos/cards
      if (!r.ok) throw new Error(f + ' ' + r.status); return r.json();
    })));
    if (!Array.isArray(cfg.questions) || !cfg.questions.length) cfg.questions = [cfg.swipe];
    cfg.swipe = cfg.questions[0]; // câu đầu dùng để đếm lượt chấm của mỗi video
    S.cfg = cfg; S.videos = videos.map(normVideo); S.cards = cards;
  } catch (e) {
    render(h('div', { class: 'card' }, h('h1', null, 'Không tải được dữ liệu'),
      h('p', { class: 'muted' }, String(e.message)), h('p', { class: 'muted' }, 'Cần chạy bằng một máy chủ web (xem README), không mở trực tiếp file.')));
    return;
  }
  S.admin = wantDebug && await unlockDebug();
  if (window.DEMO && !S.admin) { location.replace('./'); return; } // trang demo chỉ mở được trong chế độ debug
  if (S.admin && qs.get('min')) S.cfg.min_watch_seconds = Number(qs.get('min'));
  S.cfg.tiers.forEach(t => { S.tiers[t.key] = t; });
  const b = S.cfg.backend || {};
  // trang demo luôn lưu cục bộ, không bao giờ gửi lên máy chủ
  // chạy trên máy (localhost) thì mặc định lưu cục bộ để không lẫn dữ liệu thử vào database; thêm ?db=1 để thử ghi thật
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && qs.get('db') !== '1';
  S.store = !window.DEMO && !isLocal && b.type === 'supabase' && b.supabase_url && b.supabase_anon_key ? supabaseStore(b) : localStore();
  // Có database thì lấy danh sách video và thẻ từ đó; bảng trống hoặc lỗi mạng thì dùng videos.json / cards.json
  if (S.store.loadVideos && !window.DEMO) {
    const [dbVideos, dbCards] = await Promise.all([S.store.loadVideos(S.cfg.study_id), S.store.loadCards()]);
    if (dbVideos.length) { S.videos = dbVideos.map(normVideo); S.videosFrom = 'database'; }
    if (dbCards.length) { S.cards = dbCards; S.cardsFrom = 'database'; }
  }
  if (window.DEMO) { S.cfg.min_watch_seconds = 3; S.cfg.session_size = 3; S.cfg.gold_per_session = 0; }
  S.me = LS.get('swipe:me', null);
  S.inv = LS.get('swipe:inv', {});
  S.store.flush();
  document.addEventListener('keydown', onKey);
  if (S.admin) renderAdmin();
  screenIntro();
}

/* ---------- trang demo (demo.html): thử nhanh từng phần, dữ liệu tách riêng ---------- */
function screenDemo() {
  if (!S.me) { S.me = { id: 'demo-' + uuid().slice(0, 8), code: 'DEMODEMO' }; LS.set('swipe:me', S.me); }
  const packs = LS.get('swipe:packs', 0), owned = Object.keys(S.inv).length;
  const firstLeft = isFirstPack();
  const cs = tier => { const cd = S.cards.find(c => c.tier === tier); if (cd) cutscene(cd); else toast(`Chưa có ảnh ${tier} trong cards.json.`); };
  const openPack = (first) => {
    if (first) { S.inv = {}; LS.set('swipe:inv', {}); LS.set('swipe:firstPackDone', false); }
    LS.set('swipe:packs', LS.get('swipe:packs', 0) + 1); screenPack();
  };
  const clearDemo = () => {
    Object.keys(localStorage).filter(k => k.startsWith('demo:')).forEach(k => localStorage.removeItem(k));
    S.inv = {}; S.me = null; S.colTiers = null; toast('Đã xóa dữ liệu demo.'); screenDemo();
  };
  // Mỗi mục là một "slide" trong băng chuyền kiểu Explore
  const slides = [
    { key: 'play', title: 'Chơi thử ba video', desc: `Đi trọn một phiên như người chấm thật, mỗi video chỉ cần xem ${S.cfg.min_watch_seconds} giây. Xong thì mở pack.`, cta: 'Bắt đầu', run: startSession },
    { key: 'pack', title: 'Mở một pack', desc: 'Bỏ qua phần chấm, xé luôn một pack bảy thẻ. Luôn có ít nhất một thẻ Mythic trở lên.', cta: 'Xé pack', run: () => openPack(false) },
    { key: 'first', title: 'Pack đầu tiên', desc: 'Xóa bộ sưu tập demo rồi mở lại pack đầu, pack này luôn có thẻ Evil hoặc Angel.', cta: 'Mở lại từ đầu', run: () => openPack(true) },
    { key: 'evil', title: 'Cutscene Evil', desc: 'Màn rút thẻ hiếm phía bóng tối: số tỉ lệ chạy dồn rồi nổ ra thẻ.', cta: 'Xem cutscene', run: () => cs('evil') },
    { key: 'angel', title: 'Cutscene Angel', desc: 'Phiên bản ánh sáng của màn rút thẻ hiếm, cùng nhịp với Evil.', cta: 'Xem cutscene', run: () => cs('angel') },
    { key: 'collection', title: 'Bộ sưu tập', desc: `Đang có ${owned} thẻ, ${packs} pack chưa mở. Lọc theo hạng, xem riêng Evil và Angel.`, cta: 'Mở bộ sưu tập', run: screenCollection },
    { key: 'tester', title: 'Thử một video', desc: 'Dán link YouTube, TikTok hoặc mp4 để xem có phát được không, kèm nhật ký trạng thái.', cta: 'Mở trình thử', run: openVideoTester },
  ];
  const tierColor = k => (S.tiers[k] && S.tiers[k].color) || '#9aa0a6';
  const art = key => {
    if (key === 'play') return h('div', { class: 'xa xa-play' }, h('img', { src: 'assets/demo-frame.svg', alt: '' }));
    if (key === 'pack' || key === 'first') return h('div', { class: 'xa xa-pack' }, h('div', { class: 'xa-env' }, h('i'), h('b', null, key === 'first' ? 'Pack đầu' : 'Thẻ mèo')));
    if (key === 'evil' || key === 'angel') return h('div', { class: 'xa xa-cs', style: { '--rc': tierColor(key) } }, h('div', { class: 'xa-card' }), h('div', { class: 'xa-odds' }, '1 in 2,481,907,316,552'));
    if (key === 'collection') return h('div', { class: 'xa xa-grid' }, Array.from({ length: 48 }, (_, i) => {
      const order = ['common', 'common', 'common', 'uncommon', 'uncommon', 'rare', 'mythic', 'legendary', 'angel', 'evil'];
      return h('i', { style: { background: tierColor(order[(i * 7) % order.length]), opacity: i % 5 === 0 ? .25 : 1 } });
    }));
    return h('div', { class: 'xa xa-tester' }, h('div', { class: 'xa-log' }, ['Tải youtube: HJF247AsWpY', 'Đang phát', 'đã xem 15.4 s'].map(t => h('div', null, t))));
  };
  let idx = Math.min(Number(LS.get('swipe:demoIdx', 0)) || 0, slides.length - 1);
  const track = h('div', { class: 'xtrack' });
  const cards = slides.map((sl, i) => {
    const el = h('article', { class: 'xcard xc-' + sl.key, onclick: () => { if (i !== idx) go(i); } },
      art(sl.key),
      h('div', { class: 'xshade' }),
      h('div', { class: 'xbody' },
        h('p', { class: 'xkick' }, `Demo ${i + 1} / ${slides.length}`),
        h('h2', { class: 'xtitle' }, sl.title),
        h('p', { class: 'xdesc' }, sl.desc),
        h('div', { class: 'xprog' }), h('div', { class: 'xstep' }, h('span', null, 'Sẵn sàng. Dữ liệu demo lưu riêng.'), h('span', null, '100%')),
        h('button', { class: 'xcta', onclick: e => { e.stopPropagation(); sl.run(); } }, sl.cta, h('span', { class: 'xline' }))));
    track.append(el); return el;
  });
  const names = h('div', { class: 'xnames' }, slides.map((sl, i) => h('button', { class: 'xname', onclick: () => go(i) }, sl.title)));
  const go = i => {
    idx = (i + slides.length) % slides.length; LS.set('swipe:demoIdx', idx);
    cards.forEach((el, j) => {
      let d = j - idx; if (d > slides.length / 2) d -= slides.length; if (d < -slides.length / 2) d += slides.length;
      el.style.setProperty('--d', d); el.style.setProperty('--a', Math.min(1, Math.abs(d))); el.style.setProperty('--z', 10 - Math.abs(d)); el.classList.toggle('on', d === 0); el.classList.toggle('far', Math.abs(d) > 1);
      el.setAttribute('aria-hidden', d === 0 ? 'false' : 'true');
    });
    [...names.children].forEach((b, j) => { const d = (j - idx + slides.length) % slides.length; b.classList.toggle('on', d === 0); b.style.setProperty('--n', Math.min(d, 3)); });
  };
  const onKeyX = e => {
    if (!document.body.contains(track)) return document.removeEventListener('keydown', onKeyX);
    if (document.querySelector('.dbg-lock')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(idx + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(idx - 1); }
    if (e.key === 'Enter') { e.preventDefault(); slides[idx].run(); }
  };
  document.addEventListener('keydown', onKeyX);
  let sx = null; // vuốt ngang để chuyển
  track.addEventListener('pointerdown', e => { sx = e.clientX; });
  track.addEventListener('pointerup', e => { if (sx != null && Math.abs(e.clientX - sx) > 50) go(idx + (e.clientX < sx ? 1 : -1)); sx = null; });
  const today = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: 'numeric', month: 'long' });
  render(
    h('header', { class: 'xhead' },
      h('div', null, h('span', { class: 'xbrand' }, 'Demo'), h('span', { class: 'xdate' }, today)),
      h('div', { class: 'xhead-r' },
        h('button', { class: 'xpill ghost', onclick: () => { if (confirm('Xóa toàn bộ dữ liệu demo trên trình duyệt này?')) clearDemo(); } }, 'Xóa dữ liệu demo'),
        h('a', { class: 'xpill', href: 'index.html?debug=1' }, 'Về trang khảo sát'))),
    h('div', { class: 'xstage' }, track),
    h('footer', { class: 'xfoot' },
      names,
      h('div', { class: 'xctrl' },
        h('button', { class: 'xbtn', 'aria-label': 'Trước', onclick: () => go(idx - 1) }, '‹'),
        h('button', { class: 'xbtn', 'aria-label': 'Sau', onclick: () => go(idx + 1) }, '›'),
        h('button', { class: 'xopen', onclick: () => slides[idx].run() }, 'Mở'))));
  root().classList.add('wide');
  go(idx);
  // demo.html?do=pack|first|evil|angel|play|collection: chạy ngay một mục (dùng cho các nút trong bảng debug)
  const act = new URLSearchParams(location.search).get('do');
  if (act && !S._didDo) {
    S._didDo = true;
    history.replaceState(null, '', location.pathname); // tải lại trang thì không chạy lại
    ({ pack: () => openPack(false), first: () => openPack(true), evil: () => cs('evil'), angel: () => cs('angel'),
       play: startSession, collection: screenCollection }[act] || (() => {}))();
  }
}

/* ---------- màn hình: giới thiệu ---------- */
function fmtDur(ms) {
  const t = Math.round(ms / 1000), m = Math.floor(t / 60);
  return m > 0 ? `${m} phút ${String(t % 60).padStart(2, '0')} giây` : `${t} giây`;
}
const estMinutes = () => Math.max(1, Math.ceil(S.cfg.session_size * (S.cfg.min_watch_seconds + (S.cfg.overhead_seconds || 5)) / 60));
const fmtSec = ms => Math.round(ms / 1000) + ' giây';
const tpl = t => t.replace(/\{n\}/g, S.cfg.session_size).replace(/\{sec\}/g, S.cfg.min_watch_seconds);

function screenIntro() {
  if (window.DEMO) return screenDemo();
  const c = S.cfg;
  const unopened = LS.get('swipe:packs', 0);
  const agree = h('input', { type: 'checkbox', id: 'agree' });
  const start = h('button', { class: 'btn', disabled: true, onclick: onStart }, `Bắt đầu xem ${c.session_size} video`);
  // Tuổi: hỏi một lần cho người mới (dùng để tính tuổi trung bình người chấm), phải từ min_age trở lên
  const minAge = c.min_age || 18;
  const needAge = !S.me || S.me.age == null; // người cũ (vào trước khi có câu hỏi tuổi) cũng phải nhập
  const ageIn = h('input', { type: 'number', id: 'age', inputmode: 'numeric', min: minAge, max: 99, placeholder: 'VD: 21' });
  const ageMsg = h('span', { class: 'cine-age-msg' }, '');
  const ageOk = () => { const a = Number(ageIn.value); return Number.isInteger(a) && a >= minAge && a <= 99; };
  const sync = () => {
    const a = Number(ageIn.value);
    ageMsg.textContent = !needAge || !ageIn.value ? '' : (a < minAge ? `Khảo sát chỉ dành cho người từ ${minAge} tuổi.` : (ageOk() ? '' : 'Nhập tuổi từ ' + minAge + ' đến 99.'));
    start.disabled = !(agree.checked && (!needAge || ageOk()));
    start.title = start.disabled ? (needAge && !ageOk() ? 'Nhập tuổi và đánh dấu ô đồng ý để bắt đầu' : 'Đánh dấu ô đồng ý để bắt đầu') : '';
  };
  agree.addEventListener('change', sync); ageIn.addEventListener('input', sync);
  const codeIn = h('input', { type: 'text', placeholder: 'XXXX-XXXX', maxlength: 9 });
  const timeEl = h('p', { class: 'timeinfo' }, `Ước tính khoảng ${estMinutes()} phút.`);
  S.store.videoStats(c.study_id).then(st => {
    if (st && st.n >= 5) timeEl.textContent = `Chấm 1 video trung bình ${fmtSec(st.avg_ms)} (từ ${st.n} lượt chấm). ${c.session_size} video ≈ ${Math.max(1, Math.round(st.avg_ms * c.session_size / 60000))} phút.`;
  });

  async function onStart() {
    if (!S.me) {
      const code = makeCode();
      S.me = { id: uuid(), code, age: Number(ageIn.value) };
      LS.set('swipe:me', S.me);
      await S.store.registerParticipant({ id: S.me.id, code_hash: await sha256(code), study_id: c.study_id, age: S.me.age, device: deviceInfo() });
    } else if (S.me.age == null) {
      // bảng participants chỉ cho ghi thêm, không cho sửa: lưu tuổi của người cũ thành một dòng _age trong ratings
      S.me.age = Number(ageIn.value); LS.set('swipe:me', S.me);
      await S.store.addRatings([{ study_id: c.study_id, config_version: c.config_version, session_id: null, rater_id: S.me.id,
        video_id: '_profile', platform: null, question_id: '_age', value: String(S.me.age), position: 0, is_gold: false,
        watched_ms: null, dwell_ms: null, swipe_ms: null, muted: null, device: deviceInfo(), created_at: new Date().toISOString() }]);
    }
    startSession();
  }
  async function onRestore() {
    const code = normCode(codeIn.value);
    if (code.length !== 8) return toast('Mã gồm 8 ký tự.');
    if (S.store.name === 'local') return toast('Khôi phục bằng mã chỉ dùng được khi nối với máy chủ.');
    const r = await S.store.restore(await sha256(code));
    if (!r || !r.participant_id) return toast('Không tìm thấy mã này.');
    S.me = { id: r.participant_id, code };
    S.inv = {}; (r.cards || []).forEach(id => { S.inv[id] = (S.inv[id] || 0) + 1; });
    LS.set('swipe:me', S.me); LS.set('swipe:inv', S.inv);
    toast('Đã khôi phục bộ sưu tập.'); screenCollection();
  }

  // Màn mở đầu kiểu phim: nền tràn viền, tiêu đề lớn, dòng tiến trình mảnh, nút viền đồng
  const stepName = h('span', null, 'Đang chuẩn bị video');
  const stepPct = h('span', null, '0%');
  const bar = h('i');
  start.className = 'cine-begin';
  start.textContent = 'Bắt đầu';
  start.title = needAge ? 'Nhập tuổi và đánh dấu ô đồng ý để bắt đầu' : 'Đánh dấu ô đồng ý để bắt đầu';
  const ready = () => { bar.style.width = '100%'; stepPct.textContent = '100%'; stepName.textContent = `Sẵn sàng. ${timeEl.textContent.replace(/\.$/, '')}. Nên bật tiếng.`; };
  setTimeout(() => { bar.style.width = '62%'; stepPct.textContent = '62%'; }, 60);
  setTimeout(ready, 700);
  S.store.videoStats(c.study_id).then(() => setTimeout(ready, 760));
  const month = new Date().toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });
  const wall = h('div', { class: 'cine-wall', 'aria-hidden': 'true' }, Array.from({ length: 28 }, (_, i) => h('i', { style: { '--h': (i * 47) % 360, '--l': 18 + (i * 13) % 22 } })));
  const extra = [
    unopened ? h('button', { class: 'cine-link', onclick: screenPack }, `Mở ${unopened} pack chưa mở`) : null,
    Object.keys(S.inv).length ? h('button', { class: 'cine-link', onclick: screenCollection }, 'Xem bộ sưu tập') : null,
  ].filter(Boolean);
  render(h('section', { class: 'cine-wrap' },
    wall, h('div', { class: 'cine-scrim' }),
    h('div', { class: 'cine-top' }, `Khảo sát sinh viên UIT, ${month}`),
    h('div', { class: 'cine-main' },
      h('h1', { class: 'cine-title' }, c.title),
      h('p', { class: 'cine-sub' }, `${c.session_size} video ngắn. Xem mỗi video ít nhất ${c.min_watch_seconds} giây rồi trả lời ${c.questions.length} câu hỏi ngắn bằng cách quẹt: phải là có, trái là không, lên là không rõ.`),
      // Thông tin tham gia: luôn mở, đặt trong khung nổi bật để người tham gia đọc trước khi đồng ý
      h('section', { class: 'cine-consent', 'aria-labelledby': 'consent-title' },
        h('h2', { id: 'consent-title' }, 'Thông tin tham gia', c.consent_is_draft ? h('span', { class: 'cine-draft' }, 'bản nháp, chờ duyệt') : null),
        h('ul', null, c.consent.map(t => h('li', null, tpl(t))))),
      h('div', { class: 'cine-prog' }, bar),
      h('div', { class: 'cine-step' }, stepName, stepPct),
      needAge ? h('div', { class: 'cine-age' }, h('label', { for: 'age' }, 'Tuổi của bạn'), ageIn, ageMsg) : null,
      h('label', { class: 'cine-check' }, agree, h('span', null, S.me ? 'Tôi đồng ý tham gia tiếp.' : 'Tôi đồng ý tham gia.')),
      start,
      h('p', { class: 'cine-note' }, 'Quẹt ngón tay, bấm nút hoặc dùng phím mũi tên đều được.'),
      extra.length ? h('div', { class: 'cine-links' }, extra) : null,
      h('details', { class: 'cine-restore' }, h('summary', null, 'Đã có mã khôi phục?'),
        h('div', { class: 'cine-restore-row' }, codeIn, h('button', { class: 'cine-restore-go', onclick: onRestore }, 'Khôi phục'))))));
  root().classList.add('cine');
}

/* ---------- chọn video cho một phiên ---------- */
function buildQueue(counts) {
  const c = S.cfg;
  const seen = new Set(LS.get('swipe:seen', []));
  const reported = new Set(LS.get('swipe:reported', [])); // video chính người này đã báo lỗi: không phát lại cho họ
  const gold = shuffle(S.videos.filter(v => v.gold)).slice(0, c.gold_per_session);
  // cân bằng: video chưa xem trước, rồi đến video có ít lượt đánh giá nhất; bốc ngẫu nhiên khi bằng nhau
  const notFull = S.videos.filter(v => !v.gold && !reported.has(v.id) && !(v.target_votes && (counts[v.id] || 0) >= v.target_votes));
  const need0 = c.session_size - gold.length;
  // video đã đủ số lượt (target_votes) chỉ được dùng lại khi không còn đủ video khác
  const normal = (notFull.length >= need0 ? notFull : S.videos.filter(v => !v.gold && !reported.has(v.id)))
    .map(v => ({ v, k: (seen.has(v.id) ? 100000 : 0) + (counts[v.id] || 0) + Math.random() * 0.99 }))
    .sort((a, b) => a.k - b.k).map(x => x.v);
  const need = c.session_size - gold.length;
  return { queue: shuffle([...gold, ...normal.slice(0, need)]), spares: normal.slice(need, need + (c.spare_videos || 0)) };
}

async function startSession() {
  const counts = await S.store.videoCounts(S.cfg.study_id, S.cfg.swipe.id);
  const { queue, spares } = buildQueue(counts);
  const forced = new URLSearchParams(location.search).get('video');
  if (forced) {
    const fv = normVideo({ id: forced, duration_s: null, gold: false, expected: null, channel_id: null });
    if (['tiktok', 'youtube', 'file'].includes(fv.platform)) { queue.unshift(fv); queue.length = Math.min(queue.length, S.cfg.session_size); }
  }
  S.session = { id: uuid(), queue, spares, pos: 0, answered: 0, startedAt: Date.now(), watchedTotal: 0, times: [] };
  screenPlay();
}

/* ---------- màn hình: chơi ---------- */
let cur = null; // trạng thái của video đang xem
function screenPlay() {
  const s = S.session, c = S.cfg;
  if (s.answered === 0 && s.pos >= s.queue.length) { toast('Chưa có video nào để đánh giá.'); return screenIntro(); }
  if (s.answered >= c.session_size || s.pos >= s.queue.length) return screenEnd();
  const v = s.queue[s.pos];
  const needMs = Math.min(c.min_watch_seconds, v.duration_s || c.min_watch_seconds) * 1000;

  const stage = h('div', { class: 'stage' });
  const lockTxt = h('span', null, '');
  const lock = h('div', { class: 'lock' }, lockTxt);
  const bar = h('i'); const lockbar = h('div', { class: 'lockbar' }, bar);
  const shield = h('div', { class: 'shield' });
  stage.append(shield, lock, lockbar);

  const player = makePlayer(v);
  cur = { v, player, needMs, shownAt: performance.now(), unlockedAt: null, fu: {}, busy: false, timer: null, step: 0, answers: [], lastAt: null };
  player.onFail = reason => onVideoFail(reason);
  if (!(player instanceof DemoPlayer)) {
    const tap = h('button', { class: 'tapplay', onclick: () => { player.tap(); tap.remove(); } }, '▶ Chạm để phát');
    player.onNeedTap = need => { if (need && !tap.isConnected) stage.append(tap); if (!need) tap.remove(); };
    const mb = h('button', { class: 'mute', 'aria-label': 'Bật/tắt tiếng', onclick: () => player.toggleMute() }, '🔊');
    player.onMuteChange = m => { mb.textContent = m ? '🔇' : '🔊'; };
    stage.append(mb);
  }
  player.mount(stage);

  // Nút về màn hình chính: bấm 2 lần để tránh bấm nhầm; các video đã chấm xong vẫn được lưu
  const backBtn = h('button', { class: 'backbtn', type: 'button', 'aria-label': 'Về màn hình chính' }, '← Trang chính');
  let backArmed = 0;
  backBtn.addEventListener('click', () => {
    if (Date.now() - backArmed > 3000) {
      backArmed = Date.now(); backBtn.classList.add('armed'); backBtn.textContent = 'Bấm lại để thoát';
      toast(s.answered ? `Đã lưu ${s.answered} video bạn chấm xong. Video đang xem sẽ không được lưu.` : 'Video đang xem sẽ không được lưu.');
      setTimeout(() => { if (backBtn.isConnected && Date.now() - backArmed >= 3000) { backBtn.classList.remove('armed'); backBtn.textContent = '← Trang chính'; } }, 3050);
      return;
    }
    if (cur) { clearInterval(cur.timer); try { cur.player.destroy(); } catch {} cur = null; }
    screenIntro();
  });

  // Mỗi video có nhiều câu hỏi (c.questions), hỏi lần lượt trên cùng một ô quẹt; khóa 15 giây chỉ áp cho câu đầu
  const qs = c.questions, q = qs[0];
  const stepEl = h('div', { class: 'qstep' }, qs.length > 1 ? `Câu 1/${qs.length}` : '');
  const qLabel = h('span', null, q.text);
  const helpEl = h('div', { class: 'qhelp', hidden: true }, q.help || '');
  const helpBtn = h('button', { class: 'qhelp-btn', type: 'button', 'aria-label': 'Giải thích câu hỏi', 'aria-expanded': 'false',
    onclick: () => { helpEl.hidden = !helpEl.hidden; hintEl.hidden = !helpEl.hidden; helpBtn.setAttribute('aria-expanded', String(!helpEl.hidden)); } }, '?');
  helpBtn.addEventListener('pointerdown', e => e.stopPropagation()); // không để nút "?" kích hoạt thao tác quẹt
  const qEl = h('div', { class: 'qtext' }, qLabel, q.help ? helpBtn : null);
  const hintEl = h('div', { class: 'qhint' }, q.hint || '');
  const subEl = h('div', { class: 'sub' }, 'Quẹt hoặc bấm một nút bên dưới');
  // Khi chọn "Không rõ": hỏi lý do (bắt buộc chọn 1) rồi mới sang câu tiếp
  const reasonList = c.unsure_reasons || [];
  const reasonsEl = h('div', { class: 'reasons', hidden: true, role: 'group', 'aria-label': 'Lý do không rõ' },
    h('div', { class: 'reasons-title' }, 'Vì sao bạn không rõ?'),
    h('div', { class: 'reasons-list' }, reasonList.map((r, i) => {
      const b = h('button', { class: 'reason', type: 'button', onclick: () => pickReason(r.id) }, h('span', { class: 'rk' }, String(i + 1)), r.label);
      b.addEventListener('pointerdown', e => e.stopPropagation());
      return b;
    })),
    (() => { const b = h('button', { class: 'reason-back', type: 'button', onclick: () => cancelReason() }, '← Chọn lại câu trả lời'); b.addEventListener('pointerdown', e => e.stopPropagation()); return b; })());
  const pad = h('div', { class: 'pad', id: 'pad' }, stepEl, qEl, helpEl, hintEl, reasonsEl, subEl);
  attachSwipe(pad);

  const mk = (cls, dir, label) => h('button', { class: 'act ' + cls, disabled: true, 'data-dir': dir, onclick: () => decide(dir) }, label);
  const bL = mk('l', 'left', '← ' + q.left.label), bU = mk('u', 'up', '↑ ' + q.up.label), bR = mk('r', 'right', q.right.label + ' →');
  const actions = h('div', { class: 'actions' }, bL, bU, bR);

  const chips = h('div', { class: 'chips' }, (c.followups || []).map(f => {
    const btns = f.options.map(o => {
      const b = h('button', { class: 'chip', onclick: () => {
        cur.fu[f.id] = cur.fu[f.id] === o.value ? undefined : o.value;
        btns.forEach(x => x.el.classList.toggle('on', cur.fu[f.id] === x.val));
      } }, o.label);
      return { el: b, val: o.value };
    });
    return h('div', { class: 'chiprow' }, h('span', { class: 'q' }, f.text), btns.map(x => x.el));
  }));
  const optional = (c.followups || []).length ? h('div', { class: 'optional' }, h('div', { class: 'muted otitle' }, 'Tùy chọn, có thể bỏ qua'), chips) : null;

  render(
    h('div', { class: 'topbar' },
      backBtn,
      h('button', { class: 'rptbtn', type: 'button', onclick: openReportSheet, 'aria-label': 'Báo lỗi video' }, '⚠ Báo lỗi video'),
      h('div', { class: 'count' }, `${s.answered + 1}/${c.session_size}`),
      h('div', { class: 'progress' }, h('i', { style: { width: (s.answered / c.session_size * 100) + '%' } }))),
    stage, pad, actions, optional);
  cur.showReasons = () => {
    reasonsEl.hidden = false; hintEl.hidden = true; helpEl.hidden = true; subEl.hidden = true;
    [bL, bU, bR].forEach(b => { b.disabled = true; });
    const f = reasonsEl.querySelector('.reason'); if (f) f.focus({ preventScroll: true });
  };
  cur.hideReasons = () => {
    reasonsEl.hidden = true; hintEl.hidden = false; subEl.hidden = false;
    if (isUnlocked()) [bL, bU, bR].forEach(b => { b.disabled = false; });
  };
  cur.showStep = i => {
    reasonsEl.hidden = true; subEl.hidden = false;
    const qi = qs[i];
    stepEl.textContent = `Câu ${i + 1}/${qs.length}`; qLabel.textContent = qi.text; hintEl.textContent = qi.hint || '';
    helpEl.textContent = qi.help || ''; helpEl.hidden = true; hintEl.hidden = false; helpBtn.setAttribute('aria-expanded', 'false'); helpBtn.style.display = qi.help ? '' : 'none';
    bL.textContent = '← ' + qi.left.label; bU.textContent = '↑ ' + qi.up.label; bR.textContent = qi.right.label + ' →';
    pad.classList.remove('step-in'); void pad.offsetWidth; pad.classList.add('step-in');
  };

  cur.timer = setInterval(() => {
    const w = player.watchedMs();
    const left = player.ended ? 0 : Math.max(0, needMs - w);
    bar.style.width = Math.min(100, w / needMs * 100) + '%';
    actions.style.setProperty('--p', Math.min(1, w / needMs).toFixed(3));
    if (cur && cur.awaitReason) return; // đang chọn lý do "Không rõ": giữ nguyên màn chọn
    if (left > 0) subEl.textContent = `Xem thêm ${Math.ceil(left / 1000)} giây để mở nút trả lời`;
    if (left <= 0) {
      subEl.textContent = 'Quẹt hoặc bấm một nút bên dưới';
      if (!cur.unlockedAt) cur.unlockedAt = performance.now();
      lock.classList.add('ok'); lock.replaceChildren(h('span', null, 'Đã mở nút trả lời'));
      actions.style.setProperty('--p', 1);
      root().querySelectorAll('.act').forEach(b => { b.disabled = false; });
    } else {
      lockTxt.textContent = ` Xem thêm ${Math.ceil(left / 1000)} giây`;
    }
  }, 150);
}

function isUnlocked() { return cur && (cur.player.watchedMs() >= cur.needMs || !!cur.player.ended); } // đã xem đủ 15 giây hoặc đã xem hết video

function attachSwipe(pad) {
  let x0 = 0, y0 = 0, dragging = false;
  const T = 90;
  const dirOf = (dx, dy) => (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > T ? (dx > 0 ? 'right' : 'left') : (dy < -T ? 'up' : null));
  pad.addEventListener('pointerdown', e => { dragging = true; x0 = e.clientX; y0 = e.clientY; pad.classList.add('drag'); pad.setPointerCapture(e.pointerId); });
  pad.addEventListener('pointermove', e => {
    if (!dragging) return;
    const dx = e.clientX - x0, dy = Math.min(0, e.clientY - y0);
    pad.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 25}deg)`;
    pad.classList.remove('hint-left', 'hint-right', 'hint-up');
    const d = dirOf(dx, e.clientY - y0); if (d) pad.classList.add('hint-' + d);
  });
  const end = e => {
    if (!dragging) return; dragging = false;
    pad.classList.remove('drag', 'hint-left', 'hint-right', 'hint-up');
    const d = dirOf(e.clientX - x0, e.clientY - y0);
    pad.style.transform = '';
    if (d) decide(d);
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', () => { dragging = false; pad.classList.remove('drag'); pad.style.transform = ''; });
}

function onKey(e) {
  if (!cur || !$('#pad')) return;
  if (cur.awaitReason) {
    const list = S.cfg.unsure_reasons || [], n = Number(e.key);
    if (n >= 1 && n <= list.length) { e.preventDefault(); pickReason(list[n - 1].id); }
    else if (e.key === 'Escape') { e.preventDefault(); cancelReason(); }
    return;
  }
  const m = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up' }[e.key];
  if (m) { e.preventDefault(); decide(m); }
}

function baseRow(extra) {
  const s = S.session, c = S.cfg;
  return Object.assign({
    study_id: c.study_id, config_version: c.config_version, session_id: s.id, rater_id: S.me.id,
    video_id: cur.v.id, platform: cur.v.platform || 'youtube', position: s.answered + 1, is_gold: !!cur.v.gold,
    created_at: new Date().toISOString(),
  }, extra);
}

function pickReason(id) {
  if (!cur || !cur.awaitReason) return;
  const dir = cur.awaitReason; cur.awaitReason = null; cur.hideReasons();
  decide(dir, id);
}
function cancelReason() {
  if (!cur || !cur.awaitReason) return;
  cur.awaitReason = null; cur.hideReasons();
}

function decide(dir, reason) {
  if (!cur || cur.busy || cur.awaitReason) return;
  const pad = $('#pad');
  if (!isUnlocked()) {
    const left = Math.ceil((cur.needMs - cur.player.watchedMs()) / 1000);
    toast(`Xem thêm ${left} giây nữa rồi mới quẹt được.`);
    if (pad) { pad.classList.remove('shake'); void pad.offsetWidth; pad.classList.add('shake'); }
    return;
  }
  const qs = S.cfg.questions, q = qs[cur.step], choice = q[dir];
  if (choice.value === 'unsure' && (S.cfg.unsure_reasons || []).length && !reason) { cur.awaitReason = dir; cur.showReasons(); return; }
  const now = performance.now();
  // swipe_ms: thời gian trả lời câu này (câu đầu tính từ lúc mở khóa, các câu sau tính từ câu trước)
  const from = cur.step === 0 ? cur.unlockedAt : cur.lastAt;
  cur.answers.push({ id: q.id, value: choice.value, reason: choice.value === 'unsure' ? (reason || null) : null, ms: from ? Math.round(now - from) : null });
  cur.lastAt = now;
  if (cur.step < qs.length - 1) {
    cur.step++;
    const pad0 = $('#pad');
    if (pad0) { pad0.classList.remove('go-left', 'go-right', 'go-up'); }
    cur.showStep(cur.step);
    return;
  }
  cur.busy = true;
  const meta = {
    watched_ms: Math.round(cur.player.watchedMs()), dwell_ms: Math.round(now - cur.shownAt),
    muted: cur.player.muted(), device: deviceInfo(),
  };
  const rows = cur.answers.map(a => baseRow({ question_id: a.id, value: a.value, unsure_reason: a.reason, swipe_ms: a.ms, ...meta }));
  for (const [fid, val] of Object.entries(cur.fu)) if (val !== undefined) rows.push(baseRow({ question_id: fid, value: val, unsure_reason: null, swipe_ms: null, ...meta }));
  S.store.addRatings(rows);
  if (!cur.v.gold) LS.push('swipe:seen', [cur.v.id]);
  const s = S.session; s.answered++; s.pos++; s.watchedTotal += meta.watched_ms; s.times.push(meta.dwell_ms);
  if (pad) pad.classList.add('go-' + dir);
  clearInterval(cur.timer); cur.player.destroy();
  setTimeout(screenPlay, 200);
}

// Mã lỗi trình phát cho biết chắc video không xem được (bị xóa, riêng tư, sai ID, chủ kênh chặn nhúng):
// YouTube 2/100/101/150, TikTok 1001 INVALID_VIDEO, file mp4 không tải được. Lỗi khác có thể chỉ tạm thời.
const BLOCKED_ERRORS = new Set(['yt_2', 'yt_100', 'yt_101', 'yt_150', 'tt_1001', 'file']);

function onVideoFail(reason) {
  if (!cur) return;
  if (BLOCKED_ERRORS.has(reason)) {
    reportAndReplace('da_xoa', true, reason, 'Video này không xem được (đã bị xóa hoặc bị chặn), đã đổi sang video khác.');
  } else {
    cur.softError = reason; // lỗi có thể tạm thời: để người chấm tự quyết định có báo lỗi không
    toast('Video đang gặp lỗi phát. Nếu không xem được, bấm “Báo lỗi video”.');
  }
}

// Video thay thế cho đúng vị trí hiện tại: lấy video dự phòng, hết dự phòng thì bốc video khác chưa có trong phiên
function nextReplacement() {
  const s = S.session;
  if (s.spares.length) return s.spares.shift();
  const used = new Set(s.queue.map(v => v.id));
  const reported = new Set(LS.get('swipe:reported', []));
  const seen = new Set(LS.get('swipe:seen', []));
  const pool = S.videos.filter(v => !v.gold && !used.has(v.id) && !reported.has(v.id));
  const fresh = pool.filter(v => !seen.has(v.id));
  const pick = (fresh.length ? fresh : pool);
  return pick.length ? pick[Math.floor(Math.random() * pick.length)] : null;
}

// Ghi báo lỗi (không ghi lượt chấm, bỏ câu trả lời dở của video này) rồi thay video khác ở đúng vị trí đó
function reportAndReplace(type, auto, errorCode, msg) {
  if (!cur || cur.reported) return;
  cur.reported = true;
  const s = S.session, c = S.cfg;
  S.store.addReport({
    study_id: c.study_id, config_version: c.config_version, session_id: s.id, rater_id: S.me.id,
    video_id: cur.v.id, platform: cur.v.platform || 'youtube', position: s.answered + 1,
    report_type: type, auto: !!auto, error_code: errorCode || cur.softError || null,
    watched_ms: Math.round(cur.player.watchedMs()), device: deviceInfo(), created_at: new Date().toISOString(),
  });
  LS.push('swipe:reported', [cur.v.id]);
  clearInterval(cur.timer); try { cur.player.destroy(); } catch {}
  const next = nextReplacement();
  s.queue.splice(s.pos, 1, ...(next ? [next] : []));
  cur = null;
  toast(msg || 'Đã ghi báo lỗi, đổi sang video khác.');
  screenPlay();
}

function openReportSheet() {
  if (!cur || cur.reported) return;
  const types = S.cfg.report_types || [{ id: 'khac', label: 'Video bị lỗi' }];
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'rpt-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rpt-title' },
    h('div', { class: 'rpt-sheet' },
      h('div', { class: 'rpt-title', id: 'rpt-title' }, 'Video bị lỗi gì?'),
      h('div', { class: 'rpt-sub' }, 'Video này sẽ được đổi sang video khác và không tính vào phần chấm của bạn.'),
      ...types.map(t => h('button', { class: 'rpt-opt', type: 'button', onclick: () => { close(); reportAndReplace(t.id, false, null); } }, t.label)),
      h('button', { class: 'rpt-cancel', type: 'button', onclick: close }, 'Hủy')));
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  document.body.append(wrap);
  const first = wrap.querySelector('.rpt-opt'); if (first) first.focus();
}

/* ---------- màn hình: kết thúc phiên ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));

function screenEnd() {
  cur = null;
  const s = S.session, c = S.cfg;
  const ms = Date.now() - s.startedAt;
  // một dòng tổng kết phiên: dwell_ms = tổng thời gian cả phiên, watched_ms = tổng thời gian video thực sự phát
  S.store.addRatings([{ study_id: c.study_id, config_version: c.config_version, session_id: s.id, rater_id: S.me.id,
    video_id: '_session', platform: null, question_id: '_session', value: 'done', position: s.answered, is_gold: false,
    watched_ms: Math.round(s.watchedTotal), dwell_ms: ms, swipe_ms: null, muted: null, device: deviceInfo(),
    created_at: new Date().toISOString() }]);
  LS.set('swipe:packs', LS.get('swipe:packs', 0) + 1);
  render(
    h('h1', null, `Bạn đã chấm xong ${s.answered} video`),
    h('div', { class: 'card' },
      h('p', null, `Cảm ơn bạn đã đánh giá ${s.answered} video.`),
      h('p', { class: 'muted' }, 'Bạn nhận được 1 pack thẻ mèo. Phần thưởng không phụ thuộc vào câu trả lời của bạn.')),
    h('button', { class: 'btn', onclick: screenPack }, 'Mở pack'));
}

/* ---------- thẻ và pack ---------- */
function imgUrl(card) {
  const b = S.cfg.backend || {};
  if (S.cfg.cards_source === 'storage' && b.supabase_url) { // ảnh trong Supabase Storage, bucket "cards"
    const p = card.image_path || (card.tier + '/' + card.file);
    return b.supabase_url.replace(/\/$/, '') + '/storage/v1/object/public/cards/' + p.split('/').map(encodeURIComponent).join('/');
  }
  return encodeURI(S.cfg.cards_base + card.tier + '/' + card.file);
}

// Rút thẻ: ngẫu nhiên đều, KHÔNG phụ thuộc câu trả lời.
// Mỗi luật đảm bảo {tiers, min}: nếu chưa đủ thì rút thêm trong các tier đó trước, phần còn lại rút đều.
function drawCards(k, extra = []) {
  const rules = [...extra, S.cfg.guarantee].filter(g => g && g.min);
  const pool = S.cards.slice(), out = [];
  const take = pred => { const idx = pool.map((c, i) => pred(c) ? i : -1).filter(i => i >= 0); if (!idx.length) return false; out.push(pool.splice(idx[randInt(idx.length)], 1)[0]); return true; };
  for (const g of rules) {
    const need = g.min - out.filter(c => g.tiers.includes(c.tier)).length;
    for (let i = 0; i < need && out.length < k; i++) take(c => g.tiers.includes(c.tier));
  }
  while (out.length < k && pool.length) out.push(pool.splice(randInt(pool.length), 1)[0]);
  // thứ tự lật: thường -> hiếm; thẻ có cutscene (Evil/Angel) luôn để cuối
  const cs = (S.cfg.cutscene || {}).tiers || [];
  const key = c => cs.includes(c.tier) ? 100 : S.cfg.tiers.length - S.cfg.tiers.findIndex(x => x.key === c.tier);
  return out.sort((a, b) => key(a) - key(b));
}

const isFirstPack = () => !LS.get('swipe:firstPackDone', false) && Object.keys(S.inv).length === 0;

function guaranteeText() {
  const g = S.cfg.guarantee, k = S.cfg.cards_per_pack;
  if (!g || !g.min) return `Mỗi pack có ${k} thẻ khác nhau.`;
  const names = g.tiers.map(t => (S.tiers[t] || {}).label || t).join(' hoặc ');
  const f = S.cfg.first_pack_guarantee;
  const first = f && f.min ? ` Pack đầu tiên của mỗi người có thêm ít nhất ${f.min} thẻ ${f.tiers.map(t => (S.tiers[t] || {}).label || t).join(' hoặc ')}.` : '';
  return `Mỗi pack có ${k} thẻ khác nhau, trong đó ít nhất ${g.min} thẻ ${names}.` + first;
}

function oddsTable() {
  const total = S.cards.length, cnt = {};
  S.cards.forEach(c => { cnt[c.tier] = (cnt[c.tier] || 0) + 1; });
  return h('details', null, h('summary', null, 'Tỉ lệ rơi'),
    h('p', { class: 'muted' }, guaranteeText() + ` Các thẻ còn lại rút ngẫu nhiên đều trên ${total} ảnh. Không phụ thuộc câu trả lời của bạn.`),
    h('table', { class: 'odds' }, S.cfg.tiers.filter(t => cnt[t.key]).map(t =>
      h('tr', null, h('td', { style: { color: t.color } }, t.label), h('td', null, `${cnt[t.key]} ảnh`), h('td', null, `${(cnt[t.key] / total * 100).toFixed(1)}%`)))));
}

function cardEl(cd, isNew, extra) {
  const t = S.tiers[cd.tier] || {};
  return h('div', { class: `pcard tier-${cd.tier} ${extra || ''}`, style: { '--tc': t.color || '#888' } },
    isNew ? h('span', { class: 'new' }, 'Mới') : null,
    h('img', { src: imgUrl(cd), alt: `Thẻ mèo ${cd.id}` }),
    h('div', { class: 'cap' }, h('b', null, t.label || cd.tier), h('span', null, `#${cd.id}`)),
    h('div', { class: 'shine' }));
}

function screenPack() {
  if (LS.get('swipe:packs', 0) < 1) { toast('Bạn chưa có pack nào.'); return screenIntro(); }
  let torn = false;
  const slash = h('i', { class: 'slash' });
  const zone = h('div', { class: 'tearzone' }, slash);
  const top = h('div', { class: 'pack-top' }, h('span', null, 'xé ở đây'));
  const body = h('div', { class: 'pack-body' },
    h('div', { class: 'pack-logo', 'aria-hidden': 'true' }), h('div', { class: 'pack-title' }, 'Thẻ mèo'), h('div', { class: 'pack-sub' }, `${S.cfg.cards_per_pack} thẻ, có ít nhất 1 thẻ Mythic`));
  const pk = h('div', { class: 'pack3d' }, top, body, zone);
  const flash = h('div', { class: 'flash' });
  render(
    h('h1', null, 'Pack thẻ mèo'),
    h('div', { class: 'packstage' }, pk,
      h('p', { class: 'muted tearhint' }, 'Vuốt ngang qua mép trên của pack để xé'),
      h('button', { class: 'btn small ghost', onclick: tear }, 'Hoặc chạm để mở'),
      h('div', { style: { width: '100%', marginTop: '8px' } }, oddsTable())),
    flash);

  let x0 = null;
  zone.addEventListener('pointerdown', e => { if (torn) return; x0 = e.clientX - zone.getBoundingClientRect().left; zone.setPointerCapture(e.pointerId); });
  zone.addEventListener('pointermove', e => {
    if (x0 == null || torn) return;
    const r = zone.getBoundingClientRect(), x = e.clientX - r.left;
    slash.style.left = Math.min(x0, x) + 'px'; slash.style.width = Math.abs(x - x0) + 'px';
    if (Math.abs(x - x0) > r.width * 0.6) { x0 = null; tear(); }
  });
  const reset = () => { x0 = null; slash.style.width = '0'; };
  zone.addEventListener('pointerup', reset); zone.addEventListener('pointercancel', reset);

  async function tear() {
    if (torn) return; torn = true;
    pk.classList.add('torn'); flash.classList.add('go');
    await sleep(700);
    reveal();
  }

  function reveal() {
    LS.set('swipe:packs', LS.get('swipe:packs', 0) - 1);
    const first = isFirstPack();
    const drawn = drawCards(S.cfg.cards_per_pack, first ? [S.cfg.first_pack_guarantee] : []), packId = uuid();
    LS.set('swipe:firstPackDone', true);
    const fresh = drawn.map(cd => !S.inv[cd.id]);
    drawn.forEach(cd => { S.inv[cd.id] = (S.inv[cd.id] || 0) + 1; });
    LS.set('swipe:inv', S.inv);
    S.store.addInventory(drawn.map(cd => ({ participant_id: S.me.id, card_id: cd.id, pack_id: packId, study_id: S.cfg.study_id })));

    let i = 0, busy = false;
    const counter = h('div', { class: 'muted', style: { textAlign: 'center' } });
    const slot = h('div', { class: 'revealslot' });
    render(h('h1', null, 'Pack thẻ mèo'), counter, slot, h('p', { class: 'muted', style: { textAlign: 'center' } }, 'Chạm để xem thẻ tiếp'));
    async function show() {
      if (i >= drawn.length) return summary();
      counter.textContent = `${i + 1}/${drawn.length}`;
      const el = cardEl(drawn[i], fresh[i], 'enter');
      await Promise.race([$('img', el).decode().catch(() => {}), sleep(1500)]);
      if (((S.cfg.cutscene || {}).tiers || []).includes(drawn[i].tier)) {
        busy = true; slot.replaceChildren(); await cutscene(drawn[i]); busy = false;
      }
      slot.replaceChildren(el);
    }
    slot.addEventListener('click', async () => {
      const el = $('.pcard', slot);
      if (!el || busy) return; busy = true;
      el.classList.add('leave'); await sleep(260);
      i++; busy = false; show();
    });
    show();

    function summary() {
      const left = LS.get('swipe:packs', 0);
      render(
        h('h1', null, 'Bạn nhận được'),
        h('div', { class: 'hand' }, drawn.map((cd, k) => cardEl(cd, fresh[k], 'mini'))),
        h('div', { style: { width: '100%', marginTop: '14px' } },
          left > 0 ? h('button', { class: 'btn', onclick: screenPack }, `Mở pack tiếp (${left})`) : null,
          h('button', { class: 'btn ghost', style: { marginTop: '8px' }, onclick: screenCollection }, 'Xem bộ sưu tập'),
          h('button', { class: 'btn ghost', style: { marginTop: '8px' }, onclick: startSession }, `Chơi thêm ${S.cfg.session_size} video`)));
    }
  }
}

/* ---------- cutscene khi rơi thẻ Evil / Angel ----------
   Dựng theo nhịp video tham khảo (game RNG trên Roblox), tính theo % của cutscene.seconds:
   0–50%   "quay số": tỉ lệ "1 trên N" tăng dần; mỗi nấc nháy một thẻ mờ của tier tương ứng
           (Common -> Uncommon -> ... -> Legendary), nền chớp màu tier, hạt bay nhiều dần
   50–72%  tối hẳn, một chấm sáng có vòng tròn phình ra từng nhịp
   72–76%  vòng tròn ép lại thành một khe sáng dọc, rồi chớp trắng toàn màn
   76–100% lộ thẻ: tia sáng, giấy vụn, chữ "Cực hiếm", tên tier gõ từng chữ, tỉ lệ chính xác
   Nút "Bỏ qua" hiện sau 3 giây. Máy bật giảm chuyển động: chỉ chớp và lộ thẻ (2,5 giây). */
function cutscene(cd) {
  const cfg = S.cfg.cutscene || {};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const total = (reduced ? 2.5 : (cfg.seconds || 14)) * 1000;
  const T = p => total * p;
  const t = S.tiers[cd.tier] || { label: cd.tier, color: '#fff' };
  const N = S.cards.length;
  const oneInOf = key => N / Math.max(1, S.cards.filter(c => c.tier === key).length);
  // Tỉ lệ HIỂN THỊ trong cutscene: nếu config có cutscene.display_odds thì "bốc phét" một số ngẫu nhiên trong khoảng đó
  // (chỉ để vui). Bảng "Tỉ lệ rơi" vẫn hiện tỉ lệ thật.
  const fake = cfg.display_odds;
  const exact = fake && fake.max ? Math.floor(fake.min + Math.random() * (fake.max - fake.min)) : oneInOf(cd.tier);
  const cs = (cfg.tiers || []);
  // các tier thường, xếp từ dễ đến hiếm, để "quay số" đi qua
  const ladder = S.cfg.tiers.map(x => x.key).filter(k => !cs.includes(k) && S.cards.some(c => c.tier === k))
    .map(k => ({ k, n: oneInOf(k) })).sort((x, y) => x.n - y.n);
  const fmtN = n => n < 10 ? n.toLocaleString('en-US', { maximumFractionDigits: 1 }) : Math.round(n).toLocaleString('en-US'); // 2,998,203,813,756
  const SUF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
  const fmtShort = n => { if (n < 1000) return fmtN(n); const e = Math.min(SUF.length - 1, Math.floor(Math.log10(n) / 3)); return (n / 1000 ** e).toFixed(2).replace(/\.?0+$/, '') + SUF[e]; };

  const odds = h('div', { class: 'cs-odds' });
  const ghost = h('div', { class: 'cs-ghost' });
  const tint = h('div', { class: 'cs-tint' });
  const motes = h('div', { class: 'cs-motes' });
  const ring = h('div', { class: 'cs-ring' }, h('i'));
  const confetti = h('div', { class: 'cs-confetti' });
  const name = h('div', { class: 'cs-name' });
  const reveal = h('div', { class: 'cs-reveal' },
    h('div', { class: 'cs-rays' }), confetti,
    cardEl(cd, false, 'cs-card'),
    h('div', { class: 'cs-label' }, 'Cực hiếm'), name,
    h('div', { class: 'cs-exact' }, `1 in ${fmtN(exact)}`));
  const skip = h('button', { class: 'cs-skip' }, 'Bỏ qua');
  const el = h('div', { class: `cs cs-${cd.tier}`, style: { '--tc': t.color }, role: 'dialog', 'aria-label': `Bạn rút được thẻ ${t.label}` },
    h('div', { class: 'cs-veil' }), tint, motes, h('div', { class: 'cs-roll' }, ghost, odds), ring, h('div', { class: 'cs-white' }), reveal, skip);
  document.body.append(el);
  const snd = sound(cd.tier, total);
  const timers = [];
  const at = (ms, fn) => timers.push(setTimeout(fn, ms));
  const addMote = () => motes.append(h('i', { style: { '--x': (Math.random() * 100) + '%', '--d': (Math.random() * -3) + 's', '--s': (3 + Math.random() * 7) + 'px', '--dur': (2.2 + Math.random() * 2) + 's' } }));

  // 1) quay số
  if (!reduced) {
    el.classList.add('rolling');
    // Dãy số: bắt đầu từ 2, mỗi nấc nhân ngẫu nhiên khoảng x2 (x1,6 đến x2,5), dừng ngay trước con số cuối
    const seq = [2];
    while (seq[seq.length - 1] * 2.5 < exact) seq.push(Math.floor(seq[seq.length - 1] * (1.6 + Math.random() * 0.9)) + 1);
    const n = seq.length;
    // Nhịp nhanh dần: khoảng cách giữa 2 nấc giảm theo cấp số nhân, nấc cuối nhanh gấp ~12 lần nấc đầu
    const W = T(0.46), r = Math.pow(1 / 12, 1 / Math.max(1, n - 1)), a0 = W * (1 - r) / (1 - Math.pow(r, n));
    // Màu theo độ hiếm: đi từ tier thường nhất đến Legendary, 12% cuối chuyển sang màu của chính thẻ (Evil/Angel)
    const tierAt = p => (p > 0.88 ? { k: cd.tier } : ladder[Math.min(ladder.length - 1, Math.floor(p / 0.88 * ladder.length))]);
    let when = T(0.02);
    seq.forEach((v, i) => {
      at(when, () => {
        const p = Math.log(v) / Math.log(exact);
        const rung = tierAt(p);
        const pool = S.cards.filter(c => c.tier === rung.k);
        const pick = pool[randInt(pool.length)];
        const rc = (S.tiers[rung.k] || {}).color || '#fff';
        odds.textContent = `1 in ${fmtN(v)}`; // số đầy đủ, không viết tắt
        el.style.setProperty('--rc', rc); // màu nền + viền + chữ theo tier của nấc này
        ghost.replaceChildren(h('img', { src: imgUrl(pick), alt: '' }));
        ghost.classList.remove('pop'); void ghost.offsetWidth; ghost.classList.add('pop');
        tint.classList.remove('blink'); void tint.offsetWidth; tint.classList.add('blink');
        if (i % 2 === 0) addMote();
        snd.tick(i / n);
      });
      when += a0 * Math.pow(r, i);
    });
    // 2) tối hẳn + chấm sáng có vòng phình
    at(T(0.50), () => { el.classList.remove('rolling'); el.classList.add('dark'); snd.rise(T(0.22)); });
    // 3) khe sáng + chớp trắng
    at(T(0.72), () => el.classList.add('slit'));
    at(T(0.75), () => { el.classList.add('white'); snd.hit(); });
  } else {
    el.classList.add('white'); snd.hit();
  }
  // 4) lộ thẻ
  const revealAt = reduced ? 150 : T(0.76);
  at(revealAt, () => {
    el.classList.add('show');
    for (let i = 0; i < 36; i++) {
      const ang = Math.random() * Math.PI * 2, dist = 120 + Math.random() * 260;
      confetti.append(h('i', { style: { '--tx': Math.cos(ang) * dist + 'px', '--ty': Math.sin(ang) * dist + 'px', '--r': (Math.random() * 720 - 360) + 'deg',
        '--cc': i % 3 ? t.color : '#fff', '--dl': (Math.random() * 0.15) + 's' } }));
    }
    // gõ tên tier từng chữ (độ trễ tính từ lúc lộ thẻ)
    [...t.label].forEach((ch, i) => at(250 + i * 110, () => { name.textContent += ch; }));
    at(250 + t.label.length * 110, () => { name.textContent += '!!'; name.classList.add('done'); });
  });
  at(Math.min(3000, total * 0.5), () => skip.classList.add('on'));

  return new Promise(res => {
    const end = () => { timers.forEach(clearTimeout); snd.stop(); el.classList.add('out'); setTimeout(() => { el.remove(); res(); }, 350); };
    const done = setTimeout(end, total);
    skip.addEventListener('click', () => { clearTimeout(done); end(); }, { once: true });
  });
}

// Âm thanh tổng hợp bằng Web Audio (không cần file nhạc):
// tick = tiếng "tách" cao dần mỗi nấc quay số; rise = tiếng ù tăng dần lúc tối; hit = tiếng nổ + hợp âm khi chớp trắng.
function sound(tier, total) {
  const none = { tick() {}, rise() {}, hit() {}, stop() {} };
  if (!(S.cfg.cutscene || {}).sound) return none;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const out = ac.createGain(); out.gain.value = 0.2; out.connect(ac.destination);
    const evil = tier === 'evil';
    const tone = (type, f0, f1, t0, dur, vol) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f0, t0); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(out); o.start(t0); o.stop(t0 + dur + 0.05);
    };
    return {
      tick(p) { tone('square', 500 + p * 900, 0, ac.currentTime, 0.06, 0.25); },
      rise(ms) { const d = ms / 1000; tone(evil ? 'sawtooth' : 'triangle', evil ? 40 : 180, evil ? 160 : 900, ac.currentTime, d, 0.5); },
      hit() {
        const n = ac.currentTime, len = ac.sampleRate * 0.6, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
        const src = ac.createBufferSource(), g = ac.createGain(); g.gain.value = 0.6; src.buffer = buf; src.connect(g).connect(out); src.start(n);
        (evil ? [55, 82.4, 110, 116.5] : [523.3, 659.3, 784, 1046.5]).forEach(f => tone(evil ? 'square' : 'sine', f, 0, n, total / 1000 * 0.24, 0.3));
      },
      stop() { out.gain.setTargetAtTime(0, ac.currentTime, 0.05); setTimeout(() => ac.close(), 400); },
    };
  } catch { return none; }
}

/* ---------- màn hình: bộ sưu tập ---------- */
function screenCollection() {
  const cc = S.cfg.collection || {};
  const byTier = {};
  S.cards.forEach(c => { (byTier[c.tier] = byTier[c.tier] || []).push(c); });
  Object.values(byTier).forEach(a => a.sort((x, y) => x.id - y.id));
  const split = (cc.top_split || []).filter(k => byTier[k]);
  const showAll = new Set(cc.show_all || []);
  const owned = S.cards.filter(c => S.inv[c.id]);
  // bộ lọc tier: rỗng = xem tất cả. Có thể mở sẵn bằng ?tiers=evil,legendary
  if (!S.colTiers) S.colTiers = new Set((new URLSearchParams(location.search).get('tiers') || '').split(',').filter(k => byTier[k]));
  const pick = S.colTiers, adminAll = !!(S.admin && S.colAll);
  const visible = k => !pick.size || pick.has(k);
  const toggle = k => { if (k === null) pick.clear(); else pick.has(k) ? pick.delete(k) : pick.add(k); screenCollection(); };
  const filterBar = h('div', { class: 'filters', role: 'group', 'aria-label': 'Lọc theo tier' },
    h('button', { class: 'chip' + (pick.size ? '' : ' on'), 'aria-pressed': String(!pick.size), onclick: () => toggle(null) }, 'Tất cả'),
    S.cfg.tiers.filter(t => byTier[t.key]).map(t => h('button', { class: 'chip tchip' + (pick.has(t.key) ? ' on' : ''), style: { '--tc': t.color },
      'aria-pressed': String(pick.has(t.key)), onclick: () => toggle(t.key) }, t.label)));
  const adminBox = S.admin ? h('label', { class: 'check small' },
    h('input', { type: 'checkbox', checked: adminAll, onchange: e => { S.colAll = e.target.checked; screenCollection(); } }),
    h('span', null, 'Admin: hiện cả thẻ chưa có')) : null;

  const ownedCell = cd => h('div', { class: 'cell' },
    h('img', { src: imgUrl(cd), alt: `Thẻ ${cd.id}`, loading: 'lazy' }),
    S.inv[cd.id] > 1 ? h('span', { class: 'x' }, '×' + S.inv[cd.id]) : null);
  const unknownCell = () => h('div', { class: 'cell unknown' }, '?');

  function section(key) {
    const t = S.tiers[key] || { label: key, color: '#888' };
    const all = byTier[key] || [], own = all.filter(c => S.inv[c.id]);
    const cells = adminAll ? all.map(cd => ownedCell(cd))
      : showAll.has(key) ? all.map(cd => (S.inv[cd.id] ? ownedCell(cd) : unknownCell())) : own.map(ownedCell);
    return h('div', { class: 'tier-block', 'data-tier': key, style: { '--tc': t.color } },
      h('h3', null, h('b', null, t.label), h('span', { class: 'muted' }, `${own.length}/${all.length}`)),
      cells.length ? h('div', { class: 'grid' }, cells) : h('p', { class: 'muted' }, 'Chưa có thẻ nào.'));
  }

  const codeBox = S.me ? h('div', { class: 'card' },
    h('div', { class: 'muted' }, 'Mã khôi phục (lưu lại để mở bộ sưu tập trên máy khác)'),
    h('div', { class: 'code' }, fmtCode(S.me.code)),
    h('button', { class: 'btn small ghost', style: { marginTop: '8px' }, onclick: () => { navigator.clipboard && navigator.clipboard.writeText(fmtCode(S.me.code)); toast('Đã chép mã.'); } }, 'Chép mã')) : null;
  const splitOn = split.length > 1 && split.every(visible); // chỉ chia đôi khi cả 2 tier đều đang được chọn
  const rest = S.cfg.tiers.map(t => t.key).filter(k => byTier[k] && visible(k) && !(splitOn && split.includes(k)));
  // giữ thứ tự: tier của hàng chia đôi bị tách lẻ thì đứng đầu
  rest.sort((a, b) => (split.includes(b) - split.includes(a)));
  render(
    h('div', { class: 'row' }, h('h1', null, 'Bộ sưu tập'), h('div', { class: 'spacer' }), h('button', { class: 'btn small ghost', onclick: screenIntro }, 'Quay lại')),
    h('p', { class: 'muted' }, `Đã có ${owned.length}/${S.cards.length} ảnh khác nhau`),
    codeBox, filterBar, adminBox,
    splitOn ? h('div', { class: 'split' }, split.map(section)) : null,
    ...rest.map(section));
}

/* ---------- chế độ debug (?debug=1, cần mã) ----------
   Đây là trang tĩnh: mã chỉ để người lạ không mở được bảng debug, KHÔNG phải bảo mật thật.
   Dữ liệu thật được bảo vệ ở Supabase (RLS chỉ cho thêm dòng, không cho đọc). */
async function sha256hex(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function unlockDebug() {
  const want = S.cfg.debug && S.cfg.debug.pass_sha256;
  if (!want || !(window.crypto && crypto.subtle)) return false;
  // Mã chỉ được nhớ trong tab đang mở (sessionStorage) và tối đa 2 giờ.
  // Đóng tab, mở tab mới hoặc dán link vào tab khác đều phải nhập lại mã.
  try { localStorage.removeItem('debug_ok'); } catch {} // bỏ cách nhớ vĩnh viễn của bản cũ
  const rawGet = () => { try { const v = JSON.parse(sessionStorage.getItem('debug_ok') || 'null'); return v && v.h === want && Date.now() - v.t < 2 * 3600e3 ? v.h : null; } catch { return null; } };
  if (rawGet() === want) return true;
  return new Promise(res => {
    const inp = h('input', { type: 'password', placeholder: 'Mã debug', autocomplete: 'current-password' });
    const msg = h('p', { class: 'dbg-msg' }, '');
    const close = ok => { ov.remove(); res(ok); };
    const go = async () => {
      if (await sha256hex(S.cfg.study_id + ':' + inp.value) === want) { try { sessionStorage.setItem('debug_ok', JSON.stringify({ h: want, t: Date.now() })); } catch {} close(true); }
      else { msg.textContent = 'Sai mã.'; inp.select(); }
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') close(false); });
    const ov = h('div', { class: 'dbg-lock' }, h('div', { class: 'dbg-sheet' },
      h('p', { class: 'dbg-kick' }, 'Chế độ debug'),
      h('h2', null, 'Nhập mã để tiếp tục'),
      inp, msg,
      h('div', { class: 'dbg-actions' }, h('button', { class: 'dbg-go', onclick: go }, 'Mở'), h('button', { class: 'dbg-skip', onclick: () => close(false) }, 'Bỏ qua'))));
    document.body.append(ov); inp.focus();
  });
}
// Thử phát một video bất kỳ (YouTube / TikTok / mp4) và xem nhật ký trạng thái
function openVideoTester() {
  const logEl = h('div', { class: 'dbg-log' });
  const log = (t, cls) => logEl.prepend(h('div', { class: cls || '' }, new Date().toLocaleTimeString() + '  ' + t));
  const stage = h('div', { class: 'stage' });
  const inp = h('input', { type: 'text', value: 'https://www.tiktok.com/@scout2015/video/6718335390845095173', style: { width: '100%' } });
  const stat = h('div', { class: 'dbg-stat' }, 'Dán link rồi bấm Phát.');
  let p = null, poll = null;
  const onMsg = e => { if (e.origin === 'https://www.tiktok.com') { const d = typeof e.data === 'string' ? e.data : JSON.stringify(e.data); if (!/onCurrentTime/.test(d)) log('TikTok: ' + d.slice(0, 160)); } };
  window.addEventListener('message', onMsg);
  const stop = () => { clearInterval(poll); if (p) p.destroy(); p = null; stage.querySelectorAll('.tapplay').forEach(x => x.remove()); };
  const play = () => {
    stop();
    const v = normVideo({ id: inp.value.trim(), duration_s: null });
    if (!['youtube', 'tiktok', 'file'].includes(v.platform)) return log('Không nhận ra link (cần YouTube, TikTok hoặc file .mp4)', 'bad');
    log(`Tải ${v.platform}: ${v.id}`);
    p = makePlayer(v);
    p.onFail = r => log('LỖI: ' + r, 'bad');
    p.onNeedTap = need => { if (need && !stage.querySelector('.tapplay')) stage.append(h('button', { class: 'tapplay', onclick: e => { p.tap(); e.target.remove(); } }, '▶ Chạm để phát')); log('Cần chạm để phát: ' + need); };
    p.onMuteChange = m => log('Tắt tiếng: ' + m);
    p.mount(stage);
    let was = null;
    poll = setInterval(() => { if (!p) return; if (p.playing !== was) { was = p.playing; log(p.playing ? 'Đang phát' : 'Không phát', p.playing ? 'ok' : ''); } stat.textContent = `đã xem ${(p.watchedMs() / 1000).toFixed(1)} s · tắt tiếng: ${p.muted()}`; }, 300);
  };
  const ov = h('div', { class: 'dbg-lock' }, h('div', { class: 'dbg-sheet dbg-tester' },
    h('p', { class: 'dbg-kick' }, 'Kiểm tra'),
    h('h2', null, 'Thử một video'),
    h('div', { class: 'dbg-row' }, inp, h('button', { class: 'dbg-go', onclick: play }, 'Phát'),
      h('button', { class: 'dbg-skip', onclick: () => { stop(); window.removeEventListener('message', onMsg); ov.remove(); } }, 'Đóng')),
    stat, h('div', { class: 'dbg-split' }, stage, logEl)));
  document.body.append(ov);
}

/* ---------- bảng quản trị (chỉ khi đã mở chế độ debug) ---------- */
function toCSV(rows) {
  if (!rows.length) return '';
  const cols = [...rows.reduce((s, r) => { Object.keys(r).forEach(k => s.add(k)); return s; }, new Set())];
  const esc = v => { if (v == null) return ''; const t = typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
}
function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name });
  document.body.append(a); a.click(); a.remove();
}
function renderAdmin() {
  const n = () => LS.get('swipe:ratings', []).length;
  const ver = ((document.querySelector('script[src*="app.js"]') || {}).src || '').split('?v=')[1] || '-';
  const go = url => () => { location.href = url; };
  const item = (label, onclick, note) => h('button', { class: 'dbg-item', onclick }, h('span', null, label), note ? h('em', null, note) : null);
  const group = (title, ...items) => h('section', { class: 'dbg-group' }, h('h3', null, title), items.filter(Boolean));
  const kv = (k, v) => h('div', { class: 'dbg-kv' }, h('span', null, k), h('b', null, v));
  const box = h('aside', { class: 'admin closed', 'aria-label': 'Bảng debug' },
    h('button', { class: 'gear', onclick: () => box.classList.toggle('closed'), 'aria-expanded': 'false' }, h('i'), 'Debug'),
    h('div', { class: 'dbg-panel' },
      h('header', { class: 'dbg-top' },
        h('p', { class: 'dbg-kick' }, 'Chế độ debug'),
        h('h2', null, S.cfg.study_id),
        h('button', { class: 'dbg-x', 'aria-label': 'Đóng', onclick: () => box.classList.add('closed') }, '×')),
      h('div', { class: 'dbg-info' },
        kv('Lưu dữ liệu', S.store.name === 'supabase' ? 'Supabase' : 'Trên trình duyệt'),
        kv('Video', `${S.videosFrom || 'videos.json'}, ${S.videos.length}`),
        kv('Thẻ', `${S.cardsFrom || 'cards.json'}, ${S.cards.length}`),
        kv('Phiên bản', ver)),
      group('Kiểm tra',
        item('Thử một video', openVideoTester, 'YouTube, TikTok, mp4'),
        item('Phiên nhanh', go('./?debug=1&min=3'), '3 giây mỗi video')),
      group('Demo',
        item('Mở pack thử', go('demo.html?do=pack')),
        item('Mở pack đầu tiên', go('demo.html?do=first')),
        item('Cutscene Evil', go('demo.html?do=evil')),
        item('Cutscene Angel', go('demo.html?do=angel')),
        item('Chơi thử ba video', go('demo.html?do=play')),
        item('Trang demo đầy đủ', go('demo.html')),
        window.DEMO ? item('Về trang khảo sát', go('./?debug=1')) : null),
      group('Dữ liệu trên trình duyệt này',
        item('Tải ratings.csv', () => download('ratings.csv', toCSV(LS.get('swipe:ratings', []))), `${n()} dòng`),
        item('Tải inventory.csv', () => download('inventory.csv', toCSV(LS.get('swipe:inventory', [])))),
        item('Thống kê thời gian', async () => {
          const st = await S.store.videoStats(S.cfg.study_id);
          const w = LS.get('swipe:ratings', []).filter(r => r.question_id === S.cfg.swipe.id && r.watched_ms);
          const avgW = w.length ? Math.round(w.reduce((a, r) => a + r.watched_ms, 0) / w.length / 1000) : 0;
          toast(`${st.n} lượt chấm, trung bình ${st.n ? fmtSec(st.avg_ms) : '-'} mỗi video, video phát trung bình ${avgW} giây`, 5000);
        }),
        item('Xóa dữ liệu trên trình duyệt', () => { if (confirm('Xóa toàn bộ dữ liệu trên trình duyệt này?')) { localStorage.clear(); location.reload(); } })),
      h('button', { class: 'dbg-exit', onclick: () => { try { sessionStorage.removeItem('debug_ok'); localStorage.removeItem('debug_ok'); } catch {} location.href = './'; } }, 'Thoát debug')));
  box.querySelector('.gear').addEventListener('click', e => e.currentTarget.setAttribute('aria-expanded', String(!box.classList.contains('closed'))));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') box.classList.add('closed'); });
  document.body.append(box);
}

boot();
