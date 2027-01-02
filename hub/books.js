/* BYC Hub: Books section (B1). Chart of accounts and journal per entity, practice-entity creation, the manager's New entry form (B2) and the Stress test tab (stress.js).
   Plain script, no build step. See docs/llc-books.md section 4 and docs/hub.md section 3.
   Uses the hub shell hooks (hubOnSession / hubOnSignOut / hubOnRoute / hubClient) and the HubUI kit.
   C2 adds the Members' equity statement (+ manager-only Capital by member) and the My capital tab.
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
    { id: 'journal', label: 'Journal' }, { id: 'bank', label: 'Bank', mgr: true }, { id: 'broker', label: 'Broker', mgr: true }, { id: 'statements', label: 'Statements' }, { id: 'capital', label: 'My capital' },
    { id: 'accounts', label: 'Accounts' },
    { id: 'treasury', label: 'Treasury' },
    { id: 'marks', label: 'Marks', mgr: true },
    { id: 'lots', label: 'Lots', mgr: true },
    { id: 'stress', label: 'Stress test' },
    { id: 'close', label: 'Close', mgr: true },
    { id: 'activity', label: 'Activity', mgr: true }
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
    'section[data-route="books"] .hub-table tr.drill:focus-visible{outline-color:var(--blue);outline-offset:-2px}',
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
    '@media (max-width:640px){section[data-route="books"] .books-st .st-compare{min-height:44px}}',
    'section[data-route="books"] .books-st .st-compare input{width:18px;height:18px}',
    'section[data-route="books"] .books-st .hub-table td.num{font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-line{background:var(--panel);gap:12px 8px}',
    'section[data-route="books"] .books-lineno::before{content:"Line "}',
    'section[data-route="books"] .books-lineno{font-weight:600;color:var(--muted)}',
    'section[data-route="books"] .books-entry .hub-field input.num,section[data-route="books"] .books-line input[name="debit"],section[data-route="books"] .books-line input[name="credit"]{text-align:right;font-family:var(--mono);font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-totals{display:flex;flex-wrap:wrap;gap:4px 16px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--panel2);font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .books-short{margin:8px 0;font-size:13px;color:var(--red)}',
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
    'section[data-route="books"] .books-meta{display:flex;flex-direction:column;gap:4px;margin:0 0 12px;font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .books-meta p{margin:0;overflow-wrap:anywhere}',
    'section[data-route="books"] .books-links{display:flex;flex-direction:column;align-items:flex-start;gap:8px;margin:0 0 12px}',
    'section[data-route="books"] .books-link{height:auto;min-height:36px;text-align:left;white-space:normal;padding-top:6px;padding-bottom:6px;max-width:100%}',
    'section[data-route="books"] .books-reverse{margin:16px 0 0}',
    'section[data-route="books"] .books-revform{display:flex;flex-direction:column;gap:12px;margin-top:12px;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);max-width:480px}',
    'section[data-route="books"] .books-revform[hidden]{display:none}',
    'section[data-route="books"] .books-revform .hub-field,section[data-route="books"] .books-revform input{width:100%;box-sizing:border-box}',
    'section[data-route="books"] .books-revacts{display:flex;flex-wrap:wrap;gap:8px}',
    'section[data-route="books"] .tr-hero{display:flex;flex-direction:column;gap:2px;margin:0}',
    'section[data-route="books"] .tr-hero span{font-size:12px;color:var(--muted)}',
    'section[data-route="books"] .tr-hero b{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:28px;line-height:1.2;font-weight:700;color:var(--text);letter-spacing:-.01em}',
    'section[data-route="books"] .tr-hero em{font-style:normal;font-size:12px;color:var(--dim)}',
    'section[data-route="books"] .tr-hero em.warn{color:var(--muted)}',
    'section[data-route="books"] .books-view .hub-table td.up{color:var(--green)}',
    'section[data-route="books"] .books-view .hub-table td.dn{color:var(--red)}',
    'section[data-route="books"] .books-view .hub-table tr.tr-total td{font-weight:600;border-top:1px solid var(--line)}',
    'section[data-route="books"] .books-banner{margin:0 0 16px;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--panel2);font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .books-locked{margin:0;font-size:13px;color:var(--red)}',
    'section[data-route="books"] .books-locked[hidden]{display:none}',
    'section[data-route="books"] .cl-wrap{display:flex;flex-direction:column;gap:16px}',
    'section[data-route="books"] .cl-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}',
    'section[data-route="books"] .cl-item{display:flex;gap:12px;align-items:flex-start;padding:12px 16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);font-size:13px}',
    'section[data-route="books"] .cl-mark{flex:0 0 auto;font-weight:700;color:var(--green)}',
    'section[data-route="books"] .cl-item.bad .cl-mark{color:var(--red)}',
    'section[data-route="books"] .cl-text{min-width:0;overflow-wrap:anywhere}',
    'section[data-route="books"] .cl-actions{display:flex;flex-direction:column;gap:8px;align-items:flex-start}',
    'section[data-route="books"] .cl-confirm{display:flex;flex-direction:column;gap:12px;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);max-width:480px}',
    'section[data-route="books"] .cl-confirm[hidden]{display:none}',
    'section[data-route="books"] .cl-wrap .hub-btn{min-height:44px}',
    '@media (max-width:640px){section[data-route="books"] .cl-actions{align-items:stretch}section[data-route="books"] .cl-actions .hub-btn{align-self:stretch}}',
    'section[data-route="books"] .lt-wrap{display:flex;flex-direction:column;gap:16px}',
    'section[data-route="books"] .lt-sec{display:flex;flex-direction:column;gap:8px;min-width:0}',
    'section[data-route="books"] .lt-part{display:flex;flex-direction:column;gap:6px;min-width:0}',
    'section[data-route="books"] .lt-part h4{margin:0;font-size:13px;font-weight:600}',
    'section[data-route="books"] .lt-sec h3{margin:0;font-size:14px;font-weight:600}',
    'section[data-route="books"] .lt-head{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;justify-content:space-between}',
    'section[data-route="books"] .lt-head .hub-export{margin:0}',
    'section[data-route="books"] .lt-sum{display:flex;flex-wrap:wrap;gap:8px 32px}',
    'section[data-route="books"] .lt-sum>div{display:flex;flex-direction:column;gap:2px}',
    'section[data-route="books"] .lt-sum span{font-size:12px;color:var(--muted)}',
    'section[data-route="books"] .lt-sum b{font-family:var(--mono);font-variant-numeric:tabular-nums;font-size:22px;line-height:1.2;font-weight:700;color:var(--text)}',
    'section[data-route="books"] .lt-sum em{font-style:normal;font-size:12px;color:var(--dim)}',
    'section[data-route="books"] .lt-tie{margin:0;font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .act-top{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end}',
    'section[data-route="books"] .act-note{margin:0;font-size:12px;color:var(--dim)}',
    'section[data-route="books"] .act-more{margin:0;font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .books-act .hub-table td{overflow-wrap:anywhere}',
    '@media (max-width:640px){section[data-route="books"] .books-act .hub-table thead{display:none}section[data-route="books"] .books-act .hub-table,section[data-route="books"] .books-act .hub-table tbody,section[data-route="books"] .books-act .hub-table tr,section[data-route="books"] .books-act .hub-table td{display:block;width:auto;min-width:0;box-sizing:border-box}section[data-route="books"] .books-act .hub-table tr{padding:8px 0;border-bottom:1px solid var(--line)}section[data-route="books"] .books-act .hub-table td{padding:2px 10px;border:0}section[data-route="books"] .books-act .hub-table td[data-label]::before{content:attr(data-label) ": ";color:var(--dim);font-size:12px}}',
    'section[data-route="books"] .lt-tie.off{color:var(--red)}',
    'section[data-route="books"] .lt-errs{margin:0;padding:12px 16px;border:1px solid var(--red-deep);border-radius:12px;font-size:13px;color:var(--red);list-style:none;display:flex;flex-direction:column;gap:4px}',
    'section[data-route="books"] .lt-wrap .hub-btn,section[data-route="books"] .lt-wrap select,section[data-route="books"] .lt-wrap .hub-export button{min-height:44px}',
    '@media (max-width:640px){section[data-route="books"] .lt-sum b{font-size:20px}section[data-route="books"] .lt-head .hub-field{flex:1 1 100%}section[data-route="books"] .lt-wrap select{width:100%}}',
    'section[data-route="books"] .mk-wrap{display:flex;flex-direction:column;gap:16px}',
    'section[data-route="books"] .mk-table td.num input{width:140px;text-align:right;font-family:var(--mono);font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .mk-table td small:empty{display:none}section[data-route="books"] .mk-table td small{display:block;margin-top:4px;font-size:11px;color:var(--dim);white-space:normal}',
    'section[data-route="books"] .mk-table td small.mk-note{color:var(--muted)}',
    'section[data-route="books"] .mk-table td small.mk-bad{color:var(--red)}',
    'section[data-route="books"] .mk-memo{max-width:560px}',
    'section[data-route="books"] .mk-memo input{width:100%;box-sizing:border-box}',
    'section[data-route="books"] .mk-actions{display:flex;flex-direction:column;gap:8px;align-items:flex-start}',
    'section[data-route="books"] .mk-ok{color:var(--green);margin:0}',
    '@media (max-width:640px){section[data-route="books"] .mk-table thead{display:none}section[data-route="books"] .mk-table,section[data-route="books"] .mk-table tbody{display:block}section[data-route="books"] .mk-table tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 12px;padding:12px;border-bottom:1px solid var(--line)}section[data-route="books"] .mk-table td{display:flex;flex-direction:column;padding:0;border:0;white-space:normal;min-width:0}section[data-route="books"] .mk-table td::before{content:attr(data-label);font-size:10px;color:var(--muted);font-family:Inter,system-ui,sans-serif}section[data-route="books"] .mk-table td.num{text-align:left}section[data-route="books"] .mk-table td.mk-px{grid-column:1/-1}section[data-route="books"] .mk-table td.num input{width:100%;box-sizing:border-box;text-align:left}section[data-route="books"] .mk-table td.mk-e{display:none}section[data-route="books"] .mk-preview td:first-child{grid-column:1/-1}section[data-route="books"] .mk-actions .hub-btn{align-self:stretch}section[data-route="books"] .mk-actions{align-items:stretch}}',
    '@media (max-width:640px){section[data-route="books"] .tr-hero b{font-size:24px}}',
    'section[data-route="books"] .tr-table th:nth-child(-n+2),section[data-route="books"] .tr-table td:nth-child(-n+2){text-align:left;font-family:inherit}',
    '@media (max-width:640px){section[data-route="books"] .tr-table{font-size:11px}section[data-route="books"] .tr-table th,section[data-route="books"] .tr-table td{padding:8px 4px;min-width:0;white-space:normal;overflow-wrap:anywhere}section[data-route="books"] .tr-table th{font-size:10px;vertical-align:bottom}section[data-route="books"] .tr-table td.num{font-size:11px;white-space:nowrap}section[data-route="books"] .tr-table tr{display:grid;grid-template-columns:repeat(6,minmax(0,1fr))}section[data-route="books"] .tr-table tr>:nth-child(1){grid-column:span 2}section[data-route="books"] .tr-table tr>:nth-child(2){grid-column:span 4}section[data-route="books"] .tr-table tr>:nth-child(n+3):nth-child(-n+5){grid-column:span 2}section[data-route="books"] .tr-table tr>:nth-child(n+6){grid-column:span 3}section[data-route="books"] .tr-table tbody tr>*{border-bottom:0}section[data-route="books"] .tr-table tbody tr{border-bottom:1px solid var(--line)}}',
    '@media (max-width:640px){section[data-route="books"] .books-st .hub-toolbar>.hub-export{margin:0}section[data-route="books"] .books-entry>.hub-btn.primary{align-self:stretch}section[data-route="books"] .books-st .st-hero b{font-size:24px}section[data-route="books"] .books-st .hub-table td:not(.num),section[data-route="books"] .books-view .hub-table td:not(.num){white-space:normal;min-width:84px}section[data-route="books"] .books-view .hub-table td.num,section[data-route="books"] .books-view .hub-table th.num{white-space:nowrap}section[data-route="books"] .books-head .hub-field{flex:1 1 100%}section[data-route="books"] .books-head .hub-field select{width:100%}section[data-route="books"] .books-newbtn{flex:1 1 100%;margin-left:0}section[data-route="books"] .books-acctform .hub-field{flex:1 1 100%}section[data-route="books"] .hub-tabs button{padding-left:10px;padding-right:10px}section[data-route="books"] .books-bar-right{margin-left:0;width:100%}section[data-route="books"] .books-panel{padding:16px}}',
    '@media (max-width:640px){section[data-route="books"] .books-st .hub-table{font-size:11px}section[data-route="books"] .books-st .hub-table th,section[data-route="books"] .books-st .hub-table td{padding:8px 3px}section[data-route="books"] .books-st .hub-table th{font-size:10px}section[data-route="books"] .books-st tr.st-line td:first-child{padding-left:8px;white-space:nowrap}section[data-route="books"] .books-st .hub-table td.num{font-size:11px}section[data-route="books"] .books-st .hub-table th,section[data-route="books"] .books-st .hub-table th.num{white-space:normal;vertical-align:bottom}section[data-route="books"] .books-st .hub-table td:not(.num){min-width:0;overflow-wrap:normal;word-break:normal}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}section[data-route="books"] .books-st .hub-table:has(th:nth-child(6)) tr{grid-template-columns:repeat(4,minmax(0,1fr))}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) tr>:nth-child(-n+2){grid-column:1/-1}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) thead tr>:first-child{display:none}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) tbody tr>:first-child{padding-bottom:0;border-bottom:0;font-size:10px;color:var(--muted)}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) tbody tr>:nth-child(2){padding-top:2px;border-bottom:0}section[data-route="books"] .books-st .hub-table:has(th:nth-child(4)) tr>:first-child:empty{display:none}}',
    'section[data-route="books"] .lt-sec .hub-table td:not(.num){white-space:nowrap;min-width:0}',
    'section[data-route="books"] .bk-wrap{display:flex;flex-direction:column;gap:16px;min-width:0}',
    'section[data-route="books"] .bk-wrap .hub-btn,section[data-route="books"] .bk-wrap select,section[data-route="books"] .bk-wrap input[type="file"]{min-height:44px}',
    'section[data-route="books"] .bk-wrap select{max-width:100%}',
    'section[data-route="books"] .bk-panel{display:flex;flex-direction:column;gap:16px;padding:16px;border:1px solid var(--line);border-radius:12px;background:var(--panel);min-width:0}',
    'section[data-route="books"] .bk-map{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}',
    'section[data-route="books"] .bk-wrap .hub-table td:first-child{white-space:nowrap}',
    'section[data-route="books"] .bk-wrap .hub-table th:nth-child(2),section[data-route="books"] .bk-wrap .hub-table td:nth-child(2){text-align:left}',
    'section[data-route="books"] .bk-wrap .bk-panel>.hub-btn{align-self:flex-start}',
    'section[data-route="books"] .bk-wrap .bk-flip{display:flex;flex-direction:row;justify-content:flex-start;text-align:left;align-items:center;gap:8px;min-height:44px;font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .bk-flip input{width:20px;height:20px}',
    'section[data-route="books"] .bk-errs{margin:0;padding:12px 16px;border:1px solid var(--red-deep);border-radius:12px;font-size:13px;color:var(--red);list-style:none;display:flex;flex-direction:column;gap:4px}',
    'section[data-route="books"] .bk-go{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}',
    'section[data-route="books"] .bk-ok{margin:0;font-size:13px;color:var(--green)}',
    'section[data-route="books"] .bk-row h3{margin:0;font-size:15px}',
    'section[data-route="books"] .bk-meta,section[data-route="books"] .bk-entry{margin:0;font-size:13px;color:var(--muted);overflow-wrap:anywhere}',
    'section[data-route="books"] .bk-acts{display:flex;flex-wrap:wrap;gap:8px}',
    'section[data-route="books"] .bk-cands .hub-btn{white-space:nowrap}',
    'section[data-route="books"] .bk-cands td:nth-child(3){white-space:nowrap}',
    'section[data-route="books"] .bk-ask{display:flex;flex-direction:column;gap:8px}',
    'section[data-route="books"] .bk-ask p{margin:0;font-size:13px}',
    'section[data-route="books"] .bk-cands{display:flex;flex-direction:column;gap:8px;min-width:0}',
    'section[data-route="books"] .bk-from{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:0 0 12px;font-size:13px}',
    'section[data-route="books"] .bk-from .hub-btn{min-height:44px}',
    'section[data-route="books"] .bk-rc h3,section[data-route="books"] .bk-rc h4{margin:0;font-size:15px}',
    'section[data-route="books"] .bk-rc h4{font-size:13px;color:var(--muted)}',
    'section[data-route="books"] .bk-rc-out{display:flex;flex-direction:column;gap:12px;min-width:0}',
    'section[data-route="books"] .bk-rc-l1,section[data-route="books"] .bk-rc-l2{display:flex;flex-direction:column;gap:8px;min-width:0}',
    '@media (max-width:640px){section[data-route="books"] .bk-rc thead{display:none}section[data-route="books"] .bk-rc tbody tr{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 8px;align-items:center}section[data-route="books"] .bk-rc tbody td{border:0;padding:4px 0}section[data-route="books"] .bk-rc tbody td:last-child{grid-column:1/-1}section[data-route="books"] .bk-rc tbody tr{border-bottom:1px solid var(--line);padding:8px 12px}}',
    'section[data-route="books"] .bk-rc-in{display:flex;flex-wrap:wrap;gap:12px}',
    'section[data-route="books"] .bk-rc-in .hub-field{flex:1 1 200px;min-width:0}',
    'section[data-route="books"] .bk-rc input{min-height:44px;max-width:100%}',
    'section[data-route="books"] .bk-stmt{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}',
    'section[data-route="books"] .bk-side{display:flex;flex-direction:column;gap:4px;min-width:0}',
    'section[data-route="books"] .bk-ln{display:flex;justify-content:space-between;gap:12px;font-size:13px}',
    'section[data-route="books"] .bk-ln.tot{font-weight:600;border-top:1px solid var(--line);padding-top:4px}',
    'section[data-route="books"] .bk-ln span:last-child{white-space:nowrap;font-variant-numeric:tabular-nums}',
    'section[data-route="books"] .bk-diff{margin:0;font-size:15px;font-weight:600}',
    'section[data-route="books"] .bk-diff.ok{color:var(--green)}',
    'section[data-route="books"] .bk-diff.bad{color:var(--red)}',
    'section[data-route="books"] .bk-rc .hub-table td:last-child{white-space:nowrap}',
    'section[data-route="books"] .bk-wrap .hub-table tr.drill{cursor:pointer}',
    'section[data-route="books"] .bk-wrap .hub-table td.bk-desc{white-space:normal;min-width:160px;overflow-wrap:anywhere}',
    '@media (max-width:640px){section[data-route="books"] .bk-wrap .hub-table th,section[data-route="books"] .bk-wrap .hub-table td{padding-left:6px;padding-right:6px;font-size:12px}section[data-route="books"] .bk-wrap .hub-table td.bk-desc{min-width:0}section[data-route="books"] .bk-wrap .hub-table td:first-child{font-size:11px}}'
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
      period: null, sp: null, sview: null, sseq: EPOCH, form: null, bankLink: null, members: null, membersErr: '', posting: false, postMsg: '', postErr: '', seq: (EPOCH += 1000000), jseq: EPOCH, createErr: '', creating: false, createName: '', jview: null, tview: null, trview: null, mview: null, lview: null, bview: null, brview: null, cview: null, closes: null, cp: null, capview: null, cseq: EPOCH, stressFilled: false, detailId: null };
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
    S.jview = null; S.detailId = null; S.sview = null; S.tview = null; S.trview = null; S.mview = null; S.lview = null; S.bview = null; S.brview = null; S.cview = null; S.aview = null; S.refreshActivity = null; S.capview = null; S.cp = null; S.closes = null; S.refreshClose = null; S.sp = null; S.form = null; S.bankLink = null; S.posting = false; S.openPanel = null; S.refreshPanel = null; S.members = null; S.membersErr = ''; S.postMsg = ''; S.postErr = ''; S.manager = false; S.accounts = []; S.accountsErr = ''; S.accountsReady = false; S.typeFilter = 'all';
    S.jseq++; S.sseq++; S.cseq++;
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
      loadCloses(id, my);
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
      S.period = { spec: { from: r.from, to: r.to }, from: r.from, to: r.to }; S.detailId = null; load();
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

    var SEL_LINES = 'journal_lines(line_no,account_id,debit,credit,asset,quantity,segment,tag,memo)';
    var SEL = 'id,entry_date,memo,source,basis,reverses_entry_id,posted_by,posted_at,' + SEL_LINES;
    var revMap = {};  // original entry id -> { id, entry_date, memo } of its reversal
    var known = {};   // entry id -> { id, entry_date, memo } for entries seen so far (list, links)

    function toRow(je) {
      var sum = 0;
      (je.journal_lines || []).forEach(function (l) { sum += cents(l.debit); });
      return { id: je.id, entry_date: je.entry_date, memo: je.memo, source: je.source, basis: je.basis,
        reverses_entry_id: je.reverses_entry_id || null, posted_by: je.posted_by || null, posted_at: je.posted_at || null,
        debitCents: sum, debits: sum / 100, lines: je.journal_lines || [] };
    }
    function reversedBy(id) { return revMap[id] || null; }

    function load() {
      var my = ++S.jseq, p = S.period, c = client();
      clear(results); results.appendChild(HubUI.skeleton({ rows: 4 }));
      Promise.resolve(c.from('journal_entries').select(SEL)
        .eq('entity_id', id).gte('entry_date', p.from).lte('entry_date', p.to)).then(function (r) {
        if (my !== S.jseq) return;
        if (r.error) throw r.error;
        var data = r.data || [], ids = data.map(function (je) { return je.id; });
        if (!ids.length) return { data: data, rev: [] };
        // the reversal may be dated outside the chosen period, so ask for it by the ids shown
        var chunks = [];
        for (var k = 0; k < ids.length; k += 50) chunks.push(ids.slice(k, k + 50));  // keep the request URL short
        return Promise.all(chunks.map(function (ch) {
          return Promise.resolve(c.from('journal_entries').select('id,entry_date,memo,reverses_entry_id').in('reverses_entry_id', ch));
        })).then(function (rrs) {
          var rev = [];
          rrs.forEach(function (rr) { if (rr.error) throw rr.error; rev = rev.concat(rr.data || []); });
          return { data: data, rev: rev };
        });
      }).then(function (o) {
        if (!o || my !== S.jseq) return;
        revMap = {};
        o.rev.forEach(function (x) { revMap[x.reverses_entry_id] = { id: x.id, entry_date: x.entry_date, memo: x.memo }; known[x.id] = revMap[x.id]; });
        show(o.data, '');
      }).catch(function (err) { if (my === S.jseq) show([], msg(err)); });
    }

    function who(uid) {
      if (!uid) return 'unknown';
      var m = (S.members || []).filter(function (x) { return x.id === uid; })[0];
      if (m && m.name) return m.name;
      return user && user.id === uid ? 'you' : String(uid).slice(0, 8);
    }
    function stamp(iso) {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
    function label(x) { return x.entry_date + ' ' + (x.memo || ''); }

    function show(data, error) {
      var p = S.period;
      var rows = data.map(toRow);
      rows.forEach(function (r) { known[r.id] = { id: r.id, entry_date: r.entry_date, memo: r.memo }; r.reversedById = reversedBy(r.id) ? reversedBy(r.id).id : ''; });
      var byId = {}; S.accounts.forEach(function (a) { byId[a.id] = a; });
      clear(results);
      var cols = [{ key: 'entry_date', label: 'Date' }, { key: 'memo', label: 'Memo' },
        { key: 'source', label: 'Source', format: function (v, r) { return r.reversedById ? v + ' · reversed' : v; } },
        { key: 'basis', label: 'Basis' }, { key: 'debitCents', label: 'Debits', align: 'right', format: function (v) { return money(v); } }];
      var csvCols = [{ key: 'entry_date', label: 'Date' }, { key: 'memo', label: 'Memo' }, { key: 'source', label: 'Source' },
        { key: 'basis', label: 'Basis' }, { key: 'debits', label: 'Debits' }, { key: 'reversedById', label: 'Reversed by' }];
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

      var dseq = 0;
      function openDetail(row) {
        var my = ++dseq;
        S.detailId = row.id;
        clear(detail);
        var hint = results.querySelector('.books-hint'); if (hint) hint.hidden = true;
        detail.appendChild(el('h3', '', label(row)));
        var meta = el('div', 'books-meta');
        function kv(k, v) { meta.appendChild(el('p', '', k + (v === null ? '' : ': ' + v))); }
        kv('Source', row.source || ''); kv('Basis', row.basis || '');
        var when = row.posted_at ? stamp(row.posted_at) : '';
        meta.appendChild(el('p', '', 'Posted by ' + who(row.posted_by) + (when ? ' on ' + when : '')));
        detail.appendChild(meta);

        var links = el('div', 'books-links');
        function link(prefix, x) {
          var b = el('button', 'hub-btn ghost books-link', prefix + ': ' + label(x)); b.type = 'button';
          b.addEventListener('click', function () { openById(x.id); });
          return b;
        }
        if (row.reverses_entry_id) {
          var ro = known[row.reverses_entry_id];
          if (ro) links.appendChild(link('Reverses', ro));
          else {
            var ph = el('p', 'books-hint', 'Reverses: loading…'); links.appendChild(ph);
            Promise.resolve(client().from('journal_entries').select('id,entry_date,memo').eq('id', row.reverses_entry_id)).then(function (r) {
              var x = r && r.data && r.data[0];
              if (my !== dseq || !x) { if (my === dseq) ph.textContent = 'Reverses: entry ' + String(row.reverses_entry_id).slice(0, 8); return; }
              known[x.id] = x; links.replaceChild(link('Reverses', x), ph);
            }).catch(function () { if (my === dseq) ph.textContent = 'Reverses: entry ' + String(row.reverses_entry_id).slice(0, 8); });
          }
        }
        var rv = reversedBy(row.id);
        if (rv) links.appendChild(link('Reversed by', rv));
        if (links.firstChild) detail.appendChild(links);

        var lcols = [{ key: 'line_no', label: 'Line' },
          { key: 'account', label: 'Account', format: function (v, l) {
            var a = byId[l.account_id]; return a ? a.code + ' ' + a.name : l.account_id; } },
          { key: 'debit', label: 'Debit', align: 'right', format: lineMoney },
          { key: 'credit', label: 'Credit', align: 'right', format: lineMoney },
          { key: 'asset', label: 'Asset' }, { key: 'quantity', label: 'Quantity', align: 'right' },
          { key: 'segment', label: 'Segment' }, { key: 'tag', label: 'Tag' }, { key: 'memo', label: 'Memo' }];
        detail.appendChild(HubUI.table({ columns: lcols, rows: row.lines, sortKey: 'line_no', sortDir: 'asc' }));
        detail.appendChild(reverseSection(row, rv));
      }

      // open an entry that is not in the current list (a link target): load it with its lines and its reversal
      function openById(eid) {
        for (var i = 0; i < rows.length; i++) if (rows[i].id === eid) { openDetail(rows[i]); detail.scrollIntoView && detail.scrollIntoView({ block: 'nearest' }); return; }
        var c = client(), my = ++dseq;
        Promise.all([
          Promise.resolve(c.from('journal_entries').select(SEL).eq('id', eid)),
          Promise.resolve(c.from('journal_entries').select('id,entry_date,memo,reverses_entry_id').in('reverses_entry_id', [eid]))
        ]).then(function (rs) {
          if (my !== dseq) return;
          if (rs[0].error) throw rs[0].error;
          if (rs[1].error) throw rs[1].error;
          var je = rs[0].data && rs[0].data[0]; if (!je) throw new Error('Entry not found');
          (rs[1].data || []).forEach(function (x) { revMap[x.reverses_entry_id] = { id: x.id, entry_date: x.entry_date, memo: x.memo }; known[x.id] = revMap[x.id]; });
          var r = toRow(je); known[r.id] = { id: r.id, entry_date: r.entry_date, memo: r.memo };
          dseq = my - 1; openDetail(r);
        }).catch(function (err) { if (my === dseq) { clear(detail); detail.appendChild(el('p', 'books-err', 'Could not load that entry: ' + msg(err))); } });
      }

      function reverseSection(row, rv) {
        var sec = el('div', 'books-reverse');
        if (row.source === 'reversal') { sec.appendChild(el('p', 'books-hint books-revnote', 'Reversals can’t be reversed.')); return sec; }
        if (rv) { sec.appendChild(el('p', 'books-hint books-revnote', 'This entry was reversed on ' + rv.entry_date + '.')); return sec; }
        var btn = el('button', 'hub-btn books-revbtn', 'Reverse entry'); btn.type = 'button';
        btn.setAttribute('aria-expanded', 'false');
        sec.appendChild(btn);
        var form = el('form', 'books-revform'); form.hidden = true; form.noValidate = true;
        var fd = el('label', 'hub-field', 'Date'), dIn = el('input'); dIn.type = 'date'; dIn.name = 'rdate'; dIn.value = today(); dIn.max = today(); fd.appendChild(dIn);
        var fm = el('label', 'hub-field', 'Memo (optional)'), mIn = el('input'); mIn.type = 'text'; mIn.name = 'rmemo'; mIn.maxLength = 200; mIn.placeholder = 'Reversal of ' + (row.memo || ''); fm.appendChild(mIn);
        var note = el('p', 'books-hint', 'This posts a mirror entry (debits and credits swapped). The original stays in the books.');
        var go = el('button', 'hub-btn primary', 'Post reversal'); go.type = 'submit';
        var cancel = el('button', 'hub-btn ghost', 'Cancel'); cancel.type = 'button';
        var err = el('p', 'books-err'); err.setAttribute('role', 'alert'); err.hidden = true;
        var acts = el('div', 'books-revacts'); acts.appendChild(go); acts.appendChild(cancel);
        [fd, fm, note, acts, err].forEach(function (n) { form.appendChild(n); });
        sec.appendChild(form);
        btn.addEventListener('click', function () { form.hidden = !form.hidden; btn.setAttribute('aria-expanded', form.hidden ? 'false' : 'true'); if (!form.hidden) dIn.focus(); });
        cancel.addEventListener('click', function () { form.hidden = true; err.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.focus(); });
        var busy = false;
        form.addEventListener('submit', function (ev) {
          ev.preventDefault();
          if (busy) return;
          var d = dIn.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { err.textContent = 'Pick the date for the reversal.'; err.hidden = false; return; }
          if (d > today()) { err.textContent = 'The reversal date can’t be after today.'; err.hidden = false; return; }
          var c = client(); if (!c) return;
          busy = true; go.disabled = true; err.hidden = true;
          Promise.resolve(c.rpc('reverse_entry', { entry: row.id, entry_date: d, memo: mIn.value.trim() })).then(function (r) {
            if (r && r.error) throw r.error;
            if (!r || !r.data) throw new Error('The server did not confirm the reversal');
            busy = false;
            if (id !== S.entityId) return;
            S.postMsg = 'Reversed. New entry ' + String(r.data).slice(0, 8) + '.';
            S.detailId = row.id;
            S.jview = { entityId: S.entityId, node: journalView() };
            S.sview = null; S.tview = null; S.trview = null; S.mview = null; S.lview = null;
            render();
          }).catch(function (er) {
            busy = false; go.disabled = false;
            err.textContent = msg(er); err.hidden = false;
          });
        });
        return sec;
      }

      results.appendChild(HubUI.table({ columns: cols, rows: rows, sortKey: 'entry_date', sortDir: 'desc', error: error || null,
        empty: 'Nothing here yet.', emptyHint: 'No entries dated ' + p.from + ' to ' + p.to + '. Pick another period or post one.',
        emptyAction: S.manager ? { label: 'New entry', onClick: function () { openPanel(true); } } : null,
        onRowClick: openDetail }));
      if (rows.length) results.appendChild(el('p', 'books-hint', 'Select an entry to see its lines.'));
      results.appendChild(detail);
      if (S.detailId) {
        var found = false;
        for (var i = 0; i < rows.length; i++) if (rows[i].id === S.detailId) { openDetail(rows[i]); found = true; break; }
        if (!found && !error) openById(S.detailId);  // opened through a link from outside this period
      }
    }
    load();
    return box;
  }


  /* ---------- Statements (C1): trial balance, balance sheet, operations. All math is BooksCore; this only lays it out. ---------- */
  var ST_TABS = [{ id: 'tb', label: 'Trial balance' }, { id: 'bs', label: 'Balance sheet' }, { id: 'ops', label: 'Operations' }, { id: 'eq', label: 'Members\' equity' }, { id: 'cf', label: 'Cash flows', mgr: true }, { id: 'tax', label: 'Tax basis', mgr: true }];
  var ST_NAMES = { tb: 'Trial balance', bs: 'Balance sheet', ops: 'Statement of operations', eq: 'Statement of changes in members\' equity', cf: 'Statement of cash flows', tax: 'Tax-basis trial balance' };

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

  function eqModel(cur, pri, to, pto) {
    var e = BooksCore.membersEquity(null, cur), pe = pri ? BooksCore.membersEquity(null, pri) : null, cmp = !!pe, warns = [];
    function P(k) { return pe ? pe[k] : null; }
    var items = [{ kind: 'line', z: true, label: 'Opening members\' equity', cur: e.opening, pri: P('opening') },
      { kind: 'line', label: 'Contributions', cur: e.contributions, pri: P('contributions') },
      { kind: 'line', label: 'Distributions', cur: e.distributions, pri: P('distributions') },
      { kind: 'line', label: 'Net income (loss)', cur: e.netIncome, pri: P('netIncome') }];
    if (!allZero(e.other, pe ? pe.other : 0)) items.push({ kind: 'line', label: 'Other changes', cur: e.other, pri: P('other') });
    items.push({ kind: 'grand', label: 'Ending members\' equity', cur: e.ending, pri: P('ending') });
    var bs = BooksCore.balanceSheet(cur, to).equity.total;
    if (cents(e.ending) !== cents(bs)) warns.push('Does not agree to the balance sheet by ' + money(Math.abs(cents(e.ending) - cents(bs))));
    if (pe && pto) {
      var pbs = BooksCore.balanceSheet(pri, pto).equity.total;
      if (cents(pe.ending) !== cents(pbs)) warns.push('Does not agree to the balance sheet by ' + money(Math.abs(cents(pe.ending) - cents(pbs))) + ' (prior period)');
    }
    return { rows: items, warns: warns, empty: !(cur || []).length && !(pri || []).length, cmp: cmp };
  }

  // C3: cash flows (direct method). cf / pf are BooksCore.cashFlows results in cents; the table works in dollars.
  var CF_SECS = [['operating', 'Operating activities', 'Net cash from operating activities'], ['investing', 'Investing activities', 'Net cash from investing activities'],
    ['financing', 'Financing activities', 'Net cash from financing activities']];
  function cfModel(cf, pf) {
    var cmp = !!pf, items = [], any = false;
    function D(x) { return x / 100; }
    CF_SECS.forEach(function (sec) {
      var cl = cf[sec[0]].map(function (r) { return { code: r.code, name: r.name, amount: D(r.cents) }; });
      var pl = pf ? pf[sec[0]].map(function (r) { return { code: r.code, name: r.name, amount: D(r.cents) }; }) : null;
      var ls = mergeLines(cl, pl, cmp).sort(function (a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; });
      items.push({ kind: 'head', label: sec[1] });
      pushLines(items, ls);
      items.push({ kind: 'total', label: sec[2], cur: D(cf[sec[0] + 'Cents']), pri: pf ? D(pf[sec[0] + 'Cents']) : null });
      if (cl.length) any = true;
    });
    items.push({ kind: 'total', label: 'Net change in cash', cur: D(cf.netCents), pri: pf ? D(pf.netCents) : null });
    items.push({ kind: 'line', z: true, label: 'Cash at beginning of period', cur: D(cf.openingCents), pri: pf ? D(pf.openingCents) : null });
    items.push({ kind: 'grand', label: 'Cash at end of period', cur: D(cf.closingCents), pri: pf ? D(pf.closingCents) : null });
    return { rows: items, warns: cf.errors.slice(), empty: false, noMoves: !any, cmp: cmp };
  }

  // a statement keeps its order: drop the kit's click-to-sort
  function noSort(tbl) {
    [].forEach.call(tbl.querySelectorAll('th'), function (th) { var n = th.cloneNode(true); n.tabIndex = -1; n.removeAttribute('aria-sort'); th.parentNode.replaceChild(n, th); });
  }

  function mcSection(mc, err, e, r) {
    var sec = el('div', 'st-mc');
    sec.appendChild(el('h4', '', 'Capital by member'));
    if (err) { var p = el('p', 'books-err', err); p.setAttribute('role', 'alert'); sec.appendChild(p); return sec; }
    var keys = ['opening', 'contributions', 'distributions', 'allocations', 'closing'];
    var labels = { opening: 'Opening', contributions: 'Contributions', distributions: 'Distributions', allocations: 'Allocations', closing: 'Closing' };
    var tot = BooksCore.memberCapitalTotals(mc);
    var trows = mc.map(function (m) { var o = { name: m.display_name || '', kind: 'line' }; keys.forEach(function (k) { o[k] = m[k]; }); return o; });
    var cols = [{ key: 'name', label: 'Member' }];
    keys.forEach(function (k) { cols.push({ key: k, label: labels[k], align: 'right', format: function (v, row) { return amtText(v, row.kind === 'total'); } }); });
    var all = trows.slice();
    if (mc.length) { var t = { name: 'Total', kind: 'total' }; keys.forEach(function (k) { t[k] = tot[k]; }); all.push(t); }
    var csvCols = [{ key: 'name', label: 'Member' }].concat(keys.map(function (k) { return { key: k, label: labels[k] }; }));
    var csvRows = trows.map(function (o) { var x = { name: o.name }; keys.forEach(function (k) { x[k] = plain(o[k]); }); return x; });
    var xb = HubUI.exportBar({ columns: csvCols, filename: 'capital-by-member-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv', rows: function () { return csvRows; } });
    if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }
    var mtb = el('div', 'hub-toolbar'); mtb.appendChild(xb); sec.appendChild(mtb);
    var tbl = HubUI.table({ columns: cols, rows: all, sortKey: null, error: null, empty: 'No members yet.', emptyHint: 'Members appear here once they are added to this entity.' });
    noSort(tbl);
    var trs = tbl.querySelectorAll('tbody tr');
    if (trs.length === all.length) [].forEach.call(trs, function (tr, i) {
      tr.className = 'st-' + all[i].kind;
      [].forEach.call(tr.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
    });
    sec.appendChild(tbl);
    return sec;
  }

  function findItem(items, label) { for (var i = 0; i < items.length; i++) if (items[i].label === label) return items[i]; return null; }

  var CF_SEL = 'id,entry_date,basis,source,journal_lines(account_id,debit,credit)';
  // Empty-state copy for a statement table: no chart of accounts vs. nothing posted in the period.
  function stEmpty() {
    if (!(S.accounts || []).length) return { empty: 'No accounts yet.', emptyHint: 'Add accounts on the Accounts tab, then post an entry.' };
    return { empty: 'Nothing posted for this period.', emptyHint: 'Pick another period or post an entry.' };
  }

  function statementsView() {
    var box = el('div', 'books-view books-st'), id = S.entityId;
    var st = S.sp = S.sp || { spec: thisMonth(), inner: 'tb', compare: true };
    var data = null, loading = true, error = '', je = null;  // data.mc / data.mcErr: manager-only member_capital; je: journal entries for cash flows (managers)
    var ctl = el('div', 'books-bar st-ctl'), results = el('div', 'st-results');
    var cmpLabel = el('label', 'hub-field st-compare'), cmpBox = el('input');
    cmpBox.type = 'checkbox'; cmpBox.name = 'compare'; cmpBox.checked = st.compare;
    cmpLabel.appendChild(el('span', '', 'Compare to prior period')); cmpLabel.appendChild(cmpBox);
    function hasPrior() { try { HubUI.priorPeriod(st.spec); return true; } catch (e) { return false; } }
    function syncCmp() { cmpLabel.hidden = !hasPrior() || st.inner === 'tax'; }

    ctl.appendChild(HubUI.periodPicker({ value: st.spec, onChange: function (r) { st.spec = specFromRange(r); syncCmp(); load(); } }));
    ctl.appendChild(cmpLabel);
    cmpBox.addEventListener('change', function () { st.compare = cmpBox.checked; load(); });
    box.appendChild(ctl);
    if (!S.manager && (st.inner === 'cf' || st.inner === 'tax')) st.inner = 'tb';
    box.appendChild(HubUI.tabs({ active: st.inner, tabs: ST_TABS.filter(function (x) { return !x.mgr || S.manager; }),
      onChange: function (t) { st.inner = t; syncCmp(); if ((t === 'cf' || t === 'tax') && !je) load(); else draw(); } }));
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
      // member_capital is for managers only: other members never trigger the call
      var mcP = !S.manager ? Promise.resolve({ rows: null, err: '' }) :
        Promise.resolve(c.rpc('member_capital', { entity: id, from_date: r.from, to_date: r.to })).then(function (res) {
          if (res && res.error) throw res.error;
          return { rows: (res && res.data) || [], err: '' };
        }).catch(function (e) { return { rows: null, err: msg(e) }; });
      // journal entries (managers only, cash flows tab only): paged, since the server caps a response at about 1000 rows
      var jeP = !(S.manager && (st.inner === 'cf' || st.inner === 'tax')) || je ? Promise.resolve(je) : (function page(from, acc) {
        return Promise.resolve(c.from('journal_entries').select(CF_SEL).eq('entity_id', id).order('id', { ascending: true }).range(from, from + 999)).then(function (x) {
          if (!x || x.error || !Array.isArray(x.data)) throw (x && x.error) || new Error('The server returned no data');
          acc = acc.concat(x.data);
          return x.data.length < 1000 ? acc : page(from + 1000, acc);
        });
      })(0, []);
      Promise.all([fetchRows(r), pr ? fetchRows(pr) : Promise.resolve(null), mcP, jeP]).then(function (res) {
        if (my !== S.sseq) return;
        je = res[3];
        data = { cur: res[0], pri: res[1], range: r, prior: pr, mc: res[2].rows, mcErr: res[2].err }; loading = false; draw();
      }).catch(function (e) {
        if (my !== S.sseq) return;
        data = null; loading = false; error = msg(e); draw();
      });
    }

    // T3a: tax-basis trial balance and book-to-tax reconciliation (managers). No prior column: the compare toggle is hidden.
    function drawTax(e, r) {
      var ready = !!(data && je) && !loading && !error, tx = ready ? BooksCore.taxBasis(je, S.accounts, r.from, r.to) : null, nm = slug(e && e.name);
      function neg(tbl) {
        noSort(tbl);
        [].forEach.call(tbl.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
      }
      function bar(cols, fname, rows) {
        var xb = HubUI.exportBar({ columns: cols, filename: fname, rows: function () { return rows; } });
        if (!rows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }
        var tb = el('div', 'hub-toolbar'); tb.appendChild(xb); results.appendChild(tb);
      }
      var D = function (x) { return x / 100; };
      if (tx) {
        var hero = el('div', 'st-hero'); hero.appendChild(el('span', '', 'Taxable income (tax basis)'));
        var hb = el('b', '', amtText(D(tx.taxIncomeCents), true)); if (tx.taxIncomeCents < 0) hb.className = 'neg'; hero.appendChild(hb);
        results.appendChild(hero);
        tx.errors.forEach(function (w) { var p = el('p', 'books-err', w); p.setAttribute('role', 'alert'); results.appendChild(p); });
        if (!tx.balanced) { var np = el('p', 'books-err', 'Tax-basis trial balance does not balance'); np.setAttribute('role', 'alert'); results.appendChild(np); }
      }
      // table 1: tax-basis trial balance
      var rows1 = tx ? tx.tb.map(function (x) { return { kind: 'line', label: x.code ? x.code + ' ' + x.name : x.name, debit: D(x.debitCents), credit: D(x.creditCents) }; }) : [];
      if (tx) rows1.push({ kind: 'total', label: 'Total', debit: D(tx.totalDebitCents), credit: D(tx.totalCreditCents) });
      var dr = function (v, row) { return row.kind === 'total' ? amtText(v, true) : (cents(v) === 0 ? '' : amtText(v)); };
      var c1 = [{ key: 'label', label: 'Account' }, { key: 'debit', label: 'Debit', align: 'right', format: dr }, { key: 'credit', label: 'Credit', align: 'right', format: dr }];
      var csv1 = rows1.map(function (x) { return { label: x.label, debit: x.kind === 'total' || cents(x.debit) ? plain(x.debit) : '', credit: x.kind === 'total' || cents(x.credit) ? plain(x.credit) : '' }; });
      bar([{ key: 'label', label: 'Account' }, { key: 'debit', label: 'Debit' }, { key: 'credit', label: 'Credit' }], 'tax-tb-' + nm + '-' + r.to + '.csv', tx && !tx.tb.length ? [] : csv1);
      var t1 = HubUI.table({ columns: c1, rows: loading ? [] : rows1, sortKey: null, error: error || null, loading: loading,
        empty: stEmpty().empty, emptyHint: stEmpty().emptyHint });
      neg(t1);
      var trs = t1.querySelectorAll('tbody tr');
      if (!loading && !error && trs.length === rows1.length) [].forEach.call(trs, function (tr, i) { tr.className = 'st-' + rows1[i].kind; });
      results.appendChild(t1);
      // table 2: book-to-tax reconciliation
      var rows2 = [], csv2 = [];
      if (tx) {
        var add = function (kind, label, cents_, z) { rows2.push({ kind: kind, label: label, amount: D(cents_), z: z }); };
        add('line', 'Net income per books', tx.bookIncomeCents, true);
        if (tx.bookOnly.length) { rows2.push({ kind: 'head', label: 'Less: book-only items' }); tx.bookOnly.forEach(function (x) { add('line', x.code + ' ' + x.name, -x.cents); }); }
        if (tx.taxOnly.length) { rows2.push({ kind: 'head', label: 'Add: tax-only items' }); tx.taxOnly.forEach(function (x) { add('line', x.code + ' ' + x.name, x.cents); }); }
        add('grand', 'Taxable income (tax basis)', tx.taxIncomeCents);
        rows2.forEach(function (x) { if (x.kind !== 'head') csv2.push({ label: x.label, amount: plain(x.amount) }); });
      }
      results.appendChild(el('h4', 'st-sub', 'Book-to-tax reconciliation'));
      bar([{ key: 'label', label: 'Line' }, { key: 'amount', label: 'Amount' }], 'm1-' + nm + '-' + r.from + '-' + r.to + '.csv', csv2);
      var c2 = [{ key: 'label', label: 'Line' }, { key: 'amount', label: 'Amount', align: 'right', format: function (v, row) { return amtText(v, row.kind === 'grand' || row.z); } }];
      var t2 = HubUI.table({ columns: c2, rows: loading ? [] : rows2, sortKey: null, error: error || null, loading: loading, empty: stEmpty().empty, emptyHint: '' });
      neg(t2);
      var trs2 = t2.querySelectorAll('tbody tr');
      if (!loading && !error && trs2.length === rows2.length) [].forEach.call(trs2, function (tr, i) { tr.className = 'st-' + rows2[i].kind; });
      results.appendChild(t2);
      if (tx && !tx.tb.some(function (x) { return x.type === 'income' || x.type === 'expense'; }) && !tx.bookOnly.length && !tx.taxOnly.length && tx.bookIncomeCents === 0) results.appendChild(el('p', 'books-hint st-empty', 'No income or expense in this period.'));
      if (tx) results.appendChild(el('p', 'books-hint st-note', 'Built from entry basis: book-only entries (such as fair-value marks) are left out and tax-only entries are added. Closing entries are left out; earnings before the period are one line.'));
    }

    function draw() {
      clear(results);
      var e = entity(), r = HubUI.periodRange(st.spec), inner = st.inner, m = null;
      var head = el('div', 'st-header');
      head.appendChild(el('h3', '', e ? entityLabel(e) : ''));
      head.appendChild(el('p', 'st-title', ST_NAMES[inner]));
      head.appendChild(el('p', 'st-asof', inner === 'ops' || inner === 'eq' || inner === 'cf' || inner === 'tax' ? 'For ' + r.label : 'As of ' + r.to));
      results.appendChild(head);
      if (inner === 'tax') return drawTax(e, r);
      var cols, csvCols, csvRows = [], items = [], opts = { rows: [], sortKey: null };
      var pl = data && data.prior ? data.prior.label : '';
      if (data) {
        if (inner === 'tb') m = tbModel(data.cur, data.pri);
        else if (inner === 'bs') m = bsModel(data.cur, data.pri, r.to, data.prior && data.prior.to);
        else if (inner === 'cf') {
          if (je) m = cfModel(BooksCore.cashFlows(je, S.accounts, r.from, r.to),
            data.prior ? BooksCore.cashFlows(je, S.accounts, data.prior.from, data.prior.to) : null);
        }
        else if (inner === 'eq') m = eqModel(data.cur, data.pri, r.to, data.prior && data.prior.to);
        else m = opsModel(data.cur, data.pri, r.from, r.to, data.prior && data.prior.from, data.prior && data.prior.to);
        items = !m || m.empty ? [] : m.rows;
      }
      var cmp = !!(m && m.cmp);
      function lab(x) { return x.code ? x.code + ' ' + x.name : x.label; }
      function num(key, total) { return function (v, row) { return amtText(v, row.kind === 'total' || row.kind === 'grand' || row.z || total); }; }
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
      var fname = inner === 'eq' ? 'members-equity-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv' : inner === 'ops' ? 'operations-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv'
        : inner === 'cf' ? 'cash-flows-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv'
        : (inner === 'tb' ? 'trial-balance-' : 'balance-sheet-') + slug(e && e.name) + '-' + r.to + '.csv';
      var xb = HubUI.exportBar({ columns: csvCols, filename: fname, rows: function () { return csvRows; } });
      if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }  // nothing to export while loading or after an error
      if (m && !m.empty && !error) {
        var hf = null, last = items.length ? items[items.length - 1] : null;
        if (inner === 'bs') hf = { label: 'Total assets', v: findItem(items, 'Total assets') };
        else if (inner === 'ops') hf = { label: 'Net income (loss)', v: findItem(items, 'Net income (loss)') };
        else if (inner === 'eq') hf = { label: 'Ending members\' equity', v: findItem(items, 'Ending members\' equity') };
        else if (inner === 'cf') hf = { label: 'Net change in cash', v: findItem(items, 'Net change in cash') };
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
      if (inner === 'cf' && m && !loading && !error) {
        m.warns.forEach(function (w) { var p = el('p', 'books-err', w); p.setAttribute('role', 'alert'); results.appendChild(p); });
        m.warns = [];
        if (m.noMoves) results.appendChild(el('p', 'books-hint st-empty', 'No cash movements in this period.'));
      }
      var tbl = HubUI.table({ columns: cols, rows: loading ? [] : items, sortKey: null, error: error || null, loading: loading,
        empty: stEmpty().empty, emptyHint: stEmpty().emptyHint });
      // a statement keeps its order: drop the kit's click-to-sort and mark row kinds and negatives
      noSort(tbl);
      var trs = tbl.querySelectorAll('tbody tr');
      if (!loading && !error && trs.length === items.length) {
        [].forEach.call(trs, function (tr, i) {
          tr.className = 'st-' + items[i].kind;
          [].forEach.call(tr.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
        });
      }
      results.appendChild(tbl);
      if (m) m.warns.forEach(function (w) { var p = el('p', 'books-err', w); p.setAttribute('role', 'alert'); results.appendChild(p); });
      if (inner === 'cf' && m && !loading && !error) results.appendChild(el('p', 'books-hint st-note', 'Direct method from cash-account lines. Transfers between cash accounts are left out.'));
      if (inner === 'eq' && S.manager && data && !loading && !error) results.appendChild(mcSection(data.mc || [], data.mcErr, e, r));
    }
    load();
    return box;
  }

  /* ---------- My capital (C2): the caller's own capital account from my_capital ---------- */
  function capitalView() {
    var box = el('div', 'books-view books-st books-cap'), id = S.entityId;
    var cp = S.cp = S.cp || { spec: thisMonth() };
    var data = null, loading = true, error = '';
    var ctl = el('div', 'books-bar st-ctl'), results = el('div', 'st-results');
    ctl.appendChild(HubUI.periodPicker({ value: cp.spec, onChange: function (r) { cp.spec = specFromRange(r); load(); } }));
    box.appendChild(ctl);
    box.appendChild(results);

    function load() {
      var my = ++S.cseq, c = client(), r = HubUI.periodRange(cp.spec);
      loading = true; error = ''; draw();
      function call(from, to) {
        return Promise.resolve(c.rpc('my_capital', { entity: id, from_date: from, to_date: to })).then(function (res) {
          if (res && res.error) throw res.error;
          return (res && res.data) || [];
        });
      }
      var before = r.from > '2000-01-01' ? call('2000-01-01', BooksCore.dayBefore(r.from)) : Promise.resolve([]);
      Promise.all([call(r.from, r.to), before]).then(function (res) {
        if (my !== S.cseq) return;
        data = { period: res[0], before: res[1] }; loading = false; draw();
      }).catch(function (e) {
        if (my !== S.cseq) return;
        data = null; loading = false; error = msg(e); draw();
      });
    }

    function draw() {
      clear(results);
      var e = entity(), r = HubUI.periodRange(cp.spec);
      var head = el('div', 'st-header');
      head.appendChild(el('h3', '', e ? entityLabel(e) : ''));
      head.appendChild(el('p', 'st-title', 'My capital account'));
      head.appendChild(el('p', 'st-asof', 'For ' + r.label));
      results.appendChild(head);
      var ready = data && !loading && !error;
      var rf = ready ? BooksCore.capitalRollforward(data.before, data.period) : null;
      var sumRows = rf ? [{ label: 'Opening balance', amount: rf.opening, z: true }, { label: 'Contributions', amount: rf.contributions },
        { label: 'Distributions', amount: rf.distributions }, { label: 'Allocated earnings', amount: rf.allocations },
        { label: 'Closing balance', amount: rf.closing, z: true, grand: true }] : [];
      var fmt = function (v, row) { return amtText(v, !!row.z); };
      if (ready) {
        var hero = el('div', 'st-hero'); hero.appendChild(el('span', '', 'Closing balance'));
        var hb = el('b', '', amtText(rf.closing, true)); if (cents(rf.closing) < 0) hb.className = 'neg'; hero.appendChild(hb);
        results.appendChild(hero);
      }
      var sum = HubUI.table({ columns: [{ key: 'label', label: 'Summary' }, { key: 'amount', label: 'Amount', align: 'right', format: fmt }],
        rows: sumRows, sortKey: null, error: error || null, loading: loading, empty: 'No capital activity yet.' });
      noSort(sum);
      var str = sum.querySelectorAll('tbody tr');
      if (ready && str.length === sumRows.length) [].forEach.call(str, function (tr, i) {
        tr.className = sumRows[i].grand ? 'st-grand' : sumRows[i].z ? 'st-total' : 'st-line';
        [].forEach.call(tr.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
      });
      results.appendChild(sum);
      if (!ready) return;
      results.appendChild(el('h4', '', 'Activity'));
      var act = data.period.map(function (x) { return { date: x.entry_date, memo: x.memo || '', code: x.account_code || '', amount: x.amount }; });
      var csvRows = act.map(function (x) { return { date: x.date, memo: x.memo, code: x.code, amount: plain(x.amount) }; });
      var xb = HubUI.exportBar({ columns: [{ key: 'date', label: 'Date' }, { key: 'memo', label: 'Description' }, { key: 'code', label: 'Account' }, { key: 'amount', label: 'Amount' }],
        filename: 'my-capital-' + slug(e && e.name) + '-' + r.from + '-' + r.to + '.csv', rows: function () { return csvRows; } });
      if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }
      var ctb = el('div', 'hub-toolbar'); ctb.appendChild(xb); results.appendChild(ctb);
      var tbl = HubUI.table({ columns: [{ key: 'date', label: 'Date' }, { key: 'memo', label: 'Description' }, { key: 'code', label: 'Account' },
        { key: 'amount', label: 'Amount', align: 'right', format: function (v) { return amtText(v, true); } }],
        rows: act, sortKey: null, error: null, empty: 'No capital activity this period.', emptyHint: 'Pick another period to see earlier activity.' });
      noSort(tbl);
      [].forEach.call(tbl.querySelectorAll('td.num'), function (td) { if (/\)$/.test(td.textContent)) td.className += ' neg'; });
      results.appendChild(tbl);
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
  /* ---------- Treasury tab (D1): holdings, book value vs fair value now, NAV at current prices. Read-only: no entries, no price marks. ---------- */
  function numOrNull(x) { if (x === null || x === undefined || x === '') return null; var n = Number(x); return isFinite(n) ? n : null; }
  function lastCloseOf(data, key) {  // same rule as home.js lastClose(): never guessed
    var m = data && data.markets && data.markets[key];
    var p = m && numOrNull(m.last_close);
    if (p === null && m && m.daily && m.daily.close && m.daily.close.length) p = numOrNull(m.daily.close[m.daily.close.length - 1]);
    return p !== null && p > 0 ? p : null;
  }
  function holdingPrices() {
    var data = window.COMPASS_DATA || {}, sig = data.signal, btc = numOrNull(sig && sig.price);
    return { BTC: btc !== null && btc > 0 ? btc : null, MSTR: lastCloseOf(data, 'MSTR'), STRC: lastCloseOf(data, 'STRC') };
  }
  function unitsText(u) { return Number(u).toFixed(8).replace(/\.?0+$/, ''); }
  function signed(c) { return (c > 0 ? '+' : '') + money(c); }
  function missingText(m) {
    if (!m.length) return '';
    var names = m.length === 1 ? m[0] : m.slice(0, -1).join(', ') + ' and ' + m[m.length - 1];
    return names + (m.length === 1 ? ' has no price; NAV uses its book value.' : ' have no price; NAV uses their book values.');
  }
  function treasuryView() {
    var box = el('div', 'books-view hub-scope'), id = S.entityId, c = client(), st = { loading: true, err: '', rows: null }, e = entity();
    function load() {
      st.loading = true; st.err = ''; draw();
      Promise.resolve(c.rpc('account_balances', { entity: id, from_date: today(), to_date: today() })).then(function (r) {
        if (id !== S.entityId) return;
        if (r && r.error) throw r.error;
        st.rows = (r && r.data) || []; st.loading = false; draw();
      }).catch(function (x) { if (id !== S.entityId) return; st.err = msg(x); st.loading = false; draw(); });
    }
    function draw() {
      clear(box);
      if (st.loading) { box.appendChild(HubUI.skeleton({ rows: 5 })); return; }
      if (st.err) { box.appendChild(HubUI.errorState({ message: st.err, onRetry: load })); return; }
      var px = holdingPrices(), hs = BooksCore.holdings(st.rows, px);
      if (!hs.length) { box.appendChild(HubUI.empty({ text: 'No holdings yet. Post an acquisition in the journal.' })); return; }
      var nav = BooksCore.navSummary(st.rows, px);
      var hero = el('div', 'tr-hero');
      hero.appendChild(el('span', '', 'NAV at current prices'));
      hero.appendChild(el('b', '', '$' + money(cents(nav.navNow))));
      hero.appendChild(el('em', '', 'Book NAV $' + money(cents(nav.bookNav)) + ' · as of ' + today()));
      if (nav.missing.length) hero.appendChild(el('em', 'warn', missingText(nav.missing)));
      box.appendChild(hero);
      var items = [], csvRows = [], tb = 0, tf = 0, tc = 0;
      hs.forEach(function (h) {
        var b = cents(h.carrying), has = h.fairValue !== null, f = has ? cents(h.fairValue) : null, ch = has ? cents(h.difference) : null;
        tb += b; tf += has ? f : b; tc += has ? ch : 0;
        items.push({ kind: 'row', asset: h.asset, account: h.code + ' ' + h.name, units: h.units, book: b, price: has ? cents(h.price) : null, fair: f, change: ch, has: has });
        csvRows.push({ asset: h.asset, account: h.code + ' ' + h.name, units: unitsText(h.units), book: b / 100, price: has ? Number(h.price) : '', fair: has ? f / 100 : '', change: has ? ch / 100 : '' });
      });
      csvRows.push({ asset: 'Total', account: '', units: '', book: tb / 100, price: '', fair: tf / 100, change: tc / 100 });
      items.push({ kind: 'total', asset: 'Total', account: '', units: null, book: tb, price: null, fair: tf, change: tc, has: true });
      var tools = el('div', 'hub-toolbar');
      var go = el('button', 'hub-btn', 'Open stress test'); go.type = 'button';
      go.addEventListener('click', function () { location.hash = '#/books/stress'; });
      tools.appendChild(go);
      if (S.manager) {
        var mk = el('button', 'hub-btn', 'Mark to fair value'); mk.type = 'button';
        mk.addEventListener('click', function () { location.hash = '#/books/marks'; });
        tools.appendChild(mk);
      }
      tools.appendChild(HubUI.exportBar({ filename: 'treasury-' + slug(e && e.name) + '-' + today() + '.csv', rows: function () { return csvRows; },
        columns: [{ key: 'asset', label: 'Asset' }, { key: 'account', label: 'Account' }, { key: 'units', label: 'Units' }, { key: 'book', label: 'Book value' },
          { key: 'price', label: 'Price' }, { key: 'fair', label: 'Fair value now' }, { key: 'change', label: 'Change since last mark' }] }));
      box.appendChild(tools);
      var np = function (v, row) { return row.kind === 'row' && !row.has ? 'No price' : (v === null ? '' : money(v)); };
      var tbl = HubUI.table({ sortKey: null, rows: items, columns: [
        { key: 'asset', label: 'Asset' }, { key: 'account', label: 'Account' },
        { key: 'units', label: 'Units', align: 'right', format: function (v) { return v === null ? '' : unitsText(v); } },
        { key: 'book', label: 'Book value', align: 'right', format: function (v) { return money(v); } },
        { key: 'price', label: 'Price', align: 'right', format: np },
        { key: 'fair', label: 'Fair value now', align: 'right', format: np },
        { key: 'change', label: 'Change since last mark', align: 'right', format: function (v, row) { return row.kind === 'row' && !row.has ? 'No price' : signed(v); } }] });
      [].forEach.call(tbl.querySelectorAll('th'), function (th) { var n = th.cloneNode(true); n.tabIndex = -1; n.removeAttribute('aria-sort'); th.parentNode.replaceChild(n, th); });
      [].forEach.call(tbl.querySelectorAll('tbody tr'), function (tr, i) {
        var it = items[i]; if (!it) return;
        if (it.kind === 'total') tr.className = 'tr-total';
        var last = tr.lastChild;
        if (it.has && it.change > 0) last.className += ' up'; else if (it.has && it.change < 0) last.className += ' dn';
      });
      tbl.className += ' tr-table';
      box.appendChild(tbl);
      box.appendChild(el('p', 'books-hint', 'Book value is the account’s closing balance: cost plus every remeasurement posted so far (fair-value policy). ' +
        'Change since last mark = fair value now − book value; it is not posted. Book NAV = assets − liabilities. ' +
        'NAV at current prices = Book NAV + the change on assets that have a price. Totals cover the asset rows above; Book NAV also includes cash and liabilities. Lot cost is not shown here.'));
    }
    load();
    return box;
  }

  /* ---------- Lots tab (D4): FIFO tax lots per asset from the journal, for the tax adviser. Read-only; posts nothing. ---------- */
  var LOTS_NOTE = 'FIFO tax lots from the books, for the tax adviser. Contributed assets use the booked amount, not carryover basis; the adviser decides the tax treatment.';
  function lotsView() {
    var box = el('div', 'books-view hub-scope lt-wrap'), id = S.entityId, c = client(), e = entity();
    var st = { loading: true, err: '', lots: null, bal: null, balErr: false, asset: 'BTC', year: String(new Date().getFullYear()), seq: 0 };
    var LSEL = 'id,entry_date,source,basis,reverses_entry_id,journal_lines(line_no,account_id,debit,credit,asset,quantity,memo)';
    function load() {
      var my = ++st.seq; st.loading = true; st.err = ''; draw();
      // page the read: the server caps a response (about 1000 rows) and a silent cut would drop the oldest lots
      var je = (function page(from, acc) {
        return Promise.resolve(c.from('journal_entries').select(LSEL).eq('entity_id', id).order('id', { ascending: true }).range(from, from + 999)).then(function (r) {
          if (!r || r.error || !Array.isArray(r.data)) return r;
          acc = acc.concat(r.data);
          return r.data.length < 1000 ? { data: acc, error: null } : page(from + 1000, acc);
        });
      })(0, []);
      var bl = Promise.resolve(c.rpc('account_balances', { entity: id, from_date: today(), to_date: today() })).then(function (r) { return r; }, function (x) { return { error: x }; });
      Promise.all([je, bl]).then(function (res) {
        if (my !== st.seq || id !== S.entityId) return;
        if (res[0] && res[0].error) throw res[0].error;
        if (!res[0] || !Array.isArray(res[0].data)) throw new Error('The server returned no data');
        st.lots = BooksCore.taxLots(res[0].data, S.accounts, today());
        st.balErr = !!(res[1] && res[1].error) || !res[1] || !Array.isArray(res[1].data);
        st.bal = st.balErr ? [] : res[1].data;
        var keys = Object.keys(st.lots.assets);
        if (keys.length && !st.lots.assets[st.asset]) st.asset = keys[0];
        st.loading = false; draw();
      }).catch(function (x) { if (my !== st.seq || id !== S.entityId) return; st.err = msg(x); st.loading = false; draw(); });
    }
    function section(title, csvName, cols, rows, csvRows, empty) {
      var s = el('section', 'lt-sec'), h = el('div', 'lt-head');
      h.appendChild(el('h3', '', title));
      var xb = HubUI.exportBar({ columns: cols.map(function (k) { return { key: k.key, label: k.label }; }), filename: csvName, rows: function () { return csvRows; } });
      if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }
      h.appendChild(xb); s.appendChild(h);
      if (!rows.length) s.appendChild(el('p', 'books-hint', empty));
      else s.appendChild(HubUI.table({ sortKey: null, rows: rows, columns: cols }));
      return s;
    }
    var mn = function (v) { return v === null || v === undefined ? 'Split by hand' : money(cents(v)); };
    function draw() {
      clear(box);
      if (st.loading) { box.appendChild(HubUI.skeleton({ rows: 5 })); return; }
      if (st.err) { box.appendChild(HubUI.errorState({ message: st.err, onRetry: load })); return; }
      var assets = st.lots.assets, keys = ASSETS.filter(function (a) { return assets[a]; }).concat(Object.keys(assets).filter(function (a) { return ASSETS.indexOf(a) < 0; }));
      if (!keys.length) { box.appendChild(HubUI.empty({ text: 'No acquisitions of this asset yet.' })); box.appendChild(el('p', 'books-hint', LOTS_NOTE)); return; }
      var A = assets[st.asset], years = {};
      years[new Date().getFullYear()] = 1;
      keys.forEach(function (k) { assets[k].disposals.forEach(function (r) { years[r.date.slice(0, 4)] = 1; }); });
      var tools = el('div', 'hub-toolbar');
      tools.appendChild(HubUI.dropdown({ label: 'Asset', value: st.asset, options: keys.map(function (k) { return { value: k, label: k }; }),
        onChange: function (v) { st.asset = v; st.year = String(new Date().getFullYear()); draw(); } }));
      tools.appendChild(HubUI.dropdown({ label: 'Tax year', value: st.year, options: Object.keys(years).sort().map(function (y) { return { value: y, label: y }; }),
        onChange: function (v) { st.year = v; draw(); } }));
      box.appendChild(tools);
      if (A.errors.length) {
        var ul = el('ul', 'lt-errs'); ul.setAttribute('role', 'alert');
        A.errors.forEach(function (m) { ul.appendChild(el('li', '', m)); });
        box.appendChild(ul);
      }
      var yg = { all: 0, long: 0, short: 0 };
      A.disposals.forEach(function (r) {
        if (r.gain === null || r.date.slice(0, 4) !== st.year) return;
        var g = cents(r.gain); yg.all += g; yg[r.term] += g;
      });
      var sum = el('div', 'lt-sum');
      [['Open units', unitsText(A.totals.openUnits), st.asset], ['Open tax cost', '$' + money(cents(A.totals.openCost)), 'FIFO cost of the lots still held'],
        ['Realized tax gain ' + st.year, '$' + money(yg.all), 'Long ' + money(yg.long) + ' · Short ' + money(yg.short)]].forEach(function (t) {
        var d = el('div'); d.appendChild(el('span', '', t[0])); d.appendChild(el('b', '', t[1])); d.appendChild(el('em', '', t[2])); sum.appendChild(d);
      });
      box.appendChild(sum);
      var inLots = Math.round(A.totals.openUnits * 1e8), inBooks = 0;
      (st.bal || []).forEach(function (r) { if (r.asset === st.asset) inBooks += Math.round((Number(r.qty_closing) || 0) * 1e8); });
      var tie;
      if (st.balErr) tie = el('p', 'lt-tie off', 'Units in lots: ' + unitsText(inLots / 1e8) + '. Units in books: could not be read.');
      else {
        tie = el('p', 'lt-tie' + (inLots === inBooks ? '' : ' off'), 'Units in lots: ' + unitsText(inLots / 1e8) + '. Units in books: ' + unitsText(inBooks / 1e8) + '.' + (inLots === inBooks ? '' : ' They differ; check the journal.'));
      }
      tie.setAttribute('data-tie', inLots === inBooks && !st.balErr ? 'ok' : 'off');
      box.appendChild(tie);
      if (A.contributed) {
        var cw = el('p', 'lt-tie off', 'Some of this ' + st.asset + ' was contributed by a member. Those lots show the booked value and the contribution date, but tax cost and holding period normally carry over from the member. Do not use these figures on a return without your CPA.');
        cw.setAttribute('data-contributed', ''); box.appendChild(cw);
      }
      var base = slug(e && e.name) + '-' + st.asset.toLowerCase() + '-' + today() + '.csv';
      var U = function (v) { return unitsText(v); };
      var openCols = [{ key: 'date', label: 'Acquired' }, { key: 'units', label: 'Units left', align: 'right', format: U }, { key: 'cost', label: 'Cost left', align: 'right', format: mn },
        { key: 'days', label: 'Days held', align: 'right' }];
      box.appendChild(section('Open lots', 'lots-open-' + base, openCols, A.open,
        A.open.map(function (r) { return { date: r.date, units: U(r.units), cost: r.cost, days: r.days }; }), 'No open lots.'));
      var dCols = [{ key: 'date', label: 'Sale date' }, { key: 'acquired', label: 'Acquired' }, { key: 'units', label: 'Units', align: 'right', format: U },
        { key: 'proceeds', label: 'Proceeds', align: 'right', format: mn }, { key: 'cost', label: 'Cost', align: 'right', format: mn },
        { key: 'gain', label: 'Gain', align: 'right', format: mn }, { key: 'term', label: 'Term' }];
      box.appendChild(section('Disposals', 'lots-disposals-' + base, dCols, A.disposals,
        A.disposals.map(function (r) { return { date: r.date, acquired: r.acquired, units: U(r.units), proceeds: r.proceeds === null ? '' : r.proceeds, cost: r.cost, gain: r.gain === null ? '' : r.gain, term: r.term }; }),
        'No disposals yet.'));
      var aCols = [{ key: 'date', label: 'Date' }, { key: 'units', label: 'Units', align: 'right', format: U }, { key: 'cost', label: 'Cost', align: 'right', format: mn }];
      box.appendChild(section('Acquisitions', 'lots-acquisitions-' + base, aCols, A.lots,
        A.lots.map(function (r) { return { date: r.date, units: U(r.units), cost: r.cost }; }), 'No acquisitions of this asset yet.'));
      box.appendChild(f8949Section());
      box.appendChild(el('p', 'books-hint', LOTS_NOTE));
    }
    function f8949Section() {
      var f = BooksCore.form8949(st.lots, st.year), s = el('section', 'lt-sec lt-8949'), h = el('div', 'lt-head');
      s.setAttribute('data-f8949', '');
      h.appendChild(el('h3', '', 'Form 8949 draft: all assets, ' + st.year));
      var csvRows = [];
      // numbers stay raw in the CSV (a string starting with "-" would get the formula guard's quote), but keep two decimals
      var num2 = function (c) { var t = (c / 100).toFixed(2); return { toString: function () { return t; } }; };
      [['I', f.short], ['II', f.long]].forEach(function (p) {
        p[1].forEach(function (r) { csvRows.push({ part: p[0], description: r.description, acquired: r.acquired, sold: r.sold,
          proceeds: num2(r.proceedsCents), cost: num2(r.costCents), gain: num2(r.gainCents) }); });
      });
      var xb = HubUI.exportBar({ columns: [{ key: 'part', label: 'Part' }, { key: 'description', label: 'Description' }, { key: 'acquired', label: 'Date acquired' },
        { key: 'sold', label: 'Date sold' }, { key: 'proceeds', label: 'Proceeds' }, { key: 'cost', label: 'Cost basis' }, { key: 'gain', label: 'Gain or loss' }],
        filename: 'f8949-' + slug(e && e.name) + '-' + st.year + '.csv', rows: function () { return csvRows; } });
      if (!csvRows.length) { var cb = xb.querySelector('button'); if (cb) cb.disabled = true; }
      h.appendChild(xb); s.appendChild(h);
      if (f.errors.length) {
        var ul = el('ul', 'lt-errs'); ul.setAttribute('role', 'alert');
        f.errors.forEach(function (m) { ul.appendChild(el('li', '', m)); });
        s.appendChild(ul);
      }
      var P = function (v) { return v < 0 ? '(' + money(-v) + ')' : money(v); };
      if (!csvRows.length && !f.errors.length) s.appendChild(el('p', 'books-hint', 'No disposals in ' + st.year + '.'));
      [['Part I: short term', f.short, f.totals.short, 'short'], ['Part II: long term', f.long, f.totals.long, 'long']].forEach(function (p) {
        var t = p[2], g = el('div', 'lt-part'); g.setAttribute('data-part', p[3]);
        g.appendChild(el('h4', '', p[0]));
        var rows = p[1].map(function (r) { return { d: r.description, a: r.acquired, s: r.sold, p: r.proceedsCents, c: r.costCents, g: r.gainCents }; });
        rows.push({ d: 'Total', a: '', s: '', p: t.proceedsCents, c: t.costCents, g: t.gainCents, total: true });
        g.appendChild(HubUI.table({ sortKey: null, rows: rows, columns: [
          { key: 'd', label: 'Description' }, { key: 'a', label: 'Date acquired' }, { key: 's', label: 'Date sold' },
          { key: 'p', label: 'Proceeds', align: 'right', format: P }, { key: 'c', label: 'Cost basis', align: 'right', format: P }, { key: 'g', label: 'Gain or (loss)', align: 'right', format: P }] }));
        s.appendChild(g);
      });
      s.appendChild(el('p', 'books-hint', 'FIFO lots from the books. Which Form 8949 box applies (including the digital-asset boxes), wash sales and other adjustments are left to the preparer.'));
      return s;
    }
    load();
    return box;
  }

  /* ---------- Bank tab (I1b): parse a bank CSV/OFX export in the browser, mask it, preview it, import it into staging (managers only). ---------- */
  var BANK_MAX = 2000, BANK_LIMIT = 500;
  var BANK_FOOT = 'Files are read in your browser; only the rows above are stored. Card and account numbers are masked before upload. Only Post creates an entry; matching a bank row never changes an entry.';
  var BANK_DAYS = 10;
  var BANK_CAND_SEL = 'id,entry_date,memo,source,journal_lines(line_no,account_id,debit,credit,asset,quantity,segment,tag,memo)';
  function bankError(e) {  // the server's message as-is, except an expired session
    var t = msg(e);
    return /not authenticated|jwt/i.test(t) ? 'Your session expired. Sign in again, then retry' : t;
  }
  var BANK_REASONS = { date: 'the date is not valid in the chosen format', future: 'the date is in the future', amount: 'the amount is missing or not valid', zero: 'the amount is zero' };
  var BANK_KEYS = [['date', 'Date'], ['description', 'Description'], ['amount', 'Amount'], ['out', 'Money out'], ['in', 'Money in'], ['ref', 'Reference']];
  function bankCashAccounts() {
    return S.accounts.filter(function (a) { return a.is_active && a.type === 'asset' && a.subtype === 'cash'; })
      .sort(function (a, b) { return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; });
  }
  function bankView() {
    var box = el('div', 'books-view hub-scope bk-wrap'), id = S.entityId, c = client();
    var cash = bankCashAccounts();
    if (!cash.length) { box.appendChild(el('p', 'books-hint', 'No active cash account. Add one in Accounts.')); return box; }
    var st = { acct: cash[0].id, loading: true, err: '', rows: [], seq: 0, open: false, ok: '',
      // import panel
      fmt: '', table: null, map: null, parsed: null, unreadable: false, rawOfx: '', busy: false, importErr: '',
      // row panel (I1b2)
      sel: null, mode: '', cand: null, candErr: '', candLoading: false, cseq: 0, ask: false, rowBusy: false, rowErr: '', info: {},
      // reconcile panel (I1c)
      rc: { open: false, date: lastDayPrevMonth(), bal: '', loading: false, err: '', entries: null, rows: null, seq: 0, acct: '' } };
    var bar = el('div', 'hub-toolbar books-bar'), okEl = el('p', 'bk-ok'), panelEl = el('div'), rowEl = el('div'), rcEl = el('div'), listEl = el('div', 'bk-list');
    okEl.setAttribute('role', 'status'); okEl.hidden = true;
    var importBtn = el('button', 'hub-btn primary', 'Import file'); importBtn.type = 'button';
    importBtn.addEventListener('click', function () { st.open = true; drawPanel(); });
    bar.appendChild(HubUI.dropdown({ label: 'Cash account', value: st.acct,
      options: cash.map(function (a) { return { value: a.id, label: a.code + ' ' + a.name }; }),
      onChange: function (v) { st.acct = v; st.ok = ''; drawOk(); closeRow(); load(); if (st.rc.open) loadRc(); } }));
    bar.appendChild(importBtn);
    var rcBtn = el('button', 'hub-btn', 'Reconcile'); rcBtn.type = 'button';
    rcBtn.addEventListener('click', function () { st.rc.open = true; drawRc(); loadRc(); var f = rcEl.querySelector('input'); if (f) f.focus(); });
    bar.appendChild(rcBtn);
    box.appendChild(bar); box.appendChild(okEl); box.appendChild(panelEl); box.appendChild(rowEl); box.appendChild(rcEl); box.appendChild(listEl);
    box.appendChild(el('p', 'books-hint', BANK_FOOT));
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (st.sel) { e.preventDefault(); closeRow(); } else if (st.rc.open) { e.preventDefault(); closeRc(); }
    });

    function drawOk() { okEl.textContent = st.ok; okEl.hidden = !st.ok; }
    function load() {
      var my = ++st.seq, acct = st.acct; st.loading = true; st.err = ''; drawList();
      Promise.resolve(c.from('bank_transaction_status').select('id,txn_date,amount_cents,description,bank_ref,matched_entry_id')
        .eq('entity_id', id).eq('account_id', acct).order('txn_date', { ascending: false }).order('id', { ascending: false }).limit(BANK_LIMIT))
        .then(function (r) {
          if (my !== st.seq || id !== S.entityId) return;
          if (!r || r.error) throw (r && r.error) || new Error('The server returned no data');
          if (!Array.isArray(r.data)) throw new Error('The server returned no data');
          st.rows = r.data; st.loading = false; if (st.sel && !selRow()) { st.sel = null; st.mode = ''; } drawList(); drawRow();
        }).catch(function (x) { if (my !== st.seq || id !== S.entityId) return; st.err = msg(x); st.loading = false; drawList(); });
    }
    function drawList() {
      clear(listEl);
      if (st.loading) { listEl.appendChild(HubUI.skeleton({ rows: 5 })); return; }
      if (st.err) { listEl.appendChild(HubUI.errorState({ message: st.err, onRetry: load })); return; }
      if (!st.rows.length) {
        listEl.appendChild(HubUI.empty({ text: 'No bank rows yet. Import a CSV or OFX export from the bank.',
          action: { label: 'Import file', onClick: function () { st.open = true; drawPanel(); } } }));
        return;
      }
      var un = st.rows.filter(function (r) { return !r.matched_entry_id; }).length;
      listEl.appendChild(el('p', 'books-hint bk-count', st.rows.length + (st.rows.length === 1 ? ' row' : ' rows') + ' · ' + un + ' unmatched' + (st.rows.length === BANK_LIMIT ? '. Showing the latest ' + BANK_LIMIT + '.' : '')));
      listEl.appendChild(HubUI.table({ sortKey: null, rows: st.rows.map(function (r) {
        return { id: r.id, date: r.txn_date, description: r.description, amount: money(r.amount_cents), status: r.matched_entry_id ? 'Matched' : 'Unmatched' };
      }), onRowClick: function (row) { openRow(row.id); }, columns: [{ key: 'date', label: 'Date' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', align: 'right' }, { key: 'status', label: 'Status' }] }));
      listEl.querySelectorAll('tbody tr').forEach(function (tr) { if (tr.children[1]) tr.children[1].className += ' bk-desc'; });
    }

    // ----- row panel (I1b2): clear one bank row by making an entry, matching a posted entry, or unmatching -----
    function selRow() { for (var i = 0; i < st.rows.length; i++) if (st.rows[i].id === st.sel) return st.rows[i]; return null; }
    function openRow(rid) {
      st.sel = rid; st.mode = ''; st.ask = false; st.rowErr = ''; st.cand = null; st.cseq++; st.ok = ''; drawOk(); drawRow();
      var p = rowEl.firstChild; if (p && p.focus) p.focus();
    }
    function closeRow() { st.sel = null; st.mode = ''; st.ask = false; st.rowErr = ''; st.cseq++; drawRow(); }
    function btn(label, cls, on) { var b = el('button', 'hub-btn ' + cls, label); b.type = 'button'; b.addEventListener('click', on); return b; }
    function loadInfo(eid) {
      if (st.info[eid] !== undefined) return;
      st.info[eid] = null;
      Promise.resolve(c.from('journal_entries').select('id,entry_date,memo').eq('id', eid)).then(function (r) {
        var x = r && !r.error && Array.isArray(r.data) ? r.data.filter(function (e) { return e.id === eid; })[0] : null;
        st.info[eid] = x || false;
        if (id === S.entityId && st.sel) drawRow();
      }, function () { st.info[eid] = false; });
    }
    function drawRow() {
      clear(rowEl);
      var r = selRow(); if (!r) return;
      var p = el('div', 'bk-panel bk-row'); p.tabIndex = -1; p.setAttribute('role', 'group'); p.setAttribute('aria-label', 'Bank row');
      p.appendChild(el('h3', '', 'Bank row'));
      p.appendChild(el('p', 'bk-meta', r.txn_date + ' · ' + r.description + ' · ' + money(r.amount_cents)));
      var acts = el('div', 'bk-acts');
      if (r.matched_entry_id) {
        var eid = r.matched_entry_id, inf = st.info[eid];
        loadInfo(eid);
        p.appendChild(el('p', 'bk-entry', 'Matched to entry ' + String(eid).slice(0, 8) + (inf ? ' · ' + inf.entry_date + ' ' + (inf.memo || '') : '')));
        acts.appendChild(btn('View entry', 'ghost', function () {
          S.detailId = eid; S.jview = null; S.newOpen = false; S.postMsg = '';
          location.hash = '#/books/journal';
        }));
        if (!st.ask) acts.appendChild(btn('Unmatch', '', function () { st.ask = true; st.rowErr = ''; drawRow(); }));
      } else {
        acts.appendChild(btn('Make entry', 'primary', function () { makeEntry(r); }));
        acts.appendChild(btn('Match existing entry', st.mode === 'match' ? '' : '', function () { st.mode = 'match'; st.rowErr = ''; loadCand(r); }));
      }
      acts.appendChild(btn('Close', 'ghost', closeRow));
      p.appendChild(acts);
      if (st.ask && r.matched_entry_id) {
        var ask = el('div', 'bk-ask');
        ask.appendChild(el('p', '', 'Unmatch this row from entry ' + String(r.matched_entry_id).slice(0, 8) + '? The entry stays posted.'));
        var ab = el('div', 'bk-acts'), yes = btn(st.rowBusy ? 'Unmatching…' : 'Yes, unmatch', 'primary', function () { doUnmatch(r); });
        yes.disabled = st.rowBusy;
        ab.appendChild(yes); ab.appendChild(btn('Keep match', 'ghost', function () { st.ask = false; drawRow(); }));
        ask.appendChild(ab); p.appendChild(ask);
      }
      if (st.mode === 'match' && !r.matched_entry_id) p.appendChild(candBox(r));
      if (st.rowErr) { var er = el('p', 'bk-errs', st.rowErr); er.setAttribute('role', 'alert'); p.appendChild(er); }
      rowEl.appendChild(p);
    }
    function makeEntry(r) {
      S.form = BankCore.draftFromBank(r, st.acct);
      S.bankLink = { txn: r.id, entity: id, date: r.txn_date, desc: r.description, cents: r.amount_cents };
      S.newOpen = true; S.postMsg = ''; S.postErr = '';
      location.hash = '#/books/new';
    }
    function loadCand(r) {
      var my = ++st.cseq; st.cand = null; st.candErr = ''; st.candLoading = true; drawRow();
      Promise.resolve(c.from('journal_entries').select(BANK_CAND_SEL).eq('entity_id', id)
        .gte('entry_date', BankCore.addDays(r.txn_date, -BANK_DAYS)).lte('entry_date', BankCore.addDays(r.txn_date, BANK_DAYS))).then(function (res) {
        if (my !== st.cseq || id !== S.entityId) return;
        if (!res || res.error) throw (res && res.error) || new Error('The server returned no data');
        if (!Array.isArray(res.data)) throw new Error('The server returned no data');
        var taken = st.rows.map(function (x) { return x.matched_entry_id; }).filter(Boolean);
        st.cand = BankCore.matchCandidates(r, res.data, st.acct, taken, BANK_DAYS); st.candLoading = false; drawRow();
      }).catch(function (x) { if (my !== st.cseq || id !== S.entityId) return; st.candErr = bankError(x); st.candLoading = false; drawRow(); });
    }
    function candBox(r) {
      var b = el('div', 'bk-cands');
      if (st.candLoading) { b.appendChild(HubUI.skeleton({ rows: 3 })); return b; }
      if (st.candErr) { b.appendChild(HubUI.errorState({ message: st.candErr, onRetry: function () { loadCand(r); } })); return b; }
      if (!st.cand) return b;
      if (!st.cand.length) { b.appendChild(el('p', 'books-hint bk-none', 'No posted entry within ' + BANK_DAYS + ' days nets to ' + money(r.amount_cents) + ' on this account. Use Make entry instead.')); return b; }
      var wrap = el('div', 'hub-table-wrap'), tbl = el('table', 'hub-table'), hr = el('tr'), tb = el('tbody');
      ['Date', 'Memo', 'Days away', ''].forEach(function (h, i) { var th = el('th', i === 2 ? 'num' : '', h); th.scope = 'col'; hr.appendChild(th); });
      var th0 = el('thead'); th0.appendChild(hr); tbl.appendChild(th0);
      st.cand.forEach(function (e) {
        var tr = el('tr'), act = el('td');
        tr.appendChild(el('td', '', e.entry_date)); tr.appendChild(el('td', 'bk-desc', e.memo || '')); tr.appendChild(el('td', 'num', e.days));
        var mb = btn('Match', 'primary', function () { doMatch(r, e); }); mb.setAttribute('aria-label', 'Match to entry ' + e.entry_date + ' ' + (e.memo || '')); mb.disabled = st.rowBusy;
        act.appendChild(mb); tr.appendChild(act); tb.appendChild(tr);
      });
      tbl.appendChild(tb); wrap.appendChild(tbl); b.appendChild(wrap);
      return b;
    }
    function after(text) {  // a match or unmatch went through: close the panel and reload the list
      st.rowBusy = false; st.ok = text; st.sel = null; st.mode = ''; st.ask = false; st.rowErr = ''; st.cseq++;
      drawOk(); drawRow(); load();
    }
    function doMatch(r, e) {
      if (st.rowBusy) return;
      st.rowBusy = true; st.rowErr = ''; drawRow();
      Promise.resolve(c.rpc('match_bank_transaction', { txn: r.id, entry: e.id })).then(function (res) {
        if (res && res.error) throw res.error;
        if (id !== S.entityId) return;
        after('Matched.');
      }).catch(function (x) { st.rowBusy = false; if (id !== S.entityId) return; st.rowErr = bankError(x); drawRow(); });
    }
    function doUnmatch(r) {
      if (st.rowBusy) return;
      st.rowBusy = true; st.rowErr = ''; drawRow();
      Promise.resolve(c.rpc('unmatch_bank_transaction', { txn: r.id })).then(function (res) {
        if (res && res.error) throw res.error;
        if (id !== S.entityId) return;
        after('Unmatched.');
      }).catch(function (x) { st.rowBusy = false; if (id !== S.entityId) return; st.rowErr = bankError(x); drawRow(); });
    }

    // ----- reconcile panel (I1c): computed each time from bank rows and entries up to the statement date; nothing is saved -----
    var rcOut = null;
    function rcDateOk() { return /^\d{4}-\d{2}-\d{2}$/.test(st.rc.date) && BankCore.addDays(st.rc.date, 0) === st.rc.date; }
    function closeRc() { st.rc.open = false; st.rc.seq++; clear(rcEl); rcOut = null; }
    function pageAll(build) {  // 1000 rows a page, ordered by id, like the cash-flow read
      return (function page(from, acc) {
        return Promise.resolve(build().order('id', { ascending: true }).range(from, from + 999)).then(function (x) {
          if (!x || x.error || !Array.isArray(x.data)) throw (x && x.error) || new Error('The server returned no data');
          acc = acc.concat(x.data);
          return x.data.length < 1000 ? acc : page(from + 1000, acc);
        });
      })(0, []);
    }
    function loadRc() {
      var rc = st.rc, my = ++rc.seq, acct = st.acct;
      rc.err = ''; rc.entries = null; rc.rows = null; rc.acct = acct;
      if (!rcDateOk()) { rc.loading = false; drawRcOut(); return; }
      var date = rc.date; rc.loading = true; drawRcOut();
      Promise.all([
        pageAll(function () { return c.from('bank_transaction_status').select('id,txn_date,amount_cents,description,matched_entry_id').eq('entity_id', id).eq('account_id', acct).lte('txn_date', date); }),
        pageAll(function () { return c.from('journal_entries').select('id,entry_date,memo,journal_lines(account_id,debit,credit)').eq('entity_id', id).lte('entry_date', BankCore.addDays(date, 31)); })
      ]).then(function (r) {
        if (my !== rc.seq || id !== S.entityId || !rc.open) return;
        rc.rows = r[0]; rc.entries = r[1]; rc.loading = false; drawRcOut();
      }).catch(function (x) { if (my !== rc.seq || id !== S.entityId || !rc.open) return; rc.err = bankError(x); rc.loading = false; drawRcOut(); });
    }
    function rcLine(label, cents, cls) {
      var d = el('div', 'bk-ln' + (cls ? ' ' + cls : '')); d.appendChild(el('span', '', label)); d.appendChild(el('span', '', money(cents))); return d;
    }
    function rcTable(heads, rows, action) {
      var wrap = el('div', 'hub-table-wrap'), tbl = el('table', 'hub-table'), hr = el('tr'), tb = el('tbody');
      heads.concat(['']).forEach(function (h, i) { var th = el('th', i === 2 ? 'num' : '', h); th.scope = 'col'; hr.appendChild(th); });
      var th0 = el('thead'); th0.appendChild(hr); tbl.appendChild(th0);
      rows.forEach(function (r) {
        var tr = el('tr'); tr.appendChild(el('td', '', r[0])); tr.appendChild(el('td', 'bk-desc', r[1])); tr.appendChild(el('td', 'num', money(r[2])));
        var td = el('td'); td.appendChild(action(r[3])); tr.appendChild(td); tb.appendChild(tr);
      });
      tbl.appendChild(tb); wrap.appendChild(tbl); return wrap;
    }
    function drawRcOut() {
      if (!rcOut) return;
      var rc = st.rc; clear(rcOut);
      if (!rcDateOk()) { rcOut.appendChild(el('p', 'bk-errs', 'Enter the statement date.')); return; }
      if (rc.loading) { rcOut.appendChild(HubUI.skeleton({ rows: 4 })); return; }
      if (rc.err) { rcOut.appendChild(HubUI.errorState({ message: rc.err, onRetry: loadRc })); return; }
      if (!rc.rows) return;
      var bal = rc.bal.trim() === '' ? null : BankCore.parseAmountCents(rc.bal);
      var r = BankCore.reconcile({ asOf: rc.date, bankBalanceCents: bal, accountId: rc.acct, entries: rc.entries, bankRows: rc.rows });
      if (!rc.rows.length) rcOut.appendChild(el('p', 'books-hint bk-none', 'No bank rows imported for this account up to ' + rc.date + '. Import a bank file first.'));
      if (bal === null) {
        rcOut.appendChild(el('p', 'books-hint', 'Enter the statement balance as an amount, for example 2,531.25'));
        rcOut.appendChild(rcLine('Book balance', r.bookCents));
      } else {
        var stm = el('div', 'bk-stmt'), a = el('div', 'bk-side'), b = el('div', 'bk-side');
        a.appendChild(el('h4', '', 'Bank side as of ' + rc.date));
        a.appendChild(rcLine('Statement balance', bal)); a.appendChild(rcLine('Plus: in the books, not yet at the bank', r.outstandingCents));
        a.appendChild(rcLine('Adjusted bank balance', r.adjustedBankCents, 'tot'));
        b.appendChild(el('h4', '', 'Book side as of ' + rc.date));
        b.appendChild(rcLine('Book balance', r.bookCents)); b.appendChild(rcLine('Plus: at the bank, not in the books', r.notInBooksCents));
        b.appendChild(rcLine('Adjusted book balance', r.adjustedBookCents, 'tot'));
        stm.appendChild(a); stm.appendChild(b); rcOut.appendChild(stm);
        var d = el('p', 'bk-diff ' + (r.differenceCents === 0 ? 'ok' : 'bad'), r.differenceCents === 0 ? 'Reconciled' : 'Unexplained difference ' + money(r.differenceCents));
        d.setAttribute('role', 'status'); rcOut.appendChild(d);
      }
      rcOut.appendChild(el('p', 'books-hint bk-imp', 'Imported bank rows up to ' + rc.date + ' total ' + money(r.importedBankCents) + '.'));
      var l1 = el('div', 'bk-rc-l1'), l2 = el('div', 'bk-rc-l2');
      l1.appendChild(el('h4', '', 'In the books, not yet at the bank'));
      if (!r.outstanding.length) l1.appendChild(el('p', 'books-hint', 'None.'));
      else l1.appendChild(rcTable(['Date', 'Memo', 'Amount'], r.outstanding.map(function (x) { return [x.entry_date, x.memo || '', x.cents, x]; }), function (x) {
        var vb = btn('View entry', 'ghost', function () { S.detailId = x.id; S.jview = null; S.newOpen = false; S.postMsg = ''; location.hash = '#/books/journal'; });
        vb.setAttribute('aria-label', 'View entry ' + x.entry_date + ' ' + (x.memo || '')); return vb;
      }));
      l2.appendChild(el('h4', '', 'At the bank, not in the books'));
      if (!r.notInBooks.length) l2.appendChild(el('p', 'books-hint', 'None.'));
      else l2.appendChild(rcTable(['Date', 'Description', 'Amount'], r.notInBooks.map(function (x) { return [x.txn_date, x.description, x.cents, x]; }), function (x) {
        if (x.matched_entry_id) {  // already booked (timing item): never offer a second entry
          var bw = el('span', 'bk-booked'), vb2 = btn('View entry', 'ghost', function () { S.detailId = x.matched_entry_id; S.jview = null; S.newOpen = false; S.postMsg = ''; location.hash = '#/books/journal'; });
          if (x.entry_date) bw.appendChild(el('span', 'books-hint', 'Booked ' + x.entry_date + ' '));
          vb2.setAttribute('aria-label', 'View entry for bank row ' + x.txn_date + ' ' + x.description); bw.appendChild(vb2); return bw;
        }
        var mb = btn('Make entry', 'primary', function () { makeEntry({ id: x.id, txn_date: x.txn_date, description: x.description, amount_cents: x.cents }); });
        mb.setAttribute('aria-label', 'Make entry for bank row ' + x.txn_date + ' ' + x.description); return mb;
      }));
      rcOut.appendChild(l1); rcOut.appendChild(l2);
    }
    function drawRc() {
      clear(rcEl); rcOut = null;
      if (!st.rc.open) return;
      var rc = st.rc, p = el('div', 'bk-panel bk-rc'); p.setAttribute('role', 'group'); p.setAttribute('aria-label', 'Bank reconciliation');
      p.appendChild(el('h3', '', 'Reconcile'));
      var ins = el('div', 'bk-rc-in'), f1 = el('label', 'hub-field'), f2 = el('label', 'hub-field'), dIn = el('input'), bIn = el('input');
      f1.appendChild(el('span', '', 'Statement date')); dIn.type = 'date'; dIn.name = 'rc_date'; dIn.value = rc.date; f1.appendChild(dIn);
      f2.appendChild(el('span', '', 'Statement ending balance')); bIn.type = 'text'; bIn.name = 'rc_balance'; bIn.value = rc.bal; bIn.inputMode = 'decimal'; bIn.autocomplete = 'off'; f2.appendChild(bIn);
      dIn.addEventListener('change', function () { rc.date = dIn.value; loadRc(); });
      bIn.addEventListener('input', function () { rc.bal = bIn.value; drawRcOut(); });
      ins.appendChild(f1); ins.appendChild(f2); p.appendChild(ins);
      rcOut = el('div', 'bk-rc-out'); p.appendChild(rcOut);
      var acts = el('div', 'bk-acts'); acts.appendChild(btn('Close', 'ghost', closeRc)); p.appendChild(acts);
      rcEl.appendChild(p); drawRcOut();
    }

    // ----- import panel: the file input persists while mapping and preview redraw -----
    var mapEl = null, prevEl = null;
    function fileFormat(f, text) {
      if (/\.(ofx|qfx)$/i.test(f.name || '')) return 'ofx';
      if (/\.csv$/i.test(f.name || '')) return 'csv';
      return /<OFX>|<STMTTRN>/i.test(text) ? 'ofx' : 'csv';
    }
    function drawPanel() {
      clear(panelEl); mapEl = prevEl = null;
      st.fmt = ''; st.table = null; st.map = null; st.parsed = null; st.unreadable = false; st.importErr = '';
      if (!st.open) return;
      var p = el('div', 'bk-panel'), lab = el('label', 'hub-field'), inp = el('input');
      lab.appendChild(el('span', '', 'Bank file (CSV, OFX or QFX)'));
      inp.type = 'file'; inp.accept = '.csv,.ofx,.qfx'; inp.name = 'bankfile';
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        var rd = f.text ? f.text() : new Promise(function (ok, ng) { var fr = new FileReader(); fr.onload = function () { ok(String(fr.result)); }; fr.onerror = ng; fr.readAsText(f); });
        rd.then(function (text) { loadText(f, text); }, function () { st.fmt = ''; st.unreadable = true; drawMap(); drawPreview(); });
      });
      lab.appendChild(inp); p.appendChild(lab);
      mapEl = el('div'); prevEl = el('div', 'bk-prev');
      p.appendChild(mapEl); p.appendChild(prevEl);
      var cancel = el('button', 'hub-btn ghost', 'Cancel'); cancel.type = 'button';
      cancel.addEventListener('click', function () { st.open = false; drawPanel(); });
      p.appendChild(cancel);
      panelEl.appendChild(p);
    }
    function loadText(f, text) {
      st.importErr = ''; st.unreadable = false; st.parsed = null; st.table = null; st.map = null;
      st.fmt = fileFormat(f, text);
      if (st.fmt === 'ofx') {
        st.parsed = BankCore.parseOfx(text, today());
        if (!st.parsed.rows.length && !st.parsed.errors.length) st.unreadable = true;
      } else {
        st.table = BankCore.parseCsv(text);
        if (!st.table.length) st.unreadable = true;
        else {
          var g = BankCore.guessColumns(st.table[0]), first = st.table[1] && g.date !== null ? String(st.table[1][g.date] || '') : '';
          st.map = { date: g.date, dateFormat: /^\d{4}-/.test(first) ? 'YYYY-MM-DD' : 'MM/DD/YYYY', description: g.description, amount: g.amount, out: g.out, 'in': g['in'], ref: g.ref, invert: false };
          rebuild();
        }
      }
      drawMap(); drawPreview();
    }
    function rebuild() { st.parsed = BankCore.buildRows(st.table, st.map, today()); }
    function drawMap() {
      if (!mapEl) return;
      clear(mapEl);
      if (st.fmt !== 'csv' || !st.table || !st.table.length) return;
      var g = el('div', 'bk-map'), head = st.table[0];
      var cols = [{ value: '', label: '(none)' }].concat(head.map(function (h, i) { return { value: String(i), label: h || 'Column ' + (i + 1) }; }));
      BANK_KEYS.forEach(function (k) {
        var d = HubUI.dropdown({ label: k[1], value: st.map[k[0]] === null ? '' : String(st.map[k[0]]), options: cols,
          onChange: function (v) { st.map[k[0]] = v === '' ? null : Number(v); rebuild(); drawPreview(); } });
        d.querySelector('select').name = 'map-' + k[0];
        g.appendChild(d);
      });
      var df = HubUI.dropdown({ label: 'Date format', value: st.map.dateFormat,
        options: ['MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'].map(function (f) { return { value: f, label: f }; }),
        onChange: function (v) { st.map.dateFormat = v; rebuild(); drawPreview(); } });
      df.querySelector('select').name = 'map-dateFormat';
      g.appendChild(df);
      mapEl.appendChild(g);
      var fl = el('label', 'bk-flip'), cb = el('input'); cb.type = 'checkbox'; cb.name = 'invert'; cb.checked = !!st.map.invert;
      cb.addEventListener('change', function () { st.map.invert = cb.checked; rebuild(); drawPreview(); });
      fl.appendChild(cb); fl.appendChild(el('span', '', 'Flip signs (card export: purchases are positive)'));
      mapEl.appendChild(fl);
    }
    function drawPreview() {
      if (!prevEl) return;
      clear(prevEl);
      if (st.unreadable) { prevEl.appendChild(el('p', 'bk-errs', 'This file couldn’t be read as CSV or OFX.')); prevEl.firstChild.setAttribute('role', 'alert'); return; }
      if (!st.parsed) return;
      var rows = st.parsed.rows, errs = st.parsed.errors;
      prevEl.appendChild(el('p', 'books-hint bk-ready', rows.length + (rows.length === 1 ? ' row ready' : ' rows ready')));
      if (rows.length) {
        prevEl.appendChild(HubUI.table({ sortKey: null, rows: rows.slice(0, 20).map(function (r) { return { date: r.date, description: r.description, amount: money(r.amount_cents) }; }),
          columns: [{ key: 'date', label: 'Date' }, { key: 'description', label: 'Description' }, { key: 'amount', label: 'Amount', align: 'right' }] }));
        prevEl.querySelectorAll('tbody tr').forEach(function (tr) { if (tr.children[1]) tr.children[1].className += ' bk-desc'; });
        if (rows.length > 20) prevEl.appendChild(el('p', 'books-hint', 'Showing the first 20 of ' + rows.length + ' rows.'));
      }
      if (errs.length) {
        var ul = el('ul', 'bk-errs'); ul.setAttribute('role', 'alert');
        errs.forEach(function (e) { ul.appendChild(el('li', '', 'Line ' + e.line + ': ' + (BANK_REASONS[e.reason] || e.reason))); });
        prevEl.appendChild(ul);
      }
      var go = el('div', 'bk-go'), btn = el('button', 'hub-btn primary', st.busy ? 'Importing…' : 'Import'); btn.type = 'button';
      var why = errs.length ? 'Fix the file: every row must be valid (nothing is imported otherwise).' : rows.length > BANK_MAX ? 'Split the file: at most ' + BANK_MAX + ' rows per import.' : !rows.length ? 'There are no rows to import.' : '';
      btn.disabled = !!why || st.busy;
      btn.addEventListener('click', doImport);
      go.appendChild(btn);
      if (why) go.appendChild(el('span', 'books-hint bk-why', why));
      prevEl.appendChild(go);
      if (st.importErr) { var er = el('p', 'bk-errs', st.importErr); er.setAttribute('role', 'alert'); prevEl.appendChild(er); }
    }
    function doImport() {
      var p = st.parsed;
      if (st.busy || !p || p.errors.length || !p.rows.length || p.rows.length > BANK_MAX) return;
      st.busy = true; st.importErr = ''; drawPreview();
      var acct = st.acct;
      Promise.resolve(c.rpc('import_bank_transactions', { entity: id, account: acct, source_format: st.fmt, rows: p.rows })).then(function (r) {
        if (id !== S.entityId) return;
        st.busy = false;
        if (!r || r.error) throw (r && r.error) || new Error('The server returned no answer');
        var d = Array.isArray(r.data) ? r.data[0] : r.data;
        if (!d || typeof d.inserted !== 'number') throw new Error('The server returned no answer');
        st.ok = 'Imported ' + d.inserted + ' new rows, skipped ' + (d.skipped || 0) + ' already imported.';
        st.open = false; drawOk(); drawPanel();
        if (acct === st.acct) load();
      }).catch(function (x) { st.busy = false; if (id !== S.entityId) return; st.importErr = msg(x); drawPreview(); });
    }
    load();
    return box;
  }

  /* ---------- Broker tab (I3b1): parse a broker CSV in the browser, map, mask, preview, import into staging (managers only). ---------- */
  var BROKER_FOOT = 'Files are read in your browser; only the rows above are stored. Account numbers are masked before upload. Nothing posts to the books from here.';
  var BROKER_REASONS = { date: 'the date is not valid in the chosen format', future: 'the date is in the future', kind: 'the action is not one we import',
    symbol: 'the symbol must be MSTR or STRC', quantity: 'the quantity is missing or not valid', amount: 'the amount is missing or not valid', zero: 'the amount is zero' };
  var BROKER_KEYS = [['date', 'Date'], ['kind', 'Action'], ['symbol', 'Symbol'], ['quantity', 'Quantity'], ['amount', 'Amount'], ['description', 'Description'], ['ref', 'Reference']];
  function qtyText(q) {  // signed, up to 8 decimals, trailing zeros removed
    if (q === null || q === undefined || q === '') return '';
    var n = Number(q);
    return isFinite(n) ? String(Number(n.toFixed(8))) : '';
  }
  function brokerView() {
    var box = el('div', 'books-view hub-scope bk-wrap'), id = S.entityId, c = client();
    var cash = bankCashAccounts();
    if (!cash.length) { box.appendChild(el('p', 'books-hint', 'No active cash account. Add one in Accounts.')); return box; }
    var st = { acct: cash[0].id, loading: true, err: '', rows: [], seq: 0, open: false, ok: '', table: null, map: null, parsed: null, unreadable: false, busy: false, importErr: '' };
    var bar = el('div', 'hub-toolbar books-bar'), okEl = el('p', 'bk-ok'), panelEl = el('div'), listEl = el('div', 'bk-list');
    okEl.setAttribute('role', 'status'); okEl.hidden = true;
    var importBtn = el('button', 'hub-btn primary', 'Import file'); importBtn.type = 'button';
    importBtn.addEventListener('click', function () { st.open = true; drawPanel(); });
    bar.appendChild(HubUI.dropdown({ label: 'Cash account', value: st.acct,
      options: cash.map(function (a) { return { value: a.id, label: a.code + ' ' + a.name }; }),
      onChange: function (v) { st.acct = v; st.ok = ''; drawOk(); load(); } }));
    bar.appendChild(importBtn);
    box.appendChild(bar); box.appendChild(okEl); box.appendChild(panelEl); box.appendChild(listEl);
    box.appendChild(el('p', 'books-hint', BROKER_FOOT));

    function drawOk() { okEl.textContent = st.ok; okEl.hidden = !st.ok; }
    function load() {
      var my = ++st.seq, acct = st.acct; st.loading = true; st.err = ''; drawList();
      Promise.resolve(c.from('broker_transaction_status').select('id,trade_date,kind,symbol,quantity,amount_cents,description,broker_ref,matched_entry_id')
        .eq('entity_id', id).eq('account_id', acct).order('trade_date', { ascending: false }).order('id', { ascending: false }).limit(BANK_LIMIT))
        .then(function (r) {
          if (my !== st.seq || id !== S.entityId) return;
          if (!r || r.error) throw (r && r.error) || new Error('The server returned no data');
          if (!Array.isArray(r.data)) throw new Error('The server returned no data');
          st.rows = r.data; st.loading = false; drawList();
        }).catch(function (x) { if (my !== st.seq || id !== S.entityId) return; st.err = msg(x); st.loading = false; drawList(); });
    }
    function drawList() {
      clear(listEl);
      if (st.loading) { listEl.appendChild(HubUI.skeleton({ rows: 5 })); return; }
      if (st.err) { listEl.appendChild(HubUI.errorState({ message: st.err, onRetry: load })); return; }
      if (!st.rows.length) {
        listEl.appendChild(HubUI.empty({ text: 'No broker rows yet. Import a CSV export from the broker.',
          action: { label: 'Import file', onClick: function () { st.open = true; drawPanel(); } } }));
        return;
      }
      var un = st.rows.filter(function (r) { return !r.matched_entry_id; }).length;
      listEl.appendChild(el('p', 'books-hint bk-count', st.rows.length + (st.rows.length === 1 ? ' row' : ' rows') + ' · ' + un + ' unmatched' + (st.rows.length === BANK_LIMIT ? '. Showing the latest ' + BANK_LIMIT + '.' : '')));
      listEl.appendChild(HubUI.table({ sortKey: null, rows: st.rows.map(function (r) {
        return { id: r.id, date: r.trade_date, kind: r.kind, symbol: r.symbol || '', quantity: qtyText(r.quantity), amount: money(r.amount_cents),
          description: r.description, status: r.matched_entry_id ? 'Matched' : 'Unmatched' };
      }), columns: [{ key: 'date', label: 'Date' }, { key: 'kind', label: 'Kind' }, { key: 'symbol', label: 'Symbol' }, { key: 'quantity', label: 'Quantity', align: 'right' },
        { key: 'amount', label: 'Amount', align: 'right' }, { key: 'description', label: 'Description' }, { key: 'status', label: 'Status' }] }));
      listEl.querySelectorAll('tbody tr').forEach(function (tr) { if (tr.children[5]) tr.children[5].className += ' bk-desc'; });
    }

    var mapEl = null, prevEl = null;
    function drawPanel() {
      clear(panelEl); mapEl = prevEl = null;
      st.table = null; st.map = null; st.parsed = null; st.unreadable = false; st.importErr = '';
      if (!st.open) return;
      var p = el('div', 'bk-panel'), lab = el('label', 'hub-field'), inp = el('input');
      lab.appendChild(el('span', '', 'Broker file (CSV)'));
      inp.type = 'file'; inp.accept = '.csv'; inp.name = 'brokerfile';
      inp.addEventListener('change', function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        var rd = f.text ? f.text() : new Promise(function (ok, ng) { var fr = new FileReader(); fr.onload = function () { ok(String(fr.result)); }; fr.onerror = ng; fr.readAsText(f); });
        rd.then(loadText, function () { st.table = null; st.parsed = null; st.unreadable = true; drawMap(); drawPreview(); });
      });
      lab.appendChild(inp); p.appendChild(lab);
      mapEl = el('div'); prevEl = el('div', 'bk-prev');
      p.appendChild(mapEl); p.appendChild(prevEl);
      var cancel = el('button', 'hub-btn ghost', 'Cancel'); cancel.type = 'button';
      cancel.addEventListener('click', function () { st.open = false; drawPanel(); });
      p.appendChild(cancel);
      panelEl.appendChild(p);
    }
    function loadText(text) {
      st.importErr = ''; st.unreadable = false; st.parsed = null; st.table = null; st.map = null;
      st.table = BankCore.parseCsv(text);
      if (!st.table.length) st.unreadable = true;
      else {
        var g = BrokerCore.guessColumns(st.table[0]), first = st.table[1] && g.date !== null ? String(st.table[1][g.date] || '') : '';
        st.map = { date: g.date, dateFormat: /^\d{4}-/.test(first) ? 'YYYY-MM-DD' : 'MM/DD/YYYY', kind: g.kind, symbol: g.symbol, quantity: g.quantity, amount: g.amount, description: g.description, ref: g.ref };
        rebuild();
      }
      drawMap(); drawPreview();
    }
    function rebuild() { st.parsed = BrokerCore.buildRows(st.table, st.map, today()); }
    function drawMap() {
      if (!mapEl) return;
      clear(mapEl);
      if (!st.table || !st.table.length) return;
      var g = el('div', 'bk-map'), head = st.table[0];
      var cols = [{ value: '', label: '(none)' }].concat(head.map(function (h, i) { return { value: String(i), label: h || 'Column ' + (i + 1) }; }));
      BROKER_KEYS.forEach(function (k) {
        var d = HubUI.dropdown({ label: k[1], value: st.map[k[0]] === null ? '' : String(st.map[k[0]]), options: cols,
          onChange: function (v) { st.map[k[0]] = v === '' ? null : Number(v); rebuild(); drawPreview(); } });
        d.querySelector('select').name = 'map-' + k[0];
        g.appendChild(d);
      });
      var df = HubUI.dropdown({ label: 'Date format', value: st.map.dateFormat,
        options: ['MM/DD/YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'].map(function (f) { return { value: f, label: f }; }),
        onChange: function (v) { st.map.dateFormat = v; rebuild(); drawPreview(); } });
      df.querySelector('select').name = 'map-dateFormat';
      g.appendChild(df);
      mapEl.appendChild(g);
    }
    function drawPreview() {
      if (!prevEl) return;
      clear(prevEl);
      if (st.unreadable) { var u = el('p', 'bk-errs', 'This file couldn’t be read as CSV.'); u.setAttribute('role', 'alert'); prevEl.appendChild(u); return; }
      if (!st.parsed) return;
      var rows = st.parsed.rows, errs = st.parsed.errors;
      prevEl.appendChild(el('p', 'books-hint bk-ready', rows.length + (rows.length === 1 ? ' row ready' : ' rows ready')));
      if (rows.length) {
        prevEl.appendChild(HubUI.table({ sortKey: null, rows: rows.slice(0, 20).map(function (r) {
          return { date: r.date, kind: r.kind, symbol: r.symbol || '', quantity: qtyText(r.quantity), amount: money(r.amount_cents), description: r.description };
        }), columns: [{ key: 'date', label: 'Date' }, { key: 'kind', label: 'Kind' }, { key: 'symbol', label: 'Symbol' }, { key: 'quantity', label: 'Quantity', align: 'right' },
          { key: 'amount', label: 'Amount', align: 'right' }, { key: 'description', label: 'Description' }] }));
        prevEl.querySelectorAll('tbody tr').forEach(function (tr) { if (tr.children[5]) tr.children[5].className += ' bk-desc'; });
        if (rows.length > 20) prevEl.appendChild(el('p', 'books-hint', 'Showing the first 20 of ' + rows.length + ' rows.'));
      }
      if (errs.length) {
        var ul = el('ul', 'bk-errs'); ul.setAttribute('role', 'alert');
        errs.forEach(function (e) { ul.appendChild(el('li', '', 'Line ' + e.line + ': ' + (BROKER_REASONS[e.reason] || e.reason))); });
        prevEl.appendChild(ul);
      }
      var go = el('div', 'bk-go'), btn = el('button', 'hub-btn primary', st.busy ? 'Importing…' : 'Import'); btn.type = 'button';
      var why = errs.length ? 'Fix the file: every row must be valid (nothing is imported otherwise).' : rows.length > BANK_MAX ? 'Split the file: at most ' + BANK_MAX + ' rows per import.' : !rows.length ? 'There are no rows to import.' : '';
      btn.disabled = !!why || st.busy;
      btn.addEventListener('click', doImport);
      go.appendChild(btn);
      if (why) go.appendChild(el('span', 'books-hint bk-why', why));
      prevEl.appendChild(go);
      if (st.importErr) { var er = el('p', 'bk-errs', st.importErr); er.setAttribute('role', 'alert'); prevEl.appendChild(er); }
    }
    function doImport() {
      var p = st.parsed;
      if (st.busy || !p || p.errors.length || !p.rows.length || p.rows.length > BANK_MAX) return;
      st.busy = true; st.importErr = ''; drawPreview();
      var acct = st.acct;
      Promise.resolve(c.rpc('import_broker_transactions', { entity: id, account: acct, source_format: 'csv', rows: p.rows })).then(function (r) {
        if (id !== S.entityId) return;
        st.busy = false;
        if (!r || r.error) throw (r && r.error) || new Error('The server returned no answer');
        var d = Array.isArray(r.data) ? r.data[0] : r.data;
        if (!d || typeof d.inserted !== 'number') throw new Error('The server returned no answer');
        st.ok = 'Imported ' + d.inserted + ' new rows, skipped ' + (d.skipped || 0) + ' already imported.';
        st.open = false; drawOk(); drawPanel();
        if (acct === st.acct) load();
      }).catch(function (x) { st.busy = false; if (id !== S.entityId) return; st.importErr = bankError(x); drawPreview(); });
    }
    load();
    return box;
  }

  /* ---------- Marks tab (D2): period-end fair-value marks. Records price_marks, drafts the remeasurement entry, the manager posts it. ---------- */
  function lastDayPrevMonth() { var n = new Date(), d = new Date(n.getFullYear(), n.getMonth(), 0); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function defaultClose(asset, date) {  // never guessed: data.js close on the date, else the last one before it, else null
    var data = window.COMPASS_DATA || {}, best = null;
    if (asset === 'BTC') best = BooksCore.closeOnOrBefore(data.history && data.history.dates, data.history && data.history.price, date);
    else { var m = data.markets && data.markets[asset]; best = BooksCore.closeOnOrBefore(m && m.daily && m.daily.dates, m && m.daily && m.daily.close, date); }
    return best;
  }
  function parsePrice(t) {
    var v = tidy(t);
    if (!/^\d+(\.\d{1,2})?$/.test(v) && !/^\.\d{1,2}$/.test(v)) return null;
    var n = Number(v);
    return n > 0 ? n : null;
  }
  function plainMarkError(e, what) {
    var t = msg(e);
    if (/only managers/i.test(t)) t = 'Your account is not a manager of this entity';
    else if (/not authenticated|jwt/i.test(t)) t = 'Your session expired. Sign in again, then retry';
    return t.replace(/\.$/, '');
  }
  function marksView() {
    var box = el('div', 'books-view hub-scope mk-wrap'), id = S.entityId, c = client(), e = entity();
    var st = { date: lastDayPrevMonth(), loading: true, err: '', rows: null, marks: {}, px: {}, pxDate: null, memo: '', memoEdited: false,
      busy: false, done: false, okMsg: '', errMsg: '', saved: {}, seq: 0 };
    function dateOk() { return /^\d{4}-\d{2}-\d{2}$/.test(st.date) && st.date <= today(); }
    function initPrices() {
      st.px = {}; st.saved = {};
      (st.rows || []).forEach(function (r) {
        if (!r.asset || st.px[r.asset]) return;
        var d = defaultClose(r.asset, st.date);
        st.px[r.asset] = d ? { text: (Math.round(d.price * 100) / 100).toFixed(2), src: 'data.js close ' + d.date } : { text: '', src: '' };
      });
    }
    function load(resetPrices) {
      var my = ++st.seq, date = st.date;
      st.loading = true; st.err = ''; draw();
      if (!dateOk()) { st.loading = false; st.rows = null; draw(); return; }
      var bal = Promise.resolve(c.rpc('account_balances', { entity: id, from_date: date, to_date: date }));
      var mk = Promise.resolve(c.from('price_marks').select('asset,as_of,price_usd,created_at').eq('entity_id', id).eq('as_of', date)).then(function (r) { return r && !r.error ? (r.data || []) : []; }, function () { return []; });
      Promise.all([bal, mk]).then(function (res) {
        if (my !== st.seq || id !== S.entityId) return;
        if (res[0] && res[0].error) throw res[0].error;
        st.rows = (res[0] && res[0].data) || [];
        // marks are never edited, only added: the newest one for an asset is the one in force
        st.marks = {}; res[1].slice().sort(function (x, y) { return String(x.created_at || '') < String(y.created_at || '') ? -1 : 1; })
          .forEach(function (m) { st.marks[m.asset] = m.price_usd; });
        if (resetPrices !== false) initPrices();
        st.loading = false; draw();
      }).catch(function (x) { if (my !== st.seq || id !== S.entityId) return; st.err = msg(x); st.loading = false; draw(); });
    }
    function pricesMap() { var m = {}; Object.keys(st.px).forEach(function (a) { m[a] = parsePrice(st.px[a].text); }); return m; }
    function field(label, node, cls) { var l = el('label', 'hub-field ' + (cls || '')); l.appendChild(el('span', '', label)); l.appendChild(node); return l; }

    var tools = el('div', 'hub-toolbar'), dIn = el('input'); dIn.type = 'date'; dIn.name = 'period_end'; dIn.value = st.date; dIn.max = today();
    dIn.addEventListener('change', function () {
      if (st.busy) { dIn.value = st.date; return; }
      st.date = dIn.value; st.done = false; st.okMsg = ''; st.errMsg = ''; st.memoEdited = false; load(true);
    });
    tools.appendChild(field('Period end', dIn));
    var body = el('div', 'mk-wrap');
    box.appendChild(tools); box.appendChild(body);

    function draw() {
      clear(body);
      if (!dateOk()) { body.appendChild(el('p', 'books-err', st.date ? 'The period end cannot be after today.' : 'Pick the period-end date.')); return; }
      if (st.loading) { body.appendChild(HubUI.skeleton({ rows: 4 })); return; }
      if (st.err) { body.appendChild(HubUI.errorState({ message: st.err, onRetry: function () { load(true); } })); return; }
      var rows = (st.rows || []).filter(function (r) { return r.type === 'asset' && r.asset && ((Number(r.qty_closing) || 0) !== 0 || cents(r.closing) !== 0); });
      if (!rows.length) { body.appendChild(HubUI.empty({ text: 'No asset holdings on this date.' })); return; }
      var cells = {}, tbody = el('tbody'), tfoot = el('tr', 'tr-total');
      var tbl = el('table', 'hub-table mk-table');
      var hr = el('tr');
      ['Asset', 'Account', 'Units', 'Book value', 'Price', 'Fair value', 'Adjustment'].forEach(function (h, i) { var th = el('th', i >= 2 ? 'num' : '', h); hr.appendChild(th); });
      var thead = el('thead'); thead.appendChild(hr); tbl.appendChild(thead);
      rows.forEach(function (r) {
        var tr = el('tr'), k = r.asset, ce = {};
        function td(label, cls, text) { var t = el('td', cls || '', text); t.setAttribute('data-label', label); tr.appendChild(t); return t; }
        td('Asset', '', k); td('Account', '', r.code + ' ' + r.name); td('Units', 'num', unitsText(Number(r.qty_closing) || 0)); td('Book value', 'num', money(cents(r.closing)));
        var pt = td('Price (USD)', 'num mk-px'), inp = el('input'); inp.type = 'text'; inp.inputMode = 'decimal'; inp.name = 'price-' + k; inp.autocomplete = 'off';
        inp.setAttribute('aria-label', k + ' price at ' + st.date); inp.value = st.px[k] ? st.px[k].text : '';
        inp.addEventListener('input', function () {
          st.px[k] = { text: inp.value, src: 'manual' }; st.done = false; st.okMsg = ''; st.errMsg = ''; refresh();
        });
        pt.appendChild(inp); ce.src = el('small'); ce.note = el('small', 'mk-note'); pt.appendChild(ce.src); pt.appendChild(ce.note);
        ce.fair = td('Fair value', 'num'); ce.adj = td('Adjustment', 'num');
        (cells[k] = cells[k] || []).push(ce); tbody.appendChild(tr);
      });
      tfoot.appendChild(el('td', '', 'Total'));
      for (var ei = 0; ei < 5; ei++) tfoot.appendChild(el('td', 'mk-e'));
      var tadj = el('td', 'num'); tfoot.appendChild(tadj);
      tfoot.children[6].setAttribute('data-label', 'Net adjustment'); 
      tbody.appendChild(tfoot); tbl.appendChild(tbody);
      var wrap = el('div', 'hub-table-wrap'); wrap.appendChild(tbl); body.appendChild(wrap);

      body.appendChild(el('h3', '', 'Draft entry'));
      var pv = el('table', 'hub-table mk-table mk-preview'), pvh = el('tr');
      ['Account', 'Debit', 'Credit'].forEach(function (h, i) { pvh.appendChild(el('th', i ? 'num' : '', h)); });
      var pvhead = el('thead'); pvhead.appendChild(pvh); pv.appendChild(pvhead);
      var pvb = el('tbody'); pv.appendChild(pvb);
      var pvw = el('div', 'hub-table-wrap'); pvw.appendChild(pv); body.appendChild(pvw);
      var gainMsg = el('p', 'books-err'); gainMsg.setAttribute('role', 'alert'); body.appendChild(gainMsg);

      var mIn = el('input'); mIn.type = 'text'; mIn.name = 'memo'; mIn.autocomplete = 'off';
      mIn.addEventListener('input', function () { st.memo = mIn.value; st.memoEdited = true; refresh(); });
      body.appendChild(field('Memo', mIn, 'mk-memo'));
      var actions = el('div', 'mk-actions'), why = el('p', 'books-why'), btn = el('button', 'hub-btn primary', 'Record marks and post');
      btn.type = 'button';
      var ok = el('p', 'mk-ok'); ok.setAttribute('role', 'status');
      var perr = el('p', 'books-err'); perr.setAttribute('role', 'alert');
      actions.appendChild(btn); actions.appendChild(why); actions.appendChild(ok); actions.appendChild(perr); body.appendChild(actions);
      body.appendChild(el('p', 'books-hint', 'Prices come from the dashboard data (last close on or before the date) and can be edited. Posting records one price mark per asset, then one fair-value entry. Closing the period comes later (D3). A wrong mark is fixed by a reversal in the Journal.'));

      var cur = null;
      function acctLabel(aid) { var a = acctById(aid); return a ? a.code + ' ' + a.name : aid; }
      function refresh() {
        var pm = pricesMap(), dr = BooksCore.remeasurementDraft(st.rows, pm, S.accounts), net = 0, byA = {};
        dr.rows.forEach(function (r) { byA[r.asset] = byA[r.asset] || []; byA[r.asset].push(r); });
        Object.keys(cells).forEach(function (k) {
          var p = st.px[k] || { text: '', src: '' }, txt = String(p.text).trim();
          cells[k].forEach(function (ce, ix) {
            var r = byA[k] && byA[k][ix];
            if (r && r.price !== null) {
              ce.fair.textContent = money(cents(r.fairValue)); ce.adj.textContent = signed(cents(r.adjustment)); net += cents(r.adjustment);
              ce.adj.className = 'num' + (r.adjustment > 0 ? ' up' : r.adjustment < 0 ? ' dn' : '');
            } else { ce.fair.textContent = '—'; ce.adj.textContent = '—'; ce.adj.className = 'num'; }
            ce.src.textContent = txt === '' ? '' : p.src;
            var note = '';
            if (txt === '') note = 'Enter a price';
            else if (parsePrice(txt) === null) { note = 'Enter a price above 0 with up to 2 decimals'; }
            if (st.marks[k] !== undefined) note += (note ? ' · ' : '') + 'Already marked at $' + money(cents(st.marks[k])) + ' on this date';
            ce.note.textContent = note; ce.note.className = txt !== '' && parsePrice(txt) === null ? 'mk-note mk-bad' : 'mk-note';
          });
        });
        tadj.textContent = signed(net); tadj.className = 'num' + (net > 0 ? ' up' : net < 0 ? ' dn' : '');
        clear(pvb);
        dr.lines.forEach(function (l) {
          var tr = el('tr'), a = el('td', '', acctLabel(l.account_id)); a.setAttribute('data-label', 'Account'); tr.appendChild(a);
          var d = el('td', 'num', l.debit === null ? '' : money(cents(l.debit))); d.setAttribute('data-label', 'Debit'); tr.appendChild(d);
          var cr = el('td', 'num', l.credit === null ? '' : money(cents(l.credit))); cr.setAttribute('data-label', 'Credit'); tr.appendChild(cr);
          pvb.appendChild(tr);
        });
        if (dr.lines.length) {
          var tt = el('tr', 'tr-total'); tt.appendChild(el('td', '', 'Total'));
          tt.appendChild(el('td', 'num', money(cents(dr.totalDebits)))); tt.appendChild(el('td', 'num', money(cents(dr.totalCredits)))); pvb.appendChild(tt);
        } else {
          var em = el('tr'), ec = el('td', '', dr.missing.length ? 'Enter a price to see the entry.' : 'No entry needed: book value already equals fair value.'); ec.colSpan = 3; em.appendChild(ec); pvb.appendChild(em);
        }
        pvw.hidden = false;
        var gm = dr.missingAccounts.map(function (code) {
          var as = dr.rows.filter(function (r) { return r.gainCode === code; }).map(function (r) { return r.asset; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
          return 'Add account ' + code + ' before marking ' + as.join(' and ');
        });
        gainMsg.textContent = gm.join('. '); gainMsg.hidden = !gm.length;
        if (!st.memoEdited) st.memo = 'Fair-value remeasurement as of ' + st.date;
        if (mIn.value !== st.memo) mIn.value = st.memo;
        var reason = '';
        if (dr.missing.length) reason = 'Enter a price for ' + dr.missing.join(' and ') + '.';
        else if (gm.length) reason = gm.join('. ') + '.';
        else if (st.memo.trim().length > 200) reason = 'Memo can be at most 200 characters.';
        else if (st.done) reason = '';
        why.textContent = reason; why.hidden = !reason;
        ok.textContent = st.okMsg; ok.hidden = !st.okMsg;
        perr.textContent = st.errMsg; perr.hidden = !st.errMsg;
        btn.disabled = st.busy || st.done || !!reason;
        cur = { dr: dr, pm: pm };
      }
      btn.addEventListener('click', function () {
        if (st.busy || st.done || !cur) return;
        refresh();
        if (btn.disabled) return;
        st.busy = true; st.okMsg = ''; st.errMsg = ''; refresh();
        var dr = cur.dr, date = st.date, memo = st.memo.trim(), todo = dr.rows.filter(function (r, i, all) { return r.price !== null && all.map(function (x) { return x.asset; }).indexOf(r.asset) === i; });
        function markNext(i) {
          if (i >= todo.length) return Promise.resolve();
          var r = todo[i], prev = st.saved[r.asset];
          if (prev && prev.date === date && prev.price === r.price) return markNext(i + 1);
          var src = st.px[r.asset].src;
          return Promise.resolve(c.rpc('record_price_mark', { entity: id, asset: r.asset, as_of: date, price_usd: r.price, source: src })).then(function (res) {
            if (res && res.error) throw res.error;
            st.saved[r.asset] = { date: date, price: r.price, id: res && res.data };
            return markNext(i + 1);
          }).catch(function (x) { x.markStep = r.asset; throw x; });
        }
        markNext(0).then(function () {
          if (!dr.lines.length) return { none: true };
          var lines = dr.lines.map(function (l) { return { account_id: l.account_id, debit: l.debit === null ? null : money(cents(l.debit)).replace(/,/g, ''), credit: l.credit === null ? null : money(cents(l.credit)).replace(/,/g, ''), memo: l.memo }; });
          return Promise.resolve(c.rpc('post_entry', { entity: id, entry_date: date, memo: memo || null, lines: lines, source: 'fv_mark' })).then(function (res) {
            if (res && res.error) throw res.error;
            if (!res || !res.data) throw new Error('The server did not confirm the entry');
            return { none: false };
          }).catch(function (x) { x.entryStep = true; throw x; });
        }).then(function (o) {
          st.busy = false;
          S.jview = null; S.sview = null; S.trview = null; S.tview = null;
          if (id !== S.entityId) return;
          st.done = true;
          st.okMsg = o.none ? 'Marks recorded. Book value already equals fair value; no entry needed.' : 'Posted. Treasury and Statements now show the marked values.';
          st.saved = {};
          load(false);
        }).catch(function (x) {
          st.busy = false;
          if (id !== S.entityId) return;
          var what = plainMarkError(x);
          if (x && x.entryStep && Object.keys(st.saved).length) st.errMsg = 'Marks saved; the entry was not posted: ' + what + '. Nothing else changed.';
          else if (x && x.markStep) st.errMsg = 'Could not record the ' + x.markStep + ' mark: ' + what + '. No entry was posted.' + (Object.keys(st.saved).length ? ' Marks already saved will not be sent again.' : '');
          else st.errMsg = 'Could not post the entry: ' + what + '. Nothing else changed.';
          refresh();
        });
      });
      refresh();
    }
    load(true);
    return box;
  }

  /* ---------- Close tab (D3): month-end checklist, then close_period. Managers only. Closes are append-only: no reopen. ---------- */
  function addDays(iso, n) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function monthEnd(iso) { var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1], 0)); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function defaultCloseDate() { var lc = lastClose(); return lc ? monthEnd(addDays(lc, 1)) : lastDayPrevMonth(); }
  function closerName(uid) {
    if (!uid) return 'unknown';
    var m = (S.members || []).filter(function (x) { return x.id === uid; })[0];
    if (m && m.name) return m.name;
    return user && user.id === uid ? 'you' : String(uid).slice(0, 8);
  }
  function localStamp(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function closeView() {
    var box = el('div', 'books-view hub-scope cl-wrap'), id = S.entityId, c = client();
    var st = { date: '', loading: true, err: '', check: null, closes: S.closes, closesErr: '', closesLoading: S.closes === null, confirm: false, busy: false, okMsg: '', errMsg: '', seq: 0 };
    var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    function field(label, node) { var l = el('label', 'hub-field'); l.appendChild(el('span', '', label)); l.appendChild(node); return l; }
    function reason() {
      var lc = lastClose();
      if (!DATE_RE.test(st.date)) return 'Pick the period-end date.';
      if (st.date > today()) return 'The period end cannot be after today.';
      if (lc && st.date <= lc) return 'Books are already closed through ' + lc + '. Pick a later date.';
      if (st.loading) return 'Checking the books.';
      if (st.err) return 'The checklist could not be read.';
      if (st.check && !st.check.ok) return 'Fix the failed items above first.';
      return '';
    }
    function loadCloses2() {
      st.closesLoading = true; st.closesErr = ''; draw();
      return fetchCloses(id).then(function (rows) {
        if (id !== S.entityId) return;
        S.closes = rows; st.closes = rows; st.closesLoading = false;
      }).catch(function (e) { if (id !== S.entityId) return; st.closesErr = msg(e); st.closesLoading = false; });
    }
    function load() {
      var my = ++st.seq, date = st.date;
      st.check = null; st.err = '';
      if (!DATE_RE.test(date) || date > today()) { st.loading = false; draw(); return; }
      st.loading = true; draw();
      var bal = Promise.resolve(c.rpc('account_balances', { entity: id, from_date: date, to_date: date }));
      var mk = Promise.resolve(c.from('price_marks').select('asset,as_of,price_usd,source,created_at').eq('entity_id', id).eq('as_of', date).order('created_at', { ascending: true }));
      Promise.all([bal, mk]).then(function (res) {
        if (my !== st.seq || id !== S.entityId) return;
        if (res[0] && res[0].error) throw res[0].error;
        if (res[1] && res[1].error) throw res[1].error;
        if (!res[0] || !Array.isArray(res[0].data) || !res[1] || !Array.isArray(res[1].data)) throw new Error('The server returned no data');
        st.check = BooksCore.closeChecklist(res[0].data, res[1].data, date);
        st.loading = false; draw();
      }).catch(function (x) { if (my !== st.seq || id !== S.entityId) return; st.err = msg(x); st.loading = false; draw(); });
    }
    function init() {
      st.date = defaultCloseDate(); st.confirm = false;
      if (S.closes === null) loadCloses2().then(function () { st.date = defaultCloseDate(); load(); });
      else load();
    }
    var tools = el('div', 'hub-toolbar'), dIn = el('input'); dIn.type = 'date'; dIn.name = 'period_end'; dIn.max = today();
    dIn.addEventListener('change', function () {
      if (st.busy) { dIn.value = st.date; return; }
      st.date = dIn.value; st.confirm = false; st.okMsg = ''; st.errMsg = ''; load();
    });
    tools.appendChild(field('Period end', dIn));
    var body = el('div', 'cl-wrap');
    box.appendChild(tools); box.appendChild(body);
    function draw() {
      clear(body);
      if (dIn.value !== st.date) dIn.value = st.date;
      if (st.closesLoading && !st.closes) { body.appendChild(HubUI.skeleton({ rows: 3 })); return; }
      if (st.closesErr && !st.closes) { body.appendChild(HubUI.errorState({ message: st.closesErr, onRetry: function () { init(); } })); return; }
      var lc = lastClose();
      body.appendChild(el('p', 'books-hint', lc ? 'Books are closed through ' + lc + '.' : 'No periods are closed yet.'));
      var rs = reason();
      if (st.loading) body.appendChild(HubUI.skeleton({ rows: 3 }));
      else if (st.err) body.appendChild(HubUI.errorState({ message: st.err, onRetry: function () { load(); } }));
      else if (st.check) {
        body.appendChild(el('h3', '', 'Checklist for ' + st.date));
        var ul = el('ul', 'cl-list');
        st.check.items.forEach(function (it) {
          var li = el('li', 'cl-item ' + (it.pass ? 'ok' : 'bad')); li.setAttribute('data-id', it.id);
          var m = el('span', 'cl-mark', it.pass ? '\u2713' : '\u2717'); m.setAttribute('aria-label', it.pass ? 'Passed' : 'Failed');
          li.appendChild(m); li.appendChild(el('span', 'cl-text', it.text)); ul.appendChild(li);
        });
        body.appendChild(ul);
        if (st.check.items.some(function (it) { return !it.pass && (it.id === 'marks' || it.id === 'fv'); })) {
          var ml = el('button', 'hub-btn', 'Open Marks tab'); ml.type = 'button';
          ml.addEventListener('click', function () { location.hash = '#/books/marks'; });
          body.appendChild(ml);
        }
      }
      var acts = el('div', 'cl-actions');
      var btn = el('button', 'hub-btn primary', 'Close period through ' + st.date); btn.type = 'button'; btn.name = 'close';
      btn.disabled = st.busy || !!rs || st.confirm;
      acts.appendChild(btn);
      if (rs) acts.appendChild(el('p', 'books-why', rs));
      var cf = el('div', 'cl-confirm'); cf.hidden = !st.confirm;
      cf.appendChild(el('p', '', 'Entries dated on or before ' + st.date + ' will be locked. Corrections after this are reversals dated after it.'));
      var go2 = el('button', 'hub-btn primary', st.busy ? 'Closing…' : 'Confirm close'); go2.type = 'button'; go2.name = 'confirm'; go2.disabled = st.busy;
      var no = el('button', 'hub-btn ghost', 'Cancel'); no.type = 'button'; no.disabled = st.busy;
      var ra = el('div', 'books-revacts'); ra.appendChild(go2); ra.appendChild(no); cf.appendChild(ra);
      acts.appendChild(cf);
      var ok = el('p', 'books-ok', st.okMsg); ok.setAttribute('role', 'status'); ok.hidden = !st.okMsg; acts.appendChild(ok);
      var er = el('p', 'books-err', st.errMsg); er.setAttribute('role', 'alert'); er.hidden = !st.errMsg; acts.appendChild(er);
      body.appendChild(acts);
      btn.addEventListener('click', function () { if (st.busy || reason()) return; st.confirm = true; st.okMsg = ''; st.errMsg = ''; draw(); go2.focus(); });
      no.addEventListener('click', function () { if (st.busy) return; st.confirm = false; draw(); });
      go2.addEventListener('click', function () {
        if (st.busy || reason()) return;
        st.busy = true; go2.disabled = true; no.disabled = true; go2.textContent = 'Closing…';
        var date = st.date;
        Promise.resolve(c.rpc('close_period', { entity: id, period_end: date })).then(function (r) {
          if (r && r.error) throw r.error;
          if (id !== S.entityId) return;
          return fetchCloses(id).catch(function () { return null; }).then(function (rows) {
            st.busy = false; st.confirm = false; st.okMsg = 'Closed through ' + date + '.';
            if (rows) { S.closes = rows; st.closes = rows; }
            else { S.closes = [{ period_end: date, closed_by: user && user.id, closed_at: new Date().toISOString() }].concat(S.closes || []); st.closes = S.closes; }
            S.jview = null; S.sview = null; S.trview = null; S.tview = null; S.mview = null; S.lview = null;  // rebuilt next time they open
            st.date = defaultCloseDate(); load(); render();
          });
        }).catch(function (e) {
          if (id !== S.entityId) { st.busy = false; return; }
          // the answer may have been lost after the server committed: look before saying nothing was locked
          return fetchCloses(id).catch(function () { return null; }).then(function (rows) {
          st.busy = false;
          if (rows) { S.closes = rows; st.closes = rows; }
          if (rows && rows.some(function (x) { return x.period_end === date; })) {
            st.confirm = false; st.okMsg = 'Closed through ' + date + '.'; S.jview = null; S.sview = null; S.trview = null; S.tview = null; S.mview = null; S.lview = null;
            st.date = defaultCloseDate(); load(); render(); return;
          }
          var t = msg(e);
          if (/only managers/i.test(t)) t = 'Your account is not a manager of this entity';
          else if (/not authenticated|jwt/i.test(t)) t = 'Your session expired. Sign in again, then retry';
          st.confirm = false; st.errMsg = 'Could not close the period: ' + t.replace(/\.$/, '') + '. Nothing was locked.' + (rows ? '' : ' If you are unsure, check the closed periods below after reloading.'); draw();
          });
        });
      });
      body.appendChild(el('h3', '', 'Closed periods'));
      var hist = S.closes || st.closes;
      if (!hist || !hist.length) body.appendChild(HubUI.empty({ text: 'No periods closed yet.' }));
      else body.appendChild(HubUI.table({ sortKey: 'period_end', sortDir: 'desc',
        columns: [{ key: 'period_end', label: 'Period end' }, { key: 'closed_at', label: 'Closed at' }, { key: 'closed_by', label: 'Closed by' }],
        rows: hist.map(function (x) { return { period_end: x.period_end, closed_at: localStamp(x.closed_at), closed_by: closerName(x.closed_by) }; }) }));
      body.appendChild(el('p', 'books-hint', 'Closing locks the books through the period end. Closes are permanent: a correction is a reversal dated after the close. Income allocation at close comes later.'));
    }
    S.refreshClose = function () { if (document.body.contains(box)) draw(); };
    init();
    return box;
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
      if (S.refreshClose) S.refreshClose();
      if (S.refreshActivity) S.refreshActivity();
    }).catch(function (e) { if (my === S.seq) { S.members = []; S.membersErr = msg(e); if (S.refreshPanel) S.refreshPanel(); } });
  }

  /* ---------- period closes (D3): the banner on Journal / New entry / Statements reads these for every entity member ---------- */
  function fetchCloses(id) {
    return Promise.resolve(client().from('period_closes').select('period_end,closed_by,closed_at').eq('entity_id', id).order('period_end', { ascending: false })).then(function (r) {
      if (r && r.error) throw r.error;
      return ((r && r.data) || []).slice().sort(function (a, b) { return a.period_end < b.period_end ? 1 : a.period_end > b.period_end ? -1 : 0; });
    });
  }
  function lastClose() { return S.closes && S.closes.length ? S.closes[0].period_end : null; }
  function loadCloses(id, my) {
    fetchCloses(id).then(function (rows) {
      if (my !== S.seq || id !== S.entityId) return;
      S.closes = rows;
      if (rows.length) render();
    }).catch(function () { /* no banner when the closes cannot be read; the server still enforces the lock */ });
  }
  function closedBanner() {
    var lc = lastClose();
    if (!lc) return null;
    var b = el('p', 'books-banner', 'Books closed through ' + lc + '. Entries on or before that date are locked.');
    b.setAttribute('role', 'status');
    return b;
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
      // units move with the money: a sale (credit) takes units out, a purchase (debit) adds them
      var q = isNum(l.quantity) ? Number(l.quantity) : 0;
      if (q > 0 && l.credit !== null && l.debit === null) errs.push(p + 'units leaving the account need a minus sign, like -' + l.quantity);
      if (q < 0 && l.debit !== null && l.credit === null) errs.push(p + 'units coming into the account must be a positive number');
      if (l.quantity !== null && (!isNum(l.quantity) || decimals(l.quantity) > 8)) errs.push(p + 'quantity must be a number with at most 8 decimals');
      if (l.tag !== null && l.tag.length > 64) errs.push(p + 'tag can be at most 64 characters');
    });
    var memo = f.memo.trim();
    if (memo.length > 200) errs.push('Memo can be at most 200 characters');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) errs.push('Pick a date for the entry');
    else if (f.date > today()) errs.push('The date is in the future. Post the entry on or after the day it happens');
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
    // a warning, not a block: entries can be posted out of order, so a sale may be typed before its purchase
    var short = el('p', 'books-short'); short.setAttribute('role', 'status'); short.hidden = true;
    var held = {};  // date -> account_balances rows (null while loading or if the read failed)
    function checkHeld() {
      var out = {};
      last.lines.forEach(function (l) {
        var a = acctById(l.account_id);
        if (hasAsset(a) && isNum(l.quantity) && Number(l.quantity) !== 0) out[a.code] = (out[a.code] || 0) + Math.round(Number(l.quantity) * 1e8);
      });
      var codes = Object.keys(out).filter(function (k) { return out[k] < 0; }), date = f.date, c = client();
      if (!codes.length || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !c) { short.hidden = true; return; }
      if (!(date in held)) {
        held[date] = null;
        Promise.resolve(c.rpc('account_balances', { entity: id, from_date: date, to_date: date })).then(function (r) {
          if (!r || r.error || !Array.isArray(r.data)) return;
          held[date] = r.data; if (id === S.entityId) checkHeld();
        }, function () { /* no warning if the balances cannot be read */ });
      }
      var msgs = [];
      if (held[date]) codes.forEach(function (k) {
        var row = held[date].filter(function (r) { return r.code === k; })[0], have = row ? Math.round((Number(row.qty_closing) || 0) * 1e8) : 0;
        if (have + out[k] < 0) msgs.push('This takes more ' + (row && row.asset || 'units') + ' than account ' + k + ' holds on ' + date + ' (' + unitsText(have / 1e8) + ' held). Check the quantity and the date.');
      });
      short.textContent = msgs.join(' '); short.hidden = !msgs.length;
    }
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
    var dateIn = input('date', f.date, 'date', function (v) { f.date = v; }); dateIn.max = today();
    head.appendChild(field('Date', dateIn));
    var memoIn = input('text', f.memo, 'memo', function (v) { f.memo = v; }); memoIn.className = 'wide';
    head.appendChild(field('Memo', memoIn, 'grow'));
    head.appendChild(field('Basis', select(BASES.map(function (b) { return { value: b, label: b }; }), f.basis, 'basis', function (v) { f.basis = v; })));
    if (S.bankLink && S.bankLink.entity === id) {
      var from = el('p', 'books-hint bk-from'); from.setAttribute('role', 'status');
      from.appendChild(document.createTextNode('From bank row ' + S.bankLink.date + ' ' + S.bankLink.desc + ' ' + money(S.bankLink.cents) + '. Posting matches it. '));
      var fc = el('button', 'hub-btn ghost', 'Cancel'); fc.type = 'button';
      fc.addEventListener('click', function () { S.bankLink = null; S.form = blankForm(); S.postErr = ''; if (S.refreshPanel) S.refreshPanel(); });
      from.appendChild(fc); form.appendChild(from);
    }
    form.appendChild(head);
    var lockNote = el('p', 'books-locked'); lockNote.setAttribute('role', 'status');
    form.appendChild(lockNote);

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
      var lcd = lastClose(), locked = !!lcd && /^\d{4}-\d{2}-\d{2}$/.test(f.date) && f.date <= lcd;
      lockNote.textContent = locked ? 'Books are closed through ' + lcd + '. Entries on or before that date are locked, so pick a later date.' : '';
      lockNote.hidden = !locked;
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
      checkHeld();
    }
    form.appendChild(short); form.appendChild(btn); form.appendChild(status); form.appendChild(perr);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (S.posting) return;
      form.classList.add('touched');
      refresh();
      if (!last.ok) { if (why.scrollIntoView) why.scrollIntoView({ block: 'nearest' }); return; }
      var c = client(); if (!c) return;
      S.posting = true; S.postMsg = ''; S.postErr = ''; btn.disabled = true; status.hidden = true; perr.hidden = true;
      var sentLink = S.bankLink;  // the link as it was when Post was clicked
      var args = { entity: id, entry_date: f.date, memo: f.memo.trim() || null, lines: last.lines, source: 'manual', basis: f.basis };
      Promise.resolve(c.rpc('post_entry', args)).then(function (r) {
        if (r && r.error) throw r.error;
        if (!r || !r.data) throw new Error('The server did not confirm the entry');
        var newId = String(r.data), link = S.bankLink === sentLink ? sentLink : null, short = newId.slice(0, 8);  // Cancel or another Make entry while posting: no match
        if (id !== S.entityId) { S.posting = false; return; }
        if (link) S.bankLink = null;  // cleared after either outcome
        var done = link && link.entity === id
          ? Promise.resolve().then(function () { return c.rpc('match_bank_transaction', { txn: link.txn, entry: newId }); }).then(function (m) {
            if (m && m.error) throw m.error;
            return 'Posted entry ' + short + ' and matched it to the bank row.';
          }).catch(function (e) { return 'Posted entry ' + short + '. Not matched: ' + bankError(e).replace(/\.$/, '') + '.'; })
          : Promise.resolve('Posted entry ' + short + '.');
        return done.then(function (text) {
          S.posting = false;
          if (id !== S.entityId) return;
          S.postMsg = text;
          S.newOpen = false; S.detailId = null;
          S.form = blankForm(f.date);
          if (link) S.bview = null;  // the Bank view is rebuilt the next time it opens
          S.jview = { entityId: S.entityId, node: journalView() };  // re-runs the journal query now
          S.sview = null; S.tview = null; S.trview = null; S.mview = null; S.lview = null;  // statements and the stress test are rebuilt (and refetched) next time they are opened
          render();
        });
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
    var t = HubUI.tabs({ active: tab, tabs: TABS.filter(function (x) { return !x.off && (!x.mgr || S.manager); }).map(function (x) { return { id: x.id, label: x.label }; }),
      onChange: function (id) { if (!isOff(id)) location.hash = '#/books/' + id; } });
    TABS.forEach(function (x) {
      if (!x.off) return;
      var b = t.querySelector('[data-id="' + x.id + '"]');
      if (b) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
    });
    root.appendChild(t);
    if (!S.accountsReady) root.appendChild(HubUI.skeleton({ rows: 6 }));
    else if (tab === 'journal') {
      var bn = closedBanner(); if (bn) root.appendChild(bn);
      // keep the built journal view (picker, results, expanded entry) across unrelated re-renders
      if (!S.jview || S.jview.entityId !== S.entityId) S.jview = { entityId: S.entityId, node: journalView() };
      root.appendChild(S.jview.node);
    } else if (tab === 'statements') {
      var bn2 = closedBanner(); if (bn2) root.appendChild(bn2);
      if (!S.sview || S.sview.entityId !== S.entityId) S.sview = { entityId: S.entityId, node: statementsView() };
      root.appendChild(S.sview.node);
    } else if (tab === 'treasury') {
      if (!S.trview || S.trview.entityId !== S.entityId) S.trview = { entityId: S.entityId, node: treasuryView() };
      root.appendChild(S.trview.node);
    } else if (tab === 'marks') {
      if (!S.mview || S.mview.entityId !== S.entityId) S.mview = { entityId: S.entityId, node: marksView() };
      root.appendChild(S.mview.node);
    } else if (tab === 'lots') {
      if (!S.lview || S.lview.entityId !== S.entityId) S.lview = { entityId: S.entityId, node: lotsView() };
      root.appendChild(S.lview.node);
    } else if (tab === 'bank') {
      var bkKey = bankCashAccounts().map(function (a) { return a.id; }).join(',');  // a new or deactivated cash account rebuilds the view
      if (!S.bview || S.bview.entityId !== S.entityId || S.bview.key !== bkKey) S.bview = { entityId: S.entityId, key: bkKey, node: bankView() };
      root.appendChild(S.bview.node);
    } else if (tab === 'broker') {
      var brKey = bankCashAccounts().map(function (a) { return a.id; }).join(',');
      if (!S.brview || S.brview.entityId !== S.entityId || S.brview.key !== brKey) S.brview = { entityId: S.entityId, key: brKey, node: brokerView() };
      root.appendChild(S.brview.node);
    } else if (tab === 'close') {
      if (!S.cview || S.cview.entityId !== S.entityId) S.cview = { entityId: S.entityId, node: closeView() };
      root.appendChild(S.cview.node);
    } else if (tab === 'activity') {
      if (!S.aview || S.aview.entityId !== S.entityId) S.aview = { entityId: S.entityId, node: activityView() };
      root.appendChild(S.aview.node);
    } else if (tab === 'capital') {
      if (!S.capview || S.capview.entityId !== S.entityId) S.capview = { entityId: S.entityId, node: capitalView() };
      root.appendChild(S.capview.node);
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
    if ((t === 'marks' || t === 'lots' || t === 'bank' || t === 'broker' || t === 'close' || t === 'activity') && S.accountsReady && !S.manager) return 'statements';  // managers only
    if (!t) return S.manager || !S.accountsReady ? 'journal' : 'statements';
    return t;
  }
  function isOff(id) { return TABS.some(function (x) { return x.id === id && x.off; }); }


  /* ---------- Activity (S1a): the entity's audit_log, read-only, managers only ---------- */
  var ACT_LABELS = {
    entry_posted: 'Entry posted', account_added: 'Account added', price_mark_recorded: 'Price mark recorded', period_closed: 'Period closed',
    bank_imported: 'Bank file imported', compliance_item_added: 'Compliance item added', compliance_item_completed: 'Compliance item updated',
    entity_record_added: 'Entity record added', approval_opened: 'Approval opened', approval_closed: 'Approval closed', vote_cast: 'Vote cast',
    document_registered: 'Document uploaded', document_linked: 'Document attached', member_added: 'Member added'
  };
  var ACT_BOOKS = { entry_posted: 1, account_added: 1, price_mark_recorded: 1, period_closed: 1, bank_imported: 1 };
  var ACT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // the only details keys that may reach the screen or the CSV, in display order; 'd' = date label, 'u' = USD, 'raw' = shown as is, else underscores become spaces
  var ACT_KEYS = [['entry_date', 'd'], ['basis'], ['source'], ['code', 'raw'], ['asset', 'raw'], ['as_of', 'd'], ['price_usd', 'u'], ['period_end', 'd'], ['category'],
    ['due_date', 'd'], ['status'], ['completed_on', 'd'], ['kind'], ['method'], ['vote'], ['role'], ['target_kind']];
  var ACT_LIMIT = 500;

  function actionLabel(a) {
    a = String(a === null || a === undefined ? '' : a);
    if (ACT_LABELS.hasOwnProperty(a)) return ACT_LABELS[a];
    var t = a.replace(/_/g, ' ').trim();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  function actionGroup(a) {
    a = String(a === null || a === undefined ? '' : a);
    if (ACT_BOOKS.hasOwnProperty(a)) return 'books';
    if (/^compliance_/.test(a) || a === 'entity_record_added' || /^approval_/.test(a) || a === 'vote_cast') return 'tax';
    if (/^document_/.test(a)) return 'documents';
    if (a === 'member_added') return 'members';
    return 'other';
  }
  function actDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v));
    return m && +m[2] >= 1 && +m[2] <= 12 ? ACT_MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : String(v);
  }
  function actUsd(v) { var c = cents(v); return (c < 0 ? '-' : '') + '$' + money(Math.abs(c)); }
  function detailText(row) {
    var d = row && row.details;
    if (!d || typeof d !== 'object') return '';
    var out = [];
    ACT_KEYS.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(d, k[0])) return;
      var v = d[k[0]];
      if (v === null || v === undefined || v === '' || typeof v === 'object') return;
      out.push(k[1] === 'd' ? actDate(v) : k[1] === 'u' ? actUsd(v) : k[1] === 'raw' ? String(v) : String(v).replace(/_/g, ' '));
    });
    return out.join(' · ');
  }
  function filterActivity(rows, group) {
    return group === 'all' || !group ? (rows || []).slice() : (rows || []).filter(function (r) { return actionGroup(r.action) === group; });
  }
  function actWho(actor, names) { return (actor && names && names[actor]) || 'System'; }
  function csvActivity(rows, names) {
    return (rows || []).map(function (r) {
      return { when: r.at, who: actWho(r.actor, names), action: actionLabel(r.action), object_type: r.object_type || '', object_id: r.object_id || '', details: detailText(r) };
    });
  }
  function actStamp(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(), h12 = h % 12 === 0 ? 12 : h % 12;
    return ACT_MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear() + ', ' + h12 + ':' + pad2(d.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function dayAfter(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd), d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 1));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  window.HubActivity = { actionLabel: actionLabel, actionGroup: actionGroup, detailText: detailText, filterRows: filterActivity, csvRows: csvActivity };

  function activityView() {
    var box = el('div', 'books-view books-act');
    if (!S.manager) { box.appendChild(el('p', 'books-note', 'The activity log is visible to the entity’s managers.')); return box; }
    var e = entity(), id = S.entityId;
    var spec = S.aperiod && S.aperiod.spec ? S.aperiod.spec : thisMonth();
    var range = HubUI.periodRange(spec);
    S.aperiod = { spec: spec, from: range.from, to: range.to };
    var st = { rows: [], group: 'all', error: '', loading: true, seq: 0 };
    var top = el('div', 'books-bar act-top');
    top.appendChild(HubUI.periodPicker({ value: spec, onChange: function (r) { S.aperiod = { spec: { from: r.from, to: r.to }, from: r.from, to: r.to }; load(); } }));
    top.appendChild(HubUI.dropdown({ label: 'Kind', value: 'all', onChange: function (v) { st.group = v; draw(); },
      options: [{ value: 'all', label: 'All' }, { value: 'books', label: 'Books' }, { value: 'tax', label: 'Tax & legal' }, { value: 'documents', label: 'Documents' }, { value: 'members', label: 'Members' }, { value: 'other', label: 'Other' }] }));
    box.appendChild(top);
    var results = el('div', 'books-view');
    box.appendChild(results);

    function names() { var n = {}; (S.members || []).forEach(function (m) { n[m.id] = m.name; }); return n; }
    function load() {
      var my = ++st.seq, p = S.aperiod, c = client();
      st.loading = true; st.error = ''; draw();
      Promise.resolve(c.from('audit_log').select('id,actor,action,object_type,object_id,details,at')
        .eq('entity_id', id).gte('at', p.from + 'T00:00:00Z').lt('at', dayAfter(p.to) + 'T00:00:00Z')
        .order('at', { ascending: false }).order('id', { ascending: false }).limit(ACT_LIMIT)).then(function (r) {
        if (my !== st.seq) return;
        if (r.error) throw r.error;
        st.rows = r.data || []; st.loading = false; draw();
      }).catch(function (err) { if (my !== st.seq) return; st.rows = []; st.error = msg(err); st.loading = false; draw(); });
    }
    function draw() {
      clear(results);
      if (st.loading) { results.appendChild(HubUI.skeleton({ rows: 4 })); return; }
      if (st.error) { results.appendChild(HubUI.errorState({ message: st.error, onRetry: load })); return; }
      var p = S.aperiod, nm = names();
      var shown = filterActivity(st.rows, st.group).map(function (r) {
        return { at: r.at, who: actWho(r.actor, nm), action: actionLabel(r.action), details: detailText(r) };
      });
      var tb = el('div', 'hub-toolbar');
      var sum = el('p', 'hub-sum'); sum.appendChild(el('b', '', shown.length)); sum.appendChild(document.createTextNode(shown.length === 1 ? ' action' : ' actions'));
      tb.appendChild(sum);
      tb.appendChild(HubUI.exportBar({ filename: 'activity-' + slug(e && e.name) + '-' + p.from + '-' + p.to + '.csv',
        columns: [{ key: 'when', label: 'When' }, { key: 'who', label: 'Who' }, { key: 'action', label: 'Action' }, { key: 'object_type', label: 'Object type' }, { key: 'object_id', label: 'Object id' }, { key: 'details', label: 'Details' }],
        rows: function () { return csvActivity(filterActivity(st.rows, st.group), names()); } }));
      results.appendChild(tb);
      var cols = [{ key: 'at', label: 'When', format: function (v) { return actStamp(v); } }, { key: 'who', label: 'Who' }, { key: 'action', label: 'Action' }, { key: 'details', label: 'Details' }];
      var tbl = HubUI.table({ columns: cols, rows: shown, sortKey: 'at', sortDir: 'desc',
        empty: st.rows.length ? 'No activity of this kind in this period.' : 'No activity in this period.' });
      var labels = cols.map(function (c) { return c.label; });
      [].forEach.call(tbl.querySelectorAll('tbody tr'), function (tr) {
        if (tr.children.length === labels.length) [].forEach.call(tr.children, function (td, i) { td.setAttribute('data-label', labels[i]); });
      });
      results.appendChild(tbl);
      if (st.rows.length >= ACT_LIMIT) results.appendChild(el('p', 'act-more', 'Showing the latest 500. Narrow the period to see older activity.'));
      results.appendChild(el('p', 'act-note', 'Read-only. Every write to these books adds a row here, and rows can’t be edited or deleted.'));
    }
    S.refreshActivity = function () { if (document.body.contains(box) && !st.loading && !st.error) draw(); };
    load();
    return box;
  }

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
    var tab = seg === 'journal' ? 'journal' : seg === 'new' ? 'new' : seg === 'statements' ? 'statements' : seg === 'capital' ? 'capital' : seg === 'stress' ? 'stress' : seg === 'treasury' ? 'treasury' : seg === 'marks' ? 'marks' : seg === 'lots' ? 'lots' : seg === 'bank' ? 'bank' : seg === 'broker' ? 'broker' : seg === 'close' ? 'close' : seg === 'activity' ? 'activity' : seg === 'accounts' ? 'accounts' : '';
    if (seg === 'new') S.newOpen = true;  // #/books/new (old links, Home's quick action): the Journal with the form open
    root = root || document.getElementById('booksRoot');
    if (!started) { started = true; S.tab = tab; loadAll(); return; }
    if (tab !== S.tab && tab === 'activity') { S.aview = null; S.refreshActivity = null; }  // opening Activity always reads the log again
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
