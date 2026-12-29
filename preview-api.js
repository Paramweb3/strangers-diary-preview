/* GitHub Pages preview backend.
 * The real app uses a Node server and SQLite. GitHub Pages is static, so this
 * file intercepts /api/* requests in the browser and keeps a small demo state
 * in localStorage. No network, no accounts, no personal data, no visitor ids.
 */
(function () {
  'use strict';

  var STORE = 'sd_preview_state_v1';
  var seed = Array.isArray(window.__DIARY_SEED__) ? window.__DIARY_SEED__.slice() : [];
  var memoryState = null;

  function nowIso() { return new Date().toISOString(); }

  function defaultState() {
    return { reads: {}, reported: {}, readCounts: {}, pending: [], seq: 0 };
  }

  function loadState() {
    try {
      var raw = window.localStorage.getItem(STORE);
      if (raw) {
        var s = JSON.parse(raw);
        if (s && typeof s === 'object') {
          s.reads = s.reads || {};
          s.reported = s.reported || {};
          s.readCounts = s.readCounts || {};
          s.pending = Array.isArray(s.pending) ? s.pending : [];
          s.seq = Number(s.seq) || 0;
          return s;
        }
      }
    } catch (err) { /* private mode etc. */ }
    return memoryState || defaultState();
  }

  function saveState(s) {
    memoryState = s;
    try { window.localStorage.setItem(STORE, JSON.stringify(s)); } catch (err) { /* ignore */ }
  }

  function json(status, payload) {
    return new Response(JSON.stringify(payload), {
      status: status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  function publicStory(s) {
    return {
      id: s.id, no: s.no, title: s.title, story: s.story,
      penName: s.penName, mood: s.mood || 'ink',
      createdAt: s.createdAt, date: s.date || String(s.createdAt || '').slice(0, 10),
    };
  }

  function storyById(id) {
    for (var i = 0; i < seed.length; i++) if (seed[i].id === id) return seed[i];
    return null;
  }

  function readSeq(s) {
    return Object.keys(s.reads).map(function (id) { return s.reads[id].seq || 0; });
  }

  function latestReadStory(s) {
    var best = null;
    Object.keys(s.reads).forEach(function (id) {
      var r = s.reads[id];
      if (!best || (r.openedAt || '') > (best.openedAt || '')
        || ((r.openedAt || '') === (best.openedAt || '') && (r.seq || 0) > (best.seq || 0))) {
        best = { id: id, openedAt: r.openedAt || '', seq: r.seq || 0 };
      }
    });
    return best ? storyById(best.id) : null;
  }

  function weightedPick(rows, s) {
    var weights = rows.map(function (r) { return 1 / (1 + (Number(s.readCounts[r.id]) || 0)); });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var target = Math.random() * total;
    for (var i = 0; i < rows.length; i++) {
      target -= weights[i];
      if (target <= 0) return rows[i];
    }
    return rows[rows.length - 1];
  }

  function pickRandom(s) {
    var eligible = seed.filter(function (st) { return !s.reads[st.id] && !s.reported[st.id]; });
    var totalApproved = seed.length;
    if (!seed.length) return { story: null, reason: 'empty', totalApproved: 0, seenCount: 0 };
    if (!eligible.length) {
      return { story: null, reason: 'all_read', totalApproved: totalApproved, seenCount: Object.keys(s.reads).length };
    }
    var last = latestReadStory(s);
    var pool = eligible;
    if (last) {
      var both = eligible.filter(function (r) { return r.penName !== last.penName && r.mood !== last.mood; });
      var one = eligible.filter(function (r) { return r.penName !== last.penName || r.mood !== last.mood; });
      pool = both.length ? both : (one.length ? one : eligible);
    }
    var chosen = weightedPick(pool, s);
    s.seq = (Number(s.seq) || 0) + 1;
    s.reads[chosen.id] = { openedAt: nowIso(), finishedAt: null, lastPage: 1, seq: s.seq };
    s.readCounts[chosen.id] = (Number(s.readCounts[chosen.id]) || 0) + 1;
    saveState(s);
    return {
      story: publicStory(chosen),
      totalApproved: totalApproved,
      remaining: Math.max(0, totalApproved - Object.keys(s.reads).length),
      seenCount: Object.keys(s.reads).length,
    };
  }

  function currentRead(s, storyId) {
    var ids = storyId ? [storyId] : Object.keys(s.reads);
    var best = null;
    ids.forEach(function (id) {
      var r = s.reads[id];
      if (!r || r.finishedAt) return;
      if (!best || (r.openedAt || '') > (best.openedAt || '')
        || ((r.openedAt || '') === (best.openedAt || '') && (r.seq || 0) > (best.seq || 0))) {
        best = { id: id, openedAt: r.openedAt || '', seq: r.seq || 0, page: r.lastPage || 1 };
      }
    });
    if (!best) return null;
    var st = storyById(best.id);
    if (!st) return null;
    return { story: publicStory(st), page: Math.max(1, Number(best.page) || 1), resumed: true };
  }

  function rereadOldest(s) {
    var candidates = Object.keys(s.reads).filter(function (id) {
      return storyById(id) && !s.reported[id];
    }).sort(function (a, b) {
      var ra = s.reads[a], rb = s.reads[b];
      if ((ra.openedAt || '') !== (rb.openedAt || '')) return (ra.openedAt || '') < (rb.openedAt || '') ? -1 : 1;
      return (ra.seq || 0) - (rb.seq || 0);
    });
    if (!candidates.length) return { story: null, reason: 'no_old', seenCount: Object.keys(s.reads).length };
    var id = candidates[0];
    s.seq = (Number(s.seq) || 0) + 1;
    s.reads[id].openedAt = nowIso();
    s.reads[id].finishedAt = null;
    s.reads[id].lastPage = 1;
    s.reads[id].seq = s.seq;
    saveState(s);
    return { story: publicStory(storyById(id)), page: 1, reread: true, seenCount: Object.keys(s.reads).length };
  }

  var SELF_HARM_RE = /\b(kill(?:ing)?\s+myself|kill(?:ing)?\s+me|suicid(?:e|al)|end(?:ing)?\s+(?:my\s+life|it\s+all)|want(?:ed|s)?\s+to\s+die|don'?t\s+want\s+to\s+(?:live|be\s+here)|do\s+not\s+want\s+to\s+(?:live|be\s+here)|self[-\s]?harm(?:ing)?|cut(?:ting)?\s+myself|hurt(?:ing)?\s+myself|overdos(?:e|ed|ing)|no\s+reason\s+to\s+live)\b/i;

  function route(urlString, init) {
    var parsed;
    try { parsed = new URL(urlString, window.location.href); } catch (err) { return null; }
    var path = parsed.pathname;
    if (path.indexOf('/api/') === -1) return null;
    // Normalise to the /api/... suffix so the preview also works from a project subpath.
    var idx = path.indexOf('/api/');
    path = path.slice(idx);
    var method = String((init && init.method) || 'GET').toUpperCase();
    var body = {};
    if (init && init.body) {
      try { body = JSON.parse(String(init.body)); } catch (err) { body = {}; }
    }
    var s = loadState();

    if (method === 'GET' && path === '/api/health') {
      return json(200, { ok: true, sqlite: false, preview: true, pages: seed.length, pending: s.pending.length });
    }

    if (method === 'GET' && path === '/api/stories/random') {
      return json(200, pickRandom(s));
    }

    if (method === 'GET' && path === '/api/stories/current') {
      var wanted = parsed.searchParams.get('story') || '';
      return json(200, currentRead(s, wanted) || { story: null });
    }

    if (method === 'GET' && path === '/api/stories/reread') {
      return json(200, rereadOldest(s));
    }

    var progress = path.match(/^\/api\/stories\/([A-Za-z0-9_-]{2,64})\/progress$/);
    if (method === 'POST' && progress) {
      var pr = s.reads[progress[1]];
      if (!pr) return json(404, { error: 'That page is not open.' });
      if (!pr.finishedAt) {
        pr.lastPage = Math.max(1, Math.min(9999, Math.floor(Number(body.page) || 1)));
        saveState(s);
      }
      return json(200, { ok: true, page: pr.lastPage });
    }

    var finish = path.match(/^\/api\/stories\/([A-Za-z0-9_-]{2,64})\/finish$/);
    if (method === 'POST' && finish) {
      var fr = s.reads[finish[1]];
      if (!fr) return json(404, { error: 'That page is not open.' });
      if (!fr.finishedAt) { fr.finishedAt = nowIso(); saveState(s); }
      return json(200, { ok: true, finished: true });
    }

    var report = path.match(/^\/api\/stories\/([A-Za-z0-9_-]{2,64})\/report$/);
    if (method === 'POST' && report) {
      if (!storyById(report[1])) return json(404, { error: 'That page is not in the book.' });
      if (s.reported[report[1]]) return json(429, { error: 'You already flagged this page. Thank you.' });
      s.reported[report[1]] = true;
      saveState(s);
      return json(200, { ok: true, message: 'Thank you. A keeper will look at this page.' });
    }

    if (method === 'POST' && path === '/api/stories') {
      var storyText = String((body && body.story) || '').trim();
      var title = String((body && body.title) || '').trim().slice(0, 60);
      var pen = String((body && body.penName) || 'A stranger').trim().slice(0, 24) || 'A stranger';
      var mood = ['ink', 'sepia', 'burgundy', 'midnight', 'moss'].indexOf(body && body.mood) >= 0 ? body.mood : 'ink';
      if (storyText.length < 30) return json(400, { errors: ['A page needs at least 30 characters.'] });
      var flagged = SELF_HARM_RE.test(title + '\n' + storyText);
      var id = 'preview_' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
      s.pending.push({ id: id, title: title || 'Untitled', penName: pen, mood: mood, story: storyText, createdAt: nowIso() });
      saveState(s);
      return json(201, {
        ok: true, id: id, no: seed.length + s.pending.length, pending: true, selfHarm: flagged,
        resources: flagged ? [
          { region: 'United States & Canada', detail: 'Call or text 988 (Suicide & Crisis Lifeline).' },
          { region: 'United Kingdom & Ireland', detail: 'Call Samaritans on 116 123, any time.' },
          { region: 'India', detail: 'Tele-MANAS 14416, or AASRA on +91 98204 66726.' },
          { region: 'Anywhere', detail: 'If you are in immediate danger, call your local emergency number.' },
        ] : [],
        message: 'Thank you. Your page is waiting for a read-through.',
        total: seed.length,
      });
    }

    return json(404, { error: 'Not found' });
  }

  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var mocked = route(url, init);
    if (mocked) return Promise.resolve(mocked);
    if (realFetch) return realFetch(input, init);
    return Promise.reject(new Error('fetch unavailable'));
  };
})();
