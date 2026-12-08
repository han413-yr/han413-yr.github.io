/* ---------------------------------------------------------------
   数据层：卡片、每日日志、队列生成、评分写回
   --------------------------------------------------------------- */
(function (g) {
  var KEY = 'nce.vocab.fsrs.v1';
  var DAY = 86400000;

  var DEFAULT_SETTINGS = {
    newLimit: 12,          // 每日新词上限
    reviewLimit: 120,      // 每日复习上限（与新词分开！）
    retention: 0.90,       // 目标记忆保持率
    autoSpeak: true,       // 自动发音
    newWhileBacklog: false,// 复习积压时是否仍推新词
    theme: 'light'
  };

  var S = {
    deck: [], byId: {}, db: null, storageOK: true, warned: false
  };

  /* ---------- 时间工具 ---------- */
  function dayStart(ts) {
    var d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime();
  }
  function dayKey(ts) {
    var d = new Date(ts);
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  function endOfDay(ts) { return dayStart(ts) + DAY - 1; }

  /* ---------- 持久化 ---------- */
  function freshDB() {
    return { v: 1, created: Date.now(), settings: Object.assign({}, DEFAULT_SETTINGS), cards: {}, days: {} };
  }

  function emptyCard(id) {
    return { id: id, state: 'new', due: 0, S: 0, D: 0, reps: 0, lapses: 0,
             last: 0, lastR: 0, hist: [] };
  }

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { S.storageOK = false; }
    var db = null;
    if (raw) { try { db = JSON.parse(raw); } catch (e) { db = null; } }
    S.db = db || freshDB();
    if (!S.db.cards) S.db.cards = {};
    if (!S.db.days) S.db.days = {};
    S.db.settings = Object.assign({}, DEFAULT_SETTINGS, S.db.settings || {});
    // 词库可能扩充：为新词补卡片，不删除已有进度
    S.deck.forEach(function (w) {
      if (!S.db.cards[w.w]) S.db.cards[w.w] = emptyCard(w.w);
    });
    save();
  }

  function save() {
    if (!S.storageOK) return false;
    try { localStorage.setItem(KEY, JSON.stringify(S.db)); return true; }
    catch (e) { S.storageOK = false; return false; }
  }

  /* ---------- 每日日志 ---------- */
  function today() {
    var k = dayKey(Date.now());
    if (!S.db.days[k]) {
      S.db.days[k] = { new: 0, rev: 0, again: 0, hard: 0, good: 0, correct: 0, wrong: 0, ms: 0 };
    }
    return S.db.days[k];
  }

  /* ---------- 查询 ---------- */
  function cards() {
    return S.deck.map(function (w) { return S.db.cards[w.w]; });
  }

  function counts() {
    var now = Date.now(), eod = endOfDay(now);
    var due = [], fresh = 0, mastered = 0, learning = 0, lapsed = [];
    cards().forEach(function (c) {
      if (c.state === 'new') { fresh++; return; }
      if (c.due <= eod) due.push(c);
      if (c.S >= 21 && c.reps >= 3) mastered++; else learning++;
      if (c.lapses > 0) lapsed.push(c);
    });
    due.sort(function (a, b) { return a.due - b.due; });
    var d = today();
    return {
      due: due, dueCount: due.length, freshLeft: fresh,
      mastered: mastered, learning: learning,
      lapsed: lapsed,
      todayNew: d.new, todayRev: d.rev,
      newLeft: Math.max(0, S.db.settings.newLimit - d.new),
      revLeft: Math.max(0, S.db.settings.reviewLimit - d.rev),
      streak: streak(),
      daysActive: Object.keys(S.db.days).filter(function (k) {
        var x = S.db.days[k]; return x && (x.new + x.rev) > 0;
      }).length
    };
  }

  function streak() {
    var n = 0, t = Date.now();
    for (var i = 0; i < 400; i++) {
      var k = dayKey(t - i * DAY), d = S.db.days[k];
      var active = d && (d.new + d.rev) > 0;
      if (active) n++;
      else if (i > 0) break;          // 今天还没开始不算断
    }
    return n;
  }

  /* ---------- 队列 ---------- */
  function buildQueue() {
    var eod = endOfDay(Date.now());
    var st = S.db.settings, d = today();
    var c = counts();

    var revQuota = Math.max(0, st.reviewLimit - d.rev);
    var newQuota = Math.max(0, st.newLimit - d.new);

    var due = c.due.slice(0, revQuota);
    var backlog = c.dueCount - due.length;   // 超出上限、今天做不完的复习
    var fresh = [];
    if (newQuota > 0 && (backlog <= 0 || st.newWhileBacklog)) {
      fresh = S.deck.filter(function (w) { return S.db.cards[w.w].state === 'new'; })
                    .slice(0, newQuota)
                    .map(function (w) { return S.db.cards[w.w]; });
    }

    var items = due.map(function (c) { return { id: c.id, kind: 'review' }; })
      .concat(fresh.map(function (c) { return { id: c.id, kind: 'new' }; }));
    return { items: items, backlog: backlog, dueTotal: c.dueCount, newQuota: newQuota };
  }

  /* ---------- 评分写回 ---------- */
  function grade(id, rating, correct, type, kind) {
    var c = S.db.cards[id];
    if (!c) return null;
    var now = Date.now();
    var r = FSRS.review(c, rating, now, S.db.settings.retention);

    var wasNew = (c.state === 'new');
    c.S = r.S; c.D = r.D; c.due = r.due; c.state = r.state;
    c.reps = (c.reps || 0) + 1;
    c.last = now; c.lastR = rating;
    if (rating === 1) c.lapses = (c.lapses || 0) + 1;

    c.hist = c.hist || [];
    c.hist.push([now, rating, correct ? 1 : 0, type]);
    if (c.hist.length > 80) c.hist = c.hist.slice(-80);

    var d = today();
    if (kind === 'new' || wasNew) d.new++; else d.rev++;
    if (rating === 1) d.again++; else if (rating === 2) d.hard++; else d.good++;
    if (correct) d.correct++; else d.wrong++;

    save();
    return { S: c.S, D: c.D, due: c.due, state: c.state, ivl: r.ivl, wasNew: wasNew };
  }

  /* 只把到期时间改成现在，保留稳定度／难度等记忆参数 */
  function requeue(id) {
    var c = S.db.cards[id];
    if (!c) return;
    c.due = Date.now();
    c.state = c.S ? 'review' : 'new';
    save();
  }

  function resetWord(id) {
    var c = S.db.cards[id];
    if (!c) return;
    S.db.cards[id] = emptyCard(id);
    save();
  }

  function resetAll() {
    var keep = S.db.settings;
    S.db = freshDB();
    S.db.settings = keep;
    S.deck.forEach(function (w) { S.db.cards[w.w] = emptyCard(w.w); });
    save();
  }

  /* ---------- 统计 ---------- */
  function stats() {
    var c = counts();
    var total = S.deck.length;
    var reps = 0, lapses = 0, learned = 0;
    cards().forEach(function (x) {
      reps += x.reps || 0; lapses += x.lapses || 0;
      if (x.reps > 0) learned++;
    });
    var acc = { correct: 0, wrong: 0 };
    Object.keys(S.db.days).forEach(function (k) {
      acc.correct += S.db.days[k].correct || 0;
      acc.wrong += S.db.days[k].wrong || 0;
    });
    return {
      total: total, learned: learned, newCount: total - learned,
      mastered: c.mastered, learning: c.learning,
      dueToday: c.dueCount, todayNew: c.todayNew, todayRev: c.todayRev,
      streak: c.streak, daysActive: c.daysActive,
      reps: reps, lapses: lapses,
      forgetRate: reps ? (lapses / reps) : 0,
      accuracy: (acc.correct + acc.wrong) ? acc.correct / (acc.correct + acc.wrong) : 0,
      reviews: acc.correct + acc.wrong
    };
  }

  function forecast(days) {
    days = days || 14;
    var out = [], base = dayStart(Date.now());
    for (var i = 0; i < days; i++) out.push({ date: base + i * DAY, n: 0 });
    cards().forEach(function (c) {
      if (c.state === 'new' || !c.due) return;
      var idx = Math.floor((dayStart(c.due) - base) / DAY);
      if (idx >= 0 && idx < days) out[idx].n++;
    });
    return out;
  }

  function history(days) {
    days = days || 84;
    var out = [], base = dayStart(Date.now());
    for (var i = days - 1; i >= 0; i--) {
      var ts = base - i * DAY;
      var d = S.db.days[dayKey(ts)];
      out.push({ date: ts, n: d ? (d.new + d.rev) : 0 });
    }
    return out;
  }

  function dayStats(ts) {
    var d = S.db.days[dayKey(ts)];
    return d || { new: 0, rev: 0, again: 0, hard: 0, good: 0, correct: 0, wrong: 0, ms: 0 };
  }

  /* ---------- 导入导出 ---------- */
  function exportJSON() { return JSON.stringify(S.db, null, 1); }
  function importJSON(text) {
    var obj = JSON.parse(text);
    if (!obj || !obj.cards || !obj.days) throw new Error('格式不对：缺少 cards / days');
    S.db = obj;
    S.db.settings = Object.assign({}, DEFAULT_SETTINGS, obj.settings || {});
    save();
    return true;
  }

  function setSetting(k, v) { S.db.settings[k] = v; save(); }

  g.Store = {
    S: S,
    init: function (deck) {
      S.deck = deck;
      S.byId = {};
      deck.forEach(function (w) { S.byId[w.w] = w; });
      load();
      return S.db;
    },
    card: function (id) { return S.db.cards[id]; },
    word: function (id) { return S.byId[id]; },
    counts: counts, buildQueue: buildQueue, grade: grade,
    resetWord: resetWord, requeue: requeue, resetAll: resetAll,
    stats: stats, forecast: forecast, history: history, dayStats: dayStats,
    today: today, dayKey: dayKey, endOfDay: endOfDay, dayStart: dayStart,
    exportJSON: exportJSON, importJSON: importJSON,
    setSetting: setSetting, save: save,
    settings: function () { return S.db.settings; }
  };
})(window);
