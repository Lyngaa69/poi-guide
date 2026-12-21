/* Wayside flyover: a 3D flight along the route, with the car. Loaded on demand from index.html (button "Flyover").
   Sound: the engine start (the user's own recording) in the intro, then looping music made for Wayside (own synthesis, no licence). The guide and the stop stories are never heard here. Uses the route (track) and the stops that Wayside has already loaded.
   Map: MapLibre GL (already loaded by Wayside). 3D: three.js, own copy in flyover-three.min.js. Car: flyover-bil.json + flyover-bil.bin. */
(function () {
  'use strict';
  var BASE_URL = (function () { var s = document.currentScript; return s && s.src ? s.src.replace(/[^\/]*$/, '') : ''; })();
  var active = null;

  var TXT = {
    da: { close: 'Luk', play: 'Afspil', pause: 'Pause', again: 'Afspil igen', tempo: 'Tempo', camera: 'Kamera', terrain: 'Højder', loading: 'Henter flyover …',
          libErr: 'Flyoveren kunne ikke hentes. Tjek forbindelsen og prøv igen.', mapErr: 'Kortfejl: ', zin: 'Zoom ind', zout: 'Zoom ud', noGl: 'Denne browser kan ikke tegne 3D.',
          views: ['Bagfra', 'Skråt bagfra', 'Fra siden', 'Forfra skråt'], skip: 'Spring over', snd: 'Lyd', on: 'til', off: 'fra', now: 'nu' },
    en: { close: 'Close', play: 'Play', pause: 'Pause', again: 'Play again', tempo: 'Speed', camera: 'Camera', terrain: 'Terrain', loading: 'Loading flyover …',
          libErr: 'The flyover could not be loaded. Check the connection and try again.', mapErr: 'Map error: ', zin: 'Zoom in', zout: 'Zoom out', noGl: 'This browser cannot draw 3D.',
          views: ['Behind', 'Behind, angled', 'Side', 'Front, angled'], skip: 'Skip', snd: 'Sound', on: 'on', off: 'off', now: 'now' }
  };

  var CSS = '#wsfly.rec #wsfly-bar,#wsfly.rec #wsfly-zoom,#wsfly.rec #wsfly-skip,#wsfly.rec #wsfly-close,#wsfly.rec #wsfly-stop,#wsfly.rec .maplibregl-ctrl-bottom-right,#wsfly.rec #wsfly-msg{display:none!important}' +
    '#wsfly-bd{position:fixed;inset:0;z-index:99999;background:#10141a}#wsfly-rb{position:fixed;left:0;right:0;top:0;z-index:100001;height:60px;display:flex;align-items:center;gap:14px;justify-content:center;background:#10141a;color:#fff;font:600 15px system-ui,sans-serif}#wsfly-rb button{font:600 15px system-ui;padding:8px 16px;border-radius:8px;border:0;background:#3a4252;color:#fff}' +
    '#wsfly{position:fixed;inset:0;z-index:100000;background:#dfe9f3;font-family:system-ui,sans-serif;overscroll-behavior:none;touch-action:none}' +
    '#wsfly *{box-sizing:border-box}' +
    '#wsfly-map{position:absolute;inset:0;background:#dfe9f3;touch-action:none}' +
    '#wsfly button{font:inherit;padding:10px 16px;border:0;border-radius:10px;background:#3a4352;color:#fff;cursor:pointer}' +
    '#wsfly button.main{background:#2f7be5}' +
    '#wsfly-bar{position:absolute;left:0;right:0;bottom:0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:rgba(15,20,30,.82);color:#fff;display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
    '#wsfly-bar input[type=range]{flex:1;min-width:140px}' +
    '#wsfly-close{position:absolute;top:calc(10px + env(safe-area-inset-top));left:10px;background:rgba(15,20,30,.82)!important}' +
    '#wsfly-stop{position:absolute;top:calc(64px + env(safe-area-inset-top));left:10px;right:70px;color:#fff;font-size:20px;text-shadow:0 1px 6px #000;opacity:0;transition:opacity .6s;pointer-events:none}' +
    '#wsfly-stop.on{opacity:1}' +
    '#wsfly-skip{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--wsfly-bar,96px) + 14px);background:rgba(15,20,30,.82)!important;display:none}' +
    '#wsfly-zoom{position:absolute;right:10px;top:calc(10px + env(safe-area-inset-top));display:flex;flex-direction:column;gap:8px;align-items:center}' +
    '#wsfly-zoom button{width:46px;height:46px;padding:0;font-size:26px;line-height:1;background:rgba(15,20,30,.82)}' +
    '#wsfly-zl{color:#fff;font-size:13px;font-weight:600;text-align:center;text-shadow:0 1px 4px #000}' +
    '#wsfly-msg{position:absolute;left:10px;right:10px;top:50%;transform:translateY(-50%);text-align:center;color:#1d2733;font-size:18px;padding:10px}' +
    '#wsfly-err{position:absolute;top:120px;left:10px;right:70px;color:#ffb4b4;background:rgba(0,0,0,.6);padding:8px;border-radius:8px;display:none}' +
    '#wsfly .maplibregl-ctrl-bottom-right,#wsfly .maplibregl-ctrl-bottom-left{bottom:var(--wsfly-bar,96px)}';

  function loadScript(url) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = url; s.async = true;
      s.onload = ok; s.onerror = function () { bad(new Error('script')); };
      document.head.appendChild(s);
    });
  }
  function fetchJson(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); }
  function fetchBuf(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }); }


  /* ---------- sound: engine start in the intro, then music. Never the guide or the stories. ---------- */
  var INTRO = { ENG: 3.45, OUT: 7.4, END: 10.6, XE0: 8.6, XE1: 11.8, XM0: 9.0, XM1: 12.3 }, MUSIC_LEVEL = .5, LOOP0 = .15, LOOP_LEN = 38.4;
  function curve(kind, level) { var n = 64, a = new Float32Array(n); for (var i = 0; i < n; i++) { var u = i / (n - 1); a[i] = (kind === 'out' ? Math.cos(u * Math.PI / 2) : Math.sin(u * Math.PI / 2)) * level; } return a; }
  function audioOpen(opts) {
    var AC = window.AudioContext || window.webkitAudioContext, ctx = opts.audioCtx || null, own = false;
    var A = { ctx: null, muted: false, ok: false, bufE: null, bufM: null, srcE: null, srcM: null, t0: 0, musicStarted: false, prevSession: null };
    try { if (!ctx && AC) { ctx = new AC(); own = true; } } catch (e) { ctx = null; }
    try { if (navigator.audioSession) { A.prevSession = navigator.audioSession.type; navigator.audioSession.type = 'playback'; } } catch (e) { }
    A.ctx = ctx; A.ok = !!ctx;
    var master, eg, engOut, mg, musOut;
    if (ctx) {
      master = ctx.createGain(); master.connect(ctx.destination);
      engOut = ctx.createGain(); engOut.connect(master); eg = ctx.createGain(); eg.connect(engOut);
      musOut = ctx.createGain(); musOut.connect(master); mg = ctx.createGain(); mg.connect(musOut); mg.gain.value = 0;
    }
    function dec(buf) { return new Promise(function (ok, bad) { var r = ctx.decodeAudioData(buf, ok, bad); if (r && r.then) r.then(ok, bad); }); }
    A.load = function () {
      if (!ctx) return Promise.resolve();
      return Promise.all([fetchBuf(BASE_URL + 'flyover-motor.mp3').then(dec).catch(function () { return null; }),
                          fetchBuf(BASE_URL + 'flyover-musik.mp3').then(dec).catch(function () { return null; })]).then(function (r) { A.bufE = r[0]; A.bufM = r[1]; }).catch(function () { });
    };
    function startMusic(at, fadeLen, level) {
      if (!A.bufM) return;
      var s = ctx.createBufferSource(); s.buffer = A.bufM; s.loop = true; s.loopStart = LOOP0; s.loopEnd = LOOP0 + LOOP_LEN;
      var g = ctx.createGain(); g.gain.setValueAtTime(0, ctx.currentTime); g.gain.setValueCurveAtTime(curve('in', level), at, fadeLen);
      s.connect(g); g.connect(musOut); s.start(at, LOOP0); A.srcM = s; A.gM = g;
    }
    A.begin = function () {                    /* the intro starts now: schedule the engine and the crossfade to the music */
      if (!ctx) return; try { ctx.resume(); } catch (e) { }
      var t0 = ctx.currentTime + .08; A.t0 = t0;
      if (A.bufE) {
        var s = ctx.createBufferSource(); s.buffer = A.bufE; s.connect(eg); eg.gain.setValueAtTime(1, t0);
        eg.gain.setValueCurveAtTime(curve('out', 1), t0 + INTRO.XE0, INTRO.XE1 - INTRO.XE0); s.start(t0 + INTRO.ENG); A.srcE = s;
      }
      startMusic(t0 + INTRO.XM0, INTRO.XM1 - INTRO.XM0, MUSIC_LEVEL); A.musicAt = t0 + INTRO.XM0;
    };
    A.skip = function () {                     /* skip the intro: the engine fades quickly, the music comes in */
      if (!ctx) return; var now = ctx.currentTime;
      engOut.gain.cancelScheduledValues(now); engOut.gain.setValueAtTime(engOut.gain.value, now); engOut.gain.linearRampToValueAtTime(0, now + .6);
      if (now + .1 < A.musicAt) { try { A.srcM && A.srcM.stop(); A.srcM && A.srcM.disconnect(); A.gM && A.gM.disconnect(); } catch (e) { } startMusic(now + .4, 2.5, MUSIC_LEVEL); A.musicAt = now + .4; }
    };
    A.clock = function () {                    /* seconds since the intro started, as heard (the sound card's clock, minus its delay) */
      if (window.__wsflyClock) return window.__wsflyClock();       /* test hook: a pretend clock */
      if (!ctx || !A.t0 || ctx.state !== 'running') return null;
      var lat = 0; try { lat = ctx.outputLatency || 0; } catch (e) { }
      return Math.max(0, ctx.currentTime - A.t0 - lat);
    };
    A.recordTrack = function () {              /* the sound for a recording: a copy of everything you hear */
      if (!ctx || !ctx.createMediaStreamDestination) return null;
      var dest = ctx.createMediaStreamDestination(); master.connect(dest); return dest.stream.getAudioTracks()[0] || null;
    };
    A.mute = function (m) { A.muted = m; if (ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, .05); };
    A.music = function (on) { if (ctx) musOut.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, on ? .5 : .9); };
    A.pause = function (p) { if (!ctx) return; try { p ? ctx.suspend() : ctx.resume(); } catch (e) { } };
    A.close = function () {
      try { navigator.audioSession && A.prevSession != null && (navigator.audioSession.type = A.prevSession === 'playback' ? 'auto' : A.prevSession); } catch (e) { }
      if (!ctx) return;
      [A.srcE, A.srcM].forEach(function (s) { try { s && s.stop(); } catch (e) { } try { s && s.disconnect(); } catch (e) { } });
      try { master.disconnect(); } catch (e) { }
      if (own) { try { ctx.close(); } catch (e) { } }
    };
    return A;
  }

  function open(opts) {
    if (active) return;
    var T = TXT[opts.lang === 'da' ? 'da' : 'en'];
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var root = document.createElement('div'); root.id = 'wsfly'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Flyover');
    root.innerHTML = '<div id="wsfly-map"></div><div id="wsfly-msg"></div><div id="wsfly-stop"></div><div id="wsfly-err"></div><button id="wsfly-skip" type="button"></button>' +
      '<button id="wsfly-close" type="button"></button>' +
      '<div id="wsfly-zoom"><button id="wsfly-zin" type="button">+</button><div id="wsfly-zl"></div><button id="wsfly-zout" type="button">\u2212</button></div>' +
      '<div id="wsfly-bar"><button class="main" id="wsfly-play" type="button"></button><input id="wsfly-pos" type="range" min="0" max="1000" value="0" aria-label="Position">' +
      '<button id="wsfly-speed" type="button"></button><button id="wsfly-vw" type="button"></button><button id="wsfly-ex" type="button"></button><button id="wsfly-snd" type="button"></button></div>';
    var REC = opts.record || null, recBar = null, recBd = null;
    if (REC) {                                   /* Studio's video: a fixed-size picture, shown scaled to fit the window */
      REC.w = REC.w || 1080; REC.h = REC.h || 1920; REC.seconds = REC.seconds || 30;
      root.className = 'rec'; recBd = document.createElement('div'); recBd.id = 'wsfly-bd'; document.body.appendChild(recBd);
      recBar = document.createElement('div'); recBar.id = 'wsfly-rb'; recBar.innerHTML = '<span id="wsfly-rt"></span><button type="button" id="wsfly-rc">Cancel</button>'; document.body.appendChild(recBar);
      recBar.querySelector('#wsfly-rc').addEventListener('click', function () { close(); });
      recBar.querySelector('#wsfly-rt').textContent = 'Getting ready \u2026';
    }
    function fitRec() {
      if (!REC) return; var s = Math.min((window.innerWidth - 24) / REC.w, (window.innerHeight - 72) / REC.h, 1);
      root.style.cssText = 'right:auto;bottom:auto;inset:auto;left:' + Math.round((window.innerWidth - REC.w * s) / 2) + 'px;top:66px;width:' + REC.w + 'px;height:' + REC.h + 'px;transform-origin:0 0;transform:scale(' + s + ')';
    }
    document.body.appendChild(root); fitRec();
    var prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden';
    function q(id) { return root.querySelector('#wsfly-' + id); }
    q('close').textContent = '\u2715 ' + T.close;
    q('msg').textContent = T.loading;
    var state = { raf: 0, map: null, closed: false, onKey: null, onResize: null, rec: null };
    if (REC) root.querySelector('#wsfly-map') && (state.fit = fitRec);
    function close() {
      if (state.closed) return; state.closed = true;
      if (state.raf) cancelAnimationFrame(state.raf);
      if (state.onKey) document.removeEventListener('keydown', state.onKey);
      if (state.onResize) window.removeEventListener('resize', state.onResize);
      try { if (state.map) state.map.remove(); } catch (e) { }
      try { if (state.audio) state.audio.close(); } catch (e) { }
      try { if (state.i3) state.i3(); } catch (e) { }
      if (state.rec && !state.rec.done) { state.rec.cancelled = true; try { state.rec.rec.state !== 'inactive' && state.rec.rec.stop(); } catch (e) { } }
      if (recBar) recBar.remove(); if (recBd) recBd.remove();
      root.remove(); st.remove();
      document.documentElement.style.overflow = prevOverflow;
      active = null;
      if (opts.onClose) { try { opts.onClose(); } catch (e) { } }
    }
    function recFail(text) { if (state.closed) return; try { if (REC && REC.onError) REC.onError(text); } catch (e) { } close(); }
    active = { close: close };
    q('close').addEventListener('click', close);
    state.onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', state.onKey);

    function fail(text) { q('msg').textContent = text; }
    var threeP = window.THREE ? Promise.resolve() : loadScript(BASE_URL + 'flyover-three.min.js');
    var mapP = window.maplibregl ? Promise.resolve() : new Promise(function (ok, bad) {      /* Studio does not carry the map library: fetch it here (same version and check code as Wayside) */
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.css'; l.integrity = 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK'; l.crossOrigin = 'anonymous'; document.head.appendChild(l);
      var sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/maplibre-gl@5.24.0/dist/maplibre-gl.js'; sc.integrity = 'sha384-5+cfbwT0iiub6VsQAdn6yz16nr6sDiQoHx6tm4O8OVYXHYOxcffFmCJBL0dgdvGp'; sc.crossOrigin = 'anonymous';
      sc.onload = function () { ok(); }; sc.onerror = function () { bad(new Error('map library')); }; document.head.appendChild(sc);
    });
    var AU = audioOpen(opts);
    state.audio = AU;
    Promise.all([threeP, mapP, fetchJson(BASE_URL + 'flyover-bil.json'), fetchBuf(BASE_URL + 'flyover-bil.bin'), AU.load()]).then(function (r) {
      if (state.closed) return;
      if (!window.maplibregl || !window.THREE) throw new Error('lib');
      start(r[2], r[3], AU);
    }).catch(function (e) { if (state.closed) return; if (REC) recFail('Could not load what the flyover needs (' + (e && e.message || e) + '). Check the internet connection and try again.'); else fail(T.libErr); });

    function start(carMeta, carBuf, AU) {
      q('msg').textContent = T.loading;
      var D = { line: opts.track.map(function (p) { return [p[1], p[0]]; }), stops: (opts.pois || []).map(function (p) { return [p.lon, p.lat, p.name || '']; }) };
/* A small cartoon driver. Car frame: x = left (driver side), y = up, z = forward. Metres. */
function makeFigure() {
  var M = function (c, r) { return new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? .75 : r, metalness: 0 }); };
  var skin = M(0xe0ac84), hair = M(0x3a2a1e), shirt = M(0x2f7be5), pants = M(0x2e3846), shoe = M(0xf0f0f0), dark = M(0x0b0b0b, .3), hand = skin;
  function mesh(g, m, x, y, z) { var o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); return o; }
  function cap(r, len, m, y) { return mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m, 0, y || 0, 0); }
  var fig = new THREE.Group(), hips = new THREE.Group(); fig.add(hips);
  var pel = mesh(new THREE.SphereGeometry(.15, 12, 8), pants); pel.scale.set(1.2, .8, .85); hips.add(pel);
  var spine = new THREE.Group(); hips.add(spine);
  var torso = cap(.14, .34, shirt, .27); torso.scale.set(1.3, 1, .8); spine.add(torso);
  var neck = new THREE.Group(); neck.position.y = .56; spine.add(neck);
  neck.add(mesh(new THREE.CylinderGeometry(.045, .05, .07, 8), skin, 0, .02, 0));
  var head = new THREE.Group(); head.position.y = .1; neck.add(head);
  head.add(mesh(new THREE.SphereGeometry(.112, 16, 12), skin, 0, .08, 0));
  var hr = mesh(new THREE.SphereGeometry(.12, 16, 10, 0, Math.PI * 2, 0, Math.PI * .55), hair, 0, .09, -.012); hr.rotation.x = -.25; head.add(hr);
  var gl = mesh(new THREE.BoxGeometry(.19, .04, .05), dark, 0, .095, .095); head.add(gl);
  head.add(mesh(new THREE.SphereGeometry(.022, 8, 6), skin, 0, .065, .115));
  function arm(side) {
    var sh = new THREE.Group(); sh.position.set(side * .21, .5, 0); spine.add(sh);
    sh.add(mesh(new THREE.SphereGeometry(.06, 10, 8), shirt));
    sh.add(cap(.05, .2, shirt, -.15));
    var el = new THREE.Group(); el.position.y = -.29; sh.add(el);
    el.add(cap(.042, .18, shirt, -.13));
    el.add(mesh(new THREE.SphereGeometry(.05, 10, 8), hand, 0, -.30, 0));
    return { sh: sh, el: el };
  }
  function leg(side) {
    var th = new THREE.Group(); th.position.set(side * .1, -.02, 0); hips.add(th);
    th.add(cap(.075, .3, pants, -.21));
    var kn = new THREE.Group(); kn.position.y = -.43; th.add(kn);
    kn.add(cap(.06, .27, pants, -.2));
    var ft = new THREE.Group(); ft.position.y = -.42; kn.add(ft);
    ft.add(mesh(new THREE.BoxGeometry(.1, .075, .27), shoe, 0, -.02, .07));
    return { th: th, kn: kn, ft: ft };
  }
  var A = { l: arm(1), r: arm(-1) }, Lg = { l: leg(1), r: leg(-1) };
  fig.traverse(function (o) { if (o.isMesh) o.frustumCulled = false; });
  return { group: fig, hips: hips, spine: spine, neck: neck, head: head, arm: A, leg: Lg };
}

/* Choreography. Seat and wheel positions in the car frame (calibrated by looking at renders). */
var SEAT = { x: .37, y: .47, z: -.28 }, WALK_FROM = { x: 3.6, z: -1.05 }, DOOR = { x: 1.25, y: .93, z: -.52 };
function ss(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }
function pose(f, t, o) {
  /* o: { shake } returns nothing, sets the figure. t in seconds from the start of the intro. */
  var H = f.hips, S = f.spine, G = f.group, A = f.arm, L = f.leg;
  var WALK_END = 2.2, SIT_END = 3.5;
  var x, y, z, yaw, lean = 0, th = 0, kn = 0, ft = 0, ar = 0, el = 0, ar2 = 0, el2 = 0, hd = 0, hdy = 0, spy = 0;
  if (t < WALK_END) {                       /* walks in from the left, towards the car (facing -x) */
    var u = t / WALK_END; x = lerp(WALK_FROM.x, DOOR.x, u); z = lerp(WALK_FROM.z, DOOR.z, u); y = .93 + .025 * Math.abs(Math.sin(t * 7.2));
    yaw = -Math.PI / 2; var ph = t * 7.2;
    th = .55 * Math.sin(ph); kn = Math.max(0, .9 * Math.sin(ph - 1.1)); ar = -.45 * Math.sin(ph); el = -.25; ar2 = .45 * Math.sin(ph); el2 = -.25;
    var th2 = -th, kn2 = Math.max(0, .9 * Math.sin(ph + Math.PI - 1.1));
    L.l.th.rotation.x = th; L.l.kn.rotation.x = kn; L.r.th.rotation.x = th2; L.r.kn.rotation.x = kn2; L.l.ft.rotation.x = 0; L.r.ft.rotation.x = 0;
    A.l.sh.rotation.set(ar, 0, .08); A.l.el.rotation.x = el; A.r.sh.rotation.set(ar2, 0, -.08); A.r.el.rotation.x = el2;
    lean = .06;
  } else {
    var u2 = ss(WALK_END + .15, SIT_END, t);           /* steps over the door sill and sits down */
    x = lerp(DOOR.x, SEAT.x, u2); z = lerp(DOOR.z, SEAT.z, u2); y = lerp(DOOR.y, SEAT.y, u2) + .22 * Math.sin(Math.PI * u2) * (1 - u2 * .4);
    yaw = lerp(-Math.PI / 2, 0, ss(WALK_END, SIT_END - .3, t));
    var sit = ss(WALK_END + .2, SIT_END, t);
    th = lerp(0, -1.4, sit); kn = lerp(.1, 1.15, sit); ft = lerp(0, .32, sit);
    lean = lerp(.06, -.04, sit) + .35 * Math.sin(Math.PI * Math.min(1, sit * 1.1));
    var reach = ss(SIT_END, SIT_END + .35, t), key = ss(SIT_END + .2, SIT_END + .9, t) * (1 - ss(SIT_END + 1.25, SIT_END + 1.6, t));
    var onWheel = ss(SIT_END + 1.5, SIT_END + 1.9, t);
    /* left arm: from the side up to the wheel while sitting down */
    ar = lerp(-.1, -.95, sit); el = lerp(-.25, -.9, sit);
    /* right arm: to the key (right of the column), then to the wheel */
    ar2 = lerp(lerp(-.1, -.95, sit), -.8, reach); el2 = lerp(lerp(-.25, -.9, sit), -1.0, reach);
    ar2 = lerp(ar2, -.95, onWheel); el2 = lerp(el2, -.9, onWheel);
    L.l.th.rotation.x = th; L.l.kn.rotation.x = kn; L.r.th.rotation.x = th; L.r.kn.rotation.x = kn; L.l.ft.rotation.x = ft; L.r.ft.rotation.x = ft;
    A.l.sh.rotation.set(ar, 0, lerp(.08, -.14, sit)); A.l.el.rotation.x = el;
    A.r.sh.rotation.set(ar2, lerp(0, .3, key), lerp(-.08, .14, sit)); A.r.el.rotation.x = el2;
    A.r.el.rotation.z = .5 * Math.sin(key * 3.1);          /* a twist of the wrist */
    hd = -.12 * ss(SIT_END, SIT_END + .5, t);              /* looks down at the key */
    if (t > SIT_END + 1.9) { hd = lerp(hd, 0, ss(SIT_END + 1.9, SIT_END + 2.4, t)); hdy = .5 * Math.sin((t - SIT_END - 2.2) * 1.4) * ss(SIT_END + 2.2, SIT_END + 2.8, t) * (1 - ss(SIT_END + 4.2, SIT_END + 5, t)); }
  }
  G.position.set(x, 0, z); G.rotation.y = yaw; H.position.y = y; S.rotation.x = lean; f.head.rotation.x = hd; f.head.rotation.y = hdy;
  if (t < WALK_END) f.head.rotation.x = 0;
}
function poseDrive(f, t) {
  var G = f.group, H = f.hips, S = f.spine, A = f.arm, L = f.leg;
  G.position.set(SEAT.x, 0, SEAT.z); G.rotation.y = 0; H.position.y = SEAT.y; S.rotation.x = -.04;
  L.l.th.rotation.x = L.r.th.rotation.x = -1.4; L.l.kn.rotation.x = L.r.kn.rotation.x = 1.15; L.l.ft.rotation.x = L.r.ft.rotation.x = .32;
  var s = .06 * Math.sin(t * 1.3);
  A.l.sh.rotation.set(-.95, 0, -.14 + s * .3); A.l.el.rotation.set(-.9, 0, 0); A.r.sh.rotation.set(-.95, 0, .14 - s * .3); A.r.el.rotation.set(-.9, 0, 0);
  f.head.rotation.x = 0; f.head.rotation.y = .12 * Math.sin(t * .5);
}

/* The intro scene: a generic, good-looking lay-by with the car, in its own three.js canvas on top of the map.
   It ends in the same view as the flight, then dissolves into the map. */
function createIntro3D(mountAfter, carMeta, carBuf, forRecording) {
  var FOV = 36.87, rnd = (function (s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })(7);
  var cv = document.createElement('canvas'); cv.id = 'wsfly-i3'; cv.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;pointer-events:none';
  mountAfter.parentNode.insertBefore(cv, mountAfter.nextSibling);
  var R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!forRecording });
  R.setPixelRatio(forRecording ? 1 : Math.min(3, Math.max(2, window.devicePixelRatio || 1)));
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  var sc = new THREE.Scene(); sc.fog = new THREE.FogExp2(0xd3e1ec, .0011);
  var cam = new THREE.PerspectiveCamera(FOV, 1, .3, 5000);
  var SUN = new THREE.Vector3(.55, .62, .35).normalize();
  /* sky */
  var sg = new THREE.SphereGeometry(3000, 48, 24), pos = sg.attributes.position, col = new Float32Array(pos.count * 3), c1 = new THREE.Color(0xe6eef5), c2 = new THREE.Color(0x4f86c6), c3 = new THREE.Color(0xffe1b0), tc = new THREE.Color();
  for (var i = 0; i < pos.count; i++) {
    var v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize(), h = Math.max(0, v.y);
    tc.copy(c1).lerp(c2, Math.pow(h, .55)); var g = Math.pow(Math.max(0, v.dot(SUN)), 48); tc.lerp(c3, Math.min(1, g * .9));
    col[i * 3] = tc.r; col[i * 3 + 1] = tc.g; col[i * 3 + 2] = tc.b;
  }
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  var sky = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); sky.renderOrder = -1; sc.add(sky);
  /* textures made on the fly */
  function noiseTex(base, spots, size, repX, repY) {
    var c = document.createElement('canvas'); c.width = c.height = size; var x = c.getContext('2d'); x.fillStyle = base; x.fillRect(0, 0, size, size);
    for (var k = 0; k < size * size / 6; k++) { x.fillStyle = spots[(rnd() * spots.length) | 0]; x.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
    var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY || repX); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); return t;
  }
  var grass = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ map: noiseTex('#4f7d3a', ['#5d8f45', '#456f33', '#6a9a4c', '#3d6430'], 256, 500, 500), roughness: 1 }));
  grass.rotation.x = -Math.PI / 2; grass.position.y = -.02; grass.receiveShadow = true; sc.add(grass);
  function ashTex(rx, ry) { return new THREE.MeshStandardMaterial({ map: noiseTex('#4d4f53', ['#58595d', '#43454a', '#65676b', '#36383c'], 256, rx / 2.5, ry / 2.5), roughness: .95 }); }
  /* the road runs along z: right lane x 2..5.5, middle line x 5.5, left lane 5.5..9. The car stands in a lay-by on the road's right-hand side (x -2.6..2) */
  var road = new THREE.Mesh(new THREE.PlaneGeometry(7, 500), ashTex(7, 500)); road.rotation.x = -Math.PI / 2; road.position.set(5.5, 0, 0); road.receiveShadow = true; sc.add(road);
  var lay = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 12), ashTex(4.6, 12)); lay.rotation.x = -Math.PI / 2; lay.position.set(-.3, 0, 0); lay.receiveShadow = true; sc.add(lay);
  var lineM = new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: .8 });
  function line(w, l, x, z) { var m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), lineM); m.rotation.x = -Math.PI / 2; m.position.set(x, .006, z); m.receiveShadow = true; sc.add(m); }
  line(.12, 500, 8.94, 0);                                                /* the road's left edge line */
  line(.12, 244, 2.06, 128); line(.12, 244, 2.06, -128);                  /* the right edge line, open along the lay-by (z -6..6) */
  for (var z = -246; z < 250; z += 6) line(.14, 3, 5.5, z);               /* dashed line in the middle of the road */
  line(.1, 5.6, -1.45, 0); line(.1, 5.6, 1.45, 0); line(2.9, .1, 0, 2.8); line(2.9, .1, 0, -2.8);   /* the parking bay */
  /* trees and hills */
  var fol = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 140);
  var trk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.18, .26, 1, 6), new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 }), 140);
  var mtx = new THREE.Matrix4(), q4 = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), cc = new THREE.Color();
  for (i = 0; i < 140; i++) {
    var side = rnd() < .72 ? -1 : 1, x = side < 0 ? -(6 + rnd() * rnd() * 90) : (13 + rnd() * 80), zz = (rnd() - .5) * 220, s = 1.6 + rnd() * 2.2, hgt = 3 + rnd() * 4;
    if (Math.abs(zz) < 9 && x < 0 && x > -12) { x -= 12; }
    pv.set(x, hgt * .5, zz); sv.set(.18 * s, hgt, .18 * s); trk.setMatrixAt(i, mtx.compose(pv, q4, sv));
    pv.set(x, hgt + s * .55, zz); sv.set(s, s * 1.15, s); fol.setMatrixAt(i, mtx.compose(pv, q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6), sv));
    cc.setHSL(.24 + rnd() * .07, .45 + rnd() * .15, .24 + rnd() * .12); fol.setColorAt(i, cc);
  }
  fol.castShadow = trk.castShadow = false; sc.add(fol, trk);
  for (i = 0; i < 6; i++) {
    var hl = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(.27 + rnd() * .05, .3, .38 + rnd() * .08), roughness: 1 }));
    var ang = -1.2 + i * .85; hl.position.set(Math.sin(ang) * 900, -40, Math.cos(ang) * 900); hl.scale.set(300 + rnd() * 200, 70 + rnd() * 50, 260); sc.add(hl);
  }
  /* light */
  sc.add(new THREE.HemisphereLight(0xcfe4ff, 0x7e8c58, .75));
  var sun = new THREE.DirectionalLight(0xffe7c8, 2.7); sun.position.copy(SUN).multiplyScalar(30); sun.target.position.set(0, 0, 0); sc.add(sun, sun.target);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); var sh = sun.shadow.camera; sh.left = -8; sh.right = 8; sh.top = 8; sh.bottom = -8; sh.near = 5; sh.far = 70; sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
  sc.environment = makeEnv(R); sc.environmentIntensity = 1;
  /* car and driver */
  var rig = new THREE.Group(), car = buildCar(carMeta, carBuf, null), fig = makeFigure(); car.add(fig.group); rig.add(car); sc.add(rig);
  car.traverse(function (o) { if (o.isMesh) { var glass = /glass/.test(o.name); o.castShadow = !glass; o.receiveShadow = !glass; } });
  var W = 0, H = 0;
  function size() { var w = cv.clientWidth, h = cv.clientHeight; if (w !== W || h !== H) { W = w; H = h; R.setSize(w, h, false); cam.aspect = w / Math.max(1, h); cam.updateProjectionMatrix(); } }
  function ssm(a, b, t) { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); }
  var shown = false, T = new THREE.Vector3();
  /* t: intro seconds; end: { phi, elev, px } the flight view the intro has to end in; a: shake amplitude, f: its frequency, clock */
  function render(t, end, a, f, clock) {
    size(); if (!W) return; t = Math.max(0, t);
    pose(fig, t);
    rig.position.set(.6 * a * Math.sin(clock * f * 6.2832 * 1.31 + 1), a * Math.sin(clock * f * 6.2832), .4 * a * Math.sin(clock * f * 6.2832 * .77));
    var tv = Math.tan(FOV * Math.PI / 360), hf = Math.atan(tv * cam.aspect) , fitW = 5 / (2 * Math.tan(hf)), fitH = 5.4 / (2 * tv), r0 = Math.max(fitW, fitH);
    var s = ssm(0, INTRO.OUT, t), e = ssm(INTRO.OUT, INTRO.END, t);
    var phi = -42 - 16 * s, el = 22 + 8 * s, lr = Math.log(r0 * (1 - .14 * s));
    var f1 = (H / 2) / tv, r1 = 4 * f1 / end.px;
    phi = phi + angdiff(phi, end.phi) * e; el = el + (end.elev - el) * e + 12 * Math.sin(Math.PI * e); lr = lr + (Math.log(r1) - lr) * e;
    var r = Math.exp(lr), hd = r * Math.cos(el * Math.PI / 180), ph = phi * Math.PI / 180;
    T.set(0, .62 * (1 - e), 0);
    cam.position.set(T.x - Math.sin(ph) * hd, T.y + r * Math.sin(el * Math.PI / 180), T.z + Math.cos(ph) * hd); cam.lookAt(T);
    if (e > 0) cam.setViewOffset(W, H, 0, -.14 * H * e, W, H); else cam.clearViewOffset();
    sky.position.copy(cam.position);
    cv.style.opacity = String(1 - ssm(INTRO.END - 1.4, INTRO.END - .2, t));
    R.render(sc, cam);
  }
  function dispose() { try { sc.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) { (o.material.map) && o.material.map.dispose(); o.material.dispose(); } }); R.dispose(); R.forceContextLoss(); } catch (e) { } if (cv.parentNode) cv.parentNode.removeChild(cv); }
  return { render: render, dispose: dispose, canvas: cv };
}

/*MATH*/
var L=D.line, cum=[0], i;
function dist(a,b){var dx=(b[0]-a[0])*Math.cos(a[1]*Math.PI/180)*111320,dy=(b[1]-a[1])*110540;return Math.hypot(dx,dy)}
for(i=1;i<L.length;i++)cum.push(cum[i-1]+dist(L[i-1],L[i]));
var total=cum[cum.length-1];
function at(d){d=Math.max(0,Math.min(total,d));var lo=0,hi=cum.length-1;while(hi-lo>1){var m=(lo+hi)>>1;if(cum[m]<=d)lo=m;else hi=m}
 var t=(d-cum[lo])/((cum[hi]-cum[lo])||1);return[L[lo][0]+(L[hi][0]-L[lo][0])*t,L[lo][1]+(L[hi][1]-L[lo][1])*t,hi]}
function bearing(a,b){var y=Math.sin((b[0]-a[0])*Math.PI/180)*Math.cos(b[1]*Math.PI/180),x=Math.cos(a[1]*Math.PI/180)*Math.sin(b[1]*Math.PI/180)-Math.sin(a[1]*Math.PI/180)*Math.cos(b[1]*Math.PI/180)*Math.cos((b[0]-a[0])*Math.PI/180);return(Math.atan2(y,x)*180/Math.PI+360)%360}
function angdiff(a,b){return((b-a+540)%360)-180}
/* The route is resampled every STEP metres. The car follows the road (chord of about 100 m, averaged over +-30 m, so the corners of the track file are rounded).
   The camera follows a much calmer heading: chord of about 200 m, then averaged over +-250 m. */
var STEP=8,N=Math.floor(total/STEP)+1,R=[],hv=[],hc=[];
for(i=0;i<N;i++)R.push(at(i*STEP));
function chord(k,W){var a=R[Math.max(0,k-W)],b=R[Math.min(N-1,k+W)];return bearing(a,b)}
var rawv=[];for(i=0;i<N;i++)rawv.push(chord(i,6));
for(i=0;i<N;i++){var vx=0,vy=0;for(var j2=Math.max(0,i-4);j2<=Math.min(N-1,i+4);j2++){vx+=Math.sin(rawv[j2]*Math.PI/180);vy+=Math.cos(rawv[j2]*Math.PI/180)}hv.push((Math.atan2(vx,vy)*180/Math.PI+360)%360)}
var raw=[];for(i=0;i<N;i++)raw.push(chord(i,12));
for(i=0;i<N;i++){var sx=0,sy=0,w=31;for(var j=Math.max(0,i-w);j<=Math.min(N-1,i+w);j++){sx+=Math.sin(raw[j]*Math.PI/180);sy+=Math.cos(raw[j]*Math.PI/180)}hc.push((Math.atan2(sx,sy)*180/Math.PI+360)%360)}
/* Windowed heading: the vector average of the chord headings over +-Wm metres, found from running sums. The window grows with the tempo, so the picture does not swing from side to side when the car goes fast. */
function cumHead(a){var s=[0],c=[0],j;for(j=0;j<a.length;j++){s.push(s[j]+Math.sin(a[j]*Math.PI/180));c.push(c[j]+Math.cos(a[j]*Math.PI/180))}return[s,c]}
var CUMC=cumHead(raw),CUMV=cumHead(rawv);
function winHeadAt(cum,k,w){var a=Math.max(0,k-w),b=Math.min(N-1,k+w);return Math.atan2(cum[0][b+1]-cum[0][a],cum[1][b+1]-cum[1][a])*180/Math.PI}
function winHead(cum,d,Wm){var f=Math.max(0,Math.min(N-1.001,d/STEP)),k=Math.floor(f),t=f-k,w=Math.max(1,Math.round(Wm/STEP)),h0=winHeadAt(cum,k,w),h1=winHeadAt(cum,k+1,w);return(h0+angdiff(h0,h1)*t+720)%360}
function interp(arr,d){var f=Math.max(0,Math.min(N-1.001,d/STEP)),k=Math.floor(f),t=f-k;return(arr[k]+angdiff(arr[k],arr[k+1])*t+360)%360}
/* Camera heading: follows the calm target, but never turns faster than MAXRATE degrees per second */
var CAM_TAU=1.0,MAXRATE=18;
function stepCar(h,target,dt,k){k=k||1;var step=angdiff(h,target)*(1-Math.exp(-dt/(0.25*k))),lim=70*dt;step=Math.max(-lim,Math.min(lim,step));return(h+step+360)%360}
function stepCamera(bear,target,dt,k){k=k||1;var step=angdiff(bear,target)*(1-Math.exp(-dt/(CAM_TAU*k))),lim=MAXRATE*dt/k;step=Math.max(-lim,Math.min(lim,step));return(bear+step+360)%360}
/*ENDMATH*/
/* Speed along the route from the curvature: slower in bends, quicker on straights. */
var VMAX=27.5,ALAT=3.0,AACC=3.2,ABRK=4.5,VMIN=6;
function buildSpeed(hv,N,STEP){
 var v=new Array(N),i,kap=new Array(N);
 for(i=0;i<N;i++){var a=Math.max(0,i-3),b=Math.min(N-1,i+3);var dh=Math.abs(((hv[b]-hv[a]+540)%360)-180)*Math.PI/180;kap[i]=dh/(Math.max(1,b-a)*STEP)}
 /* smooth the curvature a little so a single sharp point does not make a spike */
 var k2=new Array(N);for(i=0;i<N;i++){var s=0,c=0;for(var j=Math.max(0,i-2);j<=Math.min(N-1,i+2);j++){s+=kap[j];c++}k2[i]=s/c}
 for(i=0;i<N;i++){var vc=k2[i]>1e-4?Math.sqrt(ALAT/k2[i]):VMAX;v[i]=Math.max(VMIN,Math.min(VMAX,vc))}
 v[0]=2;
 for(i=1;i<N;i++){var a_=Math.max(0.35,AACC*(1-v[i-1]/38));v[i]=Math.min(v[i],Math.sqrt(v[i-1]*v[i-1]+2*a_*STEP))}
 v[N-1]=Math.min(v[N-1],3);
 for(i=N-2;i>=0;i--)v[i]=Math.min(v[i],Math.sqrt(v[i+1]*v[i+1]+2*ABRK*STEP));
 return v}
function speedAt(v,STEP,d){var f=Math.max(0,Math.min(v.length-1.001,d/STEP)),k=Math.floor(f);return v[k]+(v[k+1]-v[k])*(f-k)}

// builds a THREE.Group from car.json (meta) + ArrayBuffer (bin). Car frame: +Z forward, +Y up, metres.
function buildCar(meta,ab,envMap){
  var grp=new THREE.Group();
  meta.parts.forEach(function(p){
    var g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(ab,p.po,p.nv*3),3));
    g.setAttribute('normal',new THREE.BufferAttribute(new Int8Array(ab,p.no,p.nv*3),3,true));
    g.setIndex(new THREE.BufferAttribute(p.i32?new Uint32Array(ab,p.io,p.ni):new Uint16Array(ab,p.io,p.ni),1));
    var c=p.color,n=p.mat,m;
    var col=new THREE.Color().setRGB(c[0],c[1],c[2]);
    var o={color:col,metalness:.0,roughness:.5,envMap:envMap||null,envMapIntensity:1};
    if(n=='carpaint'){o.color=new THREE.Color(0x020202);o.metalness=.25;o.roughness=.28;o.envMapIntensity=.45}
    else if(n=='chrome'){o.color=new THREE.Color(0xbdbdbd);o.metalness=1;o.roughness=.2;o.envMapIntensity=.7}
    else if(n=='black'){o.color=new THREE.Color(0x101010);o.roughness=.55}
    else if(n=='tire'){o.color=new THREE.Color(0x0b0b0b);o.roughness=.9}
    else if(n=='material'){o.color=new THREE.Color(0xa9abb0);o.metalness=.9;o.roughness=.3}
    else if(n=='brakedisk'){o.color=new THREE.Color(0x70727a);o.metalness=.8;o.roughness=.4}
    else if(n=='interior'){o.color=new THREE.Color(0x141414);o.roughness=.8}
    else if(n=='mirror'){o.color=new THREE.Color(0x777777);o.metalness=1;o.roughness=.05}
    else if(/glass/.test(n)){o.transparent=true;o.opacity=Math.max(.35,c[3]);o.depthWrite=false;o.roughness=.05;o.metalness=.3;
        if(n=='clearglass')o.color=new THREE.Color(0x303840);if(n=='darkglass')o.color=new THREE.Color(0x15191d);
        if(n=='orangeglass')o.color=new THREE.Color(0xd8760f);if(n=='redglass')o.color=new THREE.Color(0xb01010)}
    else {o.color=new THREE.Color(0x050505);o.roughness=.6}
    m=new THREE.MeshStandardMaterial(o);
    if(o.transparent)m.side=THREE.DoubleSide;
    var mesh=new THREE.Mesh(g,m);mesh.name=n;mesh.renderOrder=o.transparent?2:0;grp.add(mesh)});
  return grp}

      var VP = buildSpeed(hv, N, STEP);

      function makeEnv(renderer) {
        var c = document.createElement('canvas'); c.width = 1024; c.height = 512; var x = c.getContext('2d');
        var gr = x.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, '#2f3f55'); gr.addColorStop(.42, '#8d9aab'); gr.addColorStop(.5, '#c9d0d8'); gr.addColorStop(.56, '#3a3d3c'); gr.addColorStop(1, '#171918');
        x.fillStyle = gr; x.fillRect(0, 0, 1024, 512); x.fillStyle = 'rgba(255,255,255,.95)';
        x.fillRect(120, 70, 220, 34); x.fillRect(600, 50, 300, 30); x.fillRect(380, 110, 120, 20); x.fillRect(820, 120, 100, 24);
        var t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
        var p = new THREE.PMREMGenerator(renderer), e = p.fromEquirectangular(t).texture; p.dispose(); t.dispose(); return e;
      }
      var FS = { mode: 'intro', t: 0, fig: null, rig: null, shake: 0, shakeF: 22, clock: 0 };
      function makeCar() {
        var g = new THREE.Group(); FS.rig = g;
        var car = buildCar(carMeta, carBuf, null);
        car.matrixAutoUpdate = false; car.matrix.set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1); g.add(car);
        FS.fig = makeFigure(); car.add(FS.fig.group);
        var sh = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .13, depthWrite: false }));
        sh.scale.set(.9, 1.98, 1); sh.position.z = .03; g.add(sh);
        return g;
      }
      var carState = { lng: L[0][0], lat: L[0][1], head: 0, scale: 1 };
      var carLayer = {
        id: 'car3d', type: 'custom', renderingMode: '3d',
        onAdd: function (m, gl) {
          this.map = m; this.scene = new THREE.Scene(); this.camera = new THREE.Camera(); this.scene.add(makeCar());
          this.scene.add(new THREE.AmbientLight(0xffffff, .35)); var a = new THREE.DirectionalLight(0xffffff, 1.8); a.position.set(-.6, -.5, 1); this.scene.add(a);
          var b = new THREE.DirectionalLight(0xbfd4ff, .9); b.position.set(.8, .6, .4); this.scene.add(b);
          this.renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true }); this.renderer.autoClear = false;
          this.scene.environment = makeEnv(this.renderer); this.renderer.resetState();
        },
        render: function (gl, args) {
          if (FS.fig) { if (FS.mode === 'intro') pose(FS.fig, FS.t); else poseDrive(FS.fig, FS.t); }
          if (FS.rig) { var a = FS.shake, w = FS.clock * FS.shakeF * 6.2832; FS.rig.position.set(.6 * a * Math.sin(w * 1.31 + 1), .4 * a * Math.sin(w * .77), a * Math.sin(w)); }
          var mm = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : (args.modelViewProjectionMatrix || args);
          var el = this.map.queryTerrainElevation([carState.lng, carState.lat]) || 0;
          var mc = maplibregl.MercatorCoordinate.fromLngLat([carState.lng, carState.lat], el), s = mc.meterInMercatorCoordinateUnits() * carState.scale;
          var l = new THREE.Matrix4().makeTranslation(mc.x, mc.y, mc.z).scale(new THREE.Vector3(s, -s, s)).multiply(new THREE.Matrix4().makeRotationZ(-carState.head * Math.PI / 180));
          this.camera.projectionMatrix = new THREE.Matrix4().fromArray(mm).multiply(l);
          this.renderer.resetState(); this.renderer.render(this.scene, this.camera);
        }
      };

      /* default tempo: 20x, but a short route would be over in seconds, so then a slower step is chosen (the flight lasts at least 90 s) */
      var t1 = 0; for (i = 1; i < N; i++) t1 += STEP / Math.max(1, VP[i]);
      var TEMPOS = [0.5, 1, 2, 4, 10, 20, 50], spd = 0.5;
      for (i = 0; i < TEMPOS.length; i++) { if (TEMPOS[i] <= 20 && t1 / TEMPOS[i] >= 90) spd = TEMPOS[i]; }
      if (REC) spd = Math.max(.5, t1 / REC.seconds);             /* a video: the flight lasts the chosen number of seconds */
      var intro = { on: true, t: 0, off: 0, began: false }, I3 = null, lastSpdTxt = '', ZSTART = 19.5, ZOUT = REC ? 8 : 3.8, zoutT = null, tPlay = 0;
      function pitchFor(z) { var zt = Math.max(0, Math.min(1, (z - 15) / 6)); return VPITCH[vi] + 16 * zt * zt * (3 - 2 * zt); }
      var VIEWS = [0, 40, 90, 150], VPITCH = [62, 52, 48, 52], vi = 0, camOff = 0, camPitch = 62;
      var exag = 3, playing = false, d = 0, bear = null, last = null, zoom = REC ? 15 : 12, ZMIN = 10, ZMAX = 21.5, ZSTEPS = [10, 12, 14, 16, 18, 20, 21.5], carHead = null, lastDone = 0;
      if (REC) {                                  /* a calm picture: choose the zoom so the map never slides faster than about a tenth of the video width per second, so place names can be read */
        var pxs = .1 * Math.min(REC.w, REC.h), vg = Math.max(1, total / REC.seconds), zc = Math.log(78271.5 * Math.cos(L[0][1] * Math.PI / 180) * pxs / vg) / Math.LN2;
        zoom = Math.max(11, Math.min(15, zc));
      }
      function fixBar() { root.style.setProperty('--wsfly-bar', q('bar').offsetHeight + 'px'); }
      state.onResize = function () { fixBar(); fitRec(); }; window.addEventListener('resize', state.onResize); fixBar();
      /* the flight slows down gradually when you zoom in: your tempo at zoom 12 and further out, 1x at the closest zoom */
      function effSpd() { if (REC || spd <= 1) return spd; var t = Math.max(0, Math.min(1, (zoom - 12) / (ZMAX - 12))); return Math.pow(spd, 1 - t); }
      function setSpeedLabel() { var e = effSpd(), txt = T.tempo + ': ' + spd + 'x' + (Math.abs(e - spd) > .05 * spd ? ' (' + T.now + ' ' + (e < 10 ? e.toFixed(1) : Math.round(e)) + 'x)' : ''); if (txt !== lastSpdTxt) { lastSpdTxt = txt; q('speed').textContent = txt; } }
      function vwLabel() { q('vw').textContent = T.camera + ': ' + T.views[vi]; }
      function exLabel() { q('ex').textContent = T.terrain + ': ' + exag + 'x'; }
      function playLabel() { q('play').disabled = intro.on; q('play').textContent = playing ? T.pause : (d >= total ? T.again : T.play); }
      setSpeedLabel(); vwLabel(); exLabel(); playLabel(); fixBar(); q('zin').setAttribute('aria-label', T.zin); q('zout').setAttribute('aria-label', T.zout);

      var map;
      try {
        map = new maplibregl.Map({ container: q('map'), style: 'https://tiles.openfreemap.org/styles/liberty', center: L[0], zoom: 12, pitch: 65, maxPitch: 85, interactive: false,
          canvasContextAttributes: { antialias: true, preserveDrawingBuffer: !!REC }, antialias: true, pixelRatio: REC ? 1 : Math.min(3, Math.max(2, window.devicePixelRatio || 1)), attributionControl: { compact: true } });
      } catch (e) { fail(T.noGl); return; }
      state.map = map;
      try { I3 = createIntro3D(q('map'), carMeta, carBuf, !!REC); } catch (e) { I3 = null; }   /* no intro scene if the phone cannot make it: the flight still works */
      state.i3 = function () { if (I3) { I3.dispose(); I3 = null; } };
      map.on('error', function (e) { var el = q('err'); el.style.display = 'block'; el.textContent = T.mapErr + (e && e.error && e.error.message || e); });
      map.on('load', function () {
        map.addSource('dem', { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 15 });
        map.setTerrain({ source: 'dem', exaggeration: exag });
        try { map.setSky({ 'sky-color': '#9ec5ee', 'horizon-color': '#dfe9f3', 'fog-color': '#e6edf4', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.1 }); } catch (e) { }
        map.addSource('all', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: L } } });
        map.addSource('done', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [L[0], L[0]] } } });
        map.addLayer({ id: 'all', type: 'line', source: 'all', paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': .5 } });
        map.addLayer({ id: 'done', type: 'line', source: 'done', paint: { 'line-color': '#ff5a36', 'line-width': 5 } });
        map.addSource('stops', { type: 'geojson', data: { type: 'FeatureCollection', features: D.stops.map(function (s) { return { type: 'Feature', properties: { n: s[2] }, geometry: { type: 'Point', coordinates: [s[0], s[1]] } }; }) } });
        map.addLayer({ id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': 7, 'circle-color': '#2f7be5', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
        map.addLayer(carLayer);
        /* the credit box starts folded to the small (i) button; it still opens when tapped */
        var foldAttr = function () { try { var a = root.querySelector('.maplibregl-ctrl-attrib'); if (a) { a.classList.remove('maplibregl-compact-show'); a.removeAttribute('open'); } } catch (e) { } };
        foldAttr(); map.once('idle', foldAttr); setTimeout(foldAttr, 1500);
        bear = interp(hc, 0);
        var pad = function () { return { top: Math.round(map.getCanvas().clientHeight * 0.28), bottom: 0, left: 0, right: 0 }; };
        function whenIdle(ms) { return new Promise(function (ok) { var done = false; function fin() { if (!done) { done = true; ok(); } } try { map.once('idle', fin); } catch (e) { } setTimeout(fin, ms); }); }
        /* the map waits under the intro scene in the flight's first view; the intro starts when its tiles are in */
        map.jumpTo({ center: L[0], bearing: bear, pitch: 62, zoom: 12, padding: pad() });
        carHead = interp(hv, 0); camPitch = pitchFor(Math.max(ZSTART, zoom));
        if (I3) I3.render(0, endState(), 0, 22, 0);
        whenIdle(6000).then(function () {
          if (state.closed) return;
          map.jumpTo({ center: L[0], bearing: (bear + camOff) % 360, pitch: camPitch, zoom: Math.max(ZSTART, zoom), padding: pad() });
          return whenIdle(4000);
        }).then(function () {
          if (state.closed) return;
          q('msg').textContent = ''; intro.began = true; if (REC) { startRec(); if (state.closed) return; } AU.begin(); fixBar();
          if (state.closed) return;
          q('skip').style.display = 'block'; state.raf = requestAnimationFrame(tick);
        }).catch(function (e) { if (state.closed) return; if (REC) recFail('Could not start the flyover (' + (e && e.message || e) + ').'); else fail(T.libErr); });
      });

      function shakeAt(t) {                       /* the car trembles when the engine runs */
        var a = 0, f = 22;
        if (t >= 3.55 && t < 4.15) { a = .0045; f = 9; }
        else if (t >= 4.15) { a = .0016; var r = ss(7.9, 8.6, t) * (1 - ss(10.1, 10.7, t)); a += .0028 * r; f = 22 + 11 * r; a *= 1 - ss(10.7, 11.8, t); }
        FS.shake = a; FS.shakeF = f;
      }
      /* ---------- recording (Studio): the map and the intro scene are drawn into one picture, with the sound, and saved as a video ---------- */
      function startRec() {
        var rc, rx, stream, at = null, step = 'canvas';
        try {
          if (!window.MediaRecorder) { recFail('This browser cannot record video. Use Chrome or Edge on a computer.'); return; }
          rc = document.createElement('canvas'); rc.width = REC.w; rc.height = REC.h; rx = rc.getContext('2d');
          step = 'capture'; if (!rc.captureStream) { recFail('This browser cannot capture video from a canvas. Use Chrome or Edge on a computer.'); return; }
          stream = rc.captureStream(30);
          step = 'sound'; try { at = AU.recordTrack(); if (at) stream.addTrack(at); } catch (e) { at = null; }
        } catch (e) { recFail('Could not start the recording (' + step + '): ' + (e && e.message || e)); return; }
        var mimes = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'], tries = [];
        for (var k = 0; k < mimes.length; k++) { try { if (MediaRecorder.isTypeSupported(mimes[k])) tries.push(mimes[k]); } catch (e) { } }
        tries.push('');                                      /* last: let the browser choose */
        var rec = null, mime = '', lastErr = null, withSound = !!at;
        function make(strm) {
          for (var j = 0; j < tries.length && !rec; j++) {
            var o = tries[j] ? { mimeType: tries[j], videoBitsPerSecond: (REC.seconds > 100 ? 5000000 : 7000000), audioBitsPerSecond: 160000 } : {};
            try { rec = new MediaRecorder(strm, o); mime = tries[j]; } catch (e) { lastErr = e; rec = null; }
            if (!rec && tries[j]) { try { rec = new MediaRecorder(strm, { mimeType: tries[j] }); mime = tries[j]; } catch (e2) { lastErr = e2; rec = null; } }
          }
        }
        make(stream);
        if (!rec && at) {                                    /* some phones refuse the sound track: record without sound rather than not at all */
          try { var vs = new MediaStream(stream.getVideoTracks()); withSound = false; make(vs); } catch (e) { lastErr = e; }
        }
        if (!rec) { recFail('This browser could not start the video recorder' + (lastErr ? ' (' + (lastErr.message || lastErr) + ')' : '') + '.'); return; }
        var chunks = [];
        var R = state.rec = { rec: rec, rc: rc, rx: rx, chunks: chunks, t0: performance.now(), endAt: null, done: false, cancelled: false, lastP: 0, withSound: withSound };
        rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        rec.onerror = function (e) { recFail('The video recorder stopped with an error' + (e && e.error && e.error.message ? ': ' + e.error.message : '') + '.'); };
        rec.onstop = function () {
          if (R.cancelled || state.closed) return; R.done = true;
          var base = (rec.mimeType || mime || 'video/webm').split(';')[0], blob = new Blob(chunks, { type: base });
          if (!blob.size) { recFail('The recording came out empty. This browser may not support recording this way.'); return; }
          if (REC.onDone) { try { REC.onDone(blob, base, /mp4/.test(base) ? 'mp4' : 'webm', R.withSound); } catch (e) { } }
          close();
        };
        try { rec.start(1000); } catch (e) { try { rec.start(); } catch (e2) { recFail('The video recorder would not start (' + (e2 && e2.message || e2) + ').'); return; } }
      }
      function composeRec(now) {
        var R = state.rec, W = REC.w, H = REC.h, rx = R.rx, rt = (performance.now() - R.t0) / 1000;
        rx.globalAlpha = 1; rx.fillStyle = '#dfe9f3'; rx.fillRect(0, 0, W, H);   /* the same colour as behind the map on screen */
        try { rx.drawImage(map.getCanvas(), 0, 0, W, H); } catch (e) { }
        if (I3 && I3.canvas) { var op = parseFloat(I3.canvas.style.opacity); if (isNaN(op)) op = 1; if (op > 0) { rx.globalAlpha = op; try { rx.drawImage(I3.canvas, 0, 0, W, H); } catch (e) { } rx.globalAlpha = 1; } }
        if (REC.title) {                                       /* the title fades in and out during the intro */
          var a = Math.min(ss(.8, 1.6, rt), 1 - ss(6.2, 7.2, rt));
          if (a > 0) {
            var fs = Math.round(W * .07), txt = String(REC.title);
            rx.font = '700 ' + fs + 'px system-ui, -apple-system, Segoe UI, sans-serif'; while (rx.measureText(txt).width > W * .88 && fs > 20) { fs -= 2; rx.font = '700 ' + fs + 'px system-ui, -apple-system, Segoe UI, sans-serif'; }
            rx.globalAlpha = a; rx.textAlign = 'center'; rx.textBaseline = 'middle'; rx.shadowColor = 'rgba(0,0,0,.6)'; rx.shadowBlur = fs * .35; rx.fillStyle = '#fff'; rx.fillText(txt, W / 2, H * .13); rx.shadowBlur = 0; rx.globalAlpha = 1;
          }
        }
        var black = 1 - ss(0, .6, rt);                          /* fade in from black, and out at the end */
        if (R.endAt) { var u = (now - R.endAt) / 1700; black = Math.max(black, Math.min(1, u)); if (u >= 1.05 && !R.stopping) { R.stopping = true; try { R.rec.stop(); } catch (e) { } } }
        if (black > 0) { rx.globalAlpha = black; rx.fillStyle = '#000'; rx.fillRect(0, 0, W, H); rx.globalAlpha = 1; }
        if (rt - R.lastP > .25) {
          R.lastP = rt; var tot = INTRO.END + REC.seconds + 6.5, txt2 = 'Recording ' + Math.floor(rt / 60) + ':' + ('0' + Math.floor(rt % 60)).slice(-2) + ' of about ' + Math.floor(tot / 60) + ':' + ('0' + Math.round(tot % 60) % 60).slice(-2);
          var el = recBar.querySelector('#wsfly-rt'); if (el) el.textContent = txt2; if (REC.onProgress) REC.onProgress(rt, tot);
        }
      }
      function endState() {                       /* where the intro ends: close on the car on the map (zoom 19.5); the map then zooms out */
        var zs = Math.max(ZSTART, zoom), lat = L[0][1], cb = (bear + camOff + 360) % 360, mpp = 78271.5 * Math.cos(lat * Math.PI / 180) / Math.pow(2, zs), ph = (cb + 180 - carHead + 720) % 360;
        return { phi: ph > 180 ? ph - 360 : ph, elev: 90 - pitchFor(zs), px: Math.max(48, 4 / mpp) };
      }
      function frame(dt, now) {
        var p = at(d), k = p[2], es = effSpd();
        FS.clock += dt;
        var scrM = REC ? 78271.5 * Math.cos(p[1] * Math.PI / 180) / Math.pow(2, zoom) * Math.min(REC.w, REC.h) : 0;     /* a video: how many metres the picture is wide on the ground */
        if (!intro.on) bear = REC ? stepCamera(bear, winHead(CUMC, d, Math.max(250 * es, 1.25 * scrM)), dt, 5)          /* calm: look along the road over more than a screen, turn slowly */
                                  : stepCamera(bear, winHead(CUMC, d, 250 * Math.max(1, es)), dt, Math.max(1, Math.sqrt(es / 2)));
        camOff = (camOff + angdiff(camOff, VIEWS[vi]) * (1 - Math.exp(-dt / .7)) + 360) % 360;
        var cz = zoom;
        if (intro.on) cz = Math.max(ZSTART, zoom);
        else if (zoutT !== null) { zoutT += dt; var uz = Math.min(1, zoutT / ZOUT), zs = Math.max(ZSTART, zoom); cz = zs + (zoom - zs) * (uz * uz * (3 - 2 * uz)); if (uz >= 1) zoutT = null; }
        if (intro.on) camPitch = pitchFor(cz); else camPitch += (pitchFor(cz) - camPitch) * (1 - Math.exp(-dt / .7));
        var cp = camPitch, cb = (bear + camOff + 360) % 360;
        if (intro.on) {                              /* the map waits in the flight's first view; the intro scene is drawn on top and dissolves into it */
          FS.mode = 'intro'; FS.t = intro.t; shakeAt(intro.t);
          if (I3) I3.render(intro.t, endState(), FS.shake, FS.shakeF, FS.clock);
        } else { FS.mode = 'drive'; FS.t += dt; FS.shake = Math.max(0, FS.shake - dt * .004); }
        var h = map.getCanvas().clientHeight;
        var pc = p;
        if (REC && !intro.on) {                      /* a video: the camera glides along the road's average line, so small wiggles in the road do not move the picture */
          var am = .2 * scrM * ss(0, 9, tPlay), sx = 0, sy = 0, o;
          if (am > 1) { for (o = -2; o <= 2; o++) { var pq = at(d + o * am / 2); sx += pq[0]; sy += pq[1]; } pc = [sx / 5, sy / 5, k]; }
        }
        map.jumpTo({ center: [pc[0], pc[1]], bearing: cb, pitch: cp, zoom: cz, padding: { top: Math.round(h * 0.28), bottom: 0, left: 0, right: 0 } });
        var mpp = 78271.5 * Math.cos(p[1] * Math.PI / 180) / Math.pow(2, cz);
        carHead = carHead === null ? interp(hv, d) : (intro.on ? carHead : stepCar(carHead, winHead(CUMV, d, Math.max(32 * Math.max(1, Math.sqrt(es)), .05 * scrM)), dt, Math.max(1, Math.sqrt(es / 2))));
        carState.lng = p[0]; carState.lat = p[1]; carState.head = carHead; carState.scale = Math.max(1, 48 * mpp / 4.0);
        if (now - lastDone > 120) {                       /* the red line is updated about 8 times a second, not every frame */
          lastDone = now; setSpeedLabel();
          var c = L.slice(0, k); c.push([p[0], p[1]]); if (c.length < 2) c = [L[0], [p[0], p[1]]];
          map.getSource('done').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } });
        }
        var near = -1, nd = 1e9; D.stops.forEach(function (s, j) { var x = dist([s[0], s[1]], [p[0], p[1]]); if (x < nd) { nd = x; near = j; } });
        var el = q('stop'); if (!intro.on && nd < 250 && near > -1) { el.textContent = D.stops[near][2]; el.className = 'on'; } else el.className = '';
        q('pos').value = Math.round(d / total * 1000);
      }
      function endIntro() {
        if (I3) { I3.dispose(); I3 = null; }
        intro.on = false; FS.t = 0; if (zoom < ZSTART) zoutT = 0; playing = true; q('skip').style.display = 'none'; q('pos').disabled = false; playLabel();
      }
      function tick(t) {
        if (state.closed) return;
        if (REC) { try { tick2(t); } catch (e) { recFail('The recording stopped (' + (e && e.message || e) + ').'); } return; }
        tick2(t);
      }
      function tick2(t) {
        if (state.closed) return;
        if (last === null) last = t; var dt = Math.min(0.1, (t - last) / 1000); last = t;
        if (intro.on) {                               /* the picture follows the sound's clock, so they cannot drift apart */
          var ac = AU.clock(); intro.t = Math.max(intro.t, ac === null ? intro.t + dt : ac + intro.off);
          if (intro.t >= INTRO.END) endIntro();
        }
        var vNow = REC ? total / t1 : speedAt(VP, STEP, d);        /* a video: the same speed all the way, no braking and speeding up in bends */
        if (playing) { tPlay += dt; d += dt * vNow * effSpd() * (REC ? .2 + .8 * ss(0, 9, tPlay) : 1); if (d >= total) { d = total; playing = false; playLabel(); AU.music(false); if (state.rec && !state.rec.endAt) state.rec.endAt = t; } }
        frame(dt, t); if (state.rec) composeRec(t); state.raf = requestAnimationFrame(tick);
      }
      q('pos').disabled = true;
      active.dbg = function () { return { bear: bear, introT: intro.t, on: intro.on, d: d, total: total, eff: effSpd(), playing: playing, zoom: zoom, ctx: AU.ctx ? AU.ctx.state : null, bufE: !!AU.bufE, bufM: !!AU.bufM, muted: AU.muted }; };
      q('skip').textContent = T.skip + ' \u25B8\u25B8';
      q('skip').onclick = function () { if (!intro.on) return; AU.skip(); if (intro.t < INTRO.OUT) { var ac = AU.clock(); intro.off += INTRO.OUT - intro.t; intro.t = INTRO.OUT; } else { intro.t = INTRO.END; endIntro(); } };
      function sndLabel() { q('snd').textContent = '\u266A ' + T.snd + ': ' + (AU.muted ? T.off : T.on); }
      if (!AU.ok) q('snd').style.display = 'none'; sndLabel();
      q('snd').onclick = function () { AU.mute(!AU.muted); sndLabel(); };
      function showZoom() { q('zl').textContent = zoom.toFixed(1); }
      function setZoom(z) { zoom = Math.max(ZMIN, Math.min(ZMAX, z)); showZoom(); setSpeedLabel(); }
      showZoom();
      q('zin').onclick = function () { for (var i = 0; i < ZSTEPS.length; i++) if (ZSTEPS[i] > zoom + 0.05) { setZoom(ZSTEPS[i]); return; } };
      q('zout').onclick = function () { for (var i = ZSTEPS.length - 1; i >= 0; i--) if (ZSTEPS[i] < zoom - 0.05) { setZoom(ZSTEPS[i]); return; } };
      var mapEl = q('map');
      mapEl.addEventListener('wheel', function (e) { e.preventDefault(); setZoom(zoom - e.deltaY * 0.003); }, { passive: false });
      var pinch = null;
      function tdist(e) { return Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); }
      mapEl.addEventListener('touchstart', function (e) { if (e.touches.length === 2) pinch = tdist(e); }, { passive: true });
      mapEl.addEventListener('touchmove', function (e) { if (e.touches.length === 2 && pinch) { e.preventDefault(); var n = tdist(e); setZoom(zoom + Math.log2(n / pinch)); pinch = n; } }, { passive: false });
      mapEl.addEventListener('touchend', function () { pinch = null; });
      q('play').onclick = function () { if (intro.on) return; if (d >= total) { d = 0; AU.music(true); } playing = !playing; playLabel(); AU.pause(!playing); };
      q('pos').oninput = function () { if (intro.on) return; d = this.value / 1000 * total; bear = interp(hc, d); carHead = interp(hv, d); if (d < total) { playing = playing; } playLabel(); };
      q('speed').onclick = function () { var k = TEMPOS.indexOf(spd); spd = TEMPOS[(k + 1) % TEMPOS.length]; lastSpdTxt = ''; setSpeedLabel(); };
      q('vw').onclick = function () { vi = (vi + 1) % VIEWS.length; vwLabel(); };
      q('ex').onclick = function () { exag = exag === 3 ? 1 : exag === 1 ? 5 : 3; map.setTerrain({ source: 'dem', exaggeration: exag }); exLabel(); };
    }
  }
  window.WaysideFlyover = { open: open, isOpen: function () { return !!active; }, close: function () { if (active) active.close(); }, dbg: function () { return active && active.dbg ? active.dbg() : null; } };
})();
