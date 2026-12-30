/* HoliLight project page: interactions. Data for the generated demos comes from static/js/data.js (window.HOLI_DATA). */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const DATA = window.HOLI_DATA || {};
  const DEMO = 'static/demos/';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, attrs = {}, kids = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c) e.append(c);
    return e;
  };
  const preload = urls => urls.forEach(u => { const i = new Image(); i.decoding = 'async'; i.src = u; });
  const whenVisible = (node, fn, margin = '300px') => {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { rootMargin: margin });
    io.observe(node);
  };
  const swap = (img, src) => { if (img.getAttribute('src') !== src) img.src = src; };
  const pad2 = n => String(n).padStart(2, '0');

  /* ---------------- nav ---------------- */
  function nav() {
    const bar = $('.nav');
    const onScroll = () => bar.classList.toggle('scrolled', window.scrollY > 40);
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    const links = $$('.nav-links a[href^="#"]');
    const map = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
    const io = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) { links.forEach(a => a.classList.remove('active')); const a = map.get(e.target.id); if (a) a.classList.add('active'); } });
    }, { rootMargin: '-45% 0px -50% 0px' });
    map.forEach((_, id) => { const s = document.getElementById(id); if (s) io.observe(s); });
    $('.nav-toggle').addEventListener('click', () => bar.classList.toggle('open'));
    links.forEach(a => a.addEventListener('click', () => bar.classList.remove('open')));
  }

  /* ---------------- hero: the teaser, step by step ---------------- */
  function teaser() {
    const root = $('#teaser'), D = DATA.teaser;
    if (!root || !D) return;
    const stage = $('.ts-stage', root), say = $('.ts-say', root), steps = $$('.ts-steps button', root), scenes = $('.ts-scenes', root);
    const img = k => $(`.ts-${k} img`, stage), rowLabel = $('.ts-row', stage);
    const SAY = [
      '<b>Light understanding.</b> Predict the scene\'s main light sources as ASGs, including those outside the field of view.',
      '<b>Environment-map estimation.</b> Generate the input view and the full 360° HDR environment map, which illuminates virtual objects.',
      '<b>Editing.</b> Edit the ASGs; the same model relights the image and the environment map.'];
    let s = 0, step = 0, timer = null, auto = !reduceMotion;
    const P = sc => DEMO + 'teaser/' + sc.key + '/';
    function fadeTo(im, src) {
      if (im.getAttribute('src') === src) return;
      im.classList.add('out');
      const n = new Image(); n.src = src;
      const go = () => { im.src = src; im.classList.remove('out'); };
      (n.decode ? n.decode().then(go, go) : (n.onload = go));
    }
    function show() {
      const sc = D.scenes[s], row = step === 2 ? 1 : 0, p = P(sc);
      stage.dataset.step = step;
      fadeTo(img('input'), p + 'input.jpg');
      fadeTo(img('globe'), p + `globe_${row}.webp`);
      fadeTo(img('view'), p + `view_${row}.avif`);
      fadeTo(img('env'), p + `env_${row}.avif`);
      fadeTo(img('render'), p + `render_${row}.avif`);
      const lab = sc.rows[row].label;
      rowLabel.textContent = lab.startsWith('estimated') ? 'predicted lighting' : lab;
      steps.forEach((b, i) => { b.classList.toggle('on', i === step); b.classList.toggle('done', i < step); });
      $$('button', scenes).forEach((b, i) => b.classList.toggle('on', i === s));
      say.innerHTML = SAY[step];
      root.classList.remove('tick'); void root.offsetWidth; if (auto) root.classList.add('tick');
    }
    function next() {
      step = (step + 1) % 3;
      if (step === 0) s = (s + 1) % D.scenes.length;
      show(); schedule();
    }
    function schedule() { clearTimeout(timer); if (auto) timer = setTimeout(next, 3600); }
    function stopAuto() { auto = false; clearTimeout(timer); root.classList.remove('tick'); root.classList.add('manual'); }
    steps.forEach((b, i) => b.addEventListener('click', () => { stopAuto(); step = i; show(); }));
    D.scenes.forEach((sc, i) => scenes.append(el('button', { type: 'button', text: sc.title, onclick: () => { stopAuto(); s = i; show(); } })));
    preload(D.scenes.flatMap(sc => ['input.jpg', 'globe_0.webp', 'globe_1.webp', 'view_0.avif', 'view_1.avif', 'env_0.avif', 'env_1.avif', 'render_0.avif', 'render_1.avif'].map(f => P(sc) + f)));
    new IntersectionObserver(es => { if (!auto) return; if (es[0].isIntersecting) schedule(); else clearTimeout(timer); }).observe(root);
    show(); schedule();
  }

  /* ---------------- exposure (EV) for HDR images ---------------- */
  // Each HDR image (img[data-ev="hdr"]) is a gain-map AVIF (its SDR base = the EV-0 picture) plus a highlight layer
  // "<name>_d.avif" holding log2 radiance in [HL_LO, HL_HI] (export_assets.py, save_ev, LOG_LO/LOG_HI). Radiance is
  // rebuilt from the EV-0 picture where it is not clipped and from the highlight layer where it is, scaled by 2^EV and
  // drawn on a canvas over the image: on an HDR canvas (hdr.js, WebGPU) where the browser has one, so highlights stay
  // brighter than white on HDR screens; else on a 2D canvas, clipped like the paper (gamma 1/2.2). LDR images
  // (img[data-ev="ldr"], input photos) get plain exposure. At EV 0 the canvases are hidden and the images show (the
  // browser applies their gain maps on HDR screens).
  const HL_LO = -3, HL_HI = 11;
  const LIN = new Float32Array(256), HLV = new Float32Array(256), WT = new Float32Array(256);
  for (let c = 0; c < 256; c++) {
    LIN[c] = Math.pow(c / 255, 2.2); HLV[c] = Math.pow(2, HL_LO + c / 255 * (HL_HI - HL_LO));
    const t = Math.min(1, Math.max(0, (c - 228) / 22)); WT[c] = t * t * (3 - 2 * t);   // blend near clipping
  }
  const hlOf = src => src.replace(/\.(avif|jpg|webp|png)$/, '_d.avif');
  const pixCache = new Map();   // url -> Promise<ImageData>, small LRU shared by all sliders
  function pixels(url) {
    if (pixCache.has(url)) { const v = pixCache.get(url); pixCache.delete(url); pixCache.set(url, v); return v; }
    const v = new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => {
        const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0); res(x.getImageData(0, 0, c.width, c.height));
      };
      i.onerror = rej; i.src = url;
    });
    v.catch(() => pixCache.delete(url));
    pixCache.set(url, v); if (pixCache.size > 48) pixCache.delete(pixCache.keys().next().value);
    return v;
  }
  function expose(base, hl, out, ev) {   // hl: null for LDR images: plain exposure
    const a = base.data, b = hl && hl.data, o = out.data, s = Math.pow(2, ev), k = Math.pow(s, 1 / 2.2), g = 1 / 2.2;
    for (let i = 0; i < a.length; i += 4) {
      const w = b ? WT[Math.max(a[i], a[i + 1], a[i + 2])] : 0;
      if (w === 0) { o[i] = a[i] * k; o[i + 1] = a[i + 1] * k; o[i + 2] = a[i + 2] * k; }   // gamma is homogeneous
      else for (let c = i; c < i + 3; c++) o[c] = 255 * Math.pow((LIN[a[c]] * (1 - w) + HLV[b[c]] * w) * s, g);
      o[i + 3] = a[i + 3];
    }
  }
  // Draw an EV image (src, highlight layer hl or null) at EV e into canvas c, at the image's resolution. A canvas keeps
  // the kind of context it got first. live(): false once the draw is stale. Resolves to true when drawn.
  function paint(c, src, hl, e, live = () => true) {
    const H = window.HoliHDR;
    return (H && !c.is2d ? H.evReady() : Promise.resolve(false)).then(gpu => {
      if (gpu) return H.evDraw(c, src, hl, e, live, [HL_LO, HL_HI]);
      c.is2d = true;
      return Promise.all([pixels(src), hl ? pixels(hl) : null]).then(([b, h]) => {
        if (!live()) return false;
        if (c.width !== b.width || c.height !== b.height) { c.width = b.width; c.height = b.height; }
        const x = c.getContext('2d'), out = x.createImageData(b.width, b.height);
        expose(b, h, out, e); x.putImageData(out, 0, 0);
        return true;
      });
    });
  }
  const evText = ev => (ev > 0 ? '+' : ev < 0 ? '−' : '') + Math.abs(ev).toFixed(1);
  // One EV slider (label.v-ev) for every img[data-ev] under root. Images may change src, or be replaced, at any time:
  // a MutationObserver redraws them. onUse runs whenever EV is moved off 0.
  function exposure(root, label, onUse) {
    const input = $('input', label), val = $('.slider-val', label);
    let ev = 0, raf = 0;
    const canvasOf = img => {
      let c = img.nextElementSibling;
      if (!c || !c.classList.contains('ev-c')) { c = el('canvas', { class: 'ev-c', hidden: '' }); img.after(c); }
      return c;
    };
    function draw(img) {
      const c = canvasOf(img), src = img.getAttribute('src'), my = c.tok = (c.tok || 0) + 1, e = ev;
      if (!e || !src) { c.hidden = true; return; }
      const hl = img.dataset.ev === 'hdr' ? hlOf(src) : null, live = () => my === c.tok;
      paint(c, src, hl, e, live).then(ok => { if (ok && live()) { c.hidden = false; c.shown = { src, hl, e }; } },
        () => { if (live()) c.hidden = true; });
    }
    const queue = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; $$('img[data-ev]', root).forEach(draw); }); };
    function set() {
      ev = +input.value; val.textContent = evText(ev);
      input.style.setProperty('--p', ((ev - input.min) / (input.max - input.min) * 100) + '%');
      if (ev && onUse) onUse();
      queue();
    }
    input.addEventListener('input', set);
    input.addEventListener('dblclick', () => { input.value = 0; set(); });   // double-click: back to EV 0
    new MutationObserver(ms => {
      if (ev && ms.some(m => m.type === 'attributes' || [...m.addedNodes].some(n => n.nodeName !== 'CANVAS'))) queue();
    }).observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'data-ev'] });
    set();
    return { get value() { return ev; } };
  }

  /* ---------------- generic before/after slider ---------------- */
  function baNode(before, after, labels, cls = '', ev = null) {   // ev: [before, after] data-ev kinds
    const root = el('div', { class: 'ba ' + cls, tabindex: '0', role: 'slider', 'aria-label': 'Drag to compare' }, [
      el('img', { src: after, alt: labels[1], loading: 'lazy', draggable: 'false', ...(ev && { 'data-ev': ev[1] }) }),
      el('div', { class: 'ba-top' }, el('img', { src: before, alt: labels[0], loading: 'lazy', draggable: 'false', ...(ev && { 'data-ev': ev[0] }) })),
      el('span', { class: 'ba-tag left', text: labels[0] }), el('span', { class: 'ba-tag right', text: labels[1] }),
      el('div', { class: 'ba-handle' }, el('span'))]);
    const handle = $('.ba-handle', root), top = $('.ba-top', root);
    let pos = .5, drag = false;
    const set = p => { pos = Math.max(0, Math.min(1, p)); top.style.clipPath = `inset(0 ${100 - pos * 100}% 0 0)`; handle.style.left = pos * 100 + '%'; };
    const at = e => { const r = root.getBoundingClientRect(); set((e.clientX - r.left) / r.width); };
    root.addEventListener('pointerdown', e => { drag = true; try { root.setPointerCapture(e.pointerId); } catch (_) {} at(e); });
    root.addEventListener('pointermove', e => { if (drag) at(e); });
    root.addEventListener('pointerup', () => { drag = false; });
    root.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') set(pos - .05); if (e.key === 'ArrowRight') set(pos + .05); });
    set(.5);
    return root;
  }

  /* ---------------- off-screen light switches (OLAT) ---------------- */
  function olat() {
    const root = $('#olat'), D = DATA.olat;
    if (!root || !D || !D.scenes.length) { if (root) root.closest('section').hidden = true; return; }
    const tabs = $('.ol-tabs', root), sw = $('.ol-switches', root), note = $('.ol-note', root);
    const im = k => $(`.ol-${k} img`, root);
    // in-frame vs out-of-frame: the dashed box is the input camera's frame (as on the light globes), the dot the light
    const VIS = { visible: ['in-frame', 'in'], occluded: ['in-frame', 'in'], out_of_frame: ['out-of-frame', 'out'] };
    const GLYPH = {
      in: '<svg viewBox="0 0 22 14" aria-hidden="true"><rect x="1.5" y="1.5" width="19" height="11" rx="1" fill="none" stroke="currentColor" stroke-dasharray="2.2 1.6"/><circle cx="11" cy="7" r="2.4" fill="currentColor"/></svg>',
      out: '<svg viewBox="0 0 22 14" aria-hidden="true"><rect x="1.5" y="1.5" width="11.5" height="11" rx="1" fill="none" stroke="currentColor" stroke-dasharray="2.2 1.6"/><circle cx="18.4" cy="7" r="2.4" fill="currentColor"/></svg>' };
    let scene = null, mask = 0;
    function render() {
      const P = DEMO + 'olat/' + scene.key + '/', m = pad2(mask);
      swap(im('ours'), P + `ours_${m}.avif`); swap(im('gt'), P + `gt_${m}.avif`); swap(im('env'), P + `env_${m}.avif`); swap(im('globe'), P + `globe_${m}.webp`);
      $$('.ol-switch', sw).forEach((b, i) => { const on = !!(mask >> i & 1); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    }
    function load(s) {
      scene = s; mask = (1 << s.lights.length) - 1;
      const P = DEMO + 'olat/' + s.key + '/';
      im('input').src = P + 'input.avif';   // LDR, as the model sees it
      sw.innerHTML = ''; note.textContent = '';
      s.lights.forEach((l, i) => {
        const [vt, vc] = VIS[l.visibility] || ['', ''];
        const b = el('button', { class: 'ol-switch vis-' + vc, type: 'button' }, [el('span', { class: 'knob' }), el('span', { class: 'lbl', text: l.label }), el('span', { class: 'badge', html: GLYPH[vc] || '' }, vt)]);
        b.addEventListener('click', () => {
          const n = mask ^ (1 << i);
          if (!n) { note.textContent = 'Keep at least one light on.'; return; }
          note.textContent = ''; mask = n; render();
        });
        sw.append(b);
      });
      $$('.ol-tab', tabs).forEach(t => t.classList.toggle('on', t.dataset.key === s.key));
      render();
      preload(s.masks.flatMap(k => ['ours_', 'gt_', 'env_'].map(p => P + p + pad2(k) + '.avif').concat(P + `globe_${pad2(k)}.webp`)));
    }
    D.scenes.forEach(s => tabs.append(el('button', { class: 'ol-tab', type: 'button', 'data-key': s.key, onclick: () => load(s) }, [
      el('img', { src: DEMO + 'olat/' + s.key + '/gt_' + pad2((1 << s.lights.length) - 1) + '.avif', alt: '', loading: 'lazy' }), el('span', { text: s.title })])));
    exposure(root, $('.ol-ev', root));
    whenVisible(root, () => load(D.scenes[0]), '600px');
  }

  /* ---------------- move a light (indoor) ---------------- */
  function lightPad() {
    const root = $('#light-pad'), D = DATA.lightPad;
    if (!root || !D || !D.scenes.length) { if (root) root.closest('section').hidden = true; return; }
    const view = $('.sp-view img', root), env = $('.sp-env img', root), sph = $('.sp-spheres img', root), glb = $('.sp-globe img', root);
    const pad = $('.sp-env', root), mark = $('.sp-sun', root), fov = $('.sp-fov', root), read = $('.sp-readout', root);
    const est = $('.sp-estimate', root), tour = $('.sp-tour', root), scenes = $('.sp-scenes', root);
    const tag = (az, e) => `a${az < 0 ? '-' : '+'}${String(Math.abs(az)).padStart(3, '0')}_e${pad2(e)}`;
    let S = null, P = '', byTag = null, cur = { az: 150, el: 35 }, showEst = false, timer = null, HX = 0, HY = 0;

    // EV: view, map and spheres are HDR pairs (data-ev="hdr"); the input photo, shown in the view slot, is LDR.
    // Highlight layers are only fetched once EV is used, then for every frame of the scene so a drag stays smooth.
    const hlPreloaded = new Set();
    const preloadHL = () => {
      if (!S || hlPreloaded.has(S.key)) return;
      hlPreloaded.add(S.key);
      preload(S.frames.flatMap(f => ['view_', 'env_', 'spheres_'].map(k => P + k + f.tag + '_d.avif')));
    };
    const ev = exposure(root, $('.sp-ev', root), preloadHL);
    function load(sc) {
      S = sc; P = DEMO + 'light_pad/' + sc.key + '/'; byTag = new Map(sc.frames.map(f => [f.tag, f]));
      $$('.sp-dot', pad).forEach(d => d.remove());
      for (const f of sc.frames) {
        const dot = el('i', { class: 'sp-dot' });
        dot.style.left = (.5 + f.az / 360) * 100 + '%'; dot.style.top = (.5 - f.el / 180) * 100 + '%'; pad.append(dot);
      }
      // input field of view on the panorama (equirect extents of a centred perspective camera)
      const hx = Math.atan(Math.tan(sc.fov * Math.PI / 360) * sc.ar) * 180 / Math.PI, hy = sc.fov / 2;
      HX = hx; HY = hy;
      Object.assign(fov.style, { left: (50 - hx / 3.6) + '%', right: (50 - hx / 3.6) + '%', top: (50 - hy / 1.8) + '%', bottom: (50 - hy / 1.8) + '%' });
      $$('button', scenes).forEach(b => b.classList.toggle('on', b.dataset.key === sc.key));
      cur = nearest(...(sc.start || [cur.az, cur.el]));
      show(); if (ev.value) preloadHL();
      preload(sc.frames.flatMap(f => ['view_', 'env_', 'spheres_'].map(k => P + k + f.tag + '.avif').concat(P + `globe_${f.tag}.webp`)));
    }
    function show() {
      const f = byTag.get(tag(cur.az, cur.el)) || S.frames[0];
      view.dataset.ev = showEst ? 'ldr' : 'hdr';
      swap(view, P + (showEst ? 'input.jpg' : `view_${f.tag}.avif`));
      swap(env, P + (showEst ? 'est_env.avif' : `env_${f.tag}.avif`));
      swap(sph, P + (showEst ? 'est_spheres.avif' : `spheres_${f.tag}.avif`));
      swap(glb, P + (showEst ? 'est_globe.webp' : `globe_${f.tag}.webp`));
      mark.style.left = (.5 + f.az / 360) * 100 + '%'; mark.style.top = (.5 - f.el / 180) * 100 + '%'; mark.hidden = showEst;
      const where = Math.abs(f.az) <= HX && Math.abs(f.el) <= HY ? 'inside the frame' : Math.abs(f.az) <= 30 ? 'in front'
        : Math.abs(f.az) >= 150 ? 'behind the camera' : (f.az > 0 ? 'right' : 'left');
      read.innerHTML = showEst ? '<b>Input image</b> · estimated lighting'
        : `azimuth <b>${f.az > 0 ? '+' : ''}${f.az}°</b> · elevation <b>${f.el}°</b> · <span class="muted">${where}</span>`;
      $('.sp-view .label', root).textContent = showEst ? 'Input image' : 'Generated view';
      est.classList.toggle('on', showEst);
    }
    const stopTour = () => { clearInterval(timer); timer = null; tour.classList.remove('on'); };
    // nearest available light position (great-circle distance; the indoor grid has gaps)
    const D2R = Math.PI / 180;
    const vec = (az, el) => [Math.cos(el * D2R) * Math.sin(az * D2R), Math.sin(el * D2R), Math.cos(el * D2R) * Math.cos(az * D2R)];
    function nearest(az, el) {
      const q = vec(az, el);
      let best = S.frames[0], bd = -2;
      for (const f of S.frames) { const p = vec(f.az, f.el), d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; if (d > bd) { bd = d; best = f; } }
      return { az: best.az, el: best.el };
    }
    function pick(e) {
      const r = pad.getBoundingClientRect(), u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      cur = nearest((u - .5) * 360, (.5 - v) * 180);
      showEst = false; stopTour(); show();
    }
    let drag = false;
    pad.addEventListener('pointerdown', e => { drag = true; try { pad.setPointerCapture(e.pointerId); } catch (_) {} pick(e); });
    pad.addEventListener('pointermove', e => { if (drag) pick(e); });
    pad.addEventListener('pointerup', () => { drag = false; });
    pad.addEventListener('keydown', e => {
      const step = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, 25], ArrowDown: [0, -25] }[e.key];
      if (!step) return;
      const next = nearest(cur.az + step[0], Math.max(-89, Math.min(89, cur.el + step[1])));
      if (next.az === cur.az && next.el === cur.el && step[0]) cur = nearest(cur.az + 2 * step[0], cur.el); else cur = next;
      e.preventDefault(); showEst = false; stopTour(); show();
    });
    est.addEventListener('click', () => { stopTour(); showEst = !showEst; show(); });
    tour.addEventListener('click', () => {
      if (timer) return stopTour();
      tour.classList.add('on'); showEst = false;
      const row = S.el.slice().reverse().find(e => S.frames.filter(f => f.el === e).length === S.az.length) || S.el[0];
      const ring = S.frames.filter(f => f.el === row).sort((a, b) => a.az - b.az), n = ring.length;
      let i = 0;
      timer = setInterval(() => { cur = { az: ring[i % n].az, el: row }; show(); if (++i > n) stopTour(); }, 480);
    });
    D.scenes.forEach(sc => scenes.append(el('button', { type: 'button', 'data-key': sc.key, text: sc.title, onclick: () => { stopTour(); load(sc); } })));
    if (D.scenes.length < 2) scenes.hidden = true;
    whenVisible(root, () => load(D.scenes[0]), '600px');
  }

  /* ---------------- strip light ---------------- */
  function strip() {
    const root = $('#asg-grid');
    if (!root) return;
    const R = [0, 15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165], S = [0.5, 0.71, 1.0, 1.41, 2.0, 2.83], P = DEMO + 'asg_slider/';
    const a = $('.s-asg', root), e = $('.s-env', root), inputs = {}, vals = {};
    $$('input[data-k]', root).forEach(i => { inputs[i.dataset.k] = i; });
    $$('.slider-val[data-k]', root).forEach(s => { vals[s.dataset.k] = s; });
    // EV: ASG map and generated map are HDR pairs (data-ev="hdr"), the input crop is LDR. Highlight layers of the
    // neighbouring frames are preloaded only once EV is used.
    let ev = null, hlOn = false;
    const p3 = n => String(n).padStart(3, '0'), tag = (r, u, v) => `r${p3(R[r])}_u${u}_v${v}`;
    function show() {
      const r = +inputs.r.value, u = +inputs.u.value, v = +inputs.v.value, t = tag(r, u, v);
      vals.r.textContent = R[r] + '°'; vals.u.textContent = '×' + S[u]; vals.v.textContent = '×' + S[v];
      Object.values(inputs).forEach(i => i.style.setProperty('--p', (i.value / i.max * 100) + '%'));
      swap(a, P + 'asg_' + t + '.avif'); swap(e, P + 'env_' + t + '.avif');
      const n = [];
      [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(d => {
        const rr = (r + d[0] + R.length) % R.length, uu = u + d[1], vv = v + d[2];
        if (uu >= 0 && uu < S.length && vv >= 0 && vv < S.length) n.push(P + 'env_' + tag(rr, uu, vv) + '.avif', P + 'asg_' + tag(rr, uu, vv) + '.avif');
      });
      preload(ev && ev.value ? n.concat(n.map(hlOf)) : n);
    }
    Object.values(inputs).forEach(i => i.addEventListener('input', show));
    ev = exposure(root, $('.strip-ev', root), () => { if (!hlOn) { hlOn = true; show(); } });
    const spin = $('.strip-spin', root); let timer = null;
    spin.addEventListener('click', () => {
      if (timer) { clearInterval(timer); timer = null; spin.classList.remove('on'); return; }
      spin.classList.add('on');
      timer = setInterval(() => { inputs.r.value = (+inputs.r.value + 1) % R.length; show(); }, 280);
    });
    show();
  }

  /* ---------------- 360 HDR viewer ---------------- */
  function env360() {
    const root = $('#env360'), D = DATA.env360;
    if (!root || !D || !D.items.length) return;
    const canvas = $('canvas', root), list = $('.v-list', root), maps = $('.v-maps', root), evIn = $('.v-ev input', root);
    const evVal = $('.v-ev .slider-val', root), inImg = $('.v-input img', root), status = $('.v-status', root), fallback = $('.v-fallback', root);
    const modeBtns = $$('.v-mode button', root);
    let viewer = null, item = null, token = 0, cur = 0;
    const P = DEMO + 'env360/';
    // WebGPU on an HDR canvas where the browser has one (highlights above white on HDR screens), else WebGL2
    window.HoliHDR.createViewer(canvas, { fov: 85 }).then(v => {
      viewer = v; setEV();
      viewer.set('pano', root.classList.contains('pano'));
      if (item) { viewer.frame = item.frame || null; showMap(cur); }
    }, () => root.classList.add('no-gl'));
    const desc = $('.v-desc', root);
    const DESC = l => /^Edit/.test(l) ? 'Same scene, edited lighting (ASGs)' : l === 'Estimate' ? 'Estimated from the input photo'
      : l === 'HoliLight' ? 'Estimated from the input crop' : l === 'Ground truth' ? 'Captured HDR panorama'
      : l === 'Input' ? 'Input environment map (LDR, as the model sees it)' : '';
    // Until the visitor touches the viewer, the map switch alternates on its own (estimate <-> edit), with a fill bar
    // on the option that comes next, so it is obvious that there is a second map to see.
    const AUTO_MS = 3600;
    let auto = !reduceMotion, autoTimer = null, inView = false;
    function schedule() {
      clearTimeout(autoTimer);
      maps.classList.remove('auto');
      if (!auto || !inView || !item || item.maps.length < 2) return;
      const next = (cur + 1) % item.maps.length;
      $$('button', maps).forEach((b, k) => b.classList.toggle('next', k === next));
      void maps.offsetWidth;                         // restart the fill animation
      maps.classList.add('auto');
      autoTimer = setTimeout(() => showMap(next), AUTO_MS);
    }
    function stopAuto() { if (auto) { auto = false; clearTimeout(autoTimer); maps.classList.remove('auto'); } }
    function setEV() {
      const ev = +evIn.value; evVal.textContent = evText(ev);
      evIn.style.setProperty('--p', ((ev - evIn.min) / (evIn.max - evIn.min) * 100) + '%');
      if (viewer) viewer.set('ev', ev);
    }
    function showMap(i) {
      const m = item.maps[i], my = ++token;
      cur = i;
      $$('button', maps).forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', k === i); });
      desc.textContent = DESC(m.label);
      fallback.src = P + m.thumb;
      if (!viewer) { schedule(); return; }
      clearTimeout(autoTimer); maps.classList.remove('auto');
      status.textContent = 'Loading HDR…'; status.hidden = false;
      window.HoliHDR.loadHDR(P + m.hdr).then(img => { if (my === token) { viewer.setImage(img); status.hidden = true; schedule(); } })
        .catch(() => { status.textContent = 'Could not load this HDR map.'; });
      const other = item.maps[(i + 1) % item.maps.length];
      if (other) window.HoliHDR.loadHDR(P + other.hdr).catch(() => {});
    }
    function load(it) {
      item = it; inImg.src = P + it.input;
      $$('.v-item', list).forEach(b => b.classList.toggle('on', b.dataset.id === it.id));
      maps.innerHTML = '';
      it.maps.forEach((m, i) => maps.append(el('button', { type: 'button', class: /^Edit/.test(m.label) ? 'edit' : '',
        onclick: () => { stopAuto(); showMap(i); } }, [el('span', { text: m.label }), el('i')])));
      if (viewer) { viewer.frame = it.frame || null; viewer.yaw = 0; viewer.pitch = 0; viewer.dirty = true; }
      showMap(0);
    }
    const groups = [];
    D.items.forEach(it => { let g = groups.find(x => x.name === it.group); if (!g) groups.push(g = { name: it.group, items: [] }); g.items.push(it); });
    groups.forEach(g => {
      list.append(el('div', { class: 'v-group', text: g.name }));
      g.items.forEach(it => list.append(el('button', { class: 'v-item', type: 'button', 'data-id': it.id, onclick: () => load(it) }, [
        el('img', { src: P + it.maps[0].thumb, alt: '', loading: 'lazy' }), el('span', { text: it.title })])));
    });
    evIn.addEventListener('input', () => { stopAuto(); setEV(); });
    evIn.addEventListener('dblclick', () => { evIn.value = 0; setEV(); });
    canvas.addEventListener('pointerdown', stopAuto);
    canvas.addEventListener('wheel', stopAuto, { passive: true });
    new IntersectionObserver(es => { inView = es.some(e => e.isIntersecting); schedule(); }, { threshold: .35 }).observe(root);
    modeBtns.forEach(b => b.addEventListener('click', () => {
      stopAuto();
      modeBtns.forEach(x => x.classList.toggle('on', x === b));
      if (viewer) viewer.set('pano', b.dataset.mode === 'pano');
      root.classList.toggle('pano', b.dataset.mode === 'pano');
    }));
    setEV();
    whenVisible(root, () => load(D.items[0]), '400px');
  }

  /* ---------------- zero-shot generalization on fisheye images ---------------- */
  function fisheye() {
    const root = $('#fe'), D = DATA.fisheye;
    if (!root || !D || !D.scenes.length) { if (root) root.closest('section').hidden = true; return; }
    const P = DEMO + 'fisheye/', lensBox = $('.fe-lens', root), sceneBox = $('.fe-scenes', root), caseBox = $('.fe-cases', root);
    const im = k => $(`.fe-${k} img`, root), covs = $$('.fe-cov', root), cap = $('.fe-cap', root);
    const inLabels = [$('.fe-input .label', root), $('.fe-r-input .label', root)];
    const lower = s => s.charAt(0).toLowerCase() + s.slice(1);
    let lens = D.lenses.length - 1, scene = null, task = null;   // opens on the circular fisheye
    function render() {
      if (!scene || !task) return;
      const L = D.lenses[lens], k = L.key, S = P + scene.key + '/', R = P + 'relight/' + task.stem + '_' + k + '_';
      swap(im('input'), S + `input_${k}.jpg`); swap(im('asg'), S + `asg_${k}.avif`); swap(im('env'), S + `env_${k}.avif`); swap(im('gt'), S + 'gt.avif');
      covs.forEach(c => swap(c, P + `cov_${k}.png`));
      swap(im('r-input'), R + 'input.avif'); swap(im('r-ours'), R + 'ours.avif'); swap(im('r-gt'), R + 'target.avif');
      inLabels.forEach(l => l.replaceChildren('Input', el('span', { text: ' · ' + lower(L.label) })));   // the lens part hides on phones
      $$('button', lensBox).forEach((b, i) => { b.classList.toggle('on', i === lens); b.setAttribute('aria-pressed', i === lens); });
      $$('button', sceneBox).forEach(b => b.classList.toggle('on', b.dataset.key === scene.key));
      $$('button', caseBox).forEach(b => b.classList.toggle('on', b.dataset.key === task.stem));
      cap.innerHTML = '';
      cap.append('Lights on: ' + task.from + ' → ', el('b', { text: task.to }));
    }
    const lensFiles = (pre, names) => D.lenses.flatMap(l => names.map(n => pre(l.key, n)));
    function setScene(s) {
      scene = s; render();
      preload(lensFiles((k, n) => P + s.key + `/${n}_${k}` + (n === 'input' ? '.jpg' : '.avif'), ['input', 'asg', 'env']));
    }
    function setTask(t) {
      task = t; render();
      preload(lensFiles((k, n) => P + 'relight/' + t.stem + `_${k}_${n}.avif`, ['input', 'ours', 'target']));
    }
    // Until the visitor picks a lens, the switch steps through the lenses on its own, with a fill bar on the next one
    // (as the 360 viewer's map switch).
    const AUTO_MS = 3600;
    let auto = !reduceMotion, timer = null, inView = false;
    function schedule() {
      clearTimeout(timer);
      lensBox.classList.remove('auto');
      if (!auto || !inView || !scene) return;
      const next = (lens + 1) % D.lenses.length;
      $$('button', lensBox).forEach((b, i) => b.classList.toggle('next', i === next));
      void lensBox.offsetWidth;                      // restart the fill animation
      lensBox.classList.add('auto');
      timer = setTimeout(() => { lens = next; render(); schedule(); }, AUTO_MS);
    }
    D.lenses.forEach((l, i) => {
      const m = l.label.match(/^(.*?)\s+(\d+°)$/) || [null, l.label, ''];
      lensBox.append(el('button', { type: 'button', onclick: () => { auto = false; schedule(); lens = i; render(); } },
        [el('span', {}, [m[1] + ' ', el('small', { text: m[2] })]), el('i')]));
    });
    D.scenes.forEach(s => sceneBox.append(el('button', { type: 'button', 'data-key': s.key, text: s.title, onclick: () => setScene(s) })));
    D.relight.forEach(t => caseBox.append(el('button', { type: 'button', 'data-key': t.stem, text: t.title, onclick: () => setTask(t) })));
    new IntersectionObserver(es => { inView = es.some(e => e.isIntersecting); schedule(); }, { threshold: .25 }).observe(root);
    exposure(root, $('.fe-ev', root));
    whenVisible(root, () => {
      task = D.relight[0]; setScene(D.scenes[0]); setTask(D.relight[0]);
      preload(D.lenses.map(l => P + `cov_${l.key}.png`));
      schedule();
    }, '500px');
  }

  /* ---------------- results ---------------- */
  function carousel(root, items, build, chip) {
    const grid = $('.cmp-grid', root), chips = $('.cmp-chips', root);
    let i = 0;
    const show = k => { i = (k + items.length) % items.length; build(grid, items[i]); $$('button', chips).forEach((b, j) => b.classList.toggle('on', j === i)); };
    items.forEach((it, k) => chips.append(chip(it, () => show(k))));
    $('.cmp-prev', root).addEventListener('click', () => show(i - 1));
    $('.cmp-next', root).addEventListener('click', () => show(i + 1));
    show(0);
  }
  const head = (label, ours) => el('div', { class: 'cmp-head' + (ours ? ' ours' : ''), text: label });
  const cell = (src, alt, cls = '', ev = 'hdr') => el('div', { class: 'cmp-cell ' + cls }, el('img', { src, alt, class: 'zoomable', ...(ev && { 'data-ev': ev }) }));
  function compareEnv() {
    const root = $('#cmp-env'), D = DATA.compare && DATA.compare.env;
    if (!root || !D) return;
    const P = DEMO + 'compare/env/', cols = D.columns;
    carousel(root, D.items, (grid, it) => {
      grid.innerHTML = ''; grid.style.setProperty('--cols', cols.length + 1);
      grid.append(head('Input'), ...cols.map(c => head(c.label, c.label.includes('ours'))));
      const inp = cell(P + it.stem + '_input.jpg', 'Input', 'input', 'ldr'); inp.style.gridRow = 'span 2'; grid.append(inp);
      cols.forEach(c => grid.append(cell(P + `${it.stem}_${c.i}_envmap.avif`, c.label + ': environment map', c.label.includes('ours') ? 'ours' : '')));
      cols.forEach(c => grid.append(cell(P + `${it.stem}_${c.i}_spheres.avif`, c.label + ': nine diffuse spheres', c.label.includes('ours') ? 'ours' : '')));
      $('.cmp-cap', root).textContent = `${it.dataset} · environment map (top) · nine diffuse spheres (bottom)`;
    }, (it, go) => el('button', { type: 'button', onclick: go, title: it.dataset }, el('img', { src: P + it.stem + '_input.jpg', alt: it.dataset, loading: 'lazy' })));
    exposure(root, $('.cmp-ev', root));
  }
  function compareRelight() {
    const root = $('#cmp-relight'), D = DATA.compare && DATA.compare.relight;
    if (!root || !D) return;
    const P = DEMO + 'compare/relight/';
    carousel(root, D.items, (grid, it) => {
      grid.innerHTML = ''; grid.style.setProperty('--cols', D.methods.length + 2);
      grid.append(head('Input'), head('Target ASGs'), ...D.methods.map(m => head(m.label, m.id === 'ours')));
      grid.append(cell(P + it.stem + '_input.avif', 'Input', '', 'ldr'), cell(P + it.stem + '_target_globe.webp', 'Target ASGs', 'globe', null));
      D.methods.forEach(m => grid.append(cell(P + `${it.stem}_${m.id}.avif`, m.label, m.id === 'ours' ? 'ours' : '')));
      $('.cmp-cap', root).innerHTML = `<b>${it.split.replace('target', '').trim()}</b> · ${it.caption.split(':').pop().trim()}`;
    }, (it, go) => el('button', { type: 'button', onclick: go, title: it.split }, [
      el('img', { src: P + it.stem + '_input.avif', alt: it.split, loading: 'lazy' }), el('i', { class: it.stem.startsWith('hidden') ? 'off' : 'vis' })]));
    exposure(root, $('.cmp-ev', root));
  }
  function realRelight() {
    const root = $('#real-grid');
    if (!root) return;
    const P = DEMO + 'real_relighting/';
    [['teal_living', 'Living room'], ['japandi', 'Japandi room'], ['balcony', 'Balcony'], ['bright_living', 'Bright room'], ['beach', 'Beach']]
      .forEach(([k, t]) => root.append(el('figure', { class: 'real-card' }, [
        baNode(P + k + '_input.jpg', P + k + '_ours.avif', ['Input', 'Relit'], '', ['ldr', 'hdr']),
        el('figcaption', {}, [el('img', { class: 'mini-globe', src: P + k + '_globe.webp', alt: 'Target ASGs' }), el('span', { text: t })])])));
    exposure(root.closest('.res'), $('.real-ev', root.closest('.res')));
  }

  /* ---------------- small pieces ---------------- */
  function rope() {
    const root = $('#rope');
    if (!root) return;
    const btns = $$('button[data-k]', root), parts = $$('[data-k]:not(button)', root);
    let k = 'sphere';
    const set = v => { k = v; btns.forEach(b => b.classList.toggle('on', b.dataset.k === v)); parts.forEach(i => i.classList.toggle('on', i.dataset.k === v)); };
    const auto = setInterval(() => set(k === 'sphere' ? 'grid' : 'sphere'), 3200);
    btns.forEach(b => b.addEventListener('click', () => { clearInterval(auto); set(b.dataset.k); }));
    set('sphere');
  }
  function lightbox() {
    const box = el('div', { class: 'lightbox', hidden: '' }, [el('img', { alt: '' }), el('canvas', { hidden: '' }), el('div', { class: 'lb-cap' })]);
    document.body.append(box);
    const im = $('img', box), cv = $('canvas', box);
    let tok = 0;
    document.addEventListener('click', e => {
      const t = e.target;
      if (t.matches && t.matches('img.zoomable')) {
        const c = t.nextElementSibling, s = c && c.classList.contains('ev-c') && !c.hidden && c.shown;   // EV in use
        const my = ++tok;
        im.hidden = !!s; cv.hidden = true;
        if (s) paint(cv, s.src, s.hl, s.e, () => my === tok).then(ok => { if (ok && my === tok) cv.hidden = false; }, () => {});
        else im.src = t.currentSrc || t.src;
        $('.lb-cap', box).textContent = t.alt || ''; box.hidden = false;
      }
      else if (!box.hidden && box.contains(t)) box.hidden = true;
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') box.hidden = true; });
  }
  function bibtex() {
    const b = $('.copy-bib');
    if (!b) return;
    b.addEventListener('click', () => {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText($('#bibtex-code').textContent).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => {});
    });
  }
  function reveal() {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal').forEach(n => io.observe(n));
  }

  document.addEventListener('DOMContentLoaded', () => {
    for (const f of [nav, reveal, teaser, olat, lightPad, strip, env360, fisheye, compareEnv, compareRelight, realRelight, rope, lightbox, bibtex]) {
      try { f(); } catch (err) { console.error(f.name, err); }
    }
  });
})();
