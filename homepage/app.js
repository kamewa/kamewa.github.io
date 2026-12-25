(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var app = $('#app');
  var state = { i: 0, look: 'map', show: false, turn: 0 };
  var phone = window.matchMedia('(max-width:960px)');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function indexOf(id) { return TOOLS.findIndex(function (t) { return t.id === id; }); }
  function catOf(t) { return CATEGORIES.find(function (c) { return c.id === t.cat; }); }
  function press(b, on) { b.setAttribute('aria-pressed', on ? 'true' : 'false'); }

  /* 建立畫面 */
  function source(t, look) { return look === 'stage' && !phone.matches && t.stage && t.stage.img ? t.stage.img : t.img; }
  function buildPics(root, look) {
    TOOLS.forEach(function (t) {
      var box = el('div', 'pic'), img = el('img');
      img.alt = '';
      if (look === 'stage' && t.stage) {
        box.style.background = t.stage.bg || '';
        ['x', 'y', 'w', 'h'].forEach(function (k) { if (t.stage[k]) img.style.setProperty('--' + k, t.stage[k]); });
      }
      box.appendChild(img);
      root.appendChild(box);
    });
  }
  function buildCards(root) {
    TOOLS.forEach(function (t) {
      var card = el('div', 'lay card');
      var h = el('h2');
      t.q.split('\n').forEach(function (line, n) { if (n) h.appendChild(el('br')); h.appendChild(document.createTextNode(line)); });
      card.appendChild(h);
      card.appendChild(el('p', 'name', t.name));
      card.appendChild(el('p', 'desc', t.desc));
      var gap = el('div', 'gap');
      if (t.lesson) {
        var a = el('a', 'lesson', '先複習：' + t.lesson.name);
        a.href = t.lesson.link; a.target = '_blank'; a.rel = 'noopener';
        gap.appendChild(a);
      }
      card.appendChild(gap);
      var go = el('a', 'go', '開始使用');
      go.href = t.link; go.target = '_blank'; go.rel = 'noopener';
      go.setAttribute('aria-label', '開始使用' + t.name);
      card.appendChild(go);
      root.appendChild(card);
    });
  }
  function buildCats(root) {
    CATEGORIES.forEach(function (c) {
      var b = el('button', '', c.name);
      b.addEventListener('click', function () {
        if (TOOLS[state.i].cat !== c.id) pick(TOOLS.findIndex(function (t) { return t.cat === c.id; }));
      });
      root.appendChild(b);
    });
  }
  function buildRows(root, thumbs) {
    CATEGORIES.forEach(function (c) {
      var row = el('div', 'lay row');
      TOOLS.forEach(function (t, i) {
        if (t.cat !== c.id) return;
        var b = el('button');
        if (thumbs) { var m = el('img'); m.alt = ''; m.loading = 'lazy'; m.src = t.img; b.appendChild(m); }
        b.appendChild(el('span', '', t.name));
        b.dataset.i = i;
        b.addEventListener('click', function () { pick(i); });
        row.appendChild(b);
      });
      root.appendChild(row);
    });
  }
  function buildAll() {
    var root = $('.groups');
    CATEGORIES.forEach(function (c) {
      var g = el('div'), h = el('h3', '', c.name);
      h.style.background = c.color;
      g.appendChild(h);
      TOOLS.forEach(function (t, i) {
        if (t.cat !== c.id) return;
        var b = el('button', '', t.name);
        b.dataset.text = (t.name + t.q + t.desc + c.name + (t.lesson ? t.lesson.name : '')).replace(/\s/g, '').toLowerCase();
        b.addEventListener('click', function () { close(); pick(i); });
        g.appendChild(b);
      });
      root.appendChild(g);
    });
  }

  /* 圖片等到要用才下載；下載好才開始換畫面 */
  function load(i, look) {
    var img = $('#' + look + ' .pics').children[i].firstChild, src = source(TOOLS[i], look);
    if (img.getAttribute('src') !== src) img.src = src;
    var ready = img.decode ? img.decode().catch(function () {}) : Promise.resolve();
    return Promise.race([ready, new Promise(function (r) { setTimeout(r, 2500); })]);
  }
  function preload() {
    var list = TOOLS.map(function (t, i) { return i; }), look = state.look;
    (function next() { if (list.length && look === state.look) load(list.shift(), look).then(next); })();
  }

  function pick(i) {
    if (i < 0 || i === state.i) return;
    var turn = ++state.turn;
    load(i, state.look).then(function () {
      if (turn !== state.turn) return;
      var old = state.i;
      state.i = i;
      paint(old);
      remember();
    });
  }
  function paint(old) {
    var t = TOOLS[state.i], c = catOf(t), k = CATEGORIES.indexOf(c);
    $$('.pics').forEach(function (p) {
      Array.prototype.forEach.call(p.children, function (n, i) {
        n.className = 'pic' + (i === state.i ? ' on' : i === old ? ' prev' : '');
        n.firstChild.alt = i === state.i ? t.name + '的畫面' : '';
      });
    });
    $$('.tint').forEach(function (n) {
      n.style.backgroundColor = c.color;
      Array.prototype.forEach.call(n.children, function (x, i) { x.classList.toggle('on', i === state.i); });
    });
    $$('.rows').forEach(function (n) { Array.prototype.forEach.call(n.children, function (x, i) { x.classList.toggle('on', i === k); }); });
    $$('.rows button').forEach(function (b) { press(b, Number(b.dataset.i) === state.i); });
    $$('.cats>div').forEach(function (n) {
      Array.prototype.forEach.call(n.children, function (b, i) { press(b, i === k); b.style.backgroundColor = i === k ? c.color : ''; });
    });
    if (phone.matches) { var on = $('.dock .cats [aria-pressed=true]'), bar = $('.dock .cats'); if (on) bar.scrollLeft = on.offsetLeft - 40; }
  }

  function setLook(look) {
    state.look = look;
    load(state.i, look).then(function () {
      if (state.look !== look) return;
      $$('.look').forEach(function (n) { n.classList.toggle('on', n.id === look); });
      paintLook();
      remember();
      preload();
    });
  }
  function paintLook() { $$('[data-look]').forEach(function (b) { press(b, b.dataset.look === state.look); }); }

  function setShow(on) {
    state.show = on;
    app.classList.toggle('showing', on);
    $('#show').textContent = on ? '離開投影' : '投影模式';
  }

  /* 網址記住目前的教材，例如 #river-sim 或 #river-sim/stage */
  function remember() {
    try { history.replaceState(null, '', '#' + TOOLS[state.i].id + (state.look === 'stage' ? '/stage' : '')); } catch (e) {}
  }
  function fromUrl() { return location.hash.slice(1).split('/'); }

  /* 訊息框 */
  var last = null;
  function open(id, focus) {
    var was = $('.box.on');
    if (!was) last = document.activeElement;
    if (was) was.classList.remove('on');
    var box = $('#' + id);
    box.classList.add('on');
    app.inert = true;
    if (id === 'all') { $('#search').value = ''; filter(); }
    var target = focus ? $('#' + focus) : $('[data-close]', box);
    setTimeout(function () { if (target) target.focus(); }, 60);
  }
  function close() {
    var box = $('.box.on');
    if (!box) return;
    box.classList.remove('on');
    app.inert = false;
    if (last && last.focus) last.focus();
  }
  function filter() {
    var w = $('#search').value.replace(/\s/g, '').toLowerCase().replace(/台/g, '臺'), any = false;
    $$('.groups>div').forEach(function (g) {
      var some = false;
      $$('button', g).forEach(function (b) { var ok = b.dataset.text.replace(/台/g, '臺').indexOf(w) >= 0; b.hidden = !ok; some = some || ok; });
      g.hidden = !some; any = any || some;
    });
    $('.none').hidden = any;
  }

  $$('.map .pics').forEach(function (n) { buildPics(n, 'map'); });
  $$('.stage .pics').forEach(function (n) { buildPics(n, 'stage'); });
  $$('.tint').forEach(buildCards);
  $$('.cats>div').forEach(buildCats);
  buildRows($('.map .rows'), false);
  buildRows($('.stage .rows'), true);
  buildAll();

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-open],[data-close],[data-look]');
    if (!b) { if (e.target.classList && e.target.classList.contains('box')) close(); return; }
    if (b.dataset.look) { if (b.dataset.look !== state.look) setLook(b.dataset.look); if (b.closest('.box')) close(); }
    else if (b.dataset.open) open(b.dataset.open, b.dataset.focus);
    else close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if ($('.box.on')) close(); else if (state.show) setShow(false);
  });
  $('#show').addEventListener('click', function () { setShow(!state.show); });
  $('#search').addEventListener('input', filter);
  window.addEventListener('hashchange', function () {
    var u = fromUrl(), i = indexOf(u[0]);
    if (i >= 0) pick(i);
    if ((u[1] === 'stage' ? 'stage' : 'map') !== state.look && i >= 0) setLook(u[1] === 'stage' ? 'stage' : 'map');
  });
  phone.addEventListener('change', function () { load(state.i, state.look); });

  var u = fromUrl(), first = indexOf(u[0]);
  state.i = first >= 0 ? first : Math.max(0, indexOf(FIRST_TOOL));
  state.look = first >= 0 && u[1] === 'stage' ? 'stage' : 'map';
  app.classList.add('start');
  $$('.look').forEach(function (n) { n.classList.toggle('on', n.id === state.look); });
  paint(-1); paintLook(); load(state.i, state.look);
  setTimeout(function () { app.classList.remove('start'); }, 100);
  window.addEventListener('load', function () { setTimeout(preload, 800); });
})();
