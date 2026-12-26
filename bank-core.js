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

  root.BankCore = { parseCsv: parseCsv, guessColumns: guessColumns, parseDate: parseDate, parseAmountCents: parseAmountCents,
    maskDescription: maskDescription, buildRows: buildRows, parseOfx: parseOfx };
})(typeof window !== 'undefined' ? window : this);
