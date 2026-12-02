// Mountain weather scene. ES5 only (frame WebView is Chrome 44).
// Static parts (sky, stars, sun/moon, clouds, mountains, snowcaps) are SVG;
// moving parts (rain, snow, wind gusts) are drawn on a canvas on top.
var Scene = (function () {
  var W = 1280, H = 230, NS = 'http://www.w3.org/2000/svg';
  var svg, canvas, ctx;
  var capsGroups = [], mtnPolys = [], capPolys = [], skyRect, starsGroup, sunGroup, moonGroup, moonLit, cloudGroup, mtnGroup, tintRect;
  var clouds = [];
  var state = { rain: false, snow: false, wind: false, cloudy: false, night: false, moonPhase: 0 };
  var drops = [], flakes = [], gusts = [];
  var running = false, lastT = 0;

  var RANGES = [
    { color: '#d3dbd6', night: '#8994a2', caps: true, pts: [[0, 172], [90, 146], [170, 154], [260, 108], [330, 130], [420, 84], [500, 114], [590, 72], [680, 110], [760, 90], [850, 122], [940, 80], [1030, 112], [1120, 90], [1210, 122], [1280, 104]] },
    { color: '#b3c4b6', night: '#77878f', caps: true, pts: [[0, 192], [120, 164], [230, 178], [320, 134], [410, 162], [520, 122], [610, 152], [700, 126], [800, 160], [900, 132], [990, 162], [1100, 138], [1200, 166], [1280, 152]] },
    { color: '#90a893', night: '#64777e', caps: false, pts: [[0, 212], [150, 194], [300, 206], [450, 186], [620, 202], [780, 188], [950, 204], [1100, 190], [1280, 202]] }
  ];
  var SUN = { x: 790, y: 64, r: 30 };

  function el(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) { if (attrs.hasOwnProperty(k)) { e.setAttribute(k, attrs[k]); } }
    if (parent) { parent.appendChild(e); }
    return e;
  }
  function ptsStr(pts) {
    var s = [];
    for (var i = 0; i < pts.length; i++) { s.push(pts[i][0] + ',' + pts[i][1]); }
    return s.join(' ');
  }
  function lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }

  function buildSky() {
    var defs = el('defs', {}, svg);
    var g = el('linearGradient', { id: 'nightsky', x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0', 'stop-color': '#141c33' }, g);
    el('stop', { offset: '1', 'stop-color': '#2f3d63' }, g);
    skyRect = el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#nightsky)', display: 'none' }, svg);
    starsGroup = el('g', { fill: '#ffffff', display: 'none' }, svg);
    // fixed pseudo-random stars so they don't jump around on reload
    var seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 70; i++) {
      el('circle', { cx: (rnd() * W).toFixed(1), cy: (rnd() * 150).toFixed(1), r: (0.6 + rnd() * 1.3).toFixed(2), opacity: (0.45 + rnd() * 0.55).toFixed(2) }, starsGroup);
    }
  }

  function buildMountains() {
    mtnGroup = el('g', {}, svg);
    for (var r = 0; r < RANGES.length; r++) {
      var rg = RANGES[r];
      var poly = rg.pts.concat([[W, H], [0, H]]);
      mtnPolys.push({ e: el('polygon', { points: ptsStr(poly), fill: rg.color }, mtnGroup), day: rg.color, night: rg.night });
      if (!rg.caps) { continue; }
      // caps sit right on top of their own range, so nearer ranges cover them
      var capG = el('g', {}, mtnGroup);
      capsGroups.push(capG);
      for (var i = 1; i < rg.pts.length - 1; i++) {
        var P = rg.pts[i], L = rg.pts[i - 1], R = rg.pts[i + 1];
        if (P[1] < L[1] && P[1] < R[1]) {
          var t = r === 0 ? 0.36 : 0.3;
          var a = lerp(P, L, t), b = lerp(P, R, t);
          var m1 = lerp(a, b, 0.3), m2 = lerp(a, b, 0.55), m3 = lerp(a, b, 0.8);
          capPolys.push(el('polygon', {
            points: ptsStr([P, b, [m3[0], m3[1] + 4], [m2[0], m2[1] - 3], [m1[0], m1[1] + 5], a]),
            fill: '#ffffff'
          }, capG));
        }
      }
    }
  }

  function buildSun() {
    sunGroup = el('g', {}, svg);
    el('circle', { cx: SUN.x, cy: SUN.y, r: SUN.r + 16, fill: '#f6c65b', opacity: '0.25' }, sunGroup);
    for (var i = 0; i < 12; i++) {
      var ang = i * Math.PI / 6;
      el('line', {
        x1: SUN.x + Math.cos(ang) * (SUN.r + 8), y1: SUN.y + Math.sin(ang) * (SUN.r + 8),
        x2: SUN.x + Math.cos(ang) * (SUN.r + 18), y2: SUN.y + Math.sin(ang) * (SUN.r + 18),
        stroke: '#f2b33d', 'stroke-width': 3, 'stroke-linecap': 'round'
      }, sunGroup);
    }
    el('circle', { cx: SUN.x, cy: SUN.y, r: SUN.r, fill: '#f4b63e' }, sunGroup);
  }

  function buildMoon() {
    moonGroup = el('g', { display: 'none' }, svg);
    el('circle', { cx: SUN.x, cy: SUN.y, r: SUN.r + 12, fill: '#e9edf5', opacity: '0.12' }, moonGroup);
    el('circle', { cx: SUN.x, cy: SUN.y, r: SUN.r, fill: '#3a4566' }, moonGroup);
    moonLit = el('path', { fill: '#f1efe6' }, moonGroup);
  }

  // Lit part of the moon for phase p (0 new, 0.5 full, 1 new). Northern hemisphere view.
  function moonPath(p) {
    var R = SUN.r, cx = SUN.x, cy = SUN.y;
    var rx = Math.abs(Math.cos(2 * Math.PI * p)) * R;
    var top = cx + ',' + (cy - R), bottom = cx + ',' + (cy + R);
    if (p < 0.5) {
      var sweepW = p < 0.25 ? 0 : 1;
      return 'M' + top + ' A' + R + ',' + R + ' 0 0 1 ' + bottom + ' A' + rx.toFixed(2) + ',' + R + ' 0 0 ' + sweepW + ' ' + top + 'Z';
    }
    var sweep = p > 0.75 ? 1 : 0;
    return 'M' + top + ' A' + R + ',' + R + ' 0 0 0 ' + bottom + ' A' + rx.toFixed(2) + ',' + R + ' 0 0 ' + sweep + ' ' + top + 'Z';
  }

  function makeCloud(cx, cy, s, extra) {
    var g = el('g', {}, cloudGroup);
    el('circle', { cx: -32 * s, cy: 4 * s, r: 22 * s }, g);
    el('circle', { cx: 0, cy: -12 * s, r: 32 * s }, g);
    el('circle', { cx: 34 * s, cy: 2 * s, r: 24 * s }, g);
    el('rect', { x: -54 * s, y: 2 * s, width: 112 * s, height: 24 * s, rx: 12 * s }, g);
    clouds.push({ g: g, x: cx, y: cy, phase: Math.random() * 6.28, extra: !!extra });
  }

  function buildClouds() {
    cloudGroup = el('g', { fill: '#ffffff' }, svg);
    makeCloud(SUN.x + 4, SUN.y + 2, 1.45, false);
    makeCloud(SUN.x - 110, SUN.y + 34, 0.8, false);
    makeCloud(SUN.x + 96, SUN.y + 26, 0.85, false);
    // extra clouds that only show for rain or snow
    makeCloud(470, 52, 0.9, true);
    makeCloud(610, 34, 0.75, true);
    makeCloud(380, 70, 0.7, true);
    makeCloud(940, 40, 0.8, true);
  }

  function placeClouds(t) {
    for (var i = 0; i < clouds.length; i++) {
      var c = clouds[i];
      var dx = Math.sin(t / 9000 + c.phase) * 14;
      c.g.setAttribute('transform', 'translate(' + (c.x + dx).toFixed(1) + ',' + c.y + ')');
    }
  }

  function init(svgEl, canvasEl) {
    svg = svgEl; canvas = canvasEl; ctx = canvas.getContext('2d');
    buildSky();
    tintRect = el('rect', { x: 0, y: 0, width: W, height: H, fill: '#9aa3ad', opacity: '0' }, svg);
    buildSun();
    buildMoon();
    buildClouds();
    buildMountains();
    placeClouds(0);
    apply();
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  function resetDrop(d, top) {
    d.x = rand(320, W + 60); d.y = top ? rand(-H, 0) : rand(-20, H);
    d.len = rand(12, 18); d.v = rand(9, 12);
  }
  function resetFlake(f, top) {
    f.x = rand(300, W); f.y = top ? rand(-30, -4) : rand(-10, H);
    f.r = rand(1.6, 3.6); f.v = rand(0.6, 1.4); f.ph = rand(0, 6.28);
  }
  function resetGust(g, start) {
    g.len = rand(140, 240); g.x = start ? rand(0, W) : rand(-g.len - 200, -g.len);
    g.y = rand(70, 196); g.v = rand(5, 8); g.amp = rand(4, 9); g.ph = rand(0, 6.28);
  }

  function ensureParticles() {
    var i;
    if (state.rain && drops.length === 0) { for (i = 0; i < 90; i++) { var d = {}; resetDrop(d, false); drops.push(d); } }
    if (!state.rain) { drops = []; }
    if (state.snow && flakes.length === 0) { for (i = 0; i < 70; i++) { var f = {}; resetFlake(f, false); flakes.push(f); } }
    if (!state.snow) { flakes = []; }
    if (state.wind && gusts.length === 0) { for (i = 0; i < 6; i++) { var g = {}; resetGust(g, true); gusts.push(g); } }
    if (!state.wind) { gusts = []; }
  }

  function drawRain(k) {
    var slant = state.wind ? 4.5 : 2;
    ctx.strokeStyle = state.night ? 'rgba(170, 190, 220, 0.55)' : 'rgba(70, 105, 150, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (var i = 0; i < drops.length; i++) {
      var d = drops[i];
      d.y += d.v * k; d.x -= slant * k;
      if (d.y > H) { resetDrop(d, true); }
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x + slant * d.len / d.v, d.y - d.len);
    }
    ctx.stroke();
  }

  function drawSnow(k, t) {
    var drift = state.wind ? 1.6 : 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.strokeStyle = 'rgba(120, 135, 150, 0.35)';
    ctx.lineWidth = 0.8;
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.v * k;
      f.x += (Math.sin(t / 900 + f.ph) * 0.5 + drift) * k;
      if (f.y > H || f.x > W + 10) { resetFlake(f, true); }
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, 6.2832);
      ctx.fill();
      ctx.stroke();
    }
  }

  function drawWind(k) {
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    for (var i = 0; i < gusts.length; i++) {
      var g = gusts[i];
      g.x += g.v * k;
      if (g.x - g.len > W) { resetGust(g, false); }
      var head = g.x, tail = g.x - g.len;
      var mid = (head + tail) / 2;
      var alpha = Math.max(0, Math.min(1, 1 - Math.abs(mid - W / 2) / (W / 2 + 120))) * 0.9;
      ctx.strokeStyle = 'rgba(255, 255, 255, ' + alpha.toFixed(2) + ')';
      ctx.beginPath();
      for (var s = 0; s <= 24; s++) {
        var px = tail + g.len * s / 24;
        var py = g.y + Math.sin(px * 0.018 + g.ph) * g.amp;
        if (s === 0) { ctx.moveTo(px, py); } else { ctx.lineTo(px, py); }
      }
      // small curl at the front of the gust
      var hy = g.y + Math.sin(head * 0.018 + g.ph) * g.amp;
      ctx.arc(head, hy - 9, 9, Math.PI / 2, -Math.PI * 0.85, true);
      ctx.stroke();
    }
  }

  function frame(t) {
    if (!running) { return; }
    window.requestAnimationFrame(frame);
    if (t - lastT < 33) { return; }
    var k = lastT ? Math.min(3, (t - lastT) / 33) : 1;
    lastT = t;
    ctx.clearRect(0, 0, W, H);
    if (state.wind) { drawWind(k); }
    if (state.rain) { drawRain(k); }
    if (state.snow) { drawSnow(k, t); }
    if (state.cloudy) { placeClouds(t); }
  }

  function apply() {
    if (!svg) { return; }
    var precip = state.rain || state.snow, night = state.night;
    skyRect.setAttribute('display', night ? 'inline' : 'none');
    starsGroup.setAttribute('display', night && !precip ? 'inline' : 'none');
    sunGroup.setAttribute('display', night ? 'none' : 'inline');
    moonGroup.setAttribute('display', night ? 'inline' : 'none');
    if (night) { moonLit.setAttribute('d', moonPath(state.moonPhase)); }
    // Solid (not see-through) night colors, so the stars stay behind the land.
    for (var m = 0; m < mtnPolys.length; m++) {
      mtnPolys[m].e.setAttribute('fill', night ? mtnPolys[m].night : mtnPolys[m].day);
    }
    for (var q = 0; q < capPolys.length; q++) { capPolys[q].setAttribute('fill', night ? '#b7bdca' : '#ffffff'); }
    cloudGroup.setAttribute('display', state.cloudy ? 'inline' : 'none');
    cloudGroup.setAttribute('fill', night ? (precip ? '#5c6478' : '#7d869b') : (precip ? '#c2c8cf' : '#ffffff'));
    for (var i = 0; i < clouds.length; i++) {
      clouds[i].g.setAttribute('display', (!clouds[i].extra || precip) ? 'inline' : 'none');
    }
    for (var c = 0; c < capsGroups.length; c++) {
      capsGroups[c].setAttribute('display', state.snow ? 'inline' : 'none');
    }
    tintRect.setAttribute('opacity', precip && !night ? '0.18' : '0');
    ensureParticles();
    var needLoop = state.rain || state.snow || state.wind || state.cloudy;
    if (needLoop && !running) {
      running = true; lastT = 0;
      window.requestAnimationFrame(frame);
    } else if (!needLoop) {
      running = false;
      ctx.clearRect(0, 0, W, H);
    }
  }

  // s: { rain, snow, wind, cloudy } booleans
  function set(s) {
    state.rain = !!s.rain; state.snow = !!s.snow; state.wind = !!s.wind; state.cloudy = !!s.cloudy;
    apply();
  }
  // night sky with the moon at phase p (0..1)
  function setNight(night, p) {
    state.night = !!night; state.moonPhase = p || 0;
    apply();
  }

  return { init: init, set: set, setNight: setNight, state: state };
})();
