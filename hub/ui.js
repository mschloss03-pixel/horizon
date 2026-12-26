/* BYC Hub shared UI kit (H2): sortable drill-down tables, dropdown filters, section tabs, period picker, CSV/print.
   Plain script, no build step, no dependencies. Exposes one global: window.HubUI. See docs/hub.md sections 2 and 3.
   Pure functions (sortRows, filterRows, periodRange, priorPeriod, toCSV) never touch the DOM. DOM builders return an
   element and the caller inserts it. Every cell and label is set with textContent, never innerHTML. */
(function () {
  'use strict';

  /* ---------- pure: sorting and filtering ---------- */
  function isBlank(v) { return v === null || v === undefined || v === ''; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  function compareValues(a, b) {
    if (isNum(a) && isNum(b)) return a < b ? -1 : a > b ? 1 : 0;
    return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
  }

  // New array, input untouched. Stable in both directions; null/undefined/'' always last.
  function sortRows(rows, key, dir) {
    var desc = dir === 'desc';
    var tagged = (rows || []).map(function (row, i) { return { row: row, i: i }; });
    tagged.sort(function (x, y) {
      var a = x.row == null ? undefined : x.row[key], b = y.row == null ? undefined : y.row[key];
      var ba = isBlank(a), bb = isBlank(b);
      if (ba || bb) return ba && bb ? x.i - y.i : ba ? 1 : -1;
      var c = compareValues(a, b);
      if (desc) c = -c;
      return c || x.i - y.i;
    });
    return tagged.map(function (t) { return t.row; });
  }

  function filterRows(rows, filters) {
    var keys = Object.keys(filters || {}).filter(function (k) {
      var v = filters[k];
      return !(v === '' || v === null || v === undefined || v === 'all');
    });
    return (rows || []).filter(function (row) {
      for (var i = 0; i < keys.length; i++) if (String(row[keys[i]]) !== String(filters[keys[i]])) return false;
      return true;
    });
  }

  /* ---------- pure: periods (string and integer math only, no Date, so no time-zone shifts) ---------- */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysIn(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function ymd(y, m, d) { return pad(y, 4) + '-' + pad(m, 2) + '-' + pad(d, 2); }
  function validDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y, mo);
  }

  // -> {kind, y, n} for 'YYYY-MM' / 'YYYY-Qn' / 'YYYY', {kind:'custom', from, to} for {from, to}. Throws otherwise.
  function parseSpec(spec) {
    var m;
    if (typeof spec === 'string') {
      if ((m = /^(\d{4})-(\d{2})$/.exec(spec)) && +m[2] >= 1 && +m[2] <= 12) return { kind: 'month', y: +m[1], n: +m[2] };
      if ((m = /^(\d{4})-Q([1-4])$/.exec(spec))) return { kind: 'quarter', y: +m[1], n: +m[2] };
      if ((m = /^(\d{4})$/.exec(spec))) return { kind: 'year', y: +m[1], n: 0 };
    } else if (spec && typeof spec === 'object' && !Array.isArray(spec)) {
      if (!validDate(spec.from) || !validDate(spec.to)) throw new Error('Custom period needs from and to as YYYY-MM-DD');
      if (spec.from > spec.to) throw new Error('Period start is after its end');
      return { kind: 'custom', from: spec.from, to: spec.to };
    }
    throw new Error('Unknown period: ' + (typeof spec === 'string' ? spec : JSON.stringify(spec)));
  }

  function rangeOf(p) {
    if (p.kind === 'month') return { from: ymd(p.y, p.n, 1), to: ymd(p.y, p.n, daysIn(p.y, p.n)), label: MONTHS[p.n - 1] + ' ' + p.y };
    if (p.kind === 'quarter') {
      var m0 = p.n * 3 - 2, m1 = p.n * 3;
      return { from: ymd(p.y, m0, 1), to: ymd(p.y, m1, daysIn(p.y, m1)), label: 'Q' + p.n + ' ' + p.y };
    }
    if (p.kind === 'year') return { from: ymd(p.y, 1, 1), to: ymd(p.y, 12, 31), label: String(p.y) };
    return { from: p.from, to: p.to, label: p.from + ' to ' + p.to };
  }

  function periodRange(spec) { return rangeOf(parseSpec(spec)); }

  function priorPeriod(spec) {
    var p = parseSpec(spec);
    if (p.kind === 'custom') throw new Error('A custom period has no prior period');
    if (p.kind === 'month') return rangeOf(p.n === 1 ? { kind: 'month', y: p.y - 1, n: 12 } : { kind: 'month', y: p.y, n: p.n - 1 });
    if (p.kind === 'quarter') return rangeOf(p.n === 1 ? { kind: 'quarter', y: p.y - 1, n: 4 } : { kind: 'quarter', y: p.y, n: p.n - 1 });
    return rangeOf({ kind: 'year', y: p.y - 1, n: 0 });
  }

  /* ---------- pure: CSV (RFC 4180, with a spreadsheet formula-injection guard) ---------- */
  function csvField(v) {
    if (v === null || v === undefined) return '';
    var s = String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCSV(columns, rows) {
    var lines = [columns.map(function (c) { return csvField(c.label); }).join(',')];
    (rows || []).forEach(function (row) {
      lines.push(columns.map(function (c) { return csvField(row == null ? undefined : row[c.key]); }).join(','));
    });
    return lines.join('\r\n');
  }

  /* ---------- DOM helpers and styles (existing CSS custom properties only) ---------- */
  var CSS = [
    '.hub-table-wrap{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid var(--line);border-radius:12px;background:var(--panel)}',
    '.hub-table{width:100%;border-collapse:collapse;font-size:13px}',
    '.hub-table th,.hub-table td{padding:11px 14px;text-align:left;white-space:nowrap;border-bottom:1px solid var(--line)}',
    '.hub-table th{color:var(--muted);font-weight:600;font-size:12px;letter-spacing:.02em;cursor:pointer;user-select:none;background:var(--panel2)}',
    '.hub-table th[aria-sort="ascending"]::after{content:" \\25B2";font-size:9px}',
    '.hub-table th[aria-sort="descending"]::after{content:" \\25BC";font-size:9px}',
    '.hub-table .num{text-align:right;font-family:var(--mono);font-variant-numeric:tabular-nums}',
    '.hub-table th.num{font-family:inherit}',
    '.hub-table .center{text-align:center}',
    '.hub-table tbody tr:last-child td{border-bottom:0}',
    '.hub-table tr.drill{cursor:pointer}',
    '.hub-table tr.drill:hover td,.hub-table tr.drill:focus-visible td{background:var(--panel2)}',
    '.hub-table tr.drill:focus-visible{outline:2px solid var(--green-deep);outline-offset:-2px}',
    '.hub-table td.hub-state{white-space:normal;color:var(--muted);text-align:center;padding:20px 12px}',
    '.hub-table td.hub-state.err{color:var(--red)}',
    '.hub-table td.hub-state .hub-state-hint{display:block;margin-top:4px;font-size:12px;color:var(--dim)}',
    '.hub-table td.hub-state .hub-btn{margin-top:12px}',
    '.hub-table td.hub-state.loading{padding:16px 14px}',
    '.hub-table td.neg{color:var(--text)}',
    '.hub-table tbody tr:hover td.hub-state{background:transparent}',
    '.hub-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}',
    '.hub-skel{display:flex;flex-direction:column;gap:10px;padding:2px 0}',
    '.hub-skel i{display:block;height:14px;border-radius:6px;background:linear-gradient(90deg,var(--panel2) 25%,var(--line) 50%,var(--panel2) 75%);background-size:200% 100%;animation:hub-shimmer 1.4s linear infinite}',
    '.hub-skel i:nth-child(3n+2){width:72%}.hub-skel i:nth-child(3n){width:48%}',
    '.hub-skel.block i{height:56px;border-radius:12px}',
    '@keyframes hub-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}',
    '@media (prefers-reduced-motion:reduce){.hub-skel i{animation:none}}',
    '.hub-empty{border:1px dashed var(--line);border-radius:12px;padding:24px 16px;text-align:center;color:var(--muted);font-size:13px;line-height:1.5}',
    '.hub-empty b{display:block;color:var(--text);font-size:14px;font-weight:600;margin-bottom:4px}',
    '.hub-empty .hub-btn{margin-top:12px}',
    '.hub-alert{border:1px solid var(--red-deep);border-radius:12px;padding:12px 16px;color:var(--red);font-size:13px;line-height:1.5;display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}',
    '.hub-toolbar{display:flex;flex-wrap:wrap;gap:12px 16px;align-items:flex-end;margin:0 0 12px}',
    '.hub-toolbar>.hub-export{margin-left:auto}',
    '.hub-toolbar .hub-sum{margin:0;font-size:13px;color:var(--muted);align-self:center}',
    '.hub-toolbar .hub-sum b{color:var(--text);font-family:var(--mono);font-variant-numeric:tabular-nums;font-weight:600}',
    '.hub-field{display:inline-flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}',
    '.hub-field{gap:6px;font-weight:500}',
    '.hub-field select,.hub-field input{font:inherit;font-size:14px;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:0 12px;height:38px;min-width:0;color-scheme:dark;accent-color:var(--green-deep)}',
    '.hub-field select{appearance:none;-webkit-appearance:none;padding-right:34px;background-image:url("data:image/svg+xml;utf8,<svg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'8\' viewBox=\'0 0 12 8\'><path d=\'M1 1.5l5 5 5-5\' fill=\'none\' stroke=\'%238793a8\' stroke-width=\'1.8\' stroke-linecap=\'round\' stroke-linejoin=\'round\'/></svg>");background-repeat:no-repeat;background-position:right 12px center}',
    '.hub-field select:hover,.hub-field input:hover{border-color:var(--dim)}',
    '.hub-field select:focus-visible,.hub-field input:focus-visible{outline:2px solid var(--blue,#6aa8ff);outline-offset:1px}',
    '.hub-field input[type="checkbox"]{width:18px;height:18px;padding:0}',
    '.hub-tabs{display:flex;gap:6px;overflow-x:auto;border-bottom:1px solid var(--line);margin:0 0 16px}',
    '.hub-tabs button{font:inherit;font-size:14px;font-weight:500;background:none;border:0;border-bottom:2px solid transparent;color:var(--muted);padding:10px 14px;cursor:pointer;white-space:nowrap}',
    '.hub-tabs button:hover:not(:disabled):not([aria-selected="true"]){color:var(--text)}',
    '.hub-tabs button:focus-visible{outline:2px solid var(--blue,#6aa8ff);outline-offset:-2px;border-radius:6px}',
    '.hub-tabs button[aria-selected="true"]{color:var(--text);border-bottom-color:var(--orange)}',
    '.hub-period{display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px}',
    '.hub-period [hidden]{display:none!important}',
    '.hub-period .hub-err{flex-basis:100%;margin:0;font-size:12px;color:var(--red);min-height:0}',
    '.hub-export{display:flex;gap:8px;flex-wrap:wrap}',
    '.hub-export button,.hub-btn{font:inherit;font-size:13px;font-weight:600;cursor:pointer;border-radius:8px;border:1px solid var(--line);background:var(--panel2);color:var(--text);padding:0 16px;height:36px}',
    '.hub-export button:hover,.hub-btn:hover{border-color:var(--dim);background:var(--line)}',
    '.hub-export button:focus-visible,.hub-btn:focus-visible{outline:2px solid var(--blue,#6aa8ff);outline-offset:2px}',
    '.hub-btn.primary{border-color:var(--orange-deep);background:var(--orange-soft)}',
    '.hub-btn.primary:hover{border-color:var(--orange)}',
    '.hub-btn.ghost{background:transparent;color:var(--muted)}',
    '.hub-btn.ghost:hover{color:var(--text);background:var(--panel2)}',
    '.hub-btn.danger{border-color:var(--red-deep);color:var(--red)}',
    '.hub-export button:disabled,.hub-btn:disabled{opacity:.5;cursor:not-allowed}',
    '.hub-tabs button{min-height:40px}',
    '@media (max-width:640px){.hub-export button,.hub-btn{min-height:44px}.hub-field select,.hub-field input:not([type="checkbox"]){height:44px}.hub-tabs button{min-height:44px}.hub-table th,.hub-table td{padding:11px 10px}.hub-toolbar>.hub-export{margin-left:0}}',
    '.hub-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}',
    'a.hub-stat{display:block;min-width:0;text-decoration:none;color:var(--text);background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px}',
    'a.hub-stat:hover{border-color:var(--dim);background:var(--panel2)}',
    'a.hub-stat:focus-visible{outline:2px solid var(--blue,#6aa8ff);outline-offset:2px}',
    '.hub-stat .k{display:block;font-size:12px;color:var(--muted)}',
    '.hub-stat .v{display:block;margin-top:4px;font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:20px;font-weight:700;line-height:1.2;overflow-wrap:anywhere}',
    '.hub-stat .v.up{color:var(--green)}',
    '.hub-stat .v.dn{color:var(--red)}',
    '.hub-stat .s{display:block;margin-top:4px;font-size:12px;color:var(--muted);line-height:1.5}',
    '.hub-notice{margin:0;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);font-size:13px;color:var(--muted);line-height:1.5}',
    '.hub-notice.err{color:var(--red)}',
    '.hub-notice .hub-btn{margin-top:12px;display:block}'
  ].join('\n');

  /* Members-style page scope (moved out of index.html, design pass 3): add class hub-scope to a page container and its
     labels, inputs, selects, buttons, tables, cards and tiles take the shared look. */
  var SCOPE_CSS = [
    ".hub-scope a{color:var(--blue)}",
    ".hub-scope .me{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:13px;color:var(--muted);min-width:0;margin:0 0 16px}",
    ".hub-scope .me b{color:var(--text);overflow-wrap:anywhere}",
    ".hub-scope .card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:16px;margin:0 0 16px;min-width:0}",
    ".hub-scope .card h2{margin:0 0 4px;font-size:16px;font-weight:600;line-height:1.2}",
    ".hub-scope .sub{font-size:12.5px;color:var(--muted);line-height:1.5;margin:0 0 12px}",
    ".hub-scope .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}",
    ".hub-scope .tile{background:var(--panel2);border:1px solid var(--line);border-radius:12px;padding:12px 16px;min-width:0}",
    ".hub-scope .tile .k{font-size:12px;color:var(--muted);font-weight:400}",
    ".hub-scope .tile .v{font-size:19px;font-weight:700;margin-top:4px;font-family:var(--mono);overflow-wrap:anywhere}",
    ".hub-scope .tile .s{font-size:12px;color:var(--muted);margin-top:3px}",
    ".hub-scope .note{font-size:12.5px;color:var(--muted);line-height:1.5;margin:10px 0 0}",
    ".hub-scope .warn{border:1px solid var(--hot);background:var(--panel2);color:var(--hot);border-radius:10px;padding:10px 12px;font-size:13px}",
    ".hub-scope .err{color:var(--red);font-size:12px;min-height:14px;margin-top:3px}",
    ".hub-scope label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted);min-width:0}",
    ".hub-scope input,.hub-scope textarea{width:100%;min-width:0;background:var(--bg);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:9px 12px;font:inherit;font-size:14px;font-family:var(--mono);color-scheme:dark}",
    ".hub-scope textarea{resize:vertical;min-height:56px;font-family:inherit}",
    ".hub-scope input:focus,.hub-scope textarea:focus{outline:1px solid var(--blue);outline-offset:0}.hub-scope input:focus-visible,.hub-scope textarea:focus-visible,.hub-scope button:focus-visible{outline:2px solid var(--blue);outline-offset:1px}",
    ".hub-scope button{background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:0 16px;height:36px;font:600 13px Inter,system-ui,sans-serif;cursor:pointer}",
    ".hub-scope button:hover{border-color:var(--dim);background:var(--line)}",
    ".hub-scope button:disabled:hover{border-color:var(--line);background:var(--panel2)}",
    ".hub-scope button.ghost{background:transparent;color:var(--muted)}",
    ".hub-scope button.ghost:hover{background:var(--panel2);color:var(--text)}",
    ".hub-scope button:disabled{opacity:.5;cursor:not-allowed}",
    ".hub-scope .row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}",
    ".hub-scope .row>label{flex:1 1 130px}",
    ".hub-scope .toggle{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}",
    ".hub-scope .toggle button{border:0;border-radius:0;background:var(--panel2);color:var(--muted);padding:0 12px;height:30px;font-size:12px}",
    ".hub-scope .toggle button.on{background:var(--line);color:var(--text)}",
    ".hub-scope .charthead{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}",
    ".hub-scope #chart{width:100%;height:240px;display:block}",
    ".hub-scope .tablewrap{overflow-x:auto}",
    ".hub-scope table{width:100%;border-collapse:collapse;font-size:12.5px}",
    ".hub-scope th,.hub-scope td{text-align:right;padding:8px 12px;border-bottom:1px solid var(--line);font-family:var(--mono);overflow-wrap:anywhere}",
    ".hub-scope th:first-child,.hub-scope td:first-child{text-align:left}",
    ".hub-scope select{appearance:none;-webkit-appearance:none;width:100%;min-width:0;font:inherit;font-size:14px;font-family:var(--mono);color:var(--text);background-color:var(--bg);border:1px solid var(--line);border-radius:8px;padding:0 34px 0 12px;height:38px;color-scheme:dark;background-image:url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'><path d='M1 1.5l5 5 5-5' fill='none' stroke='%238793a8' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/></svg>\");background-repeat:no-repeat;background-position:right 12px center}",
    ".hub-scope select:focus-visible{outline:2px solid var(--blue);outline-offset:1px}",
    "@media (max-width:640px){.hub-scope th,.hub-scope td{padding:8px 6px}}",
    ".hub-scope td.note-c{text-align:left;font-family:inherit;color:var(--muted);max-width:160px}",
    ".hub-scope th{color:var(--muted);font-weight:500;font-size:11px}",
    ".hub-scope #stress .sgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px 12px;margin:0 0 14px}",
    ".hub-scope #stress select{width:100%;min-width:0;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:9px 12px;font:inherit;font-size:14px;font-family:var(--mono);color-scheme:dark}",
    ".hub-scope #stress select:focus-visible{outline:2px solid var(--blue);outline-offset:1px}",
    ".hub-scope #stress .sumline{font-size:13px;line-height:1.55;color:var(--text);margin:0 0 14px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--panel2)}",
    ".hub-scope #stress .kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px 12px;margin:0 0 14px}",
    ".hub-scope #stress .kv div{min-width:0;font-size:11px;color:var(--muted)}",
    ".hub-scope #stress .kv b{display:block;font-size:15px;color:var(--text);font-weight:600;font-family:var(--mono);margin-top:2px;overflow-wrap:anywhere}",
    ".hub-scope #stress table{table-layout:fixed;margin:0 0 14px}",
    ".hub-scope #stress th,.hub-scope #stress td{padding:6px 4px}",
    ".hub-scope #stress h3{margin:0 0 8px;font-size:12px;font-weight:600;color:var(--text)}",
    ".hub-scope #stress .s-ok{color:var(--green)}",
    ".hub-scope #stress .s-mc{color:#ff8a4c}",
    ".hub-scope #stress .s-liq{color:var(--red)}",
    ".hub-scope #stress .stsince{max-width:260px;margin:0 0 10px}",
    ".hub-scope .tile .k{display:block}",
    ".hub-scope .tile .v{white-space:normal;overflow:visible;text-overflow:clip;color:var(--text)}",
    ".hub-scope .tile{border-top:1px solid var(--line)}",
    ".hub-scope td{border-top:0;white-space:normal;vertical-align:baseline}",
    ".hub-scope th{letter-spacing:normal}",
    ".hub-scope footer{display:block;margin-top:20px;padding-top:12px;border-top:1px solid var(--line);font-size:12px;color:var(--muted);line-height:1.5}",
    ".hub-scope [hidden]{display:none!important}",
    ".hub-scope .tile.hero{grid-column:1/-1;order:-1;padding:16px}",
    ".hub-scope .tile.hero .k{font-size:12px}",
    ".hub-scope .tile.hero .v{font-size:32px;line-height:1.2;letter-spacing:-.01em;font-variant-numeric:tabular-nums}",
    ".hub-scope .tile .v{font-variant-numeric:tabular-nums}",
    ".hub-scope .hub-empty{border:1px dashed var(--line);background:transparent;color:var(--muted);border-radius:12px;padding:16px;font-size:13px}",
    ".hub-scope .note.err-line{color:var(--red)}",
    ".hub-scope #stress td.s-ok,.hub-scope #stress td.s-mc,.hub-scope #stress td.s-liq{white-space:nowrap}",
    ".hub-scope .me{justify-content:space-between}",
    "@media (max-width:640px){.hub-scope button{min-height:44px}.hub-scope .toggle button{min-height:40px}.hub-scope input,.hub-scope select,.hub-scope textarea{min-height:44px}.hub-scope .me{gap:8px}.hub-scope .tile.hero .v{font-size:28px}.hub-scope #stress th,.hub-scope #stress td{font-size:11.5px}}",
    ".hub-scope #rosterTable th,.hub-scope #rosterTable td{text-align:left;font-family:inherit;font-size:13px}",
    ".hub-scope #rosterTable td.who{color:var(--text);font-weight:500}",
    ".hub-scope #rosterTable td.role,.hub-scope #rosterTable td:last-child{color:var(--muted)}",
    ".hub-scope #rosterTable tr.me-row td.who{color:var(--green)}",
    ".hub-scope #rosterTable td:last-child,.hub-scope #rosterTable th:last-child{text-align:right}"
  ];

  function injectStyles() {
    if (document.getElementById('hub-ui-css')) return;
    var st = document.createElement('style');
    st.id = 'hub-ui-css';
    st.textContent = CSS + '\n' + SCOPE_CSS.join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  var uid = 0;
  function nextId(prefix) { uid += 1; return prefix + '-' + uid; }


  /* ---------- loading, empty and error states ---------- */
  // Placeholder lines while data loads. Screen readers get the word "Loading…" (kept as text for tests and assistive tech).
  function skeleton(opts) {
    injectStyles();
    opts = opts || {};
    var box = el('div', 'hub-skel' + (opts.block ? ' block' : ''));
    box.setAttribute('role', 'status');
    box.appendChild(el('span', 'hub-sr', opts.label || 'Loading…'));
    for (var i = 0; i < (opts.rows || 3); i++) box.appendChild(el('i'));
    return box;
  }
  // Empty state with the next action: {title, text, action:{label,onClick}}
  function empty(opts) {
    injectStyles();
    opts = opts || {};
    var box = el('div', 'hub-empty');
    if (opts.title) box.appendChild(el('b', '', opts.title));
    if (opts.text) box.appendChild(el('span', '', opts.text));
    if (opts.action) {
      var b = el('button', 'hub-btn', opts.action.label); b.type = 'button';
      b.addEventListener('click', opts.action.onClick);
      box.appendChild(el('br')); box.appendChild(b);
    }
    return box;
  }
  // Error state: message plus an optional Retry button
  function errorState(opts) {
    injectStyles();
    opts = opts || {};
    var box = el('div', 'hub-alert');
    box.setAttribute('role', 'alert');
    box.appendChild(el('span', '', opts.message || 'Something went wrong.'));
    if (typeof opts.onRetry === 'function') {
      var b = el('button', 'hub-btn', 'Try again'); b.type = 'button';
      b.addEventListener('click', opts.onRetry);
      box.appendChild(b);
    }
    return box;
  }

  /* ---------- table ---------- */
  function table(opts) {
    injectStyles();
    opts = opts || {};
    var columns = opts.columns || [];
    var rows = opts.rows || [];
    var state = { key: opts.sortKey || null, dir: opts.sortDir === 'desc' ? 'desc' : 'asc' };
    var wrap = el('div', 'hub-table-wrap');
    var tbl = el('table', 'hub-table');
    var thead = el('thead'), headRow = el('tr'), tbody = el('tbody');
    var ths = [];

    columns.forEach(function (c) {
      var th = el('th', c.align === 'right' ? 'num' : c.align === 'center' ? 'center' : '', c.label);
      th.scope = 'col';
      th.tabIndex = 0;
      th.setAttribute('data-key', c.key);
      var activate = function () {
        if (state.key === c.key) state.dir = state.dir === 'asc' ? 'desc' : 'asc';
        else { state.key = c.key; state.dir = 'asc'; }
        render();
      };
      th.addEventListener('click', activate);
      th.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
      ths.push(th);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    tbl.appendChild(thead);
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);

    function stateRow(text, isErr, extra) {
      var tr = el('tr'), td = el('td', 'hub-state' + (isErr ? ' err' : ''), text);
      if (extra && extra.hint) td.appendChild(el('span', 'hub-state-hint', extra.hint));
      if (extra && extra.action) {
        var ab = el('button', 'hub-btn', extra.action.label); ab.type = 'button';
        ab.addEventListener('click', extra.action.onClick);
        td.appendChild(ab);
      }
      td.colSpan = Math.max(1, columns.length);
      if (isErr) td.setAttribute('role', 'alert');
      tr.appendChild(td);
      return tr;
    }

    function cellText(c, row) {
      var v = row == null ? undefined : row[c.key];
      if (typeof c.format === 'function') { var t = c.format(v, row); return t === null || t === undefined ? '' : String(t); }
      return v === null || v === undefined ? '' : String(v);
    }

    function render() {
      ths.forEach(function (th) {
        if (state.key && th.getAttribute('data-key') === state.key) th.setAttribute('aria-sort', state.dir === 'asc' ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
      });
      while (tbody.firstChild) tbody.removeChild(tbody.firstChild);
      if (opts.error) { tbody.appendChild(stateRow(opts.error, true)); return; }
      if (opts.loading) {
        var lt = el('tr'), ltd = el('td', 'hub-state loading');
        ltd.colSpan = Math.max(1, columns.length);
        ltd.appendChild(skeleton({ rows: 4 }));
        lt.appendChild(ltd); tbody.appendChild(lt); return;
      }
      if (!rows.length) { tbody.appendChild(stateRow(opts.empty || 'Nothing here yet.', false, { hint: opts.emptyHint, action: opts.emptyAction })); return; }
      var shown = state.key ? sortRows(rows, state.key, state.dir) : rows.slice();
      shown.forEach(function (row) {
        var tr = el('tr');
        columns.forEach(function (c) {
          tr.appendChild(el('td', c.align === 'right' ? 'num' : c.align === 'center' ? 'center' : '', cellText(c, row)));
        });
        if (typeof opts.onRowClick === 'function') {
          tr.className = 'drill';
          tr.tabIndex = 0;
          tr.addEventListener('click', function () { opts.onRowClick(row); });
          tr.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); opts.onRowClick(row); }
          });
        }
        tbody.appendChild(tr);
      });
    }

    render();
    return wrap;
  }

  /* ---------- dropdown ---------- */
  function dropdown(opts) {
    injectStyles();
    opts = opts || {};
    var label = el('label', 'hub-field');
    label.appendChild(el('span', '', opts.label || ''));
    var sel = el('select');
    (opts.options || []).forEach(function (o) {
      var op = el('option', '', o.label);
      op.value = String(o.value);
      sel.appendChild(op);
    });
    if (opts.value !== undefined && opts.value !== null) sel.value = String(opts.value);
    sel.addEventListener('change', function () { if (typeof opts.onChange === 'function') opts.onChange(sel.value); });
    label.appendChild(sel);
    return label;
  }

  /* ---------- tabs (roving tabindex, arrow keys) ---------- */
  function tabs(opts) {
    injectStyles();
    opts = opts || {};
    var list = opts.tabs || [];
    var row = el('div', 'hub-tabs');
    row.setAttribute('role', 'tablist');
    var buttons = list.map(function (t) {
      var b = el('button', '', t.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('data-id', t.id);
      b.addEventListener('click', function () { select(t.id, false); });
      row.appendChild(b);
      return b;
    });
    var active = null;

    function mark(id) {
      active = id;
      buttons.forEach(function (b) {
        var on = b.getAttribute('data-id') === String(id);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      reveal();
    }
    // Scroll the row sideways (never the page) so the active button is fully visible, with an 8px margin.
    function revealNow() {
      var b = null;
      for (var i = 0; i < buttons.length; i++) if (buttons[i].getAttribute('data-id') === String(active)) b = buttons[i];
      if (!b || row.clientWidth <= 0) return;
      var left = b.offsetLeft, right = left + b.offsetWidth, view = row.scrollLeft, w = row.clientWidth;
      if (b.offsetParent !== row) { left -= row.offsetLeft; right -= row.offsetLeft; }
      var target = view;
      if (left < view) target = left - 8;
      else if (right > view + w) target = right - w + 8;
      if (target !== view) row.scrollLeft = Math.max(0, target);  // instant, so reduced-motion is respected
    }
    function reveal() {
      if (row.isConnected) { revealNow(); return; }
      if (pending || typeof requestAnimationFrame !== 'function') return;
      pending = true;
      requestAnimationFrame(function () { pending = false; if (row.isConnected) revealNow(); });
    }
    var pending = false;
    function select(id, focus) {
      var changed = String(id) !== String(active);
      mark(id);
      if (focus) for (var i = 0; i < buttons.length; i++) if (buttons[i].getAttribute('data-id') === String(id)) buttons[i].focus();
      if (changed && typeof opts.onChange === 'function') opts.onChange(id);
    }

    row.addEventListener('keydown', function (e) {
      if (!list.length) return;
      var idx = 0;
      for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(active)) idx = i;
      var next = null;
      if (e.key === 'ArrowRight') next = (idx + 1) % list.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + list.length) % list.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = list.length - 1;
      if (next === null) return;
      e.preventDefault();
      select(list[next].id, true);
    });

    var first = list.length ? list[0].id : null;
    var start = list.some(function (t) { return String(t.id) === String(opts.active); }) ? opts.active : first;
    if (start !== null) mark(start);
    return row;
  }

  /* ---------- period picker ---------- */
  function periodPicker(opts) {
    injectStyles();
    opts = opts || {};
    var box = el('div', 'hub-period');
    var errId = nextId('hub-period-err');
    var now = new Date();  // only to pick a sensible default when no value is given
    var p = null;
    try { p = parseSpec(opts.value); } catch (e) { p = { kind: 'month', y: now.getFullYear(), n: now.getMonth() + 1 }; }

    function field(text, input) {
      var l = el('label', 'hub-field');
      l.appendChild(el('span', '', text));
      l.appendChild(input);
      input.setAttribute('aria-describedby', errId);
      return l;
    }
    function input(type, value, name) {
      var i = el('input');
      i.type = type;
      i.name = name;
      if (value !== undefined) i.value = value;
      return i;
    }

    var kind = el('select');
    [['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year'], ['custom', 'Custom']].forEach(function (k) {
      var o = el('option', '', k[1]); o.value = k[0]; kind.appendChild(o);
    });
    kind.name = 'kind';
    kind.value = p.kind;

    var y0 = p.kind === 'custom' ? +p.from.slice(0, 4) : p.y;
    var monthIn = input('month', p.kind === 'month' ? ymd(p.y, p.n, 1).slice(0, 7) : pad(y0, 4) + '-01', 'month');
    var qYear = input('number', String(y0), 'qyear'); qYear.min = '1900'; qYear.max = '9999'; qYear.step = '1';
    var qSel = el('select'); qSel.name = 'quarter';
    [1, 2, 3, 4].forEach(function (q) { var o = el('option', '', 'Q' + q); o.value = String(q); qSel.appendChild(o); });
    qSel.value = String(p.kind === 'quarter' ? p.n : 1);
    var yearIn = input('number', String(y0), 'year'); yearIn.min = '1900'; yearIn.max = '9999'; yearIn.step = '1';
    var fromIn = input('date', p.kind === 'custom' ? p.from : '', 'from');
    var toIn = input('date', p.kind === 'custom' ? p.to : '', 'to');

    var groups = {
      month: [field('Month', monthIn)],
      quarter: [field('Year', qYear), field('Quarter', qSel)],
      year: [field('Year', yearIn)],
      custom: [field('From', fromIn), field('To', toIn)]
    };
    var err = el('p', 'hub-err');
    err.id = errId;
    err.setAttribute('role', 'alert');
    err.hidden = true;

    box.appendChild(field('Period', kind));
    Object.keys(groups).forEach(function (k) { groups[k].forEach(function (g) { box.appendChild(g); }); });
    box.appendChild(err);

    function showGroups() {
      Object.keys(groups).forEach(function (k) { groups[k].forEach(function (g) { g.hidden = k !== kind.value; }); });
    }
    function currentSpec() {
      var k = kind.value;
      if (k === 'month') return monthIn.value;
      if (k === 'quarter') return qYear.value + '-Q' + qSel.value;
      if (k === 'year') return yearIn.value;
      return { from: fromIn.value, to: toIn.value };
    }
    function clearErr() { err.textContent = ''; err.hidden = true; }
    function emit() {
      var r;
      // a custom range waits for both dates instead of flagging an error while the user is still typing
      if (kind.value === 'custom' && (!fromIn.value || !toIn.value)) { clearErr(); return; }
      try { r = periodRange(currentSpec()); } catch (e) {
        var spec = currentSpec();
        err.textContent = kind.value === 'custom' && validDate(spec.from) && validDate(spec.to)
          ? 'The start date is after the end date.' : 'Enter a valid ' + kind.value + '.';
        err.hidden = false;
        return;
      }
      clearErr();
      if (typeof opts.onChange === 'function') opts.onChange(r);
    }

    kind.addEventListener('change', function () { showGroups(); emit(); });
    [monthIn, qYear, qSel, yearIn, fromIn, toIn].forEach(function (i) { i.addEventListener('change', emit); });
    showGroups();
    return box;
  }

  /* ---------- stat tile and notice (Home) ---------- */
  // opts: {href, label, value, sub, tone: 'up'|'dn'|''}. The whole tile is one link that drills into its section.
  function statTile(opts) {
    injectStyles();
    var a = el('a', 'hub-stat');
    a.href = opts.href || '#/home';
    a.appendChild(el('span', 'k', opts.label));
    a.appendChild(el('span', 'v' + (opts.tone ? ' ' + opts.tone : ''), opts.value));
    if (opts.sub) a.appendChild(el('span', 's', opts.sub));
    return a;
  }

  // Empty, loading and error state for a block that is not a table. opts: {kind: 'empty'|'loading'|'error', text, action}
  function notice(opts) {
    injectStyles();
    var d = el('p', 'hub-notice' + (opts.kind === 'error' ? ' err' : ''), opts.text);
    if (opts.kind === 'error') d.setAttribute('role', 'alert'); else d.setAttribute('role', 'status');
    if (opts.action) {
      var b = el('button', 'hub-btn', opts.action.label); b.type = 'button';
      b.addEventListener('click', opts.action.onClick);
      d.appendChild(b);
    }
    return d;
  }

  /* ---------- export bar (CSV download, print) ---------- */
  function exportBar(opts) {
    injectStyles();
    opts = opts || {};
    var bar = el('div', 'hub-export');
    var csvBtn = el('button', '', 'Download CSV'); csvBtn.type = 'button';
    var printBtn = el('button', '', 'Print'); printBtn.type = 'button';
    csvBtn.addEventListener('click', function () {
      var rows = typeof opts.rows === 'function' ? opts.rows() : opts.rows;
      var blob = new Blob([toCSV(opts.columns || [], rows || [])], { type: 'text/csv;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = opts.filename || 'export.csv';
      a.hidden = true;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    });
    printBtn.addEventListener('click', function () { window.print(); });
    bar.appendChild(csvBtn);
    bar.appendChild(printBtn);
    return bar;
  }

  /* ---------- page header: the one title block every page starts with (docs/design.md section 12) ---------- */
  function pageHeader(opts) {
    injectStyles();
    opts = opts || {};
    var h = el('header', 'hub-pagehead');
    h.appendChild(el('h1', 'hub-title', opts.title || ''));
    var sub = el('p', 'hub-sub', opts.sub || '');
    if (!opts.sub) sub.hidden = true;
    h.appendChild(sub);
    if (opts.actions && opts.actions.length) {
      var a = el('div', 'hub-actions');
      opts.actions.forEach(function (x) { a.appendChild(x); });
      h.appendChild(a);
    }
    return h;
  }

  injectStyles();  // the scope styles are needed before any builder runs (Members markup is static)

  window.HubUI = {
    sortRows: sortRows,
    filterRows: filterRows,
    periodRange: periodRange,
    priorPeriod: priorPeriod,
    toCSV: toCSV,
    table: table,
    dropdown: dropdown,
    tabs: tabs,
    periodPicker: periodPicker,
    exportBar: exportBar,
    skeleton: skeleton,
    empty: empty,
    errorState: errorState,
    statTile: statTile,
    notice: notice,
    pageHeader: pageHeader
  };
})();
