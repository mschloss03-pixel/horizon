/* BYC Hub: Books section (B1). Chart of accounts and journal per entity, practice-entity creation, the manager's New entry form (B2) and the Stress test tab (stress.js).
   Plain script, no build step. See docs/llc-books.md section 4 and docs/hub.md section 3.
   Uses the hub shell hooks (hubOnSession / hubOnSignOut / hubOnRoute / hubClient) and the HubUI kit.
   C1 adds Statements (trial balance, balance sheet, operations) from the account_balances rpc, for every entity member.
   Every read goes through RLS with the signed-in user's session. Writes: create_entity(kind 'practice') and post_entry (manual entries, managers). */
(function () {
  'use strict';
  var KEY = 'hub.books.entity';
  var TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
  var DISCLAIMER = 'Unaudited, prepared by management for members’ internal use. Not tax, legal or investment advice.';
  var POST_ONLY = 'Only the entity\'s managers can post entries.';
  var MEMBER_SUBS = { capital: 1, distributions: 1, allocated: 1 };
  var SEGMENTS = ['treasury', 'robotaxi', 'brand', 'admin'];
  var BASES = ['both', 'book_only', 'tax_only'];
  var MANAGERS_ONLY = 'The journal is visible to the entity’s managers.';
  // Journal first (managers: that is where entries are made, in the "New entry" panel); members who cannot read the journal start on Statements.
  var TABS = [
    { id: 'journal', label: 'Journal' }, { id: 'statements', label: 'Statements' }, { id: 'accounts', label: 'Accounts' },
    { id: 'treasury', label: 'Treasury', off: true },
    { id: 'stress', label: 'Stress test' },
    { id: 'close', label: 'Close', off: true }
  ];
  var ACCT_SUBTYPES = { equity: ['capital', 'distributions', 'allocated', 'unallocated'] };
  var ASSETS = ['BTC', 'MSTR', 'STRC'];


  /* Design pass 3: feature CSS that sits on top of the shared kit (tokens only). Loaded with this file so index.html stays untouched. */
  var BOOKS_CSS = [
    'section[data-route="books"] .books-title{margin:0 auto 0 0;flex:1 1 auto;align-self:center;font-size:20px;line-height:1.2;font-weight:700;color:var(--text)}',
    'section[data-route="books"] .books-head{justify-content:space-between;margin:0 0 16px;align-items:flex-end}',
    'section[data-route="books"] .hub-tabs{gap:4px;margin:0 0 16px}',
    'section[data-route="books"] .books-view{gap:16px}',
    'section[data-route="books"] .books-bar.hub-toolbar{margin:0}',
    'section[data-route="books"] .books-hint{margin:0;font-size:12px;color:var(--dim)}',
    'section[data-route="books"] .books-detail h3{font-size:14px;font-weight:600;margin:16px 0 8px}',
    'section[data-route="books"] .books-detail:empty{display:none}',
    'section[data-route="books"] .hub-table tr.drill:focus{outline-color:var(--blue);outline-offset:-2px}',
    'section[data-route="books"] .books-st .st-header{margin:0}',
    'section[data-route="books"] .books-st .st-header{display:flex;flex-direction:column}',
    'section[data-route="books"] .books-st .st-header h3{order:2;font-size:13px;font-weight:400;color:var(--muted);margin:2px 0 0}',
    'section[data-route="books"] .books-st .st-header .st-title{order:1;font-size:20px;line-height:1.2;font-weight:700;color:var(--text);margin:0}',
    'section[data-route="books"] .books-st .st-header .st-asof{order:3;font-size:12px;color:var(--dim);margin:2px 0 0}',
    'section[data-route="books"] .st-results{display:flex;flex-direction:column;gap:16px}',
    'section[data-route="books"] .books-st .st-hero{display:flex;flex-direction:column;gap:2px;margin:0}',
    'section[data-route="books"] .books-st .st-hero span{font-size:12px;color:var(--muted)}',
    'section[data-route="books"] .books-st .st-hero b{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:28px;line-height:1.2;font-weight:700;color:var(--text);letter-spacing:-.01em}',
    'section[data-route="books"] .books-st .st-hero b.neg{color:var(--text)}',
    'section[data-route="books"] .books-st .st-hero em{font-style:normal;font-size:12px;color:var(--green)}',
    'section[data-route="books"] .books-st .st-hero em.off{color:var(--red)}',
    'section[data-route="books"] .books-st .st-compare{min-height:38px;align-self:flex-end}',
    'section[data-route="books"] .books-st .st-compare input{width:18px;height:18px}',
    'section[data-route="books"] .books-st .hub-table td.num{font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-line{background:var(--panel);gap:12px 8px}',
    'section[data-route="books"] .books-lineno::before{content:"Line "}',
    'section[data-route="books"] .books-lineno{font-weight:600;color:var(--muted)}',
    'section[data-route="books"] .books-entry .hub-field input.num,section[data-route="books"] .books-line input[name="debit"],section[data-route="books"] .books-line input[name="credit"]{text-align:right;font-family:var(--mono);font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-totals{display:flex;flex-wrap:wrap;gap:4px 16px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--panel2);font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-totals::before{content:"Not balanced";font-family:Inter,system-ui,sans-serif;font-weight:600;color:var(--muted);flex:0 0 auto}',
    'section[data-route="books"] .books-totals.bal::before{content:"Balanced";color:var(--green)}',
    'section[data-route="books"] .books-totals.off::before{content:"Out of balance";color:var(--red)}',
    'section[data-route="books"] .books-msgs{color:var(--muted);border-left-color:var(--line)}',
    'section[data-route="books"] .books-entry.touched .books-msgs{color:var(--red);border-left-color:var(--red-deep)}',
    'section[data-route="books"] .books-entry>.hub-btn.primary{align-self:flex-end;min-width:140px}',
    'section[data-route="books"] .books-ok{color:var(--green)}',
    'section[data-route="books"] .books-why{margin:0;font-size:13px;font-weight:600;color:var(--muted)}',
    'section[data-route="books"] .books-entry.touched .books-why{color:var(--red)}',
    'section[data-route="books"] .books-entry>.hub-btn.primary.blocked{opacity:.6}',
    'section[data-route="books"] .books-entry>.hub-btn.primary.blocked:hover{opacity:.8}',
    'section[data-route="books"] .books-st .hub-toolbar>.hub-export{margin:0 0 0 auto}',
    'section[data-route="books"] .books-st .hub-toolbar{margin:0}section[data-route="books"] .books-st .books-err{flex-basis:auto}',
    'section[data-route="books"] .books-head{justify-content:flex-start;gap:12px}',
    'section[data-route="books"] .books-newent{margin-left:auto}',
    'section[data-route="books"] .books-jtop{justify-content:space-between;align-items:flex-end;margin:0}',
    'section[data-route="books"] .books-newbtn{margin-left:auto}',
    'section[data-route="books"] .books-bar-right{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-left:auto}',
    'section[data-route="books"] .books-panel{padding:20px;border:1px solid var(--line);border-radius:var(--r-card,16px);background:var(--panel)}',
    'section[data-route="books"] .books-panel[hidden]{display:none}',
    'section[data-route="books"] .books-panel>h3{margin:0 0 16px;font-size:17px;line-height:1.2;font-weight:600;letter-spacing:-.012em}',
    'section[data-route="books"] .books-acctform{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}',
    'section[data-route="books"] .books-acctform .hub-field{flex:1 1 170px;min-width:0}',
    'section[data-route="books"] .books-acctform input,section[data-route="books"] .books-acctform select{width:100%;box-sizing:border-box}',
    'section[data-route="books"] .books-subwrap{display:block;min-width:0}',
    'section[data-route="books"] .books-detail .books-note{margin:0 0 12px}',
    '@media (max-width:640px){section[data-route="books"] .books-st .hub-toolbar>.hub-export{margin:0}section[data-route="books"] .books-entry>.hub-btn.primary{align-self:stretch}section[data-route="books"] .books-st .st-hero b{font-size:24px}section[data-route="books"] .books-st .hub-table td:not(.num),section[data-route="books"] .books-view .hub-table td:not(.num){white-space:normal;min-width:84px}section[data-route="books"] .books-view .hub-table td.num,section[data-route="books"] .books-view .hub-table th.num{white-space:nowrap}section[data-route="books"] .books-head .hub-field{flex:1 1 100%}section[data-route="books"] .books-head .hub-field select{width:100%}section[data-route="books"] .books-newbtn{flex:1 1 100%;margin-left:0}section[data-route="books"] .books-acctform .hub-field{flex:1 1 100%}section[data-route="books"] .hub-tabs button{padding-left:10px;padding-right:10px}section[data-route="books"] .books-bar-right{margin-left:0;width:100%}section[data-route="books"] .books-panel{padding:16px}}'
  ];
  (function () {
    if (document.getElementById('books-css')) return;
    var st = document.createElement('style'); st.id = 'books-css'; st.textContent = BOOKS_CSS.join('\n');
    (document.head || document.documentElement).appendChild(st);
  })();

  var root = null, user = null, active = false, started = false;
  var S = null, EPOCH = 0;  // EPOCH keeps request guards unique across sign-out / sign-in
  function fresh() {
    return { loading: false, err: '', entities: [], entityId: null, manager: false, admin: false, adminKnown: false,
      accounts: [], accountsErr: '', accountsReady: false, tab: '', typeFilter: 'all', newOpen: false, acctOpen: false, acctErr: '', acctBusy: false, entOpen: false,
      period: null, sp: null, sview: null, sseq: EPOCH, form: null, members: null, membersErr: '', posting: false, postMsg: '', postErr: '', seq: (EPOCH += 1000000), jseq: EPOCH, createErr: '', creating: false, createName: '', jview: null, tview: null, stressFilled: false };
  }
  S = fresh();

  /* ---------- helpers ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function msg(e) { return (e && e.message) ? e.message : String(e || 'Something went wrong'); }
  function client() { return typeof window.hubClient === 'function' ? window.hubClient() : null; }

  // integer cents, same rounding as books-core.js c(); never sum floats
  function cents(x) {
    if (x === null || x === undefined || x === '') return 0;
    var n = Number(x);
    return isFinite(n) ? Math.round(n * 100 + (n < 0 ? -1e-9 : 1e-9)) : 0;
  }
  function money(c) {
    var a = Math.abs(c), whole = Math.floor(a / 100), frac = a % 100;
    var w = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (c < 0 ? '-' : '') + w + '.' + (frac < 10 ? '0' : '') + frac;
  }
  function lineMoney(v) { var c = cents(v); return c === 0 ? '' : money(c); }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'entity'; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function thisMonth() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function entity() { for (var i = 0; i < S.entities.length; i++) if (S.entities[i].id === S.entityId) return S.entities[i]; return null; }
  function entityLabel(e) { return e.kind === 'practice' ? e.name + ' (practice)' : e.name; }
  function foot() { return el('p', 'books-foot', DISCLAIMER); }

  function remember(id) { try { localStorage.setItem(KEY, id); } catch (e) { /* private mode */ } }
  function recall() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }

  /* ---------- data ---------- */
  function loadAll(selectId) {
    var c = client(); if (!c || !user) return;
    S.loading = true; S.err = ''; render();
    var my = ++S.seq;
    c.from('entities').select('id,name,kind').order('name').then(function (r) {
      if (my !== S.seq) return;
      if (r.error) throw r.error;
      S.entities = r.data || [];
      var want = selectId || S.entityId || recall(), ids = S.entities.map(function (e) { return e.id; });
      S.entityId = ids.indexOf(want) >= 0 ? want : (ids[0] || null);
      S.loading = false;
      if (selectId && S.entityId === selectId) remember(selectId);
      return loadEntity();
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.loading = false; S.err = msg(e); S.entities = []; render();
    });
    if (!S.adminKnown) {
      c.from('members').select('role').eq('id', user.id).then(function (r) {
        var row = r && !r.error && r.data ? (Array.isArray(r.data) ? r.data[0] : r.data) : null;
        S.admin = !!row && row.role === 'admin'; S.adminKnown = true; render();
      }, function () { S.adminKnown = true; });
    }
  }

  function loadEntity() {
    var c = client(), id = S.entityId;
    S.jview = null; S.sview = null; S.tview = null; S.sp = null; S.form = null; S.posting = false; S.openPanel = null; S.refreshPanel = null; S.members = null; S.membersErr = ''; S.postMsg = ''; S.postErr = ''; S.manager = false; S.accounts = []; S.accountsErr = ''; S.accountsReady = false; S.typeFilter = 'all';
    S.jseq++; S.sseq++;
    if (!id) { render(); return; }
    var my = ++S.seq;
    render();
    var mgr = Promise.resolve(c.rpc('books_is_manager', { p_entity: id })).then(function (r) {
      return !!(r && !r.error && r.data === true);
    }, function () { return false; });
    var acc = Promise.resolve(c.from('accounts').select('id,code,name,type,subtype,asset,is_active').eq('entity_id', id));
    return Promise.all([mgr, acc]).then(function (res) {
      if (my !== S.seq || id !== S.entityId) return;
      S.manager = res[0];
      if (res[1].error) S.accountsErr = msg(res[1].error); else S.accounts = res[1].data || [];
      S.accountsReady = true;
      render();
      if (S.manager) loadMembers(id, my);
    }).catch(function (e) {
      if (my !== S.seq) return;
      S.accountsErr = msg(e); S.accountsReady = true; render();
    });
  }

  function selectEntity(id) {
    if (id === S.entityId) return;
    S.entityId = id; remember(id); S.period = null;
    loadEntity();
  }

  function createPractice(name, form, input) {
    var n = String(name || '').trim();
    S.createName = String(name || '');
    if (n.length < 1 || n.length > 80) { S.createErr = 'Enter a name of 1 to 80 characters.'; render(); return; }
    var c = client(); if (!c) return;
    S.creating = true; S.createErr = ''; render();
    Promise.resolve(c.rpc('create_entity', { name: n, kind: 'practice' })).then(function (r) {
      if (r && r.error) throw r.error;
      S.creating = false; S.createErr = ''; S.createName = '';
      loadAll(r && r.data ? String(r.data) : null);
    }).catch(function (e) { S.creating = false; S.createErr = msg(e); render(); });
  }

  /* ---------- views ---------- */
  function createForm() {
    var f = el('form', 'books-create');
    var lab = el('label', 'hub-field'); lab.appendChild(el('span', '', 'New practice entity'));
    var inp = el('input'); inp.type = 'text'; inp.name = 'entityName'; inp.maxLength = 80; inp.autocomplete = 'off'; inp.value = S.createName;
    inp.setAttribute('aria-label', 'Practice entity name');
    lab.appendChild(inp); f.appendChild(lab);
    var b = el('button', 'hub-btn primary', 'Create practice entity'); b.type = 'submit'; b.disabled = S.creating; f.appendChild(b);
    var e = el('p', 'books-err', S.createErr); e.setAttribute('role', 'alert'); e.hidden = !S.createErr; f.appendChild(e);
    f.addEventListener('submit', function (ev) { ev.preventDefault(); createPractice(inp.value); });
    return f;
  }

  function subtypeChoices(type) {
    var out = (ACCT_SUBTYPES[type] || []).slice();
    if (!out.length) S.accounts.forEach(function (a) { if (a.type === type && a.subtype && out.indexOf(a.subtype) < 0) out.push(a.subtype); });
    return out.sort();
  }
  function addAccount(f, done) {
    var c = client(), id = S.entityId; if (!c) return;
    S.acctBusy = true; S.acctErr = ''; done();
    Promise.resolve(c.rpc('add_account', { entity: id, code: f.code, name: f.name, type: f.type, subtype: f.subtype, asset: f.asset || null })).then(function (r) {
      if (r && r.error) throw r.error;
      if (id !== S.entityId) return;
      S.acctBusy = false; S.acctOpen = false; S.acctErr = '';
      S.postMsg = '';
      loadEntity();  // refetch the chart of accounts (and everything that reads it)
    }).catch(function (e) {
      S.acctBusy = false;
      var t = msg(e);
      S.acctErr = /duplicate|unique/i.test(t) ? 'An account with that code already exists. Choose another code.' : 'Could not add the account: ' + t.replace(/\.$/, '') + '.';
      if (id === S.entityId) render();
    });
  }
  function addAccountForm() {
    var form = el('form', 'books-acctform'); form.noValidate = true;
    var f = { code: '', name: '', type: 'expense', subtype: '', asset: '' };
    function field(label, node) { var l = el('label', 'hub-field'); l.appendChild(el('span', '', label)); l.appendChild(node); return l; }
    var code = el('input'); code.name = 'code'; code.maxLength = 12; code.autocomplete = 'off'; code.placeholder = 'e.g. 6150';
    var name = el('input'); name.name = 'name'; name.maxLength = 80; name.autocomplete = 'off'; name.placeholder = 'e.g. Software and subscriptions';
    var type = el('select'); type.name = 'type';
    TYPES.forEach(function (t) { var o = el('option', '', t.charAt(0).toUpperCase() + t.slice(1)); o.value = t; type.appendChild(o); });
    type.value = f.type;
    var subIn = el('input'); subIn.name = 'subtype'; subIn.autocomplete = 'off'; subIn.placeholder = 'e.g. software'; subIn.setAttribute('list', 'books-subtypes');
    var subSel = el('select'); subSel.name = 'subtypeSel';
    var dl = el('datalist'); dl.id = 'books-subtypes';
    var asset = el('select'); asset.name = 'asset';
    [['', 'None (not a held asset)']].concat(ASSETS.map(function (a) { return [a, a]; })).forEach(function (p) { var o = el('option', '', p[1]); o.value = p[0]; asset.appendChild(o); });
    var subWrap = el('span', 'books-subwrap'), assetField = field('Holds asset', asset);
    function syncType() {
      f.type = type.value;
      var fixed = ACCT_SUBTYPES[f.type];
      clear(subWrap); clear(dl); clear(subSel);
      if (fixed) {
        fixed.forEach(function (x) { var o = el('option', '', x); o.value = x; subSel.appendChild(o); });
        subSel.value = fixed.indexOf(f.subtype) >= 0 ? f.subtype : fixed[0]; f.subtype = subSel.value;
        subWrap.appendChild(subSel);
      } else {
        subtypeChoices(f.type).forEach(function (x) { var o = el('option'); o.value = x; dl.appendChild(o); });
        subIn.value = f.subtype; subWrap.appendChild(subIn); subWrap.appendChild(dl);
      }
      assetField.hidden = f.type !== 'asset';
      if (f.type !== 'asset') { f.asset = ''; asset.value = ''; }
    }
    type.addEventListener('change', function () { f.subtype = ''; syncType(); });
    subIn.addEventListener('input', function () { f.subtype = subIn.value.trim().toLowerCase().replace(/\s+/g, '_'); });
    subSel.addEventListener('change', function () { f.subtype = subSel.value; });
    asset.addEventListener('change', function () { f.asset = asset.value; });
    form.appendChild(field('Code', code)); form.appendChild(field('Name', name)); form.appendChild(field('Type', type));
    var subField = el('label', 'hub-field'); subField.appendChild(el('span', '', 'Subtype')); subField.appendChild(subWrap); form.appendChild(subField);
    form.appendChild(assetField);
    syncType();
    var go = el('button', 'hub-btn primary', S.acctBusy ? 'Adding…' : 'Add account'); go.type = 'submit'; go.disabled = S.acctBusy;
    var cancel = el('button', 'hub-btn ghost', 'Cancel'); cancel.type = 'button';
    var err = el('p', 'books-err', S.acctErr); err.setAttribute('role', 'alert'); err.hidden = !S.acctErr;
    cancel.addEventListener('click', function () { S.acctOpen = false; S.acctErr = ''; render(); });
    form.appendChild(go); form.appendChild(cancel); form.appendChild(err);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (S.acctBusy) return;
      var errs = [];
      f.code = code.value.trim(); f.name = name.value.trim();
      if (!/^[0-9A-Za-z._-]{1,12}$/.test(f.code)) errs.push('Code is 1 to 12 letters, numbers, dots, dashes or underscores.');
      else if (S.accounts.some(function (a) { return a.code === f.code; })) errs.push('An account with code ' + f.code + ' already exists.');
      if (f.name.length < 1 || f.name.length > 80) errs.push('Name is 1 to 80 characters.');
      if (!/^[a-z_]{1,40}$/.test(f.subtype)) errs.push('Subtype is lower-case letters and underscores, like software or bank_fees.');
      if (errs.length) { err.textContent = errs.join(' '); err.hidden = false; return; }
      addAccount(f, function () { go.disabled = true; go.textContent = 'Adding…'; err.hidden = true; });
    });
    return form;
  }

  function accountsView() {
    var box = el('div', 'books-view'), e = entity();
    var rows = S.accounts.map(function (a) {
      return { id: a.id, code: a.code, name: a.name, type: a.type, subtype: a.subtype, asset: a.asset,
        activeText: a.is_active === false ? 'No' : 'Yes' };
    });
    var cols = [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'type', label: 'Type' },
      { key: 'subtype', label: 'Subtype' }, { key: 'asset', label: 'Asset' }, { key: 'activeText', label: 'Active' }];
    var tbox = el('div'), bar = el('div', 'books-bar hub-toolbar'), sum = el('p', 'hub-sum'), detail = el('div', 'books-detail');
    function toggleActive(row) {
      var c = client(), id = S.entityId, makeActive = row.activeText !== 'Yes';
      Promise.resolve(c.rpc('set_account_active', { account: row.id, active: makeActive })).then(function (r) {
        if (r && r.error) throw r.error;
        if (id === S.entityId) loadEntity();
      }).catch(function (err) {
        clear(detail); var p = el('p', 'books-err', 'Could not change the account: ' + msg(err)); p.setAttribute('role', 'alert'); detail.appendChild(p);
      });
    }
    function draw() {
      clear(tbox);
      var shown = HubUI.filterRows(rows, { type: S.typeFilter });
      var nAct = shown.filter(function (r) { return r.activeText === 'Yes'; }).length;
      sum.textContent = ''; var sb = el('b', '', shown.length); sum.appendChild(sb);
      sum.appendChild(document.createTextNode(' account' + (shown.length === 1 ? '' : 's') + ' · ' + nAct + ' active'));
      sum.hidden = !!S.accountsErr;
      tbox.appendChild(HubUI.table({ columns: cols, rows: shown, sortKey: 'code', sortDir: 'asc', error: S.accountsErr || null,
        empty: 'Nothing here yet.',
        emptyHint: S.typeFilter !== 'all' ? 'No ' + S.typeFilter + ' accounts. Choose another type.' : 'This entity has no chart of accounts yet.',
        emptyAction: S.manager && S.typeFilter === 'all' ? { label: 'Add account', onClick: function () { S.acctOpen = true; render(); } } : null,
        onRowClick: S.manager ? function (row) {
          clear(detail);
          detail.appendChild(el('h3', '', row.code + ' ' + row.name));
          detail.appendChild(el('p', 'books-note', row.activeText === 'Yes' ? 'Active: new entries can use this account.' : 'Inactive: new entries cannot use this account. Past entries are unchanged.'));
          var b = el('button', 'hub-btn' + (row.activeText === 'Yes' ? ' danger' : ''), row.activeText === 'Yes' ? 'Deactivate account' : 'Reactivate account');
          b.type = 'button'; b.addEventListener('click', function () { b.disabled = true; toggleActive(row); });
          detail.appendChild(b);
        } : null }));
    }
    bar.appendChild(HubUI.dropdown({ label: 'Type', value: S.typeFilter,
      options: [{ value: 'all', label: 'All types' }].concat(TYPES.map(function (t) { return { value: t, label: t.charAt(0).toUpperCase() + t.slice(1) }; })),
      onChange: function (v) { S.typeFilter = v; draw(); } }));
    bar.appendChild(sum);
    var right = el('div', 'books-bar-right');
    if (S.manager) {
      var add = el('button', 'hub-btn primary', 'Add account'); add.type = 'button';
      add.setAttribute('aria-expanded', S.acctOpen ? 'true' : 'false'); add.setAttribute('aria-controls', 'booksAcctPanel');
      add.addEventListener('click', function () { S.acctOpen = !S.acctOpen; S.acctErr = ''; render(); });
      right.appendChild(add);
    }
    right.appendChild(HubUI.exportBar({ columns: cols, filename: 'accounts-' + slug(e && e.name) + '.csv',
      rows: function () { return HubUI.sortRows(HubUI.filterRows(rows, { type: S.typeFilter }), 'code', 'asc'); } }));
    bar.appendChild(right);
    box.appendChild(bar);
    if (S.manager && S.acctOpen) {
      var panel = el('div', 'books-panel'); panel.id = 'booksAcctPanel';
      panel.appendChild(el('h3', '', 'New account'));
      panel.appendChild(addAccountForm());
      box.appendChild(panel);
    }
    box.appendChild(tbox); box.appendChild(detail); draw();
    if (!S.manager) box.appendChild(el('p', 'books-hint', 'Only the entity’s managers can add or change accounts.'));
    return box;
  }

  function journalView() {
    var box = el('div', 'books-view');
    if (!S.manager) { box.appendChild(el('p', 'books-note', MANAGERS_ONLY)); return box; }
    var e = entity(), id = S.entityId;
    var spec = S.period && S.period.spec ? S.period.spec : thisMonth();
    var range = HubUI.periodRange(spec);
    S.period = { spec: spec, from: range.from, to: range.to };
    var results = el('div');
    var top = el('div', 'books-bar books-jtop');
    top.appendChild(HubUI.periodPicker({ value: spec, onChange: function (r) {
      S.period = { spec: { from: r.from, to: r.to }, from: r.from, to: r.to }; load();
    } }));
    var newBtn = el('button', 'hub-btn primary books-newbtn', 'New entry'); newBtn.type = 'button';
    newBtn.setAttribute('aria-controls', 'booksNewPanel');
    top.appendChild(newBtn);
    box.appendChild(top);
    var posted = el('p', 'books-ok', S.postMsg); posted.setAttribute('role', 'status'); posted.hidden = !S.postMsg;
    box.appendChild(posted);
    // New entry opens right here, above the list, instead of on a tab of its own
    var panel = el('div', 'books-panel'); panel.id = 'booksNewPanel';
    function drawPanel() {
      clear(panel);
      panel.hidden = !S.newOpen;
      newBtn.textContent = S.newOpen ? 'Close form' : 'New entry';
      newBtn.className = 'hub-btn books-newbtn' + (S.newOpen ? '' : ' primary');
      newBtn.setAttribute('aria-expanded', S.newOpen ? 'true' : 'false');
      if (!S.newOpen) return;
      panel.appendChild(el('h3', '', 'New journal entry'));
      panel.appendChild(newEntryView());
    }
    function openPanel(on) {
      S.newOpen = on;
      if (on) { S.postMsg = ''; posted.hidden = true; }
      drawPanel();
      if (on) { var first = panel.querySelector('input,select'); if (first && first.focus) first.focus(); if (panel.scrollIntoView) panel.scrollIntoView({ block: 'nearest' }); }
    }
    newBtn.addEventListener('click', function () { openPanel(!S.newOpen); });
    S.refreshPanel = function () { if (S.newOpen && document.body.contains(panel)) drawPanel(); };
    S.openPanel = openPanel;
    box.appendChild(panel);
    box.appendChild(results);
    drawPanel();

    function load() {
      var my = ++S.jseq, p = S.period, c = client();
      clear(results); results.appendChild(HubUI.skeleton({ rows: 4 }));
      Promise.resolve(c.from('journal_entries')
        .select('id,entry_date,memo,source,basis,reverses_entry_id,journal_lines(line_no,account_id,debit,credit,asset,quantity,segment,tag,memo)')
        .eq('entity_id', id).gte('entry_date', p.from).lte('entry_date', p.to)).then(function (r) {
        if (my !== S.jseq) return;
        if (r.error) throw r.error;
        show(r.data || [], '');
      }).catch(function (err) { if (my === S.jseq) show([], msg(err)); });
    }

    function show(data, error) {
      var p = S.period;
      var rows = data.map(function (je) {
        var sum = 0;
        (je.journal_lines || []).forEach(function (l) { sum += cents(l.debit); });
        return { id: je.id, entry_date: je.entry_date, memo: je.memo, source: je.source, basis: je.basis,
          debitCents: sum, debits: sum / 100, lines: je.journal_lines || [] };
      });
      var byId = {}; S.accounts.forEach(function (a) { byId[a.id] = a; });
      clear(results);
      var cols = [{ key: 'entry_date', label: 'Date' }, { key: 'memo', label: 'Memo' }, { key: 'source', label: 'Source' },
        { key: 'basis', label: 'Basis' }, { key: 'debitCents', label: 'Debits', align: 'right', format: function (v) { return money(v); } }];
      var csvCols = [{ key: 'entry_date', label: 'Date' }, { key: 'memo', label: 'Memo' }, { key: 'source', label: 'Source' },
        { key: 'basis', label: 'Basis' }, { key: 'debits', label: 'Debits' }];
      var detail = el('div', 'books-detail');
      var tb = el('div', 'hub-toolbar'), jsum = el('p', 'hub-sum'), totalDr = 0;
      rows.forEach(function (r) { totalDr += r.debitCents; });
      if (!error) {
        jsum.appendChild(el('b', '', rows.length));
        jsum.appendChild(document.createTextNode(' entr' + (rows.length === 1 ? 'y' : 'ies') + (rows.length ? ' · total debits ' : '')));
        if (rows.length) jsum.appendChild(el('b', '', money(totalDr)));
        tb.appendChild(jsum);
      }
      tb.appendChild(HubUI.exportBar({ columns: csvCols, filename: 'journal-' + slug(e && e.name) + '-' + p.from + '-' + p.to + '.csv',
        rows: function () { return HubUI.sortRows(rows, 'entry_date', 'desc'); } }));
      results.appendChild(tb);
      results.appendChild(HubUI.table({ columns: cols, rows: rows, sortKey: 'entry_date', sortDir: 'desc', error: error || null,
        empty: 'Nothing here yet.', emptyHint: 'No entries dated ' + p.from + ' to ' + p.to + '. Pick another period or post one.',
        emptyAction: S.manager ? { label: 'New entry', onClick: function () { openPanel(true); } } : null,
        onRowClick: function (row) {
          clear(detail);
          var hint = results.querySelector('.books-hint'); if (hint) hint.hidden = true;
          detail.appendChild(el('h3', '', row.entry_date + ' ' + (row.memo || '')));
          var lcols = [{ key: 'line_no', label: 'Line' },
            { key: 'account', label: 'Account', format: function (v, l) {
              var a = byId[l.account_id]; return a ? a.code + ' ' + a.name : l.account_id; } },
            { key: 'debit', label: 'Debit', align: 'right', format: lineMoney },
            { key: 'credit', label: 'Credit', align: 'right', format: lineMoney },
            { key: 'asset', label: 'Asset' }, { key: 'quantity', label: 'Quantity', align: 'right' },
            { key: 'segment', label: 'Segment' }, { key: 'tag', label: 'Tag' }, { key: 'memo', label: 'Memo' }];
          detail.appendChild(HubUI.table({ columns: lcols, rows: row.lines, sortKey: 'line_no', sortDir: 'asc' }));
        } }));
      if (rows.length) results.appendChild(el('p', 'books-hint', 'Select an entry to see its lines.'));
      results.appendChild(detail);
    }
    load();
    return box;
  }


  /* ---------- Statements (C1): trial balance, balance sheet, operations. All math is BooksCore; this only lays it out. ---------- */
  var ST_TABS = [{ id: 'tb', label: 'Trial balance' }, { id: 'bs', label: 'Balance sheet' }, { id: 'ops', label: 'Operations' }];
  var ST_NAMES = { tb: 'Trial balance', bs: 'Balance sheet', ops: 'Statement of operations' };

  // balances come back debit-positive and go to BooksCore unchanged
  function amtText(v, total) {
    if (v === null || v === undefined) return '';
    var c = cents(v);
    if (c === 0) return total ? '0.00' : '–';
    return c < 0 ? '(' + money(-c) + ')' : money(c);
  }
  function plain(v) { return v === null || v === undefined || v === '' ? '' : cents(v) / 100; }  // a number, so the CSV formula guard leaves negatives alone
  function specFromRange(r) {
    var m;
    if ((m = /^Q([1-4]) (\d{4})$/.exec(r.label || ''))) return m[2] + '-Q' + m[1];
    if (/^\d{4}$/.test(r.label || '')) return r.label;
    if (/^[A-Z][a-z]{2} \d{4}$/.test(r.label || '')) return r.from.slice(0, 7);
    return { from: r.from, to: r.to };
  }
  function allZero(a, b) { return cents(a) === 0 && cents(b) === 0; }
  // merge two {code,name,amount} line lists by code; when comparing, a missing side is 0
  function mergeLines(cl, pl, cmp) {
    var out = [], idx = {};
    (cl || []).forEach(function (l) { idx[l.code] = out.length; out.push({ code: l.code, name: l.name, cur: l.amount, pri: cmp ? 0 : null }); });
    (pl || []).forEach(function (l) {
      if (idx[l.code] === undefined) { idx[l.code] = out.length; out.push({ code: l.code, name: l.name, cur: cmp ? 0 : null, pri: 0 }); }
      out[idx[l.code]].pri = l.amount;
    });
    return out;
  }
  function pushLines(items, lines) {
    lines.forEach(function (l) {
      if (allZero(l.cur, l.pri)) return;
      items.push({ kind: 'line', code: l.code, name: l.name, label: l.code + ' ' + l.name, cur: l.cur, pri: l.pri });
    });
  }

  function tbModel(cur, pri) {
    var tb = BooksCore.trialBalance(cur), pt = pri ? BooksCore.trialBalance(pri) : null, cmp = !!pt, by = {}, rows = [];
    tb.rows.forEach(function (r) { by[r.code] = rows.length; rows.push({ kind: 'line', code: r.code, name: r.name, debit: r.debit, credit: r.credit, pdebit: cmp ? 0 : null, pcredit: cmp ? 0 : null }); });
    if (pt) pt.rows.forEach(function (r) {
      if (by[r.code] === undefined) { by[r.code] = rows.length; rows.push({ kind: 'line', code: r.code, name: r.name, debit: 0, credit: 0 }); }
      rows[by[r.code]].pdebit = r.debit; rows[by[r.code]].pcredit = r.credit;
    });
    rows.sort(function (a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; });
    rows.push({ kind: 'total', code: '', name: 'Total', debit: tb.totalDebit, credit: tb.totalCredit,
      pdebit: pt ? pt.totalDebit : null, pcredit: pt ? pt.totalCredit : null });
    var warns = [];
    if (!tb.balanced) warns.push('Trial balance does not balance');
    if (pt && !pt.balanced) warns.push('Trial balance does not balance (prior period)');
    return { rows: rows, warns: warns, empty: !tb.rows.length && !(pt && pt.rows.length), cmp: cmp };
  }

  function bsModel(cur, pri, to, pto) {
    var b = BooksCore.balanceSheet(cur, to), pb = pri ? BooksCore.balanceSheet(pri, pto) : null, cmp = !!pb, items = [], warns = [];
    function P(x) { return pb ? x : null; }
    items.push({ kind: 'head', label: 'Assets' });
    ['cash', 'digital_assets', 'investments', 'other'].forEach(function (k) {
      var g = b.assets[k], pg = pb ? pb.assets[k] : null, ls = mergeLines(g.lines, pg && pg.lines, cmp);
      var zero = allZero(g.total, pg ? pg.total : 0) && ls.every(function (l) { return allZero(l.cur, l.pri); });
      if (zero) return;
      items.push({ kind: 'group', label: g.label, cur: g.total, pri: pg ? pg.total : null });
      pushLines(items, ls);
    });
    items.push({ kind: 'total', label: 'Total assets', cur: b.assets.total, pri: pb ? pb.assets.total : null });
    var ll = mergeLines(b.liabilities.lines, pb && pb.liabilities.lines, cmp);
    if (!(allZero(b.liabilities.total, pb ? pb.liabilities.total : 0) && ll.every(function (l) { return allZero(l.cur, l.pri); }))) {
      items.push({ kind: 'head', label: 'Liabilities' });
      pushLines(items, ll);
      items.push({ kind: 'total', label: 'Total liabilities', cur: b.liabilities.total, pri: pb ? pb.liabilities.total : null });
    }
    items.push({ kind: 'head', label: 'Members’ equity' });
    [['contributions', 'Contributions'], ['distributions', 'Distributions'], ['allocatedEarnings', 'Allocated earnings'],
      ['currentPeriodEarnings', 'Current-period earnings']].forEach(function (k) {
      var pv = pb ? pb.equity[k[0]] : null;
      if (allZero(b.equity[k[0]], pv)) return;
      items.push({ kind: 'line', label: k[1], cur: b.equity[k[0]], pri: pv });
    });
    items.push({ kind: 'total', label: 'Total members’ equity', cur: b.equity.total, pri: P(pb && pb.equity.total) });
    items.push({ kind: 'grand', label: 'Total liabilities and members’ equity', cur: b.totalLiabilitiesAndEquity, pri: P(pb && pb.totalLiabilitiesAndEquity) });
    if (cents(b.check) !== 0) warns.push('Balance sheet does not balance by ' + money(Math.abs(cents(b.check))));
    if (pb && cents(pb.check) !== 0) warns.push('Balance sheet does not balance by ' + money(Math.abs(cents(pb.check))) + ' (prior period)');
    return { rows: items, warns: warns, empty: !(cur || []).length && !(pri || []).length, cmp: cmp };
  }

  function opsModel(cur, pri, from, to, pfrom, pto) {
    var o = BooksCore.statementOfOperations(cur, from, to), po = pri ? BooksCore.statementOfOperations(pri, pfrom, pto) : null, cmp = !!po, items = [];
    function pv(x) { return po ? x : null; }
    items.push({ kind: 'head', label: 'Income' });
    ['realizedGain', 'remeasurementDigital', 'remeasurementEquity', 'dividends', 'interest', 'other'].forEach(function (k) {
      var g = o.income[k], pg = po ? po.income[k] : null;
      if (allZero(g.total, pg ? pg.total : 0) && g.lines.every(function (l) { return cents(l.amount) === 0; }) &&
          (!pg || pg.lines.every(function (l) { return cents(l.amount) === 0; }))) return;
      items.push({ kind: 'line', label: g.label, cur: g.total, pri: pg ? pg.total : null });
    });
    items.push({ kind: 'total', label: 'Total income', cur: o.totalIncome, pri: pv(po && po.totalIncome) });
    items.push({ kind: 'head', label: 'Expenses' });
    var keys = Object.keys(o.expenses.groups);
    if (po) Object.keys(po.expenses.groups).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
    keys.sort().forEach(function (k) {
      var g = o.expenses.groups[k], pg = po ? po.expenses.groups[k] : null;
      var ct = g ? g.total : (cmp ? 0 : null), pt = pg ? pg.total : (cmp ? 0 : null);
      var lines = (g ? g.lines : []).concat(pg ? pg.lines : []);
      if (allZero(ct, pt) && lines.every(function (l) { return cents(l.amount) === 0; })) return;
      items.push({ kind: 'line', label: k, cur: ct, pri: pt });
    });
    items.push({ kind: 'total', label: 'Total expenses', cur: o.expenses.total, pri: pv(po && po.expenses.total) });
    items.push({ kind: 'grand', label: 'Net income (loss)', cur: o.netIncome, pri: pv(po && po.netIncome) });
    return { rows: items, warns: [], empty: !(cur || []).length && !(pri || []).length, cmp: cmp };
  }

  function findItem(items, label) { for (var i = 0; i < items.length; i++) if (items[i].label === label) return items[i]; return null; }

  function statementsView() {
    var box = el('div', 'books-view books-st'), id = S.entityId;
    var st = S.sp = S.sp || { spec: thisMonth(), inner: 'tb', compare: true };
    var data = null, loading = true, error = '';
    var ctl = el('div', 'books-bar st-ctl'), results = el('div', 'st-results');
    var cmpLabel = el('label', 'hub-field st-compare'), cmpBox = el('input');
    cmpBox.type = 'checkbox'; cmpBox.name = 'compare'; cmpBox.checked = st.compare;
    cmpLabel.appendChild(el('span', '', 'Compare to prior period')); cmpLabel.appendChild(cmpBox);
    function hasPrior() { try { HubUI.priorPeriod(st.spec); return true; } catch (e) { return false; } }
    function syncCmp() { cmpLabel.hidden = !hasPrior(); }

    ctl.appendChild(HubUI.periodPicker({ value: st.spec, onChange: function (r) { st.spec = specFromRange(r); syncCmp(); load(); } }));
    ctl.appendChild(cmpLabel);
    cmpBox.addEventListener('change', function () { st.compare = cmpBox.checked; load(); });
    box.appendChild(ctl);
    box.appendChild(HubUI.tabs({ active: st.inner, tabs: ST_TABS, onChange: function (t) { st.inner = t; draw(); } }));
    box.appendChild(results);
    syncCmp();

    function load() {
      var my = ++S.sseq, c = client(), r = HubUI.periodRange(st.spec), pr = null;
      if (st.compare && hasPrior()) pr = HubUI.priorPeriod(st.spec);
      loading = true; error = ''; draw();
      function fetchRows(rg) {
        return Promise.resolve(c.rpc('account_balances', { entity: id, from_date: rg.from, to_date: rg.to })).then(function (res) {
          if (res && res.error) throw res.error;
          return (res && res.data) || [];
        });
      }
      Promise.all([fetchRows(r), pr ? fetchRows(pr) : Promise.resolve(null)]).then(function (res) {
        if (my !== S.sseq) return;
        data = { cur: res[0], pri: res[1], range: r, prior: pr }; loading = false; draw();
      }).catch(function (e) {
        if (my !== S.sseq) return;
        data = null; loading = false; error = msg(e); draw();
      });
    }

    function draw() {
      clear(results);
      var e = entity(), r = HubUI.periodRange(st.spec), inner = st.inner, m = null;
      var head = el('div', 'st-header');
      head.appendChild(el('h3', '', e ? entityLabel(e) : ''));
      head.appendChild(el('p', 'st-title', ST_NAMES[inner]));
      head.appendChild(el('p', 'st-asof', inner === 'ops' ? 'For ' + r.label : 'As of ' + r.to));
      results.appendChild(head);
      var cols, csvCols, csvRows = [], items = [], opts = { rows: [], sortKey: null };
      var pl = data && data.prior ? data.prior.label : '';
      if (data) {
        if (inner === 'tb') m = tbModel(data.cur, data.pri);
        else if (inner === 'bs') m = bsModel(data.cur, data.pri, r.to, data.prior && data.prior.to);
        else m = opsModel(data.cur, data.pri, r.from, r.to, data.prior && data.prior.from, data.prior && data.prior.to);
        items = m.empty ? [] : m.rows;
      }
      var cmp = !!(m && m.cmp);
      function lab(x) { return x.code ? x.code + ' ' + x.name : x.label; }
      function num(key, total) { return function (v, row) { return amtText(v, row.kind === 'total' || row.kind === 'grand' || total); }; }
      if (inner === 'tb') {
        var dr = function (v, row) { return row.kind === 'total' ? amtText(v, true) : (cents(v) === 0 ? '' : amtText(v)); };
        cols = [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'debit', label: 'Debit', align: 'right', format: dr },
          { key: 'credit', label: 'Credit', align: 'right', format: dr }];
        if (cmp) cols.push({ key: 'pdebit', label: pl + ' Debit', align: 'right', format: dr }, { key: 'pcredit', label: pl + ' Credit', align: 'right', format: dr });
        if (m) {
          items.forEach(function (x) {
            if (x.kind === 'total') return;
            csvRows.push({ line: x.code + ' ' + x.name, cur: plain((cents(x.debit) - cents(x.credit)) / 100), pri: cmp ? plain((cents(x.pdebit) - cents(x.pcredit)) / 100) : '' });
          });
          var t = items.length ? items[items.length - 1] : null;
          if (t) {
            csvRows.push({ line: 'Total debits', cur: plain(t.debit), pri: cmp ? plain(t.pdebit) : '' });
            csvRows.push({ line: 'Total credits', cur: plain(t.credit), pri: cmp ? plain(t.pcredit) : '' });
          }
        }
      } else {
        cols = [{ key: 'label', label: 'Line', format: function (v, row) { return lab(row); } },
          { key: 'cur', label: cmp ? r.label : 'Current', align: 'right', format: num() }];
        if (cmp) cols.push({ key: 'pri', label: pl, align: 'right', format: num() });
        items.forEach(function (x) {
          if (x.kind === 'head') return;
          csvRows.push({ line: lab(x), cur: plain(x.cur), pri: cmp ? plain(x.pri) : '' });
        });
      }
      csvCols = [{ key: 'line', label: 'Line' }, { key: 'cur', label: 'Current' }];
      if (cmp) csvCols.push({ key: 'pri', label: 'Prior' });
      var fname = inner === 'ops' ? 'operations-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv'
        : (inner === 'tb' ? 'trial-balance-' : 'balance-sheet-') + slug(e && e.name) + '-' + r.to + '.csv';
      var xb = HubUI.exportBar({ columns: csvCols, filename: fname, rows: function () { return csvRows; } });
      if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }  // nothing to export while loading or after an error
      if (m && !m.empty && !error) {
        var hf = null, last = items.length ? items[items.length - 1] : null;
        if (inner === 'bs') hf = { label: 'Total assets', v: findItem(items, 'Total assets') };
        else if (inner === 'ops') hf = { label: 'Net income (loss)', v: findItem(items, 'Net income (loss)') };
        else if (last) hf = { label: 'Total debits', v: last.debit, bal: cents(last.debit) === cents(last.credit) };
        if (hf) {
          var hero = el('div', 'st-hero'); hero.appendChild(el('span', '', hf.label));
          var hv = hf.v && hf.v.cur !== undefined ? hf.v.cur : hf.v;
          var hb = el('b', '', amtText(hv, true)); if (cents(hv) < 0) hb.className = 'neg'; hero.appendChild(hb);
          if (inner === 'tb') hero.appendChild(el('em', hf.bal ? '' : 'off', hf.bal ? 'Debits equal credits' : 'Debits and credits differ'));
          results.appendChild(hero);
        }
      }
      var stb = el('div', 'hub-toolbar'); stb.appendChild(xb); results.appendChild(stb);
      var tbl = HubUI.table({ columns: cols, rows: loading ? [] : items, sortKey: null, error: error || null, loading: loading,
        empty: 'No accounts yet.', emptyHint: 'Nothing was posted in this period. Pick another period or post an entry.' });
      // a statement keeps its order: drop the kit's click-to-sort and mark row kinds and negatives
      [].forEach.call(tbl.querySelectorAll('th'), function (th) { var n = th.cloneNode(true); n.tabIndex = -1; n.removeAttribute('aria-sort'); th.parentNode.replaceChild(n, th); });
      var trs = tbl.querySelectorAll('tbody tr');
      if (!loading && !error && trs.length === items.length) {
        [].forEach.call(trs, function (tr, i) {
          tr.className = 'st-' + items[i].kind;
          [].forEach.call(tr.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
        });
      }
      results.appendChild(tbl);
      if (m) m.warns.forEach(function (w) { var p = el('p', 'books-err', w); p.setAttribute('role', 'alert'); results.appendChild(p); });
    }
    load();
    return box;
  }

  /* ---------- New entry (B2) ---------- */
  /* ---------- Stress test tab (moved here from Members): the math is stress.js, the numbers can come from the books ---------- */
  var STRESS_HTML = '<section class="card" id="stress" aria-label="Treasury stress test">' +
    '<h2>Treasury stress test</h2>' +
    '<p class="sub">A BTC treasury that borrows against its coins and may pay a fixed preferred dividend. Where does it break, and how often has BTC history gone there? Inputs are saved only in this browser.</p>' +
    '<div class="row" style="margin-bottom:12px"><button type="button" id="stUseBooks" disabled>Use the books</button><span class="note" id="stBooksNote" style="margin:0">Reading the books…</span></div>' +
    '<div class="sgrid" id="stIn">' +
    '<label>BTC held<input id="stBtc" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Price (USD)<input id="stPrice" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Loan sized by<select id="stMode"><option value="usd">USD amount</option><option value="ltv">Target LTV %</option></select></label>' +
    '<label><span id="stLoanLbl">Loan amount (USD)</span><input id="stLoan" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Loan interest (% / yr)<input id="stRate" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Margin-call LTV %<input id="stMc" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Liquidation LTV %<input id="stLiq" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Preferred notional (USD)<input id="stPref" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Preferred dividend (% / yr)<input id="stDiv" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '<label>Cash reserve (USD)<input id="stCash" type="number" min="0" step="any" inputmode="decimal"></label>' +
    '</div><p class="sumline" id="stSummary"></p><div class="kv" id="stKv"></div>' +
    '<h3>Scenarios</h3><table id="stScen"></table>' +
    '<h3>History check (daily closes since <span id="stSinceLbl"></span>)</h3>' +
    '<label class="stsince">Window<select id="stSince"><option value="all">All (since first date)</option><option value="2017">Since 2017</option><option value="2020">Since 2020</option></select></label>' +
    '<table id="stHist"></table><p class="note">Research/education, not financial or investment advice.</p></section>';
  var stressLoad = null;
  function loadStressLib() {
    if (window.initStress) return Promise.resolve();
    if (!stressLoad) stressLoad = new Promise(function (res) {
      var sc = document.createElement('script'); sc.src = 'stress.js';
      sc.onload = res; sc.onerror = function () { console.error('stress test: could not load stress.js'); stressLoad = null; res(); };
      document.head.appendChild(sc);
    });
    return stressLoad;
  }
  // BTC held and BTC-backed loan from the books: BTC units on digital-asset accounts, debt accounts (credit-normal, so negated)
  function stressFromBooks(rows) {
    var btc = 0, loan = 0, seen = false;
    (rows || []).forEach(function (r) {
      if (r.type === 'asset' && r.asset === 'BTC') { btc += Number(r.qty_closing) || 0; seen = true; }
      if (r.type === 'liability' && r.subtype === 'debt') { loan += -(cents(r.closing)) / 100; seen = true; }
    });
    return { btc: btc, loan: Math.max(loan, 0), any: seen && (btc > 0 || loan > 0) };
  }
  function stressView() {
    var box = el('div', 'books-view hub-scope'), id = S.entityId, c = client();
    box.innerHTML = STRESS_HTML;
    var btn = box.querySelector('#stUseBooks'), note = box.querySelector('#stBooksNote'), booked = null;
    function setNote(t, cls) { note.textContent = t; note.className = 'note' + (cls ? ' ' + cls : ''); }
    var ready = loadStressLib();
    var t = today();
    Promise.resolve(c.rpc('account_balances', { entity: id, from_date: t, to_date: t })).then(function (r) {
      if (id !== S.entityId) return;
      if (r && r.error) throw r.error;
      booked = stressFromBooks(r && r.data);
      if (booked.any) {
        btn.disabled = false;
        setNote('Books: ' + booked.btc + ' BTC' + (booked.loan > 0 ? ', loan $' + money(cents(booked.loan)) : ', no loan') + '.');
      } else setNote('Nothing to read yet. Post BTC to 1100 and any loan to 2100 and they prefill here, or type the numbers in.');
    }).catch(function (e) { if (id === S.entityId) setNote('Could not read the books: ' + msg(e), 'err-line'); });
    btn.addEventListener('click', function () {
      if (!booked || !booked.any) return;
      S.stressFilled = true;
      var f = function (sel, v, ev) { var n = box.querySelector(sel); n.value = v; n.dispatchEvent(new Event(ev || 'input', { bubbles: true })); };
      f('#stBtc', String(booked.btc));
      if (booked.loan > 0) { f('#stMode', 'usd', 'input'); f('#stLoan', String(booked.loan)); }
    });
    box.stressReady = ready;
    return box;
  }
  function scrubStress() {
    if (window.clearStress) window.clearStress();
    if (!S.stressFilled) return;
    try {  // numbers that came from the books must not outlive the session in browser storage
      var sv = JSON.parse(localStorage.getItem('tn.stress') || 'null');
      if (sv && typeof sv === 'object') { delete sv.btc; delete sv.loan; localStorage.setItem('tn.stress', JSON.stringify(sv)); }
    } catch (e) { /* storage unavailable */ }
  }

  function today() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function blankLine() { return { account_id: '', debit: '', credit: '', member_id: '', quantity: '', memo: '', segment: 'treasury', tag: '' }; }
  function blankForm(date) { return { date: date || today(), memo: '', basis: 'both', lines: [blankLine(), blankLine()] }; }
  function acctById(id) { for (var i = 0; i < S.accounts.length; i++) if (S.accounts[i].id === id) return S.accounts[i]; return null; }
  function needsMember(a) { return !!a && a.type === 'equity' && !!MEMBER_SUBS[a.subtype]; }
  function hasAsset(a) { return !!a && a.asset !== null && a.asset !== undefined && a.asset !== ''; }
  function decimals(v) { var m = /^-?\d*(?:\.(\d*))?$/.exec(v); return m ? (m[1] || '').length : -1; }
  function isNum(v) { return /^-?(\d+\.?\d*|\.\d+)$/.test(v); }

  function loadMembers(id, my) {
    var c = client();
    Promise.resolve(c.from('entity_members').select('member_id,members(display_name)').eq('entity_id', id)).then(function (r) {
      if (my !== S.seq || id !== S.entityId) return;
      if (r.error) throw r.error;
      S.members = (r.data || []).map(function (m) {
        var mm = Array.isArray(m.members) ? m.members[0] : m.members;
        return { id: m.member_id, name: (mm && mm.display_name) || m.member_id };
      }).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      if (S.refreshPanel) S.refreshPanel();
    }).catch(function (e) { if (my === S.seq) { S.members = []; S.membersErr = msg(e); if (S.refreshPanel) S.refreshPanel(); } });
  }

  // lines as sent to the server (strings) and as BooksCore.validateEntry wants them
  function buildLines(f) {
    return f.lines.map(function (l) {
      var a = acctById(l.account_id);
      var q = hasAsset(a) ? String(l.quantity).trim() : '';
      return { account_id: l.account_id || null,
        debit: amt(l.debit), credit: amt(l.credit),
        member_id: needsMember(a) && l.member_id ? l.member_id : null,
        asset: hasAsset(a) ? a.asset : null, quantity: q !== '' ? q : null,
        memo: String(l.memo).trim() || null, segment: l.segment || 'treasury', tag: String(l.tag).trim() || null };
    });
  }
  function tidy(v) { return String(v).replace(/[$,\s]/g, ''); }  // "$1,000.50" is fine to type
  function amt(v) {
    var t = tidy(v);
    if (t === '') return null;
    if (!isNum(t)) return 'x' + t;  // never sent: analyse() flags it
    if (decimals(t) > 2) return t;
    var c = cents(t);
    return c === 0 ? null : money(c).replace(/,/g, '');
  }
  // BooksCore speaks in rule language; the form speaks in actions
  function plainError(e) {
    var m = /^(Line \d+): account \(none\) does not exist$/.exec(e);
    if (m) return m[1] + ': choose an account';
    m = /^(Line \d+): needs a positive debit or credit$/.exec(e);
    if (m) return m[1] + ': enter a debit or a credit amount';
    if (e === 'An entry needs at least 2 lines') return 'Add at least two lines';
    if (/^Debits .* ≠ credits /.test(e)) return e.replace('≠', 'do not equal') + ' (the entry must balance)';
    return e;
  }
  function serverError(e) {
    var t = msg(e), extra = e && (e.details || e.hint) ? ' (' + (e.details || e.hint) + ')' : '';
    if (/only managers/i.test(t)) t = 'Your account is not a manager of this entity, so it cannot post entries';
    else if (/period closed/i.test(t)) t = 'That date falls in a closed period. Pick a later date';
    else if (/not authenticated|jwt/i.test(t)) t = 'Your session expired. Sign in again, then retry';
    else if (/does not balance/i.test(t)) t = 'The server says the entry does not balance';
    return 'Could not post the entry: ' + t.replace(/\.$/, '') + extra + '. Nothing was saved.';
  }
  function analyse(f) {
    var lines = buildLines(f), dr = 0, cr = 0, errs = [];
    f.lines.forEach(function (l) { dr += Math.max(cents(tidy(l.debit)), 0); cr += Math.max(cents(tidy(l.credit)), 0); });
    var core = window.BooksCore ? window.BooksCore.validateEntry(lines, S.accounts) : { ok: false, errors: ['Validation is unavailable'] };
    errs = errs.concat(core.errors.map(plainError));
    f.lines.forEach(function (l, i) {
      ['debit', 'credit'].forEach(function (k) {
        var t = tidy(l[k]);
        if (t !== '' && !isNum(t)) errs.push('Line ' + (i + 1) + ': ' + k + ' must be a plain number like 1000.10');
      });
    });
    lines.forEach(function (l, i) {
      var a = acctById(l.account_id), p = 'Line ' + (i + 1) + ': ';
      if (hasAsset(a) && l.quantity === null) errs.push(p + 'account ' + a.code + ' ' + a.name + ' requires a ' + a.asset + ' quantity');
      if (l.quantity !== null && (!isNum(l.quantity) || decimals(l.quantity) > 8)) errs.push(p + 'quantity must be a number with at most 8 decimals');
      if (l.tag !== null && l.tag.length > 64) errs.push(p + 'tag can be at most 64 characters');
    });
    var memo = f.memo.trim();
    if (memo.length > 200) errs.push('Memo can be at most 200 characters');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errs.push('Pick a date for the entry');
    var seen = {}; errs = errs.filter(function (e) { if (seen[e]) return false; seen[e] = 1; return true; });
    return { lines: lines, dr: dr, cr: cr, errors: errs, ok: errs.length === 0 };
  }

  function newEntryView() {
    var box = el('div', 'books-view');
    if (!S.manager) { box.appendChild(el('p', 'books-note', POST_ONLY)); return box; }
    if (!S.form) S.form = blankForm();
    var f = S.form, id = S.entityId;
    var form = el('form', 'books-entry'); form.noValidate = true;
    var totals = el('p', 'books-totals'), msgs = el('ul', 'books-msgs'), why = el('p', 'books-why'), btn = el('button', 'hub-btn primary', 'Post entry');
    btn.type = 'submit'; msgs.id = 'books-reasons';
    var status = el('p', 'books-ok'); status.setAttribute('role', 'status');
    var perr = el('p', 'books-err'); perr.setAttribute('role', 'alert');
    status.textContent = S.postMsg; status.hidden = !S.postMsg;
    perr.textContent = S.postErr; perr.hidden = !S.postErr;

    function field(label, node, cls) { var l = el('label', 'hub-field ' + (cls || '')); l.appendChild(el('span', '', label)); l.appendChild(node); return l; }
    function input(type, val, name, on, mode) {
      var i = el('input'); i.type = type; if (mode) i.inputMode = mode; i.value = val; i.name = name; i.autocomplete = 'off';
      i.addEventListener('input', function () { on(i.value); form.classList.add('touched'); refresh(); });
      return i;
    }
    function select(opts, val, name, on, rerender) {
      var s = el('select'); s.name = name;
      opts.forEach(function (o) { var op = el('option', '', o.label); op.value = o.value; s.appendChild(op); });
      s.value = val;
      s.addEventListener('change', function () { on(s.value); if (rerender) drawLines(); refresh(); });
      return s;
    }
    var head = el('div', 'books-entry-head');
    head.appendChild(field('Date', input('date', f.date, 'date', function (v) { f.date = v; })));
    var memoIn = input('text', f.memo, 'memo', function (v) { f.memo = v; }); memoIn.className = 'wide';
    head.appendChild(field('Memo', memoIn, 'grow'));
    head.appendChild(field('Basis', select(BASES.map(function (b) { return { value: b, label: b }; }), f.basis, 'basis', function (v) { f.basis = v; })));
    form.appendChild(head);

    var linesBox = el('div', 'books-lines');
    var acctOpts = [{ value: '', label: 'Select account' }].concat(S.accounts.filter(function (a) { return a.is_active !== false; })
      .sort(function (a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; })
      .map(function (a) { return { value: a.id, label: a.code + ' ' + a.name }; }));
    var memOpts = [{ value: '', label: 'Select member' }].concat((S.members || []).map(function (m) { return { value: m.id, label: m.name }; }));
    function drawLines() {
      clear(linesBox);
      f.lines.forEach(function (l, i) {
        var a = acctById(l.account_id), row = el('div', 'books-line');
        row.appendChild(el('span', 'books-lineno', String(i + 1)));
        row.appendChild(field('Account', select(acctOpts, l.account_id, 'account', function (v) { l.account_id = v; }, true), 'acct'));
        row.appendChild(field('Debit', input('text', l.debit, 'debit', function (v) { l.debit = v; }, 'decimal')));
        row.appendChild(field('Credit', input('text', l.credit, 'credit', function (v) { l.credit = v; }, 'decimal')));
        if (needsMember(a)) row.appendChild(field('Member', select(memOpts, l.member_id, 'member', function (v) { l.member_id = v; })));
        if (hasAsset(a)) row.appendChild(field('Quantity (' + a.asset + ')', input('text', l.quantity, 'quantity', function (v) { l.quantity = v; })));
        row.appendChild(field('Memo', input('text', l.memo, 'linememo', function (v) { l.memo = v; })));
        row.appendChild(field('Segment', select(SEGMENTS.map(function (x) { return { value: x, label: x }; }), l.segment, 'segment', function (v) { l.segment = v; })));
        row.appendChild(field('Tag', input('text', l.tag, 'tag', function (v) { l.tag = v; })));
        var rm = el('button', 'books-rm hub-btn ghost', 'Remove'); rm.type = 'button'; rm.disabled = f.lines.length <= 2;
        rm.setAttribute('aria-label', 'Remove line ' + (i + 1));
        rm.addEventListener('click', function () { if (f.lines.length > 2) { f.lines.splice(i, 1); drawLines(); refresh(); } });
        row.appendChild(rm);
        linesBox.appendChild(row);
      });
    }
    form.appendChild(linesBox);
    var add = el('button', 'hub-btn', 'Add line'); add.type = 'button';
    add.addEventListener('click', function () { f.lines.push(blankLine()); drawLines(); refresh(); });
    form.appendChild(add);
    form.appendChild(totals); form.appendChild(why); form.appendChild(msgs);

    var last = null;
    function refresh() {
      last = analyse(f);
      totals.className = 'books-totals ' + (last.dr === last.cr && last.dr > 0 ? 'bal' : (last.dr || last.cr) ? 'off' : '');
      totals.textContent = 'Debits ' + money(last.dr) + ' · Credits ' + money(last.cr) + ' · Difference ' + money(Math.abs(last.dr - last.cr));
      clear(msgs);
      last.errors.forEach(function (m) { msgs.appendChild(el('li', '', m)); });
      why.hidden = msgs.hidden = last.ok;
      why.textContent = last.errors.length === 1 ? '1 thing to fix before this can post' : last.errors.length + ' things to fix before this can post';
      // Post stays clickable: a click on an incomplete entry shows what is missing instead of doing nothing
      btn.disabled = S.posting;
      btn.setAttribute('aria-describedby', 'books-reasons');
      btn.classList.toggle('blocked', !last.ok);
    }
    form.appendChild(btn); form.appendChild(status); form.appendChild(perr);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (S.posting) return;
      form.classList.add('touched');
      refresh();
      if (!last.ok) { if (why.scrollIntoView) why.scrollIntoView({ block: 'nearest' }); return; }
      var c = client(); if (!c) return;
      S.posting = true; S.postMsg = ''; S.postErr = ''; btn.disabled = true; status.hidden = true; perr.hidden = true;
      var args = { entity: id, entry_date: f.date, memo: f.memo.trim() || null, lines: last.lines, source: 'manual', basis: f.basis };
      Promise.resolve(c.rpc('post_entry', args)).then(function (r) {
        if (r && r.error) throw r.error;
        if (!r || !r.data) throw new Error('The server did not confirm the entry');
        S.posting = false;
        if (id !== S.entityId) return;
        S.postMsg = 'Posted entry ' + String(r && r.data || '').slice(0, 8) + '.';
        S.newOpen = false;
        S.form = blankForm(f.date);
        S.jview = { entityId: S.entityId, node: journalView() };  // re-runs the journal query now
        S.sview = null; S.tview = null;  // statements and the stress test are rebuilt (and refetched) next time they are opened
        render();
      }).catch(function (e) {
        S.posting = false;
        if (id !== S.entityId) return;
        S.postErr = serverError(e); perr.textContent = S.postErr; perr.hidden = false; refresh();
      });
    });
    if (S.membersErr) { var me = el('p', 'books-err', S.membersErr); box.appendChild(me); }
    drawLines(); refresh();
    box.appendChild(form);
    return box;
  }

  var renderedKey = null;
  function render() {
    if (!root || !active) return;
    renderedKey = null;
    clear(root);
    var en = entity();
    root.appendChild(HubUI.pageHeader({ title: 'Books', sub: en ? 'Journal, statements and accounts for ' + entityLabel(en) + '.' : 'Journal, statements and accounts.' }));
    if (S.loading) { root.appendChild(HubUI.skeleton({ rows: 5 })); return; }
    if (S.err) { root.appendChild(HubUI.errorState({ message: S.err, onRetry: function () { loadAll(); } })); root.appendChild(foot()); return; }
    if (!S.entities.length) {
      root.appendChild(el('p', 'books-note', 'You’re not part of any entity yet. Ask an admin to add you to one, and its books will appear here.'));
      if (S.admin) root.appendChild(createForm());
      root.appendChild(foot());
      return;
    }
    var tab = curTab();
    var head = el('div', 'books-head');
    head.appendChild(HubUI.dropdown({ label: 'Entity', value: S.entityId,
      options: S.entities.map(function (e) { return { value: e.id, label: entityLabel(e) }; }), onChange: selectEntity }));
    if (S.admin) {
      var ne = el('button', 'hub-btn ghost books-newent', S.entOpen ? 'Cancel' : 'New practice entity'); ne.type = 'button';
      ne.setAttribute('aria-expanded', S.entOpen ? 'true' : 'false');
      ne.addEventListener('click', function () { S.entOpen = !S.entOpen; S.createErr = ''; render(); });
      head.appendChild(ne);
    }
    root.appendChild(head);
    if (S.admin && S.entOpen) { var cp = el('div', 'books-panel'); cp.appendChild(createForm()); root.appendChild(cp); }
    var t = HubUI.tabs({ active: tab, tabs: TABS.filter(function (x) { return !x.off; }).map(function (x) { return { id: x.id, label: x.label }; }),
      onChange: function (id) { if (!isOff(id)) location.hash = '#/books/' + id; } });
    TABS.forEach(function (x) {
      if (!x.off) return;
      var b = t.querySelector('[data-id="' + x.id + '"]');
      if (b) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
    });
    root.appendChild(t);
    if (!S.accountsReady) root.appendChild(HubUI.skeleton({ rows: 6 }));
    else if (tab === 'journal') {
      // keep the built journal view (picker, results, expanded entry) across unrelated re-renders
      if (!S.jview || S.jview.entityId !== S.entityId) S.jview = { entityId: S.entityId, node: journalView() };
      root.appendChild(S.jview.node);
    } else if (tab === 'statements') {
      if (!S.sview || S.sview.entityId !== S.entityId) S.sview = { entityId: S.entityId, node: statementsView() };
      root.appendChild(S.sview.node);
    } else if (tab === 'stress') {
      if (!S.tview || S.tview.entityId !== S.entityId) S.tview = { entityId: S.entityId, node: stressView(), started: false };
      root.appendChild(S.tview.node);
      if (!S.tview.started) { S.tview.started = true; S.tview.node.stressReady.then(function () { if (S.tview && document.body.contains(S.tview.node) && window.initStress) { try { window.initStress(window.COMPASS_DATA || {}); } catch (e) { console.error('stress test', e); } } }); }
    } else root.appendChild(accountsView());
    root.appendChild(foot());
    renderedKey = tab;
  }
  // no tab in the URL: managers land on the Journal (entries are made there), everyone else on Statements
  function curTab() {
    var t = S.tab;
    if (t === 'new') return 'journal';
    if (!t) return S.manager || !S.accountsReady ? 'journal' : 'statements';
    return t;
  }
  function isOff(id) { return TABS.some(function (x) { return x.id === id && x.off; }); }

  /* ---------- hub hooks ---------- */
  function setNav(on) {
    var n = document.getElementById('booksNav');
    if (!n) return;
    if (on) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current');
  }
  function go() { location.hash = '#/books'; }

  function onRoute(section) {
    setNav(section === 'books');
    active = section === 'books';
    if (!active) return;
    var rest = (window.parseRoute ? window.parseRoute(location.hash).rest : '') || '';
    var seg = rest.split('/')[0];
    var tab = seg === 'journal' ? 'journal' : seg === 'new' ? 'new' : seg === 'statements' ? 'statements' : seg === 'stress' ? 'stress' : seg === 'accounts' ? 'accounts' : '';
    if (seg === 'new') S.newOpen = true;  // #/books/new (old links, Home's quick action): the Journal with the form open
    root = root || document.getElementById('booksRoot');
    if (!started) { started = true; S.tab = tab; loadAll(); return; }
    if (tab !== S.tab || renderedKey === null) { S.tab = tab; render(); }
    if (seg === 'new' && S.openPanel && document.body.contains(root)) { try { S.openPanel(true); } catch (e) { /* journal not built yet */ } }
  }

  function init() {
    var nav = document.getElementById('booksNav');
    if (nav) {
      nav.addEventListener('click', go);
      nav.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    }
    window.hubOnSession(function (s) { user = s.user; });
    window.hubOnSignOut(function () {
      user = null; started = false; active = false; renderedKey = null;
      scrubStress();
      S = fresh();
      if (root) clear(root);
      setNav(false);
    });
    window.hubOnRoute(onRoute);
  }
  init();
})();
