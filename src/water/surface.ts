/**
 * A water surface over a picture, in WebGL2.
 *
 * The surface is a height field simulated on the GPU (two float textures, ping-ponged):
 * each cell is pulled toward the average of its neighbours, which makes waves that
 * spread, reflect off the edges and interfere. The picture underneath (a video, or a
 * built-in backdrop) is drawn through it: the slope of the water bends where each pixel
 * is read from (refraction) and adds a highlight where the surface faces the light.
 */

export interface Drop { x: number; y: number; radius: number; strength: number }

const MAX_DROPS = 8;
const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

/* state texture: r = height, g = velocity */
const SIM = `#version 300 es
precision highp float;
uniform sampler2D S; uniform vec2 px; uniform float damping, aspect;
uniform vec4 drops[${MAX_DROPS}]; uniform int nDrops;
in vec2 uv; out vec4 o;
void main(){
  vec2 s = texture(S, uv).rg;
  // nine-point average: keeps the rings round instead of square
  float avg = (texture(S, uv + vec2(px.x, 0.)).r + texture(S, uv - vec2(px.x, 0.)).r
             + texture(S, uv + vec2(0., px.y)).r + texture(S, uv - vec2(0., px.y)).r) * .2
            + (texture(S, uv + px).r + texture(S, uv - px).r
             + texture(S, uv + vec2(px.x, -px.y)).r + texture(S, uv + vec2(-px.x, px.y)).r) * .05;
  float v = (s.g + (avg - s.r) * 1.) * damping;
  float h = s.r + v;
  for (int i = 0; i < ${MAX_DROPS}; i++) {
    if (i >= nDrops) break;
    vec2 d = (uv - drops[i].xy) * vec2(aspect, 1.);
    float k = max(0., 1. - length(d) / drops[i].z);
    h -= drops[i].w * (.5 - cos(k * 3.14159265) * .5);   // push the surface down, like a falling drop
  }
  o = vec4(h, v, 0., 1.);
}`;

const DRAW = `#version 300 es
precision highp float;
uniform sampler2D S, V; uniform vec2 px, cover; uniform float refraction, mirror, hasVideo, time, aspect;
in vec2 uv; out vec4 o;
vec3 backdrop(vec2 q){            // shown until the camera is on: soft tiles, so ripples are visible
  vec2 g = q * vec2(aspect, 1.) * 9.;
  vec2 f = abs(fract(g) - .5);
  float line = smoothstep(.47, .5, max(f.x, f.y));
  vec3 a = mix(vec3(.10, .32, .40), vec3(.16, .45, .52), q.y);
  return mix(a, vec3(.78, .90, .92), line * .55);
}
vec3 scene(vec2 q){
  if (hasVideo < .5) return backdrop(q);
  vec2 c = (q - .5) * cover + .5;
  c.x = mix(c.x, 1. - c.x, mirror);
  return texture(V, vec2(c.x, 1. - c.y)).rgb;
}
void main(){
  float hl = texture(S, uv - vec2(px.x, 0.)).r, hr = texture(S, uv + vec2(px.x, 0.)).r;
  float hd = texture(S, uv - vec2(0., px.y)).r, hu = texture(S, uv + vec2(0., px.y)).r;
  vec2 slope = vec2(hr - hl, hu - hd);
  vec2 bend = slope * refraction * 2.2;
  // each colour bends a little differently, as in real water
  vec3 col = vec3(scene(uv + bend * 1.08).r, scene(uv + bend).g, scene(uv + bend * .92).b);
  vec3 n = normalize(vec3(-slope * 120., 1.));
  vec3 L = normalize(vec3(-.25, .35, 1.));
  float spec = max(0., pow(max(dot(n, L), 0.), 40.) - pow(L.z, 40.));
  float h = texture(S, uv).r;
  col *= 1. + clamp(h * 2.5, -.14, .14);          // crests catch light, troughs darken
  col = mix(col, vec3(.86, .95, 1.), .02);       // the faintest water tint
  col += spec * .5;
  o = vec4(col, 1.);
}`;

export class WaterSurface {
  /** 0.97 (ripples die fast) … 0.997 (they travel far) */
  damping = 0.985;
  /** how strongly the surface bends the picture */
  refraction = 1.4;
  mirror = false;
  private gl: WebGL2RenderingContext;
  private sim: WebGLProgram; private draw: WebGLProgram;
  private tex: WebGLTexture[] = []; private fbo: WebGLFramebuffer[] = [];
  private videoTex: WebGLTexture;
  private cur = 0; private sw = 2; private sh = 2;
  private source: HTMLVideoElement | null = null;
  private dropBuf = new Float32Array(MAX_DROPS * 4);
  private queue: Drop[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
    if (!gl) throw new Error('WebGL2 is unavailable');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('float render targets are unavailable');
    this.gl = gl;
    this.sim = this.program(SIM); this.draw = this.program(DRAW);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    for (const pr of [this.sim, this.draw]) { const a = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); }
    this.videoTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 60, 70, 255]));
  }

  private program(fs: string) {
    const gl = this.gl, sh = (t: number, s: string) => {
      const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader failed');
      return o;
    };
    const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed');
    return p;
  }

  setSource(video: HTMLVideoElement | null) { this.source = video; }

  resize(cssW: number, cssH: number, dpr: number) {
    const gl = this.gl;
    this.canvas.width = Math.floor(cssW * dpr); this.canvas.height = Math.floor(cssH * dpr);
    // the simulation grid: about 256 cells on the short side, same shape as the window
    const short = 256, sw = Math.round(cssW >= cssH ? short * cssW / cssH : short), sh = Math.round(cssW >= cssH ? short : short * cssH / cssW);
    if (sw === this.sw && sh === this.sh) return;
    this.sw = sw; this.sh = sh;
    for (let i = 0; i < 2; i++) {
      if (this.tex[i]) { gl.deleteTexture(this.tex[i]); gl.deleteFramebuffer(this.fbo[i]); }
      const t = this.tex[i] = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, sw, sh, 0, gl.RGBA, gl.HALF_FLOAT, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const f = this.fbo[i] = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** advance the water; `drops` use 0..1 coordinates with y up, radius as a fraction of the height */
  step(drops: Drop[], substeps = 3) {
    const gl = this.gl, p = this.sim;
    this.queue.push(...drops);
    gl.useProgram(p); gl.viewport(0, 0, this.sw, this.sh);
    gl.uniform2f(gl.getUniformLocation(p, 'px'), 1 / this.sw, 1 / this.sh);
    gl.uniform1f(gl.getUniformLocation(p, 'damping'), Math.pow(this.damping, 2 / substeps));
    gl.uniform1f(gl.getUniformLocation(p, 'aspect'), this.sw / this.sh);
    gl.uniform1i(gl.getUniformLocation(p, 'S'), 0);
    gl.activeTexture(gl.TEXTURE0);
    for (let s = 0; s < substeps; s++) {
      // a few drops per pass; the rest wait for the next one
      const batch = this.queue.splice(0, MAX_DROPS);
      batch.forEach((d, i) => this.dropBuf.set([d.x, d.y, d.radius, d.strength * 0.12], i * 4));
      gl.uniform4fv(gl.getUniformLocation(p, 'drops'), this.dropBuf);
      gl.uniform1i(gl.getUniformLocation(p, 'nDrops'), batch.length);
      gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[1 - this.cur]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.cur = 1 - this.cur;
    }
    if (this.queue.length > 64) this.queue.length = 64;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  render(time: number) {
    const gl = this.gl, p = this.draw, v = this.source, cw = this.canvas.width, ch = this.canvas.height;
    const ready = !!v && v.readyState >= 2 && v.videoWidth > 0;
    gl.useProgram(p); gl.viewport(0, 0, cw, ch);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    let cx = 1, cy = 1;
    if (ready) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v!);
      // fill the window without stretching: crop whichever side overflows
      const va = v!.videoWidth / v!.videoHeight, ca = cw / ch;
      if (ca > va) cy = va / ca; else cx = ca / va;
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
    gl.uniform1i(gl.getUniformLocation(p, 'S'), 0); gl.uniform1i(gl.getUniformLocation(p, 'V'), 1);
    gl.uniform2f(gl.getUniformLocation(p, 'px'), 1 / this.sw, 1 / this.sh);
    gl.uniform2f(gl.getUniformLocation(p, 'cover'), cx, cy);
    gl.uniform1f(gl.getUniformLocation(p, 'refraction'), this.refraction);
    gl.uniform1f(gl.getUniformLocation(p, 'mirror'), this.mirror ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'hasVideo'), ready ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(p, 'time'), time);
    gl.uniform1f(gl.getUniformLocation(p, 'aspect'), cw / ch);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /** largest wave height near the middle of the surface right now (for tests) */
  probe(): number {
    const gl = this.gl, n = 32, buf = new Float32Array(n * n * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[this.cur]);
    gl.readPixels((this.sw - n) >> 1, (this.sh - n) >> 1, n, n, gl.RGBA, gl.FLOAT, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let m = 0; for (let i = 0; i < buf.length; i += 4) m = Math.max(m, Math.abs(buf[i]));
    return m;
  }
}
