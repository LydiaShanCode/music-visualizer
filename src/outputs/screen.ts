import { BACKGROUNDS } from '../core/color';
import { clamp } from '../core/math';
import type { DotFrame, RGB, VisEvent } from '../core/types';
import type { Output } from './types';

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `precision mediump float;
uniform sampler2D T;uniform vec2 grid,res;uniform float cell,wipe,wdir;uniform vec3 bgA,bgB,ink,gink;
float b2(vec2 a){a=floor(a);return fract(dot(a,vec2(.5,a.y*.75)));}
float b4(vec2 a){return b2(.5*a)*.25+b2(a);}
void main(){
  vec2 p=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y);
  vec2 c=floor(p/cell);vec2 f=fract(p/cell)-.5;
  vec4 s=texture2D(T,(c+.5)/grid);
  float lv=floor(s.r*3.+.5);
  float r=lv<.5?0.:lv<1.5?.19:lv<2.5?.31:.45;
  vec2 u=c/grid;float w=mix(u.x*.65+u.y*.35,1.-u.x*.65-u.y*.35,wdir);
  vec3 bg=(w*.8+b4(c)*.2<wipe)?bgB:bgA;
  vec3 col=s.a>.5?gink:ink;
  gl_FragColor=vec4(length(f)<r?col:bg,1.);
}`;

/** Full-window WebGL display: hard-edged dots in four sizes, with a dithered wipe between backgrounds. */
export class ScreenOutput implements Output {
  readonly name = 'screen';
  private gl: WebGLRenderingContext;
  private UL: Record<string, WebGLUniformLocation | null> = {};
  private W = 1; private H = 1; private cellPx = 7;
  private tex: Uint8Array = new Uint8Array(2);
  private wipe = { from: BACKGROUNDS[0].rgb as RGB, to: BACKGROUNDS[0].rgb as RGB, t0: -10, dur: 0.9, dir: 0 };
  private bg = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    const sh = (t: number, s: string) => {
      const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o));
      return o;
    };
    const prog = gl.createProgram()!; gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const n of ['T', 'grid', 'res', 'cell', 'wipe', 'wdir', 'bgA', 'bgB', 'ink', 'gink']) this.UL[n] = gl.getUniformLocation(prog, n);
  }

  gridSize(cssW: number, cssH: number, cell: number) { return { W: Math.ceil(cssW / cell), H: Math.ceil(cssH / cell) }; }

  resize(cssW: number, cssH: number, dpr: number, cell: number) {
    const { W, H } = this.gridSize(cssW, cssH, cell);
    this.W = W; this.H = H; this.cellPx = cell * dpr;
    this.canvas.width = Math.floor(cssW * dpr); this.canvas.height = Math.floor(cssH * dpr);
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, W, H, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, null);
    this.tex = new Uint8Array(W * H * 2);
  }

  setVisible(on: boolean) { this.canvas.style.display = on ? 'block' : 'none'; }

  present(frame: DotFrame, _events: VisEvent[], now: number) {
    if (frame.w !== this.W || frame.h !== this.H) return; // a resize is in flight
    if (frame.bg !== this.bg) {
      this.wipe = { from: BACKGROUNDS[this.bg].rgb, to: BACKGROUNDS[frame.bg].rgb, t0: now, dur: 0.9, dir: Math.random() < 0.5 ? 0 : 1 };
      this.bg = frame.bg;
    }
    const t = this.tex, { levels, ghost } = frame;
    for (let i = 0; i < levels.length; i++) { t[i * 2] = levels[i] * 85; t[i * 2 + 1] = ghost[i] ? 255 : 0; }
    const gl = this.gl, UL = this.UL, wp = clamp((now - this.wipe.t0) / this.wipe.dur, 0, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, this.W, this.H, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, t);
    gl.uniform1i(UL.T, 0); gl.uniform2f(UL.grid, this.W, this.H); gl.uniform2f(UL.res, this.canvas.width, this.canvas.height);
    gl.uniform1f(UL.cell, this.cellPx); gl.uniform1f(UL.wipe, wp * 1.05); gl.uniform1f(UL.wdir, this.wipe.dir);
    const n = (c: RGB) => c.map(v => v / 255);
    gl.uniform3fv(UL.bgA, n(this.wipe.from)); gl.uniform3fv(UL.bgB, n(this.wipe.to));
    gl.uniform3fv(UL.ink, n(frame.ink)); gl.uniform3fv(UL.gink, n(frame.ghostInk));
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
}
