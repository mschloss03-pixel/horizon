/* BYC Hub shell: sign-in gate, hash router, navigation. Plain script, no build step. See docs/hub.md section 3.
   One login for the whole hub (same CLUB_CONFIG, same pinned supabase-js, same CLUB_TEST_CLIENT seam).
   Invite-only: password sign-in plus an emailed link that never creates users. Sections that need the user
   (Members) subscribe through hubOnSession / hubOnSignOut / hubOnRoute / hubOnPasswordLink. */
(function () {
  'use strict';
  var SECTIONS = ['home', 'research', 'books', 'tax', 'members'];
  var DEFAULT = 'home';  // the app always opens on Home; an explicit #/section deep link still wins
  function $(id) { return document.getElementById(id); }

  // '#/research/x' -> {section:'research', rest:'x'}. Empty or unknown -> home. Auth-link hashes -> null.
  function parseRoute(hash) {
    var h = String(hash === null || hash === undefined ? '' : hash).replace(/^#/, '');
    if (/(^|&)(access_token|refresh_token|type|error|error_description|error_code)=/.test(h)) return null;
    var m = /^\/([a-z]+)(?:\/(.*))?$/.exec(h);
    if (m && SECTIONS.indexOf(m[1]) >= 0) return { section: m[1], rest: m[2] || '' };
    return { section: DEFAULT, rest: '' };
  }
  window.parseRoute = parseRoute;

  var client = null, user = null, current = null;
  // supabase-js clears the hash while creating the client, so read the invite/recovery type first
  var linkType = (/(?:^|&)type=(invite|recovery)(?:&|$)/.exec((location.hash || '').replace(/^#/, '')) || [])[1] || '';

  // hooks for sections: a late subscriber is called right away with the current state
  var sessionFns = [], signOutFns = [], routeFns = [], pwFns = [], pwPending = false;
  function call(list, a) { list.slice().forEach(function (f) { try { f(a); } catch (e) { console.error(e); } }); }
  window.hubOnSession = function (f) { sessionFns.push(f); if (user) f({ user: user }); };
  window.hubOnSignOut = function (f) { signOutFns.push(f); };
  window.hubOnRoute = function (f) { routeFns.push(f); if (current) f(current); };
  window.hubOnPasswordLink = function (f) { pwFns.push(f); if (pwPending) f(); };
  window.hubClient = function () { return client; };
  // invite/recovery: the set-password panel sits above the sections (it must also work before a session exists);
  // the current section stays as it is, and Members opens once the password is saved (members.js)
  function passwordLink() { pwPending = true; call(pwFns); }

  function getClient() {
    if (window.CLUB_TEST_CLIENT) return Promise.resolve(window.CLUB_TEST_CLIENT);
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      // pinned version + hash of the npm package's file: a changed file is refused, never run next to the sign-in
      s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js';
      s.integrity = 'sha384-uteMfOloLDGt042uDz+xHGF3ym63/WQ6rFq7murQRG8Ih7QrXGEGNtWd8688sb4O';
      s.crossOrigin = 'anonymous';
      s.onload = function () {
        try { res(window.supabase.createClient(window.CLUB_CONFIG.url, window.CLUB_CONFIG.key)); } catch (e) { rej(e); }
      };
      s.onerror = function () { rej(new Error('Could not load the login library')); };
      document.head.appendChild(s);
    });
  }

  function linkError() {
    var h = (location.hash || '').replace(/^#/, '');
    if (!/(^|&)error(_description)?=/.test(h)) return '';
    return 'That login link is invalid or has expired. Enter your email to get a new one.';
  }

  /* ---------- views ---------- */
  function showLogin(msg) {
    user = null; current = null;
    $('hubLoading').hidden = true; $('hub').hidden = true; $('login').hidden = false;
    $('hubEmail').textContent = '';
    $('password').value = '';
    $('loginMsg').textContent = msg || '';
    pwPending = false;
    call(signOutFns);
  }

  function showHub(session) {
    user = session.user;
    $('hubLoading').hidden = true; $('login').hidden = true; $('hub').hidden = false;
    $('hubEmail').textContent = user.email || '';
    call(sessionFns, session);
    route();
    if (linkType) { linkType = ''; passwordLink(); }
  }

  function route() {
    if (!user) return;
    var r = parseRoute(location.hash), auth = !r;
    if (!r) r = { section: current || DEFAULT, rest: '' };
    // an auth-link hash belongs to supabase-js: show a section without rewriting it. Any other hash is normalised.
    if (!auth && !new RegExp('^#/' + r.section + '(/|$)').test(location.hash)) {
      history.replaceState(null, '', location.pathname + location.search + '#/' + r.section);
    }
    var secs = document.querySelectorAll('section[data-route]');
    for (var i = 0; i < secs.length; i++) secs[i].hidden = secs[i].getAttribute('data-route') !== r.section;
    var links = document.querySelectorAll('#hubNav a[data-route]');
    for (var j = 0; j < links.length; j++) {
      if (links[j].getAttribute('data-route') === r.section) links[j].setAttribute('aria-current', 'page');
      else links[j].removeAttribute('aria-current');
    }
    if (current !== r.section) {
      current = r.section;
      window.scrollTo(0, 0);
      // charts created while hidden need a nudge to measure themselves
      if (r.section === 'research') window.dispatchEvent(new Event('resize'));
    }
    call(routeFns, r.section);
  }

  /* ---------- auth ---------- */
  function validEmail(e) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); }

  function boot() {
    var errMsg = linkError();
    getClient().then(function (c) {
      client = c;
      client.auth.onAuthStateChange(function (ev, session) {
        if (ev === 'SIGNED_OUT') showLogin('');
        else if (ev === 'PASSWORD_RECOVERY') {
          if (session && session.user && !user) showHub(session);
          passwordLink();
        } else if ((ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION') && session && session.user) {
          if (!user || user.id !== session.user.id) showHub(session);
        }
      });
      return client.auth.getSession();
    }).then(function (r) {
      var session = r && r.data && r.data.session;
      if (session && session.user) { if (!user) showHub(session); }
      else if (!user) showLogin(errMsg);
    }).catch(function (e) { showLogin('Login is unavailable right now: ' + (e && e.message || e)); });
  }

  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('email').value.trim(), pw = $('password').value;
    if (!validEmail(email) || !pw) { $('loginMsg').textContent = 'Enter your email and password.'; return; }
    if (!client) { $('loginMsg').textContent = 'Login is still loading, try again in a moment.'; return; }
    $('loginBtn').disabled = true; $('loginMsg').textContent = '';
    client.auth.signInWithPassword({ email: email, password: pw }).then(function (r) {
      if (r && r.error) throw r.error;
      $('password').value = '';
    }).catch(function (err) {
      var limited = err && (err.status === 429 || err.code === 'over_request_rate_limit');
      $('loginMsg').textContent = limited ? 'Too many attempts, wait a minute and try again.' : 'Email or password is incorrect.';
    }).then(function () { $('loginBtn').disabled = false; });
  });

  $('emailLink').addEventListener('click', function () {
    var email = $('email').value.trim();
    if (!validEmail(email)) { $('loginMsg').textContent = 'Enter a valid email address.'; return; }
    if (!client) { $('loginMsg').textContent = 'Login is still loading, try again in a moment.'; return; }
    $('emailLink').disabled = true;
    // same as club.html always did: reset-password email first, magic link as fallback. Redirect URL stays
    // <site>/club.html (already on Supabase's allow-list); club.html forwards to the hub with the hash intact.
    var url = location.origin + location.pathname.replace(/[^\/]*$/, '') + 'club.html';
    Promise.resolve().then(function () {
      return client.auth.resetPasswordForEmail(email, { redirectTo: url });
    }).then(function (r) {
      if (r && r.error) throw r.error;
    }).catch(function () {
      return client.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false, emailRedirectTo: url } });
    }).catch(function () {})  // one neutral message either way: never reveal who is a member
      .then(function () {
        $('loginMsg').textContent = 'Check your email. If you’re a member, a link is on its way.';
        $('emailLink').disabled = false;
      });
  });

  $('signOut').addEventListener('click', function () {
    var done = function () { showLogin(''); };
    if (!client) { showLogin(''); return; }
    client.auth.signOut().then(done, done);
  });

  window.addEventListener('hashchange', route);
  boot();
})();
