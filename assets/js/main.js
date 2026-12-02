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
