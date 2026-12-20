/* Wayside flyover: a 3D flight along the route, with the car. Loaded on demand from index.html (button "Flyover").
   No sound at all. Uses the route (track) and the stops that Wayside has already loaded.
   Map: MapLibre GL (already loaded by Wayside). 3D: three.js, own copy in flyover-three.min.js. Car: flyover-bil.json + flyover-bil.bin. */
(function () {
  'use strict';
  var BASE_URL = (function () { var s = document.currentScript; return s && s.src ? s.src.replace(/[^\/]*$/, '') : ''; })();
  var active = null;

  var TXT = {
    da: { close: 'Luk', play: 'Afspil', pause: 'Pause', again: 'Afspil igen', tempo: 'Tempo', camera: 'Kamera', terrain: 'Højder', loading: 'Henter flyover …',
          libErr: 'Flyoveren kunne ikke hentes. Tjek forbindelsen og prøv igen.', mapErr: 'Kortfejl: ', zin: 'Zoom ind', zout: 'Zoom ud', noGl: 'Denne browser kan ikke tegne 3D.',
          views: ['Bagfra', 'Skråt bagfra', 'Fra siden', 'Forfra skråt'] },
    en: { close: 'Close', play: 'Play', pause: 'Pause', again: 'Play again', tempo: 'Speed', camera: 'Camera', terrain: 'Terrain', loading: 'Loading flyover …',
          libErr: 'The flyover could not be loaded. Check the connection and try again.', mapErr: 'Map error: ', zin: 'Zoom in', zout: 'Zoom out', noGl: 'This browser cannot draw 3D.',
          views: ['Behind', 'Behind, angled', 'Side', 'Front, angled'] }
  };

  var CSS = '#wsfly{position:fixed;inset:0;z-index:100000;background:#dfe9f3;font-family:system-ui,sans-serif;overscroll-behavior:none;touch-action:none}' +
    '#wsfly *{box-sizing:border-box}' +
    '#wsfly-map{position:absolute;inset:0;background:#dfe9f3;touch-action:none}' +
    '#wsfly button{font:inherit;padding:10px 16px;border:0;border-radius:10px;background:#3a4352;color:#fff;cursor:pointer}' +
    '#wsfly button.main{background:#2f7be5}' +
    '#wsfly-bar{position:absolute;left:0;right:0;bottom:0;padding:12px 14px calc(12px + env(safe-area-inset-bottom));background:rgba(15,20,30,.82);color:#fff;display:flex;gap:10px;align-items:center;flex-wrap:wrap}' +
    '#wsfly-bar input[type=range]{flex:1;min-width:140px}' +
    '#wsfly-close{position:absolute;top:calc(10px + env(safe-area-inset-top));left:10px;background:rgba(15,20,30,.82)!important}' +
    '#wsfly-stop{position:absolute;top:calc(64px + env(safe-area-inset-top));left:10px;right:70px;color:#fff;font-size:20px;text-shadow:0 1px 6px #000;opacity:0;transition:opacity .6s;pointer-events:none}' +
    '#wsfly-stop.on{opacity:1}' +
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

  function open(opts) {
    if (active) return;
    var T = TXT[opts.lang === 'da' ? 'da' : 'en'];
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var root = document.createElement('div'); root.id = 'wsfly'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Flyover');
    root.innerHTML = '<div id="wsfly-map"></div><div id="wsfly-msg"></div><div id="wsfly-stop"></div><div id="wsfly-err"></div>' +
      '<button id="wsfly-close" type="button"></button>' +
      '<div id="wsfly-zoom"><button id="wsfly-zin" type="button">+</button><div id="wsfly-zl"></div><button id="wsfly-zout" type="button">\u2212</button></div>' +
      '<div id="wsfly-bar"><button class="main" id="wsfly-play" type="button"></button><input id="wsfly-pos" type="range" min="0" max="1000" value="0" aria-label="Position">' +
      '<button id="wsfly-speed" type="button"></button><button id="wsfly-vw" type="button"></button><button id="wsfly-ex" type="button"></button></div>';
    document.body.appendChild(root);
    var prevOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden';
    function q(id) { return root.querySelector('#wsfly-' + id); }
    q('close').textContent = '\u2715 ' + T.close;
    q('msg').textContent = T.loading;
    var state = { raf: 0, map: null, closed: false, onKey: null, onResize: null };
    function close() {
      if (state.closed) return; state.closed = true;
      if (state.raf) cancelAnimationFrame(state.raf);
      if (state.onKey) document.removeEventListener('keydown', state.onKey);
      if (state.onResize) window.removeEventListener('resize', state.onResize);
      try { if (state.map) state.map.remove(); } catch (e) { }
      root.remove(); st.remove();
      document.documentElement.style.overflow = prevOverflow;
      active = null;
      if (opts.onClose) { try { opts.onClose(); } catch (e) { } }
    }
    active = { close: close };
    q('close').addEventListener('click', close);
    state.onKey = function (e) { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', state.onKey);

    function fail(text) { q('msg').textContent = text; }
    var threeP = window.THREE ? Promise.resolve() : loadScript(BASE_URL + 'flyover-three.min.js');
    Promise.all([threeP, fetchJson(BASE_URL + 'flyover-bil.json'), fetchBuf(BASE_URL + 'flyover-bil.bin')]).then(function (r) {
      if (state.closed) return;
      if (!window.maplibregl || !window.THREE) throw new Error('lib');
      start(r[1], r[2]);
    }).catch(function () { if (!state.closed) fail(T.libErr); });

    function start(carMeta, carBuf) {
      q('msg').textContent = '';
      var D = { line: opts.track.map(function (p) { return [p[1], p[0]]; }), stops: (opts.pois || []).map(function (p) { return [p.lon, p.lat, p.name || '']; }) };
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
      function makeCar() {
        var g = new THREE.Group();
        var car = buildCar(carMeta, carBuf, null);
        car.matrixAutoUpdate = false; car.matrix.set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1); g.add(car);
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
      var VIEWS = [0, 40, 90, 150], VPITCH = [62, 52, 48, 52], vi = 0, camOff = 0, camPitch = 62;
      var exag = 3, playing = true, d = 0, bear = null, last = null, zoom = 12, ZMIN = 10, ZMAX = 21.5, ZSTEPS = [10, 12, 14, 16, 18, 20, 21.5], carHead = null, lastDone = 0;
      function fixBar() { root.style.setProperty('--wsfly-bar', q('bar').offsetHeight + 'px'); }
      state.onResize = fixBar; window.addEventListener('resize', state.onResize); fixBar();
      function setSpeedLabel() { q('speed').textContent = T.tempo + ': ' + spd + 'x'; }
      function vwLabel() { q('vw').textContent = T.camera + ': ' + T.views[vi]; }
      function exLabel() { q('ex').textContent = T.terrain + ': ' + exag + 'x'; }
      function playLabel() { q('play').textContent = playing ? T.pause : (d >= total ? T.again : T.play); }
      setSpeedLabel(); vwLabel(); exLabel(); playLabel(); q('zin').setAttribute('aria-label', T.zin); q('zout').setAttribute('aria-label', T.zout);

      var map;
      try {
        map = new maplibregl.Map({ container: q('map'), style: 'https://tiles.openfreemap.org/styles/liberty', center: L[0], zoom: 12, pitch: 65, maxPitch: 85, interactive: false,
          canvasContextAttributes: { antialias: true }, antialias: true, pixelRatio: Math.min(3, Math.max(2, window.devicePixelRatio || 1)), attributionControl: { compact: true } });
      } catch (e) { fail(T.noGl); return; }
      state.map = map;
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
        bear = interp(hc, 0); state.raf = requestAnimationFrame(tick);
      });

      function frame(dt, now) {
        var p = at(d), k = p[2];
        bear = stepCamera(bear, winHead(CUMC, d, 250 * Math.max(1, spd)), dt, Math.max(1, Math.sqrt(spd / 2)));
        camOff = (camOff + angdiff(camOff, VIEWS[vi]) * (1 - Math.exp(-dt / .7)) + 360) % 360;
        var zt = Math.max(0, Math.min(1, (zoom - 15) / 6)), tp = VPITCH[vi] + 16 * zt * zt * (3 - 2 * zt);
        camPitch += (tp - camPitch) * (1 - Math.exp(-dt / .7));
        var h = map.getCanvas().clientHeight;
        map.jumpTo({ center: [p[0], p[1]], bearing: (bear + camOff + 360) % 360, pitch: camPitch, zoom: zoom, padding: { top: Math.round(h * 0.28), bottom: 0, left: 0, right: 0 } });
        var mpp = 78271.5 * Math.cos(p[1] * Math.PI / 180) / Math.pow(2, zoom);
        carHead = carHead === null ? interp(hv, d) : stepCar(carHead, winHead(CUMV, d, 32 * Math.max(1, Math.sqrt(spd))), dt, Math.max(1, Math.sqrt(spd / 2)));
        carState.lng = p[0]; carState.lat = p[1]; carState.head = carHead; carState.scale = Math.max(1, 48 * mpp / 4.0);
        if (now - lastDone > 120) {                       /* the red line is updated about 8 times a second, not every frame */
          lastDone = now;
          var c = L.slice(0, k); c.push([p[0], p[1]]); if (c.length < 2) c = [L[0], [p[0], p[1]]];
          map.getSource('done').setData({ type: 'Feature', geometry: { type: 'LineString', coordinates: c } });
        }
        var near = -1, nd = 1e9; D.stops.forEach(function (s, j) { var x = dist([s[0], s[1]], [p[0], p[1]]); if (x < nd) { nd = x; near = j; } });
        var el = q('stop'); if (nd < 250 && near > -1) { el.textContent = D.stops[near][2]; el.className = 'on'; } else el.className = '';
        q('pos').value = Math.round(d / total * 1000);
      }
      function tick(t) {
        if (state.closed) return;
        if (last === null) last = t; var dt = Math.min(0.1, (t - last) / 1000); last = t;
        var vNow = speedAt(VP, STEP, d);
        if (playing) { d += dt * vNow * spd; if (d >= total) { d = total; playing = false; playLabel(); } }
        frame(dt, t); state.raf = requestAnimationFrame(tick);
      }
      function showZoom() { q('zl').textContent = zoom.toFixed(1); }
      function setZoom(z) { zoom = Math.max(ZMIN, Math.min(ZMAX, z)); showZoom(); }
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
      q('play').onclick = function () { if (d >= total) d = 0; playing = !playing; playLabel(); };
      q('pos').oninput = function () { d = this.value / 1000 * total; bear = interp(hc, d); carHead = interp(hv, d); if (d < total) { playing = playing; } playLabel(); };
      q('speed').onclick = function () { var k = TEMPOS.indexOf(spd); spd = TEMPOS[(k + 1) % TEMPOS.length]; setSpeedLabel(); };
      q('vw').onclick = function () { vi = (vi + 1) % VIEWS.length; vwLabel(); };
      q('ex').onclick = function () { exag = exag === 3 ? 1 : exag === 1 ? 5 : 3; map.setTerrain({ source: 'dem', exaggeration: exag }); exLabel(); };
    }
  }
  window.WaysideFlyover = { open: open, isOpen: function () { return !!active; }, close: function () { if (active) active.close(); } };
})();
