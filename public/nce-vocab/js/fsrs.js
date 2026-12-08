/* ---------------------------------------------------------------
   FSRS-5（Free Spaced Repetition Scheduler v5）
   参考 open-spaced-repetition/py-fsrs 的公式与默认权重。
   只使用三档评分：1 = 不认识(Again) / 2 = 模糊(Hard) / 3 = 认识(Good)
   --------------------------------------------------------------- */
(function (g) {
  // 默认权重（FSRS-5，19 参数，社区训练所得）
  var W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604,
           0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605,
           2.2698, 0.2315, 2.9898, 0.51655, 0.6621];

  var DECAY = -0.5;
  var FACTOR = Math.pow(0.9, 1 / DECAY) - 1;   // ≈ 0.2346（19/81）
  var DAY = 86400000;
  var MIN_S = 0.01, MAX_S = 36500, MAX_IVL = 3650;

  function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }

  // 初始稳定度：评分 1/2/3 对应 w0/w1/w2
  function initS(r) { return clamp(W[r - 1], MIN_S, MAX_S); }

  // 初始难度：D0(G) = w4 - e^(w5*(G-1)) + 1
  function initD(r) { return clamp(W[4] - Math.exp(W[5] * (r - 1)) + 1, 1, 10); }
  var D0_EASY = W[4] - Math.exp(W[5] * 3) + 1;   // 难度回归的目标值（对应 Easy）

  // 难度更新：向 D0(Easy) 线性回归，再按评分调整
  function nextD(d, r) {
    var raw = d - W[6] * (r - 3);
    return clamp(W[7] * D0_EASY + (1 - W[7]) * raw, 1, 10);
  }

  // 可提取性：R(t,S) = (1 + FACTOR * t/S)^DECAY
  function retrievability(elapsedDays, S) {
    if (!S || S <= 0) return 0;
    return Math.pow(1 + FACTOR * Math.max(0, elapsedDays) / S, DECAY);
  }

  // 由稳定度反推间隔：I = S/FACTOR * (r^(1/DECAY) - 1)
  function intervalFromS(S, retention) {
    var r = clamp(retention || 0.9, 0.7, 0.98);
    var ivl = S / FACTOR * (Math.pow(r, 1 / DECAY) - 1);
    return clamp(Math.round(ivl), 1, MAX_IVL);
  }

  // 回忆成功后的稳定度增长
  function recallS(S, D, R, r) {
    var hard = (r === 2) ? W[15] : 1;
    var easy = (r >= 4) ? W[16] : 1;
    var inc = Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) *
              (Math.exp(W[10] * (1 - R)) - 1) * hard * easy;
    return clamp(S * (1 + inc), MIN_S, MAX_S);
  }

  // 遗忘后的稳定度
  function forgetS(S, D, R) {
    return clamp(W[11] * Math.pow(D, -W[12]) *
                 (Math.pow(S + 1, W[13]) - 1) *
                 Math.exp(W[14] * (1 - R)), MIN_S, MAX_S);
  }

  // 同一天内再次复习（elapsed < 1 天）的短时稳定度
  function shortS(S, r) {
    return clamp(S * Math.exp(W[17] * (r - 3 + W[18])), MIN_S, MAX_S);
  }

  /**
   * 核心：评一次分，返回新的调度状态
   * @param card   { S, D, last, reps }   last 为上次复习的时间戳（ms）
   * @param rating 1 / 2 / 3
   * @param now    当前时间戳（ms）
   * @param retention 目标记忆保持率
   */
  function review(card, rating, now, retention) {
    var isNew = !card.S || !card.last;
    var S, D, elapsed = null, R = null;

    if (isNew) {
      S = initS(rating);
      D = initD(rating);
    } else {
      elapsed = Math.max(0, (now - card.last) / DAY);
      if (rating === 1) {
        R = retrievability(elapsed, card.S);
        S = forgetS(card.S, card.D, R);
      } else if (elapsed < 1) {
        R = retrievability(elapsed, card.S);
        S = shortS(card.S, rating);
      } else {
        R = retrievability(elapsed, card.S);
        S = recallS(card.S, card.D, R, rating);
      }
      D = nextD(card.D || initD(3), rating);
    }

    var ivl, due, state;
    if (rating === 1) {
      ivl = 0;
      due = now + 10 * 60000;          // 10 分钟后（本回合会重新排到队尾）
      state = 'relearning';
    } else {
      ivl = intervalFromS(S, retention);
      due = now + ivl * DAY;
      state = 'review';
    }

    return {
      S: S, D: D, due: due, state: state,
      ivl: ivl, elapsed: elapsed, R: R
    };
  }

  g.FSRS = {
    review: review,
    retrievability: retrievability,
    intervalFromS: intervalFromS,
    weights: W,
    DAY: DAY
  };
})(window);
