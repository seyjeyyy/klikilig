"use client";
/**
 * GPU live preview for Klikilig filters. Each FilterDef is compiled into ONE
 * fragment shader that mirrors the CPU ops in ./index.ts, so the preview costs a
 * few microseconds per frame instead of a full JS pixel loop per tile.
 * Capture/export still use the exact CPU path (applyFilter).
 */
import { getFilter, type FilterDef, type Op, type RGB, type TextureKey } from "./index";
import { loadTextureImage } from "./textures";

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : n.toFixed(5));
const v3 = (c: RGB) => `vec3(${f(c[0])},${f(c[1])},${f(c[2])})`;
const GEOM = new Set(["pixelate", "fisheye", "rgbshift"]);

/** GLSL for one colour op on `c` at tile coords `p` (0..1, top-left origin). */
function colorOp(op: Op): string {
  switch (op.t) {
    case "brightness": return `c += ${f(op.v)};`;
    case "contrast": return `c = (c - 0.5) * ${f(op.v)} + 0.5;`;
    case "gamma": return `c = pow(clamp(c, 0.0, 1.0), vec3(${f(op.v)}));`;
    case "saturate": return `{ float l = dot(c, LUMA); c = l + (c - l) * ${f(op.v)}; }`;
    case "matrix": { const m = op.m; return `c = vec3(dot(vec3(${f(m[0])},${f(m[1])},${f(m[2])}), c) + ${f(m[3])}, dot(vec3(${f(m[4])},${f(m[5])},${f(m[6])}), c) + ${f(m[7])}, dot(vec3(${f(m[8])},${f(m[9])},${f(m[10])}), c) + ${f(m[11])});`; }
    case "tint": return `c = overlayMix(c, ${v3(op.c)}, ${f(op.a)});`;
    case "lift": return `c = ${f(op.v)} + c * ${f(1 - op.v)};`;
    case "mono": return `c = vec3(dot(c, LUMA));`;
    case "split": return `{ float l = clamp(dot(c, LUMA), 0.0, 1.0); c += (mix(${v3(op.shadow)}, ${v3(op.highlight)}, l) - 0.5) * ${f(op.a)}; }`;
    case "duotone": return `{ float l = clamp(dot(c, LUMA), 0.0, 1.0); c = mix(${v3(op.dark)}, ${v3(op.light)}, l); }`;
    case "vignette": return `{ vec2 d = (p - 0.5) * u_res; float dd = length(d) / (0.5 * length(u_res)); c *= 1.0 - ${f(op.v)} * pow(max(0.0, dd - 0.35) / 0.65, 1.6); }`;
    case "grain": return `c += (hash(floor(p * u_res)) - 0.5) * ${f(op.v * 2)};`;
    case "leak": {
      const dx = Math.cos(op.angle), dy = Math.sin(op.angle);
      return `{ vec2 q = p * u_res; float span = ${f(Math.abs(dx))} * u_res.x + ${f(Math.abs(dy))} * u_res.y; float t = clamp(1.0 - (q.x * ${f(dx)} + q.y * ${f(dy)}) / span, 0.0, 1.0); float a = ${f(op.a)} * t * t; c = clamp(c, 0.0, 1.0); c = 1.0 - (1.0 - c) * (1.0 - ${v3(op.c)} * a); }`;
    }
    case "gradient": return `c = overlayMix(c, mix(${v3(op.top)}, ${v3(op.bottom)}, p.y), ${f(op.a)});`;
    case "scanlines": return `if (mod(floor(p.y * ${f(op.lines * 2)}), 2.0) > 0.5) c *= ${f(1 - op.v)};`;
    case "posterize": return `c = floor(clamp(c, 0.0, 1.0) * ${f(op.levels - 1)} + 0.5) / ${f(op.levels - 1)};`;
    case "gradmap": {
      const s = op.stops, segs = s.length - 1;
      let code = `{ float g = clamp(dot(c, LUMA), 0.0, 1.0) * ${f(segs)}; vec3 r = ${v3(s[0])};`;
      for (let k = 0; k < segs; k++) code += ` r = mix(r, ${v3(s[k + 1])}, clamp(g - ${f(k)}, 0.0, 1.0));`;
      return code + " c = r; }";
    }
    case "halftone":
      return `{ float cs = u_res.x / ${f(op.cells)}; vec2 q = p * u_res; vec2 cc = (floor(q / cs) + 0.5) * cs; float d = length(q - cc) / (cs * 0.5); c = clamp(c, 0.0, 1.0); float l = dot(c, LUMA); float r = sqrt(1.0 - clamp(l, 0.0, 1.0)) * 1.05; float ink = 1.0 - smoothstep(r - 0.12, r + 0.12, d); vec3 res = min(vec3(1.0), c * 1.12 + 0.06) * (1.0 - ink) + c * 0.22 * ink; c = mix(c, res, ${f(op.a)}); }`;
    case "texture": return `{ c = clamp(c, 0.0, 1.0); vec3 t = texture2D(u_tex, p).rgb; c = 1.0 - (1.0 - c) * (1.0 - t * ${f(op.a)}); }`;
    default: return "";
  }
}

type Compiled = { frag: string; texture: TextureKey | null };

/** Build the fragment shader, or null if this filter needs the CPU path. */
export function compileFilter(def: FilterDef): Compiled | null {
  const geom: Op[] = [];
  let i = 0;
  while (i < def.ops.length && GEOM.has(def.ops[i].t)) geom.push(def.ops[i++]);
  const rest = def.ops.slice(i);
  if (rest.some((o) => GEOM.has(o.t))) return null;
  const blooms = rest.filter((o) => o.t === "bloom");
  if (blooms.length > 1) return null;
  const textures = rest.filter((o) => o.t === "texture") as Extract<Op, { t: "texture" }>[];
  if (textures.length > 1) return null;
  const bi = rest.findIndex((o) => o.t === "bloom");
  const pre = bi < 0 ? rest : rest.slice(0, bi);
  const post = bi < 0 ? [] : rest.slice(bi + 1);

  // Chain of sampling functions G0 (raw) .. Gn (after geometric ops).
  let g = `vec3 G0(vec2 p) { return src(p); }\n`;
  geom.forEach((op, k) => {
    const prev = `G${k}`, name = `G${k + 1}`;
    if (op.t === "pixelate") g += `vec3 ${name}(vec2 p) { float cs = max(2.0, floor(u_res.x / ${f(op.cells)} + 0.5)); vec2 q = (floor(p * u_res / cs) + 0.5) * cs; return ${prev}(min(q, u_res - 0.5) / u_res); }\n`;
    else if (op.t === "fisheye") g += `vec3 ${name}(vec2 p) { vec2 ctr = (u_res - 1.0) * 0.5; float rad = min(ctr.x, ctr.y) * 1.15; vec2 q = p * u_res; vec2 d = (q - ctr) / rad; float r = length(d); if (r < 1.0 && r > 0.0) { q = ctr + d * (pow(r, ${f(1 + op.v)}) / r) * rad; } return ${prev}(q / u_res); }\n`;
    else if (op.t === "rgbshift") g += `vec3 ${name}(vec2 p) { vec2 s = vec2(max(1.0, floor(u_res.x * ${f(op.v)} + 0.5)) / u_res.x, 0.0); return vec3(${prev}(p + s).r, ${prev}(p).g, ${prev}(p - s).b); }\n`;
  });
  const G = `G${geom.length}`;
  const stage = (name: string, ops: Op[]) => `vec3 ${name}(vec3 c, vec2 p) {\n  ${ops.map(colorOp).join("\n  ")}\n  return c;\n}\n`;

  let main = `vec3 c = stageA(${G}(p), p);\n`;
  if (bi >= 0) {
    const b = rest[bi] as Extract<Op, { t: "bloom" }>;
    main += `  { float R = ${f(b.r)} * max(u_res.x, u_res.y); vec3 acc = c;
    for (int k = 0; k < 12; k++) { float a = float(k) * 0.5236; float rr = (k < 6 ? 0.55 : 1.1) * R; vec2 q = p + vec2(cos(a + (k < 6 ? 0.0 : 0.26)), sin(a + (k < 6 ? 0.0 : 0.26))) * rr / u_res; acc += clamp(stageA(${G}(q), q), 0.0, 1.0); }
    vec3 bl = acc / 13.0; c = clamp(c, 0.0, 1.0); c = mix(c, 1.0 - (1.0 - c) * (1.0 - bl), ${f(b.v)}); }\n  c = stageB(c, p);\n`;
  }

  const frag = `precision mediump float;
varying vec2 v_uv;
uniform sampler2D u_src;
uniform sampler2D u_tex;
uniform vec4 u_crop;
uniform float u_mirror;
uniform vec2 u_res;
uniform float u_s;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float hash(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 overlayMix(vec3 c, vec3 k, float a) { c = clamp(c, 0.0, 1.0); vec3 o = mix(2.0 * c * k, 1.0 - 2.0 * (1.0 - c) * (1.0 - k), step(0.5, c)); return mix(c, o, a); }
vec3 src(vec2 p) { p = clamp(p, 0.0, 1.0); if (u_mirror > 0.5) p.x = 1.0 - p.x; return texture2D(u_src, u_crop.xy + p * u_crop.zw).rgb; }
${g}${stage("stageA", pre)}${stage("stageB", post)}
void main() {
  vec2 p = v_uv;
  vec3 orig = src(p);
  ${main}
  gl_FragColor = vec4(mix(orig, clamp(c, 0.0, 1.0), u_s), 1.0);
}`;
  return { frag, texture: textures[0]?.key ?? null };
}

const VERT = `attribute vec2 a_pos; varying vec2 v_uv;
void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

type Prog = { prog: WebGLProgram; loc: Record<string, WebGLUniformLocation | null>; texture: TextureKey | null };

export class GLFilterRenderer {
  private gl: WebGLRenderingContext;
  private progs = new Map<string, Prog | null>();
  private videoTex: WebGLTexture;
  private overlays = new Map<TextureKey, WebGLTexture | "loading">();
  private blank: WebGLTexture;
  lost = false;

  static create(canvas: HTMLCanvasElement): GLFilterRenderer | null {
    const gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "low-power" }) as WebGLRenderingContext | null;
    if (!gl) return null;
    try { return new GLFilterRenderer(gl, canvas); } catch { return null; }
  }

  private constructor(gl: WebGLRenderingContext, canvas: HTMLCanvasElement) {
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; });
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.videoTex = this.makeTex();
    this.blank = this.makeTex();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
  }

  private makeTex() {
    const gl = this.gl, t = gl.createTexture();
    if (!t) throw new Error("no_texture");
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  }

  private program(id: string): Prog | null {
    if (this.progs.has(id)) return this.progs.get(id)!;
    const gl = this.gl;
    const compiled = compileFilter(getFilter(id));
    let result: Prog | null = null;
    if (compiled) {
      const sh = (type: number, srcCode: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, srcCode); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
      const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, compiled.frag);
      const prog = gl.createProgram();
      if (vs && fs && prog) {
        gl.attachShader(prog, vs); gl.attachShader(prog, fs);
        gl.bindAttribLocation(prog, 0, "a_pos");
        gl.linkProgram(prog);
        if (gl.getProgramParameter(prog, gl.LINK_STATUS)) {
          const loc: Prog["loc"] = {};
          for (const u of ["u_src", "u_tex", "u_crop", "u_mirror", "u_res", "u_s"]) loc[u] = gl.getUniformLocation(prog, u);
          result = { prog, loc, texture: compiled.texture };
        }
      }
    }
    this.progs.set(id, result);
    return result;
  }

  private overlay(key: TextureKey): WebGLTexture {
    const have = this.overlays.get(key);
    if (have && have !== "loading") return have;
    if (!have) {
      this.overlays.set(key, "loading");
      void loadTextureImage(key).then((img) => {
        if (!img || this.lost) return;
        const gl = this.gl, t = this.makeTex();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        this.overlays.set(key, t);
      });
    }
    return this.blank;
  }

  /** Draw the video into the canvas with cover-crop, mirror and filter. Returns false → use CPU fallback. */
  render(video: HTMLVideoElement, w: number, h: number, mirror: boolean, filterId: string, strength: number): boolean {
    if (this.lost) return false;
    const gl = this.gl;
    const p = this.program(filterId);
    if (!p) return false;
    const canvas = gl.canvas as HTMLCanvasElement;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.useProgram(p.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.videoTex);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video); } catch { return false; }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, p.texture ? this.overlay(p.texture) : this.blank);
    const sw = video.videoWidth || w, sh = video.videoHeight || h;
    const scale = Math.max(w / sw, h / sh);
    const cw = w / scale / sw, ch = h / scale / sh;
    gl.uniform1i(p.loc.u_src, 0);
    gl.uniform1i(p.loc.u_tex, 1);
    gl.uniform4f(p.loc.u_crop, (1 - cw) / 2, (1 - ch) / 2, cw, ch);
    gl.uniform1f(p.loc.u_mirror, mirror ? 1 : 0);
    gl.uniform2f(p.loc.u_res, w, h);
    gl.uniform1f(p.loc.u_s, filterId === "original" ? 0 : Math.max(0, Math.min(100, strength)) / 100);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
