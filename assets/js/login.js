// Login page.
// 1) "GitHub 계정으로 로그인": opens GitHub's approval window through the lab's small relay
//    (tools/oauth-worker), which hands back an access token for the signed-in account.
// 2) Fallback: paste a personal access token.
// Either way we then ask GitHub whether that account may write to the homepage repository,
// and only then remember the token in this browser so the in-page editor can save.
(function () {
  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ''; };
  var REPO = meta('cvlab-repo');
  var AUTH = meta('cvlab-auth');
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var PREVIEW = LOCAL && /[?&]preview\b/.test(location.search); // look at the live-site login screen locally
  var DEMO = AUTH === 'demo';   // review copy handed around as files: show the GitHub button, but it cannot sign in
  if (DEMO) PREVIEW = true;
  if (PREVIEW) { LOCAL = false; REPO = REPO || 'preview/preview'; AUTH = AUTH || 'preview'; }
  var box = document.getElementById('login');
  if (!box) return;
  var q = function (s) { return box.querySelector(s); };
  var auth = null, useToken = false;
  try { auth = JSON.parse(localStorage.getItem('cvlab.auth')); } catch (e) {}
  if (PREVIEW) auth = null;

  function show() {
    var signedOut = !LOCAL && !auth && !!REPO;
    q('.login-local').hidden = !(LOCAL && !auth);
    q('.login-oauth').hidden = !(signedOut && AUTH);
    q('.login-form').hidden = !(signedOut && (!AUTH || useToken));
    q('.login-done').hidden = !auth;
    q('[data-norepo]').hidden = !(!LOCAL && !auth && !REPO);
    if (DEMO) q('.login-oauth .alt').hidden = true;
    if (auth) q('[data-who]').textContent = auth.local ? '로컬 미리보기' : (auth.name || auth.login);
  }
  function enter(a) {
    localStorage.setItem('cvlab.auth', JSON.stringify(a));
    sessionStorage.setItem('cvlab.editing', '1');
    location.href = './';
  }
  function sayIn(sel) {
    var msg = q(sel + ' .msg');
    return function (t) { msg.textContent = t; msg.hidden = !t; };
  }

  // Ask GitHub who this is and whether they may edit the homepage repository.
  async function verify(token, say) {
    if (PREVIEW) return say('미리보기 화면입니다. 실제 로그인은 배포 후에 동작합니다.');
    var h = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
    try {
      var u = await fetch('https://api.github.com/user', { headers: h });
      if (!u.ok) return say('로그인 정보가 올바르지 않습니다. 다시 시도해 주세요.');
      var user = await u.json();
      var r = await fetch('https://api.github.com/repos/' + REPO, { headers: h });
      var repo = r.ok ? await r.json() : null;
      if (!repo || !repo.permissions || !repo.permissions.push) {
        return say(user.login + ' 계정에는 홈페이지 수정 권한이 없습니다. 연구실 Organization 멤버만 수정할 수 있습니다.');
      }
      enter({ token: token, login: user.login, name: user.name || user.login });
    } catch (e) {
      say('GitHub에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }

  // GitHub approval window
  var popup = null;
  q('[data-github]').addEventListener('click', function () {
    var say = sayIn('.login-oauth');
    say('');
    if (PREVIEW) return say(DEMO ? '검토용 사본에서는 로그인이 동작하지 않습니다.' : '미리보기 화면입니다. 실제 로그인은 배포 후에 동작합니다.');
    var w = 600, h = 760;
    popup = window.open(AUTH + '/auth', 'cvlab-login',
      'width=' + w + ',height=' + h + ',left=' + Math.max(0, (screen.width - w) / 2) + ',top=' + Math.max(0, (screen.height - h) / 2));
    if (!popup) say('팝업이 차단되었습니다. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');
  });
  window.addEventListener('message', function (ev) {
    if (!AUTH || PREVIEW) return;
    var origin;
    try { origin = new URL(AUTH).origin; } catch (e) { return; }
    if (ev.origin !== origin || !ev.data || ev.data.type !== 'cvlab-auth' || !ev.data.token) return;
    verify(ev.data.token, sayIn('.login-oauth'));
  });
  q('[data-use-token]').addEventListener('click', function () { useToken = !useToken; show(); if (useToken) q('#token').focus(); });

  // token fallback
  q('.login-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var say = sayIn('.login-form');
    say('');
    verify(q('#token').value.trim(), say);
  });

  q('[data-local]').addEventListener('click', function () { enter({ local: true }); });
  q('[data-logout]').addEventListener('click', function () {
    localStorage.removeItem('cvlab.auth'); sessionStorage.removeItem('cvlab.editing'); auth = null; show();
  });
  if (LOCAL && location.hash === '#auto-local' && !auth) return enter({ local: true });
  show();
})();
