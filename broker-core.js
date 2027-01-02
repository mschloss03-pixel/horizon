/* BYC Hub: broker CSV parsing (I3b1). Pure functions, no DOM, no network. Exported as window.BrokerCore.
   Needs window.BankCore (loaded first): it reuses parseCsv, parseDate, parseAmountCents and maskDescription.
   CSV text in, rows for the import_broker_transactions rpc out. Account numbers are masked here, before upload (docs/hub.md section 6). */
(function (root) {
  'use strict';
  var BC = root.BankCore;
  var TICKERS = { MSTR: 1, STRC: 1 };

  function guessColumns(header) {
    var h = (header || []).map(function (x) { return String(x === null || x === undefined ? '' : x).toLowerCase().trim(); });
    function first(test) {
      for (var i = 0; i < h.length; i++) if (test(h[i])) return i;
      return null;
    }
    function has(words) { return function (c) { return words.some(function (w) { return c.indexOf(w) >= 0; }); }; }
    return {
      date: first(has(['date'])),
      kind: first(has(['action', 'activity', 'type'])),
      symbol: first(has(['symbol', 'ticker'])),
      quantity: first(has(['quantity', 'shares', 'qty'])),
      amount: first(has(['amount'])),
      description: first(has(['description', 'memo', 'details', 'name'])),
      ref: first(function (c) { return c.indexOf('reference') >= 0 || c.indexOf('transaction id') >= 0 || c === 'ref'; })
    };
  }

  function kindFromAction(s) {
    var t = String(s === null || s === undefined ? '' : s).toLowerCase().trim();
    function has() { for (var i = 0; i < arguments.length; i++) if (t.indexOf(arguments[i]) >= 0) return true; return false; }
    if (has('dividend')) return 'dividend';
    if (has('interest')) return 'interest';
    if (has('fee', 'commission')) return 'fee';
    if (has('buy', 'bought', 'purchase')) return 'buy';
    if (has('sell', 'sold')) return 'sell';
    if (has('deposit', 'contribution')) return 'deposit';
    if (has('withdraw')) return 'withdrawal';
    return null;
  }

  function parseQuantity(s) {
    if (s === null || s === undefined) return null;
    var t = String(s).trim(), neg = false, m;
    if (t === '') return null;
    m = /^([+-])([\s\S]*)$/.exec(t);
    if (m) { neg = m[1] === '-'; t = m[2]; }
    m = /^(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{1,8}))?$/.exec(t);
    if (!m || (m[1] === undefined && m[2] === undefined)) return null;
    var v = Number((m[1] ? m[1].replace(/,/g, '') : '0') + (m[2] ? '.' + m[2] : ''));
    if (!isFinite(v)) return null;
    return neg ? (v === 0 ? 0 : -v) : v;
  }

  function cellAt(row, idx) {
    if (idx === null || idx === undefined) return '';
    var v = row[idx];
    return v === undefined || v === null ? '' : String(v);
  }

  function buildRows(table, mapping, today) {
    var rows = [], errors = [], mp = mapping || {};
    for (var i = 1; i < (table || []).length; i++) {
      var r = table[i], line = i + 1, reason = null;
      var date = BC.parseDate(cellAt(r, mp.date), mp.dateFormat);
      var kind = kindFromAction(cellAt(r, mp.kind));
      var needsQty = kind === 'buy' || kind === 'sell';
      var symbol = cellAt(r, mp.symbol).trim().toUpperCase();
      var symOk = !!TICKERS[symbol];
      var qty = null, cents = null;
      if (date === null) reason = 'date';
      else if (today && date > today) reason = 'future';
      else if (kind === null) reason = 'kind';
      else if ((needsQty || kind === 'dividend') && !symOk) reason = 'symbol';
      else {
        if (needsQty) {
          qty = parseQuantity(cellAt(r, mp.quantity));
          if (qty === null || qty === 0) reason = 'quantity';
          else qty = kind === 'buy' ? Math.abs(qty) : -Math.abs(qty);
        }
        if (!reason) {
          cents = BC.parseAmountCents(cellAt(r, mp.amount));
          if (cents === null) reason = 'amount';
          else if (cents === 0) reason = 'zero';
          else cents = (kind === 'buy' || kind === 'fee' || kind === 'withdrawal') ? -Math.abs(cents) : Math.abs(cents);
        }
      }
      if (reason) { errors.push({ line: line, reason: reason }); continue; }
      var ref = cellAt(r, mp.ref).trim();
      rows.push({ date: date, kind: kind, symbol: needsQty || kind === 'dividend' ? symbol : null, quantity: needsQty ? qty : null,
        amount_cents: cents, description: BC.maskDescription(cellAt(r, mp.description)), broker_ref: ref === '' ? null : ref });
    }
    return { rows: rows, errors: errors };
  }

  root.BrokerCore = { guessColumns: guessColumns, kindFromAction: kindFromAction, parseQuantity: parseQuantity, buildRows: buildRows };
})(typeof window !== 'undefined' ? window : this);
