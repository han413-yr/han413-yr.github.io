/* ---------------------------------------------------------------
   界面层：视图渲染 + 交互
   --------------------------------------------------------------- */
(function () {
  'use strict';
  var DECK = window.DECK || [];
  Store.init(DECK);

  var App = { view: 'home', session: null, browse: { q: '', filter: 'all' }, lastStudyScroll: 0 };

  /* ---------------- 小工具 ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function barH(n, max) { return n ? Math.max(8, Math.round(n / max * 100)) : 2; }
  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function fullDate(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 · ' + WEEK[d.getDay()];
  }
  function md(ts) { var d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function dueText(ts) {
    if (!ts) return '—';
    var diff = ts - Date.now();
    if (diff <= 0) return '现在';
    if (diff < 3600000) return Math.max(1, Math.round(diff / 60000)) + ' 分钟后';
    if (diff < 86400000) return '今天';
    var d = Math.round(diff / 86400000);
    return d <= 60 ? d + ' 天后' : md(ts);
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, 2400);
  }

  /* ---------------- 图标 ---------------- */
  function ico(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4.5 9.2v5.6h3.6L13 18.6V5.4L8.1 9.2H4.5z"/><path d="M16.2 9.1a4.2 4.2 0 0 1 0 5.8"/>' +
      '<path d="M18.8 6.6a7.6 7.6 0 0 1 0 10.8"/></svg>';
  }
  function sayBtn(cls, label, size) {
    return '<button class="' + cls + '" data-act="say">' + ico(size) + (label ? '<span>' + label + '</span>' : '') + '</button>';
  }

  /* ---------------- 发音（Web Speech TTS） ---------------- */
  var voice = null;
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var vs = window.speechSynthesis.getVoices() || [];
    var gb = vs.filter(function (v) { return /en[-_]GB/i.test(v.lang); })[0];
    var any = vs.filter(function (v) { return /^en/i.test(v.lang); })[0];
    voice = gb || any || null;
  }
  if (window.speechSynthesis) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }
  function speak(text) {
    if (!window.speechSynthesis) { toast('当前浏览器不支持语音合成，可先用音标跟读'); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-GB'; u.rate = 0.9; u.pitch = 1;
      if (voice) u.voice = voice;
      window.speechSynthesis.speak(u);
    } catch (e) { /* 静默失败 */ }
  }

  /* ---------------- 例句高亮 ---------------- */
  function hl(en, w) {
    var base = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var re = new RegExp('\\b(' + base + '(?:s|es|ed|d|ing|ies)?)\\b', 'ig');
    return esc(en).replace(re, function (m) { return '<mark>' + m + '</mark>'; });
  }

  /* ---------------- 导航 ---------------- */
  function go(view) {
    App.view = view;
    $$('.view').forEach(function (v) { v.classList.add('hidden'); });
    var el = $('#view-' + view);
    if (el) el.classList.remove('hidden');
    $$('#nav button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.nav === (view === 'study' ? 'home' : view));
    });
    if (view === 'home') renderHome();
    if (view === 'stats') renderStats();
    if (view === 'errors') renderErrors();
    if (view === 'browse') renderBrowse();
    if (view === 'study') renderStudy();
    if (view === 'settings') renderSettings();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------------- 首页 ---------------- */
  function renderHome() {
    var c = Store.counts(), s = Store.stats(), st = Store.settings();
    var q = Store.buildQueue();
    var todo = q.items.length;
    var fc = Store.forecast(14);
    var maxFc = Math.max.apply(null, fc.map(function (x) { return x.n; }).concat([1]));
    var dot = $('#errDot'); if (dot) dot.classList.toggle('on', c.lapsed.length > 0);

    var doneToday = c.todayNew + c.todayRev;
    var planToday = Math.min(c.dueCount, st.reviewLimit) + Math.min(c.newLeft, c.freshLeft);
    var pct = planToday ? Math.min(100, Math.round(doneToday / Math.max(1, planToday) * 100)) : (doneToday ? 100 : 0);

    var heroNum, heroSub;
    if (todo > 0) {
      heroNum = todo;
      heroSub = '复习 ' + Math.min(c.dueCount, c.revLeft) + ' 张 · 新词 ' + Math.min(c.newLeft, c.freshLeft) + ' 个';
    } else if (c.freshLeft === 0) {
      heroNum = '0';
      heroSub = '今天的量已经做完了，词库也全部学过一轮';
    } else {
      heroNum = '0';
      heroSub = '今天的复习清空了' + (c.newLeft === 0 ? '，新词额度也满了' : '，可以继续学新词');
    }

    var spark = fc.map(function (x, i) {
      return '<div class="col' + (i === 0 ? ' today' : '') + '">' +
        '<span class="n">' + (x.n || '') + '</span>' +
        '<i class="bar" style="height:' + barH(x.n, maxFc) + '%"></i>' +
        '<span class="x">' + md(x.date) + '</span></div>';
    }).join('');
    if (!fc.some(function (x) { return x.n; })) {
      spark = '<div style="align-self:stretch;width:100%;height:100%;display:flex;flex-direction:column;' +
        'align-items:center;justify-content:center;text-align:center;color:var(--ink3);font-size:12.5px;line-height:1.9">' +
        '<span>还没有排定的复习</span><span>学掉今天这批新词，到期预测就会出现在这里</span></div>';
    }

    $('#view-home').innerHTML =
      '<div class="hero">' +
        '<div class="hero-main">' +
          '<div class="hero-day">' + fullDate(Date.now()) + '</div>' +
          '<div class="hero-num">' + heroNum + '<small>' + (todo > 0 ? '张卡等你这轮做完' : '张卡') + '</small></div>' +
          '<p class="sub">' + heroSub + '</p>' +
          '<div class="hero-actions">' +
            '<button class="btn btn-primary" data-act="start"' + (todo ? '' : ' disabled') + '>' +
              (todo ? '开始今天的学习' : '今天已完成') + '</button>' +
            '<button class="btn btn-ghost" data-act="stats">看统计</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="stat-grid">' +
        stat('今日待复习', c.dueCount, '张', '已完成 ' + c.todayRev + ' / 上限 ' + st.reviewLimit, c.dueCount > st.reviewLimit) +
        stat('新词额度', c.newLeft, '个', '词库还剩 ' + c.freshLeft + ' 个未学') +
        stat('连续打卡', c.streak, '天', '累计学习 ' + c.daysActive + ' 天') +
        stat('已掌握', c.mastered, '词', '共 ' + s.total + ' 词 · 学习中 ' + c.learning, true) +
      '</div>' +

      '<div class="sec-title"><h2>今日进度</h2><span>' + doneToday + ' / ' + planToday + ' 张</span></div>' +
      '<div class="card" style="padding:16px 18px">' +
        '<div style="display:flex;justify-content:space-between;font-size:12.5px;color:var(--ink3)">' +
          '<span>新学 ' + c.todayNew + ' 个 · 复习 ' + c.todayRev + ' 张</span><span>' + pct + '%</span></div>' +
        '<div class="bar-line"><i style="width:' + pct + '%"></i></div>' +
      '</div>' +

      '<div class="sec-title"><h2>未来 14 天</h2><span>每天会到期的复习量</span></div>' +
      '<div class="two-col">' +
        '<div class="panel"><div class="panel-h"><b>到期预测</b><span>按当前间隔推算</span></div>' +
          '<div class="spark">' + spark + '</div>' +
          '<p class="sub" style="margin-top:10px">柱高＝当天到期张数。堆积超过复习上限时，系统会先停推新词。</p>' +
        '</div>' +
        '<div class="panel"><div class="panel-h"><b>这一轮怎么用</b><span>3 步</span></div>' +
          '<ul class="tips">' +
            '<li><b>先看词，再翻面。</b>新词只给拼写和音标，自己先猜意思，翻面核对，记忆更深。</li>' +
            '<li><b>三档评分是算法输入。</b>认识／模糊／不认识决定这张卡的下次到期时间，比答对答错更重要。</li>' +
            '<li><b>错了不用重来一遍。</b>打「不认识」的词会在本回合末尾再出现一次，同时重置间隔。</li>' +
          '</ul>' +
        '</div>' +
      '</div>' +
      (Store.S.storageOK ? '' :
        '<div class="storage-warn" style="margin-top:18px">⚠️ 浏览器阻止了本地存储，本次进度只在页面打开期间有效。建议用 Chrome／Edge 打开本地文件，或用导出功能备份。</div>');
  }

  function stat(k, v, unit, foot, hl) {
    return '<div class="stat' + (hl ? ' hl' : '') + '"><div class="stat-k">' + k + '</div>' +
      '<div class="stat-v">' + v + '<small>' + unit + '</small></div>' +
      '<div class="stat-f">' + (foot || '') + '</div></div>';
  }

  /* ---------------- 学习会话 ---------------- */
  function startSession() {
    var q = Store.buildQueue();
    if (!q.items.length) { toast('这一轮已经清空，明天再来'); return; }
    App.session = {
      items: q.items.map(function (it) {
        return { id: it.id, kind: it.kind, stage: 'ask', correct: null, type: null,
                 opts: null, answerIndex: -1, chosen: -1, repeats: 0, typed: null };
      }),
      idx: 0, done: 0, right: 0, start: Date.now(), r: { 1: 0, 2: 0, 3: 0 }, backlog: q.backlog
    };
    go('study');
  }

  function pickType(card) {
    if (!card.reps) return 'card';
    var h = 0;
    for (var i = 0; i < card.id.length; i++) h = (h * 31 + card.id.charCodeAt(i)) % 9973;
    var types = ['w2m', 'm2w', 'listen', 'spell'];
    return types[(h + card.reps * 7) % 4];
  }

  function buildOpts(w, mode) {
    var key = mode === 'cn' ? 'cn' : 'w';
    var seen = {}; seen[w[key]] = 1;
    var same = shuffle(DECK.filter(function (x) { return x.w !== w.w && x.pos === w.pos; }));
    var other = shuffle(DECK.filter(function (x) { return x.w !== w.w && x.pos !== w.pos; }));
    var cand = same.concat(other), out = [];
    for (var i = 0; i < cand.length && out.length < 3; i++) {
      var tx = cand[i][key];
      if (seen[tx]) continue;
      seen[tx] = 1; out.push({ id: cand[i].w, text: tx });
    }
    out.push({ id: w.w, text: w[key] });
    out = shuffle(out);
    return { opts: out, answerIndex: out.map(function (o) { return o.id; }).indexOf(w.w) };
  }

  function renderStudy() {
    var root = $('#view-study'), s = App.session;
    if (!s) {
      root.innerHTML = '<div class="empty"><b>还没有开始</b>点下面按钮，把这轮到期的词过一遍。' +
        '<div style="margin-top:18px"><button class="btn btn-primary" data-act="start">开始学习</button></div></div>';
      return;
    }
    if (s.idx >= s.items.length) { root.innerHTML = summaryHTML(s); return; }

    var item = s.items[s.idx], w = Store.word(item.id), card = Store.card(item.id);
    if (!w) { s.idx++; return renderStudy(); }
    if (!item.type) item.type = (item.kind === 'new' && !item.repeats) ? 'card' : pickType(card);

    var total = s.items.length, done = s.idx;
    var pct = Math.round(done / total * 100);

    var inner = (item.stage === 'reveal') ? revealHTML(item, w) : askHTML(item, w);

    root.innerHTML =
      '<div class="study-shell">' +
        '<div class="study-bar">' +
          '<div class="prog"><i style="width:' + pct + '%"></i></div>' +
          '<span class="cnt">' + (done + 1) + ' / ' + total + '</span>' +
          '<button class="quit" data-act="quit">结束</button>' +
        '</div>' +
        '<div class="q-card" ' + (item.stage === 'ask' && item.type === 'card' ? 'data-act="flip" style="cursor:pointer"' : '') + '>' +
          inner +
        '</div>' +
      '</div>';

    if (item.stage === 'ask' && item.type === 'spell') {
      var inp = $('#spellIn'); if (inp) inp.focus();
    }
    if (item.stage === 'ask' && item.type === 'listen' && Store.settings().autoSpeak) {
      setTimeout(function () { speak(w.w); }, 260);
    }
  }

  function tag(item) {
    var pill = item.kind === 'new' && !item.repeats ? '<span class="pill new">新词</span>' : '<span class="pill">复习</span>';
    var labels = { card: '词卡 · 翻面', w2m: '看词选义', m2w: '看义选词', listen: '听音辨词', spell: '拼写输入' };
    return '<div class="q-tag">' + pill + ' ' + labels[item.type] + '</div>';
  }

  function askHTML(item, w) {
    if (item.type === 'card') {
      return tag(item) +
        '<div class="q-center">' +
          '<div class="q-word">' + esc(w.w) + '</div>' +
          '<div class="q-ipa">/' + esc(w.ipa) + '/</div>' +
          '<div class="q-pos">' + esc(w.pos) + '</div>' +
          sayBtn('speaker', '听发音', 16) +
        '</div>' +
        '<div class="flip-hint">先自己回想意思，再点卡片翻面核对</div>';
    }

    if (item.type === 'spell') {
      return tag(item) +
        '<div class="q-center">' +
          '<div class="q-word cn">' + esc(w.cn) + '</div>' +
          '<div class="q-pos">' + esc(w.pos) + ' · /' + esc(w.ipa) + '/</div>' +
          sayBtn('speaker', '听发音', 16) +
        '</div>' +
        '<div class="spell-row">' +
          '<input id="spellIn" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="把这个词拼出来">' +
          '<button class="btn btn-primary" data-act="check">提交</button>' +
        '</div>' +
        '<div class="q-hint">' + w.w.length + ' 个字母，首字母 ' + w.w[0] +
          '　·　回车提交</div>';
    }

    if (item.type === 'listen') {
      if (!item.opts) { var b = buildOpts(w, 'en'); item.opts = b.opts; item.answerIndex = b.answerIndex; }
      return tag(item) +
        '<div class="q-center">' +
          sayBtn('speaker big', '', 34) +
          '<div class="q-hint">听发音，选出你听到的词（可重复播放）</div>' +
        '</div>' +
        '<div class="opts en">' + optsHTML(item) + '</div>';
    }

    var mode = item.type === 'w2m' ? 'cn' : 'en';
    if (!item.opts) { var b2 = buildOpts(w, mode); item.opts = b2.opts; item.answerIndex = b2.answerIndex; }

    if (item.type === 'm2w') {
      return tag(item) +
        '<div class="q-center">' +
          '<div class="q-word cn">' + esc(w.cn) + '</div>' +
          '<div class="q-pos">' + esc(w.pos) + '</div>' +
        '</div>' +
        '<div class="opts en">' + optsHTML(item) + '</div>';
    }

    return tag(item) +
      '<div class="q-center">' +
        '<div class="q-word">' + esc(w.w) + '</div>' +
        '<div class="q-ipa">/' + esc(w.ipa) + '/</div>' +
        '<div class="q-pos">' + esc(w.pos) + '</div>' +
        sayBtn('speaker', '听发音', 16) +
      '</div>' +
      '<div class="opts">' + optsHTML(item) + '</div>';
  }

  function optsHTML(item) {
    var keys = ['A', 'B', 'C', 'D'];
    return item.opts.map(function (o, i) {
      var cls = 'opt' + (item.type !== 'w2m' ? ' en' : '');
      if (item.stage === 'reveal') {
        if (i === item.answerIndex) cls += ' right';
        else if (i === item.chosen) cls += ' wrong';
      }
      var dis = item.stage === 'reveal' ? ' disabled' : '';
      return '<button class="' + cls + '" data-opt="' + i + '"' + dis + '>' +
        '<span class="k">' + keys[i] + '</span><span class="t">' + esc(o.text) + '</span></button>';
    }).join('');
  }

  function entryHTML(w) {
    var cols = (w.col || []).map(function (c) {
      var m = c.match(/^([A-Za-z][^一-龥]*?)(\s*[\u4e00-\u9fa5].*)$/);
      if (m) return '<span class="col-item"><b>' + esc(m[1]) + '</b>' + esc(m[2]) + '</span>';
      return '<span class="col-item">' + esc(c) + '</span>';
    }).join('');

    var ex = (w.ex || []).map(function (e) {
      return '<div class="ex"><div class="en">' + hl(e[0], w.w) + '</div>' +
             '<div class="zh">' + esc(e[1]) + '</div></div>';
    }).join('');

    var rows = '';
    rows += row('例句', ex);
    if (cols) rows += row('搭配', '<div class="col-list">' + cols + '</div>');
    if (w.forms) rows += row('词形', esc(w.forms));
    if (w.root) rows += row('词根', esc(w.root));
    if (w.syn && w.syn.length) rows += row('近义', '<div class="chip-list syn">' + w.syn.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>');
    if (w.ant && w.ant.length) rows += row('反义', '<div class="chip-list ant">' + w.ant.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('') + '</div>');

    return '<div class="entry">' +
      '<div class="entry-head">' +
        '<span class="entry-w">' + esc(w.w) + '</span>' +
        '<span class="entry-ipa">/' + esc(w.ipa) + '/</span>' +
        '<span class="entry-pos">' + esc(w.pos) + '</span>' +
        '<button class="mini" data-say="' + esc(w.w) + '" style="margin-left:auto">' + ico(14) + '　发音</button>' +
      '</div>' +
      '<div class="entry-cn">' + esc(w.cn) + '</div>' +
      rows +
      '<div class="entry-row"><div class="lab">课次</div><div class="val muted">Lesson ' + w.les + '　·　新概念英语第一册</div></div>' +
      '</div>';
  }
  function row(lab, val) {
    return '<div class="entry-row"><div class="lab">' + lab + '</div><div class="val">' + val + '</div></div>';
  }

  function revealHTML(item, w) {
    var verdict = '';
    if (item.type !== 'card') {
      if (item.correct) {
        verdict = '<div class="panel" style="background:var(--ok-soft);border-color:color-mix(in srgb,var(--ok) 30%,var(--line));padding:11px 14px;margin-bottom:16px;font-size:13px;color:var(--ok)">' +
          '✔ 答对了</div>';
      } else if (item.type === 'spell') {
        verdict = '<div class="panel" style="background:var(--danger-soft);border-color:color-mix(in srgb,var(--danger) 30%,var(--line));padding:11px 14px;margin-bottom:16px;font-size:13px;color:var(--danger)">' +
          '✘ 你拼的是「' + esc(item.typed || '（空）') + '」，正确拼写是 <b>' + esc(w.w) + '</b></div>';
      } else {
        verdict = '<div class="panel" style="background:var(--danger-soft);border-color:color-mix(in srgb,var(--danger) 30%,var(--line));padding:11px 14px;margin-bottom:16px;font-size:13px;color:var(--danger)">' +
          '✘ 选错了，正确答案是 <b>' + esc(item.opts[item.answerIndex].text) + '</b></div>';
      }
    }
    return '<div class="reveal">' + verdict + entryHTML(w) + rateBar(item) + '</div>';
  }

  function rateBar(item) {
    var sug = item.correct === false ? 1 : (item.correct ? 3 : 0);
    function c(v) { return 'rate' + (sug === v ? ' sg' : ''); }
    return '<div class="rate-bar">' +
      '<div class="rate-q">现在记得怎么样？这一下会决定它下次什么时候再出现</div>' +
      '<div class="rate-btns">' +
        '<button class="' + c(1) + '" data-rate="1"><b>不认识</b><span>10 分钟／明天</span></button>' +
        '<button class="' + c(2) + '" data-rate="2"><b>模糊</b><span>缩短间隔</span></button>' +
        '<button class="' + c(3) + '" data-rate="3"><b>认识</b><span>拉长间隔</span></button>' +
      '</div>' +
      '<div class="kb">键盘 1 / 2 / 3</div></div>';
  }

  /* ---------- 作答 ---------- */
  function curItem() {
    var s = App.session;
    return s && s.items[s.idx] ? s.items[s.idx] : null;
  }

  function flip() {
    var it = curItem(); if (!it || it.stage !== 'ask') return;
    it.stage = 'reveal'; renderStudy();
  }

  function chooseOpt(i) {
    var it = curItem(); if (!it || it.stage !== 'ask' || !it.opts) return;
    it.chosen = i;
    it.correct = (i === it.answerIndex);
    it.stage = 'reveal';
    renderStudy();
  }

  function normalize(s) {
    return String(s || '').toLowerCase().trim().replace(/\s+/g, ' ').replace(/[’']/g, "'");
  }

  function checkSpell() {
    var it = curItem(); if (!it || it.stage !== 'ask' || it.type !== 'spell') return;
    var inp = $('#spellIn'); if (!inp) return;
    var w = Store.word(it.id);
    var val = inp.value;
    it.typed = val;
    it.correct = normalize(val) === normalize(w.w);
    it.stage = 'reveal';
    renderStudy();
  }

  function rate(r) {
    var s = App.session, it = curItem();
    if (!s || !it || it.stage !== 'reveal') return;
    var ok = it.correct !== false;
    var res = Store.grade(it.id, r, ok, it.type, it.kind);
    s.done++; if (ok) s.right++; s.r[r]++;
    if (res) toast(r === 1 ? '这张 10 分钟后本回合再出现一次' : '下次复习：' + res.ivl + ' 天后');

    if (r === 1 && it.repeats < 1) {
      it.repeats = 1;
      s.items.push({ id: it.id, kind: 'review', stage: 'ask', correct: null, type: 'w2m',
                     opts: null, answerIndex: -1, chosen: -1, repeats: 1, typed: null });
    } else if (it.kind === 'new' && !it.repeats && r >= 2) {
      it.repeats = 1;
      s.items.splice(s.idx + 1, 0, { id: it.id, kind: 'review', stage: 'ask', correct: null,
        type: 'm2w', opts: null, answerIndex: -1, chosen: -1, repeats: 1, typed: null });
    }

    s.idx++;
    renderStudy();
  }

  function summaryHTML(s) {
    var total = s.done, acc = total ? Math.round(s.right / total * 100) : 0;
    var mins = Math.max(1, Math.round((Date.now() - s.start) / 60000));
    var c = Store.counts();
    var circ = 2 * Math.PI * 56;
    var dash = circ * acc / 100;
    var dist = total ? [s.r[1], s.r[2], s.r[3]].map(function (n) {
      return '<i style="width:' + (n / total * 100) + '%;background:' +
        (n === s.r[1] ? 'var(--danger)' : n === s.r[2] ? 'var(--amber)' : 'var(--ok)') + '"></i>';
    }).join('') : '';

    return '<div class="study-shell"><div class="q-card sum">' +
      '<div class="sum-ring"><svg width="132" height="132" viewBox="0 0 132 132">' +
        '<circle cx="66" cy="66" r="56" fill="none" stroke="var(--line2)" stroke-width="10"/>' +
        '<circle cx="66" cy="66" r="56" fill="none" stroke="var(--brand)" stroke-width="10" ' +
          'stroke-linecap="round" stroke-dasharray="' + dash + ' ' + circ + '"/>' +
      '</svg><span class="val">' + acc + '%</span></div>' +
      '<h2>这一轮结束了</h2>' +
      '<p class="sub">答题正确率 ' + acc + '%　·　平均 ' + Math.round((Date.now() - s.start) / Math.max(1, total) / 1000) + ' 秒一张</p>' +
      '<div class="sum-meta">' +
        '<div><b>' + total + '</b>过手张数</div>' +
        '<div><b>' + mins + '</b>用时（分钟）</div>' +
        '<div><b>' + (c.dueCount) + '</b>今天还剩待复习</div>' +
        '<div><b>' + (c.streak) + '</b>连续打卡（天）</div>' +
      '</div>' +
      '<div class="dist">' + dist + '</div>' +
      '<div class="legend" style="justify-content:center;margin-top:10px">' +
        '<span><i style="background:var(--danger)"></i>不认识 ' + s.r[1] + '</span>' +
        '<span><i style="background:var(--amber)"></i>模糊 ' + s.r[2] + '</span>' +
        '<span><i style="background:var(--ok)"></i>认识 ' + s.r[3] + '</span>' +
      '</div>' +
      '<div class="hero-actions" style="justify-content:center;margin-top:26px">' +
        '<button class="btn btn-primary" data-act="start">再来一轮</button>' +
        '<button class="btn btn-ghost" data-act="home">回到首页</button>' +
      '</div>' +
      (s.backlog > 0 ? '<p class="sub" style="margin-top:16px">还有 ' + s.backlog + ' 张复习超出今日上限，明天会优先推送。</p>' : '') +
    '</div></div>';
  }

  /* ---------------- 统计 ---------------- */
  function renderStats() {
    var st = Store.stats(), c = Store.counts();
    var total = st.total || 1;
    var pNew = st.newCount / total * 100, pLearn = st.learning / total * 100, pMast = st.mastered / total * 100;
    var fc = Store.forecast(14);
    var maxFc = Math.max.apply(null, fc.map(function (x) { return x.n; }).concat([1]));
    var hist = Store.history(84);
    var pad = (new Date(Date.now() - 83 * 86400000).getDay() + 6) % 7;
    var cells = '';
    for (var p = 0; p < pad; p++) cells += '<i class="pad"></i>';
    hist.forEach(function (h) {
      var lvl = h.n === 0 ? '' : h.n < 8 ? 'l1' : h.n < 20 ? 'l2' : h.n < 45 ? 'l3' : 'l4';
      cells += '<i class="' + lvl + '" title="' + md(h.date) + ' · ' + h.n + ' 张"></i>';
    });

    $('#view-stats').innerHTML =
      '<h1 class="h1">学习统计</h1>' +
      '<p class="sub">掌握度按稳定度分级：稳定度 ≥ 21 天且复习过 3 次以上算「已掌握」。</p>' +

      '<div class="grid-4" style="margin-top:18px">' +
        stat('已掌握', st.mastered, '词', Math.round(pMast) + '% 的词库') +
        stat('学习中', st.learning, '词', '见过但还没稳住') +
        stat('未开始', st.newCount, '词', '还没进过队列') +
        stat('今日到期', st.dueToday, '张', '已完成 ' + st.todayRev) +
      '</div>' +

      '<div class="sec-title"><h2>词库掌握度</h2><span>' + st.total + ' 词</span></div>' +
      '<div class="card" style="padding:18px">' +
        '<div class="mastery-bar">' +
          '<i style="width:' + pMast + '%;background:var(--brand)"></i>' +
          '<i style="width:' + pLearn + '%;background:var(--amber)"></i>' +
          '<i style="width:' + pNew + '%;background:var(--line)"></i>' +
        '</div>' +
        '<div class="legend">' +
          '<span><i style="background:var(--brand)"></i>已掌握 ' + st.mastered + '</span>' +
          '<span><i style="background:var(--amber)"></i>学习中 ' + st.learning + '</span>' +
          '<span><i style="background:var(--line)"></i>未开始 ' + st.newCount + '</span>' +
        '</div>' +
        '<div class="kv">' +
          '<div><b>' + (st.forgetRate * 100).toFixed(1) + '%</b>遗忘率（遗忘次数／复习次数）</div>' +
          '<div><b>' + (st.reviews ? Math.round(st.accuracy * 100) + '%' : '—') + '</b>累计答题正确率</div>' +
          '<div><b>' + st.reps + '</b>累计评分次数</div>' +
        '</div>' +
      '</div>' +

      '<div class="sec-title"><h2>未来 14 天到期</h2><span>提前看到堆积</span></div>' +
      '<div class="card" style="padding:18px 18px 14px">' +
        '<div class="spark">' + fc.map(function (x, i) {
          return '<div class="col' + (i === 0 ? ' today' : '') + '">' +
            '<span class="n">' + (x.n || '') + '</span>' +
            '<i class="bar" style="height:' + barH(x.n, maxFc) + '%"></i>' +
            '<span class="x">' + md(x.date) + '</span></div>';
        }).join('') + '</div>' +
      '</div>' +

      '<div class="sec-title"><h2>打卡热力图</h2><span>最近 12 周 · 每天过手张数</span></div>' +
      '<div class="card" style="padding:18px">' +
        '<div class="heat">' + cells + '</div>' +
        '<div class="legend" style="margin-top:12px">' +
          '<span>浅</span><i style="width:11px;height:11px;border-radius:2px;background:var(--line2);display:inline-block"></i>' +
          '<i style="width:11px;height:11px;border-radius:2px;background:color-mix(in srgb,var(--brand) 45%,var(--line2));display:inline-block"></i>' +
          '<i style="width:11px;height:11px;border-radius:2px;background:var(--brand);display:inline-block"></i>' +
          '<span>深　连续 ' + st.streak + ' 天 · 累计 ' + st.daysActive + ' 天</span>' +
        '</div>' +
      '</div>';
  }

  /* ---------------- 错词本 ---------------- */
  function renderErrors() {
    var c = Store.counts();
    var list = c.lapsed.slice().sort(function (a, b) { return (b.lapses || 0) - (a.lapses || 0); });
    var body;
    if (!list.length) {
      body = '<div class="empty"><b>错词本是空的</b>评过「不认识」的词会自动进来，这里也能一键把它重新排进今天的学习。</div>';
    } else {
      body = '<div class="row-list">' + list.map(function (card) {
        var w = Store.word(card.id);
        return '<div class="wrow">' +
          '<span class="w">' + esc(w.w) + '</span>' +
          '<span class="p">/' + esc(w.ipa) + '/</span>' +
          '<span class="c">' + esc(w.cn) + '</span>' +
          '<span class="meta">错 ' + (card.lapses || 0) + ' 次 · 复习 ' + card.reps + ' 次</span>' +
          '<span class="act">' +
            '<button class="mini solid" data-rejoin="' + card.id + '">重新加入学习</button>' +
            '<button class="mini" data-detail="' + card.id + '">看看</button>' +
            '<button class="mini danger" data-forget="' + card.id + '">移除</button>' +
          '</span></div>';
      }).join('') + '</div>';
    }

    $('#view-errors').innerHTML =
      '<h1 class="h1">错词本</h1>' +
      '<p class="sub">规则：评过「不认识」的词留在这里；「重新加入学习」会保留它的记忆参数，只把到期时间改成今天，立刻回到队列。</p>' +
      '<div class="toolbar" style="margin-top:18px">' +
        '<span class="sub">共 ' + list.length + ' 个词</span>' +
        '<button class="btn btn-ghost" style="height:34px;margin-left:auto" data-act="rejoinAll"' +
          (list.length ? '' : ' disabled') + '>全部重新加入</button>' +
      '</div>' + body;
  }

  /* ---------------- 词库 ---------------- */
  function cardState(card) {
    if (!card || card.state === 'new') return { k: 'new', t: '未学' };
    if (card.S >= 21 && card.reps >= 3) return { k: 'mast', t: '已掌握' };
    return { k: 'learn', t: '学习中' };
  }

  function renderBrowse() {
    var b = App.browse;
    var q = b.q.trim().toLowerCase();
    var list = DECK.filter(function (w) {
      var hit = !q || w.w.toLowerCase().indexOf(q) >= 0 || w.cn.indexOf(q) >= 0 ||
        (w.col || []).join(' ').toLowerCase().indexOf(q) >= 0;
      if (!hit) return false;
      var st = cardState(Store.card(w.w)).k;
      if (b.filter === 'all') return true;
      if (b.filter === 'wrong') return (Store.card(w.w).lapses || 0) > 0;
      return st === b.filter;
    });

    var filters = [['all', '全部'], ['new', '未学'], ['learn', '学习中'], ['mast', '已掌握'], ['wrong', '错词']];

    $('#view-browse').innerHTML =
      '<h1 class="h1">词库</h1>' +
      '<p class="sub">' + DECK.length + ' 个词条，全部来自新概念第一册第 1–49 课的核心实词。点一行看完整词条。</p>' +
      '<div class="toolbar" style="margin-top:16px">' +
        '<input class="search" id="browseQ" placeholder="搜单词、中文、搭配…" value="' + esc(b.q) + '">' +
        '<div class="filters">' + filters.map(function (f) {
          return '<button data-filter="' + f[0] + '"' + (b.filter === f[0] ? ' class="on"' : '') + '>' + f[1] + '</button>';
        }).join('') + '</div>' +
      '</div>' +
      '<p class="sub" style="margin-bottom:10px">' + list.length + ' 条</p>' +
      (list.length ? '<div class="row-list">' + list.map(function (w) {
        var card = Store.card(w.w), st = cardState(card);
        return '<div class="wrow" data-detail="' + w.w + '" style="cursor:pointer">' +
          '<span class="w">' + esc(w.w) + '</span>' +
          '<span class="p">/' + esc(w.ipa) + '/</span>' +
          '<span class="c">' + esc(w.pos) + ' ' + esc(w.cn) + '</span>' +
          '<span class="meta">' + st.t + (card.state !== 'new' ? ' · ' + dueText(card.due) : '') + '</span>' +
          '</div>';
      }).join('') + '</div>' : '<div class="empty"><b>没有匹配的词</b>换个关键词试试。</div>');
  }

  /* ---------------- 详情弹层 ---------------- */
  function openDetail(id) {
    var w = Store.word(id); if (!w) return;
    var card = Store.card(id), st = cardState(card);
    var meta = card.state === 'new' ? '还没学过' :
      '稳定度 ' + card.S.toFixed(1) + ' 天 · 难度 ' + card.D.toFixed(1) + ' / 10 · ' +
      '复习 ' + card.reps + ' 次 · 遗忘 ' + (card.lapses || 0) + ' 次 · 下次 ' + dueText(card.due);
    $('#modal-body').innerHTML = entryHTML(w) +
      '<div class="entry-row"><div class="lab">状态</div><div class="val">' + st.t + '　<span class="muted">' + meta + '</span></div></div>' +
      '<div class="hero-actions" style="margin-top:20px">' +
        '<button class="mini solid" data-rejoin="' + id + '">加入今天的学习</button>' +
        '<button class="mini" data-reset="' + id + '">重置这个词</button>' +
      '</div>';
    $('#modal').classList.remove('hidden');
  }
  function closeModal() { $('#modal').classList.add('hidden'); }

  /* ---------------- 设置 ---------------- */
  function renderSettings() {
    var st = Store.settings(), s = Store.stats();
    $('#view-settings').innerHTML =
      '<h1 class="h1">设置</h1>' +
      '<p class="sub">新词和复习的上限分开设，这是防止第 10 天堆出几百张待复习的关键。</p>' +

      '<div class="sec-title"><h2>每日节奏</h2></div>' +
      '<div class="card" style="padding:4px 18px">' +
        setRow('每日新词上限', '每天最多引入多少新词。词库剩 ' + s.newCount + ' 个未学', 'newLimit',
          '<input class="num" type="number" min="0" max="60" data-set="newLimit" value="' + st.newLimit + '">') +
        setRow('每日复习上限', '超出的复习顺延到明天，不会一次性全推给你', 'reviewLimit',
          '<input class="num" type="number" min="10" max="600" step="10" data-set="reviewLimit" value="' + st.reviewLimit + '">') +
        setRow('复习积压时仍推新词', '默认关闭：复习没做完就先不学新词，避免雪球越滚越大', 'newWhileBacklog',
          '<div class="switch' + (st.newWhileBacklog ? ' on' : '') + '" data-toggle="newWhileBacklog"></div>') +
        setRow('自动发音', '进入听力题和新词卡时自动读一遍', 'autoSpeak',
          '<div class="switch' + (st.autoSpeak ? ' on' : '') + '" data-toggle="autoSpeak"></div>') +
      '</div>' +

      '<div class="sec-title"><h2>记忆算法</h2><span>FSRS-5</span></div>' +
      '<div class="card" style="padding:4px 18px">' +
        setRow('目标记忆保持率', '越高间隔越短、复习越多。0.90 是常用平衡点', 'retention',
          '<select class="sel" data-set="retention">' +
            [0.80, 0.85, 0.90, 0.95].map(function (v) {
              return '<option value="' + v + '"' + (Math.abs(st.retention - v) < 0.001 ? ' selected' : '') +
                '>' + (v * 100).toFixed(0) + '%</option>';
            }).join('') + '</select>') +
        '<div class="set-row"><div class="lab"><b>当前参数</b>' +
          '<span>19 个权重为 FSRS-5 社区默认值；三档评分分别映射 Again / Hard / Good。' +
          '稳定度、难度、可提取性都会按公式实时更新，每个词有独立的到期时间。</span></div></div>' +
      '</div>' +

      '<div class="sec-title"><h2>数据</h2></div>' +
      '<div class="card" style="padding:4px 18px">' +
        '<div class="set-row"><div class="lab"><b>备份与恢复</b>' +
          '<span>' + (Store.S.storageOK ? '进度存在这台设备的浏览器里' : '当前无法写入本地存储') +
          '，换设备时用导出／导入 JSON 迁移。</span></div>' +
          '<div class="ctl"><button class="mini" data-act="export">导出</button>' +
          '<button class="mini" data-act="import">导入</button></div></div>' +
        '<div class="set-row"><div class="lab"><b>清空全部进度</b>' +
          '<span>卡片、日志、统计一起清空，词库不动。操作不可撤销。</span></div>' +
          '<div class="ctl"><button class="mini danger" data-act="resetAll">清空</button></div></div>' +
      '</div>' +

      '<div class="sec-title"><h2>词库</h2></div>' +
      '<div class="card" style="padding:4px 18px">' +
        '<div class="set-row"><div class="lab"><b>' + DECK.length + ' 个词条</b>' +
          '<span>新概念英语第一册 Lesson 1–49 核心词；每条含音标、词性、释义、1–2 条例句（中文对照）、常用搭配、词形变化、词根或构词说明、近反义词。</span></div></div>' +
        '<div class="set-row"><div class="lab"><b>扩充方式</b>' +
          '<span>词库在 data/deck.js，按同样的字段追加对象即可；新词会自动补进学习队列，不会影响已有进度。</span></div></div>' +
      '</div>' +
      '<p class="sub" style="margin-top:22px">发音用浏览器内置的 Web Speech API（英式语音优先），离线也能读。' +
      '若系统没装英文语音，可在系统设置里添加 English (United Kingdom)。</p>';
  }

  function setRow(title, desc, key, ctl) {
    return '<div class="set-row"><div class="lab"><b>' + title + '</b><span>' + desc + '</span></div>' +
      '<div class="ctl">' + ctl + '</div></div>';
  }

  /* ---------------- 事件绑定 ---------------- */
  function bindStatic() {
    $('#nav').addEventListener('click', function (e) {
      var b = e.target.closest('[data-nav]'); if (!b) return;
      go(b.dataset.nav);
    });
    $('#themeBtn').addEventListener('click', function () {
      var cur = Store.settings().theme === 'dark' ? 'light' : 'dark';
      Store.setSetting('theme', cur);
      document.documentElement.setAttribute('data-theme', cur);
    });
    $('#modalX').addEventListener('click', closeModal);
    $('#modal').addEventListener('click', function (e) {
      if (e.target.id === 'modal') closeModal();
    });

    /* 首页 / 错词本 / 词库 / 设置 的点击统一走 document（学习页由上面的监听器独占） */
    document.addEventListener('click', function (e) {
      if (e.target.closest('#view-study')) return;
      var t = e.target.closest('[data-act],[data-detail],[data-rejoin],[data-forget],[data-reset],[data-say]');
      if (!t) return;

      if (t.dataset.say) { speak(t.dataset.say); return; }
      if (t.dataset.detail) { openDetail(t.dataset.detail); return; }

      if (t.dataset.rejoin) {
        var id = t.dataset.rejoin;
        Store.requeue(id);
        toast('「' + id + '」已排进今天的学习');
        renderErrors(); renderHome(); closeModal();
        return;
      }

      if (t.dataset.forget) {
        if (confirm('把这个词从错词本移除？它的学习记录会保留。')) {
          var c = Store.card(t.dataset.forget);
          if (c) { c.lapses = 0; Store.save(); renderErrors(); }
        }
        return;
      }

      if (t.dataset.reset) {
        if (confirm('重置「' + t.dataset.reset + '」的学习记录？它会回到未学状态。')) {
          Store.resetWord(t.dataset.reset);
          toast('已重置');
          closeModal(); renderBrowse(); renderErrors();
        }
        return;
      }

      var act = t.dataset.act;
      if (act === 'start') { startSession(); }
      else if (act === 'stats') { go('stats'); }
      else if (act === 'home') { App.session = null; go('home'); }
      else if (act === 'rejoinAll') {
        var list = Store.counts().lapsed;
        if (!list.length) return;
        if (confirm('把 ' + list.length + ' 个错词全部重新排进今天？')) {
          list.forEach(function (c) { Store.requeue(c.id); });
          toast('已重新加入 ' + list.length + ' 个词');
          renderErrors(); renderHome();
        }
      }
      else if (act === 'export') { doExport(); }
      else if (act === 'import') { doImport(); }
      else if (act === 'resetAll') {
        if (confirm('确定清空全部学习进度？卡片、日志、统计都会归零，不可撤销。')) {
          Store.resetAll(); toast('已清空'); renderSettings(); renderHome();
        }
      }
    });

    /* 学习页 */
    $('#view-study').addEventListener('click', function (e) {
      var say = e.target.closest('[data-say]');
      if (say) { speak(say.dataset.say); return; }
      var t = e.target.closest('[data-opt],[data-rate],[data-act]');
      if (!t) return;
      if (t.dataset.opt !== undefined) { chooseOpt(+t.dataset.opt); return; }
      if (t.dataset.rate) { rate(+t.dataset.rate); return; }
      var act = t.dataset.act;
      if (act === 'say') {
        var it = curItem(); if (it) speak(Store.word(it.id).w);
      } else if (act === 'check') { checkSpell(); }
      else if (act === 'flip') { flip(); }
      else if (act === 'quit') {
        var s = App.session;
        if (s && s.idx < s.items.length) {
          if (!confirm('还剩 ' + (s.items.length - s.idx) + ' 张没做。退出后已评分的进度会保存，未做的下次还会出现。')) return;
        }
        App.session = null; go('home'); toast('进度已保存');
      }
      else if (act === 'start') { startSession(); }
      else if (act === 'home') { App.session = null; go('home'); }
    });

    $('#view-study').addEventListener('keydown', function (e) {
      if (e.target.id === 'spellIn' && e.key === 'Enter') { e.preventDefault(); checkSpell(); }
    });

    /* 词库搜索 & 筛选 */
    $('#view-browse').addEventListener('input', function (e) {
      if (e.target.id === 'browseQ') {
        App.browse.q = e.target.value;
        var pos = e.target.selectionStart;
        renderBrowse();
        var inp = $('#browseQ'); if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
      }
    });
    $('#view-browse').addEventListener('click', function (e) {
      var f = e.target.closest('[data-filter]');
      if (f) { App.browse.filter = f.dataset.filter; renderBrowse(); }
    });

    /* 设置项 */
    $('#view-settings').addEventListener('click', function (e) {
      var sw = e.target.closest('[data-toggle]');
      if (sw) {
        var k = sw.dataset.toggle, v = !Store.settings()[k];
        Store.setSetting(k, v); sw.classList.toggle('on', v);
        return;
      }
    });
    $('#view-settings').addEventListener('change', function (e) {
      var t = e.target.closest('[data-set]');
      if (!t) return;
      var k = t.dataset.set;
      var v = k === 'retention' ? parseFloat(t.value) : parseInt(t.value, 10);
      if (isNaN(v)) return;
      if (k === 'newLimit') v = Math.max(0, Math.min(60, v));
      if (k === 'reviewLimit') v = Math.max(10, Math.min(600, v));
      Store.setSetting(k, v);
      toast('已保存');
      renderSettings();
    });

    /* 键盘快捷键 */
    document.addEventListener('keydown', function (e) {
      if (App.view !== 'study' || !App.session) return;
      if (e.target.tagName === 'INPUT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var it = curItem(); if (!it) return;

      if (it.stage === 'ask') {
        if (it.type === 'card' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(); }
        else if (/^[1-4]$/.test(e.key) && it.opts) { e.preventDefault(); chooseOpt(+e.key - 1); }
      } else {
        if (/^[1-3]$/.test(e.key)) { e.preventDefault(); rate(+e.key); }
      }
    });

    /* 关闭弹层 */
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });
  }

  /* ---------------- 导入导出 ---------------- */
  function doExport() {
    var data = Store.exportJSON();
    var blob = new Blob([data], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'nce-vocab-progress-' + Store.dayKey(Date.now()) + '.json';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 600);
    toast('已导出备份文件');
  }

  function doImport() {
    var inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = function () {
      var f = inp.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          Store.importJSON(r.result);
          toast('导入成功');
          renderSettings(); renderHome();
        } catch (err) { alert('导入失败：' + err.message); }
      };
      r.readAsText(f);
    };
    inp.click();
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    var st = Store.settings();
    document.documentElement.setAttribute('data-theme', st.theme || 'light');
    bindStatic();
    var c = Store.counts();
    if (c.lapsed.length) $('#errDot').classList.add('on');
    go('home');
    if (!Store.S.storageOK) console.warn('[nce-vocab] localStorage 不可用，进度仅保存在内存');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
