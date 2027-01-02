/* BYC Hub: Tax & legal, step T1b: the compliance calendar. See docs/hub.md section 6 and 8 (T1).
   Plain script, no dependencies beyond the HubUI kit. Reads entities and compliance_items through RLS with the user's
   session; managers add items and mark them done or waived through add_compliance_item / complete_compliance_item.
   Pure helpers are exported on window.HubTax (tested in tests/test_hub_tax_browser.py). Reminders only, not tax advice. */
(function () {
  'use strict';

  var CATEGORIES = [['federal_tax', 'Federal tax'], ['state', 'State'], ['information_return', 'Information return'],
    ['member_reminder', 'Member reminder'], ['other', 'Other']];
  var RECURRENCES = [['none', 'None'], ['quarterly', 'Quarterly'], ['annual', 'Annual']];
  var KINDS = [['formation', 'Formation'], ['ein_letter', 'EIN letter'], ['registered_agent', 'Registered agent'],
    ['operating_agreement', 'Operating agreement'], ['ownership', 'Ownership'], ['other', 'Other']];
  var METHODS = [['meeting', 'Meeting'], ['written_consent', 'Written consent'], ['email', 'Email'], ['other', 'Other']];
  var VOTES = [['for', 'For'], ['against', 'Against'], ['abstain', 'Abstain']];
  var OUTCOMES = [['approved', 'Approved'], ['rejected', 'Rejected'], ['withdrawn', 'Withdrawn']];
  var CLOSE_NOTE = 'This records the outcome you declare. It doesn’t count votes; the voting rule comes from the operating agreement.';
  var FOOT2 = 'Don’t store SSNs, member tax IDs, or bank or broker logins here.';
  var DOC_KINDS = [['operating_agreement', 'Operating agreement'], ['formation', 'Formation'], ['ein_letter', 'EIN letter'],
    ['bank_statement', 'Bank statement'], ['broker_statement', 'Broker statement'], ['receipt', 'Receipt'], ['invoice', 'Invoice'],
    ['tax', 'Tax'], ['other', 'Other']];
  var LINK_KINDS = [['journal_entry', 'Journal entry'], ['entity_record', 'Entity record'], ['approval', 'Approval'], ['compliance_item', 'Compliance item']];
  var DOC_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'text/csv'];
  var DOC_MAX = 20971520;
  var BUCKET = 'hub-documents';
  var FOOT3 = 'Files are private to this entity’s managers and can’t be deleted. Don’t upload SSNs, member tax IDs, or bank or broker logins.';
  var FOOT = 'Reminders only. Your tax preparer and counsel decide what is due.';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /* ---------- pure helpers ---------- */
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysIn(y, m) { return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]; }
  function parseISO(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === 'string' ? s : '');
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo)) return null;
    return { y: y, m: mo, d: d };
  }
  function validISO(s) { return parseISO(s) !== null; }
  function dayNum(s) { var p = parseISO(s); return p ? Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86400000) : NaN; }
  function addDays(s, n) {
    var t = new Date((dayNum(s) + n) * 86400000);
    return pad(t.getUTCFullYear(), 4) + '-' + pad(t.getUTCMonth() + 1, 2) + '-' + pad(t.getUTCDate(), 2);
  }
  function labelOf(pairs, v) { for (var i = 0; i < pairs.length; i++) if (pairs[i][0] === v) return pairs[i][1]; return String(v || ''); }
  function allowed(pairs, v) { for (var i = 0; i < pairs.length; i++) if (pairs[i][0] === v) return true; return false; }

  // same rule as complete_compliance_item: own due date + 3 or 12 months, clamped to the last day of that month
  function nextDue(due, recurrence) {
    var add = recurrence === 'quarterly' ? 3 : recurrence === 'annual' ? 12 : 0;
    var p = parseISO(due);
    if (!add || !p) return null;
    var idx = p.y * 12 + (p.m - 1) + add, y = Math.floor(idx / 12), m = idx % 12 + 1;
    return pad(y, 4) + '-' + pad(m, 2) + '-' + pad(Math.min(p.d, daysIn(y, m)), 2);
  }

  function groups(items, today) {
    var out = { overdue: [], soon: [], later: [], closed: [] };
    var t = dayNum(today), horizon = addDays(today, 30);
    (items || []).forEach(function (it) {
      if (it.status !== 'open') { out.closed.push(it); return; }
      var c = {}; for (var k in it) if (Object.prototype.hasOwnProperty.call(it, k)) c[k] = it[k];
      c.daysLeft = dayNum(it.due_date) - t;
      (it.due_date < today ? out.overdue : it.due_date <= horizon ? out.soon : out.later).push(c);
    });
    ['overdue', 'soon', 'later'].forEach(function (g) {
      out[g].sort(function (a, b) { return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0; });
    });
    out.closed.sort(function (a, b) {
      var x = a.completed_on || '', y = b.completed_on || '';
      return x < y ? 1 : x > y ? -1 : 0;
    });
    return out;
  }

  function validateNew(form, today) {
    form = form || {};
    var title = String(form.title === undefined || form.title === null ? '' : form.title).trim();
    if (title.length < 1 || title.length > 120) return 'Enter a title of 1 to 120 characters.';
    if (!allowed(CATEGORIES, form.category)) return 'Choose a category.';
    if (!allowed(RECURRENCES, form.recurrence)) return 'Choose how often it repeats.';
    if (!validISO(form.due_date)) return 'Enter a valid due date.';
    if (String(form.notes === undefined || form.notes === null ? '' : form.notes).length > 500) return 'Notes can be up to 500 characters.';
    return '';
  }

  function dateLabel(iso) {
    var p = parseISO(iso);
    return p ? MONTHS[p.m - 1] + ' ' + p.d + ', ' + p.y : '';
  }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function dueText(daysLeft) {
    if (daysLeft < 0) return plural(-daysLeft, 'day') + ' overdue';
    if (daysLeft === 0) return 'today';
    return 'in ' + plural(daysLeft, 'day');
  }

  function kindIdx(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i][0] === k) return i; return KINDS.length; }
  function cmpDesc(a, b) { return a < b ? 1 : a > b ? -1 : 0; }

  // current = records nothing supersedes; history = the chain each one replaced, newest first
  function currentRecords(records) {
    var list = records || [], byId = {}, replaced = {};
    list.forEach(function (r) { byId[r.id] = r; if (r.supersedes) replaced[r.supersedes] = true; });
    var current = list.filter(function (r) { return !replaced[r.id]; });
    current.sort(function (a, b) {
      var k = kindIdx(a.kind) - kindIdx(b.kind); if (k) return k;
      var ad = a.effective_date || null, bd = b.effective_date || null;
      if (ad !== bd) { if (!ad) return 1; if (!bd) return -1; return cmpDesc(ad, bd); }
      return cmpDesc(a.created_at || '', b.created_at || '');
    });
    var history = {};
    current.forEach(function (r) {
      var chain = [], seen = {}, p = r.supersedes ? byId[r.supersedes] : null;
      while (p && !seen[p.id]) { seen[p.id] = true; chain.push(p); p = p.supersedes ? byId[p.supersedes] : null; }
      history[r.id] = chain;
    });
    return { current: current, history: history };
  }

  function validateRecord(form) {
    form = form || {};
    var str = function (v) { return String(v === undefined || v === null ? '' : v); };
    var title = str(form.title).trim(), details = str(form.details), ref = str(form.document_ref), when = str(form.effective_date);
    if (title.length < 1 || title.length > 120) return 'Enter a title of 1 to 120 characters.';
    if (!allowed(KINDS, form.kind)) return 'Choose a kind.';
    if (when !== '' && !validISO(when)) return 'Enter a valid effective date.';
    if (details.length > 2000) return 'Details can be up to 2000 characters.';
    if (ref.length > 300) return 'The document reference can be up to 300 characters.';
    var id = /[0-9]{3}-[0-9]{2}-[0-9]{4}/, nine = /[0-9]{9}/;
    if (id.test(title) || nine.test(title) || id.test(details) || nine.test(details)) return 'Don’t enter SSNs or tax ID numbers here.';
    return '';
  }

  /* ---------- approvals helpers (T1d) ---------- */
  function tally(votes, approvalId) {
    var t = { 'for': 0, against: 0, abstain: 0, total: 0 };
    (votes || []).forEach(function (v) {
      if (v.approval_id !== approvalId || !Object.prototype.hasOwnProperty.call(t, v.vote) || v.vote === 'total') return;
      t[v.vote]++; t.total++;
    });
    return t;
  }
  function myVote(votes, approvalId, userId) {
    var list = votes || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].approval_id === approvalId && list[i].member_id === userId && allowed(VOTES, list[i].vote)) return list[i].vote;
    }
    return null;
  }
  function approvalGroups(approvals) {
    var out = { open: [], closed: [] };
    (approvals || []).forEach(function (a) { (a.status === 'open' ? out.open : out.closed).push(a); });
    out.open.sort(function (a, b) { return cmpDesc(a.opened_at || '', b.opened_at || ''); });
    out.closed.sort(function (a, b) { return cmpDesc(a.closed_at || '', b.closed_at || ''); });
    return out;
  }
  function validateApproval(form) {
    form = form || {};
    var str = function (v) { return String(v === undefined || v === null ? '' : v); };
    var subject = str(form.subject).trim(), details = str(form.details);
    if (subject.length < 1 || subject.length > 200) return 'Enter a subject of 1 to 200 characters.';
    if (!allowed(METHODS, form.method)) return 'Choose a method.';
    if (details.length > 2000) return 'Details can be up to 2000 characters.';
    var id = /[0-9]{3}-[0-9]{2}-[0-9]{4}/, nine = /[0-9]{9}/;
    if (id.test(details) || nine.test(details)) return 'Don’t enter SSNs or tax ID numbers here.';
    return '';
  }

  /* ---------- documents helpers (T2b) ---------- */
  function safeFileName(name) {
    var n = String(name === undefined || name === null ? '' : name).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '');
    if (!n) return 'file';
    if (n.length > 100) {
      var m = /\.[A-Za-z0-9_-]{1,4}$/.exec(n), ext = m ? m[0] : '';
      n = n.slice(0, n.length - ext.length).slice(0, 100 - ext.length) + ext;
    }
    return n;
  }
  function docPath(entity, uuid, fileName) { return entity + '/' + uuid + '/' + fileName; }
  function fmtSize(bytes) {
    var b = Number(bytes) || 0;
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }
  function validateUpload(form, todayIso) {
    form = form || {};
    var str = function (v) { return String(v === undefined || v === null ? '' : v); };
    var title = str(form.title).trim(), when = str(form.doc_date), f = form.file;
    if (title.length < 1 || title.length > 120) return 'Enter a title of 1 to 120 characters.';
    if (!allowed(DOC_KINDS, form.kind)) return 'Choose a kind.';
    if (!f) return 'Choose a file.';
    if (DOC_TYPES.indexOf(f.type) < 0) return 'Only PDF, PNG, JPEG or CSV files are allowed.';
    if (typeof f.size !== 'number' || !(f.size >= 1) || f.size > DOC_MAX) return 'The file must be between 1 byte and 20 MB.';
    if (when !== '' && (!validISO(when) || when > todayIso)) return 'Enter a valid document date that is today or earlier.';
    if (/[0-9]{3}-[0-9]{2}-[0-9]{4}/.test(title) || /[0-9]{9}/.test(title)) return 'Don’t enter SSNs or tax ID numbers here.';
    return '';
  }

  /* ---------- attach helpers (T2c) ---------- */
  function targetLabel(kind, row) {
    row = row || {};
    var str = function (v) { return String(v === undefined || v === null ? '' : v); };
    if (kind === 'journal_entry') {
      var memo = str(row.memo).trim();
      memo = !memo ? '(no memo)' : memo.length > 60 ? memo.slice(0, 60) + '…' : memo;
      return dateLabel(row.entry_date) + ' · ' + memo;
    }
    if (kind === 'entity_record') {
      var d = dateLabel(row.effective_date);
      return str(row.title) + (d ? ' (' + d + ')' : '');
    }
    if (kind === 'approval') return str(row.subject) + ' (opened ' + dateLabel(str(row.opened_at).slice(0, 10)) + ')';
    if (kind === 'compliance_item') return str(row.title) + ' (due ' + dateLabel(row.due_date) + ')';
    return str(row.id);
  }
  function targetOptions(kind, rows, links, docId) {
    var done = {}, replaced = {};
    (links || []).forEach(function (l) { if (l.document_id === docId && l.target_kind === kind) done[l.target_id] = true; });
    if (kind === 'entity_record') (rows || []).forEach(function (r) { if (r.supersedes) replaced[r.supersedes] = true; });
    var out = [];
    (rows || []).forEach(function (r) {
      if (done[r.id] || replaced[r.id]) return;
      out.push({ value: r.id, label: targetLabel(kind, r) });
    });
    return out;
  }
  function linkSummary(links, docId) {
    var n = {};
    (links || []).forEach(function (l) { if (l.document_id === docId) n[l.target_kind] = (n[l.target_kind] || 0) + 1; });
    var out = [];
    LINK_KINDS.forEach(function (k) { if (n[k[0]] > 0) out.push({ kind: k[0], label: k[1], count: n[k[0]] }); });
    return out;
  }
  function validateLink(form, options) {
    form = form || {};
    if (!allowed(LINK_KINDS, form.kind)) return 'Choose what to attach it to.';
    var t = form.target, ok = false;
    (options || []).forEach(function (o) { if (t !== undefined && t !== null && t !== '' && o.value === t) ok = true; });
    return ok ? '' : 'Choose an item.';
  }

  window.HubTax = { targetLabel: targetLabel, targetOptions: targetOptions, linkSummary: linkSummary, validateLink: validateLink, safeFileName: safeFileName, docPath: docPath, fmtSize: fmtSize, validateUpload: validateUpload, approvalGroups: approvalGroups, tally: tally, myVote: myVote, validateApproval: validateApproval, nextDue: nextDue, groups: groups, validateNew: validateNew, dateLabel: dateLabel, dueText: dueText,
    currentRecords: currentRecords, validateRecord: validateRecord };

  /* ---------- styles (tokens only) ---------- */
  var S0 = 'section[data-route="tax"] ';
  var CSS = [
    S0 + '.tax-wrap{max-width:980px;margin:0 auto;min-width:0;display:flex;flex-direction:column;gap:20px}',
    S0 + '.tax-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between}',
    S0 + '.tax-group{display:flex;flex-direction:column;gap:8px;min-width:0}',
    S0 + '.tax-group>h2,' + S0 + '.tax-group>summary{font-size:15px;font-weight:600;margin:0;color:var(--text)}',
    S0 + '.tax-group>h2 small,' + S0 + '.tax-group>summary small{font-weight:500;color:var(--muted);font-size:12px;margin-left:8px}',
    S0 + '.tax-group>summary{cursor:pointer;display:flex;align-items:center;min-height:36px}',
    S0 + '.tax-group>summary,' + S0 + '.tax-hist>summary{list-style:none}',
    S0 + '.tax-group>summary::-webkit-details-marker,' + S0 + '.tax-hist>summary::-webkit-details-marker{display:none}',
    S0 + '.tax-group>summary::after,' + S0 + '.tax-hist>summary::after{content:"";flex:0 0 auto;margin-left:8px;width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(45deg) translateY(-2px)}',
    S0 + '.tax-group[open]>summary::after,' + S0 + '.tax-hist[open]>summary::after{transform:rotate(225deg)}',
    S0 + '.tax-list{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:12px;background:var(--panel);min-width:0}',
    S0 + '.tax-row{display:flex;flex-wrap:wrap;gap:8px 16px;padding:12px 16px;border-top:1px solid var(--line);min-width:0}',
    S0 + '.tax-row:first-child{border-top:0}',
    S0 + '.tax-main{flex:1 1 260px;min-width:0}',
    S0 + '.tax-title{font-size:14px;font-weight:600;color:var(--text);overflow-wrap:anywhere}',
    S0 + '.tax-meta{font-size:12px;color:var(--muted);margin-top:2px;overflow-wrap:anywhere}',
    S0 + '.tax-notes{white-space:pre-wrap;font-size:12px;color:var(--dim);margin:4px 0 0;overflow-wrap:anywhere}',
    S0 + '.tax-when{font-size:13px;font-weight:600;color:var(--muted);align-self:flex-start;white-space:nowrap}',
    S0 + '.tax-when.over{color:var(--red)}',
    S0 + '.tax-acts{display:flex;gap:8px;flex:0 0 auto;align-self:flex-start}',
    S0 + '.tax-confirm{flex:1 1 100%;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:flex-end;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--panel2)}',
    S0 + '.tax-hint{flex:1 1 100%;margin:0;font-size:12px;color:var(--muted)}',
    S0 + '.tax-form{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}',
    S0 + '.tax-form .hub-field{flex:1 1 180px;min-width:0}',
    S0 + '.tax-form .hub-field.wide{flex:1 1 100%}',
    S0 + '.tax-form input,' + S0 + '.tax-form select,' + S0 + '.tax-confirm input{width:100%;box-sizing:border-box}',
    S0 + '.tax-err{flex:1 1 100%;margin:0;font-size:12px;color:var(--red)}',
    S0 + '.tax-err:empty{display:none}',
    S0 + '.tax-foot{margin:8px 0 0;padding-top:12px;border-top:1px solid var(--line);font-size:12px;color:var(--muted);line-height:1.5}',
    S0 + '.tax-form textarea{width:100%;box-sizing:border-box;min-height:88px;font:inherit;font-size:14px;color:var(--text);background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:10px 12px;resize:vertical}',
    S0 + '.tax-kindfixed{font-size:14px;font-weight:600;color:var(--text);min-height:36px;display:flex;align-items:center}',
    S0 + '.tax-hist{margin-top:8px;min-width:0}',
    S0 + '.tax-hist>summary{cursor:pointer;font-size:12px;font-weight:600;color:var(--muted);min-height:36px;display:flex;align-items:center}',
    S0 + '.tax-hist ul{list-style:none;margin:0;padding:0 0 0 12px;border-left:2px solid var(--line)}',
    S0 + '.tax-hist li{padding:6px 0;min-width:0}',
    S0 + '.tax-empty-grp{margin:0;font-size:13px;color:var(--muted)}',
    S0 + '.tax-tally{font-size:13px;color:var(--text);margin-top:6px}',
    S0 + '.tax-mine{font-size:12px;font-weight:600;color:var(--muted);margin-top:4px}',
    S0 + '.tax-form input[type=file]{padding:8px 0;height:auto;min-height:44px}',
    S0 + '.tax-disc{background:none;border:0;padding:0;margin-top:4px;color:var(--muted);font:inherit;font-size:12px;font-weight:600;cursor:pointer;min-height:36px;display:inline-flex;align-items:center}',
    S0 + '.tax-links{list-style:none;margin:0;padding:0 0 0 12px;border-left:2px solid var(--line);font-size:12px;color:var(--muted)}',
    S0 + '.tax-links li{padding:4px 0;overflow-wrap:anywhere}',
    S0 + '.tax-links ul{list-style:none;margin:2px 0 0;padding:0 0 0 12px;color:var(--dim)}',
    S0 + '.tax-attach{flex:1 1 100%}',
    S0 + '.tax-votes{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}',
    '@media (max-width:640px){' + S0 + '.tax-votes .hub-btn{flex:1}' + S0 + '.tax-bar .hub-field,' + S0 + '.tax-bar .hub-field select{width:100%}' +
      S0 + '.tax-acts{flex:1 1 100%}' + S0 + '.tax-acts .hub-btn{flex:1}' +
      S0 + '.tax-group>summary,' + S0 + '.tax-hist>summary,' + S0 + '.tax-disc{min-height:44px}' + S0 + '.tax-form textarea{font-size:16px}' + S0 + '.tax-confirm .hub-btn{flex:1}}'
  ];
  (function () {
    if (document.getElementById('tax-css')) return;
    var st = document.createElement('style'); st.id = 'tax-css'; st.textContent = CSS.join('\n');
    (document.head || document.documentElement).appendChild(st);
  })();

  /* ---------- state ---------- */
  var root = null, user = null, started = false, EPOCH = 0;
  var S = fresh();
  function fresh() {
    return { loading: false, err: '', entities: [], entityId: null, manager: false, items: null, itemsErr: '', itemsLoading: false, stale: '',
      formOpen: false, form: null, formErr: '', busy: false, tab: 'calendar', records: null, recErr: '', rf: null, rfErr: '', confirm: null, closedOpen: false,
      approvals: null, votes: [], apErr: '', apStale: '', af: null, afErr: '', vote: null, closing: null, closedApOpen: false,
      docs: null, docLinks: {}, linkRows: [], att: null, tgt: {}, tgtErr: {}, tgtLoading: {}, exp: {}, docErr: '', docStale: '', df: null, dfErr: '', openErr: null, seq: (EPOCH += 1000000) };
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function msg(e) { return (e && e.message) ? e.message : String(e || 'Something went wrong'); }
  function client() { return typeof window.hubClient === 'function' ? window.hubClient() : null; }
  function today() { var d = new Date(); return pad(d.getFullYear(), 4) + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  function entLabel(e) { return e.kind === 'practice' ? e.name + ' (practice)' : e.name; }

  /* ---------- data ---------- */
  function loadAll() {
    var c = client(); if (!c || !user) return;
    S.loading = true; S.err = ''; render();
    var my = ++S.seq;
    Promise.resolve(c.from('entities').select('id,name,kind').order('name')).then(function (r) {
      if (my !== S.seq) return;
      if (r.error) throw r.error;
      S.entities = r.data || [];
      var ids = S.entities.map(function (e) { return e.id; });
      if (ids.indexOf(S.entityId) < 0) S.entityId = ids[0] || null;
      S.loading = false;
      return loadEntity();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.loading = false; S.err = msg(e); S.entities = []; render();
    });
  }

  function loadEntity() {
    var c = client(), id = S.entityId;
    S.items = null; S.itemsErr = ''; S.manager = false; S.formOpen = false; S.form = null; S.formErr = ''; S.confirm = null; S.busy = false; S.stale = '';
    S.records = null; S.recErr = ''; S.rf = null; S.rfErr = '';
    S.approvals = null; S.votes = []; S.apErr = ''; S.apStale = ''; S.af = null; S.afErr = ''; S.vote = null; S.closing = null;
    S.docs = null; S.docLinks = {}; S.linkRows = []; S.att = null; S.tgt = {}; S.tgtErr = {}; S.tgtLoading = {}; S.exp = {}; S.docErr = ''; S.docStale = ''; S.df = null; S.dfErr = ''; S.openErr = null;
    if (!id) { render(); return; }
    var my = ++S.seq;
    S.itemsLoading = true; render();
    var mgr = Promise.resolve(c.rpc('books_is_manager', { p_entity: id })).then(function (r) {
      return !!(r && !r.error && r.data === true);
    }, function () { return false; });
    var recs = mgr.then(function (m) {
      return m ? Promise.resolve(fetchRecords(c, id)).then(null, function (e) { return { error: e }; }) : null;
    });
    return Promise.all([mgr, fetchItems(c, id).then(null, function (e) { return { error: e }; }), recs]).then(function (res) {
      if (my !== S.seq || id !== S.entityId) return;
      S.manager = res[0]; S.itemsLoading = false;
      if (res[2]) { if (res[2].error) S.recErr = msg(res[2].error); else S.records = res[2].data || []; }
      if (res[1].error) S.itemsErr = msg(res[1].error); else S.items = res[1].data || [];
      if ((S.tab === 'records' || S.tab === 'documents') && !S.manager) S.tab = 'calendar';
      render();
      if (S.tab === 'approvals') loadApprovals();
      if (S.tab === 'documents') loadDocs();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.itemsLoading = false; S.itemsErr = msg(e); render();
    });
  }

  function fetchApprovals(c, id) {
    return Promise.resolve(c.from('approvals')
      .select('id,entity_id,subject,details,method,status,opened_at,closed_at').eq('entity_id', id).order('opened_at')).then(function (r) {
      if (r.error) throw r.error;
      var list = r.data || [], ids = list.map(function (a) { return a.id; });
      if (!ids.length) return { approvals: list, votes: [] };
      return Promise.resolve(c.from('approval_votes').select('approval_id,member_id,vote,voted_at').in('approval_id', ids)).then(function (v) {
        if (v.error) throw v.error;
        return { approvals: list, votes: v.data || [] };
      });
    });
  }

  // loads (or refreshes) the approvals; a failed refresh keeps what is on screen
  function loadApprovals() {
    var c = client(), id = S.entityId; if (!c || !id) return Promise.resolve();
    var my = S.seq, first = !S.approvals;
    if (first && S.apErr) { S.apErr = ''; render(); }
    return fetchApprovals(c, id).then(function (r) {
      if (my !== S.seq || id !== S.entityId) return;
      S.apErr = ''; S.apStale = ''; S.approvals = r.approvals; S.votes = r.votes; render();
    }, function (e) {
      if (my !== S.seq || id !== S.entityId) return;
      if (S.approvals) S.apStale = msg(e); else S.apErr = msg(e);
      render();
    });
  }

  function submitApproval() {
    var f = S.af, c = client();
    var err = validateApproval(f);
    if (err) { S.afErr = err; render(); return; }
    if (!c || S.busy) return;
    S.busy = true; S.afErr = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('open_approval', { entity: S.entityId, subject: f.subject.trim(), details: f.details.trim() || null,
      method: f.method })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.af = null;
      return loadApprovals();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; S.afErr = msg(e); render();
    });
  }

  function submitVote() {
    var v = S.vote, c = client();
    if (!v || !c || S.busy) return;
    S.busy = true; v.err = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('cast_vote', { approval: v.id, vote: v.vote })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.vote = null;
      // record it locally so the buttons go away even if the refresh below fails
      if (user) S.votes = S.votes.concat([{ approval_id: v.id, member_id: user.id, vote: v.vote, voted_at: '' }]);
      return loadApprovals();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; v.err = msg(e); render();
    });
  }

  function submitClose() {
    var cl = S.closing, c = client();
    if (!cl || !c || S.busy) return;
    if (!allowed(OUTCOMES, cl.outcome)) { cl.err = 'Choose an outcome.'; render(); return; }
    S.busy = true; cl.err = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('close_approval', { approval: cl.id, outcome: cl.outcome })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.closing = null;
      S.approvals = (S.approvals || []).map(function (a) {
        if (a.id !== cl.id) return a;
        var c = {}; for (var k in a) c[k] = a[k]; c.status = cl.outcome; c.closed_at = new Date().toISOString(); return c;
      });
      return loadApprovals();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; cl.err = msg(e); render();
    });
  }

  function fetchDocs(c, id) {
    return Promise.resolve(c.from('documents')
      .select('id,entity_id,title,kind,storage_path,mime_type,size_bytes,doc_date,uploaded_at').eq('entity_id', id).order('uploaded_at', { ascending: false })).then(function (r) {
      if (r.error) throw r.error;
      var list = r.data || [], ids = list.map(function (d) { return d.id; });
      if (!ids.length) return { docs: list, links: {}, rows: [] };
      return Promise.resolve(c.from('document_links').select('document_id,target_kind,target_id,linked_at').in('document_id', ids)).then(function (l) {
        if (l.error) throw l.error;
        var n = {}; (l.data || []).forEach(function (x) { n[x.document_id] = (n[x.document_id] || 0) + 1; });
        return { docs: list, links: n, rows: l.data || [] };
      });
    });
  }

  // loads (or refreshes) the documents; a failed refresh keeps what is on screen
  function loadDocs() {
    var c = client(), id = S.entityId; if (!c || !id || !S.manager) return Promise.resolve();
    var my = S.seq, first = !S.docs;
    if (first && S.docErr) { S.docErr = ''; render(); }
    return fetchDocs(c, id).then(function (r) {
      if (my !== S.seq || id !== S.entityId) return;
      S.docErr = ''; S.docStale = ''; S.docs = r.docs; S.docLinks = r.links; S.linkRows = r.rows; render();
    }, function (e) {
      if (my !== S.seq || id !== S.entityId) return;
      if (S.docs) S.docStale = msg(e); else S.docErr = msg(e);
      render();
    });
  }

  function newUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var b = new Uint8Array(16); window.crypto.getRandomValues(b); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = []; for (var i = 0; i < 16; i++) h.push((b[i] < 16 ? '0' : '') + b[i].toString(16));
    var x = h.join(''); return x.slice(0, 8) + '-' + x.slice(8, 12) + '-' + x.slice(12, 16) + '-' + x.slice(16, 20) + '-' + x.slice(20);
  }

  // upload first (once), then register; a failed register keeps df.path so Try again never uploads a second copy
  function submitUpload() {
    var f = S.df, c = client();
    if (!f || !c || S.busy) return;
    var file = f.file;
    var err = validateUpload({ title: f.title, kind: f.kind, doc_date: f.doc_date, file: file ? { name: file.name, type: file.type, size: file.size } : null }, today());
    if (err) { S.dfErr = err; render(); return; }
    S.busy = true; S.dfErr = ''; render();
    var my = S.seq, id = S.entityId;
    var chain = f.path ? Promise.resolve(f.path) : (function () {
      var path = docPath(id, newUuid(), safeFileName(file.name));
      return Promise.resolve(c.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type })).then(function (r) {
        if (r && r.error) throw { message: msg(r.error), stage: 'upload' };
        return path;
      }, function (e) { throw { message: msg(e), stage: 'upload' }; });
    })();
    chain.then(function (path) {
      if (my !== S.seq) return;
      f.path = path;
      return Promise.resolve(c.rpc('register_document', { entity: id, title: f.title.trim(), kind: f.kind, storage_path: path,
        mime_type: file.type, size_bytes: file.size, doc_date: f.doc_date || null })).then(function (r) {
        if (r && r.error) throw { message: 'The file was uploaded but not registered: ' + msg(r.error), stage: 'register' };
      }, function (e) { if (e && e.stage) throw e; throw { message: 'The file was uploaded but not registered: ' + msg(e), stage: 'register' }; });
    }).then(function () {
      if (my !== S.seq) return;
      S.busy = false; S.df = null; S.dfErr = '';
      return loadDocs();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; S.dfErr = msg(e); render();
    });
  }

  function fetchTargets(c, id, kind) {
    var q;
    if (kind === 'journal_entry') q = c.from('journal_entries').select('id,entry_date,memo').eq('entity_id', id).order('entry_date', { ascending: false }).limit(200);
    else if (kind === 'entity_record') q = c.from('entity_records').select('id,kind,title,effective_date,supersedes').eq('entity_id', id);
    else if (kind === 'approval') q = c.from('approvals').select('id,subject,opened_at').eq('entity_id', id).order('opened_at', { ascending: false });
    else q = c.from('compliance_items').select('id,title,due_date').eq('entity_id', id).order('due_date', { ascending: false });
    return Promise.resolve(q).then(function (r) { if (r.error) throw r.error; return r.data || []; });
  }

  // loads the candidates for one kind, only when the Attach form needs them
  function loadTargets(kind) {
    var c = client(), id = S.entityId; if (!c || !id || S.tgt[kind] || S.tgtLoading[kind]) return;
    var my = S.seq; S.tgtLoading[kind] = true; delete S.tgtErr[kind]; render();
    fetchTargets(c, id, kind).then(function (rows) {
      if (my !== S.seq) return;
      S.tgt[kind] = rows; S.tgtLoading[kind] = false; render();
    }, function (e) {
      if (my !== S.seq) return;
      S.tgtLoading[kind] = false; S.tgtErr[kind] = msg(e); render();
    });
  }

  function openAttach(d) {
    if (S.busy) return;
    if (S.att && S.att.doc === d.id) { S.att = null; render(); return; }
    S.att = { doc: d.id, kind: 'journal_entry', target: '', err: '' };
    render(); loadTargets('journal_entry');
  }

  function submitLink() {
    var a = S.att, c = client();
    if (!a || !c || S.busy || !S.tgt[a.kind]) return;
    var err = validateLink({ kind: a.kind, target: a.target }, targetOptions(a.kind, S.tgt[a.kind], S.linkRows, a.doc));
    if (err) { a.err = err; render(); return; }
    S.busy = true; a.err = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('link_document', { document: a.doc, target_kind: a.kind, target_id: a.target })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.linkRows = S.linkRows.concat([{ document_id: a.doc, target_kind: a.kind, target_id: a.target, linked_at: '' }]);
      S.docLinks[a.doc] = (S.docLinks[a.doc] || 0) + 1;
      S.busy = false; S.att = null;
      return loadDocs();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; a.err = msg(e); render();
    });
  }

  function openDoc(d) {
    var c = client(); if (!c || S.busy) return;
    var my = S.seq;
    S.openErr = null; render();
    Promise.resolve(c.storage.from(BUCKET).createSignedUrl(d.storage_path, 60)).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      var url = r && r.data && r.data.signedUrl;
      if (!url) throw new Error('No link came back.');
      window.open(url, '_blank', 'noopener');
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.openErr = { id: d.id, message: msg(e) }; render();
    });
  }

  function fetchItems(c, id) {
    return Promise.resolve(c.from('compliance_items')
      .select('id,entity_id,title,category,due_date,recurrence,status,completed_on,notes').eq('entity_id', id).order('due_date'));
  }

  function fetchRecords(c, id) {
    return c.from('entity_records')
      .select('id,entity_id,kind,title,effective_date,details,document_ref,supersedes,created_at').eq('entity_id', id).order('created_at');
  }

  // keeps the records already on screen when a refresh fails
  function reloadRecords() {
    var c = client(), id = S.entityId; if (!c || !id || !S.manager) return Promise.resolve();
    var my = S.seq;
    return Promise.resolve(fetchRecords(c, id)).then(function (r) {
      if (my !== S.seq || id !== S.entityId) return;
      if (r.error) S.recErr = msg(r.error); else { S.recErr = ''; S.records = r.data || []; }
      render();
    }, function (e) {
      if (my !== S.seq) return;
      S.recErr = msg(e); render();
    });
  }

  function submitRecord() {
    var f = S.rf, c = client();
    var err = validateRecord(f);
    if (err) { S.rfErr = err; render(); return; }
    if (!c || S.busy) return;
    S.busy = true; S.rfErr = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('add_entity_record', { entity: S.entityId, kind: f.kind, title: f.title.trim(),
      effective_date: f.effective_date || null, details: f.details.trim() || null, document_ref: f.document_ref.trim() || null,
      supersedes: f.supersedes || null })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.rf = null;
      return reloadRecords();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; S.rfErr = msg(e); render();
    });
  }

  // after a write: reload the list in place (no skeleton flash); the manager flag stays
  function reload() {
    var c = client(), id = S.entityId; if (!c || !id) return Promise.resolve();
    var my = ++S.seq;
    return fetchItems(c, id).then(function (r) {
      if (my !== S.seq || id !== S.entityId) return;
      // a failed refresh keeps the list that is already on screen and shows the error above it
      if (r.error) { if (S.items) S.stale = msg(r.error); else S.itemsErr = msg(r.error); } else { S.itemsErr = ''; S.stale = ''; S.items = r.data || []; }
      render();
    }, function (e) {
      if (my !== S.seq) return;
      if (S.items) S.stale = msg(e); else S.itemsErr = msg(e);
      render();
    });
  }

  function selectEntity(id) { if (S.busy) { render(); return; } if (id === S.entityId) return; S.entityId = id; loadEntity(); }

  function submitNew() {
    var f = S.form, t = today(), c = client();
    var err = validateNew(f, t);
    if (err) { S.formErr = err; render(); return; }
    if (!c || S.busy) return;
    S.busy = true; S.formErr = ''; render();
    var id = S.entityId, my = S.seq;
    Promise.resolve(c.rpc('add_compliance_item', { entity: id, title: f.title.trim(), category: f.category, due_date: f.due_date,
      recurrence: f.recurrence, notes: f.notes.trim() || null })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.formOpen = false; S.form = null;
      return reload();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; S.formErr = msg(e); render();
    });
  }

  function submitComplete() {
    var cf = S.confirm, c = client();
    if (!cf || !c || S.busy) return;
    if (!validISO(cf.date) || cf.date > today()) { cf.err = 'Enter a date that is today or earlier.'; render(); return; }
    S.busy = true; cf.err = ''; render();
    var my = S.seq;
    Promise.resolve(c.rpc('complete_compliance_item', { item: cf.id, completed_on: cf.date, waive: cf.waive })).then(function (r) {
      if (my !== S.seq) return;
      if (r && r.error) throw r.error;
      S.busy = false; S.confirm = null;
      return reload();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.busy = false; cf.err = msg(e); render();
    });
  }

  /* ---------- views ---------- */
  function field(label, input, cls) {
    var l = el('label', 'hub-field' + (cls ? ' ' + cls : '')); l.appendChild(el('span', '', label)); l.appendChild(input); return l;
  }
  function select(pairs, value, onChange) {
    var s = el('select');
    pairs.forEach(function (p) { var o = el('option', '', p[1]); o.value = p[0]; s.appendChild(o); });
    s.value = value; s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }

  function formView() {
    var f = S.form, form = el('form', 'tax-form'); form.noValidate = true; form.setAttribute('aria-label', 'Add item');
    var title = el('input'); title.type = 'text'; title.name = 'title'; title.value = f.title; title.maxLength = 120;
    title.addEventListener('input', function () { f.title = title.value; });
    var due = el('input'); due.type = 'date'; due.name = 'due_date'; due.value = f.due_date;
    due.addEventListener('input', function () { f.due_date = due.value; });
    var notes = el('input'); notes.type = 'text'; notes.name = 'notes'; notes.maxLength = 500; notes.value = f.notes;
    notes.addEventListener('input', function () { f.notes = notes.value; });
    var cat = select(CATEGORIES, f.category, function (v) { f.category = v; }); cat.name = 'category';
    var rec = select(RECURRENCES, f.recurrence, function (v) { f.recurrence = v; }); rec.name = 'recurrence';
    form.appendChild(field('Title', title, 'wide'));
    form.appendChild(field('Category', cat));
    form.appendChild(field('Due date', due));
    form.appendChild(field('Repeats', rec));
    form.appendChild(field('Notes (optional)', notes, 'wide'));
    var err = el('p', 'tax-err', S.formErr); err.setAttribute('role', 'alert'); form.appendChild(err);
    var go = el('button', 'hub-btn primary', S.busy ? 'Adding…' : 'Add item'); go.type = 'submit'; go.disabled = S.busy; go.name = 'save';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.formOpen = false; S.form = null; S.formErr = ''; render(); });
    form.appendChild(go); form.appendChild(no);
    form.addEventListener('submit', function (e) { e.preventDefault(); submitNew(); });
    return form;
  }

  function confirmView(it) {
    var cf = S.confirm, box = el('form', 'tax-confirm'); box.noValidate = true;
    var d = el('input'); d.type = 'date'; d.name = 'completed_on'; d.value = cf.date; d.max = today();
    d.addEventListener('input', function () { cf.date = d.value; });
    box.appendChild(field(cf.waive ? 'Waived on' : 'Completed on', d));
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : cf.waive ? 'Confirm waive' : 'Confirm done'); go.type = 'submit'; go.disabled = S.busy;
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.confirm = null; render(); });
    box.appendChild(go); box.appendChild(no);
    var nx = nextDue(it.due_date, it.recurrence);
    if (nx) box.appendChild(el('p', 'tax-hint', 'Next: ' + dateLabel(nx)));
    var err = el('p', 'tax-err', cf.err || ''); err.setAttribute('role', 'alert'); box.appendChild(err);
    box.addEventListener('submit', function (e) { e.preventDefault(); submitComplete(); });
    return box;
  }

  function rowView(it, closed) {
    var li = el('li', 'tax-row'); li.setAttribute('data-id', it.id);
    var main = el('div', 'tax-main');
    main.appendChild(el('div', 'tax-title', it.title));
    var meta = [labelOf(CATEGORIES, it.category), 'Due ' + dateLabel(it.due_date)];
    if (it.recurrence && it.recurrence !== 'none') meta.push(labelOf(RECURRENCES, it.recurrence));
    main.appendChild(el('div', 'tax-meta', meta.join(' · ')));
    if (it.notes) main.appendChild(el('p', 'tax-notes', it.notes));
    li.appendChild(main);
    if (closed) {
      li.appendChild(el('span', 'tax-when', (it.status === 'waived' ? 'Waived ' : 'Done ') + dateLabel(it.completed_on)));
      return li;
    }
    li.appendChild(el('span', 'tax-when' + (it.daysLeft < 0 ? ' over' : ''), dueText(it.daysLeft)));
    if (S.manager) {
      var acts = el('div', 'tax-acts');
      [['Mark done', false], ['Waive', true]].forEach(function (a) {
        var b = el('button', 'hub-btn', a[0]); b.type = 'button'; b.disabled = S.busy;
        b.addEventListener('click', function () { S.confirm = { id: it.id, waive: a[1], date: today(), err: '' }; render(); });
        acts.appendChild(b);
      });
      li.appendChild(acts);
      if (S.confirm && S.confirm.id === it.id) li.appendChild(confirmView(it));
    }
    return li;
  }

  function groupView(title, list, closed, extra) {
    var g = el(closed ? 'details' : 'section', 'tax-group'); g.setAttribute('data-group', extra);
    var head = el(closed ? 'summary' : 'h2', '', title);
    head.appendChild(el('small', '', String(list.length)));
    g.appendChild(head);
    if (closed) {
      g.open = S.closedOpen;
      g.addEventListener('toggle', function () { S.closedOpen = g.open; });
    }
    if (!list.length) { g.appendChild(el('p', 'tax-empty-grp', 'Nothing here.')); return g; }
    var ul = el('ul', 'tax-list');
    list.forEach(function (it) { ul.appendChild(rowView(it, closed)); });
    g.appendChild(ul);
    return g;
  }

  function addButton() {
    var b = el('button', 'hub-btn primary', 'Add item'); b.type = 'button'; b.name = 'add';
    b.addEventListener('click', function () {
      S.formOpen = !S.formOpen; S.formErr = '';
      S.form = S.formOpen ? { title: '', category: 'federal_tax', due_date: '', recurrence: 'none', notes: '' } : null;
      render();
    });
    return b;
  }

  function recordForm() {
    var f = S.rf, upd = !!f.supersedes, form = el('form', 'tax-form'); form.noValidate = true;
    form.setAttribute('aria-label', upd ? 'Update record' : 'Add record');
    var title = el('input'); title.type = 'text'; title.name = 'title'; title.maxLength = 120; title.value = f.title;
    title.addEventListener('input', function () { f.title = title.value; });
    var when = el('input'); when.type = 'date'; when.name = 'effective_date'; when.value = f.effective_date;
    when.addEventListener('input', function () { f.effective_date = when.value; });
    var det = el('textarea'); det.name = 'details'; det.maxLength = 2000; det.value = f.details;
    det.addEventListener('input', function () { f.details = det.value; });
    var ref = el('input'); ref.type = 'text'; ref.name = 'document_ref'; ref.maxLength = 300; ref.value = f.document_ref;
    ref.addEventListener('input', function () { f.document_ref = ref.value; });
    form.appendChild(field('Title', title, 'wide'));
    if (upd) {
      var k = el('div', 'tax-kindfixed', labelOf(KINDS, f.kind)); k.setAttribute('data-field', 'kind');
      form.appendChild(field('Kind', k));
    } else {
      var kind = select(KINDS, f.kind, function (v) { f.kind = v; }); kind.name = 'kind';
      form.appendChild(field('Kind', kind));
    }
    form.appendChild(field('Effective date (optional)', when));
    form.appendChild(field('Details (optional)', det, 'wide'));
    form.appendChild(field('Document reference (optional)', ref, 'wide'));
    if (upd) form.appendChild(el('p', 'tax-hint', 'This keeps the old version in History.'));
    var err = el('p', 'tax-err', S.rfErr); err.setAttribute('role', 'alert'); form.appendChild(err);
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : upd ? 'Save update' : 'Add record'); go.type = 'submit'; go.disabled = S.busy; go.name = 'save';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.rf = null; S.rfErr = ''; render(); });
    form.appendChild(go); form.appendChild(no);
    form.addEventListener('submit', function (e) { e.preventDefault(); submitRecord(); });
    return form;
  }

  function openRecordForm(rec) {
    S.rfErr = '';
    S.rf = rec ? { kind: rec.kind, title: rec.title, effective_date: rec.effective_date || '', details: rec.details || '',
      document_ref: rec.document_ref || '', supersedes: rec.id }
      : { kind: 'formation', title: '', effective_date: '', details: '', document_ref: '', supersedes: null };
    render();
  }

  function recordRow(r, hist) {
    var li = el('li', 'tax-row'); li.setAttribute('data-id', r.id);
    var main = el('div', 'tax-main');
    main.appendChild(el('div', 'tax-title', r.title));
    if (r.effective_date) main.appendChild(el('div', 'tax-meta', 'Effective ' + dateLabel(r.effective_date)));
    if (r.details) main.appendChild(el('p', 'tax-notes', r.details));
    if (r.document_ref) main.appendChild(el('div', 'tax-meta', 'Document: ' + r.document_ref));
    if (hist.length) {
      var d = el('details', 'tax-hist'); d.setAttribute('data-hist', r.id);
      d.appendChild(el('summary', '', 'History (' + hist.length + ')'));
      var ul = el('ul');
      hist.forEach(function (h, i) {
        var newer = i === 0 ? r : hist[i - 1];
        var it = el('li'); it.setAttribute('data-id', h.id);
        it.appendChild(el('div', 'tax-title', h.title));
        var bits = [];
        if (h.effective_date) bits.push('Effective ' + dateLabel(h.effective_date));
        bits.push('Replaced ' + dateLabel(String(newer.created_at || '').slice(0, 10)));
        it.appendChild(el('div', 'tax-meta', bits.join(' · ')));
        ul.appendChild(it);
      });
      d.appendChild(ul); main.appendChild(d);
    }
    li.appendChild(main);
    var acts = el('div', 'tax-acts');
    var b = el('button', 'hub-btn', 'Update'); b.type = 'button'; b.name = 'update'; b.disabled = S.busy;
    b.addEventListener('click', function () { openRecordForm(r); });
    acts.appendChild(b); li.appendChild(acts);
    return li;
  }

  function recordsView() {
    var frag = document.createDocumentFragment();
    var bar = el('div', 'tax-bar');
    if (S.records) {
      var add = el('button', 'hub-btn primary', 'Add record'); add.type = 'button'; add.name = 'add';
      add.addEventListener('click', function () { if (S.rf && !S.rf.supersedes) { S.rf = null; render(); } else openRecordForm(null); });
      bar.appendChild(add);
    }
    if (S.entities.length > 1) {
      bar.insertBefore(window.HubUI.dropdown({ label: 'Entity', value: S.entityId,
        options: S.entities.map(function (e) { return { value: e.id, label: entLabel(e) }; }), onChange: selectEntity }), bar.firstChild);
    }
    if (bar.children.length) frag.appendChild(bar);
    if (S.rf) frag.appendChild(recordForm());
    if (S.itemsLoading) frag.appendChild(window.HubUI.skeleton({ rows: 5 }));
    else if (S.recErr && !S.records) frag.appendChild(window.HubUI.errorState({ message: S.recErr, onRetry: reloadRecords }));
    else if (S.records) {
      if (S.recErr) frag.appendChild(window.HubUI.errorState({ message: S.recErr, onRetry: reloadRecords }));
      if (!S.records.length) frag.appendChild(window.HubUI.empty({ text: 'No entity records yet.' }));
      else {
        var cr = currentRecords(S.records);
        KINDS.concat([['', '']]).forEach(function (kp) {
          var list = cr.current.filter(function (r) { return allowed(KINDS, r.kind) ? r.kind === kp[0] : kp[0] === ''; });
          if (!list.length) return;
          var g = el('section', 'tax-group'); g.setAttribute('data-kind', kp[0] || 'other');
          g.appendChild(el('h2', '', kp[0] ? kp[1] : 'Other'));
          var ul = el('ul', 'tax-list');
          list.forEach(function (r) { ul.appendChild(recordRow(r, cr.history[r.id] || [])); });
          g.appendChild(ul); frag.appendChild(g);
        });
      }
    }
    return frag;
  }

  function approvalForm() {
    var f = S.af, form = el('form', 'tax-form'); form.noValidate = true; form.setAttribute('aria-label', 'Open approval');
    var subj = el('input'); subj.type = 'text'; subj.name = 'subject'; subj.maxLength = 200; subj.value = f.subject;
    subj.addEventListener('input', function () { f.subject = subj.value; });
    var det = el('textarea'); det.name = 'details'; det.maxLength = 2000; det.value = f.details;
    det.addEventListener('input', function () { f.details = det.value; });
    var meth = select(METHODS, f.method, function (v) { f.method = v; }); meth.name = 'method';
    form.appendChild(field('Subject', subj, 'wide'));
    form.appendChild(field('Method', meth));
    form.appendChild(field('Details (optional)', det, 'wide'));
    var err = el('p', 'tax-err', S.afErr); err.setAttribute('role', 'alert'); form.appendChild(err);
    var go = el('button', 'hub-btn primary', S.busy ? 'Opening…' : 'Open for votes'); go.type = 'submit'; go.disabled = S.busy; go.name = 'save';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.af = null; S.afErr = ''; render(); });
    form.appendChild(go); form.appendChild(no);
    form.addEventListener('submit', function (e) { e.preventDefault(); submitApproval(); });
    return form;
  }

  function tallyText(t) { return 'For ' + t['for'] + ' · Against ' + t.against + ' · Abstain ' + t.abstain; }

  function voteConfirm() {
    var v = S.vote, box = el('form', 'tax-confirm'); box.noValidate = true;
    box.appendChild(el('p', 'tax-hint', 'Vote ' + labelOf(VOTES, v.vote) + '? Votes can’t be changed.'));
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : 'Confirm vote'); go.type = 'submit'; go.disabled = S.busy; go.name = 'confirm';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.vote = null; render(); });
    box.appendChild(go); box.appendChild(no);
    var err = el('p', 'tax-err', v.err || ''); err.setAttribute('role', 'alert'); box.appendChild(err);
    box.addEventListener('submit', function (e) { e.preventDefault(); submitVote(); });
    return box;
  }

  function closeConfirm() {
    var cl = S.closing, box = el('form', 'tax-confirm'); box.noValidate = true;
    var sel = select(OUTCOMES, cl.outcome, function (v) { cl.outcome = v; }); sel.name = 'outcome';
    box.appendChild(field('Outcome', sel));
    box.appendChild(el('p', 'tax-hint', CLOSE_NOTE));
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : 'Confirm close'); go.type = 'submit'; go.disabled = S.busy; go.name = 'confirm';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.closing = null; render(); });
    box.appendChild(go); box.appendChild(no);
    var err = el('p', 'tax-err', cl.err || ''); err.setAttribute('role', 'alert'); box.appendChild(err);
    box.addEventListener('submit', function (e) { e.preventDefault(); submitClose(); });
    return box;
  }

  function approvalRow(a, closed) {
    var li = el('li', 'tax-row'); li.setAttribute('data-id', a.id);
    var main = el('div', 'tax-main');
    main.appendChild(el('div', 'tax-title', a.subject));
    var t = tally(S.votes, a.id);
    if (closed) {
      main.appendChild(el('div', 'tax-meta', labelOf(OUTCOMES, a.status) + ' · Closed ' + dateLabel(String(a.closed_at || '').slice(0, 10))));
    } else {
      main.appendChild(el('div', 'tax-meta', labelOf(METHODS, a.method) + ' · Opened ' + dateLabel(String(a.opened_at || '').slice(0, 10))));
    }
    if (a.details) main.appendChild(el('p', 'tax-notes', a.details));
    main.appendChild(el('div', 'tax-tally', tallyText(t)));
    var mine = user ? myVote(S.votes, a.id, user.id) : null;
    if (!closed && mine) main.appendChild(el('div', 'tax-mine', 'You voted: ' + labelOf(VOTES, mine)));
    if (!closed && !mine && user) {
      var vb = el('div', 'tax-votes');
      VOTES.forEach(function (p) {
        var b = el('button', 'hub-btn', p[1]); b.type = 'button'; b.setAttribute('data-vote', p[0]); b.disabled = S.busy;
        b.addEventListener('click', function () { S.vote = { id: a.id, vote: p[0], err: '' }; S.closing = null; render(); });
        vb.appendChild(b);
      });
      main.appendChild(vb);
    }
    li.appendChild(main);
    if (!closed && S.manager) {
      var acts = el('div', 'tax-acts');
      var cb = el('button', 'hub-btn', 'Close'); cb.type = 'button'; cb.name = 'close'; cb.disabled = S.busy;
      cb.addEventListener('click', function () { S.closing = { id: a.id, outcome: 'approved', err: '' }; S.vote = null; render(); });
      acts.appendChild(cb); li.appendChild(acts);
    }
    if (!closed && S.vote && S.vote.id === a.id) li.appendChild(voteConfirm());
    if (!closed && S.closing && S.closing.id === a.id && S.manager) li.appendChild(closeConfirm());
    return li;
  }

  function approvalsView() {
    var frag = document.createDocumentFragment();
    var bar = el('div', 'tax-bar');
    if (S.entities.length > 1) {
      bar.appendChild(window.HubUI.dropdown({ label: 'Entity', value: S.entityId,
        options: S.entities.map(function (e) { return { value: e.id, label: entLabel(e) }; }), onChange: selectEntity }));
    }
    if (S.manager && S.approvals) {
      var add = el('button', 'hub-btn primary', 'Open approval'); add.type = 'button'; add.name = 'add';
      add.addEventListener('click', function () {
        S.afErr = ''; S.af = S.af ? null : { subject: '', method: 'meeting', details: '' }; render();
      });
      bar.appendChild(add);
    }
    if (bar.children.length) frag.appendChild(bar);
    if (S.af && S.manager) frag.appendChild(approvalForm());
    if (S.itemsLoading || (!S.approvals && !S.apErr)) frag.appendChild(window.HubUI.skeleton({ rows: 4 }));
    else if (S.apErr) frag.appendChild(window.HubUI.errorState({ message: S.apErr, onRetry: loadApprovals }));
    else {
      if (S.apStale) frag.appendChild(window.HubUI.errorState({ message: S.apStale, onRetry: loadApprovals }));
      if (!S.approvals.length) frag.appendChild(window.HubUI.empty({ text: 'No approvals yet.' }));
      else {
        var g = approvalGroups(S.approvals);
        var og = el('section', 'tax-group'); og.setAttribute('data-group', 'open');
        var h = el('h2', '', 'Open'); h.appendChild(el('small', '', String(g.open.length))); og.appendChild(h);
        if (!g.open.length) og.appendChild(el('p', 'tax-empty-grp', 'Nothing here.'));
        else { var ul = el('ul', 'tax-list'); g.open.forEach(function (a) { ul.appendChild(approvalRow(a, false)); }); og.appendChild(ul); }
        frag.appendChild(og);
        var cg = el('details', 'tax-group'); cg.setAttribute('data-group', 'closed');
        var sm = el('summary', '', 'Closed'); sm.appendChild(el('small', '', String(g.closed.length))); cg.appendChild(sm);
        cg.open = S.closedApOpen;
        cg.addEventListener('toggle', function () { S.closedApOpen = cg.open; });
        if (!g.closed.length) cg.appendChild(el('p', 'tax-empty-grp', 'Nothing here.'));
        else { var ul2 = el('ul', 'tax-list'); g.closed.forEach(function (a) { ul2.appendChild(approvalRow(a, true)); }); cg.appendChild(ul2); }
        frag.appendChild(cg);
      }
    }
    return frag;
  }

  /* ---------- documents view (T2b) ---------- */
  function openUploadForm() {
    S.dfErr = '';
    var input = el('input'); input.type = 'file'; input.name = 'file'; input.accept = '.pdf,.png,.jpg,.jpeg,.csv';
    var f = { title: '', kind: 'other', doc_date: '', file: null, path: null, input: input, prefill: '' };
    input.addEventListener('change', function () {
      var file = input.files && input.files[0] ? input.files[0] : null;
      f.file = file;
      if (file && (f.title === '' || f.title === f.prefill)) {
        f.prefill = file.name.replace(/\.[^.]*$/, ''); f.title = f.prefill;
        var t = root && root.querySelector('input[name=title]'); if (t) t.value = f.title;
      }
    });
    S.df = f; render();
  }

  function uploadForm() {
    var f = S.df, form = el('form', 'tax-form'); form.noValidate = true; form.setAttribute('aria-label', 'Upload document');
    f.input.disabled = S.busy || !!f.path;
    var title = el('input'); title.type = 'text'; title.name = 'title'; title.maxLength = 120; title.value = f.title;
    title.addEventListener('input', function () { f.title = title.value; });
    var kind = select(DOC_KINDS, f.kind, function (v) { f.kind = v; }); kind.name = 'kind';
    var when = el('input'); when.type = 'date'; when.name = 'doc_date'; when.value = f.doc_date; when.max = today();
    when.addEventListener('input', function () { f.doc_date = when.value; });
    form.appendChild(field('File (PDF, PNG, JPEG or CSV, up to 20 MB)', f.input, 'wide'));
    form.appendChild(field('Title', title, 'wide'));
    form.appendChild(field('Kind', kind));
    form.appendChild(field('Document date (optional)', when));
    if (f.path) form.appendChild(el('p', 'tax-hint', 'The file is already uploaded. Cancel now and it stays unregistered.'));
    var err = el('p', 'tax-err', S.dfErr); err.setAttribute('role', 'alert'); form.appendChild(err);
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : f.path ? 'Try again' : 'Save'); go.type = 'submit'; go.disabled = S.busy; go.name = 'save';
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.df = null; S.dfErr = ''; render(); });
    form.appendChild(go); form.appendChild(no);
    form.addEventListener('submit', function (e) { e.preventDefault(); submitUpload(); });
    return form;
  }

  function attachForm() {
    var a = S.att, form = el('form', 'tax-form tax-attach'); form.noValidate = true; form.setAttribute('aria-label', 'Attach document');
    var kind = select(LINK_KINDS, a.kind, function (v) { a.kind = v; a.target = ''; a.err = ''; render(); loadTargets(v); });
    kind.name = 'kind'; kind.disabled = S.busy;
    form.appendChild(field('Attach to', kind));
    var rows = S.tgt[a.kind], opts = rows ? targetOptions(a.kind, rows, S.linkRows, a.doc) : [];
    if (S.tgtLoading[a.kind]) {
      var ld = el('p', 'tax-hint', 'Loading…'); ld.setAttribute('role', 'status'); form.appendChild(ld);
    } else if (S.tgtErr[a.kind] && !rows) {
      var le = el('p', 'tax-err', S.tgtErr[a.kind]); le.setAttribute('role', 'alert'); form.appendChild(le);
      var retry = el('button', 'hub-btn', 'Try again'); retry.type = 'button'; retry.name = 'retry';
      retry.addEventListener('click', function () { loadTargets(a.kind); });
      form.appendChild(retry);
    } else if (rows && !opts.length) {
      form.appendChild(el('p', 'tax-hint', 'Nothing to attach to of this kind.'));
    } else if (rows) {
      var sel = el('select'); sel.name = 'target'; sel.disabled = S.busy;
      var ph = el('option', '', 'Choose an item'); ph.value = ''; sel.appendChild(ph);
      opts.forEach(function (o) { var op = el('option', '', o.label); op.value = o.value; sel.appendChild(op); });
      sel.value = a.target;
      sel.addEventListener('change', function () { a.target = sel.value; });
      form.appendChild(field('Item', sel));
    }
    var err = el('p', 'tax-err', a.err); err.setAttribute('role', 'alert'); form.appendChild(err);
    var go = el('button', 'hub-btn primary', S.busy ? 'Saving…' : 'Save'); go.type = 'submit'; go.name = 'save';
    go.disabled = S.busy || !rows || !opts.length;
    var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.name = 'cancel'; no.disabled = S.busy;
    no.addEventListener('click', function () { S.att = null; render(); });
    form.appendChild(go); form.appendChild(no);
    form.appendChild(el('p', 'tax-hint', 'Attachments can’t be removed.'));
    form.addEventListener('submit', function (e) { e.preventDefault(); submitLink(); });
    return form;
  }

  function docRow(d) {
    var li = el('li', 'tax-row'); li.setAttribute('data-id', d.id);
    var main = el('div', 'tax-main');
    main.appendChild(el('div', 'tax-title', d.title));
    var bits = [labelOf(DOC_KINDS, d.kind)];
    if (d.doc_date) bits.push('Dated ' + dateLabel(d.doc_date));
    bits.push(fmtSize(d.size_bytes));
    bits.push('Uploaded ' + dateLabel(String(d.uploaded_at || '').slice(0, 10)));
    var n = S.docLinks[d.id] || 0;
    main.appendChild(el('div', 'tax-meta', bits.join(' · ')));
    if (n > 0) {
      var open = !!S.exp[d.id];
      var disc = el('button', 'tax-disc', 'Attached to ' + n + (open ? ' ▾' : ' ▸')); disc.type = 'button'; disc.name = 'attached';
      disc.setAttribute('aria-expanded', open ? 'true' : 'false');
      disc.addEventListener('click', function () { S.exp[d.id] = !S.exp[d.id]; render(); });
      main.appendChild(disc);
      if (open) {
        var ul = el('ul', 'tax-links');
        linkSummary(S.linkRows, d.id).forEach(function (g) {
          var li2 = el('li', '', g.label + ' · ' + g.count);
          var rows = S.tgt[g.kind];
          if (rows) {
            var sub = el('ul');
            S.linkRows.forEach(function (l) {
              if (l.document_id !== d.id || l.target_kind !== g.kind) return;
              for (var i = 0; i < rows.length; i++) if (rows[i].id === l.target_id) { sub.appendChild(el('li', '', targetLabel(g.kind, rows[i]))); break; }
            });
            if (sub.children.length) li2.appendChild(sub);
          }
          ul.appendChild(li2);
        });
        main.appendChild(ul);
      }
    }
    if (S.openErr && S.openErr.id === d.id) { var oe = el('p', 'tax-err', S.openErr.message); oe.setAttribute('role', 'alert'); main.appendChild(oe); }
    li.appendChild(main);
    var acts = el('div', 'tax-acts');
    var b = el('button', 'hub-btn', 'Open'); b.type = 'button'; b.name = 'open'; b.disabled = S.busy;
    b.addEventListener('click', function () { openDoc(d); });
    var at = el('button', 'hub-btn', 'Attach'); at.type = 'button'; at.name = 'attach'; at.disabled = S.busy;
    at.setAttribute('aria-expanded', S.att && S.att.doc === d.id ? 'true' : 'false');
    at.addEventListener('click', function () { openAttach(d); });
    acts.appendChild(b); acts.appendChild(at); li.appendChild(acts);
    if (S.att && S.att.doc === d.id) li.appendChild(attachForm());
    return li;
  }

  function docsView() {
    var frag = document.createDocumentFragment();
    var bar = el('div', 'tax-bar');
    if (S.entities.length > 1) {
      bar.appendChild(window.HubUI.dropdown({ label: 'Entity', value: S.entityId,
        options: S.entities.map(function (e) { return { value: e.id, label: entLabel(e) }; }), onChange: selectEntity }));
    }
    var toggle = function () { if (S.df && !S.busy) { S.df = null; S.dfErr = ''; render(); } else if (!S.df) openUploadForm(); };
    if (S.docs && S.docs.length) {
      var up = el('button', 'hub-btn primary', 'Upload document'); up.type = 'button'; up.name = 'upload';
      up.addEventListener('click', toggle); bar.appendChild(up);
    }
    if (bar.children.length) frag.appendChild(bar);
    if (S.df) frag.appendChild(uploadForm());
    if (S.itemsLoading || (!S.docs && !S.docErr)) frag.appendChild(window.HubUI.skeleton({ rows: 4 }));
    else if (S.docErr) frag.appendChild(window.HubUI.errorState({ message: S.docErr, onRetry: loadDocs }));
    else {
      if (S.docStale) frag.appendChild(window.HubUI.errorState({ message: S.docStale, onRetry: loadDocs }));
      if (!S.docs.length) frag.appendChild(window.HubUI.empty({ text: 'No documents yet.', action: { label: 'Upload document', onClick: toggle } }));
      else {
        var list = S.docs.slice().sort(function (a, b) { return cmpDesc(a.uploaded_at || '', b.uploaded_at || ''); });
        var ul = el('ul', 'tax-list');
        list.forEach(function (d) { ul.appendChild(docRow(d)); });
        frag.appendChild(ul);
      }
    }
    return frag;
  }

  function render() {
    if (!root) return;
    clear(root);
    var en = null;
    S.entities.forEach(function (e) { if (e.id === S.entityId) en = e; });
    root.appendChild(window.HubUI.pageHeader({ title: 'Tax & legal',
      sub: (S.tab === 'documents' && S.manager ? 'Documents' : S.tab === 'records' && S.manager ? 'Entity records' : S.tab === 'approvals' ? 'Approvals' : 'Compliance calendar') + (en ? ' for ' + entLabel(en) : '') + '.' }));
    if (S.loading) { root.appendChild(window.HubUI.skeleton({ rows: 5 })); return; }
    if (S.err) { root.appendChild(window.HubUI.errorState({ message: S.err, onRetry: loadAll })); root.appendChild(el('p', 'tax-foot', FOOT)); return; }
    if (!S.entities.length) {
      root.appendChild(window.HubUI.empty({ text: 'You’re not a member of an entity yet.' }));
      root.appendChild(el('p', 'tax-foot', FOOT)); return;
    }
    var recTab = S.tab === 'records' && S.manager, apTab = S.tab === 'approvals', docTab = S.tab === 'documents' && S.manager;
    if (!S.itemsLoading) {
      var tabList = [{ id: 'calendar', label: 'Calendar' }];
      if (S.manager) tabList.push({ id: 'records', label: 'Entity records' });
      tabList.push({ id: 'approvals', label: 'Approvals' });
      if (S.manager) tabList.push({ id: 'documents', label: 'Documents' });
      // the bar only shows once there is more than one view for this person
      if (tabList.length > 1) {
        root.appendChild(window.HubUI.tabs({ active: docTab ? 'documents' : apTab ? 'approvals' : recTab ? 'records' : 'calendar', tabs: tabList,
          onChange: function (t) { S.tab = t; render(); if (t === 'approvals') loadApprovals(); if (t === 'documents') loadDocs(); } }));
      }
    }
    if (docTab) {
      root.appendChild(docsView());
      root.appendChild(el('p', 'tax-foot', FOOT + ' ' + FOOT3));
      return;
    }
    if (apTab) {
      root.appendChild(approvalsView());
      root.appendChild(el('p', 'tax-foot', FOOT));
      return;
    }
    if (recTab) {
      root.appendChild(recordsView());
      root.appendChild(el('p', 'tax-foot', FOOT + ' ' + FOOT2));
      return;
    }
    var bar = el('div', 'tax-bar');
    if (S.entities.length > 1) {
      bar.appendChild(window.HubUI.dropdown({ label: 'Entity', value: S.entityId,
        options: S.entities.map(function (e) { return { value: e.id, label: entLabel(e) }; }), onChange: selectEntity }));
    }
    if (S.manager && S.items) bar.appendChild(addButton());
    if (bar.children.length) root.appendChild(bar);
    if (S.formOpen && S.form && S.manager) root.appendChild(formView());
    if (S.itemsLoading) root.appendChild(window.HubUI.skeleton({ rows: 5 }));
    else if (S.itemsErr) root.appendChild(window.HubUI.errorState({ message: S.itemsErr, onRetry: loadEntity }));
    else if (S.items && !S.items.length) root.appendChild(window.HubUI.empty({ text: 'No deadlines yet.' }));
    else if (S.items) {
      if (S.stale) root.appendChild(window.HubUI.errorState({ message: S.stale, onRetry: reload }));
      var g = groups(S.items, today());
      root.appendChild(groupView('Overdue', g.overdue, false, 'overdue'));
      root.appendChild(groupView('Due in the next 30 days', g.soon, false, 'soon'));
      root.appendChild(groupView('Later', g.later, false, 'later'));
      root.appendChild(groupView('Done & waived', g.closed, true, 'closed'));
    }
    root.appendChild(el('p', 'tax-foot', FOOT));
  }

  /* ---------- hub hooks ---------- */
  function onRoute(section) {
    if (section !== 'tax') return;
    root = root || document.getElementById('taxRoot');
    // every visit refreshes the list (deadlines change under you); the first visit loads everything
    if (!started) { started = true; loadAll(); return; }
    if (S.entityId && !S.itemsLoading && !S.busy) { reload(); if (S.manager && S.tab === 'records') reloadRecords(); if (S.tab === 'approvals' && S.approvals) loadApprovals(); if (S.manager && S.tab === 'documents' && !S.df) loadDocs(); }
  }

  function init() {
    window.hubOnSession(function (s) { user = s.user; });
    window.hubOnSignOut(function () {
      user = null; started = false; S = fresh();
      if (root) clear(root);
    });
    window.hubOnRoute(onRoute);
  }
  init();
})();
