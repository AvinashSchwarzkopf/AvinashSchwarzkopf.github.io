// Site behaviour: the rule-110 band behind the intro, the sticky nav's
// border, and one lightbox shared by the Bolivia gallery and race clips.
(function () {
  'use strict';

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------ CA band
  (function caBand() {
    var canvas = document.getElementById('ca-band');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var CELL = 7, RULE = 110;
    var cols = 0, rows = 0, grid = [], row = null, filled = 0, dpr = 1;
    var css = getComputedStyle(document.documentElement);
    var color = css.getPropertyValue('--cell').trim() || '181, 80, 43';
    var alpha = parseFloat(css.getPropertyValue('--cell-alpha')) || 0.24;

    function next(r) {
      var out = new Uint8Array(cols);
      for (var i = 0; i < cols; i++) {
        var l = r[(i - 1 + cols) % cols], c = r[i], rr = r[(i + 1) % cols];
        out[i] = (RULE >> ((l << 2) | (c << 1) | rr)) & 1;
      }
      return out;
    }

    function setup() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = canvas.offsetWidth, h = canvas.offsetHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      var newCols = Math.ceil(w / CELL), newRows = Math.ceil(h / CELL);
      if (newCols !== cols) {
        cols = newCols;
        row = new Uint8Array(cols);
        for (var i = 0; i < cols; i++) row[i] = Math.random() < 0.5 ? 1 : 0;
        // let the random start settle so the band opens on structure, not noise
        for (var k = 0; k < 60; k++) row = next(row);
        grid = []; filled = 0;
      }
      rows = newRows;
      if (reduceMotion) {
        grid = [];
        for (var j = 0; j < rows; j++) { grid.push(row); row = next(row); }
      }
      draw();
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'rgba(' + color + ', ' + alpha + ')';
      for (var y = 0; y < grid.length; y++) {
        var r = grid[y];
        for (var x = 0; x < cols; x++) {
          if (r[x]) ctx.fillRect(x * CELL, y * CELL, CELL - 1, CELL - 1);
        }
      }
    }

    function tick() {
      grid.push(row); row = next(row);
      if (grid.length > rows) grid.shift();
      draw();
    }

    setup();
    var resizeT;
    window.addEventListener('resize', function () { clearTimeout(resizeT); resizeT = setTimeout(setup, 150); });
    if (reduceMotion) return;

    var visible = true, timer = null;
    function start() { if (!timer) timer = setInterval(tick, 90); }
    function stop() { clearInterval(timer); timer = null; }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        visible = es[0].isIntersecting;
        visible && !document.hidden ? start() : stop();
      }).observe(canvas);
    }
    document.addEventListener('visibilitychange', function () {
      document.hidden || !visible ? stop() : start();
    });
    start();
  })();

  // ------------------------------------------------------------ nav border
  var nav = document.querySelector('.nav');
  if (nav) {
    var onScroll = function () { nav.classList.toggle('scrolled', window.scrollY > 8); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ------------------------------------------------------------ Klotski card
  // Loads the state graph only when the card comes near the screen. Before the
  // first click the graph turns slowly; clicking runs the agent and stops the
  // turning for good.
  (function klotskiCard() {
    var box = document.getElementById('klotski-card');
    if (!box) return;
    var canvas = box.querySelector('canvas');
    var statusEl = box.querySelector('.kl-status');
    var playBtn = box.querySelector('.kl-play');
    var base = 'projects/klotski/';
    var view = null, loading = false, wantRun = false, onScreen = false;

    function load(src) {
      return new Promise(function (res, rej) {
        var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }

    function init() {
      if (loading) return; loading = true;
      statusEl.textContent = 'loading…';
      load(base + 'data/graph.js')
        .then(function () { return load(base + 'data/pos.js'); })
        .then(function () { return load(base + 'klotski.js'); })
        .then(function () {
          view = window.KlotskiView(canvas, {
            yaw: 1.57, pitch: 0, wheel: false, refitOnResize: true, fitMargin: 0.04,
            onStatus: function (s) {
              if (s.solved) { statusEl.textContent = 'solved in ' + s.steps + ' steps'; box.classList.remove('running'); playBtn.innerHTML = '&#8635; Run again'; }
              else if (s.capped) { statusEl.textContent = 'stuck after ' + s.steps + ' steps'; box.classList.remove('running'); playBtn.innerHTML = '&#8635; Run again'; }
              else statusEl.textContent = 'step ' + s.steps;
            }
          });
          view.fit(0.04);
          box.classList.add('ready');
          statusEl.textContent = '';
          if (onScreen) view.start(); else view.draw();
          if (wantRun) run();
        })
        .catch(function () { statusEl.textContent = ''; loading = false; });
    }

    function run() {
      if (!view) { wantRun = true; init(); return; }
      view.state.auto = false;          // no more idle turning once clicked
      box.classList.add('running');
      view.run();
      view.start();
    }

    var started = false;
    canvas.addEventListener('click', function () { if (!started) { started = true; run(); } });
    playBtn.addEventListener('click', function () { started = true; run(); });
    document.querySelectorAll('[data-klotski-run]').forEach(function (b) {
      b.addEventListener('click', function () { started = true; run(); });
    });

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        onScreen = es[0].isIntersecting;
        if (onScreen) { if (!view) init(); else view.start(); }
        else if (view) view.pause();
      }, { rootMargin: '300px' }).observe(box);
    } else { onScreen = true; init(); }
  })();

  // ------------------------------------------------------------ lightbox
  var dlg = document.getElementById('lightbox');
  if (!dlg || typeof dlg.showModal !== 'function') return;
  var media = dlg.querySelector('.media'), cap = dlg.querySelector('.caption');
  var items = [], index = 0, opener = null;

  function render() {
    var it = items[index];
    media.innerHTML = '';
    var el;
    if (it.type === 'video') {
      el = document.createElement('video');
      el.src = it.src; el.controls = true; el.playsInline = true; el.autoplay = true;
      if (it.loop) { el.loop = true; el.muted = true; }
      if (it.poster) el.poster = it.poster;
    } else {
      el = document.createElement('img');
      el.src = it.src; el.alt = it.alt || '';
    }
    media.appendChild(el);
    cap.innerHTML = it.caption || '';
    if (items.length > 1) cap.innerHTML += ' <span style="opacity:.6">&middot; ' + (index + 1) + ' / ' + items.length + '</span>';
  }

  function open(list, i, from) {
    items = list; index = i || 0; opener = from || document.activeElement;
    if (items.length > 1) dlg.removeAttribute('data-single'); else dlg.setAttribute('data-single', '');
    render();
    dlg.showModal();
  }
  function close() { dlg.close(); }
  dlg.addEventListener('close', function () {
    var v = media.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
    media.innerHTML = '';
    if (opener && opener.focus) opener.focus();
  });
  function step(d) { index = (index + d + items.length) % items.length; render(); }

  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.querySelector('.prev').addEventListener('click', function () { step(-1); });
  dlg.querySelector('.next').addEventListener('click', function () { step(1); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.classList.contains('stage')) close(); });
  dlg.addEventListener('keydown', function (e) {
    if (items.length < 2) return;
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  });

  // galleries
  document.querySelectorAll('[data-gallery]').forEach(function (g) {
    var btns = Array.prototype.slice.call(g.querySelectorAll('button[data-src]'));
    var list = btns.map(function (b) {
      var img = b.querySelector('img');
      return {
        src: b.getAttribute('data-src'), type: b.getAttribute('data-type') || 'image',
        poster: b.getAttribute('data-poster'), caption: b.getAttribute('data-caption'),
        alt: img ? img.alt : b.getAttribute('aria-label'), loop: true
      };
    });
    btns.forEach(function (b, i) { b.addEventListener('click', function () { open(list, i, b); }); });
    var name = g.getAttribute('data-gallery');
    document.querySelectorAll('[data-open-gallery="' + name + '"]').forEach(function (b) {
      b.addEventListener('click', function () { open(list, 0, b); });
    });
  });

  // race clips
  document.querySelectorAll('.clip[data-video]').forEach(function (b) {
    b.addEventListener('click', function () {
      open([{ src: b.getAttribute('data-video'), type: 'video', caption: b.getAttribute('data-caption') }], 0, b);
    });
  });

  var yr = document.getElementById('yr');
  if (yr) yr.textContent = new Date().getFullYear();
})();
