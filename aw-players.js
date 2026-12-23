/* ═══════════════════════════════════════════════════════════════════════════
   ALEF WARS · PLAYERS & SCORE BOARDS — shared by every game on alefwars.com
   ───────────────────────────────────────────────────────────────────────────
   • Players live on this device (localStorage). Every game is on alefwars.com,
     so the player picked on the landing page is already picked in every game.
   • Scores go to the Alef Wars score sheet (Google Apps Script), one tab per
     game. A game only sends once the sheet answers for that game; until then
     its scores stay on this device, so nothing lands on the wrong board.

   AW.player()                      → { id, name } or null
   AW.chip({ top, left, right })    → the 👤 player button at the top of a game
   AW.openPlayers()                 → the "who's playing?" picker
   AW.choose(name)                  → pick (or add) a player by name
   AW.onChange(fn)                  → fn(player) whenever the player changes
   AW.post(game, entry)             → entry { score, level, detail, run }; adds name + date
   AW.board(game, { title, me })    → the game's top-10 board
   AW.newRun()                      → a fresh id for one game / session
   AW.track(game, get)              → the PLAY LOG: every play goes in the sheet's "Play Log" tab, high score or not.
                                      get() → { on, id, score, level, detail }: on = playing right now (not on a menu),
                                      id = anything that is new for each play (a run id, or that round's own object)
   ═══════════════════════════════════════════════════════════════════════════ */
// ── iPhone / iPad sound: every game starts in normal sound, and closes its microphone when you leave it ──
// (Safari can carry the muffled microphone sound from one page of the site into the next.)
(function () {
  if (window.AW) return;
  var s = navigator.audioSession, SR = window.SpeechRecognition || window.webkitSpeechRecognition, open = [];
  var touch = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!touch) return;
  function mode(t) { try { if (s) s.type = t; } catch (e) {} }
  function micComing() { try { if (s && s.type === 'playback') s.type = 'auto'; } catch (e) {} }   // 'playback' doesn't allow a mic
  function forget(r) { var i = open.indexOf(r); if (i >= 0) open.splice(i, 1); }
  try {
    var start = SR.prototype.start;
    SR.prototype.start = function () {
      var r = this; micComing();
      if (!r._awSeen) { r._awSeen = true; r.addEventListener('end', function () { forget(r); }); }
      var out = start.apply(r, arguments);
      if (open.indexOf(r) < 0) open.push(r);
      return out;
    };
  } catch (e) {}
  try {
    var md = navigator.mediaDevices, gum = md.getUserMedia;
    md.getUserMedia = function () { micComing(); return gum.apply(md, arguments); };
  } catch (e) {}
  // The reset: ask for normal sound afresh, and play a moment of silence through a plain player. The second part is what
  // moves older iPads (whose Safari has no sound-mode setting) out of microphone sound; it only works inside a tap.
  var quiet = null, needTap = true;
  function micShut() { open.slice().forEach(function (r) { try { r.abort(); } catch (e) {} }); open = []; mode('playback'); }
  function fresh() { if (open.length) return; mode('auto'); mode('playback'); needTap = true; }
  function onTap() {
    if (!needTap || open.length) return; needTap = false;
    mode('auto'); mode('playback');
    try { quiet = quiet || new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=');
      var p = quiet.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
  }
  fresh();
  document.addEventListener('touchend', onTap, true);
  // leaving for another game: shut the mic at the tap itself, so the iPad has let go of it before the next game opens
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null, h = a ? a.getAttribute('href') : '';
    if (a && h && h.charAt(0) !== '#' && a.target !== '_blank') micShut();
  }, true);
  window.addEventListener('pagehide', micShut);
  window.addEventListener('pageshow', function (e) { if (e.persisted) fresh(); });
})();

(function () {
  if (window.AW) return;
  var SCORES_URL = 'https://script.google.com/macros/s/AKfycbwMf07C7R6l7zRaIigFu2_54hbTFsUYaZYU90xUivcUjSKZoqeF-lGPcnZZZ0Q0OyEycQ/exec';
  var KEY = 'alefwars-players';
  var GAMES = {
    alefwars:   { name: 'Alef Wars',      icon: '⚔️' },
    alefwarp:   { name: 'Alef Warp',      icon: '🚀' },
    chanukah:   { name: 'Chanukah Warp',  icon: '🕎' },
    betbuilder: { name: 'Bet Builder',    icon: '🏗️' },
    vocabdrive: { name: 'Dalet Driver',   icon: '🚙' }
  };

  function load(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // same rule as the score sheet: letters (English / Hebrew), spaces, - and ' · first name, 12 letters at most
  function cleanName(n) { return String(n || '').replace(/[^A-Za-zא-ת \-']/g, '').replace(/\s+/g, ' ').replace(/^[^A-Za-zא-ת]+/, '').trim().slice(0, 12); }
  function newId() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function today() { return new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }

  // ── players ──
  var P = load(KEY, null);
  if (!P || !P.list) {
    P = { list: [], cur: null };
    // bring in the names the games already knew on this device
    var known = [load('alefwars-hs-name', ''), load('vocabdrive-hs-name', '')];
    try { (load('betbinyan-players', { list: [] }).list || []).forEach(function (p) { known.push(p.name); }); } catch (e) {}
    known.forEach(function (n) { n = cleanName(n); if (n && !findByName(n)) P.list.push({ id: newId(), name: n }); });
    if (P.list.length === 1) P.cur = P.list[0].id;
    save(KEY, P);
  }
  function findByName(n) { n = cleanName(n).toLowerCase(); for (var i = 0; i < P.list.length; i++) if (P.list[i].name.toLowerCase() === n) return P.list[i]; return null; }
  function player() { for (var i = 0; i < P.list.length; i++) if (P.list[i].id === P.cur) return P.list[i]; return null; }
  var listeners = [];
  function changed() { save(KEY, P); paintChips(); var p = player(); listeners.forEach(function (f) { try { f(p); } catch (e) {} }); }
  function choose(name) {
    var n = cleanName(name); if (!n) return null;
    var p = findByName(n); if (!p) { p = { id: newId(), name: n }; P.list.push(p); }
    if (P.cur !== p.id) { P.cur = p.id; changed(); } else save(KEY, P);
    return p;
  }
  function pick(id) { if (P.cur === id) return; P.cur = id; changed(); }
  function remove(id) { P.list = P.list.filter(function (p) { return p.id !== id; }); if (P.cur === id) P.cur = null; changed(); }
  // another tab (or the landing page in another window) picked someone else
  window.addEventListener('storage', function (e) { if (e.key === KEY) { P = load(KEY, P) || P; paintChips(); var p = player(); listeners.forEach(function (f) { try { f(p); } catch (x) {} }); } });

  // ── styles ──
  var css = ''
    + '.aw-chip{position:fixed;z-index:9000;display:flex;align-items:center;gap:6px;max-width:46vw;font-family:"Press Start 2P",monospace;font-size:clamp(8px,2.1vw,11px);letter-spacing:.5px;color:#fdf0d0;background:rgba(13,13,46,.9);border:2px solid #3de89a;border-radius:18px;padding:7px 12px;cursor:pointer;box-shadow:0 0 12px rgba(61,232,154,.3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
    + '.aw-chip.none{border-color:#f5c842;color:#f5c842;animation:awPulse 1.6s ease-in-out infinite}'
    + '.aw-chip.inline{position:static}'
    + '.aw-bar{position:fixed;z-index:9000;top:max(10px, env(safe-area-inset-top, 0px));left:max(10px, env(safe-area-inset-left, 0px));display:flex;gap:8px;align-items:center;max-width:calc(100vw - 150px)}'
    + '.aw-bar .aw-chip{min-width:0;flex:0 1 auto}'
    + '.aw-home{flex:0 0 auto;font-family:"Press Start 2P",monospace;font-size:clamp(8px,2.1vw,11px);letter-spacing:.5px;color:#4ad8ff;background:rgba(13,13,46,.9);border:2px solid #4ad8ff;border-radius:18px;padding:7px 12px;text-decoration:none;white-space:nowrap;box-shadow:0 0 12px rgba(74,216,255,.25)}'
    + '.aw-home:hover,.aw-hs:hover{filter:brightness(1.25)}'
    + '@media (max-width:460px){.aw-home .w{display:none}.aw-hs .w{display:none}}'
    + '.aw-hs{position:fixed;z-index:9000;font-family:"Press Start 2P",monospace;font-size:clamp(8px,2.1vw,11px);letter-spacing:.5px;color:#f5c842;background:rgba(13,13,46,.9);border:2px solid #f5c842;border-radius:18px;padding:7px 12px;cursor:pointer;box-shadow:0 0 12px rgba(245,200,66,.3);white-space:nowrap}'
    + '@keyframes awPulse{50%{box-shadow:0 0 18px rgba(245,200,66,.7)}}'
    + '.aw-ov{position:fixed;inset:0;z-index:9100;display:none;align-items:center;justify-content:center;background:rgba(4,4,16,.86);padding:14px;overflow:auto}'
    + '.aw-ov.on{display:flex}'
    + '.aw-panel{width:min(440px,100%);max-height:100%;overflow-y:auto;background:linear-gradient(180deg,#14143a,#0a0a24);border:2px solid #f5c842;border-radius:12px;box-shadow:0 0 40px rgba(245,200,66,.35);padding:16px 14px 14px;display:flex;flex-direction:column;align-items:center;gap:10px;font-family:"VT323",monospace;color:#fdf0d0}'
    + '.aw-h{font-family:"Press Start 2P",monospace;font-size:clamp(12px,3.6vw,17px);color:#f5c842;text-shadow:0 0 14px rgba(245,200,66,.6);letter-spacing:1px;text-align:center;line-height:1.5}'
    + '.aw-sub{font-size:18px;color:#9a94c0;text-align:center}'
    + '.aw-list{width:100%;display:flex;flex-direction:column;gap:6px}'
    + '.aw-row{display:flex;gap:6px}'
    + '.aw-pick{flex:1;text-align:left;font-family:"VT323",monospace;font-size:26px;line-height:1;color:#fdf0d0;background:#1a1a40;border:2px solid #3a3a70;border-radius:8px;padding:8px 12px;cursor:pointer}'
    + '.aw-pick.sel{border-color:#3de89a;background:#13402e}'
    + '.aw-pick.sel::after{content:"  ✓";color:#3de89a}'
    + '.aw-x{width:52px;font-size:18px;background:#1a1a40;border:2px solid #3a3a70;border-radius:8px;color:#9a94c0;cursor:pointer;line-height:1.1}'
    + '.aw-x.sure{border-color:#ff4f4f;color:#ffb0b0;font-family:"Press Start 2P",monospace;font-size:8px}'
    + '.aw-new{display:flex;gap:8px;width:100%}'
    + '.aw-new input{flex:1;min-width:0;font-family:"VT323",monospace;font-size:24px;padding:6px 10px;border-radius:8px;border:2px solid #3a3a70;background:#0d0d28;color:#fdf0d0;outline:none}'
    + '.aw-new input:focus{border-color:#f5c842}'
    + '.aw-btn{font-family:"Press Start 2P",monospace;font-size:clamp(9px,2.4vw,11px);padding:10px 14px;border-radius:8px;border:none;cursor:pointer;background:linear-gradient(180deg,#ffd84d,#e0a800);color:#07071a;box-shadow:0 3px 0 #8a6400}'
    + '.aw-btn.dim{background:#1a1a40;color:#cfc8ff;border:2px solid #3a3a70;box-shadow:none}'
    + '.aw-msg{min-height:18px;font-size:18px;color:#ff9a9a;text-align:center}'
    + '.aw-brow{display:grid;grid-template-columns:30px 1fr auto;align-items:center;gap:8px;padding:5px 8px;border-radius:6px;background:rgba(255,255,255,.04);border:1px solid #23235a}'
    + '.aw-brow.me{border-color:#3de89a;background:rgba(61,232,154,.14)}'
    + '.aw-brow .rk{font-family:"Press Start 2P",monospace;font-size:11px;color:#6a6a90;text-align:center}'
    + '.aw-brow:nth-child(1) .rk{color:#ffd54a}.aw-brow:nth-child(2) .rk{color:#d7dbe6}.aw-brow:nth-child(3) .rk{color:#e3a06a}'
    + '.aw-brow .nm{font-size:clamp(20px,5vw,24px);line-height:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '.aw-brow .nm small{display:block;font-size:14px;color:#8a86b0}'
    + '.aw-brow .sc{font-family:"Press Start 2P",monospace;font-size:clamp(10px,2.8vw,13px);color:#f5c842}'
    + '.aw-empty{font-size:20px;color:#9a94c0;padding:14px 0;text-align:center}'
    + '.aw-toast{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom,0px));transform:translateX(-50%) translateY(140%);z-index:9200;font-family:"VT323",monospace;font-size:20px;color:#bff5dc;background:rgba(13,40,30,.95);border:2px solid #3de89a;border-radius:12px;padding:6px 14px;transition:transform .35s;pointer-events:none;white-space:nowrap}'
    + '.aw-toast.on{transform:translateX(-50%) translateY(0)}';
  function addCss() { if (document.getElementById('aw-css')) return; var s = document.createElement('style'); s.id = 'aw-css'; s.textContent = css; (document.head || document.documentElement).appendChild(s); }
  function ready(f) { if (document.body) f(); else document.addEventListener('DOMContentLoaded', f); }

  // ── the 👤 chip ──
  var chips = [];
  function paintChips() {
    var p = player();
    chips.forEach(function (b) { b.textContent = p ? '👤 ' + p.name + ' ▾' : '👤 WHO\'S PLAYING?'; b.classList.toggle('none', !p); b.title = p ? 'Playing as ' + p.name + ' — tap to switch' : 'Pick a player so your scores go on the board'; });
  }
  function chip(opt) {
    opt = opt || {}; addCss();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'aw-chip' + (opt.inline ? ' inline' : '');
    if (!opt.inline) {
      b.style.top = opt.top || 'max(10px, env(safe-area-inset-top, 0px))';
      if (opt.right != null) b.style.right = opt.right; else b.style.left = opt.left || 'max(10px, env(safe-area-inset-left, 0px))';
    }
    b.onclick = function (e) { e.stopPropagation(); openPlayers(); };
    chips.push(b); paintChips();
    ready(function () { (opt.parent || document.body).appendChild(b); });
    return b;
  }

  // ── the bar every game shows on its menus: ◀ ALL GAMES + player at top left, 🏆 SCORES at top right ──
  function topBar(game, opt) {
    opt = opt || {}; addCss();
    var L = document.createElement('div'); L.className = 'aw-bar';
    var home = document.createElement('a'); home.className = 'aw-home'; home.href = opt.home || '/';
    home.innerHTML = '◀ <span class="w">ALL </span>GAMES'; home.title = 'All the Alef Wars games';
    L.appendChild(home);
    var c = opt.chip === false ? null : chip({ inline: true, parent: L });
    (opt.extra || []).forEach(function (el) { L.appendChild(el); });
    var sb = opt.scores === false ? null : scoresBtn(game, { me: opt.me, right: opt.scoresRight, onClick: opt.onScores });
    ready(function () { document.body.appendChild(L); });
    return { chip: c, scores: sb, el: L,
      show: function (on) { L.style.display = on ? '' : 'none'; if (sb) sb.style.display = on ? '' : 'none'; } };
  }

  // ── the 🏆 SCORES button that sits in the top right of every game ──
  function scoresBtn(game, opt) {
    opt = opt || {}; addCss();
    var b = document.createElement('button'); b.type = 'button'; b.className = 'aw-hs'; b.innerHTML = '🏆<span class="w"> SCORES</span>';
    b.style.top = opt.top || 'max(10px, env(safe-area-inset-top, 0px))';
    b.style.right = opt.right || 'max(10px, env(safe-area-inset-right, 0px))';
    b.onclick = function (e) { e.stopPropagation(); if (opt.onClick) opt.onClick(); else board(game, { me: opt.me ? opt.me() : null, close: '✕ CLOSE' }); };
    ready(function () { (opt.parent || document.body).appendChild(b); });
    return b;
  }

  // ── the "who's playing?" picker ──
  var ovP = null;
  function openPlayers(opt) {
    opt = opt || {}; addCss();
    if (!ovP) { ovP = document.createElement('div'); ovP.className = 'aw-ov'; ovP.onclick = function (e) { if (e.target === ovP) close(); }; document.body.appendChild(ovP); }
    var sure = null;
    function close() { ovP.classList.remove('on'); if (opt.onClose) opt.onClose(player()); }
    function draw() {
      var p = player();
      ovP.innerHTML = '<div class="aw-panel"><div class="aw-h">👤 WHO\'S PLAYING?</div>'
        + '<div class="aw-sub">Your scores go on the board under your name.<br>The same player carries into every Alef Wars game.</div>'
        + (P.list.length ? '<div class="aw-list">' + P.list.map(function (q) {
            return '<div class="aw-row"><button class="aw-pick' + (p && q.id === p.id ? ' sel' : '') + '" data-id="' + q.id + '" dir="auto">' + esc(q.name) + '</button>'
              + '<button class="aw-x' + (sure === q.id ? ' sure' : '') + '" data-del="' + q.id + '" title="Remove player">' + (sure === q.id ? 'SURE?<br>🗑' : '🗑') + '</button></div>';
          }).join('') + '</div>' : '')
        + '<div class="aw-new"><input maxlength="12" dir="auto" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="' + (P.list.length ? 'NEW PLAYER' : 'YOUR FIRST NAME') + '"><button class="aw-btn">' + (P.list.length ? '+ ADD' : '✓ GO') + '</button></div>'
        + '<div class="aw-msg"></div>'
        + '<button class="aw-btn dim aw-close">' + (p ? '✕ CLOSE' : 'PLAY WITHOUT A NAME') + '</button></div>';
      [].forEach.call(ovP.querySelectorAll('.aw-pick'), function (b) { b.onclick = function () { pick(b.dataset.id); close(); }; });
      [].forEach.call(ovP.querySelectorAll('[data-del]'), function (b) { b.onclick = function () {
        if (sure !== b.dataset.del) { sure = b.dataset.del; draw(); return; }   // a second tap removes the player
        sure = null; remove(b.dataset.del); draw(); }; });
      var inp = ovP.querySelector('input'), msg = ovP.querySelector('.aw-msg');
      function add() {
        var n = cleanName(inp.value);
        if (!n) { msg.textContent = 'Type a first name (letters only)'; inp.focus(); return; }
        choose(n); close();
      }
      ovP.querySelector('.aw-new .aw-btn').onclick = add;
      inp.onkeydown = function (e) { e.stopPropagation(); if (e.key === 'Enter') add(); };
      inp.onkeyup = inp.onkeypress = function (e) { e.stopPropagation(); };
      ovP.querySelector('.aw-close').onclick = close;
      if (!P.list.length) setTimeout(function () { try { inp.focus(); } catch (e) {} }, 250);
    }
    draw(); ovP.classList.add('on');
  }

  // ── score boards ──
  var remote = {};   // game → { ok: true/false, top, p: pending callbacks }
  // Alef Wars keeps its own board: the sheet's original tab, which answers without a game name
  // Dalet Driver also keeps its own (its game id is still 'vocabdrive')
  function localKey(g) { return g === 'alefwars' || g === 'vocabdrive' ? g + '-hs-local' : 'aw-scores-' + g; }
  function boardKey(g) { return g === 'alefwars' || g === 'vocabdrive' ? g + '-hs-board' : 'aw-board-' + g; }
  function localTop(g) { return load(localKey(g), []).slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 10); }
  function fetchBoard(g, cb) {
    var done = false, t = setTimeout(function () { finish(null); }, 20000);   // the Google script can take 5–8 s
    function finish(d) {
      if (done) return; done = true; clearTimeout(t);
      if (d && (d.game === g || (g === 'alefwars' && !d.game && d.top))) { remote[g] = { ok: true }; save(boardKey(g), d.top || []); cb(d.top || [], 'online'); }
      else { if (d) remote[g] = { ok: false }; cb(localTop(g), d ? 'device' : 'offline'); }
    }
    try {
      fetch(SCORES_URL + '?game=' + encodeURIComponent(g) + '&t=' + Date.now()).then(function (r) { return r.json(); }).then(finish).catch(function () { finish(null); });
    } catch (e) { finish(null); }
  }
  function mergeTop(list, entry) { return list.filter(function (x) { return x.run !== entry.run; }).concat([entry]).sort(function (a, b) { return b.score - a.score; }); }
  function post(g, entry) {
    var p = player(); if (!p || !entry || !(entry.score > 0)) return false;
    var e = { game: g, name: p.name, score: Math.round(entry.score), level: entry.level == null ? '' : String(entry.level).slice(0, 20),
              detail: entry.detail == null ? '' : String(entry.detail).slice(0, 30), run: String(entry.run || newRun()).replace(/[^a-z0-9]/g, ''), date: today() };
    // this device: one line per run, the best score stays
    var loc = load(localKey(g), []), old = loc.filter(function (x) { return x.run === e.run; })[0];
    if (old && old.score >= e.score) return true;
    save(localKey(g), mergeTop(loc, e).slice(0, 50));
    var b = load(boardKey(g), null); if (b) save(boardKey(g), mergeTop(b, e).slice(0, 10));
    function send() { try { fetch(SCORES_URL, { method: 'POST', body: JSON.stringify(e) }).catch(function () {}); } catch (x) {} }   // plain-text body: no extra permission check
    if (remote[g] && remote[g].ok) send();
    else if (!remote[g]) fetchBoard(g, function () { if (remote[g] && remote[g].ok) send(); });
    toast('🏆 ' + e.score.toLocaleString() + ' points posted for ' + p.name);
    return true;
  }
  var ovB = null, openN = 0;
  function board(g, opt) {
    opt = opt || {}; addCss();
    var info = GAMES[g] || { name: String(g || 'Alef Wars'), icon: '🏆' };
    if (!ovB) { ovB = document.createElement('div'); ovB.className = 'aw-ov'; ovB.onclick = function (e) { if (e.target === ovB) ovB.classList.remove('on'); }; document.body.appendChild(ovB); }
    ovB.innerHTML = '<div class="aw-panel"><div class="aw-h">🏆 ' + esc(opt.title || info.name.toUpperCase()) + ' 🏆</div>'
      + '<div class="aw-list" id="aw-blist"><div class="aw-empty">Loading…</div></div><div class="aw-sub" id="aw-bsrc"></div>'
      + '<button class="aw-btn aw-bclose">' + esc(opt.close || '▶ PLAY') + '</button></div>';
    ovB.querySelector('.aw-bclose').onclick = function () { ovB.classList.remove('on'); if (opt.onClose) opt.onClose(); };
    ovB.classList.add('on');
    var me = opt.me, mine = player(), n = ++openN;
    function render(top, src) {
      if (n !== openN) return;
      var L = document.getElementById('aw-blist'); if (!L) return;
      L.innerHTML = !top.length ? '<div class="aw-empty">No scores yet — be the first!</div>' : top.slice(0, 10).map(function (s, i) {
        var isMe = me ? s.run === me : (mine && String(s.name).toLowerCase() === mine.name.toLowerCase());
        var sm = [typeof s.level === 'number' || /^\d+$/.test(s.level) ? 'LV ' + s.level : s.level, s.detail || (s.words ? s.words + ' words' : '') || s.lessons, s.date].filter(function (x) { return x !== '' && x != null; }).join(' · ');
        return '<div class="aw-brow' + (isMe ? ' me' : '') + '"><span class="rk">' + (i + 1) + '</span><span class="nm" dir="auto">' + esc(s.name) + (sm ? '<small>' + esc(sm) + '</small>' : '') + '</span><span class="sc">' + (+s.score || 0).toLocaleString() + '</span></div>';
      }).join('');
      document.getElementById('aw-bsrc').textContent = src === 'online' ? 'Top 10 from everyone who plays ' + info.name : src === 'cached' ? 'Top 10 from everyone · updating…' : src === 'offline' ? 'Couldn\'t reach the score board — showing this device' : 'Scores on this device';
    }
    var saved = load(boardKey(g), null);
    if (saved && saved.length) render(saved, 'cached');
    fetchBoard(g, render);
  }
  var toastEl = null, toastT = 0;
  function toast(t) {
    ready(function () {
      addCss(); if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'aw-toast'; document.body.appendChild(toastEl); }
      toastEl.textContent = t; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove('on'); }, 3200);
    });
  }
  function newRun() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  // ── play log: who played what, their score, and how long they really played ──
  // Every play waits on this device until the sheet says it has it, so nothing is lost offline or when a page closes mid-game.
  // (The fields are "player" / "points", not "name" / "score", so a play can never land on a high score board.)
  var LOGKEY = 'aw-plays', IDLE = 120000, SEND_EVERY = 120000, sending = {};
  function sendPlays(leaving) {
    var q = load(LOGKEY, {});
    Object.keys(q).forEach(function (k) {
      var e = q[k], body = JSON.stringify(e);
      if (leaving) { try { navigator.sendBeacon(SCORES_URL, body); } catch (x) {} return; }   // stays in the queue; the sheet updates one line per play
      if (sending[k]) return; sending[k] = true;
      try {
        fetch(SCORES_URL, { method: 'POST', body: body }).then(function (r) { return r.json(); }).then(function (d) {
          delete sending[k];
          if (!d || d.game !== 'playlog') return;
          var now = load(LOGKEY, {}); if (now[k] && JSON.stringify(now[k]) === body) { delete now[k]; save(LOGKEY, now); }
        }).catch(function () { delete sending[k]; });
      } catch (x) { delete sending[k]; }
    });
  }
  function track(game, get) {
    var cur = null, was = false, lastT = Date.now(), lastAct = Date.now(), seen = '', lastSend = Date.now();
    ['pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(function (t) { window.addEventListener(t, function () { lastAct = Date.now(); }, { passive: true, capture: true }); });
    function keep() {   // put the play in the queue; false when there is nothing new to say
      if (!cur || (cur.ms < 5000 && !(cur.score > 0))) return false;   // opened and closed: not a play
      var e = { game: 'playlog', of: game, player: cur.player, points: Math.round(cur.score) || 0, level: String(cur.level == null ? '' : cur.level).slice(0, 24),
                detail: String(cur.detail == null ? '' : cur.detail).slice(0, 40), secs: Math.round(cur.ms / 1000), start: cur.start, run: cur.run };
      var s = JSON.stringify(e); if (s === cur.kept) return false;
      cur.kept = s;
      var q = load(LOGKEY, {}); q[e.run] = e;
      var ks = Object.keys(q); while (ks.length > 200) delete q[ks.shift()];
      save(LOGKEY, q); return true;
    }
    function tick() {
      var now = Date.now(), dt = Math.min(now - lastT, 2500), g = null; lastT = now;   // a sleeping page doesn't count
      try { g = get(); } catch (e) {}
      if (!g) return;
      var p = player(), who = p ? p.name : '';
      if (cur && (cur.id !== g.id || cur.player !== who)) {   // a new play, or somebody else took over
        if (keep()) sendPlays();
        cur = null; was = false;
      }
      if (!cur && g.on) { cur = { id: g.id, player: who, run: newRun(), start: now, ms: 0, score: 0, level: '', detail: '', kept: '' }; lastAct = now; lastSend = now; }
      if (!cur) return;
      var s = g.score + '|' + g.level + '|' + g.detail; if (s !== seen) { seen = s; lastAct = now; }
      if (was && g.on && !document.hidden && now - lastAct < IDLE) cur.ms += dt;   // no touch and nothing happening for 2 minutes: they walked away
      cur.score = +g.score || 0; cur.level = g.level; cur.detail = g.detail;
      if (was && !g.on) { if (keep()) sendPlays(); lastSend = now; }
      else if (g.on && now - lastSend > SEND_EVERY) { lastSend = now; if (keep()) sendPlays(); }
      was = !!g.on;
    }
    setInterval(tick, 500);
    function leave() { tick(); if (keep()) sendPlays(true); }
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', function () { if (document.hidden) leave(); else lastT = lastAct = Date.now(); });
  }
  setTimeout(sendPlays, 4000);   // anything still waiting from last time
  window.addEventListener('online', function () { sendPlays(); });

  window.AW = {
    GAMES: GAMES, URL: SCORES_URL,
    player: player, players: function () { return P.list.slice(); }, choose: choose, pick: pick,
    onChange: function (f) { listeners.push(f); },
    chip: chip, scoresBtn: scoresBtn, topBar: topBar, openPlayers: openPlayers,
    post: post, board: board, toast: toast, newRun: newRun, track: track, cleanName: cleanName
  };
})();
