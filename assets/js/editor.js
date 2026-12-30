// In-page editor for signed-in lab members.
// "수정하기" → click any outlined item on the page → edit it in the side panel → 저장.
// Saving writes content/*.json: to this folder on the local preview server, or as a commit
// to the GitHub repository on the live site (which then redeploys in a minute or two).
(function () {
  'use strict';
  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ''; };
  var ROOT = meta('cvlab-root');
  var REPO = meta('cvlab-repo');
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var auth = null;
  try { auth = JSON.parse(localStorage.getItem('cvlab.auth')); } catch (e) {}
  if (!auth || (!LOCAL && (!auth.token || !REPO))) return;

  // ------------------------------------------------------------------ backend
  var GH = 'https://api.github.com/repos/' + REPO + '/contents/';
  function ghHeaders(accept) {
    return { Authorization: 'Bearer ' + auth.token, Accept: accept || 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  }
  function b64(bytes) {
    var s = '', chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(s);
  }
  async function fail(res) {
    var t = '';
    try { t = (await res.json()).message || ''; } catch (e) {}
    if (res.status === 401) throw new Error('로그인이 만료되었습니다. 다시 로그인해 주세요.');
    if (res.status === 403 || res.status === 404) throw new Error('수정 권한이 없습니다. (' + (t || res.status) + ')');
    if (res.status === 409) throw new Error('다른 사람이 방금 같은 내용을 수정했습니다. 새로고침 후 다시 시도해 주세요.');
    throw new Error('저장하지 못했습니다. (' + (t || res.status) + ')');
  }
  var api = {
    load: async function (name) {
      if (LOCAL) {
        var r = await fetch('/__content/' + name + '.json', { headers: { 'X-CVLab-Edit': '1' }, cache: 'no-store' });
        if (!r.ok) throw new Error('내용을 불러오지 못했습니다.');
        return { data: await r.json() };
      }
      var url = GH + 'content/' + name + '.json?ref=main';
      var info = await fetch(url, { headers: ghHeaders(), cache: 'no-store' });
      if (!info.ok) await fail(info);
      var raw = await fetch(url, { headers: ghHeaders('application/vnd.github.raw+json'), cache: 'no-store' });
      if (!raw.ok) await fail(raw);
      return { data: JSON.parse(await raw.text()), sha: (await info.json()).sha };
    },
    save: async function (name, data, sha, message) {
      var text = JSON.stringify(data, null, 2) + '\n';
      if (LOCAL) {
        var r = await fetch('/__save/' + name, { method: 'POST', headers: { 'X-CVLab-Edit': '1', 'Content-Type': 'application/json' }, body: text });
        if (!r.ok) throw new Error('저장하지 못했습니다.');
        return;
      }
      var res = await fetch(GH + 'content/' + name + '.json', {
        method: 'PUT', headers: ghHeaders(),
        body: JSON.stringify({ message: message, content: b64(new TextEncoder().encode(text)), sha: sha, branch: 'main' })
      });
      if (!res.ok) await fail(res);
    },
    upload: async function (kind, file) {
      var d = new Date(), p = function (n) { return String(n).padStart(2, '0'); };
      var stamp = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
      // ASCII-only names: Korean file names break on the live server (the address and the stored name can differ in Unicode form)
      var dot = file.name.lastIndexOf('.');
      var ext = dot > 0 ? file.name.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
      var stem = (dot > 0 ? file.name.slice(0, dot) : file.name).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');
      var name = stamp + '-' + (stem || 'file') + ext;
      var dir = kind === 'img' ? 'assets/img/uploads' : 'files/uploads';
      var buf = new Uint8Array(await file.arrayBuffer());
      if (LOCAL) {
        var r = await fetch('/__upload?dir=' + kind + '&name=' + encodeURIComponent(name), { method: 'POST', headers: { 'X-CVLab-Edit': '1' }, body: buf });
        if (!r.ok) throw new Error('파일을 올리지 못했습니다.');
        return { path: (await r.json()).path, size: file.size };
      }
      if (file.size > 40 * 1024 * 1024) throw new Error('40MB가 넘는 파일은 올릴 수 없습니다.');
      var res = await fetch(GH + dir + '/' + encodeURIComponent(name), {
        method: 'PUT', headers: ghHeaders(),
        body: JSON.stringify({ message: 'upload: ' + name, content: b64(buf), branch: 'main' })
      });
      if (!res.ok) await fail(res);
      return { path: dir + '/' + name, size: file.size };
    }
  };

  // ------------------------------------------------------------------- schema
  var today = function () { return new Date().toISOString().slice(0, 10); };
  var PUB_TYPES = ['International Journal', 'International Conference', 'Domestic Journal', 'Domestic Conference'];
  var GROUPS = [['professor', 'Professor'], ['phd', 'Ph.D. Course'], ['ms', 'M.S. Course'], ['undergraduate', 'Undergraduate'], ['alumni', 'Alumni']];
  var SCHEMA = {
    news: { label: '공지사항', fields: [
      { k: 'title', l: '제목', req: true }, { k: 'posted', l: '날짜', t: 'date' },
      { k: 'body', l: '내용', t: 'body', hint: '빈 줄로 문단을 나눕니다. https:// 주소는 자동으로 링크가 됩니다.' },
      { k: 'images', l: '사진', t: 'images', hint: '첫 번째 사진이 목록의 썸네일이 됩니다.' }, { k: 'files', l: '첨부파일', t: 'files' }] },
    seminars: { label: '세미나', fields: [
      { k: 'title', l: '제목', req: true }, { k: 'posted', l: '날짜', t: 'date' },
      { k: 'body', l: '내용', t: 'body', hint: '발표자별로 [이름] 줄 아래에 - 주제 를 적습니다.' }, { k: 'files', l: '발표 자료', t: 'files' }] },
    gallery: { label: '갤러리', fields: [
      { k: 'title', l: '제목', req: true, hint: '행사 이름. 예: 2026 한국소프트웨어종합학술대회(KSC2026)' },
      { k: 'posted', l: '게시일', t: 'date' },
      { k: 'images', l: '사진', t: 'images' },
      { k: 'host', l: '주최', hint: '예: 한국정보과학회. 학회가 아니면 비워 두세요 (비우면 그 줄은 표시되지 않습니다).' },
      { k: 'place', l: '장소', hint: '예: 경주화백컨벤션센터' },
      { k: 'start', l: '일시 · 시작일', t: 'date' },
      { k: 'end', l: '일시 · 종료일', t: 'date', hint: '하루짜리면 비워 두세요. "2026년 12월 21일(월)~23일(수)" 형식으로 자동 표시됩니다.' }] },
    publications: { label: '논문', sort: 'date', fields: [
      { k: 'type', l: '구분', t: 'select', opts: PUB_TYPES }, { k: 'title', l: '제목', req: true },
      { k: 'authors', l: '저자', hint: '쉼표로 구분. 구성원 이름이 있으면 프로필에 자동으로 연결됩니다.' },
      { k: 'venue', l: '학술지 / 학술대회' }, { k: 'volume', l: '권호 · 페이지' }, { k: 'date', l: '발표일', t: 'date' },
      { k: 'link', l: '논문 링크 (DOI 등)' }, { k: 'image', l: '대표 그림', t: 'image' },
      { k: 'body', l: '초록', t: 'body' }, { k: 'files', l: '첨부파일', t: 'files' }] },
    projects: { label: '과제', fields: [
      { k: 'status', l: '상태', t: 'select', opts: [['current', '진행 중'], ['past', '종료']] }, { k: 'title', l: '과제명', req: true },
      { k: 'agency', l: '지원 기관' }, { k: 'program', l: '사업명' }, { k: 'budget', l: '총 연구비', hint: '예: 10,000,000원' },
      { k: 'start', l: '시작일', t: 'date' }, { k: 'end', l: '종료일', t: 'date' }] },
    awards: { label: '수상', fields: [
      { k: 'title', l: '수상 내용 (논문·작품 제목)', req: true }, { k: 'prize', l: '상 이름', hint: '예: 최우수상' },
      { k: 'event', l: '대회명' }, { k: 'participants', l: '참가자' }, { k: 'date', l: '수상일', t: 'date' }] },
    members: { label: '구성원', titleKey: 'name', fields: [
      { k: '_group', l: '소속 구분', t: 'select', opts: GROUPS, hint: '바꾸면 해당 그룹으로 옮겨집니다 (예: 학부생 → 석사과정).' },
      { k: 'name', l: '이름', req: true }, { k: 'name_en', l: '영문 이름' },
      { k: 'title', l: '직함', only: ['professor'] }, { k: 'affiliation', l: '소속', only: ['professor'] }, { k: 'phone', l: '전화', only: ['professor'] },
      { k: 'group', l: '졸업 구분', t: 'select', opts: ['M.S. Alumni', 'Ph.D. Alumni', 'Undergraduate Alumni'], only: ['alumni'] },
      { k: 'position', l: '현 소속', hint: '예: ETRI(2026)', only: ['alumni'] },
      { k: 'photo', l: '사진', t: 'image' }, { k: 'research', l: '연구 주제 (한 줄)' },
      { k: 'interests', l: '관심 분야', t: 'tags', hint: '쉼표로 구분' }, { k: 'bio', l: '소개글', t: 'area' },
      { k: 'email', l: '이메일' },
      { k: 'scholar', l: 'Google Scholar 주소', hint: '적으면 Members 목록에 "논문 목록 (Google Scholar)" 링크가 생깁니다. 예: https://scholar.google.com/citations?user=…' },
      { k: 'links', l: '링크', t: 'links', hint: '한 줄에 하나씩: 이름 | 주소  (예: GitHub | https://github.com/…)' },
      { k: 'aliases', l: '논문 저자명 표기', t: 'tags', hint: '쉼표로 구분. 여기 적힌 이름이 논문 저자에 있으면 프로필에 논문이 붙습니다.' }] },
    popup: { label: '팝업 공지', fields: [
      { k: 'title', l: '제목', req: true, dflt: '공지', hint: '팝업 창 윗줄과 관리 목록에 표시됩니다. 비워 두면 "공지"로 저장됩니다.' },
      { k: 'enabled', l: '게시 여부', t: 'select', opts: [['on', '게시'], ['off', '숨김']], bool: true },
      { k: 'scope', l: '게재 범위', t: 'select', opts: [['home', '첫 화면에서만'], ['all', '모든 페이지']] },
      { k: 'start', l: '게재 시작일', t: 'date', hint: '비워 두면 바로 게시됩니다.' },
      { k: 'end', l: '게재 종료일', t: 'date', hint: '비워 두면 숨김으로 바꿀 때까지 게시됩니다.' },
      { k: 'width', l: '크기 (화면 너비 기준)', t: 'select', num: true, opts: [[20, '20%'], [30, '30%'], [40, '40%'], [50, '50%'], [60, '60%'], [70, '70%'], [80, '80%'], [90, '90%']], hint: '휴대폰에서는 화면 너비에 맞춰집니다.' },
      { k: 'image', l: '이미지 (포스터)', t: 'image' },
      { k: 'link', l: '포스터를 눌렀을 때 이동할 주소', hint: '예: https://forms.gle/…  적어 두면 포스터 전체가 링크가 되고, 글 아래에도 버튼이 생깁니다.' },
      { k: 'link_label', l: '링크 버튼 글자', hint: '비워 두면 "자세히 보기"로 표시됩니다. 예: 지원하기' },
      { k: 'body', l: '글', t: 'body', hint: '빈 줄로 문단을 나눕니다. 이미지만 올려도 됩니다.' }] },
    lab: { label: '연구실 정보', single: true, fields: [
      { k: 'intro', l: '소개글', t: 'paras', hint: '빈 줄로 문단을 나눕니다. 첫 문장이 홈 화면 상단에 나옵니다.' },
      { k: 'research_areas', l: '연구 분야', t: 'areas', hint: '한 줄에 하나씩: 영문 이름 | 한글 이름 | 키워드, 키워드' },
      { k: 'contact.lab', l: '연구실 위치' }, { k: 'contact.professor_office', l: '교수 연구실 위치' },
      { k: 'contact.email', l: '이메일' }, { k: 'contact.phone', l: '전화' }] }
  };
  var listOf = function (data) { return Array.isArray(data) ? data : (data.items = data.items || []); };
  var getK = function (o, k) { return k.split('.').reduce(function (a, p) { return a == null ? a : a[p]; }, o); };
  function setK(o, k, v) {
    var parts = k.split('.'), last = parts.pop();
    parts.forEach(function (p) { o = o[p] = o[p] || {}; });
    o[last] = v;
  }
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  // body text <-> stored value. Migrated posts are HTML; show them as plain text when that loses nothing important.
  function htmlToText(h) {
    h = h || '';
    if (!/<\w/.test(h) || /<(table|ul|ol|h\d)\b/i.test(h)) return h;
    var t = h.replace(/<img[^>]*>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n').replace(/<[^>]+>/g, '');
    var ta = document.createElement('textarea');
    ta.innerHTML = t;
    return ta.value.replace(/ /g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ----------------------------------------------------------------------- UI
  var el = function (tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  };
  var editing = false, drawer = null, previews = {};
  var srcOf = function (path) { return previews[path] || (/^https?:/.test(path) ? path : ROOT + path); };

  function toast(msg, bad) {
    var t = el('div', { class: 'ed-toast' + (bad ? ' bad' : ''), role: 'status', text: msg });
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, bad ? 7000 : 4500);
  }

  // top bar
  var addSel = el('select', { class: 'ed-add', 'aria-label': '새 항목 추가', onchange: function () {
    var v = addSel.value; addSel.value = '';
    if (v) open(v, null);
  } }, [el('option', { value: '', text: '＋ 새로 추가' })].concat(
    ['news', 'seminars', 'gallery', 'publications', 'projects', 'awards', 'members'].map(function (c) {
      return el('option', { value: c, text: SCHEMA[c].label });
    })));
  function logout() {
    localStorage.removeItem('cvlab.auth'); sessionStorage.removeItem('cvlab.editing'); location.reload();
  }
  // bottom-right pencil button; pressing it unfolds the tools sideways
  var svg = function (d) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d); n.appendChild(p);
    return n;
  };
  var fab = el('button', { type: 'button', class: 'ed-fab', 'aria-label': '수정하기', 'aria-expanded': 'false', title: '수정하기',
    onclick: function () { setEditing(!editing); } }, [
    svg('M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4'),   // pencil
    svg('M6 6l12 12M18 6L6 18')                      // close
  ]);
  var tools = el('div', { class: 'ed-tools' }, [
    el('span', { class: 'ed-tip', text: '테두리가 표시된 항목을 누르면 수정됩니다' }),
    addSel,
    el('button', { type: 'button', class: 'ed-ghost', text: '팝업 공지', onclick: function () { openList('popup'); } }),
    el('button', { type: 'button', class: 'ed-ghost', text: '연구실 정보', onclick: function () { open('lab', null); } })
  ]);
  var bar = el('div', { class: 'ed-dock' }, [tools, fab]);
  document.body.appendChild(bar);

  // the header "Login" link becomes "로그아웃" while signed in
  var loginLink = document.querySelector('[data-login]');
  if (loginLink) {
    loginLink.textContent = 'Logout';
    loginLink.title = (auth.local ? '로컬 미리보기' : (auth.name || auth.login)) + ' 로그아웃';
    loginLink.addEventListener('click', function (ev) { ev.preventDefault(); logout(); });
  }
  function setEditing(on) {
    editing = on;
    document.documentElement.classList.toggle('ed-on', on);
    fab.setAttribute('aria-expanded', on ? 'true' : 'false');
    fab.setAttribute('aria-label', on ? '수정 끝내기' : '수정하기');
    fab.title = on ? '수정 끝내기' : '수정하기';
    tools.inert = !on;
    try { on ? sessionStorage.setItem('cvlab.editing', '1') : sessionStorage.removeItem('cvlab.editing'); } catch (e) {}
    if (!on) closeDrawer();
  }

  // picking an item on the page
  document.addEventListener('click', function (ev) {
    if (!editing || ev.target.closest('.ed-dock, .ed-drawer')) return;
    var target = ev.target.closest('[data-edit]');
    if (!target) return;
    ev.preventDefault(); ev.stopPropagation();
    var ref = target.getAttribute('data-edit').split(':');
    open(ref[0], ref.slice(1).join(':') || null);
  }, true);

  function closeDrawer() {
    if (drawer) { drawer.remove(); drawer = null; }
    document.documentElement.classList.remove('ed-open');
  }

  // ------------------------------------------------------------- field widgets
  // each widget returns { node, get() } where get() gives the value to store
  function widget(f, value, ctx) {
    var id = 'ed-' + f.k.replace(/\W/g, '-');
    var input, get;
    if (f.t === 'select') {
      if (f.bool) value = value ? 'on' : 'off';
      input = el('select', { id: id }, f.opts.map(function (o) {
        var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o;
        return el('option', { value: v, text: l, selected: String(v) === String(value) });
      }));
      get = function () { return f.bool ? input.value === 'on' : f.num ? Number(input.value) : input.value; };
    } else if (f.t === 'date') {
      input = el('input', { id: id, type: 'date', value: value || '' });
      get = function () { return input.value; };
    } else if (f.t === 'area' || f.t === 'body' || f.t === 'paras' || f.t === 'areas' || f.t === 'links') {
      var text = value || '';
      if (f.t === 'body') text = htmlToText(value);
      if (f.t === 'paras') text = (value || []).join('\n\n');
      if (f.t === 'areas') text = (value || []).map(function (a) { return [a.title, a.title_ko, (a.items || []).join(', ')].join(' | '); }).join('\n');
      if (f.t === 'links') text = (value || []).map(function (a) { return a.label + ' | ' + a.url; }).join('\n');
      input = el('textarea', { id: id, rows: f.t === 'body' || f.t === 'paras' ? 9 : 4 });
      input.value = text;
      var initial = text;
      get = function () {
        var v = input.value.trim();
        var lines = v.split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
        if (f.t === 'body') return v === initial.trim() ? (value || '') : v; // untouched → keep original formatting
        if (f.t === 'paras') return v.split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
        if (f.t === 'areas') return lines.map(function (ln) {
          var p = ln.split('|').map(function (s) { return s.trim(); });
          return { title: p[0] || '', title_ko: p[1] || '', items: (p[2] || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean) };
        });
        if (f.t === 'links') return lines.map(function (ln) {
          var i = ln.indexOf('|');
          return i < 0 ? { label: ln, url: ln } : { label: ln.slice(0, i).trim(), url: ln.slice(i + 1).trim() };
        });
        return v;
      };
    } else if (f.t === 'tags') {
      input = el('input', { id: id, type: 'text', value: (value || []).join(', ') });
      get = function () { return input.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean); };
    } else if (f.t === 'image' || f.t === 'images' || f.t === 'files') {
      var multi = f.t !== 'image', isFile = f.t === 'files';
      var items = multi ? (value || []).slice() : (value ? [value] : []);
      var listNode = el('div', { class: isFile ? 'ed-files' : 'ed-thumbs' });
      var draw = function () {
        listNode.textContent = '';
        items.forEach(function (it, i) {
          var rm = el('button', { type: 'button', class: 'ed-x', 'aria-label': '삭제', text: '×', onclick: function () { items.splice(i, 1); draw(); } });
          if (isFile) {
            var nameIn = el('input', { type: 'text', value: it.name || '', 'aria-label': '표시 이름', oninput: function () { it.name = nameIn.value; } });
            listNode.appendChild(el('div', { class: 'ed-file' }, [nameIn, rm]));
          } else {
            listNode.appendChild(el('div', { class: 'ed-thumb' }, [el('img', { src: srcOf(it), alt: '' }), rm]));
          }
        });
      };
      draw();
      var picker = el('input', { id: id, type: 'file', multiple: multi, accept: isFile ? null : 'image/*', onchange: async function () {
        var files = [].slice.call(picker.files);
        picker.disabled = true; ctx.busy(true);
        try {
          for (var i = 0; i < files.length; i++) {
            var up = await api.upload(isFile ? 'files' : 'img', files[i]);
            if (isFile) items.push({ name: files[i].name, path: up.path, size: up.size });
            else { previews[up.path] = URL.createObjectURL(files[i]); if (!multi) items.length = 0; items.push(up.path); }
          }
          draw();
        } catch (err) { toast(err.message, true); }
        picker.value = ''; picker.disabled = false; ctx.busy(false);
      } });
      input = el('div', {}, [listNode, picker]);
      get = function () { return multi ? items : (items[0] || null); };
    } else if (f.req) {
      // titles wrap onto as many lines as they need (a single-line box cuts them off on phones)
      input = el('textarea', { id: id, rows: 1, required: !f.dflt, onkeydown: function (ev) { if (ev.key === 'Enter') ev.preventDefault(); } });
      input.value = value == null ? '' : value;
      get = function () { return input.value.replace(/\s*\n\s*/g, ' ').trim() || f.dflt || ''; };
    } else {
      input = el('input', { id: id, type: 'text', value: value == null ? '' : value });
      get = function () { return input.value.trim(); };
    }
    var kind = f.req ? ' ed-f-title' : (f.t === 'body' || f.t === 'paras') ? ' ed-f-body' : (f.t === 'date' || f.t === 'select') ? ' ed-f-short' : '';
    if (f.req) input.setAttribute('placeholder', f.dflt ? f.l + ' (비워 두면 "' + f.dflt + '")' : f.l);
    if (input.tagName === 'TEXTAREA') {
      var grow = function () { input.style.height = 'auto'; input.style.height = (input.scrollHeight + 2) + 'px'; };
      input.addEventListener('input', grow);
      setTimeout(grow, 0);
    }
    var node = el('div', { class: 'ed-field' + kind, 'data-key': f.k }, [
      el('label', { for: id, text: f.l }), input, f.hint ? el('p', { class: 'ed-hint', text: f.hint }) : null]);
    return { node: node, get: get, input: input };
  }

  // -------------------------------------------------------------- open / save
  async function open(coll, id) {
    var sc = SCHEMA[coll];
    closeDrawer();
    var loaded;
    try { loaded = await api.load(coll); } catch (err) { return toast(err.message, true); }
    var data = loaded.data, item, group = null, isNew = false;

    if (sc.single) item = data;
    else if (coll === 'members') {
      GROUPS.forEach(function (g) {
        (data[g[0]] || []).forEach(function (m) { if (!item && id && (m.id === id)) { item = m; group = g[0]; } });
      });
      if (!item) { if (id) return toast('항목을 찾지 못했습니다. 새로고침 후 다시 시도해 주세요.', true); isNew = true; item = {}; group = 'undergraduate'; }
    } else {
      item = listOf(data).filter(function (x) { return String(x.id) === String(id); })[0];
      if (!item) {
        if (id) return toast('항목을 찾지 못했습니다. 새로고침 후 다시 시도해 주세요.', true);
        isNew = true; item = {};
        if (coll === 'publications') { item.type = PUB_TYPES[0]; item.date = today(); }
        else if (coll === 'projects') { item.status = 'current'; item.start = today(); }
        else if (coll === 'awards') item.date = today();
        else if (coll === 'popup') { item.enabled = true; item.scope = 'home'; item.width = 40; }
        else item.posted = today();
      }
    }

    var saveBtn = el('button', { type: 'submit', form: 'ed-form', class: 'ed-primary', text: '저장' });
    var ctx = { busy: function (b) { saveBtn.disabled = b; saveBtn.textContent = b ? '처리 중…' : '저장'; } };
    var widgets = sc.fields.map(function (f) {
      var w = widget(f, f.k === '_group' ? group : getK(item, f.k), ctx);
      w.f = f;
      return w;
    });
    var applyOnly = function () {
      var g = coll === 'members' ? widgets[0].get() : null;
      widgets.forEach(function (w) { w.node.hidden = !!(w.f.only && w.f.only.indexOf(g) < 0); });
    };
    if (coll === 'members') widgets[0].input.addEventListener('change', applyOnly);
    applyOnly();

    var titleKey = sc.titleKey || 'title';
    var form = el('form', { class: 'ed-form', id: 'ed-form', onsubmit: async function (ev) {
      ev.preventDefault();
      ctx.busy(true);
      try {
        var newGroup = group;
        widgets.forEach(function (w) {
          if (w.node.hidden) return;
          var v = w.get();
          if (w.f.k === '_group') { newGroup = v; return; }
          setK(item, w.f.k, v);
        });
        // a photo removed from the list should not linger inside old HTML
        if (item.body && /<img/i.test(item.body) && Array.isArray(item.images)) item.body = item.body.replace(/<img[^>]*>/gi, '').replace(/<p>\s*<\/p>/gi, '');
        if (coll === 'members') {
          if (!item.id) item.id = slug(item.name_en) || 'm' + Date.now().toString(36);
          if (!item.aliases || !item.aliases.length) item.aliases = [item.name, item.name_en].filter(Boolean);
          if (isNew) (data[newGroup] = data[newGroup] || []).push(item);
          else if (newGroup !== group) {
            data[group].splice(data[group].indexOf(item), 1);
            (data[newGroup] = data[newGroup] || []).push(item);
            if (newGroup === 'alumni' && !item.group) item.group = group === 'ms' ? 'M.S. Alumni' : group === 'phd' ? 'Ph.D. Alumni' : 'Undergraduate Alumni';
          }
        } else if (!sc.single) {
          if (isNew) { item.id = coll.charAt(0) + Date.now().toString(36); listOf(data).unshift(item); }
          if (sc.sort) listOf(data).sort(function (a, b) { return String(b[sc.sort] || '').localeCompare(String(a[sc.sort] || '')); });
        }
        var what = sc.single ? sc.label : sc.label + ' "' + (item[titleKey] || '') + '"';
        await api.save(coll, data, loaded.sha, (isNew ? '추가: ' : '수정: ') + what);
        done();
      } catch (err) { toast(err.message, true); ctx.busy(false); }
    } }, widgets.map(function (w) { return w.node; }));

    var del = (!isNew && !sc.single) ? el('button', { type: 'button', class: 'ed-danger', text: '삭제', onclick: async function () {
      if (!confirm('"' + (item[titleKey] || '') + '" 항목을 삭제할까요?')) return;
      ctx.busy(true);
      try {
        var arr = coll === 'members' ? data[group] : listOf(data);
        arr.splice(arr.indexOf(item), 1);
        await api.save(coll, data, loaded.sha, '삭제: ' + sc.label + ' "' + (item[titleKey] || '') + '"');
        done();
      } catch (err) { toast(err.message, true); ctx.busy(false); }
    } }) : null;

    // full-screen writing view, like composing a blog post
    drawer = el('section', { class: 'ed-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': sc.label + (isNew ? ' 작성' : ' 수정') }, [
      el('header', {}, [
        el('button', { type: 'button', class: 'ed-ghost', text: '← 취소', onclick: closeDrawer }),
        el('p', { class: 'ed-kicker', text: sc.label + (sc.single ? '' : (isNew ? ' · 새로 작성' : ' · 수정')) }),
        del, saveBtn
      ]),
      el('div', { class: 'ed-scroll' }, [form])]);
    document.body.appendChild(drawer);
    document.documentElement.classList.add('ed-open');
    var first = drawer.querySelector('.ed-f-title textarea, input[type=text], textarea');
    if (first) first.focus();
  }

  // ------------------------------------------------------------ popup list
  function popupStatus(p) {
    var t = today();
    if (!p.enabled) return ['off', '숨김'];
    if (p.start && t < p.start) return ['wait', '예약'];
    if (p.end && t > p.end) return ['off', '기간 종료'];
    return ['on', '게시 중'];
  }
  async function openList(coll) {
    var sc = SCHEMA[coll];
    closeDrawer();
    var loaded;
    try { loaded = await api.load(coll); } catch (err) { return toast(err.message, true); }
    var items = listOf(loaded.data);
    var rows = items.map(function (p) {
      var st = popupStatus(p);
      var period = (p.start || p.end) ? (p.start || '').replace(/-/g, '.') + ' – ' + (p.end || '').replace(/-/g, '.') : '기간 제한 없음';
      return el('button', { type: 'button', class: 'ed-row', onclick: function () { open(coll, p.id); } }, [
        p.image ? el('img', { src: srcOf(p.image), alt: '' }) : el('span', { class: 'ed-noimg' }),
        el('span', { class: 'ed-row-main' }, [
          el('strong', { text: p.title || '(제목 없음)' }),
          el('small', { text: period + ' · ' + (p.scope === 'all' ? '모든 페이지' : '첫 화면') + ' · 너비 ' + (p.width || 40) + '%' })]),
        el('span', { class: 'ed-status ' + st[0], text: st[1] })
      ]);
    });
    drawer = el('section', { class: 'ed-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': sc.label + ' 목록' }, [
      el('header', {}, [
        el('button', { type: 'button', class: 'ed-ghost', text: '← 닫기', onclick: closeDrawer }),
        el('p', { class: 'ed-kicker', text: sc.label + ' · ' + items.length + '개' }),
        el('button', { type: 'button', class: 'ed-primary', text: '＋ 새 팝업', onclick: function () { open(coll, null); } })
      ]),
      el('div', { class: 'ed-scroll' }, [el('div', { class: 'ed-list' }, rows.length ? rows : [
        el('p', { class: 'ed-hint', text: '등록된 팝업이 없습니다. "＋ 새 팝업"으로 만들어 보세요.' })])])]);
    document.body.appendChild(drawer);
    document.documentElement.classList.add('ed-open');
  }

  function done() {
    closeDrawer();
    if (LOCAL) { sessionStorage.setItem('cvlab.saved', '1'); location.reload(); }
    else toast('저장했습니다. 1~2분 뒤 홈페이지에 반영됩니다.');
  }

  // restore state after a reload
  var wasEditing = false;
  try { wasEditing = sessionStorage.getItem('cvlab.editing') === '1'; } catch (e) {}
  setEditing(wasEditing);
  try { if (sessionStorage.getItem('cvlab.saved')) { sessionStorage.removeItem('cvlab.saved'); toast('저장했습니다.'); } } catch (e) {}
  if (location.hash === '#edit') setEditing(true);
  if (location.hash === '#list=popup') { setEditing(true); openList('popup'); }
  var hash = /^#edit=([a-z]+)(?::(.*))?$/.exec(location.hash);
  if (hash && SCHEMA[hash[1]]) { setEditing(true); open(hash[1], hash[2] ? decodeURIComponent(hash[2]) : null); }
})();
