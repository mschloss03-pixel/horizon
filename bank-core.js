/* BYC Hub: bank file parsing (I1b). Pure functions, no DOM, no network. Exported as window.BankCore.
   CSV and OFX/QFX text in, rows for the import_bank_transactions rpc out. Amounts are integer cents (string math, no floats).
   Card and account numbers are masked here, before anything is uploaded (docs/hub.md section 6). */
(function (root) {
  'use strict';
  var NO_DESC = '(no description)';

  function parseCsv(text) {
    var s = String(text === null || text === undefined ? '' : text);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    var rows = [], row = [], cell = '', quoted = false, wasQuoted = false, i = 0, n = s.length;
    function endCell() { row.push(wasQuoted ? cell : cell.trim()); cell = ''; wasQuoted = false; }
    function endRow() {
      endCell();
      if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row);
      row = [];
    }
    while (i < n) {
      var ch = s.charAt(i);
      if (quoted) {
        if (ch === '"') {
          if (s.charAt(i + 1) === '"') { cell += '"'; i += 2; continue; }
          quoted = false; i++; continue;
        }
        cell += ch; i++; continue;
      }
      if (ch === '"' && cell.trim() === '' && !wasQuoted) { quoted = true; wasQuoted = true; cell = ''; i++; continue; }
      if (ch === ',') { endCell(); i++; continue; }
      if (ch === '\r') { endRow(); i += s.charAt(i + 1) === '\n' ? 2 : 1; continue; }
      if (ch === '\n') { endRow(); i++; continue; }
      if (wasQuoted) { i++; continue; }  // stray text after a closing quote is dropped
      cell += ch; i++;
    }
    if (cell !== '' || wasQuoted || row.length) endRow();
    return rows;
  }

  function guessColumns(header) {
    var h = (header || []).map(function (x) { return String(x === null || x === undefined ? '' : x).toLowerCase().trim(); });
    function first(test) {
      for (var i = 0; i < h.length; i++) if (test(h[i])) return i;
      return null;
    }
    function has(words) { return function (c) { return words.some(function (w) { return c.indexOf(w) >= 0; }); }; }
    return {
      date: first(has(['date'])),
      description: first(has(['description', 'memo', 'payee', 'details', 'name'])),
      amount: first(has(['amount'])),
      out: first(has(['withdrawal', 'debit'])),
      'in': first(has(['deposit', 'credit'])),
      ref: first(function (c) { return c.indexOf('reference') >= 0 || c === 'ref' || c === 'fitid' || c === 'transaction id'; })
    };
  }

  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function realDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1) return false;
    var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return d <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function parseDate(s, format) {
    var t = String(s === null || s === undefined ? '' : s).trim(), m, y, mo, d;
    if (format === 'YYYY-MM-DD') {
      m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
      if (!m) return null;
      y = +m[1]; mo = +m[2]; d = +m[3];
    } else if (format === 'MM/DD/YYYY' || format === 'DD/MM/YYYY') {
      m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
      if (!m) return null;
      y = +m[3];
      if (format === 'MM/DD/YYYY') { mo = +m[1]; d = +m[2]; } else { d = +m[1]; mo = +m[2]; }
    } else return null;
    if (!realDate(y, mo, d)) return null;
    return pad(y, 4) + '-' + pad(mo, 2) + '-' + pad(d, 2);
  }

  function parseAmountCents(s) {
    if (s === null || s === undefined) return null;
    var t = String(s).trim(), neg = false, m;
    if (t === '') return null;
    m = /^\(([\s\S]*)\)$/.exec(t);
    if (m) { neg = true; t = m[1].trim(); }
    m = /^([+-])([\s\S]*)$/.exec(t);
    if (m) { if (neg) return null; neg = m[1] === '-'; t = m[2]; }
    if (t.charAt(0) === '$') t = t.slice(1);
    m = /^(\d{1,3}(?:,\d{3})+|\d+)?(?:\.(\d{1,2}))?$/.exec(t);
    if (!m || (m[1] === undefined && m[2] === undefined)) return null;
    var whole = m[1] ? m[1].replace(/,/g, '') : '0', frac = (m[2] || '') + '00';
    var v = Number(whole) * 100 + Number(frac.slice(0, 2));
    if (!isFinite(v) || v > 9007199254740991) return null;
    return neg ? (v === 0 ? 0 : -v) : v;
  }

  function maskDescription(s) {
    var t = String(s === null || s === undefined ? '' : s);
    t = t.replace(/\d{3}-\d{2}-\d{4}/g, '***-**-****');
    t = t.replace(/\d(?:[ -]?\d){8,}/g, function (mt) { return '****' + mt.replace(/\D/g, '').slice(-4); });
    t = t.replace(/\s+/g, ' ').trim();
    t = t.slice(0, 200);
    return t === '' ? NO_DESC : t;
  }

  function cellAt(row, idx) {
    if (idx === null || idx === undefined) return '';
    var v = row[idx];
    return v === undefined || v === null ? '' : String(v);
  }

  // Shared date / future / amount / zero checks. Returns {row} or {reason}.
  function check(date, cents, desc, ref, today) {
    if (date === null) return { reason: 'date' };
    if (today && date > today) return { reason: 'future' };
    if (cents === null) return { reason: 'amount' };
    if (cents === 0) return { reason: 'zero' };
    return { row: { date: date, amount_cents: cents, description: maskDescription(desc), bank_ref: ref } };
  }

  function buildRows(table, mapping, today) {
    var rows = [], errors = [], mp = mapping || {};
    for (var i = 1; i < (table || []).length; i++) {
      var r = table[i], cents;
      if (mp.amount !== null && mp.amount !== undefined) {
        cents = parseAmountCents(cellAt(r, mp.amount));
        if (cents !== null && mp.invert) cents = cents === 0 ? 0 : -cents;
      } else {
        var o = cellAt(r, mp.out).trim(), n = cellAt(r, mp['in']).trim();
        if ((o === '') === (n === '')) cents = null;
        else {
          var v = parseAmountCents(o === '' ? n : o);
          cents = v === null ? null : (o === '' ? v : (v === 0 ? 0 : -v));
        }
      }
      var ref = cellAt(r, mp.ref).trim();
      var res = check(parseDate(cellAt(r, mp.date), mp.dateFormat), cents, cellAt(r, mp.description), ref === '' ? null : ref, today);
      if (res.row) rows.push(res.row); else errors.push({ line: i + 1, reason: res.reason });
    }
    return { rows: rows, errors: errors };
  }

  function decode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
  function ofxTag(block, name) {
    var m = new RegExp('<' + name + '>([^<\\r\\n]*)', 'i').exec(block);
    return m ? decode(m[1].trim()) : '';
  }

  function parseOfx(text, today) {
    var s = String(text === null || text === undefined ? '' : text), rows = [], errors = [], line = 0;
    var re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|<\/CCSTMTRS>|$)/gi, m;
    while ((m = re.exec(s)) !== null) {
      line++;
      var b = m[1], dm = /^\s*(\d{4})(\d{2})(\d{2})/.exec(ofxTag(b, 'DTPOSTED'));
      var date = dm ? parseDate(dm[1] + '-' + dm[2] + '-' + dm[3], 'YYYY-MM-DD') : null;
      var name = ofxTag(b, 'NAME'), memo = ofxTag(b, 'MEMO');
      var desc = name;
      if (memo !== '' && memo !== name) desc = name === '' ? memo : name + ' ' + memo;
      var ref = ofxTag(b, 'FITID');
      var res = check(date, parseAmountCents(ofxTag(b, 'TRNAMT')), desc, ref === '' ? null : ref, today);
      if (res.row) rows.push(res.row); else errors.push({ line: line, reason: res.reason });
    }
    return { rows: rows, errors: errors };
  }

  /* ---- I1b2: turning a bank row into an entry draft, and finding posted entries it could match ---- */
  function money2(cents) {
    var a = Math.abs(cents), whole = Math.floor(a / 100), frac = a % 100;
    return whole + '.' + (frac < 10 ? '0' : '') + frac;
  }
  function blankDraftLine() { return { account_id: '', debit: '', credit: '', member_id: '', quantity: '', memo: '', segment: 'treasury', tag: '' }; }

  // Same shape as blankForm() in books.js. Line 1 is the cash account, line 2 is left for the manager to pick.
  function draftFromBank(txn, accountId) {
    var amt = Number(txn.amount_cents) || 0, l1 = blankDraftLine();
    l1.account_id = accountId;
    if (amt > 0) l1.debit = money2(amt); else if (amt < 0) l1.credit = money2(amt);
    return { date: txn.txn_date, memo: txn.description, basis: 'both', lines: [l1, blankDraftLine()] };
  }

  function lineCents(x) {
    if (x === null || x === undefined || x === '') return 0;
    var n = Number(x);
    return isFinite(n) ? Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9)) : 0;
  }
  // Net debit minus credit, in cents, of one entry on one account. Rounds each line, so '0.1' + '0.2' is exactly 30.
  function entryNetCents(entry, accountId) {
    var sum = 0;
    ((entry && entry.journal_lines) || []).forEach(function (l) {
      if (l.account_id === accountId) sum += lineCents(l.debit) - lineCents(l.credit);
    });
    return sum;
  }

  function dayNumber(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s === null || s === undefined ? '' : s));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 : null;
  }
  function addDays(s, n) {
    var d = dayNumber(s);
    if (d === null) return null;
    var t = new Date((d + n) * 86400000);
    return pad(t.getUTCFullYear(), 4) + '-' + pad(t.getUTCMonth() + 1, 2) + '-' + pad(t.getUTCDate(), 2);
  }

  function matchCandidates(txn, entries, accountId, matchedIds, days) {
    var max = days === undefined || days === null ? 10 : days, taken = {}, t0 = dayNumber(txn.txn_date), out = [];
    (matchedIds || []).forEach(function (i) { taken[i] = true; });
    if (t0 === null) return out;
    (entries || []).forEach(function (e) {
      var d = dayNumber(e.entry_date);
      if (d === null || taken[e.id] || entryNetCents(e, accountId) !== txn.amount_cents) return;
      var gap = Math.abs(d - t0);
      if (gap <= max) out.push({ id: e.id, entry_date: e.entry_date, memo: e.memo, days: gap });
    });
    out.sort(function (a, b) {
      return a.days - b.days || (a.entry_date < b.entry_date ? -1 : a.entry_date > b.entry_date ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });
    return out;
  }

  /* ---- I1c: bank reconciliation statement. Computed each time, nothing saved. Dates compare as YYYY-MM-DD strings. ---- */
  function byDateId(key) {
    return function (a, b) { return a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0; };
  }
  function reconcile(o) {
    var asOf = o.asOf, acct = o.accountId, entries = o.entries || [], rows = o.bankRows || [];
    var byEntry = {}, byId = {}, bookCents = 0, outstanding = [], notInBooks = [], imported = 0;
    entries.forEach(function (e) { byId[e.id] = e; });
    rows.forEach(function (r) { if (r.matched_entry_id) (byEntry[r.matched_entry_id] = byEntry[r.matched_entry_id] || []).push(r); });
    entries.forEach(function (e) {
      if (!(e.entry_date <= asOf)) return;
      var net = entryNetCents(e, acct);
      if (net === 0) return;
      bookCents += net;
      var cleared = (byEntry[e.id] || []).some(function (r) { return r.txn_date <= asOf; });
      if (!cleared) outstanding.push({ id: e.id, entry_date: e.entry_date, memo: e.memo, cents: net });
    });
    rows.forEach(function (r) {
      if (!(r.txn_date <= asOf)) return;
      var cents = Number(r.amount_cents) || 0, e = r.matched_entry_id ? byId[r.matched_entry_id] : null;
      imported += cents;
      if (!e || !(e.entry_date <= asOf)) notInBooks.push({ id: r.id, txn_date: r.txn_date, description: r.description, cents: cents,
        matched_entry_id: r.matched_entry_id || null, entry_date: e ? e.entry_date : null });
    });
    outstanding.sort(byDateId('entry_date')); notInBooks.sort(byDateId('txn_date'));
    function sum(list) { return list.reduce(function (s, x) { return s + x.cents; }, 0); }
    var out = sum(outstanding), nib = sum(notInBooks), has = o.bankBalanceCents !== null && o.bankBalanceCents !== undefined;
    var adjBank = has ? o.bankBalanceCents + out : null, adjBook = bookCents + nib;
    return { bookCents: bookCents, outstanding: outstanding, outstandingCents: out, notInBooks: notInBooks, notInBooksCents: nib,
      importedBankCents: imported, adjustedBankCents: adjBank, adjustedBookCents: has ? adjBook : null,
      differenceCents: has ? adjBank - adjBook : null };
  }

  root.BankCore = { reconcile: reconcile, parseCsv: parseCsv, guessColumns: guessColumns, parseDate: parseDate, parseAmountCents: parseAmountCents,
    maskDescription: maskDescription, buildRows: buildRows, parseOfx: parseOfx,
    draftFromBank: draftFromBank, entryNetCents: entryNetCents, matchCandidates: matchCandidates, addDays: addDays };
})(typeof window !== 'undefined' ? window : this);
