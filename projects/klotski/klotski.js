// Klotski state graph + spatial navigation agent.
// Expects window.GRAPH = {n, links:[[s,t],...], start, goals:[...]}
// and window.POS = [x0,y0,z0, x1,y1,z1, ...] (a precomputed 3D force layout).
//
// The agent never sees the puzzle. It only knows where states sit in space.
// Each step it imagines K short random walks of length L from where it stands,
// scores each by how close its endpoint lands to the nearest goal (straight-line
// distance in the layout), penalises places it has already been, and takes the
// first step of the best walk.
(function () {
  'use strict';

  var K = 5, L = 7, LAMBDA = 60, MAX_STEPS = 3000, STEP_MS = 60;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function KlotskiView(canvas, opts) {
    opts = opts || {};
    var G = window.GRAPH, P = window.POS;
    var n = G.n, links = G.links;
    var goals = new Set(G.goals), goalList = G.goals;
    var rand = opts.seed != null ? mulberry32(opts.seed) : Math.random;

    // adjacency
    var adj = new Array(n);
    for (var i = 0; i < n; i++) adj[i] = [];
    for (i = 0; i < links.length; i++) {
      adj[links[i][0]].push(links[i][1]);
      adj[links[i][1]].push(links[i][0]);
    }

    // centre + scale (robust: 98th percentile radius)
    function median(k) {
      var a = new Float32Array(n);
      for (var j = 0; j < n; j++) a[j] = P[3*j+k];
      a.sort(); return a[n >> 1];
    }
    var cx = median(0), cy = median(1), cz = median(2);
    var radii = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var dx = P[3*i]-cx, dy = P[3*i+1]-cy, dz = P[3*i+2]-cz;
      radii[i] = Math.sqrt(dx*dx+dy*dy+dz*dz);
    }
    var sorted = Array.from(radii).sort(function (a, b) { return a - b; });
    var R = sorted[Math.floor(n * 0.98)];

    var proj = new Float32Array(n * 2);
    var state = {
      yaw: opts.yaw != null ? opts.yaw : 0.6,
      pitch: opts.pitch != null ? opts.pitch : 0.35,
      zoom: opts.zoom || 1, ox: 0, oy: 0,
      auto: opts.autoRotate !== false
    };

    // ---- agent ----
    var agent, trail, visits, rollouts, timer = null, solved = false, onStatus = opts.onStatus || function () {};

    function d2goal(id) {
      var best = Infinity, x = P[3*id], y = P[3*id+1], z = P[3*id+2];
      for (var g = 0; g < goalList.length; g++) {
        var q = goalList[g], dx = x-P[3*q], dy = y-P[3*q+1], dz = z-P[3*q+2];
        var dd = dx*dx+dy*dy+dz*dz;
        if (dd < best) best = dd;
      }
      return Math.sqrt(best);
    }

    function walk(from) {
      var w = [from], cur = from;
      for (var s = 0; s < L; s++) {
        var ns = adj[cur];
        cur = ns[Math.floor(rand() * ns.length)];
        w.push(cur);
      }
      return w;
    }

    function step() {
      var best = null, bestScore = Infinity, bestGoalAt = -1;
      rollouts = [];
      for (var k = 0; k < K; k++) {
        var w = walk(agent), at = -1;
        rollouts.push(w);
        for (var j = 1; j < w.length; j++) if (goals.has(w[j])) { at = j; break; }
        var score = at >= 0 ? -1000 + at
          : d2goal(w[w.length-1]) + LAMBDA * (visits.get(w[w.length-1]) || 0);
        if (score < bestScore) { bestScore = score; best = w; bestGoalAt = at; }
      }
      var upto = bestGoalAt >= 0 ? bestGoalAt : 1;
      for (var s = 1; s <= upto; s++) {
        agent = best[s];
        trail.push(agent);
        visits.set(agent, (visits.get(agent) || 0) + 1);
      }
      if (goals.has(agent)) solved = true;
    }

    function reset() {
      agent = G.start; trail = [agent]; visits = new Map([[agent, 1]]);
      rollouts = []; solved = false;
    }

    function status() {
      var steps = trail.length - 1;
      onStatus({ steps: steps, solved: solved, capped: !solved && steps >= MAX_STEPS });
    }

    function run() {
      stop(); reset(); status();
      timer = setInterval(function () {
        step(); status();
        if (solved || trail.length - 1 >= MAX_STEPS) { stop(); }
      }, STEP_MS);
    }
    function stop() { if (timer) clearInterval(timer); timer = null; }
    function runToEnd() {
      reset();
      while (!solved && trail.length - 1 < MAX_STEPS) step();
      status();
    }

    // ---- drawing ----
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, dpr = 1;
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      var r = canvas.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
      canvas.width = W * dpr; canvas.height = H * dpr;
    }

    function project() {
      var cyaw = Math.cos(state.yaw), syaw = Math.sin(state.yaw);
      var cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      var s = (Math.min(W, H) * 0.47 * state.zoom) / R;
      var camD = R * 3.2;
      for (var i = 0; i < n; i++) {
        var x = P[3*i]-cx, y = P[3*i+1]-cy, z = P[3*i+2]-cz;
        var x1 = cyaw*x + syaw*z, z1 = -syaw*x + cyaw*z;
        var y2 = cp*y - sp*z1, z2 = sp*y + cp*z1;
        var persp = camD / (camD - z2);
        proj[2*i] = W/2 + state.ox + x1 * s * persp;
        proj[2*i+1] = H/2 + state.oy - y2 * s * persp;
      }
    }

    var C = opts.colors || {
      bg: '#0f1012', edge: 'rgba(236,230,218,0.07)', node: 'rgba(236,230,218,0.35)',
      goal: '#ff6a55', start: '#7ad98a', trail: '#7fa8ff', roll: 'rgba(255,255,255,0.55)'
    };

    function poly(ids, upto) {
      ctx.beginPath();
      ctx.moveTo(proj[2*ids[0]], proj[2*ids[0]+1]);
      for (var i = 1; i < (upto || ids.length); i++) ctx.lineTo(proj[2*ids[i]], proj[2*ids[i]+1]);
    }

    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
      project();
      // edges
      ctx.strokeStyle = C.edge; ctx.lineWidth = 1;
      ctx.beginPath();
      for (var e = 0; e < links.length; e++) {
        var a = links[e][0], b = links[e][1];
        ctx.moveTo(proj[2*a], proj[2*a+1]); ctx.lineTo(proj[2*b], proj[2*b+1]);
      }
      ctx.stroke();
      // nodes
      ctx.fillStyle = C.node;
      for (var i = 0; i < n; i++) ctx.fillRect(proj[2*i]-0.6, proj[2*i+1]-0.6, 1.2, 1.2);
      // goals
      ctx.fillStyle = C.goal;
      for (i = 0; i < goalList.length; i++) {
        var g = goalList[i]; ctx.fillRect(proj[2*g]-1.3, proj[2*g+1]-1.3, 2.6, 2.6);
      }
      // rollouts
      if (rollouts && rollouts.length && !solved) {
        ctx.strokeStyle = C.roll; ctx.lineWidth = 1;
        for (i = 0; i < rollouts.length; i++) { poly(rollouts[i]); ctx.stroke(); }
      }
      // trail (glow + core)
      if (trail && trail.length > 1) {
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.strokeStyle = 'rgba(127,168,255,0.22)'; ctx.lineWidth = 6; poly(trail); ctx.stroke();
        ctx.strokeStyle = C.trail; ctx.lineWidth = 1.6; poly(trail); ctx.stroke();
      }
      // start
      var st = G.start;
      ctx.fillStyle = C.start; ctx.beginPath(); ctx.arc(proj[2*st], proj[2*st+1], 4.5, 0, 7); ctx.fill();
      // agent
      if (agent != null) {
        ctx.fillStyle = solved ? C.goal : '#ffffff';
        ctx.beginPath(); ctx.arc(proj[2*agent], proj[2*agent+1], 4, 0, 7); ctx.fill();
        ctx.strokeStyle = C.trail; ctx.lineWidth = 2; ctx.stroke();
      }
    }

    // ---- interaction ----
    var dragging = false, lx = 0, ly = 0, lastInteract = 0;
    canvas.addEventListener('pointerdown', function (e) {
      dragging = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId);
      lastInteract = performance.now();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      state.yaw += (e.clientX - lx) * 0.006;
      state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch + (e.clientY - ly) * 0.006));
      lx = e.clientX; ly = e.clientY; lastInteract = performance.now();
    });
    canvas.addEventListener('pointerup', function () { dragging = false; });
    canvas.addEventListener('pointercancel', function () { dragging = false; });
    if (opts.wheel !== false) {
      canvas.addEventListener('wheel', function (e) {
        e.preventDefault();
        state.zoom = Math.max(0.5, Math.min(12, state.zoom * Math.pow(1.0015, -e.deltaY)));
        lastInteract = performance.now();
      }, { passive: false });
    }

    // Fit the 1st-99th percentile of projected nodes into the frame.
    function fit(margin) {
      margin = margin == null ? 0.06 : margin;
      state.ox = 0; state.oy = 0;
      project();
      var xs = new Float32Array(n), ys = new Float32Array(n);
      for (var i = 0; i < n; i++) { xs[i] = proj[2*i]; ys[i] = proj[2*i+1]; }
      xs.sort(); ys.sort();
      var lo = Math.floor(n * 0.01), hi = Math.floor(n * 0.99);
      var bw = xs[hi] - xs[lo], bh = ys[hi] - ys[lo];
      var f = Math.min(W * (1 - 2*margin) / bw, H * (1 - 2*margin) / bh);
      state.zoom *= f;
      project();
      for (i = 0; i < n; i++) { xs[i] = proj[2*i]; ys[i] = proj[2*i+1]; }
      xs.sort(); ys.sort();
      state.ox = W/2 - (xs[lo] + xs[hi]) / 2;
      state.oy = H/2 - (ys[lo] + ys[hi]) / 2;
    }

    var raf = null;
    function loop(t) {
      if (state.auto && !dragging && t - lastInteract > 2500) state.yaw += 0.0012;
      draw();
      raf = requestAnimationFrame(loop);
    }

    resize();
    window.addEventListener('resize', function () { resize(); if (opts.refitOnResize) fit(opts.fitMargin); });
    reset();

    return {
      run: run, stop: stop, fit: fit,
      closest: function () { var b = Infinity; for (var i = 0; i < trail.length; i++) b = Math.min(b, d2goal(trail[i])); return b; },
      distinct: function () { return visits.size; }, runToEnd: runToEnd, draw: draw, reset: reset,
      start: function () { if (!raf) raf = requestAnimationFrame(loop); },
      pause: function () { if (raf) cancelAnimationFrame(raf); raf = null; },
      state: state,
      zoomBy: function (f) { state.zoom = Math.max(0.5, Math.min(12, state.zoom * f)); }
    };
  }

  window.KlotskiView = KlotskiView;
})();
