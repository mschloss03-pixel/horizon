/* BYC Treasury books: pure statement math (docs/llc-books.md §1-3). No DOM, no network.
 * Money is integer cents inside; inputs/outputs are dollars rounded to 2 decimals.
 * Balance rows follow account_balances(): code,name,type,subtype,asset,opening,debits,credits,closing,qty_*.
 * opening/closing are DEBIT-POSITIVE for every account, exactly as account_balances() returns them
 * (supabase/migrations/20261128000000_books_init.sql: closing = opening + debits - credits), so loans, equity and
 * income arrive negative. normal() converts to normal-balance terms (debit-normal: asset, expense; credit-normal:
 * the rest) and every statement is presented in those terms. debits/credits are raw period activity. */
(function (root) {
  'use strict';
  var DEBIT_NORMAL = { asset: 1, expense: 1 };
  var MEMBER_SUBTYPES = { capital: 1, distributions: 1, allocated: 1 };

  function c(x) { var n = Number(x); return isFinite(n) ? Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9)) : 0; }
  function d(cents) { return cents / 100; }
  function money(cents) {
    var s = (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (cents < 0 ? '-$' : '$') + s;
  }
  function has(v) { return v !== null && v !== undefined && v !== ''; }

  function validateEntry(lines, accounts) {
    var errors = [];
    var byKey = {};
    (accounts || []).forEach(function (a) {
      if (has(a.id)) byKey[String(a.id)] = a;
      if (has(a.code)) byKey[String(a.code)] = a;
    });
    if (!Array.isArray(lines) || lines.length < 2) {
      errors.push('An entry needs at least 2 lines');
      lines = Array.isArray(lines) ? lines : [];
    }
    var dr = 0, cr = 0;
    lines.forEach(function (l, i) {
      var n = i + 1, p = 'Line ' + n + ': ';
      if (!l || typeof l !== 'object') { errors.push(p + 'is not a valid line'); return; }
      var deb = has(l.debit) ? Number(l.debit) : 0, cre = has(l.credit) ? Number(l.credit) : 0;
      if (!isFinite(deb) || !isFinite(cre) || deb < 0 || cre < 0) {
        errors.push(p + 'amounts must be positive numbers');
      } else if (deb > 0 && cre > 0) {
        errors.push(p + 'has both a debit and a credit; use exactly one');
      } else if (deb === 0 && cre === 0) {
        errors.push(p + 'needs a positive debit or credit');
      }
      if ((isFinite(deb) && Math.abs(deb * 100 - Math.round(deb * 100)) > 1e-6) ||
          (isFinite(cre) && Math.abs(cre * 100 - Math.round(cre * 100)) > 1e-6)) {
        errors.push(p + 'amounts can have at most 2 decimals');
      }
      if (isFinite(deb) && deb > 0) dr += c(deb);
      if (isFinite(cre) && cre > 0) cr += c(cre);
      var key = has(l.account_id) ? l.account_id : l.code;
      var a = has(key) ? byKey[String(key)] : null;
      if (!a) { errors.push(p + 'account ' + (has(key) ? key : '(none)') + ' does not exist'); return; }
      if (a.is_active === false) errors.push(p + 'account ' + a.code + ' ' + a.name + ' is inactive');
      var isMemberAcct = !!MEMBER_SUBTYPES[a.subtype];
      if (isMemberAcct && !has(l.member_id)) errors.push(p + 'account ' + a.code + ' ' + a.name + ' requires a member');
      if (!isMemberAcct && has(l.member_id)) {
        errors.push(p + 'member is only allowed on capital, distributions and allocated accounts (not ' + a.code + ' ' + a.name + ')');
      }
      if (a.type === 'asset' && has(a.asset)) {
        if (!has(l.quantity) || !isFinite(Number(l.quantity))) {
          errors.push(p + 'account ' + a.code + ' ' + a.name + ' requires a ' + a.asset + ' quantity (0 for a remeasurement)');
        }
      }
    });
    if (dr !== cr) errors.push('Debits ' + money(dr) + ' ≠ credits ' + money(cr));
    else if (lines.length >= 2 && dr === 0 && !errors.length) errors.push('Entry total must be greater than $0.00');
    return { ok: errors.length === 0, errors: errors };
  }

  function isDebit(r) { return !!DEBIT_NORMAL[r.type]; }
  // debit-positive input field -> normal-balance cents (asset/expense as-is, liability/equity/income negated)
  function normal(r, field) { var v = c(r[field]); return isDebit(r) ? v : 0 - v; }

  function trialBalance(balances) {
    var td = 0, tc = 0;
    var rows = (balances || []).map(function (r) {
      var bal = normal(r, 'closing'), debit = 0, credit = 0;
      if (isDebit(r)) { if (bal >= 0) debit = bal; else credit = -bal; }
      else { if (bal >= 0) credit = bal; else debit = -bal; }
      td += debit; tc += credit;
      return { code: r.code, name: r.name, type: r.type, subtype: r.subtype, debit: d(debit), credit: d(credit) };
    }).filter(function (r) { return r.debit !== 0 || r.credit !== 0; });
    return { rows: rows, totalDebit: d(td), totalCredit: d(tc), balanced: td === tc };
  }

  function sumBy(balances, pred, field) {
    return (balances || []).filter(pred).reduce(function (s, r) { return s + normal(r, field || 'closing'); }, 0);
  }
  function lines(balances, pred, field) {
    return (balances || []).filter(pred).map(function (r) {
      return { code: r.code, name: r.name, amount: d(normal(r, field || 'closing')) };
    });
  }
  function ofType(t) { return function (r) { return r.type === t; }; }
  function sub(t, s) { return function (r) { return r.type === t && r.subtype === s; }; }

  // income - expenses in cents, from a balance field ('closing' = cumulative, 'activity' = closing - opening)
  function earningsCents(balances, activity) {
    var f = function (r) { return activity ? normal(r, 'closing') - normal(r, 'opening') : normal(r, 'closing'); };
    return (balances || []).reduce(function (s, r) {
      return r.type === 'income' ? s + f(r) : r.type === 'expense' ? s - f(r) : s;
    }, 0);
  }

  function balanceSheet(balances, asOf) {
    var assetGroups = [
      ['cash', 'Cash', function (r) { return r.type === 'asset' && r.subtype === 'cash'; }],
      ['digital_assets', 'Digital assets', function (r) { return r.type === 'asset' && r.subtype === 'digital_asset'; }],
      ['investments', 'Investments', function (r) { return r.type === 'asset' && r.subtype === 'equity_security'; }],
      ['other', 'Other assets', function (r) {
        return r.type === 'asset' && ['cash', 'digital_asset', 'equity_security'].indexOf(r.subtype) < 0;
      }]
    ];
    var assets = { total: 0 };
    assetGroups.forEach(function (g) {
      var t = sumBy(balances, g[2]);
      assets[g[0]] = { label: g[1], lines: lines(balances, g[2]), total: d(t) };
      assets.total += t;
    });
    var liab = sumBy(balances, ofType('liability'));
    var contrib = sumBy(balances, sub('equity', 'capital'));
    var dist = sumBy(balances, sub('equity', 'distributions'));
    var alloc = sumBy(balances, sub('equity', 'allocated'));
    var unalloc = sumBy(balances, sub('equity', 'unallocated'));
    var current = unalloc + earningsCents(balances, false);
    // distributions are equity, credit-normal like the rest, so a payout is a negative balance
    var equityTotal = contrib + dist + alloc + current;
    var check = assets.total - liab - equityTotal;
    assets.total = d(assets.total);
    return {
      asOf: asOf || null,
      assets: assets,
      liabilities: { lines: lines(balances, ofType('liability')), total: d(liab) },
      equity: {
        contributions: d(contrib), distributions: d(dist), allocatedEarnings: d(alloc),
        currentPeriodEarnings: d(current), total: d(equityTotal)
      },
      totalLiabilitiesAndEquity: d(liab + equityTotal),
      check: d(check)
    };
  }

  function statementOfOperations(balances, from, to) {
    var act = function (r) { return normal(r, 'closing') - normal(r, 'opening'); };
    var line = function (label, pred) {
      var rows = (balances || []).filter(pred);
      return { label: label, lines: rows.map(function (r) { return { code: r.code, name: r.name, amount: d(act(r)) }; }),
        total: d(rows.reduce(function (s, r) { return s + act(r); }, 0)) };
    };
    var fvDigitalByAcct = function (r) {
      return r.type === 'income' && r.subtype === 'fv_gain' &&
        (r.code === '4010' || r.asset === 'BTC' || /digital|btc|bitcoin/i.test(r.name || ''));
    };
    var fvEquity = function (r) { return r.type === 'income' && r.subtype === 'fv_gain' && !fvDigitalByAcct(r); };
    var income = {
      realizedGain: line('Realized gain (loss)', sub('income', 'realized_gain')),
      remeasurementDigital: line('Remeasurement gain (loss): digital assets', fvDigitalByAcct),
      remeasurementEquity: line('Gain (loss) on equity securities', fvEquity),
      dividends: line('Dividend income', sub('income', 'dividend')),
      interest: line('Interest income', sub('income', 'interest'))
    };
    var known = ['realized_gain', 'fv_gain', 'dividend', 'interest'];
    income.other = line('Other income', function (r) { return r.type === 'income' && known.indexOf(r.subtype) < 0; });
    var incTotal = Object.keys(income).reduce(function (s, k) { return s + c(income[k].total); }, 0);
    var bySub = {};
    (balances || []).filter(ofType('expense')).forEach(function (r) {
      var k = r.subtype || 'other';
      (bySub[k] = bySub[k] || []).push(r);
    });
    var expenses = { groups: {}, total: 0 };
    var expTotal = 0;
    Object.keys(bySub).forEach(function (k) {
      var t = bySub[k].reduce(function (s, r) { return s + act(r); }, 0);
      expenses.groups[k] = { lines: bySub[k].map(function (r) { return { code: r.code, name: r.name, amount: d(act(r)) }; }), total: d(t) };
      expTotal += t;
    });
    expenses.total = d(expTotal);
    return { from: from || null, to: to || null, income: income, totalIncome: d(incTotal), expenses: expenses,
      netIncome: d(incTotal - expTotal) };
  }

  function equityTotalCents(balances, field) {
    var s = 0;
    (balances || []).forEach(function (r) {
      var v = normal(r, field);
      if (r.type === 'equity') s += v;
      else if (r.type === 'income') s += v;
      else if (r.type === 'expense') s -= v;
    });
    return s;
  }

  function membersEquity(balancesOpening, balancesClosing) {
    var opening = balancesOpening ? equityTotalCents(balancesOpening, 'closing') : equityTotalCents(balancesClosing, 'opening');
    var activity = function (pred) {
      return (balancesClosing || []).filter(pred).reduce(function (s, r) { return s + c(r.credits) - c(r.debits); }, 0);
    };
    var contrib = activity(sub('equity', 'capital'));
    var dist = activity(sub('equity', 'distributions')); // negative when paid out
    var ni = earningsCents(balancesClosing, true);
    var ending = equityTotalCents(balancesClosing, 'closing');
    var other = ending - opening - contrib - dist - ni;
    return { opening: d(opening), contributions: d(contrib), distributions: d(dist), netIncome: d(ni),
      other: d(other), ending: d(ending) };
  }

  function holdings(balances, prices) {
    prices = prices || {};
    return (balances || []).filter(function (r) { return r.type === 'asset' && has(r.asset); }).map(function (r) {
      var units = Number(r.qty_closing) || 0, carrying = c(r.closing);
      var px = prices[r.asset];
      var fv = has(px) ? Math.round(units * Number(px) * 100 + 1e-9) : null;
      return { asset: r.asset, code: r.code, name: r.name, units: units, carrying: d(carrying),
        price: has(px) ? Number(px) : null, fairValue: fv === null ? null : d(fv),
        difference: fv === null ? null : d(fv - carrying) };
    });
  }

  // NAV at book value and at current prices (D1). Book NAV = assets - liabilities (= members' equity).
  // navNow = Book NAV + the change since last mark over assets that have a price; assets without a price stay at book value
  // and are named in `missing`. Integer cents inside, dollars out.
  function navSummary(balances, prices) {
    var assets = sumBy(balances, ofType('asset')), liab = sumBy(balances, ofType('liability'));
    var hs = holdings(balances, prices), change = 0, missing = [];
    hs.forEach(function (h) {
      if (h.fairValue === null) { if (missing.indexOf(h.asset) < 0) missing.push(h.asset); } else change += c(h.difference);
    });
    var book = assets - liab;
    return { bookNav: d(book), change: d(change), navNow: d(book + change), missing: missing };
  }

  // Last close on or before `date` (YYYY-MM-DD) from parallel dates/closes arrays. Never guessed: null when none.
  function closeOnOrBefore(dates, closes, date) {
    var best = null;
    (dates || []).forEach(function (dt, i) {
      var px = Number((closes || [])[i]);
      if (dt <= date && isFinite(px) && px > 0 && (best === null || dt >= best.date)) best = { date: dt, price: px };
    });
    return best;
  }

  // D2: the remeasurement entry that brings each asset account to fair value at a period end (llc-books.md section 5).
  // balances = account_balances rows, prices = {ASSET: dollars|null}, accounts = the entity chart. Integer cents inside, dollars out.
  // Gain accounts: 4010 for digital_asset accounts, 4020 for equity_security accounts. Lines carry only account_id, debit, credit, memo.
  function remeasurementDraft(balances, prices, accounts) {
    prices = prices || {};
    var byCode = {};
    (accounts || []).forEach(function (a) { if (has(a.code)) byCode[String(a.code)] = a; });
    var rows = [], lns = [], missing = [], missingAccounts = [], dr = 0, cr = 0;
    (balances || []).forEach(function (r) {
      if (r.type !== 'asset' || !has(r.asset)) return;
      var units = Number(r.qty_closing) || 0, book = c(r.closing);
      if (units === 0 && book === 0) return;
      var gainCode = r.subtype === 'equity_security' ? '4020' : '4010';
      var px = prices[r.asset], priced = has(px) && isFinite(Number(px)) && Number(px) > 0;
      var fv = priced ? Math.round(units * Number(px) * 100 + 1e-9) : null;
      var adj = fv === null ? null : fv - book;
      rows.push({ asset: r.asset, code: r.code, name: r.name, gainCode: gainCode, units: units, bookValue: d(book), price: priced ? Number(px) : null,
        fairValue: fv === null ? null : d(fv), adjustment: adj === null ? null : d(adj) });
      if (!priced) { if (missing.indexOf(r.asset) < 0) missing.push(r.asset); return; }
      if (adj === 0) return;
      var asset = byCode[String(r.code)], gain = byCode[gainCode];
      if (!asset || !gain || gain.is_active === false) {
        var miss = !asset ? String(r.code) : gainCode;
        if (missingAccounts.indexOf(miss) < 0) missingAccounts.push(miss);
        return;
      }
      var amt = Math.abs(adj), memo = r.asset + ' remeasurement to fair value';
      if (adj > 0) {
        lns.push({ account_id: asset.id, debit: d(amt), credit: null, memo: memo });
        lns.push({ account_id: gain.id, debit: null, credit: d(amt), memo: memo });
      } else {
        lns.push({ account_id: gain.id, debit: d(amt), credit: null, memo: memo });
        lns.push({ account_id: asset.id, debit: null, credit: d(amt), memo: memo });
      }
      dr += amt; cr += amt;
    });
    // debits first, then credits, so the preview reads like a journal entry
    lns = lns.filter(function (l) { return l.debit !== null; }).concat(lns.filter(function (l) { return l.debit === null; }));
    return { rows: rows, lines: lns, missing: missing, missingAccounts: missingAccounts, totalDebits: d(dr), totalCredits: d(cr) };
  }

  // D3: month-end close checklist. balances = account_balances rows at periodEnd, marks = price_marks rows {asset, as_of, price_usd}.
  // Only marks with as_of === periodEnd count (a mark for another day is no mark). Integer cents inside.
  // Items: tb (closing sums to 0), marks (every held asset is priced), fv (book value = units x mark, to the cent).
  // An asset with no mark has nothing to compare, so fv passes for it (marks already fails). Assets with 0 units need no mark.
  function fmt(cents) { return (cents < 0 ? '-' : '') + (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function closeChecklist(balances, marks, periodEnd) {
    var rows = balances || [], sum = 0, px = {};
    rows.forEach(function (r) { sum += c(r.closing); });
    // several rows can exist for one asset and day (a correction); the latest created_at wins
    (marks || []).map(function (m, i) { return { m: m, i: i }; }).sort(function (x, y) {
      var a = String(x.m && x.m.created_at || ''), b = String(y.m && y.m.created_at || '');
      return a < b ? -1 : a > b ? 1 : x.i - y.i;
    }).map(function (o) { return o.m; }).forEach(function (m) {
      var v = Number(m.price_usd);
      if (m && has(m.asset) && isFinite(v) && (!has(periodEnd) || m.as_of === periodEnd)) px[m.asset] = v;
    });
    var held = rows.filter(function (r) { return r.type === 'asset' && has(r.asset) && (Number(r.qty_closing) || 0) !== 0; });
    var noMark = [], bad = [];
    held.forEach(function (r) {
      var units = Number(r.qty_closing) || 0;
      if (px[r.asset] === undefined) { if (noMark.indexOf(r.asset) < 0) noMark.push(r.asset); return; }
      var fv = Math.round(units * px[r.asset] * 100 + (units * px[r.asset] < 0 ? -1e-9 : 1e-9)), book = c(r.closing);
      if (fv !== book) bad.push(r.asset + ': book value ' + fmt(book) + ', but ' + String(units) + ' \u00d7 ' + fmt(c(px[r.asset])) + ' = ' + fmt(fv) + '. Post the remeasurement on the Marks tab.');
    });
    var on = has(periodEnd) ? ' on ' + periodEnd : '';
    var items = [
      { id: 'tb', pass: sum === 0, text: sum === 0 ? 'Trial balance balances.' : 'Trial balance is off by ' + fmt(Math.abs(sum)) + '.' },
      { id: 'marks', pass: noMark.length === 0, text: noMark.length === 0 ? 'Every holding has a price mark' + on + '.'
        : noMark.map(function (a) { return a + ' has no price mark' + on + '. Record it on the Marks tab.'; }).join(' ') },
      { id: 'fv', pass: bad.length === 0, text: bad.length === 0 ? 'Marks are posted: book value equals units \u00d7 mark.' : bad.join(' ') }
    ];
    return { ok: items.every(function (i) { return i.pass; }), items: items };
  }

  // D4: FIFO tax lots per asset, read from journal entries (docs/llc-books.md section 2, 5). Reads entries, posts nothing.
  // entries = journal_entries rows with journal_lines (or lines); accounts = the entity chart. Units are integers in 1e-8, money integer cents.
  // Returns { assets: { BTC: { lots, disposals, open, totals, errors } } } with units as numbers and money in dollars.
  var U8 = 1e8;
  function units8(x) { var n = Number(x); return isFinite(n) ? Math.round(n * U8 + (n < 0 ? -1e-6 : 1e-6)) : 0; }
  function unitsStr(u) { return (u / U8).toFixed(8).replace(/\.?0+$/, ''); }
  // round-half-away-from-zero of a*b/den, exact (BigInt), integers in and out
  function mulDiv(a, b, den) {
    var neg = (a < 0) !== (b < 0) && a !== 0 && b !== 0;
    var n = BigInt(Math.abs(a)) * BigInt(Math.abs(b)), D = BigInt(Math.abs(den));
    var q = (2n * n + D) / (2n * D);
    var r = Number(q);
    return neg ? -r : r;
  }
  function addYear(date) {  // YYYY-MM-DD + 1 calendar year; 02-29 anniversaries on 02-28
    var y = Number(date.slice(0, 4)) + 1, md = date.slice(5);
    if (md === '02-29') md = '02-28';
    return String(y) + '-' + md;
  }
  function daysBetween(a, b) {
    var pa = String(a).split('-').map(Number), pb = String(b).split('-').map(Number);
    return Math.max(0, Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000));
  }
  /* T3b: Form 8949-style disposals for one tax year, all assets, from a taxLots() result. Integer cents; never throws. */
  function form8949(lotsResult, year) {
    var y = String(year), out = { short: [], long: [], totals: { short: { proceedsCents: 0, costCents: 0, gainCents: 0 }, long: { proceedsCents: 0, costCents: 0, gainCents: 0 } }, errors: [] };
    var assets = lotsResult && lotsResult.assets && typeof lotsResult.assets === 'object' ? lotsResult.assets : {};
    Object.keys(assets).sort().forEach(function (k) {
      var A = assets[k] || {};
      (A.errors || []).forEach(function (m) { if (new RegExp('(^|[^0-9])' + y + '-\\d\\d-\\d\\d').test(String(m))) out.errors.push(k + ': ' + m); });
      (A.disposals || []).forEach(function (r) {
        if (!r || String(r.date).slice(0, 4) !== y) return;
        if (r.proceeds === null || r.proceeds === undefined) {
          out.errors.push(k + ': sale on ' + r.date + ' (entry ' + r.entryId + ') has no proceeds split; split the proceeds by hand');
          return;
        }
        var part = r.term === 'long' ? 'long' : 'short', t = out.totals[part];
        var row = { asset: k, description: unitsStr(units8(r.units)) + ' ' + k, acquired: r.acquired, sold: r.date,
          proceedsCents: Math.round(r.proceeds * 100), costCents: Math.round(r.cost * 100), gainCents: Math.round(r.gain * 100), entryId: r.entryId };
        out[part].push(row);
        t.proceedsCents += row.proceedsCents; t.costCents += row.costCents; t.gainCents += row.gainCents;
      });
    });
    ['short', 'long'].forEach(function (p) {
      out[p].sort(function (a, b) { return a.sold < b.sold ? -1 : a.sold > b.sold ? 1 : a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : a.acquired < b.acquired ? -1 : a.acquired > b.acquired ? 1 : 0; });
    });
    return out;
  }
  function taxLots(entries, accounts, asOf) {
    var acct = {};
    (accounts || []).forEach(function (a) { if (has(a.id)) acct[String(a.id)] = a; });
    var list = (entries || []).filter(function (e) { return e && typeof e === 'object'; });
    var reversed = {};
    list.forEach(function (e) { if (has(e.reverses_entry_id)) reversed[String(e.reverses_entry_id)] = true; });
    var live = list.filter(function (e) { return !has(e.reverses_entry_id) && !reversed[String(e.id)]; });
    var byAsset = {};
    function bucket(a) { return byAsset[a] || (byAsset[a] = { events: [], errors: [] }); }
    live.forEach(function (e) {
      var ls = e.journal_lines || e.lines || [], per = {}, gainNet = 0, hasGain = false, fromMember = false;
      ls.forEach(function (l) {
        var a = acct[String(l.account_id)];
        if (!a) return;
        var net = c(l.debit) - c(l.credit);
        if (a.type === 'equity' && a.subtype === 'capital' && c(l.credit) > 0) fromMember = true;
        if (a.subtype === 'realized_gain' && a.type === 'income') { gainNet += -net; hasGain = true; }
        if (!has(a.asset)) return;
        var p = per[a.asset] || (per[a.asset] = { q: 0, amt: 0 });
        p.q += units8(l.quantity); p.amt += net;
      });
      var assets = Object.keys(per), sells = assets.filter(function (k) { return per[k].q < 0; });
      assets.forEach(function (k) {
        var p = per[k], b = bucket(k), ev = { id: String(e.id), date: String(e.entry_date) };
        if (p.q > 0) { ev.kind = 'buy'; ev.units = p.q; ev.cost = p.amt; if (fromMember) b.contributed = true; b.events.push(ev); }
        else if (p.q < 0) {
          ev.kind = 'sell'; ev.units = -p.q;
          if (sells.length > 1 && hasGain) {
            ev.proceeds = null;
            b.errors.push('Entry ' + ev.date + ' sells more than one asset; split the realized gain by hand');
          } else ev.proceeds = -p.amt + gainNet;
          b.events.push(ev);
        }
      });
    });
    function cmp(x, y) {
      if (x.date !== y.date) return x.date < y.date ? -1 : 1;
      if (x.kind !== y.kind) return x.kind === 'buy' ? -1 : 1;  // same day: acquisitions first
      return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
    }
    var out = {};
    Object.keys(byAsset).sort().forEach(function (k) {
      var b = byAsset[k], lots = [], disposals = [], errors = b.errors.slice(), openLots = [];
      b.events.sort(cmp).forEach(function (ev) {
        if (ev.kind === 'buy') {
          var lot = { id: ev.id, date: ev.date, units: ev.units, cost: ev.cost, left: ev.units, costLeft: ev.cost };
          lots.push(lot); openLots.push(lot); return;
        }
        var need = ev.units, rows = [];
        while (need > 0 && openLots.length) {
          var lt = openLots[0], take = Math.min(need, lt.left), last = take === lt.left;
          var cost = last ? lt.costLeft : mulDiv(lt.cost, take, lt.units);
          lt.left -= take; lt.costLeft -= cost; need -= take;
          if (last) openLots.shift();
          rows.push({ lot: lt, units: take, cost: cost });
        }
        if (need > 0) errors.push('Disposal on ' + ev.date + ' exceeds open lots by ' + unitsStr(need) + ' ' + k);
        var pr = ev.proceeds, used = 0;
        rows.forEach(function (r, i) {
          var proceeds = null, gain = null;
          if (pr !== null) {
            proceeds = (i === rows.length - 1 && need === 0) ? pr - used : mulDiv(pr, r.units, ev.units);
            used += proceeds; gain = proceeds - r.cost;
          }
          disposals.push({ entryId: ev.id, date: ev.date, acquired: r.lot.date, lotId: r.lot.id, units: r.units, proceeds: proceeds,
            cost: r.cost, gain: gain, term: ev.date > addYear(r.lot.date) ? 'long' : 'short' });
        });
      });
      var zero = function () { return { proceeds: 0, cost: 0, gain: 0 }; };
      var t = { all: zero(), long: zero(), short: zero() };
      disposals.forEach(function (r) {
        if (r.proceeds === null) return;  // unsplittable proceeds: left out of the totals
        [t.all, t[r.term]].forEach(function (z) { z.proceeds += r.proceeds; z.cost += r.cost; z.gain += r.gain; });
      });
      var money2 = function (z) { return { proceeds: d(z.proceeds), cost: d(z.cost), gain: d(z.gain) }; };
      var openUnits = 0, openCost = 0;
      var open = openLots.map(function (l) {
        openUnits += l.left; openCost += l.costLeft;
        return { id: l.id, date: l.date, units: l.left / U8, cost: d(l.costLeft), days: has(asOf) ? daysBetween(l.date, asOf) : null };
      });
      var totals = money2(t.all); totals.long = money2(t.long); totals.short = money2(t.short);
      totals.openUnits = openUnits / U8; totals.openCost = d(openCost);
      if (!lots.length && !disposals.length) return;
      out[k] = {
        contributed: !!b.contributed,
        lots: lots.map(function (l) { return { id: l.id, date: l.date, units: l.units / U8, cost: d(l.cost) }; }),
        disposals: disposals.map(function (r) {
          return { entryId: r.entryId, date: r.date, acquired: r.acquired, lotId: r.lotId, units: r.units / U8,
            proceeds: r.proceeds === null ? null : d(r.proceeds), cost: d(r.cost), gain: r.gain === null ? null : d(r.gain), term: r.term };
        }),
        open: open, totals: totals, errors: errors
      };
    });
    return { assets: out };
  }

  function capitalRollforward(rowsBefore, rowsPeriod) {
    var opening = 0, out = { contributions: 0, distributions: 0, allocations: 0 };
    (rowsBefore || []).forEach(function (r) { opening += c(r.amount); });
    (rowsPeriod || []).forEach(function (r) {
      var k = r.subtype === 'capital' ? 'contributions' : r.subtype === 'distributions' ? 'distributions' : r.subtype === 'allocated' ? 'allocations' : null;
      if (k) out[k] += c(r.amount);
    });
    return { opening: d(opening), contributions: d(out.contributions), distributions: d(out.distributions),
      allocations: d(out.allocations), closing: d(opening + out.contributions + out.distributions + out.allocations) };
  }

  function memberCapitalTotals(rows) {
    var t = { opening: 0, contributions: 0, distributions: 0, allocations: 0, closing: 0 };
    (rows || []).forEach(function (r) { Object.keys(t).forEach(function (k) { t[k] += c(r[k]); }); });
    Object.keys(t).forEach(function (k) { t[k] = d(t[k]); });
    return t;
  }

  // C3: statement of cash flows, direct method, from the lines that touch cash accounts. Integer cents throughout.
  function cashFlows(entries, accounts, from, to) {
    var acct = {};
    (accounts || []).forEach(function (a) { if (a && has(a.id)) acct[String(a.id)] = a; });
    var rows = { operating: {}, investing: {}, financing: {} }, errors = [], opening = 0, net = 0;
    function isCash(a) { return a.type === 'asset' && a.subtype === 'cash'; }
    function isInvAsset(a) { return a.type === 'asset' && (a.subtype === 'digital_asset' || a.subtype === 'equity_security'); }
    function isGain(a) { return a.type === 'income' && (a.subtype === 'realized_gain' || a.subtype === 'fv_gain'); }
    function section(a) {
      if (isInvAsset(a) || isGain(a)) return 'investing';
      if ((a.type === 'liability' && a.subtype === 'debt') || a.type === 'equity') return 'financing';
      return 'operating';
    }
    function add(sec, a, cents) {
      var r = rows[sec][a.code] || (rows[sec][a.code] = { code: a.code, name: a.name, cents: 0 });
      r.cents += cents;
    }
    (entries || []).forEach(function (e) {
      if (!e || typeof e !== 'object' || e.basis === 'tax_only') return;
      var date = String(e.entry_date), ls = e.journal_lines || e.lines || [], resolved = [], bad = false;
      ls.forEach(function (l) {
        var a = acct[String(l.account_id)];
        if (!a) bad = true; else resolved.push({ a: a, d: c(l.debit), c: c(l.credit) });
      });
      if (bad) { errors.push('Entry ' + e.id + ' has a line on an unknown account and is left out'); return; }
      var cash = resolved.filter(function (x) { return isCash(x.a); });
      if (!cash.length || cash.length === resolved.length) return;  // no cash line, or a transfer between cash accounts
      if (date < from) { cash.forEach(function (x) { opening += x.d - x.c; }); return; }
      if (date > to) return;
      var inv = {};
      resolved.forEach(function (x) { if (isInvAsset(x.a)) inv[x.a.id] = x.a; });
      var invIds = Object.keys(inv), host = invIds.length === 1 ? inv[invIds[0]] : null;
      resolved.forEach(function (x) {
        if (isCash(x.a)) { net += x.d - x.c; return; }
        add(host && isGain(x.a) ? 'investing' : section(x.a), host && isGain(x.a) ? host : x.a, x.c - x.d);
      });
    });
    function list(sec) {
      return Object.keys(rows[sec]).map(function (k) { return rows[sec][k]; })
        .filter(function (r) { return r.cents !== 0; })
        .sort(function (x, y) { return x.code < y.code ? -1 : x.code > y.code ? 1 : 0; });
    }
    function tot(l) { return l.reduce(function (s, r) { return s + r.cents; }, 0); }
    var op = list('operating'), iv = list('investing'), fi = list('financing');
    return { operating: op, investing: iv, financing: fi, operatingCents: tot(op), investingCents: tot(iv), financingCents: tot(fi),
      netCents: net, openingCents: opening, closingCents: opening + net, errors: errors };
  }

  // T3a: tax-basis trial balance and book-to-tax (M-1 style) reconciliation from journal entries. Integer cents throughout.
  // Closing entries (source 'close') are left out; earnings before `from` come back as one computed equity row.
  function taxBasis(entries, accounts, from, to) {
    var acct = {};
    (accounts || []).forEach(function (a) { if (a && has(a.id)) acct[String(a.id)] = a; });
    var bal = {}, act = {}, prior = 0, errors = [], bookInc = 0, taxInc = 0, bo = {}, to_ = {};
    function slot(m, a) { return m[a.code] || (m[a.code] = { code: a.code, name: a.name, type: a.type, net: 0 }); }
    (entries || []).forEach(function (e) {
      if (!e || typeof e !== 'object' || e.source === 'close') return;
      var date = String(e.entry_date), ls = e.journal_lines || e.lines || [], resolved = [], bad = false;
      ls.forEach(function (l) {
        var a = acct[String(l.account_id)];
        if (!a) bad = true; else resolved.push({ a: a, net: c(l.debit) - c(l.credit) });
      });
      if (bad) { errors.push('Entry ' + e.id + ' has a line on an unknown account and is left out'); return; }
      var b = e.basis || 'both', inBook = b !== 'tax_only', inTax = b !== 'book_only';
      resolved.forEach(function (x) {
        var pl = x.a.type === 'income' || x.a.type === 'expense';
        if (pl && date >= from && date <= to) {
          if (inBook) bookInc -= x.net;
          if (inTax) { taxInc -= x.net; slot(act, x.a).net += x.net; }
          if (b === 'book_only') slot(bo, x.a).net -= x.net;
          if (b === 'tax_only') slot(to_, x.a).net -= x.net;
        } else if (pl && date < from && inTax) prior += x.net;
        else if (!pl && date <= to && inTax) slot(bal, x.a).net += x.net;
      });
    });
    function byCode(x, y) { return x.code < y.code ? -1 : x.code > y.code ? 1 : 0; }
    function toRow(r) { return { code: r.code, name: r.name, type: r.type, debitCents: r.net > 0 ? r.net : 0, creditCents: r.net < 0 ? -r.net : 0 }; }
    function vals(m) { return Object.keys(m).map(function (k) { return m[k]; }).filter(function (r) { return r.net !== 0; }).sort(byCode); }
    var rows = vals(bal).map(toRow), acts = vals(act).map(toRow);
    if (prior !== 0) {
      var pr = toRow({ code: '', name: 'Earnings before this period (tax basis)', type: 'equity', net: prior }), at = 0;
      rows.forEach(function (r, i) { if (r.type !== 'income' && r.type !== 'expense') at = i + 1; });
      rows.splice(at, 0, pr);
    }
    rows = rows.concat(acts);
    var td = 0, tc = 0;
    rows.forEach(function (r) { td += r.debitCents; tc += r.creditCents; });
    function lst(m) { return vals(m).map(function (r) { return { code: r.code, name: r.name, cents: r.net }; }); }
    var bookOnly = lst(bo), taxOnly = lst(to_), sb = 0, st = 0;
    bookOnly.forEach(function (r) { sb += r.cents; }); taxOnly.forEach(function (r) { st += r.cents; });
    if (taxInc !== bookInc - sb + st) errors.push('Reconciliation does not tie: tax income ' + money(taxInc) + ' vs ' + money(bookInc - sb + st));
    return { tb: rows, priorEarningsCents: 0 - prior, totalDebitCents: td, totalCreditCents: tc, balanced: td === tc,
      bookIncomeCents: bookInc, taxIncomeCents: taxInc, bookOnly: bookOnly, taxOnly: taxOnly, errors: errors };
  }

  function dayBefore(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
    if (!m) return null;
    var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] - 1));
    return dt.getUTCFullYear() + '-' + ('0' + (dt.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + dt.getUTCDate()).slice(-2);
  }

  function csvCell(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function toCsv(rows, columns) {
    var cols = (columns || []).map(function (x) { return typeof x === 'string' ? { key: x, label: x } : x; });
    var out = [cols.map(function (x) { return csvCell(x.label); }).join(',')];
    (rows || []).forEach(function (r) { out.push(cols.map(function (x) { return csvCell(r[x.key]); }).join(',')); });
    return out.join('\r\n') + '\r\n';
  }

  root.BooksCore = { validateEntry: validateEntry, trialBalance: trialBalance, balanceSheet: balanceSheet,
    statementOfOperations: statementOfOperations, membersEquity: membersEquity, holdings: holdings, navSummary: navSummary, remeasurementDraft: remeasurementDraft, closeOnOrBefore: closeOnOrBefore, closeChecklist: closeChecklist, taxLots: taxLots, form8949: form8949, toCsv: toCsv,
    capitalRollforward: capitalRollforward, memberCapitalTotals: memberCapitalTotals, cashFlows: cashFlows, taxBasis: taxBasis, dayBefore: dayBefore };
})(typeof window !== 'undefined' ? window : this);
