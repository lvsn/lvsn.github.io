(function () {
  'use strict';

  (function noWidows() {
    const MIN = 16, MAX = 32, WORDS = 3;
    document.querySelectorAll('main p, main figcaption, main li').forEach(el => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const parts = []; let text = '';
      while (walker.nextNode()) {
        const n = walker.currentNode;
        parts.push({ n, at: text.length, locked: !!n.parentElement.closest('.nw, kbd, sub, sup') });
        text += n.nodeValue;
      }
      const end = text.replace(/\s+$/, '').length;
      if (end < 60) return;
      const partAt = i => { for (let k = parts.length - 1; k >= 0; k--) if (parts[k].at <= i) return parts[k]; };
      const starts = [];
      for (let i = end - 1; i > 0 && starts.length < WORDS; i--) {
        if (/\s/.test(text[i]) && !/\s/.test(text[i + 1]) && !partAt(i).locked) starts.push(i + 1);
      }
      if (!starts.length) return;
      let s = starts.find(p => end - p >= MIN) || starts[starts.length - 1];
      if (end - s > MAX) s = starts.filter(p => end - p <= MAX).pop() || starts[0];
      if (end - s > MAX) return;
      const p = partAt(s), range = document.createRange();
      range.setStart(p.n, s - p.at);
      range.setEnd(el, el.childNodes.length);
      const span = document.createElement('span');
      span.className = 'nw';
      span.appendChild(range.extractContents());
      range.insertNode(span);
    });
  })();

  const toggle = document.querySelector('.nav-toggle');
  const links = document.getElementById('nav-links');
  if (toggle && links) {
    toggle.addEventListener('click', () => {
      const open = links.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    links.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
      links.classList.remove('open');
      toggle.setAttribute('aria-expanded', 'false');
    }));
  }

  const navLinks = Array.from(document.querySelectorAll('.nav-links a'));
  const byId = new Map(navLinks.map(a => [a.getAttribute('href').slice(1), a]));
  const sections = Array.from(byId.keys()).map(id => document.getElementById(id)).filter(Boolean);
  if ('IntersectionObserver' in window && sections.length) {
    const visible = new Set();
    const atBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    const mark = () => {
      const first = atBottom() ? sections[sections.length - 1] : sections.find(s => visible.has(s.id));
      navLinks.forEach(a => a.classList.remove('active'));
      if (first) byId.get(first.id).classList.add('active');
    };
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => (e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id)));
      mark();
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(s => io.observe(s));
    let ticking = false;
    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => { ticking = false; mark(); });
    }, { passive: true });
  }

  const clips = Array.from(document.querySelectorAll('video[data-autoplay]'));
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still || !('IntersectionObserver' in window)) {
    clips.forEach(v => { v.removeAttribute('autoplay'); v.controls = true; });
  } else {
    const vio = new IntersectionObserver(entries => entries.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) {
        if (v.preload === 'none') v.preload = 'auto';
        const p = v.play(); if (p && p.catch) p.catch(() => { v.controls = true; });
      } else {
        v.pause();
      }
    }), { threshold: 0.25 });
    clips.forEach(v => vio.observe(v));
  }

  document.querySelectorAll('.clip-card').forEach(card => {
    const v = card.querySelector('video');
    const btns = Array.from(card.querySelectorAll('.ex-strip .ex'));
    if (!v || !btns.length) return;
    const chip = card.querySelector('.chip.speed[data-spans]');
    const spans = chip ? JSON.parse(chip.dataset.spans) : [];
    const mark = () => {
      const t = v.currentTime;
      btns.forEach(b => b.classList.toggle('on', t >= +b.dataset.t0 && t < +b.dataset.t1));
      const sp = spans.find(s => t >= s[0] && t < s[1]);
      if (sp && chip.textContent !== sp[2]) chip.textContent = sp[2];
    };
    v.addEventListener('timeupdate', mark);
    v.addEventListener('seeked', mark);
    btns.forEach(b => b.addEventListener('click', () => {
      const go = () => {
        v.currentTime = +b.dataset.t0 + 0.01;
        mark();
        const p = v.play(); if (p && p.catch) p.catch(() => {});
      };
      if (v.readyState >= 1) go();
      else { v.preload = 'auto'; v.addEventListener('loadedmetadata', go, { once: true }); v.load(); }
    }));
    mark();
  });

  (function player() {
    const root = document.getElementById('player');
    const D = window.TORVIC && window.TORVIC.numbers;
    const C = D && D.media && D.media.compare;
    if (!root || !C || !C.seqs.length) return;
    const FPS = 30;
    const $ = id => document.getElementById(id);
    const v = $('cmp-video');
    const obj = s => s.split('_')[0];
    let seq = C.seqs.includes('mug_1101_0002') ? 'mug_1101_0002' : C.seqs[0];
    let view = 'noreset';

    const any = C.clips[seq][view];
    v.style.aspectRatio = `${any.w} / ${any.h}`;

    const KEYS = any.tiles.map(t => t.key);
    let main = KEYS.includes('TORVIC') ? 'TORVIC' : KEYS[KEYS.length - 1];
    const others = () => KEYS.filter(k => k !== main);
    const clip = () => C.clips[seq][view];
    const tile = k => clip().tiles.find(t => t.key === k);
    const meth = k => D.m[C.method_of[k]];
    const ours = k => meth(k).group === 'ours';
    const rail = $('cmp-rail');
    rail.innerHTML = others().map(() => '<button type="button" class="cmp-thumb"><canvas width="640" height="360"></canvas>' +
      '<span class="tl2" aria-hidden="true"></span></button>').join('');
    const thumbs = [...rail.querySelectorAll('button')];
    const poster = new Image();
    function place() {
      const c = clip(), t = tile(main);
      $('cmp-main').style.aspectRatio = `${t.w} / ${t.h}`;
      v.style.width = `${100 * c.w / t.w}%`;
      v.style.left = `${-100 * t.x / t.w}%`;
      v.style.top = `${-100 * t.y / t.h}%`;
      const ml = $('cmp-main-label');
      ml.className = `tl2${ours(main) ? ' ours' : ''}`;
      ml.innerHTML = `<b>${meth(main).name}</b>${ours(main) ? '<em class="badge ours">ours</em>' : ''}<small>${meth(main).sensors}</small>`;
      thumbs.forEach((b, i) => {
        const k = others()[i];
        b.dataset.k = k;
        b.title = `Enlarge ${meth(k).name}`;
        b.setAttribute('aria-label', b.title);
        b.lastChild.className = `tl2${ours(k) ? ' ours' : ''}`;
        b.lastChild.innerHTML = `<b>${meth(k).name}</b>`;
      });
    }
    let drawnAt = -1;
    function drawThumbs(force) {
      const ok = v.readyState >= 2;
      const src = ok ? v : (poster.naturalWidth ? poster : null);
      if (!src || (ok && !force && v.currentTime === drawnAt)) return;
      drawnAt = ok ? v.currentTime : -1;
      const s = (ok ? v.videoWidth : poster.naturalWidth) / clip().w;
      thumbs.forEach(b => {
        const t = tile(b.dataset.k), cv = b.firstChild;
        cv.getContext('2d').drawImage(src, t.x * s, t.y * s, t.w * s, t.h * s, 0, 0, cv.width, cv.height);
      });
    }
    const frameLoop = () => { drawThumbs(); if (!v.paused && !v.ended) requestAnimationFrame(frameLoop); };
    poster.onload = () => { if (v.readyState < 2) drawThumbs(true); };
    rail.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      main = b.dataset.k; place(); drawThumbs(true);
    });

    $('cmp-seqs').innerHTML = C.seqs.map(s => `<button type="button" data-s="${s}">${obj(s)}</button>`).join('');
    $('cmp-seq-sel').innerHTML = C.seqs.map(s => `<option value="${s}">${obj(s)[0].toUpperCase() + obj(s).slice(1)}</option>`).join('');
    const nFrames = () => (v.duration ? Math.round(v.duration * FPS) : 0);
    const frameOf = () => Math.floor(v.currentTime * FPS + 1e-3);

    function tick() {
      const n = nFrames();
      $('cmp-seek').max = Math.max(n - 1, 0);
      $('cmp-seek').value = Math.min(frameOf(), Math.max(n - 1, 0));
      $('cmp-time').textContent = `frame ${n ? Math.min(frameOf(), n - 1) + 1 : '–'} / ${n || '–'}`;
    }
    function goFrame(f) {
      const n = nFrames(); if (!n) return;
      v.currentTime = (Math.max(0, Math.min(n - 1, f)) + 0.5) / FPS;
      tick();
    }
    function table() {
      const ks = any.tiles.map(t => C.method_of[t.key]);
      const o = obj(seq);
      const UP = '<span class="dir" role="img" aria-label="higher is better" title="higher is better">↑</span>';
      const DN = '<span class="dir" role="img" aria-label="lower is better" title="lower is better">↓</span>';
      const cols = [['failures', `Failures ${DN}`, 0, false, 'with resets'], ['add', `ADD ${UP}`, 1, true, 'no reset'],
                    ['adds', `ADD-S ${UP}`, 1, true, 'no reset']];
      const rank = {};
      cols.forEach(([c, , d, hi]) => {
        const vals = [...new Set(ks.map(k => +D.m[k].per_seq[o][c].toFixed(d)))].sort((a, b) => (hi ? b - a : a - b));
        rank[c] = k => { const x = +D.m[k].per_seq[o][c].toFixed(d); return x === vals[0] ? 'best' : x === vals[1] ? 'second' : ''; };
      });
      $('cmp-sum').innerHTML = `<caption>${o}: this sequence only</caption><thead><tr><th scope="col">Method</th>` +
        cols.map(([, h, , , sub]) => `<th scope="col" class="n">${h}<small>${sub}</small></th>`).join('') + '</tr></thead><tbody>' +
        ks.map(k => `<tr${D.m[k].group === 'ours' ? ' class="ours"' : ''}><th scope="row">${D.m[k].name}</th>` +
          cols.map(([c, , d]) => `<td class="n ${rank[c](k)}">${D.m[k].per_seq[o][c].toFixed(d)}</td>`).join('') + '</tr>').join('') +
        '</tbody>';
    }
    function load(at) {
      const t = at || 0;
      const playing = !v.paused;
      const c = C.clips[seq][view];
      v.poster = t ? '' : c.poster;
      v.src = c.src;
      v.playbackRate = +$('cmp-rate').value;
      place();
      drawnAt = -1;
      if (!t) poster.src = c.poster;
      v.addEventListener('loadedmetadata', () => {
        v.currentTime = Math.min(t, v.duration || t);
        v.playbackRate = +$('cmp-rate').value;
        if (playing) v.play().catch(() => {});
        tick();
      }, { once: true });
      root.classList.toggle('view-reset', view === 'reset');
      $('cmp-seq-sel').value = seq;
      $('cmp-seqs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === seq));
      $('cmp-view').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === view));
      table();
    }
    const setSeq = s => { seq = s; load(0); };
    const setView = w => { if (w !== view) { view = w; load(v.currentTime); } };
    const toggle = () => (v.paused ? v.play().catch(() => {}) : v.pause());
    const step = n => { v.pause(); goFrame(frameOf() + n); };

    $('cmp-seqs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setSeq(b.dataset.s); });
    $('cmp-view').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setView(b.dataset.v); });
    $('cmp-play').onclick = toggle;
    $('cmp-back').onclick = () => step(-1);
    $('cmp-fwd').onclick = () => step(1);
    $('cmp-rate').onchange = () => { v.playbackRate = +$('cmp-rate').value; };
    $('cmp-seek').oninput = e => { v.pause(); goFrame(+e.target.value); };
    $('cmp-seq-sel').onchange = e => setSeq(e.target.value);
    v.addEventListener('click', toggle);
    v.addEventListener('timeupdate', tick);
    v.addEventListener('seeked', () => { tick(); drawThumbs(true); });
    v.addEventListener('loadeddata', () => drawThumbs(true));
    v.addEventListener('play', () => { $('cmp-play').textContent = 'Pause'; requestAnimationFrame(frameLoop); });
    v.addEventListener('pause', () => { $('cmp-play').textContent = 'Play'; });
    root.addEventListener('keydown', e => {
      if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT' && e.key !== ' ') return;
      const i = C.seqs.indexOf(seq);
      const k = e.key;
      if (k === ' ') toggle();
      else if (k === 'ArrowLeft') step(-1);
      else if (k === 'ArrowRight') step(1);
      else if (k === 'ArrowUp') setSeq(C.seqs[(i + C.seqs.length - 1) % C.seqs.length]);
      else if (k === 'ArrowDown') setSeq(C.seqs[(i + 1) % C.seqs.length]);
      else if (k === '1') setView('noreset');
      else if (k === '2') setView('reset');
      else return;
      e.preventDefault();
    });
    load(0);
  })();

  const D = window.TORVIC && window.TORVIC.numbers;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const COLOR = { fpd_rgb: '#ee7fac', rgbe: '#6a4ce2', rgbde: '#f47230', torvic_e: '#00b894', torvic: '#2a78d6' };
  const svgEl = (tag, attrs, parent) => {
    const e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(k => e.setAttribute(k, attrs[k]));
    if (parent) parent.appendChild(e);
    return e;
  };
  const fmt = (x, d) => (+x).toFixed(d);
  const niceUp = (x, step) => Math.ceil(x / step) * step;
  const niceDown = (x, step) => Math.floor(x / step) * step;
  function onResize(fn) {
    let w = 0, t = null;
    window.addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(() => { if (w !== window.innerWidth) { w = window.innerWidth; fn(); } }, 120);
    });
  }
  function tooltip(box) {
    const tip = document.createElement('div');
    tip.className = 'chart-tip'; tip.hidden = true; tip.setAttribute('role', 'status');
    box.appendChild(tip);
    return {
      show(html, x, y) {
        tip.innerHTML = html; tip.hidden = false;
        const bw = box.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
        let left = x + 14; if (left + tw > bw - 4) left = Math.max(4, x - 14 - tw);
        let top = y - th / 2; top = Math.max(4, top);
        tip.style.left = `${left}px`; tip.style.top = `${top}px`;
      },
      hide() { tip.hidden = true; },
    };
  }
  function ranker(vals, d, higher) {
    const u = [...new Set(vals.map(v => +fmt(v, d)))].sort((a, b) => (higher ? b - a : a - b));
    return v => (+fmt(v, d) === u[0] ? 'best' : +fmt(v, d) === u[1] ? 'second' : '');
  }

  (function speedExplorer() {
    const fig = document.getElementById('speedx');
    const X = D && D.speedx;
    if (!fig || !X) return;
    const box = document.getElementById('sx-chart');
    const keys = Object.keys(X.auc);
    const nb = X.bins.length;
    const binName = b => `${fmt(X.bins[b].lo, 0)}–${fmt(X.bins[b].hi, 0)}`;
    let metric = 'add';
    const sel = nb - 1;
    const tip = tooltip(box);

    document.getElementById('sx-legend').innerHTML = keys.map(k =>
      `<span class="key${D.m[k].group === 'ours' ? ' ours' : ''}"><i class="ln" style="background:${COLOR[k]}"></i>${D.m[k].name}</span>`).join('');

    function draw() {
      box.querySelectorAll('svg').forEach(e => e.remove());
      const W = Math.max(220, box.clientWidth || 720), H = W < 560 ? 280 : 330;
      const mg = { l: W < 560 ? 30 : 40, r: W < 560 ? 56 : 92, t: 24, b: 58 };
      const pw = W - mg.l - mg.r, ph = H - mg.t - mg.b;
      const all = keys.flatMap(k => X.auc[k][metric]);
      const y1 = Math.min(100, niceUp(Math.max(...all) + 2, 10));
      const xs = b => mg.l + (b + 0.5) * pw / nb;
      const ys = v => mg.t + ph * (1 - v / y1);
      const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
      svgEl('rect', { x: mg.l + sel * pw / nb, y: mg.t, width: pw / nb, height: ph, class: 'band-sel' }, svg);
      for (let v = 0; v <= y1; v += 10) {
        svgEl('line', { x1: mg.l, x2: mg.l + pw, y1: ys(v), y2: ys(v), class: v ? 'grid' : 'axis' }, svg);
        svgEl('text', { x: mg.l - 8, y: ys(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v;
      }
      svgEl('text', { x: 4, y: 12, class: 'axis-title', 'text-anchor': 'start' }, svg).textContent = `↑ ${metric === 'add' ? 'ADD' : 'ADD-S'} AUC (%)`;
      X.bins.forEach((bn, b) => {
        svgEl('text', { x: xs(b), y: mg.t + ph + 18, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = binName(b);
        if (bn.fast) {
          svgEl('text', { x: xs(b), y: mg.t + ph + 33, class: 'tick faint', 'text-anchor': 'middle' }, svg).textContent = 'fastest 20%';
        }
      });
      svgEl('text', { x: mg.l + pw / 2, y: H - 4, class: 'axis-title', 'text-anchor': 'middle' }, svg).textContent = 'Object speed (pixels per RGB frame)';
      const order = keys.slice().sort((a, b) => (D.m[a].group === 'ours') - (D.m[b].group === 'ours'));
      order.forEach(k => {
        const v = X.auc[k][metric];
        svgEl('polyline', { points: v.map((y, b) => `${xs(b)},${ys(y)}`).join(' '), class: 'series',
          stroke: COLOR[k] }, svg);
        v.forEach((y, b) => svgEl('circle', { cx: xs(b), cy: ys(y), r: 4.5, fill: COLOR[k], class: 'dot' }, svg));
      });
      const ends = keys.map(k => ({ k, y: ys(X.auc[k][metric][nb - 1]) })).sort((a, b) => a.y - b.y);
      for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
      const over = ends[ends.length - 1].y - (mg.t + ph);
      if (over > 0) ends.forEach(e => { e.y -= over; });
      ends.forEach(e => {
        svgEl('text', { x: xs(nb - 1) + 10, y: e.y + 4, class: `end${D.m[e.k].group === 'ours' ? ' ours' : ''}` }, svg)
          .textContent = D.m[e.k].name;
      });
      X.bins.forEach((bn, b) => {
        const hit = svgEl('rect', { x: mg.l + b * pw / nb, y: mg.t, width: pw / nb, height: ph + 40, class: 'hit',
          tabindex: 0, 'aria-label': `Bin ${binName(b)} px per frame: ` +
            keys.map(k => `${D.m[k].name} ${fmt(X.auc[k][metric][b], 1)}`).join(', ') }, svg);
        const show = () => {
          const rows = keys.map(k => [k, X.auc[k][metric][b]]).sort((p, q) => q[1] - p[1]);
          tip.show(`<b>${binName(b)} px/frame</b>${bn.fast ? ' <small>fastest 20%</small>' : ''}` +
            `<table>${rows.map(([k, v]) => `<tr${D.m[k].group === 'ours' ? ' class="ours"' : ''}><td><i class="ln" style="background:${COLOR[k]}"></i>${D.m[k].name}</td>` +
              `<td class="n">${fmt(v, 1)}</td></tr>`).join('')}</table>`, xs(b), mg.t + ph / 2);
          cross.setAttribute('x1', xs(b)); cross.setAttribute('x2', xs(b)); cross.style.display = '';
        };
        const hide = () => { tip.hide(); cross.style.display = 'none'; };
        hit.addEventListener('mouseenter', show); hit.addEventListener('focus', show);
        hit.addEventListener('mouseleave', hide); hit.addEventListener('blur', hide);
      });
      const cross = svgEl('line', { y1: mg.t, y2: mg.t + ph, class: 'cross', style: 'display:none' }, svg);
      svg.insertBefore(cross, svg.querySelector('.series'));
      box.insertBefore(svg, box.firstChild);
    }

    document.getElementById('sx-metric').addEventListener('click', e => {
      const btn = e.target.closest('button'); if (!btn) return;
      metric = btn.dataset.k;
      fig.querySelectorAll('#sx-metric button').forEach(x => {
        x.classList.toggle('on', x === btn); x.setAttribute('aria-pressed', String(x === btn));
      });
      draw();
    });
    draw();
    onResize(draw);
  })();

  (function scatter() {
    const box = document.getElementById('sc-chart');
    if (!box || !D || !D.m) return;
    const keys = Object.keys(D.m);
    const LEFT = { torvic: true };
    const tip = tooltip(box);
    function draw() {
      box.querySelectorAll('svg').forEach(e => e.remove());
      const W = Math.max(220, box.clientWidth || 520), H = Math.round(W * 0.78);
      const mg = { l: 46, r: 18, t: 30, b: 44 };
      const pw = W - mg.l - mg.r, ph = H - mg.t - mg.b;
      const fx = keys.map(k => D.m[k].failures), fy = keys.map(k => D.m[k].adds);
      const x1 = niceUp(Math.max(...fx) + 5, 20), y0 = niceDown(Math.min(...fy) - 5, 10);
      let y1 = niceUp(Math.max(...fy) + 3, 10);
      const xs = v => mg.l + pw * v / x1, ys = v => mg.t + ph * (1 - (v - y0) / (y1 - y0));
      while (y1 < 100 && ys(Math.max(...fy)) - mg.t < 42) y1 += 10;
      const svg = svgEl('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' });
      const defs = svgEl('defs', {}, svg);
      const head = svgEl('marker', { id: 'sc-head', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 4, markerHeight: 4,
                                     orient: 'auto' }, defs);
      svgEl('path', { d: 'M0,0 L10,5 L0,10 z', class: 'better-head' }, head);
      for (let v = y0; v <= y1; v += 10) {
        svgEl('line', { x1: mg.l, x2: mg.l + pw, y1: ys(v), y2: ys(v), class: v === y0 ? 'axis' : 'grid' }, svg);
        svgEl('text', { x: mg.l - 8, y: ys(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = v;
      }
      for (let v = 0; v <= x1; v += 20) {
        svgEl('text', { x: xs(v), y: mg.t + ph + 18, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = v;
      }
      svgEl('text', { x: mg.l + pw, y: H - 4, class: 'axis-title', 'text-anchor': 'end' }, svg).textContent = 'Failures (with resets)';
      svgEl('text', { x: 4, y: 14, class: 'axis-title', 'text-anchor': 'start' }, svg).textContent = 'ADD-S AUC (%)';
      svgEl('line', { x1: mg.l + 30, y1: mg.t + 30, x2: mg.l + 9, y2: mg.t + 9, class: 'better-arrow',
                      'marker-end': 'url(#sc-head)' }, svg);
      svgEl('text', { x: mg.l + 36, y: mg.t + 19.5, class: 'better', 'text-anchor': 'start',
                      'dominant-baseline': 'central' }, svg).textContent = 'Better';
      keys.forEach(k => {
        const m = D.m[k], ours = m.group === 'ours';
        const cx = xs(m.failures), cy = ys(m.adds);
        const g = svgEl('g', { class: `pt${ours ? ' ours' : ''}`, tabindex: 0, role: 'img',
          'aria-label': `${m.name}: ${m.failures} failures, ADD-S ${fmt(m.adds, 1)}` }, svg);
        svgEl('circle', { cx, cy, r: 16, class: 'hit' }, g);
        svgEl('circle', { cx, cy, r: ours ? 6.5 : 5.5, class: 'dot' }, g);
        const right = cx < mg.l + pw - (W < 400 ? 14 + 7 * m.name.length : 90) && !LEFT[k];
        const below = !right && cx < 97;
        svgEl('text', { x: below ? cx : cx + (right ? 11 : -11), y: cy + (below ? 20 : 4), 'text-anchor': below ? 'middle' : right ? 'start' : 'end',
          class: `lbl${ours ? ' ours' : ''}` }, g).textContent = m.name;
        const show = () => tip.show(`<b>${m.name}</b> <small>${m.sensors}</small><table>` +
          [['Failures', m.failures, 0], ['ADD-S', m.adds, 1], ['ADD', m.add, 1], ['ADD-S with resets', m.adds_reset, 1], ['ADD with resets', m.add_reset, 1]]
            .map(([a, v, d]) => `<tr><td>${a}</td><td class="n">${fmt(v, d)}</td></tr>`).join('') + '</table>', cx, cy);
        g.addEventListener('mouseenter', show); g.addEventListener('focus', show);
        g.addEventListener('mouseleave', tip.hide); g.addEventListener('blur', tip.hide);
      });
      box.insertBefore(svg, box.firstChild);
    }
    draw();
    onResize(draw);
  })();

  (function pipeline() {
    const view = document.getElementById('pipe-view'), img = document.getElementById('pipe-img');
    const canvas = document.getElementById('pipe-canvas'), spot = document.getElementById('pipe-spot');
    const all = document.querySelector('#pipeline .step-all');
    if (!view || !img || !all || !canvas || !spot) return;
    const IW = +img.getAttribute('width'), IH = +img.getAttribute('height');
    const steps = [all, ...document.querySelectorAll('#method .step-card')];
    let cur = all;
    function zoom(el) {
      cur = el;
      steps.forEach(x => { x.classList.toggle('on', x === el); x.setAttribute('aria-pressed', String(x === el)); });
      const b = (el.dataset.box || '').split(',').map(Number);
      view.classList.toggle('zoomed', b.length === 4);
      if (b.length !== 4) { canvas.style.transform = ''; spot.hidden = true; return; }
      const [x, y, w, h] = b;
      const pc = v => `${(100 * v).toFixed(3)}%`;
      Object.assign(spot.style, { left: pc(x / IW), top: pc(y / IH), width: pc(w / IW), height: pc(h / IH) });
      spot.hidden = false;
      const s = Math.min(IW / w, IH / h) * 0.96;
      if (s < 1.15) { canvas.style.transform = ''; return; }
      const clamp = t => Math.max(0, Math.min(1 - 1 / s, t));
      const tx = clamp((x + w / 2) / IW - 0.5 / s), ty = clamp((y + h / 2) / IH - 0.5 / s);
      canvas.style.transform = `scale(${s.toFixed(4)}) translate(${(-100 * tx).toFixed(3)}%, ${(-100 * ty).toFixed(3)}%)`;
    }
    steps.forEach(el => {
      el.addEventListener('click', () => zoom(el === cur && el !== all ? all : el));
      el.addEventListener('keydown', e => {
        if (el.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); }
      });
    });
    view.addEventListener('click', () => { if (cur !== all) zoom(all); });
  })();

  const copy = document.querySelector('.copy');
  const code = document.getElementById('bibtex-code');
  if (copy && code) {
    copy.addEventListener('click', async () => {
      const text = code.textContent;
      try {
        await navigator.clipboard.writeText(text);
      } catch (_) {
        const r = document.createRange(); r.selectNodeContents(code);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        document.execCommand && document.execCommand('copy');
      }
      copy.textContent = 'Copied'; copy.classList.add('done');
      setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done'); }, 1600);
    });
  }

  const toy = document.getElementById('toy-events');
  if (toy) {
    const G = 48, RD = 21, RHO = 13, R = 3.6, C = 0.8, EXPO = 10, PERIOD = 1000 / 30, STEP = 0.25, WIN = 180;
    const SLOW = 80;
    const SPEEDS = { stop: 0, slow: 4, fast: 25 };
    const POS = 'rgb(215,48,39)', NEG = 'rgb(49,110,220)';
    const cvs = toy.querySelector('[data-toy="spacetime"]'), ctx = cvs.getContext('2d');
    const CW = cvs.width, S = 140, KX = 0.85, KY = 0.2;
    const TL = 268, TR = CW - 140;
    const ROWS = [{ y: 34, label: 'RGB camera' }, { y: 300, label: 'Event camera' }];
    const bgv = (x, y) => ((x + 0.5 - G / 2) ** 2 + (y + 0.5 - G / 2) ** 2 < RD * RD ? 0.92 : 0.55);
    const bgimg = new Float32Array(G * G);
    for (let i = 0; i < G * G; i++) bgimg[i] = bgv(i % G, (i / G) | 0);
    let omega = SPEEDS.fast * 2 * Math.PI / 1000, th = -Math.PI / 2, t = 0, playing = false, last = null;
    const dot = () => [G / 2 + RHO * Math.cos(th), G / 2 + RHO * Math.sin(th)];
    function bright(i, d) {
      const x = i % G, y = (i / G) | 0, b = bgimg[i];
      const cov = Math.min(1, Math.max(0, R + 0.5 - Math.hypot(x + 0.5 - d[0], y + 0.5 - d[1])));
      return b - cov * (b - 0.08);
    }
    const ref = new Float32Array(G * G), acc = new Float32Array(G * G);
    let accN = 0, events = [], frames = [];
    { const d = dot(); for (let i = 0; i < G * G; i++) ref[i] = Math.log(bright(i, d)); }
    function frameImage(vals) {
      const c = document.createElement('canvas'); c.width = c.height = G;
      const g = c.getContext('2d'), im = g.createImageData(G, G);
      for (let i = 0; i < G * G; i++) { const v = Math.round(255 * vals[i]); im.data.set([v, v, v, 255], 4 * i); }
      g.putImageData(im, 0, 0);
      return c;
    }
    function advance(dt) {
      const end = t + dt;
      while (t < end) {
        const d0 = dot();
        th += omega * STEP; t += STEP;
        const d1 = dot();
        const x0 = Math.max(0, Math.floor(Math.min(d0[0], d1[0]) - R - 2)), x1 = Math.min(G - 1, Math.ceil(Math.max(d0[0], d1[0]) + R + 2));
        const y0 = Math.max(0, Math.floor(Math.min(d0[1], d1[1]) - R - 2)), y1 = Math.min(G - 1, Math.ceil(Math.max(d0[1], d1[1]) + R + 2));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const i = x + y * G, L = Math.log(bright(i, d1));
          while (L - ref[i] >= C) { ref[i] += C; events.push({ x, y, t, p: 1 }); }
          while (ref[i] - L >= C) { ref[i] -= C; events.push({ x, y, t, p: -1 }); }
        }
        const ph = t % PERIOD;
        if (ph > 0 && ph <= EXPO + 1e-9) {
          for (let i = 0; i < G * G; i++) acc[i] += bright(i, d1);
          accN++;
          if (ph + STEP > EXPO + 1e-9) {
            for (let i = 0; i < G * G; i++) acc[i] /= accN;
            frames.push({ t: t - ph, img: frameImage(acc) });
            acc.fill(0); accN = 0;
          }
        }
      }
      const old = t - WIN - 50;
      if (events.length && events[0].t < old) events = events.filter(e => e.t >= old);
      if (frames.length && frames[0].t < old) frames = frames.filter(f => f.t >= old);
    }
    const X = tt => TL + (tt - (t - WIN)) / WIN * (TR - TL);
    const corner = (row, xx, u, v) => [xx + KX * u, row.y + KY * S + v - KY * u];
    function plane(row, xx, dash) {
      const p = [[0, 0], [S, 0], [S, S], [0, S]].map(([u, v]) => corner(row, xx, u, v));
      ctx.beginPath(); p.forEach(([a, b], j) => j ? ctx.lineTo(a, b) : ctx.moveTo(a, b)); ctx.closePath();
      ctx.setLineDash(dash ? [5, 4] : []); ctx.stroke(); ctx.setLineDash([]);
    }
    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, CW, cvs.height);
      const k = Math.min(1.8, Math.max(1, 560 / (cvs.clientWidth || CW)));
      const LABEL = `600 ${Math.round(17 * k)}px system-ui, sans-serif`;
      ctx.font = LABEL; ctx.textBaseline = 'alphabetic';
      const cx = 118, cy = 290, rad = 92, d = dot();
      ctx.fillStyle = '#52514e'; ctx.textAlign = 'center'; ctx.fillText('The scene', cx, cy - rad - 22); ctx.textAlign = 'start';
      ctx.fillStyle = '#8c8b86'; ctx.beginPath(); ctx.arc(cx, cy, rad * 1.18, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#ebebeb'; ctx.beginPath(); ctx.arc(cx, cy, rad, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#141414'; ctx.beginPath();
      ctx.arc(cx + (d[0] - G / 2) / RD * rad, cy + (d[1] - G / 2) / RD * rad, R / RD * rad, 0, 2 * Math.PI); ctx.fill();
      ctx.fillStyle = '#c9c8c2'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 2 * Math.PI); ctx.fill();
      ROWS.forEach((row, r) => {
        ctx.fillStyle = '#23221f'; ctx.font = LABEL;
        ctx.fillText(row.label, TL, row.y - 10);
        const ya = row.y + KY * S + S + 22;
        ctx.strokeStyle = '#898781'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(TL, ya); ctx.lineTo(TR + 40, ya); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(TR + 40, ya); ctx.lineTo(TR + 32, ya - 5); ctx.lineTo(TR + 32, ya + 5); ctx.closePath(); ctx.fillStyle = '#898781'; ctx.fill();
        const fs = Math.round(15 * k);
        ctx.font = `${fs}px system-ui, sans-serif`; ctx.fillText('time', TR + 4, ya + 5 + fs);
        ctx.strokeStyle = '#c9c8c2'; ctx.lineWidth = 1;
        if (r === 0) {
          for (const f of frames) {
            const xx = X(f.t); if (xx < TL - 5) continue;
            ctx.setTransform(KX * S / G, -KY * S / G, 0, S / G, xx, row.y + KY * S);
            ctx.imageSmoothingEnabled = false; ctx.globalAlpha = 0.92; ctx.drawImage(f.img, 0, 0); ctx.globalAlpha = 1;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.strokeStyle = '#52514e'; plane(row, xx, false);
          }
        } else {
          for (const [col, sg] of [[POS, 1], [NEG, -1]]) {
            ctx.fillStyle = col; ctx.beginPath();
            for (const e of events) if (e.p === sg) {
              const xx = X(e.t); if (xx < TL) continue;
              const [a, b] = corner(row, xx, (e.x + 0.5) / G * S, (e.y + 0.5) / G * S);
              ctx.rect(a - 1.2, b - 1.2, 2.4, 2.4);
            }
            ctx.fill();
          }
        }
        ctx.strokeStyle = '#898781'; ctx.lineWidth = 1; plane(row, TR, true);
      });
    }
    const CYCLE = [['slow', 5], ['fast', 5], ['stop', 3]];
    let cycling = true, ci = 0, inMode = 0;
    function setSpeed(k) {
      omega = SPEEDS[k] * 2 * Math.PI / 1000;
      toy.querySelectorAll('[data-speed]').forEach(o => {
        const on = cycling ? o.dataset.speed === 'cycle' : o.dataset.speed === k;
        o.classList.toggle('on', on); o.setAttribute('aria-pressed', String(on));
        if (o.dataset.speed !== 'cycle') o.classList.toggle('cyc', cycling && o.dataset.speed === k);
      });
    }
    function loop(now) {
      if (!playing) { last = null; return; }
      if (last !== null && cycling) {
        inMode += (now - last) / 1000;
        if (inMode >= CYCLE[ci][1]) { inMode = 0; ci = (ci + 1) % CYCLE.length; setSpeed(CYCLE[ci][0]); }
      }
      if (last !== null) advance(Math.min(40, (now - last) / 1000 * SLOW));
      last = now; draw();
      requestAnimationFrame(loop);
    }
    const playBtn = toy.querySelector('[data-toy-act="play"]');
    function setPlaying(v) {
      playing = v; playBtn.textContent = v ? 'Pause' : 'Play'; playBtn.setAttribute('aria-pressed', String(!v));
      if (v) requestAnimationFrame(loop);
    }
    playBtn.addEventListener('click', () => setPlaying(!playing));
    toy.querySelectorAll('[data-speed]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.speed === 'cycle') { cycling = true; ci = 0; inMode = 0; setSpeed(CYCLE[0][0]); }
      else { cycling = false; setSpeed(b.dataset.speed); }
      if (!playing) draw();
    }));
    setSpeed(CYCLE[0][0]);
    advance(WIN); draw();
    onResize(() => { if (!playing) draw(); });
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if ('IntersectionObserver' in window) {
      let wanted = !still;
      new IntersectionObserver(es => es.forEach(en => {
        if (en.isIntersecting && wanted && !playing) setPlaying(true);
        else if (!en.isIntersecting && playing) { wanted = true; setPlaying(false); }
      })).observe(toy);
      playBtn.addEventListener('click', () => { wanted = playing; });
    } else if (!still) setPlaying(true);
  }
})();
