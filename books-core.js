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
    statementOfOperations: statementOfOperations, membersEquity: membersEquity, holdings: holdings, toCsv: toCsv };
})(typeof window !== 'undefined' ? window : this);
