(function () {
  var root = document.documentElement;

  // theme toggle (remembers the visitor's choice)
  var themeBtn = document.querySelector('.theme-btn');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var current = root.getAttribute('data-theme') ||
        (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      var next = current === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (e) {}
    });
  }

  // mobile menu
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('nav');
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // filter + search (publications, seminars)
  var list = document.querySelector('[data-filterable]');
  if (list) {
    var items = [].slice.call(list.querySelectorAll('[data-item]'));
    var groups = [].slice.call(list.querySelectorAll('[data-group]'));
    var chips = [].slice.call(document.querySelectorAll('.chip[data-filter]'));
    var search = document.querySelector('.search');
    var empty = document.querySelector('[data-empty]');
    var kind = 'all';

    function apply() {
      var q = search ? search.value.trim().toLowerCase() : '';
      var shown = 0;
      items.forEach(function (el) {
        var ok = (kind === 'all' || el.getAttribute('data-kind') === kind) &&
          (!q || el.textContent.toLowerCase().indexOf(q) !== -1);
        el.hidden = !ok;
        if (ok) shown++;
      });
      groups.forEach(function (g) {
        g.hidden = !g.querySelector('[data-item]:not([hidden])');
      });
      if (empty) empty.hidden = shown !== 0;
    }

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        kind = chip.getAttribute('data-filter');
        chips.forEach(function (c) { c.setAttribute('aria-pressed', c === chip ? 'true' : 'false'); });
        apply();
      });
    });
    if (search) search.addEventListener('input', apply);
  }
})();

// in-page editor: loaded only for signed-in lab members
(function () {
  var auth = null;
  try { auth = JSON.parse(localStorage.getItem('cvlab.auth')); } catch (e) {}
  if (!auth) return;
  var meta = function (n) { var m = document.querySelector('meta[name="' + n + '"]'); return m ? m.content : ''; };
  var root = meta('cvlab-root'), v = '?v=' + meta('cvlab-v');
  var css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = root + 'assets/css/editor.css' + v;
  document.head.appendChild(css);
  var js = document.createElement('script');
  js.src = root + 'assets/js/editor.js' + v;
  document.head.appendChild(js);
})();

// announcement popups (content/popup.json): each one shown within its date range as a small movable window.
// "닫기" only closes it this time; "오늘 하루 보지 않기" hides it until tomorrow.
(function () {
  var src = document.getElementById('cvlab-popup');
  if (!src) return;
  var list;
  try { list = JSON.parse(src.textContent); } catch (e) { return; }
  var d = new Date(), pad = function (n) { return String(n).padStart(2, '0'); };
  var today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  var el = function (tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  var open = [], shown = 0, zTop = 0;

  list.forEach(function (p) {
    if ((p.start && today < p.start) || (p.end && today > p.end)) return;
    if (p.link && !/^(https?:|mailto:|\/|#|\.)/i.test(p.link)) p.link = 'https://' + p.link; // "forms.gle/…" typed without https://
    var key = 'cvlab.popup.' + p.key;
    try { if (localStorage.getItem(key) === today) return; } catch (e) {}

    var overlay = el('div', 'popup-overlay');
    var box = el('div', 'popup');
    box.setAttribute('role', 'dialog'); box.setAttribute('data-edit', 'popup:' + p.id);
    box.setAttribute('aria-label', p.title || '공지');
    box.style.setProperty('--popup-w', p.width + 'vw');
    var grip = el('div', 'popup-grip');
    grip.title = '끌어서 이동';
    var x = el('button', 'popup-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '닫기');
    grip.appendChild(el('span', '', p.title || '공지')); grip.appendChild(x);
    var body = el('div', 'popup-body');
    if (p.image) {
      var img = el('img'); img.src = p.image; img.alt = p.title || '';
      if (p.link) { var a = el('a'); a.href = p.link; a.target = '_blank'; a.rel = 'noopener'; a.appendChild(img); body.appendChild(a); }
      else body.appendChild(img);
    }
    if (p.html || p.link) {
      var tx = el('div', 'popup-text');
      if (p.html) { var pr = el('div', 'prose'); pr.innerHTML = p.html; tx.appendChild(pr); }
      if (p.link) { var more = el('a', 'more', p.linkLabel || '자세히 보기'); more.href = p.link; more.target = '_blank'; more.rel = 'noopener'; tx.appendChild(more); }
      body.appendChild(tx);
    }
    var foot = el('div', 'popup-foot');
    var hide = el('button', '', '오늘 하루 보지 않기'); hide.type = 'button';
    var close = el('button', 'popup-close', '닫기'); close.type = 'button';
    foot.appendChild(hide); foot.appendChild(close);
    box.appendChild(grip); box.appendChild(body); box.appendChild(foot); overlay.appendChild(box);

    // several popups open at once are staggered so every title bar stays reachable
    var pos = { x: shown * 36, y: shown * 36 }, drag = null;
    shown++;
    box.style.transform = 'translate(' + pos.x + 'px,' + pos.y + 'px)';
    function front() { overlay.style.zIndex = String(80 + (++zTop)); }
    function start(ev) {
      front();
      if (ev.target.closest('button, a')) return;
      drag = { px: ev.clientX, py: ev.clientY, x: pos.x, y: pos.y, rect: box.getBoundingClientRect() };
      ev.currentTarget.setPointerCapture(ev.pointerId);
      box.classList.add('dragging');
    }
    function move(ev) {
      if (!drag) return;
      var dx = ev.clientX - drag.px, dy = ev.clientY - drag.py, r = drag.rect, keep = 60;
      // keep a strip of the window on screen so it can always be grabbed again
      dx = Math.max(keep - r.right, Math.min(window.innerWidth - keep - r.left, dx));
      dy = Math.max(-r.top, Math.min(window.innerHeight - 44 - r.top, dy));
      pos.x = drag.x + dx; pos.y = drag.y + dy;
      box.style.transform = 'translate(' + pos.x + 'px,' + pos.y + 'px)';
    }
    function end() { drag = null; box.classList.remove('dragging'); }
    [grip, foot].forEach(function (h) {
      h.addEventListener('pointerdown', start); h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
    });
    box.addEventListener('pointerdown', front);

    function dismiss(forToday) {
      if (forToday) { try { localStorage.setItem(key, today); } catch (e) {} }
      overlay.remove();
      open.splice(open.indexOf(dismiss), 1);
    }
    hide.addEventListener('click', function () { dismiss(true); });
    close.addEventListener('click', function () { dismiss(false); });
    x.addEventListener('click', function () { dismiss(false); });
    open.push(dismiss);
    document.body.appendChild(overlay);
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && open.length) open[open.length - 1](false);
  });
})();

// mark a section heading (or the seminar toolbar) while it is pinned under the site header
(function () {
  var heads = document.querySelectorAll('.home .section > .wrap > .section-head, .section > .wrap .block > .sub-h, .section > .wrap > .toolbar');
  if (!heads.length || !('IntersectionObserver' in window)) return;
  var observers = {};
  [].forEach.call(heads, function (h) {
    var cs = getComputedStyle(h), top = parseInt(cs.top, 10);
    if (cs.position !== 'sticky' || isNaN(top)) return;
    // each pin offset needs its own observer: the line sits 1px below where the element sticks
    var io = observers[top] || (observers[top] = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var stuck = e.isIntersecting && e.intersectionRatio < 1 && e.boundingClientRect.top <= e.rootBounds.top + 1;
        e.target.classList.toggle('is-stuck', stuck);
      });
    }, { rootMargin: '-' + (top + 1) + 'px 0px 0px 0px', threshold: [0, 1] }));
    io.observe(h);
  });
})();

// seminars: titles are cut to one line, so keep the full text available on hover
[].forEach.call(document.querySelectorAll('.sem > summary h3'), function (h) { h.title = h.textContent.trim(); });

// member pages: a long publication list shows the first 5 with a toggle for the rest
(function () {
  if (!document.querySelector('.profile')) return;
  var SHOW = 5, MIN = 8;
  [].forEach.call(document.querySelectorAll('.block'), function (block) {
    var n = block.querySelectorAll(':scope > .pub').length;
    if (n < MIN) return;
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn btn-line fold-btn';
    function set(folded) {
      block.classList.toggle('is-folded', folded);
      btn.setAttribute('aria-expanded', folded ? 'false' : 'true');
      btn.textContent = folded ? '논문 ' + (n - SHOW) + '편 더 보기' : '접기';
    }
    btn.addEventListener('click', function () {
      var folding = !block.classList.contains('is-folded');
      set(folding);
      if (folding) block.scrollIntoView({ block: 'start' });
    });
    set(true);
    block.appendChild(btn);
  });
})();

// news: search box + pages of N rows (data-paged="N"); the page number lives in the address as #p2
(function () {
  var list = document.querySelector('.rows[data-paged]');
  if (!list) return;
  var SIZE = parseInt(list.getAttribute('data-paged'), 10) || 20;
  var rows = [].slice.call(list.children);
  var wrap = list.parentNode;
  var search = wrap.querySelector('.search');
  var empty = wrap.querySelector('[data-empty]');
  var pager = wrap.querySelector('.pager');
  var m = /^#p(\d+)$/.exec(location.hash);
  var page = m ? parseInt(m[1], 10) : 1;

  function btn(label, target, opts) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    if (opts && opts.name) b.setAttribute('aria-label', opts.name);
    if (opts && opts.current) b.setAttribute('aria-current', 'page');
    else if (opts && opts.off) b.disabled = true;
    else b.addEventListener('click', function () { page = target; render(true); });
    return b;
  }
  function render(jump) {
    var q = search ? search.value.trim().toLowerCase() : '';
    var hits = rows.filter(function (r) { return !q || r.textContent.toLowerCase().indexOf(q) !== -1; });
    var pages = Math.max(1, Math.ceil(hits.length / SIZE));
    page = Math.min(Math.max(1, page), pages);
    rows.forEach(function (r) { r.hidden = true; });
    hits.slice((page - 1) * SIZE, page * SIZE).forEach(function (r) { r.hidden = false; });
    if (empty) empty.hidden = hits.length !== 0;
    if (pager) {
      pager.textContent = '';
      pager.hidden = hits.length === 0;
      if (pages > 1) pager.appendChild(btn('←', page - 1, { name: '이전 페이지', off: page === 1 }));
      for (var i = 1; i <= pages; i++) pager.appendChild(btn(String(i), i, { name: i + '페이지', current: i === page }));
      if (pages > 1) pager.appendChild(btn('→', page + 1, { name: '다음 페이지', off: page === pages }));
    }
    try { history.replaceState(null, '', page > 1 ? '#p' + page : location.pathname + location.search); } catch (e) {}
    if (jump) wrap.scrollIntoView({ block: 'start' });
  }
  if (search) search.addEventListener('input', function () { page = 1; render(false); });
  render(false);
})();

// header menu: the highlight moves only on a click. It starts toward the clicked item and carries over to
// the next page (the position is remembered for one navigation), so it reads as moving, not blinking.
(function () {
  var nav = document.getElementById('nav');
  if (!nav) return;
  var links = [].slice.call(nav.querySelectorAll('a[data-t]'));
  if (!links.length) return;
  var current = nav.querySelector('a[data-t][aria-current="page"]');
  var ink = document.createElement('span');
  ink.className = 'nav-ink'; ink.setAttribute('aria-hidden', 'true');
  nav.insertBefore(ink, nav.firstChild);
  nav.classList.add('has-ink');
  var at = null; // {l, r} the highlight's current edges, in px from the menu's left / right

  function edges(a) { return { l: a.offsetLeft, r: nav.clientWidth - a.offsetLeft - a.offsetWidth }; }
  function put(pos, snap) {
    if (snap) ink.classList.add('snap');
    else if (at) {
      // the edge in the direction of travel moves first, the other one follows: a short stretch
      var right = pos.l > at.l;
      ink.style.setProperty('--ink-l', right ? '.78s' : '.58s');
      ink.style.setProperty('--ink-r', right ? '.58s' : '.78s');
    }
    ink.style.left = pos.l + 'px'; ink.style.right = pos.r + 'px';
    at = pos;
    if (snap) { void ink.offsetWidth; ink.classList.remove('snap'); }
  }
  function show(a, snap) { if (a) { put(edges(a), snap); ink.classList.add('on'); } else ink.classList.remove('on'); }

  var from = null;
  try { from = JSON.parse(sessionStorage.getItem('cvlab.nav')); sessionStorage.removeItem('cvlab.nav'); } catch (e) {}
  if (from && current && typeof from.l === 'number' && Date.now() - (from.t || 0) < 8000) {
    put({ l: from.l, r: from.r }, true); ink.classList.add('on');
    setTimeout(function () { show(current); }, 120); // after the first paint at the old position
  } else show(current, true);

  links.forEach(function (a) {
    a.addEventListener('click', function () { show(a); });
  });
  // the logo goes to the first menu item (About): start toward it the same way a menu click does
  var brand = document.querySelector('.site-header .brand');
  if (brand) brand.addEventListener('click', function () { if (current && current !== links[0]) show(links[0]); });
  // whichever link leaves this page (menu, logo, a link in the text), the next page starts the highlight from here
  var home = current ? edges(current) : null;
  window.addEventListener('pagehide', function () {
    if (!home) return;
    try { sessionStorage.setItem('cvlab.nav', JSON.stringify({ l: home.l, r: home.r, t: Date.now() })); } catch (e) {}
  });
  window.addEventListener('resize', function () { if (ink.classList.contains('on') && current) { show(current, true); home = edges(current); } });
})();
