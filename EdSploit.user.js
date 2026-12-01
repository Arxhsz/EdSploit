// ==UserScript==
// @name         EdSploit
// @namespace    edsploit
// @version      1.0.0
// @description  EdPuzzle answer window: shows the answer key, auto-answers every multiple-choice question and skips the video. CSP-immune mirror fetch, no helper needed.
// @author       Arxhsz
// @match        https://edpuzzle.com/*
// @match        https://*.edpuzzle.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @connect      edpuzzle.hgci.org
// @connect      edpuzzle.librecheats.net
// @connect      hgci.org
// @connect      librecheats.net
// @run-at       document-idle
// @noframes
// @license      MIT
// @icon         data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+PHJlY3Qgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByeD0iMTIiIGZpbGw9IiMwYTBhMGEiLz48dGV4dCB4PSIzMiIgeT0iNDUiIGZvbnQtZmFtaWx5PSJBcmlhbCxIZWx2ZXRpY2Esc2Fucy1zZXJpZiIgZm9udC1zaXplPSIzOCIgZm9udC13ZWlnaHQ9ImJvbGQiIGZpbGw9IiNmZmZmZmYiIHRleHQtYW5jaG9yPSJtaWRkbGUiPkU8L3RleHQ+PC9zdmc+
// ==/UserScript==

(function () {
  'use strict';

  var API = 'https://edpuzzle.com/api/v3/';
  var MIRRORS = ['https://edpuzzle.hgci.org/api/', 'https://edpuzzle.librecheats.net/api/'];
  var RATES = [1, 1.25, 1.5, 1.75, 2];
  var DEFAULT_VERSION = '7.50.4';
  var VERSION = 'v1.0';
  var CACHE_PREFIX = 'edsploit.key.1.';
  var CACHE_INDEX = 'edsploit.key.index';
  var CACHE_MAX = 20;
  var memStore = {};

  // ------------------------------------------------------------------
  // environment: page world access + CSP-immune transports
  // ------------------------------------------------------------------

  // Tampermonkey sandbox: page globals (window.__EDPUZZLE_DATA__,
  // webpackChunkedpuzzle_client_web, page localStorage) live on
  // unsafeWindow, not on the sandboxed window.
  function pageWin() {
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow) return unsafeWindow;
    } catch (e) {}
    try {
      if (typeof window !== 'undefined' && window) return window;
    } catch (e2) {}
    return null;
  }

  // GM transport (GM_xmlhttpRequest / GM.xmlHttpRequest) fetches the
  // answer mirrors from the extension context - EdPuzzle's page CSP
  // (connect-src whitelist) does not apply to it. This is what makes
  // the userscript work without the separate helper script.
  function gmApi() {
    try {
      if (typeof GM_xmlhttpRequest === 'function') return GM_xmlhttpRequest;
    } catch (e) {}
    try {
      if (typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function') return GM.xmlHttpRequest;
    } catch (e2) {}
    return null;
  }

  function gmAvailable() {
    return gmApi() !== null;
  }

  function gmFetchRaw(url) {
    return new Promise(function (resolve, reject) {
      var g = gmApi();
      if (!g) {
        reject(new Error('no gm transport'));
        return;
      }
      var settled = false;
      var wall = setTimeout(function () {
        finish(reject, new Error('timed out'));
      }, 20000);
      function finish(fn, arg) {
        if (settled) return;
        settled = true;
        clearTimeout(wall);
        fn(arg);
      }
      try {
        g({
          method: 'GET',
          url: url,
          timeout: 15000,
          headers: { accept: 'application/json, text/plain, */*' },
          onload: function (r) {
            finish(resolve, {
              status: Number((r && r.status) || 0),
              text: String((r && r.responseText) || '')
            });
          },
          onerror: function () {
            finish(reject, new Error('failed to fetch'));
          },
          ontimeout: function () {
            finish(reject, new Error('timed out'));
          }
        });
      } catch (e) {
        finish(reject, e);
      }
    });
  }

  // legacy helper-bridge compat (EdSploit-Helper.user.js), kept as a
  // fallback for exotic managers that grant nothing.
  function bridgeActive() {
    try { return typeof window.__edSploitGmFetch === 'function'; } catch (e) { return false; }
  }

  function isAssignmentUrl(u) {
    return /\/(assignments|media)\//i.test(String(u || ''));
  }

  // ------------------------------------------------------------------
  // pure helpers (shared with the bookmarklet build, unit-tested)
  // ------------------------------------------------------------------

  function stripTags(s) {
    if (s === null || s === undefined) return '';
    var map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    return String(s)
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, '')
      .replace(/&(\w+);/g, function (m, name) {
        return map[name] !== undefined ? map[name] : m;
      });
  }

  function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var m = Math.floor(s / 60);
    var r = s - m * 60;
    return '[' + (m < 10 ? '0' : '') + m + ':' + (r < 10 ? '0' : '') + r + ']';
  }

  function blockText(blocks) {
    if (!blocks) return '';
    if (typeof blocks === 'string') return stripTags(blocks);
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i] || {};
      var t = (b.text && String(b.text).trim()) || stripTags(b.html || '');
      if (t) out.push(t);
    }
    return out.join(' ');
  }

  function hasFlags(media) {
    var n = 0;
    var qs = (media && media.questions) || [];
    for (var i = 0; i < qs.length; i++) {
      var cs = qs[i].choices || [];
      for (var j = 0; j < cs.length; j++) {
        if (cs[j].isCorrect || cs[j].correct) n++;
      }
    }
    return n;
  }

  function lsGet(k) {
    try {
      var w = pageWin();
      if (w && w.localStorage) return w.localStorage.getItem(k);
    } catch (e) {}
    try {
      if (typeof localStorage === 'object' && localStorage) return localStorage.getItem(k);
    } catch (e2) {}
    return Object.prototype.hasOwnProperty.call(memStore, k) ? memStore[k] : null;
  }

  function lsSet(k, v) {
    try {
      var w = pageWin();
      if (w && w.localStorage) {
        w.localStorage.setItem(k, v);
        return;
      }
    } catch (e) {}
    try {
      if (typeof localStorage === 'object' && localStorage) {
        localStorage.setItem(k, v);
        return;
      }
    } catch (e2) {}
    memStore[k] = v;
  }

  function lsDel(k) {
    try {
      var w = pageWin();
      if (w && w.localStorage) w.localStorage.removeItem(k);
    } catch (e) {}
    try {
      if (typeof localStorage === 'object' && localStorage) localStorage.removeItem(k);
    } catch (e2) {}
    delete memStore[k];
  }

  function cacheSave(mediaId, media) {
    try {
      if (!mediaId || !media || !Array.isArray(media.questions) || hasFlags(media) < 1) return false;
      lsSet(CACHE_PREFIX + String(mediaId), JSON.stringify({ t: Date.now(), media: media }));
      var idx = [];
      try { idx = JSON.parse(lsGet(CACHE_INDEX) || '[]') || []; } catch (e) { idx = []; }
      var id = String(mediaId);
      idx = idx.filter(function (x) { return x !== id; });
      idx.unshift(id);
      while (idx.length > CACHE_MAX) lsDel(CACHE_PREFIX + idx.pop());
      lsSet(CACHE_INDEX, JSON.stringify(idx));
      return true;
    } catch (e) {
      return false;
    }
  }

  function cacheLoad(mediaId) {
    try {
      var raw = lsGet(CACHE_PREFIX + String(mediaId));
      if (!raw) return null;
      var box = JSON.parse(raw);
      var m = box && box.media;
      if (!m || !Array.isArray(m.questions) || hasFlags(m) < 1) return null;
      m.__cachedAt = box.t || 0;
      return m;
    } catch (e) {
      return null;
    }
  }

  function cacheAgeLabel(ts) {
    var ms = Date.now() - (Number(ts) || 0);
    if (!(ms > 0)) return 'saved copy';
    var m = Math.floor(ms / 60000);
    if (m < 1) return 'saved just now';
    if (m < 60) return 'saved ' + m + 'm ago';
    var h = Math.floor(m / 60);
    if (h < 24) return 'saved ' + h + 'h ago';
    return 'saved ' + Math.floor(h / 24) + 'd ago';
  }

  function isNetError(msg) {
    return /failed to fetch|networkerror|load failed|timed out|http 0/i.test(String(msg || ''));
  }

  function classifyFailure(netFails, directOk) {
    if (netFails >= 2 && directOk) return 'csp';
    if (netFails >= 2) return 'network';
    return 'key-missing';
  }

  function filterGroups(questions) {
    var groups = [];
    var qs = (questions || []).slice().sort(function (a, b) {
      return (Number(a.time) || 0) - (Number(b.time) || 0);
    });
    for (var i = 0; i < qs.length; i++) {
      var q = qs[i];
      if (String(q.type) !== 'multiple-choice') continue;
      if (!groups.length) groups.push([q]);
      else if (Number(groups[groups.length - 1][0].time) === Number(q.time)) groups[groups.length - 1].push(q);
      else groups.push([q]);
    }
    return groups;
  }

  function buildValidGroups(groups) {
    var out = [];
    var skipped = 0;
    for (var i = 0; i < groups.length; i++) {
      var part = [];
      for (var j = 0; j < groups[i].length; j++) {
        if (correctChoiceIds(groups[i][j]).length > 0) part.push(groups[i][j]);
        else skipped++;
      }
      if (part.length) out.push(part);
    }
    return { groups: out, skipped: skipped };
  }

  function correctChoiceIds(q) {
    var out = [];
    var cs = (q && q.choices) || [];
    for (var i = 0; i < cs.length; i++) {
      if (cs[i].isCorrect || cs[i].correct) out.push(String(cs[i]._id));
    }
    return out;
  }

  function answerPayload(mode, group) {
    var content = { answers: [] };
    if (mode === 'new') content = { answerQuestions: [], answerSaveStatus: 'answered' };
    for (var i = 0; i < group.length; i++) {
      var q = group[i];
      var ids = correctChoiceIds(q);
      if (mode === 'new') {
        content.answerQuestions.push({
          questionData: { choiceIds: ids },
          questionId: q._id,
          questionType: 'multiple-choice'
        });
      }
      else {
        content.answers.push({
          questionId: q._id,
          choices: ids,
          type: 'multiple-choice'
        });
      }
    }
    return content;
  }

  function findSubmissionId(assignment, attId) {
    try {
      var learner = assignment && assignment.assignmentLearner;
      var subs = (learner && learner.submissions) || [];
      var hit = null;
      if (attId) {
        for (var i = 0; i < subs.length; i++) {
          if (String(subs[i].attachmentId) === String(attId)) {
            hit = subs[i];
            break;
          }
        }
      }
      if (!hit && subs.length === 1) hit = subs[0];
      return hit ? String(hit.id || hit._id || '') : '';
    } catch (e) {
      return '';
    }
  }

  if (typeof window === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        stripTags: stripTags,
        fmtTime: fmtTime,
        blockText: blockText,
        hasFlags: hasFlags,
        filterGroups: filterGroups,
        buildValidGroups: buildValidGroups,
        correctChoiceIds: correctChoiceIds,
        answerPayload: answerPayload,
        findSubmissionId: findSubmissionId,
        cacheSave: cacheSave,
        cacheLoad: cacheLoad,
        cacheAgeLabel: cacheAgeLabel,
        isNetError: isNetError,
        classifyFailure: classifyFailure,
        pageWin: pageWin,
        gmAvailable: gmAvailable,
        gmFetchRaw: gmFetchRaw,
        bridgeActive: bridgeActive,
        isAssignmentUrl: isAssignmentUrl
      };
    }
    return;
  }

  // ------------------------------------------------------------------
  // window lifecycle: replace any older EdSploit window cleanly
  // ------------------------------------------------------------------

  // own userscript window already present -> just reopen it
  if (window.__edSploit && window.__edSploit.__us === true) {
    try { window.__edSploit.restore(); } catch (e) {}
    return;
  }
  // bookmarklet window (or a previous userscript build) present -> destroy
  // it so exactly one window exists
  var prevApi = null;
  try {
    var pwPrev = pageWin();
    prevApi = (pwPrev && pwPrev.__edSploit) || null;
  } catch (e2) {}
  if (prevApi && prevApi !== window.__edSploit) {
    try {
      if (typeof prevApi.destroy === 'function') prevApi.destroy();
      else if (typeof prevApi.close === 'function') prevApi.close();
    } catch (e3) {}
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  var CSS = [
    ':host{all:initial;display:block;}',
    '*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;}',
    '.win{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;flex-direction:column;',
    'background:rgb(255,255,255);color:rgb(17,17,17);border:1px solid rgb(10,10,10);border-radius:12px;',
    'box-shadow:0 10px 34px rgba(0,0,0,0.35);overflow:hidden;}',
    '.head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;padding:8px 9px 8px 12px;background:rgb(10,10,10);',
    'cursor:grab;user-select:none;flex:0 0 auto;border-bottom:1px solid rgb(10,10,10);}',
    '.title{flex:1 1 auto;font-size:13px;font-weight:800;color:rgb(255,255,255);white-space:nowrap;letter-spacing:0.2px;}',
    '.status{order:10;flex:1 1 100%;font-size:11px;line-height:1.35;color:rgb(150,150,150);white-space:normal;',
    'overflow-wrap:anywhere;padding-left:2px;}',
    '.status:empty{display:none;}',
    '.win.min{position:relative;}',
    '.win.min .resizer{display:none;}',
    '.status.err{color:rgb(255,255,255);font-weight:700;}',
    '.hbtn{flex:0 0 auto;min-width:24px;height:24px;padding:0 6px;border:none;border-radius:6px;',
    'background:rgb(34,34,34);color:rgb(235,235,235);font-size:12px;font-weight:600;cursor:pointer;line-height:1;}',
    '.hbtn:hover{background:rgb(70,70,70);color:rgb(255,255,255);}',
    '.actions{flex:0 0 auto;display:flex;gap:6px;padding:8px 10px;background:rgb(255,255,255);',
    'border-bottom:1px solid rgb(228,228,228);}',
    '.abtn{flex:1 1 0;padding:8px 10px;border:1px solid rgb(10,10,10);border-radius:8px;',
    'font-size:12px;font-weight:700;cursor:pointer;line-height:1.2;background:rgb(255,255,255);color:rgb(10,10,10);}',
    '.abtn.primary{background:rgb(10,10,10);color:rgb(255,255,255);}',
    '.abtn:hover:disabled{cursor:not-allowed;}',
    '.abtn.primary:hover:disabled{background:rgb(10,10,10);color:rgb(255,255,255);}',
    '.abtn.primary:hover:not(:disabled){background:rgb(255,255,255);color:rgb(10,10,10);}',
    '.abtn:hover:not(:disabled){background:rgb(40,40,40);color:rgb(255,255,255);}',
    '.abtn:disabled{opacity:0.4;cursor:not-allowed;}',
    '.body{flex:1 1 auto;overflow:auto;padding:10px 12px 14px;overscroll-behavior:contain;}',
    '.info{font-size:11.5px;color:rgb(90,90,90);border-bottom:1px solid rgb(228,228,228);',
    'padding-bottom:8px;margin-bottom:4px;line-height:1.4;}',
    '.q{margin:10px 0 12px;}',
    '.qt{font-size:12.5px;font-weight:600;line-height:1.4;color:rgb(10,10,10);}',
    '.ts{color:rgb(10,10,10);cursor:pointer;margin-right:6px;font-variant-numeric:tabular-nums;font-weight:700;}',
    '.ts:hover{text-decoration:underline;}',
    '.cho{font-size:12px;line-height:1.45;color:rgb(110,110,110);margin:4px 0 0 16px;}',
    '.cho.ok{color:rgb(10,10,10);text-decoration:underline;font-weight:700;}',
    '.oe{font-size:11.5px;font-style:italic;color:rgb(130,130,130);margin-top:3px;}',
    '.panel{padding:4px 0;}',
    '.plabel{font-size:12px;color:rgb(90,90,90);line-height:1.45;margin-bottom:8px;}',
    '.inputrow{display:flex;gap:6px;}',
    'input{flex:1 1 auto;min-width:0;background:rgb(255,255,255);border:1px solid rgb(10,10,10);',
    'border-radius:8px;color:rgb(10,10,10);padding:7px 9px;font-size:12px;outline:none;}',
    'input:focus{box-shadow:0 0 0 1px rgb(10,10,10);}',
    '.loadbtn{background:rgb(10,10,10);color:rgb(255,255,255);}',
    '.loadbtn:hover{background:rgb(40,40,40);}',
    '.notes{margin:8px 0 2px;border:1px solid rgb(10,10,10);border-radius:8px;padding:8px 10px;background:rgb(250,250,250);}',
    '.notes div{font-size:11.5px;font-weight:600;color:rgb(10,10,10);line-height:1.5;}',
    '.notes div + div{margin-top:4px;font-weight:500;color:rgb(60,60,60);}',
    '.resizer{position:absolute;right:0;bottom:0;width:18px;height:18px;cursor:nwse-resize;}'
  ].join('');

  var host = el('div');
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;width:330px;height:470px;display:block;';
  var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  try {
    var sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];
  } catch (e) {
    shadow.appendChild(el('style', '', CSS));
  }

  var win = el('div', 'win');
  shadow.appendChild(win);

  var head = el('div', 'head');
  head.appendChild(el('span', 'title', 'EdSploit ' + VERSION));
  head.title = 'EdSploit ' + VERSION + ' - userscript';
  var status = el('span', 'status', '');
  head.appendChild(status);

  var rateIdx = 0;
  var rateBtn = el('button', 'hbtn', '1x');
  rateBtn.title = 'Video speed - click to cycle 1x / 1.25x / 1.5x / 1.75x / 2x';
  var refreshBtn = el('button', 'hbtn', '\u21bb');
  refreshBtn.title = 'Reload the answer key for this assignment';
  var minBtn = el('button', 'hbtn', '\u2013');
  minBtn.title = 'Minimize';
  var closeBtn = el('button', 'hbtn', '\u00d7');
  closeBtn.title = 'Close (a small Ed bubble stays to reopen)';
  head.appendChild(rateBtn);
  head.appendChild(refreshBtn);
  head.appendChild(minBtn);
  head.appendChild(closeBtn);
  win.appendChild(head);

  var actions = el('div', 'actions');
  var answersBtn = el('button', 'abtn primary', 'Answer Questions');
  answersBtn.type = 'button';
  answersBtn.title = 'Submit every correct answer and mark the video watched (needs the answer key)';
  var skipBtn = el('button', 'abtn', 'Skip Video');
  skipBtn.type = 'button';
  skipBtn.title = 'Mark the whole video as watched';
  answersBtn.disabled = true;
  skipBtn.disabled = true;
  actions.appendChild(answersBtn);
  actions.appendChild(skipBtn);
  win.appendChild(actions);

  var body = el('div', 'body');
  win.appendChild(body);

  var panel = el('div', 'panel');
  panel.hidden = true;
  panel.appendChild(el('div', 'plabel',
    'No assignment detected. Paste an EdPuzzle assignment or video URL / ID:'));
  var inputRow = el('div', 'inputrow');
  var input = el('input');
  input.placeholder = 'https://edpuzzle.com/assignments/...';
  var loadBtn = el('button', 'hbtn loadbtn', 'Load');
  loadBtn.title = 'Load the answer key for the pasted link / ID';
  input.title = 'Paste an EdPuzzle assignment or video URL / ID';
  inputRow.appendChild(input);
  inputRow.appendChild(loadBtn);
  panel.appendChild(inputRow);
  body.appendChild(panel);

  var info = el('div', 'info');
  info.hidden = true;
  body.appendChild(info);

  var noteBox = el('div', 'notes');
  noteBox.hidden = true;
  body.appendChild(noteBox);

  var list = el('div');
  body.appendChild(list);

  var resizer = el('div', 'resizer');
  win.appendChild(resizer);

  // launcher bubble: shown after the window is closed so the window can
  // be reopened without reloading the page
  var bubble = el('div', '', 'Ed');
  bubble.title = 'open EdSploit';
  bubble.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;width:44px;height:44px;'
    + 'border-radius:22px;background:rgb(10,10,10);color:rgb(255,255,255);font-weight:800;font-size:14px;'
    + 'display:none;align-items:center;justify-content:center;cursor:pointer;user-select:none;'
    + 'box-shadow:0 6px 18px rgba(0,0,0,0.4);text-align:center;'
    + 'font-family:system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;';
  bubble.addEventListener('click', function () {
    bubble.style.display = 'none';
    host.style.display = 'block';
    if (minimized) toggleMin();
  });

  function setStatus(msg, isErr) {
    status.textContent = msg;
    status.className = 'status' + (isErr ? ' err' : '');
  }

  var minimized = false;
  var savedH = null;
  function toggleMin() {
    if (!minimized) {
      savedH = host.style.height;
      body.style.display = 'none';
      actions.style.display = 'none';
      host.style.height = 'auto';
      win.classList.add('min');
      minBtn.title = 'Restore';
      minimized = true;
    } else {
      body.style.display = '';
      actions.style.display = '';
      win.classList.remove('min');
      host.style.height = savedH || '470px';
      minBtn.title = 'Minimize';
      minimized = false;
    }
  }

  function isOpen() {
    return host.style.display !== 'none';
  }

  function closeWin() {
    host.style.display = 'none';
    bubble.style.display = 'flex';
  }

  function restore() {
    if (!isOpen()) {
      bubble.style.display = 'none';
      host.style.display = 'block';
      return;
    }
    if (minimized) toggleMin();
  }

  function destroyWin() {
    try { host.remove(); } catch (e) {}
    try { bubble.remove(); } catch (e2) {}
    try { delete window.__edSploit; } catch (e3) {}
    try {
      var w = pageWin();
      if (w && w.__edSploit === api) delete w.__edSploit;
    } catch (e4) {}
  }

  var drag = null;
  head.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.tagName === 'BUTTON') return;
    drag = { x: e.clientX, y: e.clientY, r: host.getBoundingClientRect() };
    try { head.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
  });
  head.addEventListener('pointermove', function (e) {
    if (!drag) return;
    setPos(drag.r.left + (e.clientX - drag.x), drag.r.top + (e.clientY - drag.y));
  });
  head.addEventListener('pointerup', function () { drag = null; });
  head.addEventListener('pointercancel', function () { drag = null; });

  function setPos(x, y) {
    var w = host.offsetWidth;
    var h = host.offsetHeight;
    x = Math.max(4, Math.min(x, window.innerWidth - w - 4));
    y = Math.max(4, Math.min(y, window.innerHeight - h - 4));
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    host.style.left = x + 'px';
    host.style.top = y + 'px';
  }

  var rs = null;
  resizer.addEventListener('pointerdown', function (e) {
    rs = { x: e.clientX, y: e.clientY, w: host.offsetWidth, h: host.offsetHeight };
    try { resizer.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
    e.stopPropagation();
  });
  resizer.addEventListener('pointermove', function (e) {
    if (!rs) return;
    var w = Math.max(260, Math.min(rs.w + (e.clientX - rs.x), window.innerWidth - 24));
    var h = Math.max(180, Math.min(rs.h + (e.clientY - rs.y), window.innerHeight - 24));
    host.style.width = w + 'px';
    host.style.height = h + 'px';
  });
  resizer.addEventListener('pointerup', function () { rs = null; });
  resizer.addEventListener('pointercancel', function () { rs = null; });

  rateBtn.addEventListener('click', function () { cycleRate(); });
  refreshBtn.addEventListener('click', function () { load(); });
  minBtn.addEventListener('click', function () { toggleMin(); });
  closeBtn.addEventListener('click', function () { closeWin(); });
  loadBtn.addEventListener('click', function () { manualLoad(); });
  answersBtn.addEventListener('click', function () { answerQuestions(); });
  skipBtn.addEventListener('click', function () { skipVideo(); });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') manualLoad();
  });

  var state = {
    mode: null,
    assignmentId: '',
    attachmentId: '',
    submissionId: '',
    media: null,
    questions: [],
    hasKey: false
  };
  var busy = false;

  function syncButtons() {
    var n = 0;
    try { n = (state.questions || []).length; } catch (e) {}
    answersBtn.disabled = busy || !n || !state.hasKey;
    skipBtn.disabled = busy || !n;
  }

  // ------------------------------------------------------------------
  // session + transport
  // ------------------------------------------------------------------

  function pageVersion() {
    try {
      var w = pageWin();
      var d = w && w.__EDPUZZLE_DATA__;
      if (d && d.version) return String(d.version);
    } catch (e) {}
    return DEFAULT_VERSION;
  }

  function storeToken() {
    try {
      var w = pageWin();
      var chunks = w && w.webpackChunkedpuzzle_client_web;
      if (!chunks || !chunks.push) return '';
      var req = chunks.push([[Date.now()], {}, function (r) { return r; }]);
      chunks.pop();
      var mod = req('./app_react/modules/store.js');
      var store = Object.values(mod)[0];
      var st = store.getState();
      return (st.user && st.user.authToken) ? String(st.user.authToken) : '';
    } catch (e) {
      return '';
    }
  }

  function dataToken() {
    try {
      var w = pageWin();
      var d = w && w.__EDPUZZLE_DATA__;
      if (d && d.token) return String(d.token);
    } catch (e) {}
    return '';
  }

  function storageToken() {
    var jwt = /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/;
    var stores;
    try {
      var w = pageWin();
      if (!w) return '';
      stores = [w.localStorage, w.sessionStorage];
    } catch (e) { return ''; }
    for (var s = 0; s < stores.length; s++) {
      var box = stores[s];
      if (!box) continue;
      try {
        for (var i = 0; i < box.length; i++) {
          var v = String(box.getItem(box.key(i)) || '');
          var m = jwt.exec(v);
          if (m) return m[0];
        }
      } catch (e2) {}
    }
    return '';
  }

  function getToken() {
    return storeToken() || dataToken() || storageToken();
  }

  function fetchJSON(url, opts) {
    opts = opts || {};
    var init = {
      credentials: opts.credentials || 'include',
      headers: { accept: 'application/json, text/plain, */*' }
    };
    if (opts.headers) {
      for (var k in opts.headers) init.headers[k] = opts.headers[k];
    }
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (ctl) {
      init.signal = ctl.signal;
      timer = setTimeout(function () { ctl.abort(); }, 12000);
    }
    return fetch(url, init).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) {
        var err = new Error('HTTP ' + r.status);
        err.status = r.status;
        throw err;
      }
      return r.json();
    }, function (e) {
      if (timer) clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new Error('timed out');
      throw e;
    });
  }

  function postJSON(url, content, headers) {
    var init = {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json, text/plain, */*', 'content-type': 'application/json' }
    };
    if (headers) {
      for (var k in headers) init.headers[k] = headers[k];
    }
    init.body = JSON.stringify(content);
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    if (ctl) {
      init.signal = ctl.signal;
      timer = setTimeout(function () { ctl.abort(); }, 15000);
    }
    return fetch(url, init).then(function (r) {
      if (timer) clearTimeout(timer);
      return r;
    }, function (e) {
      if (timer) clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new Error('timed out');
      throw e;
    });
  }

  function sleep(ms) {
    return new Promise(function (res) { setTimeout(res, ms); });
  }

  var csrfCache = { token: null, at: 0 };

  async function getCsrf() {
    var now = Date.now() / 1000;
    if (!csrfCache.token || now - csrfCache.at > 60) {
      var c = await fetchJSON(API + 'csrf');
      csrfCache.token = (c && c.CSRFToken) || null;
      csrfCache.at = now;
    }
    if (!csrfCache.token) throw new Error('could not get a csrf token - hit refresh');
    return csrfCache.token;
  }

  async function apiHeaders(needCsrf) {
    var h = {
      'x-edpuzzle-web-version': pageVersion(),
      'x-edpuzzle-referrer': String(location.href).slice(0, 200)
    };
    var t = getToken();
    if (t) h.authorization = t;
    if (needCsrf) h['x-csrf-token'] = await getCsrf();
    return h;
  }

  // ------------------------------------------------------------------
  // id detection + assignment resolution
  // ------------------------------------------------------------------

  function addUniq(arr, v) {
    if (arr.indexOf(v) < 0) arr.push(v);
  }

  function scanIds(re, blob, arr, cap) {
    var found, count = 0;
    re.lastIndex = 0;
    while (count < cap && (found = re.exec(blob))) {
      addUniq(arr, found[1].toLowerCase());
      count++;
    }
  }

  function collectIds() {
    var blob = '';
    try {
      blob = String(location.href) + ' ' + document.documentElement.innerHTML;
    } catch (e) {
      blob = String(location.href);
    }
    var a = [];
    var m = [];
    var att = '';
    var att2 = /[?&]attachmentId=([0-9a-f]{24})/i.exec(blob);
    if (att2) att = att2[1].toLowerCase();
    if (att) addUniq(a, att);
    scanIds(/assignmentId["']?\s*:\s*["']([0-9a-f]{24})/gi, blob, a, 3);
    scanIds(/assignments\/([0-9a-f]{24})/gi, blob, a, 3);
    scanIds(/mediaId["']?\s*:\s*["']([0-9a-f]{24})/gi, blob, m, 3);
    scanIds(/contentId["']?\s*:\s*["']([0-9a-f]{24})/gi, blob, m, 3);
    scanIds(/\/media\/([0-9a-f]{24})/gi, blob, m, 3);
    return { a: a, m: m, att: att };
  }

  function legacyContentId(a) {
    try {
      if (a.teacherAssignments && a.teacherAssignments[0] && a.teacherAssignments[0].contentId) {
        return String(a.teacherAssignments[0].contentId);
      }
    } catch (e) {}
    try {
      if (a.mediaId) return String(a.mediaId);
    } catch (e) {}
    try {
      var mm = /contentId["']?\s*:\s*["']([0-9a-f]{24})/i.exec(JSON.stringify(a));
      if (mm) return mm[1];
    } catch (e) {}
    return '';
  }

  function newModeContentId(na, attId) {
    try {
      var ats = na.assignment && na.assignment.attachments;
      if (ats && ats.length) {
        if (attId) {
          for (var i = 0; i < ats.length; i++) {
            if (String(ats[i].id) === String(attId) && ats[i].contentId) {
              return String(ats[i].contentId);
            }
          }
        }
        if (ats[0].contentId) return String(ats[0].contentId);
      }
    } catch (e) {}
    try {
      var mm = /contentId["']?\s*:\s*["']([0-9a-f]{24})/i.exec(JSON.stringify(na));
      if (mm) return mm[1];
    } catch (e) {}
    return '';
  }

  function extractMeta(a) {
    var meta = {};
    try {
      var t = null;
      if (a.teacherAssignments && a.teacherAssignments[0]) {
        t = a.teacherAssignments[0].teacher || a.teacher || null;
      } else {
        t = a.teacher || null;
      }
      if (t) meta.teacher = t.name || t.username || '';
    } catch (e) {}
    try {
      if (a.dueDate) meta.due = a.dueDate;
    } catch (e) {}
    return meta;
  }

  async function resolveAssignment(ids) {
    var headers = await apiHeaders(false);
    for (var i = 0; i < ids.a.length; i++) {
      var id = ids.a[i];
      try {
        var a = await fetchJSON(API + 'assignments/' + id, { headers: headers });
        if (a) {
          var mid = legacyContentId(a);
          if (mid) {
            state.mode = 'legacy';
            state.assignmentId = id;
            state.attachmentId = ids.att;
            state.submissionId = '';
            return { mediaId: mid, meta: extractMeta(a) };
          }
        }
      } catch (e) {}
      try {
        var me = await fetchJSON(API + 'users/me', { headers: headers });
        var uid = me && me._id;
        if (uid) {
          var na = await fetchJSON(API + 'learning/assignments/' + id + '/users/' + uid, { headers: headers });
          var mid2 = newModeContentId(na, ids.att);
          if (mid2) {
            state.mode = 'new';
            state.assignmentId = id;
            state.attachmentId = ids.att;
            state.submissionId = findSubmissionId(na, ids.att);
            return { mediaId: mid2, meta: extractMeta(na) };
          }
        }
      } catch (e) {}
    }
    return null;
  }

  // ------------------------------------------------------------------
  // answer key fetch: GM transport -> helper bridge -> page fetch,
  // then the localStorage key cache, then EdPuzzle direct
  // ------------------------------------------------------------------

  function mirrorUrl(base, mediaId, bust) {
    var url = base + 'media/' + mediaId;
    if (bust) url = url + '?retry=' + bust;
    return url;
  }

  async function fetchOne(base, mediaId, bust) {
    var url = mirrorUrl(base, mediaId, bust);
    if (gmAvailable()) {
      var r = await gmFetchRaw(url);
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      try {
        return JSON.parse(r.text);
      } catch (e) {
        throw new Error('mirror sent invalid json');
      }
    }
    if (bridgeActive()) {
      var r2 = await window.__edSploitGmFetch(url);
      if (!r2 || typeof r2.status !== 'number' || typeof r2.text !== 'string') {
        throw new Error('helper bridge returned a bad response');
      }
      if (r2.status !== 200) throw new Error('HTTP ' + r2.status);
      return JSON.parse(r2.text);
    }
    return await fetchJSON(url, { credentials: 'omit' });
  }

  function transportName() {
    if (gmAvailable()) return 'gm';
    if (bridgeActive()) return 'helper';
    return 'page';
  }

  function acceptMedia(m, mediaId, acc) {
    if (!m || !Array.isArray(m.questions)) return false;
    if (m.captcha_needed) {
      acc.captcha = true;
      return false;
    }
    if (hasFlags(m) > 0) {
      cacheSave(mediaId, m);
      acc.hit = m;
      return true;
    }
    if (!acc.flagless) acc.flagless = m;
    return false;
  }

  function buildNotes(acc, directOk) {
    var kind = classifyFailure(acc.netFails, directOk);
    if (kind === 'csp' || kind === 'network') {
      if (gmAvailable() || bridgeActive()) {
        return [
          'The answer mirrors could not be reached even through the userscript transport.',
          'Check the internet connection, then hit the refresh button.'
        ];
      }
      return [
        'EdPuzzle blocks the answer mirrors on this page (content-security-policy).',
        'Use the EdSploit userscript in Tampermonkey - its transport bypasses the block.'
      ];
    }
    if (acc.httpFails >= 2) {
      return [
        'The mirrors refused the request (rate limit or temporarily blocked).',
        'Wait a minute, then hit the refresh button.'
      ];
    }
    return [
      'No answer key was served for this video.',
      'Hit refresh to retry. If it keeps failing, the lesson is probably private.'
    ];
  }

  async function fetchMedia(mediaId) {
    var acc = { hit: null, flagless: null, captcha: false, netFails: 0, httpFails: 0 };
    var plan = [
      { b: MIRRORS[0], n: 0 },
      { b: MIRRORS[1], n: 0 },
      { b: MIRRORS[0], n: 2 },
      { b: MIRRORS[1], n: 3 }
    ];
    var usedBridge = !gmAvailable() && bridgeActive();
    for (var i = 0; i < plan.length; i++) {
      setStatus('fetching answer key (' + transportName() + ') - try ' + (i + 1) + ' of ' + plan.length + '...');
      var m = null;
      try {
        m = await fetchOne(plan[i].b, mediaId, plan[i].n);
      } catch (e) {
        if (isNetError(e && e.message)) acc.netFails++;
        else acc.httpFails++;
      }
      if (acceptMedia(m, mediaId, acc)) {
        return { media: acc.hit, source: usedBridge ? 'mirror via helper' : 'mirror' };
      }
      if (i < plan.length - 1) await sleep(700);
    }
    var cached = cacheLoad(mediaId);
    if (cached) {
      setStatus('mirrors had no key - using the saved copy');
      return { media: cached, source: cacheAgeLabel(cached.__cachedAt) };
    }
    setStatus('mirrors failed - trying edpuzzle directly...');
    var direct = null;
    var directOk = false;
    try {
      direct = await fetchJSON(API + 'media/' + mediaId, { credentials: 'include', headers: await apiHeaders(false) });
      directOk = true;
    } catch (e2) {}
    if (acceptMedia(direct, mediaId, acc)) {
      return { media: acc.hit, source: 'edpuzzle direct' };
    }
    var shown = acc.flagless;
    if (!shown && direct && Array.isArray(direct.questions) && !direct.captcha_needed) shown = direct;
    if (shown) {
      return { media: shown, source: '', notes: buildNotes(acc, directOk) };
    }
    if (acc.captcha) throw new Error('the mirror wants a captcha - wait a few seconds and hit refresh');
    throw new Error('could not load the question data - hit refresh to retry');
  }

  // ------------------------------------------------------------------
  // rendering
  // ------------------------------------------------------------------

  var lastMeta = null;

  function drawInfo(title) {
    var bits = [];
    if (title) bits.push(title);
    if (lastMeta && lastMeta.teacher) bits.push('by ' + lastMeta.teacher);
    if (lastMeta && lastMeta.due) {
      var d = new Date(lastMeta.due);
      if (!isNaN(d.getTime())) bits.push('due ' + d.toDateString());
    }
    if (!bits.length) {
      info.hidden = true;
      return;
    }
    info.textContent = bits.join(' | ');
    info.hidden = false;
  }

  function renderQ(q) {
    var d = el('div', 'q');
    var t = el('div', 'qt');
    var secs = Number(q.time || q.timestamp || 0);
    var ts = el('span', 'ts', fmtTime(secs));
    ts.title = 'Jump the video to this time';
    ts.addEventListener('click', function () { seek(secs); });
    t.appendChild(ts);
    t.appendChild(document.createTextNode(blockText(q.body) || '(question)'));
    d.appendChild(t);
    var type = String(q.type || '');
    var cs = q.choices || [];
    if (cs.length) {
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i];
        var row = el('div', 'cho' + ((c.isCorrect || c.correct) ? ' ok' : ''));
        row.textContent = blockText(c.body) || '(choice)';
        d.appendChild(row);
      }
    } else if (type.indexOf('open') >= 0) {
      d.appendChild(el('div', 'oe', 'open-ended - graded by your teacher'));
    } else if (type.indexOf('note') >= 0) {
      d.appendChild(el('div', 'oe', 'teacher note'));
    } else {
      d.appendChild(el('div', 'oe', '(no answer choices in data)'));
    }
    return d;
  }

  function showNotes(notes) {
    noteBox.textContent = '';
    if (!notes || !notes.length) {
      noteBox.hidden = true;
      return;
    }
    for (var i = 0; i < notes.length; i++) noteBox.appendChild(el('div', '', notes[i]));
    noteBox.hidden = false;
  }

  function render(media, source) {
    list.textContent = '';
    var qs = (media && media.questions) || [];
    qs = qs.slice().sort(function (x, y) { return (x.time || 0) - (y.time || 0); });
    for (var i = 0; i < qs.length; i++) list.appendChild(renderQ(qs[i]));
    drawInfo(media && media.title);
    state.media = media;
    state.questions = qs;
    state.hasKey = hasFlags(media) > 0;
    syncButtons();
    if (!qs.length) {
      setStatus('no questions found in this media', true);
    } else if (!state.hasKey) {
      setStatus(qs.length + ' questions - no answer key served, hit refresh to retry', true);
    } else {
      var tag = source ? ' (key: ' + source + ')' : '';
      setStatus(qs.length + ' questions' + tag + ' - underlined = correct, click time to jump');
    }
  }

  function showErr(e) {
    var msg = (e && e.message) ? e.message : 'unknown error';
    setStatus('error: ' + msg, true);
    panel.hidden = false;
  }

  var loadSeq = 0;

  async function resolveAndRender(ids) {
    var seq = ++loadSeq;
    setStatus(bridgeActive() && !gmAvailable() ? 'loading (helper active)...' : 'loading...');
    showNotes([]);
    var mediaId = null;
    if (ids.a.length) {
      try {
        var res = await resolveAssignment(ids);
        if (seq !== loadSeq) return;
        if (res && res.mediaId) {
          mediaId = res.mediaId;
          lastMeta = res.meta;
        }
      } catch (e) {}
    }
    if (!mediaId && ids.m.length) mediaId = ids.m[0];
    if (!mediaId && ids.a.length) mediaId = ids.a[0];
    if (!mediaId) {
      if (seq !== loadSeq) return;
      panel.hidden = false;
      setStatus('could not find an assignment id', true);
      return;
    }
    try {
      var out = await fetchMedia(mediaId);
      if (seq !== loadSeq) return;
      render(out.media, out.source);
      showNotes(out.notes || []);
    } catch (e) {
      if (seq !== loadSeq) return;
      showNotes([]);
      showErr(e);
    }
  }

  function load() {
    var ids = collectIds();
    list.textContent = '';
    state.media = null;
    state.questions = [];
    state.hasKey = false;
    syncButtons();
    if (!ids.a.length && !ids.m.length) {
      panel.hidden = false;
      setStatus('no assignment detected - paste a link below', true);
      try { input.focus(); } catch (e) {}
      return;
    }
    panel.hidden = true;
    resolveAndRender(ids);
  }

  function manualLoad() {
    var v = (input.value || '').trim();
    var mm = /[0-9a-f]{24}/i.exec(v);
    if (!mm) {
      setStatus('could not find an id in that', true);
      return;
    }
    panel.hidden = true;
    resolveAndRender({ a: [mm[0].toLowerCase()], m: [], att: '' });
  }

  // ------------------------------------------------------------------
  // attempt flow: answer questions + skip video (port of autoanswers.js
  // + skipper.js, exact endpoints and payload shapes)
  // ------------------------------------------------------------------

  async function getAttempt() {
    if (!state.assignmentId || !state.mode) {
      throw new Error('no assignment session - open the assignment page, then hit refresh');
    }
    var headers = await apiHeaders(true);
    if (state.mode === 'new') {
      if (!state.submissionId) throw new Error('no submission found for this attachment');
      return await fetchJSON(API + 'learning/submissions/' + state.submissionId, { headers: headers });
    }
    return await fetchJSON(API + 'assignments/' + state.assignmentId + '/attempt', { headers: headers });
  }

  async function postWatchtime(attempt) {
    var id = attempt && (attempt._id || attempt.id);
    if (!id) throw new Error('attempt has no id');
    var url;
    if (state.mode === 'new') {
      url = API + 'learning/time_intervals/submission/' + id + '/watch';
    } else {
      url = 'https://edpuzzle.com/api/v4/media_attempts/' + id + '/watch';
    }
    var res = await postJSON(url, { timeIntervalNumber: 10 }, await apiHeaders(true));
    if (!res.ok) throw new Error('watchtime update failed (HTTP ' + res.status + ')');
  }

  async function postAnswerGroup(attempt, group) {
    var id = attempt && (attempt._id || attempt.id);
    if (!id) throw new Error('attempt has no id');
    var url;
    if (state.mode === 'new') {
      url = API + 'learning/submissions/' + id + '/answers';
    } else {
      url = API + 'attempts/' + id + '/answers';
    }
    var content = answerPayload(state.mode, group);
    var tries = 0;
    while (true) {
      var res = await postJSON(url, content, await apiHeaders(true));
      if (res.status === 429 && tries < 3) {
        tries = tries + 1;
        setStatus('rate limited - waiting 5 seconds...');
        await sleep(5000);
        continue;
      }
      if (!res.ok) throw new Error('answer submit failed (HTTP ' + res.status + ')');
      return;
    }
  }

  async function verifyAnswers(groups) {
    try {
      var fresh = await getAttempt();
      var want = {};
      for (var i = 0; i < groups.length; i++) {
        for (var j = 0; j < groups[i].length; j++) {
          want[String(groups[i][j]._id)] = correctChoiceIds(groups[i][j]);
        }
      }
      var list = (fresh && fresh.answers) || [];
      var answered = 0;
      for (var k = 0; k < list.length; k++) {
        var a = list[k] || {};
        var qid = String(a.questionId || (a.question && a.question._id) || '');
        var picked = a.choices || (a.questionData && a.questionData.choiceIds) || [];
        var wantIds = want[qid] || [];
        if (!wantIds.length) continue;
        for (var x = 0; x < picked.length; x++) {
          if (wantIds.indexOf(String(picked[x])) >= 0) {
            answered++;
            break;
          }
        }
      }
      return answered;
    } catch (e) {
      return -1;
    }
  }

  async function answerQuestions() {
    if (busy) return;
    busy = true;
    syncButtons();
    try {
      setStatus('loading attempt...');
      var attempt = await getAttempt();
      var built = buildValidGroups(filterGroups(state.questions));
      if (!built.groups.length) {
        throw new Error('no answer key for this assignment (it might be private) - nothing was submitted');
      }
      setStatus('marking video watched...');
      await postWatchtime(attempt);
      var total = built.groups.length;
      for (var i = 0; i < built.groups.length; i++) {
        setStatus('answering question ' + (i + 1) + ' of ' + total + '...');
        await postAnswerGroup(attempt, built.groups[i]);
      }
      var note = built.skipped ? ' (' + built.skipped + ' skipped - no key)' : '';
      setStatus('checking result...');
      var verified = await verifyAnswers(built.groups);
      busy = false;
      syncButtons();
      if (verified >= 0) {
        setStatus('done - ' + verified + ' of ' + total + ' verified' + note + '. reloading...');
      } else {
        setStatus('answers sent' + note + ' - check the review screen. reloading...');
      }
      setTimeout(function () { location.reload(); }, 1600);
    } catch (e) {
      busy = false;
      syncButtons();
      setStatus('error: ' + ((e && e.message) || String(e)), true);
    }
  }

  async function skipVideo() {
    if (busy) return;
    busy = true;
    syncButtons();
    try {
      setStatus('loading attempt...');
      var attempt = await getAttempt();
      setStatus('skipping video...');
      await postWatchtime(attempt);
      busy = false;
      syncButtons();
      setStatus('video skipped - reloading page...');
      setTimeout(function () { location.reload(); }, 1200);
    } catch (e) {
      busy = false;
      syncButtons();
      setStatus('error: ' + ((e && e.message) || String(e)), true);
    }
  }

  // ------------------------------------------------------------------
  // player control (YouTube postMessage + native video fallback)
  // ------------------------------------------------------------------

  function ytFrames() {
    var out = [];
    var fr = document.querySelectorAll('iframe');
    for (var i = 0; i < fr.length; i++) {
      var s = String(fr[i].src || '');
      if (s.indexOf('youtube') >= 0) out.push(fr[i]);
    }
    return out;
  }

  function ytCommand(func, args) {
    var fr = ytFrames();
    var n = 0;
    for (var i = 0; i < fr.length; i++) {
      try {
        fr[i].contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args }), '*');
        n++;
      } catch (e) {}
    }
    return n;
  }

  function nativeVideo() {
    return document.querySelector('video');
  }

  function seek(t) {
    var n = ytCommand('seekTo', [t, true]);
    if (n) return;
    var v = nativeVideo();
    if (v) {
      try {
        v.currentTime = Number(t);
        return;
      } catch (e) {}
    }
    setStatus('player not found - cannot jump', true);
  }

  function cycleRate() {
    rateIdx = rateIdx + 1;
    if (rateIdx >= RATES.length) rateIdx = 0;
    var v = RATES[rateIdx];
    rateBtn.textContent = v + 'x';
    var n = ytCommand('setPlaybackRate', [v]);
    if (n) return;
    var video = nativeVideo();
    if (video) {
      try {
        var desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'playbackRate');
        desc.set.call(video, v);
        if (!video.__edRateHook) {
          video.__edRateHook = true;
          video.addEventListener('ratechange', function () {
            if (rateIdx < 0) return;
            var want = RATES[rateIdx];
            try {
              if (Math.abs(Number(video.playbackRate) - want) > 0.01) desc.set.call(video, want);
            } catch (e2) {}
          });
        }
        return;
      } catch (e) {}
    }
    setStatus('player not found - cannot change speed', true);
  }

  // ------------------------------------------------------------------
  // SPA navigation watcher: EdPuzzle is a React single-page app, so the
  // URL changes without a page reload. Re-scan when the user opens a
  // different assignment/video. pushState patches are opportunistic
  // (sandbox world); the interval poll is the guaranteed fallback.
  // ------------------------------------------------------------------

  var lastUrl = String(location.href);
  var urlTimer = null;

  function scheduleUrlCheck() {
    if (urlTimer) return;
    urlTimer = setTimeout(function () {
      urlTimer = null;
      try {
        var now = String(location.href);
        if (now === lastUrl) return;
        lastUrl = now;
        if (busy || !isOpen()) return;
        if (!isAssignmentUrl(now)) return;
        load();
      } catch (e) {}
    }, 1200);
  }

  function installUrlWatcher() {
    try {
      var w = pageWin();
      if (w && w.history && !w.__edSploitUrlHooked) {
        w.__edSploitUrlHooked = true;
        var hist = w.history;
        var origPush = hist.pushState;
        if (typeof origPush === 'function') {
          hist.pushState = function () {
            try { scheduleUrlCheck(); } catch (e) {}
            return origPush.apply(this, arguments);
          };
        }
        var origRep = hist.replaceState;
        if (typeof origRep === 'function') {
          hist.replaceState = function () {
            try { scheduleUrlCheck(); } catch (e) {}
            return origRep.apply(this, arguments);
          };
        }
        w.addEventListener('popstate', function () {
          try { scheduleUrlCheck(); } catch (e2) {}
        });
      }
    } catch (e3) {}
    setInterval(function () {
      try { scheduleUrlCheck(); } catch (e4) {}
    }, 4000);
  }

  // ------------------------------------------------------------------
  // boot
  // ------------------------------------------------------------------

  function bootLoad(attempt) {
    attempt = attempt || 0;
    var ids = null;
    try { ids = collectIds(); } catch (e) { ids = { a: [], m: [], att: '' }; }
    if (!ids.a.length && !ids.m.length && isAssignmentUrl(location.href) && attempt < 3) {
      // SPA content may not have rendered the ids yet on a hard load
      setTimeout(function () { bootLoad(attempt + 1); }, 1500);
      return;
    }
    load();
  }

  var api = {
    restore: restore,
    close: closeWin,
    destroy: destroyWin,
    open: restore,
    version: VERSION,
    __us: true
  };
  window.__edSploit = api;
  try {
    var pwReg = pageWin();
    if (pwReg) pwReg.__edSploit = api;
  } catch (eReg) {}

  document.documentElement.appendChild(host);
  document.documentElement.appendChild(bubble);
  bootLoad();
  installUrlWatcher();
})();