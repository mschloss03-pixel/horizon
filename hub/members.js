/* BYC Hub: Members section. A simple roster (names, roles, join dates), your own name and password, and the admin's invite note.
   Plain script, no build step. See docs/hub.md and docs/byc-club.md.
   Gets its user from the hub shell (hubOnSession / hubOnSignOut / hubOnRoute); never creates its own Supabase client.
   Privacy: the roster shows display names, roles and join dates only. Never emails, never holdings. (The club holdings tracker,
   club totals and the stress test that used to live here are gone: stress test is in Books, see docs/byc-club.md.) */
(function(){
'use strict';
var $=function(id){return document.getElementById(id)};
[].forEach.call(document.querySelectorAll('.mem-wrap'),function(n){ n.classList.add('hub-scope'); });  // shared look from hub/ui.js

function validatePassword(pw, confirm){
  pw=(pw===null||pw===undefined)?'':String(pw);
  if(pw.length<8) return 'Password must be at least 8 characters.';
  if(pw!==(confirm===null||confirm===undefined?'':String(confirm))) return 'Passwords do not match.';
  return null;
}
window.validatePassword=validatePassword;

(function(){ var l=$('loading'); l.innerHTML=''; l.appendChild(window.HubUI.skeleton({rows:4})); })();

var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtJoined(t){ var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(t||'')); return m?MON[+m[2]-1]+' '+(+m[3])+', '+m[1]:''; }
function cap(s){ s=String(s||''); return s.charAt(0).toUpperCase()+s.slice(1); }
function show(id,on){ $(id).hidden=!on; }
function unwrap(r){ if(r&&r.error) throw new Error(r.error.message||String(r.error)); return r&&r.data; }

/* ---------- state ---------- */
var client=null, user=null, member=null, roster=[];
var active=false, loadedFor=null;  // active: Members is the visible hub section

// wipe every member-specific value from the DOM (sign-out, account switch, before a reload)
function clearPrivate(){
  $('meName').textContent=''; $('rosterBody').innerHTML=''; $('rosterSub').textContent=''; $('rosterMsg').textContent='';
  $('rosterEmpty').hidden=true; $('invites').hidden=true;
  member=null; roster=[];
}

function hidePwPanel(){ $('setPassword').hidden=true; $('newPw').value=''; $('newPw2').value=''; $('pwMsg').textContent=''; }
function showPwPanel(){ $('pwDone').hidden=true; $('pwMsg').textContent=''; $('setPassword').hidden=false; }

// the hub owns the session: members only reacts to it (never creates a client or a second login flow)
function onSession(session){
  client=window.hubClient&&window.hubClient();
  if(user&&user.id===session.user.id) return;
  clearPrivate(); loadedFor=null; user=session.user;
  maybeLoad();
}
function onSignOut(){
  user=null; active=false; loadedFor=null; clearPrivate(); hidePwPanel(); $('nameForm').hidden=true; $('nameInput').value=''; $('pwDone').hidden=true;
  show('in',false); show('loading',true); $('me').hidden=true;
}
function onRoute(section){ active=section==='members'; maybeLoad(); }
// private data loads only for a signed-in user, and only once Members has been shown
function maybeLoad(){
  if(!user||!active||loadedFor===user.id) return;
  loadedFor=user.id;
  show('loading',true);
  loadAll().catch(function(e){ show('loading',false); show('in',true); fail('Could not load members: '+(e&&e.message||e)); });
}
function fail(t){ var n=$('rosterMsg'); n.textContent=t; n.setAttribute('role','alert'); $('rosterEmpty').hidden=true; }

function loadAll(){
  var uid=user&&user.id;  // results for a different (or no) user are never rendered
  return Promise.resolve(client.from('members').select('id,display_name,role,joined_at').order('joined_at',{ascending:true})).then(function(r){
    if(!user||user.id!==uid) return;  // signed out or switched account while loading: never repopulate the page
    roster=unwrap(r)||[];
    member=null; roster.forEach(function(m){ if(m.id===uid) member=m; });
    member=member||{id:uid,display_name:null,role:'member'};
    render();
  });
}

/* ---------- render ---------- */
function renderMe(){
  var name=member&&member.display_name||(user&&user.email)||'member';
  $('meName').textContent=name; $('me').hidden=false;
}

function renderRoster(){
  var msg=$('rosterMsg'); msg.textContent=''; msg.removeAttribute('role');
  var n=roster.length, admins=roster.filter(function(m){return m.role==='admin';}).length;
  $('rosterSub').textContent=n+(n===1?' member':' members')+(admins?' · '+admins+(admins===1?' admin':' admins'):'');
  var tb=$('rosterBody'); tb.innerHTML='';
  roster.slice().sort(function(a,b){ return String(a.joined_at||'')<String(b.joined_at||'')?-1:String(a.joined_at||'')>String(b.joined_at||'')?1:0; }).forEach(function(m){
    var tr=document.createElement('tr'), isMe=!!user&&m.id===user.id;
    var name=document.createElement('td'); name.textContent=(m.display_name||'Member')+(isMe?' (you)':''); name.className='who';
    var role=document.createElement('td'); role.textContent=cap(m.role||'member'); role.className='role';
    var joined=document.createElement('td'); joined.textContent=fmtJoined(m.joined_at);
    tr.appendChild(name); tr.appendChild(role); tr.appendChild(joined);
    if(isMe) tr.className='me-row';
    tb.appendChild(tr);
  });
  var only=n<=1;
  $('rosterEmpty').hidden=!only;
  $('rosterEmpty').textContent=only?'It’s just you so far. People you invite show up here after their first sign-in.':'';
  $('invites').hidden=!(member&&member.role==='admin');
}

function render(){
  show('loading',false); show('in',true);
  renderMe(); renderRoster();
}

/* ---------- events ---------- */
$('changePw').addEventListener('click',showPwPanel);
$('pwCancel').addEventListener('click',function(){ hidePwPanel(); });
$('pwForm').addEventListener('submit',function(e){
  e.preventDefault();
  var pw=$('newPw').value, err=validatePassword(pw,$('newPw2').value);
  if(err){ $('pwMsg').textContent=err; return; }
  if(!client){ $('pwMsg').textContent='Login is still loading, try again in a moment.'; return; }
  $('pwBtn').disabled=true;
  client.auth.updateUser({password:pw}).then(function(r){
    if(r&&r.error) throw r.error;
    hidePwPanel();
    $('pwDone').textContent='Password saved. Next time just sign in with it.'; $('pwDone').hidden=false;
    if(user&&!/^#\/members(\/|$)/.test(location.hash)) location.hash='#/members';  // invite/recovery: go on to Members
  }).catch(function(e2){ $('pwMsg').textContent=(e2&&e2.message)||'Could not save the password.'; })
    .then(function(){ $('pwBtn').disabled=false; });
});

// Edit name: an inline form, not window.prompt (prompt() shows nothing in the installed app and the macOS wrapper, so the button looked dead)
function closeNameForm(){ $('nameForm').hidden=true; $('nameMsg').textContent=''; $('nameMsg').removeAttribute('role'); $('editName').setAttribute('aria-expanded','false'); }
$('editName').setAttribute('aria-controls','nameForm'); $('editName').setAttribute('aria-expanded','false');
$('editName').addEventListener('click',function(){
  if(!$('nameForm').hidden){ closeNameForm(); return; }
  $('nameInput').value=member&&member.display_name||'';
  $('nameMsg').textContent=''; $('nameForm').hidden=false; $('editName').setAttribute('aria-expanded','true');
  $('nameInput').focus(); $('nameInput').select();
});
$('nameCancel').addEventListener('click',function(){ closeNameForm(); $('editName').focus(); });
$('nameForm').addEventListener('submit',function(e){
  e.preventDefault();
  var n=$('nameInput').value.trim(), msg=$('nameMsg');
  if(!n||n.length>40){ msg.textContent='Enter a name of 1 to 40 characters.'; msg.setAttribute('role','alert'); return; }  // members.display_name is 1 to 40 characters
  if(!client||!user){ msg.textContent='Login is still loading, try again in a moment.'; msg.setAttribute('role','alert'); return; }
  $('nameSave').disabled=true;
  Promise.resolve(client.from('members').update({display_name:n}).eq('id',user.id)).then(function(r){
    if(r&&r.error) throw r.error;
    member=member||{}; member.display_name=n;
    roster.forEach(function(x){ if(user&&x.id===user.id) x.display_name=n; });
    renderMe(); renderRoster(); closeNameForm();
  }).catch(function(err){
    msg.textContent='Could not update your name: '+((err&&err.message)||'try again'); msg.setAttribute('role','alert');
  }).then(function(){ $('nameSave').disabled=false; });
});

window.hubOnSession(onSession); window.hubOnSignOut(onSignOut); window.hubOnRoute(onRoute);
window.hubOnPasswordLink(showPwPanel);
})();
