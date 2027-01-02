/* BYC Hub: Home section ("what matters today"). Plain script, no build step. See docs/hub.md and docs/design.md.
   Market figures come from the public window.COMPASS_DATA (data.js, schema in CONTRACT.md); a field that is absent is
   not shown, never guessed. Books figures come through the shell's session and client (hubOnSession / hubClient),
   RLS-scoped to the signed-in user. This module never creates a Supabase client. */
(function () {
  'use strict';
  var UI = window.HubUI;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MAX_ENTITIES = 5;
  var user = null, booksState = { status: 'idle' }, seq = 0, live = null;
  var intra = null, pollTimer = null, onHome = false;
  var view = { asset: 'BTC', range: '1M' };
  var insightsWait = false;
  var loanSaved = null, loanOpen = false, stressLib = null;
  var RANGES = ['1D', '1W', '1M', '1Y', 'All'], RDAYS = { '1W': 7, '1M': 30, '1Y': 365 };
  var ASSETS = [['BTC', 'Bitcoin'], ['MSTR', 'Strategy'], ['STRC', 'Stretch preferred']];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function num(x) { if (x === null || x === undefined || x === '') return null; var n = Number(x); return isFinite(n) ? n : null; }

  /* ---------- pure formatting (exposed for tests) ---------- */
  function usd(n, dec) {
    n = num(n); if (n === null) return '';
    var d = dec === undefined ? 2 : dec;
    return (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function pct(n, dec) {
    n = num(n); if (n === null) return '';
    var s = Math.abs(n).toFixed(dec === undefined ? 2 : dec);
    return (n > 0 ? '+' : n < 0 ? '−' : '') + s + '%';
  }
  function dateLabel(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : '';
  }
  function ordinal(n) {
    var v = n % 100, s = ['th', 'st', 'nd', 'rd'];
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  // Whole days between an ISO date and today (local). null when the date is unusable.
  function ageDays(iso) { var a = isoMs(iso), b = isoMs(todayStr()); return isFinite(a) && isFinite(b) ? Math.round((b - a) / 86400000) : null; }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  // Close-to-close move from history: {price, prev, change} or null. Needs the last history point to be the signal's date.
  function dailyMove(data) {
    var sig = data && data.signal, h = data && data.history;
    var price = num(sig && sig.price);
    if (price === null) return null;
    var out = { price: price, asOf: sig.as_of || '', change: null };
    if (h && h.dates && h.price) {
      var i = h.dates.indexOf(sig.as_of);
      for (var j = i - 1; i > 0 && j >= 0; j--) {
        var p = num(h.price[j]);
        if (p) { out.change = (price / p - 1) * 100; break; }
      }
    }
    return out;
  }

  // Tile specs from data.js; only entries whose source fields exist.
  function tileSpecs(data) {
    var out = [], f = data && data.forecast, mk = data && data.markets;
    function k(n) { return '$' + (n / 1000).toFixed(1) + 'k'; }
    ['7', '30'].forEach(function (h) {
      var c = f && f.cones && f.cones[h];
      if (!c || num(c.q10) === null || num(c.q90) === null) return;
      var sub = num(c.q50) !== null ? 'Median ' + usd(c.q50, 0) + ' \u00b7 80% range' : '80% range';
      out.push({ href: '#/research', label: h + '-day forecast', value: k(c.q10) + ' \u2013 ' + k(c.q90), sub: sub, tone: '' });
    });
    var m = mk && mk.MSTR && mk.MSTR.gauge;
    if (m && m.type === 'mnav' && num(m.value) !== null) {
      var sub2 = num(m.pct_rank) !== null ? ordinal(Math.round(m.pct_rank * 100)) + ' percentile of its history' : '';
      if (mk.MSTR.last_date) sub2 = (sub2 ? sub2 + ' · ' : '') + 'close ' + dateLabel(mk.MSTR.last_date);
      out.push({ href: '#/research', label: 'MSTR mNAV', value: num(m.value).toFixed(2) + '×', sub: sub2, tone: '' });
    }
    var s = mk && mk.STRC && mk.STRC.gauge;
    if (s && s.type === 'par' && num(s.value) !== null) {
      var sub3 = num(mk.STRC.last_close) !== null ? 'Close ' + usd(mk.STRC.last_close) : '';
      if (num(s.effective_yield_pct) !== null) sub3 += (sub3 ? ' · ' : '') + s.effective_yield_pct.toFixed(1) + '% yield';
      out.push({ href: '#/research', label: 'STRC vs $100 par', value: pct(s.value, 2), sub: sub3, tone: '' });
    }
    return out.slice(0, 4);
  }


  // KPI strip specs: at most 4 compact tiles, each only when its source field exists. live = {price, change} or null.
  function kpiSpecs(data, lv) {
    var out = [], sig = data && data.signal, f = data && data.forecast;
    if (sig && num(sig.score) !== null) {
      out.push({ href: '#/research', label: 'Horizon score', value: num(sig.score).toFixed(1) + ' / 100', sub: sig.tier_label || '', tone: '' });
    }
    if (sig && num(sig.confluence) !== null && num(sig.confluence_total)) {
      out.push({ href: '#/research', label: 'Confluence', value: sig.confluence + ' of ' + sig.confluence_total, sub: 'metrics in their buy zone', tone: '' });
    }
    var c7 = f && f.cones && f.cones['7'];
    if (c7 && num(c7.q10) !== null && num(c7.q90) !== null) {
      out.push({ href: '#/research', label: '7-day forecast', value: '$' + (c7.q10 / 1000).toFixed(1) + 'k – $' + (c7.q90 / 1000).toFixed(1) + 'k',
        sub: num(c7.q50) !== null ? 'Median ' + usd(c7.q50, 0) + ' · 80% range' : '80% range', tone: '' });
    }
    return out;
  }

  // Daily series {t: seconds[], v: number[]} from a markets entry or from history; null when it does not exist.
  function dailySeries(data, key) {
    var d = null;
    if (key === 'BTC') {
      var h = data && data.history;
      d = h && h.dates && h.price ? { dates: h.dates, close: h.price } : null;
    } else {
      var m = data && data.markets && data.markets[key];
      d = m && m.daily ? m.daily : null;
    }
    if (!d || !d.dates || !d.close) return null;
    var t = [], v = [];
    for (var i = 0; i < d.dates.length; i++) {
      var x = num(d.close[i]), ms = Date.parse(d.dates[i] + 'T00:00:00Z');
      if (x !== null && x > 0 && isFinite(ms)) { t.push(ms / 1000); v.push(x); }
    }
    return t.length >= 2 ? { t: t, v: v } : null;
  }

  // Cut a series to a range ('1W','1M','1Y','All'); 1D uses the intraday series instead.
  function sliceRange(ser, range) {
    if (!ser || !RDAYS[range]) return ser;
    var cut = ser.t[ser.t.length - 1] - RDAYS[range] * 86400, i0 = 0;
    for (var j = ser.t.length - 1; j >= 0; j--) { if (ser.t[j] <= cut) { i0 = j; break; } }
    return { t: ser.t.slice(i0), v: ser.v.slice(i0) };
  }

  // Coinbase candle rows [time, low, high, open, close, volume] to the last 24h series {t, v, base}; null if unusable.
  function intradaySeries(rows) {
    if (!Array.isArray(rows)) return null;
    var r = rows.filter(function (x) { return x && num(x[0]) && num(x[3]) && num(x[4]); }).sort(function (a, b) { return a[0] - b[0]; });
    if (r.length < 12) return null;
    var last = r[r.length - 1][0];
    r = r.filter(function (x) { return x[0] >= last - 86400; });
    return { t: r.map(function (x) { return x[0]; }), v: r.map(function (x) { return +x[4]; }), base: +r[0][3] };
  }

  // Index of the point nearest to time x in a sorted t array.
  function nearest(t, x) {
    var lo = 0, hi = t.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (t[mid] <= x) lo = mid; else hi = mid; }
    return Math.abs(t[lo] - x) <= Math.abs(t[hi] - x) ? lo : hi;
  }

  // Books: reduce account_balances rows to {cash, btc, active}. Cash = asset accounts with subtype cash.
  function summarize(rows) {
    var cash = 0, btc = 0, active = false;
    (rows || []).forEach(function (r) {
      if (num(r.debits) || num(r.credits) || num(r.opening) || num(r.closing) || num(r.qty_closing)) active = true;
      if (r.type !== 'asset') return;
      if (r.subtype === 'cash') cash += num(r.closing) || 0;
      if (r.asset === 'BTC') btc += num(r.qty_closing) || 0;
    });
    return { cash: cash, btc: btc, active: active };
  }
  // Books: MSTR and STRC units, and the loan. Debt = liability accounts with subtype debt (credit-normal, so the closing
  // balance is negated, as the Books stress test does).
  function holdings(rows) {
    var mstr = 0, strc = 0, debt = 0;
    (rows || []).forEach(function (r) {
      if (r.type === 'liability' && r.subtype === 'debt') debt += -(num(r.closing) || 0);
      if (r.type !== 'asset') return;
      if (r.asset === 'MSTR') mstr += num(r.qty_closing) || 0;
      if (r.asset === 'STRC') strc += num(r.qty_closing) || 0;
    });
    return { mstr: mstr, strc: strc, debt: Math.max(debt, 0) };
  }

  /* ---------- AUM and loan health (pure; exposed for tests) ---------- */
  var LOAN_DEFAULTS = { planned: 30000, apr: 8.5, alert: 65, liq: 86, reserve: 3, strcYield: 12 };
  var TARGET_LTV = 45;   // house target, docs/treasury/loan-plan.md
  var LOAN_KEY = 'hub.loan';

  // Practice books never mix with real ones: once any real entity exists, Home counts only the real ones.
  // With practice entities alone, their numbers show and are labelled as practice.
  function scope(rows) {
    var real = (rows || []).filter(function (r) { return r.kind !== 'practice'; });
    return real.length ? { rows: real, practice: false } : { rows: rows || [], practice: !!(rows && rows.length) };
  }

  // Sum the per-entity book rows into one holdings object.
  function totals(rows) {
    var t = { cash: 0, btc: 0, mstr: 0, strc: 0, debt: 0, active: false };
    (rows || []).forEach(function (r) {
      t.cash += r.cash || 0; t.btc += r.btc || 0; t.mstr += r.mstr || 0; t.strc += r.strc || 0; t.debt += r.debt || 0;
      if (r.active) t.active = true;
    });
    return t;
  }

  // Latest price for MSTR and STRC from the daily closes in data.js; null when there is none (never guessed).
  function lastClose(data, key) {
    var m = data && data.markets && data.markets[key];
    var p = m && num(m.last_close);
    if (p === null && m && m.daily && m.daily.close && m.daily.close.length) p = num(m.daily.close[m.daily.close.length - 1]);
    return p;
  }
  function prices(data, lv) {
    var mv = dailyMove(data);
    return { BTC: lv && lv.price > 0 ? lv.price : (mv ? mv.price : null), MSTR: lastClose(data, 'MSTR'), STRC: lastClose(data, 'STRC') };
  }

  // AUM = quantity x latest price per asset. A missing price leaves that asset out and is named in `missing`.
  function aum(t, px) {
    var parts = [], total = 0, missing = [];
    [['BTC', t.btc], ['STRC', t.strc], ['MSTR', t.mstr]].forEach(function (a) {
      if (!(a[1] > 0)) return;
      var p = px[a[0]];
      if (!(p > 0)) { missing.push(a[0]); return; }
      var v = a[1] * p; total += v; parts.push({ key: a[0], qty: a[1], price: p, value: v });
    });
    parts.forEach(function (x) { x.share = total > 0 ? x.value / total : 0; });
    return { parts: parts, total: total, missing: missing };
  }

  // Merge saved terms over the defaults, keeping only sane numbers.
  function loanCfg(saved) {
    var c = {};
    Object.keys(LOAN_DEFAULTS).forEach(function (k) {
      var v = saved && num(saved[k]);
      c[k] = v !== null && v >= 0 ? v : LOAN_DEFAULTS[k];
    });
    // BTC pledged as collateral; null means "all the BTC on the books"
    var p = saved ? num(saved.pledged) : null;
    c.pledged = p !== null && p > 0 ? p : null;
    return c;
  }


  /* ---------- Insights (pure; exposed for tests). Rows are debit-positive account_balances rows; cents inside, dollars out. ---------- */
  function cents(x) { var n = Number(x); return isFinite(n) ? Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9)) : 0; }
  function nrm(r, f) { var v = cents(r[f]); return r.type === 'asset' || r.type === 'expense' ? v : 0 - v; }
  function isoUTC(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }
  function isoMs(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; }
  // The 3 full months before this one: {from: first day of the month 3 months back, to: last day of last month}.
  function priorWindow(today) {
    var ms = isoMs(today), d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth();
    return { from: isoUTC(Date.UTC(y, m - 3, 1)), to: isoUTC(Date.UTC(y, m, 0)) };
  }
  var DEADLINE_DAYS = 60, DEADLINE_MAX = 5;
  function insights(cur, prior, items, px, today) {
    var BC = window.BooksCore;
    if (!BC || typeof BC.navSummary !== 'function') throw new Error('Books maths did not load');
    cur = cur || []; prior = prior || [];
    var nav = BC.navSummary(cur, px || {}), win = priorWindow(today);
    var base = 0;
    prior.forEach(function (r) { if (r.type === 'asset') base += nrm(r, 'closing'); else if (r.type === 'liability') base -= nrm(r, 'closing'); });
    // Money members put in or took out since the base date is not performance, so it is left out of the change.
    // account_balances returns every account, so a base read without capital accounts means "unknown": no adjustment.
    var isCap = function (r) { return r.type === 'equity' && (r.subtype === 'capital' || r.subtype === 'distributions'); };
    var sumCap = function (rows) { return rows.filter(isCap).reduce(function (s, r) { return s + nrm(r, 'closing'); }, 0); };
    var flows = prior.some(isCap) ? sumCap(cur) - sumCap(prior) : 0;
    var amt = cents(nav.navNow) - base - flows;
    var change = { amount: amt / 100, pct: base > 0 ? amt / base * 100 : null, base: base / 100, baseDate: win.to, flows: flows / 100 };
    var carrying = 0, fair = 0, miss = [];
    BC.holdings(cur, px || {}).forEach(function (h) {
      if (h.fairValue === null) { if (miss.indexOf(h.asset) < 0) miss.push(h.asset); return; }
      carrying += cents(h.carrying); fair += cents(h.fairValue);
    });
    var cost = { carrying: carrying / 100, fair: fair / 100, diff: (fair - carrying) / 100, pct: carrying !== 0 ? (fair - carrying) / carrying * 100 : null, missing: miss };
    var cash = 0, exp = 0;
    cur.forEach(function (r) { if (r.type === 'asset' && r.subtype === 'cash') cash += nrm(r, 'closing'); });
    prior.forEach(function (r) { if (r.type === 'expense') exp += nrm(r, 'closing') - nrm(r, 'opening'); });
    var burn = exp / 3, runway = { cash: cash / 100, burn: burn / 100, months: null, reason: '' };
    if (burn > 0) runway.months = Math.round(Math.max(cash, 0) / burn * 10) / 10;
    else runway.reason = 'No expenses booked in the last 3 full months';
    var t0 = isoMs(today), due = [];
    (items || []).forEach(function (it) {
      if (!it || it.status !== 'open') return;
      var dd = Math.round((isoMs(it.due_date) - t0) / 86400000);
      if (isFinite(dd) && dd <= DEADLINE_DAYS) due.push({ id: it.id, entity_id: it.entity_id, title: it.title, category: it.category, due_date: it.due_date, daysLeft: dd });
    });
    due.sort(function (a, b) { return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0; });
    return { navNow: nav.navNow, missing: nav.missing, change: change, cost: cost, runway: runway,
      deadlines: { list: due.slice(0, DEADLINE_MAX), more: Math.max(0, due.length - DEADLINE_MAX) } };
  }

  // STRC pays on each business day (Strategy 424B5, Nov 2 2026; record dates daily). Next payout = the next weekday after
  // `now`; the payout covers every calendar day since the previous business day (3 on a Monday). Bank holidays are not modelled.
  function nextPayout(now) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    var prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    while (prev.getDay() === 0 || prev.getDay() === 6) prev.setDate(prev.getDate() - 1);
    return { date: d, days: Math.round((d - prev) / 86400000) };
  }

  // Loan health. loan = booked debt, else the planned loan from the terms. Collateral = the BTC pledged in the terms,
  // else all the BTC on the books (only pledged BTC protects the loan, so the terms should say how much it is). Same formulas as dashboard/stress.js.
  function loanHealth(cfg, t, px, a) {
    var booked = t.debt > 0, loan = booked ? t.debt : cfg.planned;
    var btc = cfg.pledged > 0 ? cfg.pledged : t.btc, price = px.BTC;
    if (!(loan > 0)) return { loan: 0, booked: false };
    var value = btc > 0 && price > 0 ? btc * price : 0, alert = cfg.alert / 100, liq = cfg.liq / 100;
    var ltv = value > 0 ? loan / value : null;
    var out = { loan: loan, booked: booked, ltv: ltv, value: value, alertLtv: alert, liqLtv: liq, btc: btc, pledged: cfg.pledged > 0,
      targetBtc: price > 0 ? loan / (price * TARGET_LTV / 100) : null };
    out.liqPrice = btc > 0 ? loan / (btc * liq) : null;
    out.alertPrice = btc > 0 ? loan / (btc * alert) : null;
    out.liqDrop = out.liqPrice && price > 0 ? 1 - out.liqPrice / price : null;
    out.alertDrop = out.alertPrice && price > 0 ? 1 - out.alertPrice / price : null;
    out.perDay = loan * cfg.apr / 100 / 365; out.perMonth = loan * cfg.apr / 100 / 12;
    out.reserveMonths = out.perMonth > 0 ? Math.max(t.cash, 0) / out.perMonth : null;
    out.strcMonth = t.strc > 0 && px.STRC > 0 ? t.strc * px.STRC * cfg.strcYield / 100 / 12 : 0;
    out.net = out.strcMonth - out.perMonth;
    var np = nextPayout(new Date());
    out.nextPayout = np.date; out.nextPayoutUsd = t.strc > 0 && px.STRC > 0 ? t.strc * px.STRC * cfg.strcYield / 100 / 365 * np.days : 0;
    out.status = loanStatus(ltv, alert, liq);
    return out;
  }
  function loanStatus(ltv, alert, liq) {
    if (ltv === null || ltv === undefined) return { label: 'No collateral', tone: 'dn' };
    if (ltv >= liq) return { label: 'Liquidation zone', tone: 'dn' };
    if (ltv >= alert) return { label: 'Alert', tone: 'dn' };
    if (ltv >= alert * 0.8) return { label: 'Watch', tone: 'warn' };
    return { label: 'Healthy', tone: 'up' };
  }

  // Stress rows: today, the forecast cones scaled to the live price (7, 30 and 90 day lows), and fixed drops.
  // A cone is a price at its horizon; the move q/price_at_origin is applied to the live BTC price.
  function stressRows(h, data, btcPrice, btc) {
    if (!(h && h.loan > 0 && btc > 0 && btcPrice > 0)) return [];
    var f = data && data.forecast, o = f && num(f.price_at_origin), out = [];
    function row(label, p) {
      var ltv = h.loan / (btc * p), st = loanStatus(ltv, h.alertLtv, h.liqLtv);
      var need = ltv >= h.liqLtv ? null : Math.max(0, h.loan / (h.alertLtv * p) - btc);
      out.push({ label: label, price: p, ltv: ltv, status: ltv >= h.liqLtv ? 'Liquidated' : st.label, tone: st.tone, need: need });
    }
    row('Today', btcPrice);
    if (f && f.cones && o > 0) {
      [['7', 'q10', '7-day low (1 in 10)'], ['30', 'q10', '30-day low (1 in 10)'], ['90', 'q10', '90-day low (1 in 10)'], ['90', 'q05', '90-day low (1 in 20)']].forEach(function (c) {
        var q = f.cones[c[0]] && num(f.cones[c[0]][c[1]]);
        if (q > 0) row(c[2], btcPrice * q / o);
      });
    }
    [0.5, 0.7].forEach(function (d) { row('BTC \u2212' + Math.round(d * 100) + '%', btcPrice * (1 - d)); });
    return out;
  }

  /* ---------- styles (tokens only) ---------- */
  var Q = 'section[data-route="home"] ';
  var CSS = [
    Q + '.home-wrap{max-width:1500px;margin:0 auto;display:flex;flex-direction:column;gap:24px;min-width:0}',
    Q + '.home-head h2{margin:0;font-size:20px;line-height:1.2;font-weight:700}',
    Q + '.home-head p{margin:4px 0 0;font-size:13px;color:var(--muted)}',
    Q + '.home-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}',
    Q + '.home-kpis a.hub-stat{padding:12px 16px}',
    Q + '.home-kpis .hub-stat .v{font-size:20px}',
    Q + '.home-kpis .hub-stat .s{font-size:12px;margin-top:2px}',
    Q + '.home-block h3{margin:0 0 8px;font-size:16px;line-height:1.2;font-weight:600;display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 12px}',
    Q + '.home-block h3 a{font-size:13px;font-weight:500;color:var(--blue);text-decoration:none}',
    Q + '.home-block h3 a:hover{text-decoration:underline}',
    Q + '.home-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin:0 0 12px}',
    Q + '.home-seg{display:inline-flex;background:var(--panel2);border:1px solid var(--line);border-radius:8px;overflow:hidden}',
    Q + '.home-seg button{font:inherit;font-size:13px;font-weight:600;background:transparent;color:var(--muted);border:0;border-right:1px solid var(--line);height:36px;min-width:44px;padding:0 14px;cursor:pointer}',
    Q + '.home-seg button:last-child{border-right:0}',
    Q + '.home-seg button:hover{color:var(--text)}',
    Q + '.home-seg button[aria-pressed="true"]{background:var(--sel);color:var(--text)}',
    Q + '.home-seg button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}',
    Q + '.home-seg button[hidden]{display:none}',
    Q + '.home-assets{display:flex}',
    Q + '.home-assets .home-seg{width:100%}',
    Q + '.home-assets .home-seg button{flex:1}',
    Q + '.home-cards{display:grid;grid-template-columns:minmax(0,1fr);gap:16px}',
    Q + '.home-card{display:none;flex-direction:column;min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}',
    Q + '.home-card.on{display:flex}',
    Q + '.home-card .top{display:flex;align-items:baseline;gap:8px;min-width:0}',
    Q + '.home-card .tk{font-size:14px;font-weight:700}',
    Q + '.home-card .nm{font-size:12px;color:var(--muted);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    Q + '.home-card .meta{margin-left:auto;font-size:12px;color:var(--dim);white-space:nowrap}',
    Q + '.home-card .meta.live::before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--green);margin-right:6px;vertical-align:1px}',
    Q + '.home-card .px{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 12px;margin-top:8px;min-height:32px}',
    Q + '.home-card .p{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:24px;font-weight:700;line-height:1.3;letter-spacing:-.01em}',
    Q + '.home-card .c{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:13px;font-weight:600;color:var(--muted)}',
    Q + '.home-card .c.up{color:var(--green)}',
    Q + '.home-card .c.dn{color:var(--red)}',
    Q + '.home-card .c em{font-style:normal;font-weight:400;color:var(--dim);margin-left:6px;font-family:inherit}',
    Q + '.home-ch{position:relative;height:180px;margin:12px 0 4px;touch-action:pan-y;cursor:crosshair}',
    Q + '.home-ch svg{display:block;width:100%;height:100%;overflow:visible}',
    Q + '.home-ch .ln{fill:none;stroke:var(--muted);stroke-width:2;stroke-linejoin:round;stroke-linecap:round;vector-effect:non-scaling-stroke}',
    Q + '.home-ch .ar{stroke:none;fill:var(--muted);opacity:.1}',
    Q + '.home-ch.up .ln{stroke:var(--green)} ' + Q + '.home-ch.up .ar{fill:var(--green)}',
    Q + '.home-ch.dn .ln{stroke:var(--red)} ' + Q + '.home-ch.dn .ar{fill:var(--red)}',
    Q + '.home-ch .gl{stroke:var(--line);stroke-width:1;vector-effect:non-scaling-stroke;stroke-dasharray:2 4}',
    Q + '.home-ch .cx{position:absolute;top:0;bottom:0;width:1px;background:var(--line-hi);pointer-events:none;display:none}',
    Q + '.home-ch .dt{position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:var(--text);border:2px solid var(--panel);pointer-events:none;display:none}',
    Q + '.home-ch.hov .cx,' + Q + '.home-ch.hov .dt{display:block}',
    Q + '.home-cap{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--dim);min-height:16px}',
    Q + '.home-chip{margin-top:12px;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel2);font-size:12px;line-height:1.5;color:var(--muted)}',
    Q + '.home-chip b{color:var(--text);font-weight:600;font-family:var(--mono);font-variant-numeric:tabular-nums}',
    Q + '.home-card .hub-notice{margin-top:12px}',
    Q + '.home-aum{display:flex;flex-direction:column;gap:12px}',
    Q + '.home-hero{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;min-width:0}',
    Q + '.home-hero .k{font-size:12px;color:var(--muted)}',
    Q + '.home-hero .v{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:32px;line-height:1.2;font-weight:700;margin-top:4px;overflow-wrap:anywhere}',
    Q + '.home-hero .s{font-size:12px;color:var(--muted);margin-top:4px}',
    Q + '.home-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
    Q + '.home-tile{display:block;min-width:0;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:12px 16px}',
    Q + '.home-tile .k{display:block;font-size:12px;color:var(--muted)}',
    Q + '.home-tile .v{display:block;font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:20px;font-weight:700;margin-top:2px;overflow-wrap:anywhere}',
    Q + '.home-tile .s{display:block;font-size:12px;color:var(--muted);margin-top:2px}',
    Q + '.home-loan{background:var(--panel);border:1px solid var(--line);border-radius:12px;min-width:0}',
    Q + '.home-loan-top{padding:16px 16px 12px}',
    Q + '.home-loan-top h3{margin:0 0 12px;font-size:16px;line-height:1.2;font-weight:600;display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap}',
    Q + '.home-badge{font-size:12px;font-weight:600;padding:2px 10px;border-radius:999px;border:1px solid var(--line);color:var(--muted)}',
    Q + '.home-badge.up{color:var(--green);border-color:var(--green)} ' + Q + '.home-badge.dn{color:var(--red);border-color:var(--red)} ' + Q + '.home-badge.warn{color:var(--text);border-color:var(--gold)}',
    Q + '.home-m{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}',
    Q + '.home-m>div{min-width:0}',
    Q + '.home-m .k{display:block;font-size:12px;color:var(--muted)}',
    Q + '.home-m .v{display:block;font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:18px;font-weight:700;margin-top:2px;overflow-wrap:anywhere}',
    Q + '.home-m .v.up{color:var(--green)} ' + Q + '.home-m .v.dn{color:var(--red)}',
    Q + '.home-m .s{display:block;font-size:12px;color:var(--dim);margin-top:2px}',
    Q + '.home-loan-quick{border-top:1px solid var(--line);padding-top:12px;margin-top:12px}',
    Q + '.home-bar2{margin:0}',
    Q + '.home-bar2 button{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:48px;padding:0 16px;font:inherit;font-size:14px;font-weight:600;color:var(--text);background:transparent;border:0;border-top:1px solid var(--line);border-radius:0 0 12px 12px;cursor:pointer;text-align:left}',
    Q + '.home-bar2 button:hover{background:var(--panel2)}',
    Q + '.home-bar2 button:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}',
    Q + '.home-bar2 .sum{margin-left:auto;font-family:var(--mono);font-size:13px;font-weight:400;color:var(--muted);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    Q + '.home-bar2 .chev{flex:none;width:8px;height:8px;border-right:2px solid var(--muted);border-bottom:2px solid var(--muted);transform:rotate(45deg);margin:-4px 4px 0 0}',
    Q + '.home-bar2 button[aria-expanded="true"] .chev{transform:rotate(-135deg);margin-top:4px}',
    Q + '.home-bar2 button[aria-expanded="true"] .sum{display:none}',
    Q + '.home-loan-body{padding:16px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:16px}',
    Q + '.home-loan-body[hidden]{display:none}',
    Q + '.home-terms{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
    Q + '.home-terms .hub-field{display:flex}',
    Q + '.home-terms .hub-field input{width:100%}',
    Q + '.home-st{width:100%;border-collapse:collapse;font-size:13px}',
    Q + '.home-st th,' + Q + '.home-st td{padding:8px 8px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}',
    Q + '.home-st th:first-child,' + Q + '.home-st td:first-child{text-align:left;white-space:normal}',
    Q + '.home-st th{font-size:12px;font-weight:500;color:var(--muted)}',
    Q + '.home-st td{font-family:var(--mono);font-variant-numeric:tabular-nums}',
    Q + '.home-st td:first-child{font-family:inherit}',
    Q + '.home-st td.up{color:var(--green)} ' + Q + '.home-st td.dn{color:var(--red)}',
    Q + '.home-stwrap{overflow-x:auto}',
    Q + '.home-note{margin:0;font-size:12px;color:var(--muted);line-height:1.5}',
    Q + '.home-actions{display:flex;flex-wrap:wrap;gap:8px}',
    Q + 'a.hub-btn{display:inline-flex;align-items:center;text-decoration:none}',
    '@media (max-width:640px){' + Q + '.home-ins{grid-template-columns:minmax(0,1fr)}' + Q + '.home-ins .home-tile .v{font-size:20px}}',
    Q + 'a.home-tile{text-decoration:none;color:inherit}',
    Q + 'a.home-tile:hover{border-color:var(--line-hi)}',
    Q + 'a.home-tile:focus-visible{outline:2px solid var(--blue);outline-offset:2px}',
    Q + '.home-dl{list-style:none;margin:0;padding:0;background:var(--panel);border:1px solid var(--line);border-radius:12px}',
    Q + '.home-dl li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;padding:12px 16px;border-top:1px solid var(--line);min-width:0}',
    Q + '.home-dl li:first-child{border-top:0}',
    Q + '.home-dl .t{font-size:14px;font-weight:600;min-width:0;overflow-wrap:anywhere}',
    Q + '.home-dl .e{display:block;font-size:12px;font-weight:400;color:var(--muted)}',
    Q + '.home-dl .w{font-size:13px;color:var(--muted);text-align:right}',
    Q + '.home-dl .w.late{color:var(--red);font-weight:600}',
    Q + '.home-sub{margin:16px 0 8px;font-size:14px;font-weight:600}',
    Q + '.home-foot{margin:0;font-size:12px;color:var(--dim);line-height:1.5}',
    '@media (max-width:640px){' + Q + '.home-kpis>a:last-child:nth-child(odd){grid-column:1/-1}}',
    '@media (min-width:641px){' + Q + '.home-kpis{grid-template-columns:repeat(3,minmax(0,1fr))}' + Q + '.home-tiles{grid-template-columns:repeat(3,minmax(0,1fr))}' + Q + '.home-m{grid-template-columns:repeat(4,minmax(0,1fr))}' + Q + '.home-terms{grid-template-columns:repeat(3,minmax(0,1fr))}}',
    '@media (min-width:1100px){' + Q + '.home-assets{display:none}' + Q + '.home-cards{grid-template-columns:repeat(3,minmax(0,1fr))}' + Q + '.home-card{display:flex}}',
    '@media (max-width:640px){' + Q + '.home-tile{padding:12px 10px}' + Q + '.home-tile .v{font-size:15px}' + Q + '.home-bar2 button{font-size:14px}' + Q + '.home-bar2 button>span:first-child{flex:none}' + Q + '.home-kpis .hub-stat .v{font-size:17px}' + Q + '.home-bar>.home-seg{display:flex;width:100%}' + Q + '.home-bar>.home-seg button{flex:1;min-width:0;padding:0}' + Q + '.home-seg button{height:44px}' + Q + '.home-card{padding:16px 12px}}',
    // html body prefix is needed: the design layer in index.html sets .home-seg button{height:32px} at higher specificity.
    '@media (max-width:640px){html body ' + Q + '.home-seg button{height:44px}html body ' + Q + '.home-block h3 a,html body ' + Q + '.home-quick a{display:inline-flex;align-items:center;min-height:44px}}'
  ].join('\n');
  function injectStyles() {
    if (document.getElementById('hub-home-css')) return;
    var st = el('style'); st.id = 'hub-home-css'; st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }

  /* ---------- views ---------- */
  var root = null;

  function kpis(data) {
    var specs = kpiSpecs(data, live);
    if (!specs.length) return null;
    var box = el('div', 'home-block'), h = el('h3'), g = el('div', 'hub-stats home-kpis');
    h.appendChild(el('span', '', 'Horizon signal'));
    var more = el('a', '', 'Open Research'); more.href = '#/research'; h.appendChild(more);
    box.appendChild(h);
    specs.forEach(function (t) { g.appendChild(UI.statTile(t)); });
    box.appendChild(g);
    return box;
  }


  /* ---------- AUM and loan health views ---------- */
  function loadLoanCfg() {
    if (loanSaved) return loanSaved;
    var v = null;
    try { v = JSON.parse(localStorage.getItem(LOAN_KEY) || 'null'); } catch (e) { v = null; }
    try { loanOpen = localStorage.getItem(LOAN_KEY + '.open') === '1'; } catch (e) { loanOpen = false; }
    loanSaved = loanCfg(v && typeof v === 'object' ? v : null);
    return loanSaved;
  }
  function saveLoanCfg() { try { localStorage.setItem(LOAN_KEY, JSON.stringify(loanSaved)); } catch (e) { /* storage unavailable */ } }
  function clearLoanCfg() { loanSaved = null; try { localStorage.removeItem(LOAN_KEY); localStorage.removeItem(LOAN_KEY + '.open'); } catch (e) { /* storage unavailable */ } }

  function booksReady() { return user && booksState.status === 'ready' && booksState.rows.length; }

  function metric(label, value, sub, tone) {
    var d = el('div');
    d.appendChild(el('span', 'k', label));
    d.appendChild(el('span', 'v' + (tone ? ' ' + tone : ''), value));
    if (sub) d.appendChild(el('span', 's', sub));
    return d;
  }
  function qty(n, key) { return key === 'BTC' ? n.toFixed(4) : n.toLocaleString('en-US', { maximumFractionDigits: 2 }); }

  // The close date behind a holding's value; '' when it is the live price.
  function closeDate(data, key) {
    if (key === 'BTC') return live ? '' : (data && data.signal && data.signal.as_of) || '';
    var m = data && data.markets && data.markets[key];
    return (m && m.last_date) || '';
  }

  function aumView(data) {
    var box = el('div', 'home-block home-aum'), st = booksState;
    var h = el('h3'); h.appendChild(el('span', '', 'Assets under management'));
    var more = el('a', '', 'Open Books'); more.href = '#/books'; h.appendChild(more);
    box.appendChild(h);
    if (!user || st.status === 'idle' || st.status === 'loading') { box.appendChild(UI.notice({ kind: 'loading', text: 'Loading your holdings…' })); return box; }
    if (st.status === 'error') { box.appendChild(UI.notice({ kind: 'error', text: 'Holdings need your books, which did not load. Retry under Books below.' })); return box; }
    var sc = scope(st.rows), t = totals(sc.rows), a = aum(t, prices(data, live));
    if (sc.practice) box.appendChild(el('p', 'home-note', 'Practice books: these are not real holdings.'));
    if (!a.parts.length) {
      box.appendChild(UI.notice({ kind: 'empty', text: 'No BTC, STRC or MSTR on the books yet, so there is nothing to value. Post your holdings in Books.' }));
      return box;
    }
    var hero = el('div', 'home-hero');
    hero.appendChild(el('div', 'k', 'Total AUM'));
    hero.appendChild(el('div', 'v', usd(a.total, 0)));
    var net = t.debt > 0 ? 'Net of the ' + usd(t.debt, 0) + ' loan: ' + usd(a.total - t.debt, 0) : (t.cash > 0 ? 'Plus ' + usd(t.cash, 0) + ' cash, not counted above' : '');
    if (a.missing.length) net += (net ? ' · ' : '') + 'No price for ' + a.missing.join(', ') + ', left out';
    if (net) hero.appendChild(el('div', 's', net));
    box.appendChild(hero);
    var g = el('div', 'home-tiles');
    a.parts.forEach(function (x) {
      var tile = el('div', 'home-tile');
      tile.appendChild(el('span', 'k', x.key === 'BTC' ? 'Bitcoin' : x.key));
      tile.appendChild(el('span', 'v', usd(x.value, 0)));
      tile.appendChild(el('span', 's', qty(x.qty, x.key) + ' ' + x.key + ' \u00b7 ' + Math.round(x.share * 100) + '% of AUM'));
      var cd = closeDate(data, x.key); if (cd) tile.appendChild(el('span', 's', 'At the ' + dateLabel(cd) + ' close'));
      g.appendChild(tile);
    });
    box.appendChild(g);
    return box;
  }


  /* ---------- Insights view ---------- */
  function signed(n, dec) { return (n > 0 ? '▲ ' : n < 0 ? '▼ ' : '') + usd(Math.abs(n), dec); }
  // A linked tile in the AUM tile style (not .hub-stat, which the Horizon signal strip owns on Home).
  function insightTile(o) {
    var a = el('a', 'home-tile'); a.href = o.href;
    a.appendChild(el('span', 'k', o.label)); a.appendChild(el('span', 'v', o.value));
    if (o.sub) a.appendChild(el('span', 's', o.sub));
    return a;
  }
  function insightsView(data) {
    var box = el('div', 'home-block'), st = booksState;
    var h = el('h3'); h.appendChild(el('span', '', 'Insights'));
    var more = el('a', '', 'Open Books'); more.href = '#/books'; h.appendChild(more);
    box.appendChild(h);
    if (!user || st.status === 'idle' || st.status === 'loading') { box.appendChild(UI.notice({ kind: 'loading', text: 'Loading your insights…' })); return box; }
    if (st.status === 'error') {
      // the Books block below already offers Try again for a failed books read; only the new 3-month read gets its own button
      box.appendChild(UI.notice({ kind: 'error', text: 'Insights need your books, which did not load.', action: st.priorFailed ? { label: 'Try again', onClick: function () { loadBooks(true); } } : null }));
      return box;
    }
    if (!window.BooksCore && document.readyState !== 'complete') {
      // books-core.js loads after this file; wait for it instead of flashing an error
      if (!insightsWait) { insightsWait = true; window.addEventListener('load', function () { insightsWait = false; render(); }); }
      box.appendChild(UI.notice({ kind: 'loading', text: 'Loading your insights…' })); return box;
    }
    var ins, today = todayStr(), names = {};
    scope(st.rows).rows.forEach(function (r) { names[r.id] = r.name; });
    try { ins = insights(st.cur, st.prior, st.items.filter(function (it) { return names[it.entity_id]; }), prices(data, live), today); }
    catch (e) { box.appendChild(UI.notice({ kind: 'error', text: 'Insights could not be worked out: ' + msg(e), action: { label: 'Try again', onClick: function () { loadBooks(true); } } })); return box; }
    var g = el('div', 'home-tiles home-ins'), ch = ins.change, cv = ins.cost, rw = ins.runway;
    var navSub = ch.amount === 0 ? 'No change' : signed(ch.amount, 0) + (ch.pct === null ? '' : ' (' + pct(ch.pct, 1).replace(/^[+−]/, '') + ')');
    navSub += ' vs book NAV at ' + dateLabel(ch.baseDate);
    if (ch.flows) navSub += ', not counting ' + usd(Math.abs(ch.flows), 0) + (ch.flows > 0 ? ' members put in' : ' paid out to members');
    if (ins.missing.length) navSub += ' · No price for ' + ins.missing.join(', ') + ', at book value';
    g.appendChild(insightTile({ href: '#/books/treasury', label: 'NAV', value: usd(ins.navNow, 0), sub: navSub }));
    var cvSub = 'Book ' + usd(cv.carrying, 0) + ' · Fair ' + usd(cv.fair, 0);
    if (cv.missing.length) cvSub += ' · No price for ' + cv.missing.join(', ') + ', left out';
    g.appendChild(insightTile({ href: '#/books/treasury', label: 'Cost vs fair value',
      value: (cv.diff > 0 ? '+' : cv.diff < 0 ? '−' : '') + usd(Math.abs(cv.diff), 0) + (cv.pct === null ? '' : ' (' + pct(cv.pct, 1) + ')'), sub: cvSub }));
    g.appendChild(insightTile({ href: '#/books/statements', label: 'Cash runway',
      value: rw.months === null ? 'n/a' : rw.months.toFixed(1) + ' months',
      sub: rw.months === null ? rw.reason : usd(rw.cash, 0) + ' cash · ' + usd(rw.burn, 0) + '/month burn (3-mo avg)' }));
    box.appendChild(g);
    box.appendChild(el('h4', 'home-sub', 'Deadlines'));
    if (st.itemsError) {
      box.appendChild(UI.notice({ kind: 'error', text: 'Deadlines did not load: ' + st.itemsError, action: { label: 'Try again', onClick: function () { loadItems(); } } }));
    } else if (!ins.deadlines.list.length) {
      box.appendChild(UI.notice({ kind: 'empty', text: 'No open deadlines in the next ' + DEADLINE_DAYS + ' days.' }));
    } else {
      var ul = el('ul', 'home-dl');
      ins.deadlines.list.forEach(function (d) {
        var li = el('li'), t = el('span', 't', d.title);
        if (names[d.entity_id]) t.appendChild(el('span', 'e', names[d.entity_id]));
        li.appendChild(t);
        var late = d.daysLeft < 0, n = Math.abs(d.daysLeft);
        var when = late ? n + (n === 1 ? ' day' : ' days') + ' overdue' : d.daysLeft === 0 ? 'today' : 'in ' + n + (n === 1 ? ' day' : ' days');
        li.appendChild(el('span', 'w' + (late ? ' late' : ''), dateLabel(d.due_date) + ' · ' + when));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      if (ins.deadlines.more > 0) box.appendChild(el('p', 'home-note', '+ ' + ins.deadlines.more + ' more due in the next ' + DEADLINE_DAYS + ' days'));
    }
    return box;
  }

  function loadStress() {
    if (window.drawdownStats) return Promise.resolve();
    if (!stressLib) stressLib = new Promise(function (res) {
      var sc = document.createElement('script'); sc.src = 'stress.js';
      sc.onload = res; sc.onerror = function () { stressLib = null; res(); };
      document.head.appendChild(sc);
    });
    return stressLib;
  }

  function loanView(data) {
    if (!booksReady()) return null;
    var cfg = loadLoanCfg(), t = totals(scope(booksState.rows).rows), px = prices(data, live);
    var box = el('div', 'home-block');
    var card = el('div', 'home-loan'), top = el('div', 'home-loan-top');
    var body = el('div', 'home-loan-body'); body.id = 'homeLoanBody'; body.hidden = !loanOpen;
    var h3 = el('h3'); h3.appendChild(el('span', '', 'Loan health'));
    var badge = el('span', 'home-badge'); badge.hidden = true; h3.appendChild(badge);
    top.appendChild(h3);
    var metrics = el('div', 'home-m'), quick = el('div', 'home-m home-loan-quick');
    top.appendChild(metrics); top.appendChild(quick);
    card.appendChild(top);

    var bar = el('h4', 'home-bar2'), btn = el('button'); btn.type = 'button';
    btn.setAttribute('aria-controls', 'homeLoanBody'); btn.setAttribute('aria-expanded', loanOpen ? 'true' : 'false');
    btn.appendChild(el('span', '', 'Stress test'));
    var sum = el('span', 'sum'); btn.appendChild(sum); btn.appendChild(el('span', 'chev')); bar.appendChild(btn);
    card.appendChild(bar); card.appendChild(body);
    btn.addEventListener('click', function () {
      loanOpen = !loanOpen; btn.setAttribute('aria-expanded', loanOpen ? 'true' : 'false'); body.hidden = !loanOpen;
      try { localStorage.setItem(LOAN_KEY + '.open', loanOpen ? '1' : '0'); } catch (e) { /* storage unavailable */ }
      if (loanOpen) loadStress().then(paint);
    });

    var termsBox = el('div', 'home-terms');
    var FIELDS = [['planned', 'Planned loan (USD)', t.debt > 0 ? 'Books show a loan, so this is ignored' : ''], ['pledged', 'BTC pledged', t.btc > 0 ? 'All on the books (' + qty(t.btc, 'BTC') + ')' : 'For example 1.5'], ['apr', 'Loan APR %', ''], ['alert', 'Alert LTV %', ''],
      ['liq', 'Liquidation LTV %', ''], ['reserve', 'Interest reserve (months)', ''], ['strcYield', 'STRC yield %', '']];
    FIELDS.forEach(function (f) {
      var lab = el('label', 'hub-field'); lab.appendChild(el('span', '', f[1]));
      var inp = el('input'); inp.type = 'number'; inp.min = '0'; inp.step = 'any'; inp.setAttribute('inputmode', 'decimal'); inp.id = 'homeLoan-' + f[0];
      if (f[2]) inp.placeholder = f[2];
      inp.value = cfg[f[0]] === null ? '' : String(cfg[f[0]]);
      inp.addEventListener('input', function () { var v = parseFloat(inp.value); 
        if (f[0] === 'pledged') loanSaved.pledged = isFinite(v) && v > 0 ? v : null;
        else loanSaved[f[0]] = isFinite(v) && v >= 0 ? v : LOAN_DEFAULTS[f[0]];
        saveLoanCfg(); paint(); });
      lab.appendChild(inp); termsBox.appendChild(lab);
    });
    var tbl = el('div', 'home-stwrap'), hist = el('p', 'home-note'), foot = el('p', 'home-note');
    foot.textContent = 'Defaults: Coinbase lends USDC against BTC at up to 75% LTV, liquidates near 86%, variable APR about 8 to 9% with daily accrual and no term (third-party sources, not Coinbase’s own terms; confirm before borrowing). Alert LTV is our own line, not Coinbase’s. Terms stay in this browser only.';
    body.appendChild(termsBox); body.appendChild(tbl); body.appendChild(hist); body.appendChild(foot);

    function paint() {
      var c = loanSaved, lh = loanHealth(c, t, px);
      metrics.textContent = ''; quick.textContent = ''; tbl.textContent = ''; hist.textContent = '';
      if (!(lh.loan > 0)) {
        badge.hidden = true; sum.textContent = 'No loan yet';
        metrics.style.display = 'block'; quick.style.display = 'none';
        metrics.appendChild(el('p', 'home-note', 'No loan on the books. Open the stress test and enter a planned loan to preview LTV, liquidation price and the interest you would carry.'));
        return;
      }
      var target = lh.targetBtc ? 'At ' + usd(px.BTC, 0) + ' a BTC, a ' + usd(lh.loan, 0) + ' loan needs ' + lh.targetBtc.toFixed(2) + ' BTC pledged to start at the ' + TARGET_LTV + '% target.' : '';
      if (lh.ltv === null && !lh.booked) {
        // a plan with nothing behind it yet is not an alarm: say what it would take and how to preview it
        badge.hidden = false; badge.textContent = 'Planned'; badge.className = 'home-badge';
        metrics.style.display = 'block'; quick.style.display = 'none'; sum.textContent = 'Preview';
        metrics.appendChild(el('p', 'home-note', (target ? target + ' ' : '') + 'Interest would be about ' + usd(lh.perMonth, 0) + ' a month at ' + c.apr + '% APR. Open the stress test and type the BTC you would pledge to see the liquidation price.'));
        tbl.appendChild(el('p', 'home-note', 'Type the BTC you would pledge above to stress the loan.'));
        return;
      }
      metrics.style.display = ''; quick.style.display = '';
      badge.hidden = false; badge.textContent = lh.status.label; badge.className = 'home-badge ' + lh.status.tone;
      var drop = function (d) { return d !== null && d !== undefined ? '−' + Math.round(d * 100) + '% from now' : ''; };
      metrics.appendChild(metric('LTV', lh.ltv === null ? 'n/a' : (lh.ltv * 100).toFixed(1) + '%', (lh.booked ? 'Loan ' : 'Planned ') + usd(lh.loan, 0) + ' on ' + qty(lh.btc, 'BTC') + ' BTC' + (lh.pledged ? ' pledged' : ''), lh.status.tone === 'up' ? 'up' : lh.status.tone === 'dn' ? 'dn' : ''));
      metrics.appendChild(metric('Liquidation price', lh.liqPrice ? usd(lh.liqPrice, 0) : 'n/a', drop(lh.liqDrop) + (lh.liqDrop !== null ? ' at ' + c.liq + '% LTV' : '')));
      metrics.appendChild(metric('Alert price', lh.alertPrice ? usd(lh.alertPrice, 0) : 'n/a', drop(lh.alertDrop) + (lh.alertDrop !== null ? ' at ' + c.alert + '% LTV' : '')));
      var rm = lh.reserveMonths, rtone = rm === null || (!lh.booked && rm < c.reserve) ? '' : rm >= c.reserve ? 'up' : 'dn';
      metrics.appendChild(metric('Interest reserved', rm === null ? 'n/a' : rm.toFixed(1) + ' months', usd(Math.max(t.cash, 0), 0) + ' cash · target ' + c.reserve, rtone));
      quick.appendChild(metric('Interest per day', usd(lh.perDay, 0), usd(lh.perMonth, 0) + ' a month at ' + c.apr + '% APR'));
      quick.appendChild(metric('Next STRC payout', lh.nextPayoutUsd > 0 ? MONTHS[lh.nextPayout.getMonth()] + ' ' + lh.nextPayout.getDate() : 'n/a', lh.nextPayoutUsd > 0 ? 'About ' + usd(lh.nextPayoutUsd, 0) + ' · paid each business day' : 'No STRC on the books'));
      quick.appendChild(metric('STRC income per month', lh.strcMonth > 0 ? usd(lh.strcMonth, 0) : 'n/a', lh.strcMonth > 0 ? 'at ' + c.strcYield + '% yield, estimate' : 'No STRC on the books'));
      quick.appendChild(metric('Net carry per month', lh.strcMonth > 0 ? (lh.net >= 0 ? '+' : '−') + usd(Math.abs(lh.net), 0) : 'n/a', 'STRC income minus interest', lh.strcMonth > 0 ? (lh.net >= 0 ? 'up' : 'dn') : ''));
      var rows = stressRows(lh, data, px.BTC, lh.btc);
      var worst = rows.filter(function (r) { return /90-day low \(1 in 10\)/.test(r.label); })[0];
      sum.textContent = lh.liqPrice ? 'Liquidates at ' + usd(lh.liqPrice, 0) + (worst ? ' · 90-day low ' + (worst.ltv * 100).toFixed(0) + '% LTV' : '') : lh.ltv === null ? 'No BTC pledged' : 'LTV ' + (lh.ltv * 100).toFixed(0) + '%';
      if (!rows.length) { tbl.appendChild(el('p', 'home-note', 'Needs BTC on the books and a BTC price to stress the loan.')); return; }
      var tb = el('table', 'home-st'), hd = el('tr');
      ['Scenario', 'BTC', 'LTV', 'Status', 'BTC to add'].forEach(function (x) { hd.appendChild(el('th', '', x)); });
      tb.appendChild(el('thead')).appendChild(hd);
      var tbd = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr');
        tr.appendChild(el('td', '', r.label)); tr.appendChild(el('td', '', usd(r.price, 0)));
        tr.appendChild(el('td', '', (r.ltv * 100).toFixed(1) + '%'));
        tr.appendChild(el('td', r.tone === 'up' ? 'up' : r.tone === 'dn' ? 'dn' : '', r.status));
        tr.appendChild(el('td', '', r.need === null ? '–' : r.need > 0 ? r.need.toFixed(3) : '0'));
        tbd.appendChild(tr);
      });
      tb.appendChild(tbd); tbl.appendChild(tb);
      var cap = el('p', 'home-note', 'Forecast rows use the 7, 30 and 90 day cones, moved to the live BTC price. “1 in 10” is the 10th percentile. “BTC to add” restores the alert LTV.' + (target ? ' ' + target : ''));
      tbl.appendChild(cap);
      if (loanOpen && window.drawdownStats && lh.liqDrop > 0 && data && data.history && data.history.price) {
        var h0 = data.history, i0 = 0;
        for (var q = 0; q < h0.dates.length; q++) { if (h0.dates[q] >= '2017-01-01') { i0 = q; break; } }
        var d = window.drawdownStats(h0.price, lh.liqDrop, i0);
        hist.textContent = 'History: BTC has sat at least ' + Math.round(lh.liqDrop * 100) + '% below its prior high on ' + (d.share * 100).toFixed(1) + '% of days since 2017, for up to ' + (d.longestDays / 365.25).toFixed(1) + ' years in a row.';
      }
    }
    paint();
    if (loanOpen) loadStress().then(paint);
    box.appendChild(card);
    return box;
  }

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function stamp(t, withTime) {
    var d = new Date(t * 1000), day = MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
    if (!withTime) return day;
    var h = d.getHours(), m = ('0' + d.getMinutes()).slice(-2);
    return MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + (h % 12 || 12) + ':' + m + (h < 12 ? ' AM' : ' PM');
  }
  function money(key, v) { return usd(v, key === 'BTC' && v >= 1000 ? 0 : 2); }

  // The series a card shows for the chosen range, plus its base value for the change figure.
  function cardSeries(data, key) {
    var r = view.range, ser;
    if (r === '1D') {
      if (key !== 'BTC' || !intra) { r = '1W'; ser = sliceRange(dailySeries(data, key), r); return ser && { t: ser.t, v: ser.v, base: ser.v[0], range: r, intraday: false }; }
      return { t: intra.t, v: intra.v, base: intra.base, range: '1D', intraday: true };
    }
    ser = sliceRange(dailySeries(data, key), r);
    return ser && { t: ser.t, v: ser.v, base: ser.v[0], range: r, intraday: false };
  }

  function chartBox(key, ser, onHover) {
    var W = 600, H = 180, PAD = 8, n = ser.t.length;
    var logY = ser.range === 'All' && Math.min.apply(null, ser.v) > 0;
    function ty(v) { return logY ? Math.log(v) : v; }
    var lo = Infinity, hi = -Infinity, i;
    for (i = 0; i < n; i++) { var y0 = ty(ser.v[i]); if (y0 < lo) lo = y0; if (y0 > hi) hi = y0; }
    if (hi === lo) { hi += 1; lo -= 1; }
    var t0 = ser.t[0], span = (ser.t[n - 1] - t0) || 1;
    function px(t) { return (t - t0) / span * W; }
    function py(v) { return PAD + (1 - (ty(v) - lo) / (hi - lo)) * (H - 2 * PAD); }
    var d = '';
    for (i = 0; i < n; i++) d += (i ? 'L' : 'M') + px(ser.t[i]).toFixed(1) + ' ' + py(ser.v[i]).toFixed(1);
    var change = ser.v[n - 1] - ser.base;
    var box = el('div', 'home-ch ' + (change > 0 ? 'up' : change < 0 ? 'dn' : ''));
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', key + ' price, ' + ser.range + ': from ' + money(key, ser.v[0]) + ' to ' + money(key, ser.v[n - 1]));
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    [0.25, 0.5, 0.75].forEach(function (f) { svg.appendChild(svgEl('line', { 'class': 'gl', x1: 0, x2: W, y1: (f * H).toFixed(1), y2: (f * H).toFixed(1) })); });
    svg.appendChild(svgEl('path', { 'class': 'ar', d: d + 'L' + W + ' ' + H + 'L0 ' + H + 'Z' }));
    svg.appendChild(svgEl('path', { 'class': 'ln', d: d }));
    box.appendChild(svg);
    var cx = el('div', 'cx'), dt = el('div', 'dt'); box.appendChild(cx); box.appendChild(dt);
    function at(ev) {
      var r = box.getBoundingClientRect();
      if (!r.width) return;
      var f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      var k = nearest(ser.t, t0 + f * span), xf = (ser.t[k] - t0) / span;
      cx.style.left = (xf * 100) + '%';
      dt.style.left = (xf * 100) + '%'; dt.style.top = (py(ser.v[k]) / H * 100) + '%';
      box.classList.add('hov');
      onHover(k);
    }
    function off() { box.classList.remove('hov'); onHover(null); }
    box.addEventListener('pointermove', at);
    box.addEventListener('pointerdown', at);
    box.addEventListener('pointerleave', off);
    box.addEventListener('pointercancel', off);
    return box;
  }

  function gaugeChip(data, key) {
    var m = data && data.markets && data.markets[key], g = m && m.gauge, chip = null;
    if (key === 'MSTR' && g && g.type === 'mnav' && num(g.value) !== null) {
      chip = el('div', 'home-chip'); chip.appendChild(el('b', '', num(g.value).toFixed(2) + '×'));
      chip.appendChild(document.createTextNode(' mNAV' + (num(g.pct_rank) !== null ? ' · ' + ordinal(Math.round(g.pct_rank * 100)) + ' percentile of its history' : '')));
    } else if (key === 'STRC' && g && g.type === 'par' && num(g.value) !== null) {
      chip = el('div', 'home-chip'); chip.appendChild(el('b', '', pct(g.value, 2)));
      chip.appendChild(document.createTextNode(' vs $100 par' + (num(g.effective_yield_pct) !== null ? ' · ' + g.effective_yield_pct.toFixed(1) + '% effective yield' : '')));
    }
    // BTC gets no chip: its score is already in the Horizon signal block above
    return chip;
  }

  function priceCard(data, key, name) {
    var card = el('div', 'home-card' + (view.asset === key ? ' on' : ''));
    card.setAttribute('data-asset', key);
    var top = el('div', 'top');
    top.appendChild(el('span', 'tk', key)); top.appendChild(el('span', 'nm', name));
    var ser = cardSeries(data, key);
    var m = key === 'BTC' ? null : data && data.markets && data.markets[key];
    var meta = el('span', 'meta');
    top.appendChild(meta); card.appendChild(top);
    if (!ser) {
      meta.textContent = '';
      card.appendChild(UI.notice({ kind: 'error', text: key + ' prices are not available right now.', action: { label: 'Try again', onClick: function () { poll(); render(); } } }));
      return card;
    }
    var n = ser.t.length;
    var series = { t: ser.t, v: ser.v.slice() };
    var lastP = ser.v[n - 1];
    if (key === 'BTC' && live && !ser.intraday && live.price > 0) { lastP = live.price; series.v[n - 1] = lastP; }
    var ser2 = { t: ser.t, v: series.v, base: ser.base, range: ser.range, intraday: ser.intraday };
    var metaTxt = key === 'BTC' ? (live ? 'Live' : 'Close ' + dateLabel(data.signal && data.signal.as_of)) : (m && m.last_date ? 'Close ' + dateLabel(m.last_date) : 'Daily close');
    meta.textContent = metaTxt; if (key === 'BTC' && live) meta.className = 'meta live';
    var px = el('div', 'px'), pEl = el('span', 'p'), cEl = el('span', 'c');
    px.appendChild(pEl); px.appendChild(cEl); card.appendChild(px);
    function paint(k) {
      var v = k === null ? lastP : ser2.v[k], ch = ser2.base > 0 ? (v / ser2.base - 1) * 100 : 0;
      pEl.textContent = money(key, v);
      cEl.textContent = pct(ch, 2); cEl.className = 'c ' + (ch > 0 ? 'up' : ch < 0 ? 'dn' : '');
      var em = el('em', '', k === null ? ser.range : stamp(ser2.t[k], ser.intraday)); cEl.appendChild(em);
    }
    paint(null);
    card.appendChild(chartBox(key, ser2, paint));
    var cap = el('div', 'home-cap');
    cap.appendChild(el('span', '', stamp(ser.t[0], ser.intraday)));
    var rn = ser.range !== view.range ? 'Daily closes only, showing 1W' : (key === 'BTC' ? '' : 'No live quote');
    cap.appendChild(el('span', '', rn));
    card.appendChild(cap);
    var chip = gaugeChip(data, key); if (chip) card.appendChild(chip);
    return card;
  }

  function chartsView(data) {
    var box = el('div', 'home-block');
    var h = el('h3'); h.appendChild(el('span', '', 'Markets'));
    var more = el('a', '', 'Open Research'); more.href = '#/research'; h.appendChild(more);
    box.appendChild(h);
    var bar = el('div', 'home-bar');
    var assets = el('div', 'home-assets'), aseg = el('div', 'home-seg'); aseg.setAttribute('role', 'group'); aseg.setAttribute('aria-label', 'Asset');
    ASSETS.forEach(function (a) {
      var b = el('button', '', a[0]); b.type = 'button'; b.setAttribute('data-asset', a[0]);
      b.setAttribute('aria-pressed', view.asset === a[0] ? 'true' : 'false');
      b.addEventListener('click', function () { view.asset = a[0]; render(); });
      aseg.appendChild(b);
    });
    assets.appendChild(aseg); bar.appendChild(assets);
    var rseg = el('div', 'home-seg'); rseg.setAttribute('role', 'group'); rseg.setAttribute('aria-label', 'Time range');
    RANGES.forEach(function (r) {
      var b = el('button', '', r); b.type = 'button'; b.setAttribute('data-range', r);
      b.setAttribute('aria-pressed', view.range === r ? 'true' : 'false');
      if (r === '1D' && !intra) b.hidden = true;
      b.addEventListener('click', function () { view.range = r; render(); });
      rseg.appendChild(b);
    });
    bar.appendChild(rseg); box.appendChild(bar);
    var cards = el('div', 'home-cards');
    ASSETS.forEach(function (a) { cards.appendChild(priceCard(data, a[0], a[1])); });
    box.appendChild(cards);
    return box;
  }

  function booksView() {
    var box = el('div', 'home-block');
    var h = el('h3'); h.appendChild(el('span', '', 'Books'));
    var more = el('a', '', 'Open Books'); more.href = '#/books'; h.appendChild(more);
    box.appendChild(h);
    var st = booksState;
    if (!user || st.status === 'idle' || st.status === 'loading') {
      box.appendChild(UI.notice({ kind: 'loading', text: 'Loading your books…' }));
    } else if (st.status === 'error') {
      box.appendChild(UI.notice({ kind: 'error', text: 'Could not load your books: ' + st.error, action: { label: 'Try again', onClick: function () { loadBooks(true); } } }));
    } else if (!st.rows.length) {
      box.appendChild(UI.notice({ kind: 'empty', text: 'No entities yet. Create your first one in Books.' }));
    } else if (!st.rows.some(function (r) { return r.active; })) {
      box.appendChild(UI.notice({ kind: 'empty', text: 'No entries yet. Post your first journal entry in Books. No holdings yet: your AUM and insights appear here once you post.' }));
    } else {
      box.appendChild(UI.table({
        columns: [
          { key: 'name', label: 'Entity', format: function (v, r) { return r.kind === 'practice' ? v + ' (practice)' : v; } },
          { key: 'cash', label: 'Cash', align: 'right', format: function (v, r) { return r.active ? usd(v) : '–'; } },
          { key: 'btc', label: 'BTC held', align: 'right', format: function (v, r) { return r.active ? v.toFixed(8) : '–'; } },
          { key: 'last', label: 'Last entry', align: 'right', format: function (v) { return v ? dateLabel(v) : '–'; } }
        ],
        rows: st.rows,
        empty: 'No entries yet.',
        onRowClick: function () { location.hash = '#/books'; }
      }));
    }
    return box;
  }

  function actions() {
    var d = el('div', 'home-actions');
    [['New journal entry', '#/books/new', 'primary', ''], ['Chart of accounts', '#/books/accounts', '', ''], ['Open Research', '#/research', '', ''], ['Members', '#/members', '', 'membersLink']].forEach(function (x) {
      var a = el('a', 'hub-btn ' + x[2], x[0]); a.href = x[1]; if (x[3]) a.id = x[3]; d.appendChild(a);
    });
    return d;
  }

  function render() {
    if (!root) return;
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT' && root.contains(ae)) return;  // a live-price refresh must not steal focus from a field being typed in
    var data = window.COMPASS_DATA;
    while (root.firstChild) root.removeChild(root.firstChild);
    var wrap = el('div', 'home-wrap');
    var asOf = data && data.signal && data.signal.as_of, old = asOf ? ageDays(asOf) : null;
    // the nightly run posts yesterday's close, so 1 or 2 days is normal; past that, say how old it is
    var sub = asOf ? 'Market data as of ' + dateLabel(asOf) + (old > 2 ? ' (' + old + ' days old)' : '') : '';
    var st = booksState, sc = st.status === 'ready' ? scope(st.rows) : null;
    var fresh = sc && !sc.rows.some(function (r) { return r.active; });
    wrap.appendChild(UI.pageHeader({ title: 'Home', sub: fresh ? (sub || null) : 'What you hold and owe.' + (sub ? ' ' + sub : '') }));
    if (!dailyMove(data)) {
      wrap.appendChild(UI.notice({ kind: 'error', text: 'Market data did not load, so there is no price to show. Reload the page to try again.' }));
    } else {
      var lv = loanView(data), t = kpis(data);
      if (fresh) {
        // nothing on the books: lead with what has numbers, then one way to start
        if (t) wrap.appendChild(t);
        wrap.appendChild(chartsView(data));
        if (lv) wrap.appendChild(lv);
      } else {
        wrap.appendChild(aumView(data));
        wrap.appendChild(insightsView(data));
        if (lv) wrap.appendChild(lv);
        if (t) wrap.appendChild(t);
        wrap.appendChild(chartsView(data));
      }
    }
    wrap.appendChild(booksView());
    var q = el('div', 'home-block'); q.appendChild(actions());
    wrap.appendChild(q);
    wrap.appendChild(el('p', 'home-foot', 'Research project, not financial advice. Forecasts are probabilistic and can be wrong.'));
    root.appendChild(wrap);
  }

  /* ---------- data ---------- */
  function client() { return typeof window.hubClient === 'function' ? window.hubClient() : null; }
  function msg(e) { return String((e && e.message) || e || 'Unknown error'); }

  function loadBooks(force) {
    var c = client();
    if (!c || !user || typeof c.from !== 'function') return;
    if (!force && (booksState.status === 'loading' || booksState.status === 'ready')) return;
    var my = ++seq, today = todayStr(), win = priorWindow(today), priorFailed = false;
    booksState = { status: 'loading' }; render();
    Promise.resolve().then(function () { return c.from('entities').select('id,name,kind').order('name'); }).then(function (r) {
      if (r && r.error) throw r.error;
      // real entities first, so practice ones can never push a real one past the cap
      var all = (r && r.data) || [], isP = function (e) { return e.kind === 'practice'; };
      var ents = all.filter(function (e) { return !isP(e); }).concat(all.filter(isP)).slice(0, MAX_ENTITIES);
      return Promise.all(ents.map(function (e) {
        var bal = Promise.resolve(c.rpc('account_balances', { entity: e.id, from_date: '2000-01-01', to_date: today })).then(function (res) {
          if (res && res.error) throw res.error;
          var d = res && res.data, a = summarize(d), b = holdings(d);
          a.mstr = b.mstr; a.strc = b.strc; a.debt = b.debt; a.raw = d || [];
          return a;
        });
        var prior = Promise.resolve(c.rpc('account_balances', { entity: e.id, from_date: win.from, to_date: win.to })).then(function (res) {
          if (res && res.error) { priorFailed = true; throw res.error; }
          return (res && res.data) || [];
        });
        // the journal list is visible to managers only; for others the date simply stays blank
        var last = Promise.resolve(c.from('journal_entries').select('entry_date').eq('entity_id', e.id)
          .order('entry_date', { ascending: false }).limit(1)).then(function (res) {
          var row = res && !res.error && res.data && res.data[0];
          return row ? row.entry_date : '';
        }, function () { return ''; });
        return Promise.all([bal, last, prior]).then(function (v) {
          return { id: e.id, name: e.name, kind: e.kind, cash: v[0].cash, btc: v[0].btc, mstr: v[0].mstr, strc: v[0].strc, debt: v[0].debt, active: v[0].active, last: v[1], raw: v[0].raw, prior: v[2] };
        });
      }));
    }).then(function (rows) {
      if (my !== seq) return;
      var cur = [], pri = [];
      scope(rows).rows.forEach(function (r) { cur = cur.concat(r.raw); pri = pri.concat(r.prior); });
      booksState = { status: 'ready', rows: rows, cur: cur, prior: pri, items: [], itemsError: '' }; render();
      loadItems();
    }).catch(function (e) {
      if (my !== seq) return;
      booksState = { status: 'error', error: msg(e), priorFailed: priorFailed }; render();
    });
  }

  // Open compliance items (RLS limits them to the user's entities). A failure only affects the deadlines list.
  function loadItems() {
    var c = client();
    if (!c || !user || typeof c.from !== 'function' || booksState.status !== 'ready') return;
    var my = seq;
    Promise.resolve().then(function () {
      return c.from('compliance_items').select('id,entity_id,title,category,due_date,status').eq('status', 'open').order('due_date');
    }).then(function (r) {
      if (r && r.error) throw r.error;
      if (my !== seq || booksState.status !== 'ready') return;
      booksState.items = (r && r.data) || []; booksState.itemsError = ''; render();
    }).catch(function (e) {
      if (my !== seq || booksState.status !== 'ready') return;
      booksState.itemsError = msg(e); render();
    });
  }

  // Optional live BTC price and 24h candles from Coinbase (same endpoints Research uses). Any failure keeps the daily
  // close and hides the 1D range, so Home never shows a number it cannot source. MSTR and STRC have no live source.
  function getJSON(url) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 6000);
    return fetch(url, ctl ? { signal: ctl.signal, cache: 'no-store' } : { cache: 'no-store' }).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }, function (e) { clearTimeout(timer); throw e; });
  }
  function loadLive() {
    if (typeof fetch !== 'function') return;
    getJSON('https://api.exchange.coinbase.com/products/BTC-USD/stats').then(function (j) {
      var last = num(j.last), open = num(j.open);
      if (!last || !open) return;
      live = { price: last, change: (last / open - 1) * 100 };
      if (onHome) render();
    }).catch(function () {});
  }
  function loadIntraday() {
    if (typeof fetch !== 'function') return;
    getJSON('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=300').then(function (rows) {
      var s = intradaySeries(rows);
      if (!s) return;
      intra = s;
      if (onHome) render();
    }).catch(function () {});
  }
  function poll() { loadLive(); loadIntraday(); }

  function init() {
    var sec = document.querySelector('section[data-route="home"]');
    if (!sec || !UI) return;
    injectStyles();
    root = sec;
    render();
    window.hubOnSession(function (s) { user = s.user; booksState = { status: 'idle' }; render(); });
    window.hubOnSignOut(function () { user = null; booksState = { status: 'idle' }; live = null; intra = null; seq++; clearLoanCfg(); render(); });
    window.hubOnRoute(function (section) {
      onHome = section === 'home';
      if (!onHome) { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } return; }
      loadBooks(false);
      poll();
      if (!pollTimer) pollTimer = setInterval(poll, 60000);
    });
  }

  window.HubHome = { usd: usd, pct: pct, dateLabel: dateLabel, dailyMove: dailyMove, tileSpecs: tileSpecs, kpiSpecs: kpiSpecs, dailySeries: dailySeries,
    sliceRange: sliceRange, intradaySeries: intradaySeries, nearest: nearest, summarize: summarize,
    holdings: holdings, scope: scope, insights: insights, priorWindow: priorWindow, nextPayout: nextPayout, totals: totals, aum: aum, loanCfg: loanCfg, loanHealth: loanHealth, loanStatus: loanStatus, stressRows: stressRows, prices: prices };
  if (typeof window.hubOnSession === 'function') init();
})();
