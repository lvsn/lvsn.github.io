/* HoliLight project page: Radiance .hdr loading, a 360-degree HDR viewer with live light probes, and the EV
 * sliders' GPU drawing.
 * Display transform = the paper's: scale by 2^EV, gamma 1/2.2. Where the browser has an HDR canvas (WebGPU with
 * extended tone mapping) values above SDR white stay above it, so HDR screens show highlights brighter than white at
 * any EV; elsewhere (WebGL2, 2D canvas) they clip to [0, 1].
 * Env-map convention: centre column = the input camera's forward direction, azimuth grows to the right. */
(function () {
  'use strict';

  /* ---------------- WebGPU device with an HDR canvas ---------------- */
  // Resolves to a GPUDevice when canvases can be configured as rgba16float with extended tone mapping (values are
  // extended sRGB: 1.0 = SDR white, more is brighter on HDR screens), otherwise to null: callers keep their SDR path.
  let gpuP = null;
  const CANVAS = { format: 'rgba16float', toneMapping: { mode: 'extended' }, alphaMode: 'premultiplied' };
  function gpu() {
    if (!gpuP) gpuP = (async () => {
      if (!navigator.gpu) return null;
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      const probe = document.createElement('canvas').getContext('webgpu');
      probe.configure({ device, ...CANVAS });
      const cfg = probe.getConfiguration && probe.getConfiguration();
      probe.unconfigure();
      if (!cfg || !cfg.toneMapping || cfg.toneMapping.mode !== 'extended') { device.destroy(); return null; }
      device.lost.then(() => { gpuP = null; });
      return device;
    })().catch(() => null);
    return gpuP;
  }
  // linear (1 = SDR white) -> canvas value: gamma 1/2.2 up to white, as the paper (and the EV-0 images); above it the
  // extended sRGB curve, which the browser inverts exactly, so a value of 4 is shown 4x as bright as white.
  const ENC = `
  fn enc(x: vec3f) -> vec3f {
    let y = max(x, vec3f(1e-9));   // pow(0, y) is undefined in WGSL
    return select(pow(min(y, vec3f(1.)), vec3f(1. / 2.2)), 1.055 * pow(y, vec3f(1. / 2.4)) - .055, y > vec3f(1.));
  }`;

  /* ---------------- EV images (main.js exposure) on the GPU ---------------- */
  // Same maths as main.js's 2D path: radiance from the EV-0 image where it is not clipped, from the highlight layer
  // (log2 radiance in [lo, hi]) where it is, x 2^EV, then enc(). Straight alpha in, premultiplied out.
  const EV_WGSL = ENC + `
  @group(0) @binding(0) var base: texture_2d<f32>;
  @group(0) @binding(1) var hl: texture_2d<f32>;
  @group(0) @binding(2) var<uniform> u: vec4f;   // 2^EV, 1 if hl is a highlight layer, lo, hi
  @vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let p = array(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
    return vec4f(p[i], 0., 1.);
  }
  @fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let xy = vec2i(pos.xy);
    let b = textureLoad(base, xy, 0);
    var lin = pow(max(b.rgb, vec3f(1e-9)), vec3f(2.2));
    if (u.y > .5) {
      let t = clamp((max(b.r, max(b.g, b.b)) * 255. - 228.) / 22., 0., 1.);
      lin = mix(lin, exp2(u.z + textureLoad(hl, xy, 0).rgb * (u.w - u.z)), t * t * (3. - 2. * t));
    }
    return vec4f(enc(lin * u.x) * b.a, b.a);
  }`;
  const ev = { device: null, pipe: null, dummy: null, tex: new Map() };
  let evP = null;
  // Promise<boolean>: EV images can be drawn on an HDR canvas. The pipeline is compiled before any canvas gets a
  // WebGPU context, so on failure callers can still use a 2D canvas.
  function evReady() {
    if (!evP) evP = gpu().then(async device => {
      if (!device) return false;
      const module = device.createShaderModule({ code: EV_WGSL });
      ev.pipe = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'vs' },
        fragment: { module, entryPoint: 'fs', targets: [{ format: CANVAS.format }] } });
      ev.dummy = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
      ev.tex = new Map(); ev.device = device;
      device.lost.then(() => { evP = null; });
      return true;
    }).catch(err => { console.warn('WebGPU EV:', err); return false; });
    return evP;
  }
  function evTexture(url) {   // url -> Promise<GPUTexture> (the file's 8-bit pixels as stored), small LRU
    const m = ev.tex, device = ev.device;
    if (m.has(url)) { const v = m.get(url); m.delete(url); m.set(url, v); return v; }
    const v = fetch(url).then(r => { if (!r.ok) throw new Error(url + ': ' + r.status); return r.blob(); })
      .then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(bm => {
        const t = device.createTexture({ size: [bm.width, bm.height], format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
        device.queue.copyExternalImageToTexture({ source: bm }, { texture: t }, [bm.width, bm.height]);
        bm.close();
        return t;
      });
    v.catch(() => m.delete(url));
    m.set(url, v);
    if (m.size > 64) { const [k, old] = m.entries().next().value; m.delete(k); old.then(t => t.destroy(), () => {}); }
    return v;
  }
  // Draw image src (with highlight layer hlSrc, or null for an LDR image) at EV e into canvas c, at the image's
  // resolution. live(): false once the draw is stale (skipped). Resolves to true when drawn.
  async function evDraw(c, src, hlSrc, e, live = () => true, range = [-3, 11]) {
    if (!await evReady()) return false;
    const device = ev.device;
    const [b, h] = await Promise.all([evTexture(src), hlSrc ? evTexture(hlSrc) : null]);
    if (!live() || ev.device !== device) return false;
    if (c.width !== b.width || c.height !== b.height) { c.width = b.width; c.height = b.height; }
    const g = c._gpu || (c._gpu = { ctx: c.getContext('webgpu') });
    if (g.device !== device) {
      g.ctx.configure({ device, ...CANVAS });
      g.ub = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      g.device = device;
    }
    device.queue.writeBuffer(g.ub, 0, new Float32Array([Math.pow(2, e), h ? 1 : 0, range[0], range[1]]));
    const bind = device.createBindGroup({ layout: ev.pipe.getBindGroupLayout(0), entries: [
      { binding: 0, resource: b.createView() }, { binding: 1, resource: (h || ev.dummy).createView() },
      { binding: 2, resource: { buffer: g.ub } }] });
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({ colorAttachments: [{ view: g.ctx.getCurrentTexture().createView(),
      loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    pass.setPipeline(ev.pipe); pass.setBindGroup(0, bind); pass.draw(3); pass.end();
    device.queue.submit([enc.finish()]);
    return true;
  }

  /* ---------------- Radiance RGBE (.hdr) parser: flat and new-style RLE scanlines ---------------- */
  function parseHDR(buffer) {
    const b = new Uint8Array(buffer);
    let p = 0;
    const line = () => {
      let s = '';
      while (p < b.length) { const c = b[p++]; if (c === 10) break; s += String.fromCharCode(c); }
      return s;
    };
    if (!line().startsWith('#?')) throw new Error('not a Radiance HDR file');
    for (let l = line(); l !== ''; l = line()) if (p >= b.length) throw new Error('truncated HDR header');
    const m = line().match(/-Y\s+(\d+)\s+\+X\s+(\d+)/);
    if (!m) throw new Error('unsupported HDR orientation');
    const h = +m[1], w = +m[2], rgbe = new Uint8Array(w * h * 4), scan = new Uint8Array(w * 4);
    for (let y = 0; y < h; y++) {
      if (w < 8 || w > 0x7fff || b[p] !== 2 || b[p + 1] !== 2 || (b[p + 2] & 0x80)) {
        rgbe.set(b.subarray(p, p + w * 4), y * w * 4); p += w * 4; continue;
      }
      if (((b[p + 2] << 8) | b[p + 3]) !== w) throw new Error('bad HDR scanline');
      p += 4;
      for (let c = 0; c < 4; c++) {
        let x = 0;
        while (x < w) {
          let n = b[p++];
          if (n > 128) { n -= 128; const v = b[p++]; while (n--) scan[(x++) * 4 + c] = v; }
          else while (n--) scan[(x++) * 4 + c] = b[p++];
        }
      }
      rgbe.set(scan, y * w * 4);
    }
    const f = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; i < rgbe.length; i += 4, j += 3) {
      const e = rgbe[i + 3];
      if (!e) continue;
      const s = Math.pow(2, e - 136);
      f[j] = rgbe[i] * s; f[j + 1] = rgbe[i + 1] * s; f[j + 2] = rgbe[i + 2] * s;
    }
    return { width: w, height: h, data: f };
  }

  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  function toHalf(v) {
    f32[0] = Math.min(v, 65000);
    const x = u32[0], sign = (x >>> 16) & 0x8000;
    let e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
    if (e <= 0) { if (e < -10) return sign; m = (m | 0x800000) >> (1 - e); return sign | (m >> 13); }
    if (e >= 31) return sign | 0x7bff;
    return sign | (e << 10) | (m >> 13);
  }

  /* Order-2 SH projection of the radiance (for diffuse irradiance), weighted by pixel solid angle. */
  function shCoeffs(img) {
    const { width: w, height: h, data } = img, c = new Float32Array(27), st = Math.max(1, Math.floor(w / 256));
    for (let y = 0; y < h; y += st) {
      const el = (0.5 - (y + 0.5) / h) * Math.PI, ce = Math.cos(el), se = Math.sin(el);
      const dw = (2 * Math.PI / w) * (Math.PI / h) * ce * st * st;
      for (let x = 0; x < w; x += st) {
        const az = ((x + 0.5) / w - 0.5) * 2 * Math.PI, dx = ce * Math.sin(az), dy = se, dz = ce * Math.cos(az);
        const Y = [0.282095, 0.488603 * dy, 0.488603 * dz, 0.488603 * dx, 1.092548 * dx * dy, 1.092548 * dy * dz,
          0.315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, 0.546274 * (dx * dx - dy * dy)];
        const k = (y * w + x) * 3, r = data[k] * dw, g = data[k + 1] * dw, bl = data[k + 2] * dw;
        for (let i = 0; i < 9; i++) { c[i * 3] += Y[i] * r; c[i * 3 + 1] += Y[i] * g; c[i * 3 + 2] += Y[i] * bl; }
      }
    }
    const band = [Math.PI, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398];
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) c[i * 3 + k] *= band[i] * 0.8 / Math.PI;   // albedo 0.8
    return c;
  }

  const cache = new Map();
  function loadHDR(url) {
    if (!cache.has(url)) {
      cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(url + ': ' + r.status); return r.arrayBuffer(); })
        .then(buf => { const img = parseHDR(buf); img.sh = shCoeffs(img); return img; })
        .catch(e => { cache.delete(url); throw e; }));
    }
    return cache.get(url);
  }

  /* ---------------- 360 viewer: WebGL2 shaders (SDR) ---------------- */
  const VS = `#version 300 es
  const vec2 P[3] = vec2[3](vec2(-1.,-1.), vec2(3.,-1.), vec2(-1.,3.));
  out vec2 q; void main(){ q = P[gl_VertexID]; gl_Position = vec4(q, 0., 1.); }`;
  const COMMON = `#version 300 es
  precision highp float;
  uniform sampler2D env; uniform float ev; in vec2 q; out vec4 o;
  const float PI = 3.14159265359;
  vec3 envAt(vec3 d){ float az = atan(d.x, d.z), el = asin(clamp(d.y, -1., 1.));
    return textureLod(env, vec2(.5 + az / (2. * PI), .5 - el / PI), 0.).rgb; }
  vec3 tone(vec3 c){ return pow(clamp(c * exp2(ev), 0., 1.), vec3(1. / 2.2)); }
  mat3 cam(float yaw, float pitch){ float cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
    return mat3(cy, 0., -sy,  0., 1., 0.,  sy, 0., cy) * mat3(1., 0., 0.,  0., cp, -sp,  0., sp, cp); }`;
  const FS_VIEW = COMMON + `
  uniform float yaw, pitch, tanHalf, aspect; uniform int pano; uniform vec4 frame;
  void main(){
    vec3 c;
    if (pano == 1) {
      vec2 uv = q * .5 + .5;
      float az = (uv.x - .5) * 2. * PI, el = (uv.y - .5) * PI;
      c = tone(envAt(vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az))));
      // dashed outline of the input camera's field of view (frame.xy = tan of the half extents)
      vec3 d = vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az));
      if (frame.x > 0. && d.z > .05) {
        vec2 t = d.xy / d.z;
        float e = max(abs(t.x) / frame.x, abs(t.y) / frame.y);
        float on = 1. - smoothstep(.6, 1.6, abs(e - 1.) / max(fwidth(e), 1e-5));
        float dash = step(.45, fract((abs(t.x) / frame.x > abs(t.y) / frame.y ? t.y / frame.y : t.x / frame.x) * 6.));
        c = mix(c, vec3(1.), .9 * on * dash);
      }
    } else {
      vec3 d = normalize(cam(yaw, pitch) * vec3(q.x * tanHalf * aspect, q.y * tanHalf, 1.));
      c = tone(envAt(d));
    }
    o = vec4(c, 1.);
  }`;
  const FS_PROBE = COMMON + `
  uniform vec3 sh[9]; uniform float yaw; uniform vec2 res;
  vec3 irr(vec3 n){ float x = n.x, y = n.y, z = n.z;
    return sh[0]*.282095 + sh[1]*.488603*y + sh[2]*.488603*z + sh[3]*.488603*x + sh[4]*1.092548*x*y + sh[5]*1.092548*y*z
         + sh[6]*.315392*(3.*z*z - 1.) + sh[7]*1.092548*x*z + sh[8]*.546274*(x*x - y*y); }
  // one sample of the two spheres (diffuse left, chrome right) at viewport point p: display colour + coverage
  vec4 shade(vec2 p, mat3 R, vec3 v){
    float side = p.x < 0. ? 0. : 1.;
    vec2 s = vec2(p.x - (side < .5 ? -1. : 1.), p.y) / .9;
    float r2 = dot(s, s);
    if (r2 > 1.) return vec4(0.);
    vec3 n = R * vec3(s, -sqrt(1. - r2));
    vec3 c = side < .5 ? max(irr(n), vec3(0.)) : envAt(reflect(v, n)) * .9;
    return vec4(tone(c), 1.);
  }
  void main(){
    vec2 p = q * vec2(res.x / res.y, 1.);           // two unit spheres side by side in a 2:1 viewport
    float px = 2. / res.y;                          // one pixel in p units
    mat3 R = cam(yaw, 0.);
    vec3 v = R * vec3(0., 0., 1.);
    // 4x4 supersampling: smooth silhouettes and a clean chrome rim (no screen-space derivatives, which are undefined
    // next to pixels outside the spheres)
    vec4 acc = vec4(0.);
    for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) acc += shade(p + (vec2(i, j) - 1.5) * .25 * px, R, v);
    o = acc / 16.;                                  // premultiplied: rgb already weighted by coverage
  }`;

  function compile(gl, fs) {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(prog, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(prog, name); }
    return { prog, u };
  }

  /* ---------------- 360 viewer: WebGPU shaders (HDR canvas), the same drawing as the GLSL above ---------------- */
  const WGSL_VIEWER = ENC + `
  struct U { ev: f32, yaw: f32, pitch: f32, tanHalf: f32, aspect: f32, pano: f32, res: vec2f, frame: vec4f,
             sh: array<vec4f, 9> }
  @group(0) @binding(0) var env: texture_2d<f32>;
  @group(0) @binding(1) var smp: sampler;
  @group(0) @binding(2) var<uniform> u: U;
  const PI = 3.14159265359;
  fn envAt(d: vec3f) -> vec3f {
    let az = atan2(d.x, d.z); let el = asin(clamp(d.y, -1., 1.));
    return textureSampleLevel(env, smp, vec2f(.5 + az / (2. * PI), .5 - el / PI), 0.).rgb;
  }
  fn tone(c: vec3f) -> vec3f { return enc(c * exp2(u.ev)); }
  fn cam(yaw: f32, pitch: f32) -> mat3x3f {
    let cy = cos(yaw); let sy = sin(yaw); let cp = cos(pitch); let sp = sin(pitch);
    return mat3x3f(cy, 0., -sy, 0., 1., 0., sy, 0., cy) * mat3x3f(1., 0., 0., 0., cp, -sp, 0., sp, cp);
  }
  struct VO { @builtin(position) pos: vec4f, @location(0) q: vec2f }
  @vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
    let p = array(vec2f(-1., -1.), vec2f(3., -1.), vec2f(-1., 3.));
    var o: VO; o.pos = vec4f(p[i], 0., 1.); o.q = p[i]; return o;
  }
  @fragment fn view(@location(0) q: vec2f) -> @location(0) vec4f {
    var c: vec3f;
    if (u.pano > .5) {
      let uv = q * .5 + .5;
      let az = (uv.x - .5) * 2. * PI; let el = (uv.y - .5) * PI;
      let d = vec3f(cos(el) * sin(az), sin(el), cos(el) * cos(az));
      c = tone(envAt(d));
      // dashed outline of the input camera's field of view (frame.xy = tan of the half extents); fwidth needs
      // uniform control flow, so it is taken before the per-pixel test
      let t = d.xy / max(d.z, 1e-4);
      let e = max(abs(t.x) / u.frame.x, abs(t.y) / u.frame.y);
      let fw = max(fwidth(e), 1e-5);
      if (u.frame.x > 0. && d.z > .05) {
        let on = 1. - smoothstep(.6, 1.6, abs(e - 1.) / fw);
        let dash = step(.45, fract(select(t.x / u.frame.x, t.y / u.frame.y, abs(t.x) / u.frame.x > abs(t.y) / u.frame.y) * 6.));
        c = mix(c, vec3f(1.), .9 * on * dash);
      }
    } else {
      c = tone(envAt(normalize(cam(u.yaw, u.pitch) * vec3f(q.x * u.tanHalf * u.aspect, q.y * u.tanHalf, 1.))));
    }
    return vec4f(c, 1.);
  }
  fn irr(n: vec3f) -> vec3f {
    let x = n.x; let y = n.y; let z = n.z;
    return u.sh[0].xyz * .282095 + u.sh[1].xyz * .488603 * y + u.sh[2].xyz * .488603 * z + u.sh[3].xyz * .488603 * x
      + u.sh[4].xyz * 1.092548 * x * y + u.sh[5].xyz * 1.092548 * y * z + u.sh[6].xyz * .315392 * (3. * z * z - 1.)
      + u.sh[7].xyz * 1.092548 * x * z + u.sh[8].xyz * .546274 * (x * x - y * y);
  }
  fn shade(p: vec2f, R: mat3x3f, v: vec3f) -> vec4f {
    let side = select(1., 0., p.x < 0.);
    let s = vec2f(p.x - select(1., -1., side < .5), p.y) / .9;
    let r2 = dot(s, s);
    if (r2 > 1.) { return vec4f(0.); }
    let n = R * vec3f(s, -sqrt(1. - r2));
    let c = select(envAt(reflect(v, n)) * .9, max(irr(n), vec3f(0.)), side < .5);
    return vec4f(tone(c), 1.);
  }
  @fragment fn probe(@location(0) q: vec2f) -> @location(0) vec4f {
    let p = q * vec2f(u.res.x / u.res.y, 1.);
    let px = 2. / u.res.y;
    let R = cam(u.yaw, 0.);
    let v = R * vec3f(0., 0., 1.);
    var acc = vec4f(0.);
    for (var i = 0; i < 4; i++) { for (var j = 0; j < 4; j++) {
      acc += shade(p + (vec2f(f32(i), f32(j)) - 1.5) * .25 * px, R, v);
    } }
    return acc / 16.;   // premultiplied
  }`;

  function halfRGBA(img) {
    const { width: w, height: h, data } = img, half = new Uint16Array(w * h * 4);
    for (let i = 0, j = 0; j < data.length; i += 4, j += 3) {
      half[i] = toHalf(data[j]); half[i + 1] = toHalf(data[j + 1]); half[i + 2] = toHalf(data[j + 2]); half[i + 3] = 0x3c00;
    }
    return half;
  }

  class Viewer {
    /* opts.probe: draw a diffuse and a chrome sphere lit by the map in the bottom-right corner (probeBox = CSS px box).
       device: a GPUDevice from gpu() to draw on an HDR canvas; without one, WebGL2 (SDR). */
    constructor(canvas, opts = {}, device = null, pipes = null) {
      this.canvas = canvas; this.device = device;
      if (device) this._initGPU(device, pipes); else this._initGL();
      this.yaw = 0; this.pitch = 0; this.fov = opts.fov || 80; this.ev = 0; this.pano = !!opts.pano;
      this.frame = opts.frame || null;          // [tanHalfX, tanHalfY] of the input camera, drawn on the panorama
      this.probe_on = opts.probe !== false;
      this.img = null; this.dirty = true;
      this._bind();
      const ro = new ResizeObserver(() => { this.dirty = true; });
      ro.observe(canvas);
      const loop = () => { if (this.dirty && this.visible !== false) this.draw(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    _initGL() {
      const gl = this.canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, alpha: true });
      if (!gl) throw new Error('WebGL2 unavailable');
      this.gl = gl;
      this.view = compile(gl, FS_VIEW);
      this.probe = compile(gl, FS_PROBE);
      this.tex = gl.createTexture();
    }
    _initGPU(device, g) {
      g.ctx = this.canvas.getContext('webgpu');
      g.ctx.configure({ device, ...CANVAS });
      this.g = g;
    }
    setImage(img) {
      const { width: w, height: h } = img, half = halfRGBA(img);
      if (this.device) {
        const d = this.device, g = this.g;
        if (g.tex) g.tex.destroy();
        g.tex = d.createTexture({ size: [w, h], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        d.queue.writeTexture({ texture: g.tex }, half, { bytesPerRow: w * 8 }, [w, h]);
        g.binds = g.ub.map(buffer => d.createBindGroup({ layout: g.layout, entries: [
          { binding: 0, resource: g.tex.createView() }, { binding: 1, resource: g.smp }, { binding: 2, resource: { buffer } }] }));
      } else {
        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, half);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      }
      this.img = img; this.dirty = true;
    }
    set(k, v) { this[k] = v; this.dirty = true; }
    _size(c) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      return [w, h];
    }
    _probeRect(w) {   // probe viewport in device px: [width, height, margin]
      const dpr = w / Math.max(1, this.canvas.clientWidth), pw = Math.round(Math.min(w * .34, 300 * dpr)), ph = Math.round(pw / 2);
      const m = Math.round(14 * dpr);
      this.probeBox = { w: pw / dpr, h: ph / dpr, m: m / dpr };
      return [pw, ph, m];
    }
    draw() {
      this.dirty = false;
      if (!this.img) return;
      const [w, h] = this._size(this.canvas);
      if (!w || !h) return;
      if (this.device) this._drawGPU(w, h); else this._drawGL(w, h);
    }
    _drawGPU(w, h) {
      const d = this.device, g = this.g, f = this.frame;
      const U = (yaw, res) => { const a = new Float32Array(48);
        a.set([this.ev, yaw, this.pitch, Math.tan(this.fov * Math.PI / 360), w / h, this.pano ? 1 : 0, res[0], res[1],
          f ? f[0] : 0, f ? f[1] : 0, 0, 0]);
        for (let i = 0; i < 9; i++) a.set(this.img.sh.subarray(i * 3, i * 3 + 3), 12 + i * 4);
        return a; };
      d.queue.writeBuffer(g.ub[0], 0, U(this.yaw, [w, h]));
      const enc = d.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: g.ctx.getCurrentTexture().createView(),
        loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }] });
      pass.setPipeline(g.view); pass.setBindGroup(0, g.binds[0]); pass.draw(3);
      if (this.probe_on) {
        const [pw, ph, m] = this._probeRect(w);
        d.queue.writeBuffer(g.ub[1], 0, U(this.pano ? 0 : this.yaw, [pw, ph]));
        pass.setViewport(w - pw - m, h - ph - m, pw, ph, 0, 1);
        pass.setPipeline(g.probe); pass.setBindGroup(0, g.binds[1]); pass.draw(3);
      }
      pass.end();
      d.queue.submit([enc.finish()]);
    }
    _drawGL(w, h) {
      const gl = this.gl;
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      const { prog, u } = this.view;
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(u.env, 0);
      gl.uniform1f(u.ev, this.ev); gl.uniform1f(u.yaw, this.yaw); gl.uniform1f(u.pitch, this.pitch);
      gl.uniform1f(u.tanHalf, Math.tan(this.fov * Math.PI / 360)); gl.uniform1f(u.aspect, w / h);
      gl.uniform1i(u.pano, this.pano ? 1 : 0);
      gl.uniform4f(u.frame, this.frame ? this.frame[0] : 0, this.frame ? this.frame[1] : 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (this.probe_on) {
        const [pw, ph, m] = this._probeRect(w);
        gl.viewport(w - pw - m, m, pw, ph);
        gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const { prog: pp, u: pu } = this.probe;
        gl.useProgram(pp);
        gl.uniform1i(pu.env, 0); gl.uniform1f(pu.ev, this.ev); gl.uniform1f(pu.yaw, this.pano ? 0 : this.yaw);
        gl.uniform2f(pu.res, pw, ph); gl.uniform3fv(pu.sh, this.img.sh);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.BLEND);
      }
    }
    _bind() {
      const c = this.canvas;
      let drag = null;
      c.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch }; try { c.setPointerCapture(e.pointerId); } catch (_) {} c.classList.add('grabbing'); });
      c.addEventListener('pointermove', e => {
        if (!drag) return;
        const k = (this.pano ? 2 * Math.PI / c.clientWidth : (this.fov * Math.PI / 180) / c.clientHeight);
        this.yaw = drag.yaw - (e.clientX - drag.x) * k;
        if (!this.pano) this.pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + (e.clientY - drag.y) * k));
        this.dirty = true; if (this.onview) this.onview();
      });
      const up = () => { drag = null; c.classList.remove('grabbing'); };
      c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      c.addEventListener('wheel', e => {
        if (this.pano) return;
        e.preventDefault();
        this.fov = Math.max(35, Math.min(120, this.fov * Math.exp(e.deltaY * 0.001)));
        this.dirty = true;
      }, { passive: false });
    }
  }

  // The WebGPU viewer's pipelines, compiled before the canvas gets a context (rejects on a shader error).
  async function viewerPipes(device) {
    const module = device.createShaderModule({ code: WGSL_VIEWER });
    const layout = device.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
    const over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
    const pipe = (entryPoint, blend) => device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint, targets: [{ format: CANVAS.format, blend }] } });
    const [view, probe] = await Promise.all([pipe('view'), pipe('probe', { color: over, alpha: over })]);
    return { layout, view, probe, tex: null, binds: null,
      smp: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge' }),
      ub: [0, 1].map(() => device.createBuffer({ size: 192, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })) };
  }
  // A viewer on an HDR canvas where the browser has one, else WebGL2; rejects when neither works.
  async function createViewer(canvas, opts) {
    const device = await gpu();
    if (device) {
      try { return new Viewer(canvas, opts, device, await viewerPipes(device)); } catch (err) { console.warn('WebGPU viewer:', err); }
    }
    return new Viewer(canvas, opts);
  }

  window.HoliHDR = { parseHDR, loadHDR, Viewer, createViewer, gpu, evReady, evDraw };
})();
