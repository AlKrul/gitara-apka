/**
 * Renderer WebGL2 modeli gitar 3D: materiały PBR (lakier, drewno, metal, masa perłowa), proceduralne
 * studio w odbiciach, miękki cień z mapy głębi i korekcja tonalna w przestrzeni liniowej.
 * Zero zewnętrznych bibliotek — działa w 100% offline w jednym pliku .exe.
 */

import { VERTEX_STRIDE } from './guitarMeshBuilder.js';
import {
  BACKDROP_COMPOSITE_FRAG_SRC,
  BACKDROP_COMPOSITE_VERT_SRC,
  BACKDROP_FRAG_SRC,
  BACKDROP_VERT_SRC,
  buildBackdropCamera,
  buildBackdropScene
} from './sceneBackdrops.js';

const LIGHT_DIR = [-0.34, -0.52, 0.78];
const SHADOW_W = 4096;
const SHADOW_H = 2048;

const VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aMatId;

uniform mat4 uViewProj;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
flat out int vMatId;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vColor = aColor;
  vMatId = int(aMatId + 0.5);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const SHADOW_VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightProj;
void main() { gl_Position = uLightProj * vec4(aPos, 1.0); }
`;

const SHADOW_FRAG_SRC = `#version 300 es
precision mediump float;
void main() {}
`;

const FRAG_SRC = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
flat in int vMatId;

uniform vec3 uCamPos;
uniform vec3 uLightDir;
uniform mat4 uLightProj;
uniform sampler2DShadow uShadowMap;
uniform float uHasShadow;
uniform vec3 uEnvTint;

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Szum wygaszany do średniej, gdy jest drobniejszy niż piksel (brak migotania słojów w oddali)
float noiseAA(vec2 p) {
  vec2 w = fwidth(p);
  float fade = 1.0 - smoothstep(0.35, 1.1, max(w.x, w.y));
  return mix(0.5, noise2(p), fade);
}

float fbmAA(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * noiseAA(p);
    p = p * 2.07 + 17.3;
    amp *= 0.5;
  }
  return v / 0.9375;
}

float box(vec2 p, vec2 c, vec2 h, float soft) {
  vec2 d = abs(p - c) - h;
  return (1.0 - smoothstep(-soft, soft, d.x)) * (1.0 - smoothstep(-soft, soft, d.y));
}

// Proceduralne studio: duży softbox nad instrumentem, wąski pas z boku i ciepłe odbicie od podłogi
vec3 studioEnv(vec3 d, float rough) {
  float soft = mix(0.05, 0.75, rough);
  float up = d.z * 0.5 + 0.5;
  vec3 col = mix(vec3(0.055, 0.045, 0.038), vec3(0.105, 0.112, 0.130), smoothstep(0.0, 1.0, up));
  vec2 p = d.xy / max(0.18, d.z + 0.35);
  float front = smoothstep(-0.30, 0.10 + soft * 0.4, d.z);
  float energy = mix(1.0, 0.10, smoothstep(0.05, 0.60, rough));
  col += vec3(1.00, 0.97, 0.93) * 1.55 * energy * front * box(p, vec2(-0.30, -0.95), vec2(1.05, 0.30), soft);
  col += vec3(0.80, 0.88, 1.00) * 0.75 * energy * front * box(p, vec2(1.35, 0.25), vec2(0.16, 0.95), soft);
  col += vec3(1.00, 0.86, 0.70) * 0.42 * energy * front * box(p, vec2(-0.55, 1.10), vec2(0.70, 0.10), soft);
  return col * uEnvTint;
}

float shadowAt(vec3 pos, vec3 N) {
  if (uHasShadow < 0.5) return 1.0;
  vec4 lp = uLightProj * vec4(pos + N * 0.55, 1.0);
  vec3 q = lp.xyz * 0.5 + 0.5;
  if (q.x <= 0.0 || q.x >= 1.0 || q.y <= 0.0 || q.y >= 1.0) return 1.0;
  vec2 texel = 1.0 / vec2(textureSize(uShadowMap, 0));
  float s = 0.0;
  for (int i = -2; i <= 2; i++) {
    for (int j = -2; j <= 2; j++) {
      s += texture(uShadowMap, vec3(q.xy + vec2(float(i), float(j)) * texel * 1.6, q.z - 0.0004));
    }
  }
  return s / 25.0;
}

float ggx(float ndoth, float a) {
  float a2 = a * a;
  float d = ndoth * ndoth * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d);
}

vec3 envBrdf(vec3 f0, float rough, float ndotv) {
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a004 = min(r.x * r.x, exp2(-9.28 * ndotv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a004 + r.zw;
  return f0 * ab.x + ab.y;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;

  vec3 base = pow(vColor, vec3(2.2));
  base = mix(base, vec3(dot(base, vec3(0.30, 0.59, 0.11))), 0.14);
  float rough = 0.5;
  float metal = 0.0;
  float coat = 0.0;
  float spec = 0.04;

  if (vMatId == 0) {
    // Lakier: baza + przezroczysta, wypolerowana warstwa
    rough = 0.42;
    spec = 0.02;
    coat = 1.0;
  } else if (vMatId == 1) {
    // Podstrunnica: podłużne słoje, włókna i pory
    float grain = fbmAA(vec2(vWorldPos.x * 0.016, vWorldPos.y * 1.05));
    float vein = sin(vWorldPos.y * 1.7 + grain * 7.0 + vWorldPos.x * 0.006) * 0.5 + 0.5;
    float fiber = noiseAA(vec2(vWorldPos.x * 0.10, vWorldPos.y * 5.6));
    float pore = noiseAA(vec2(vWorldPos.x * 0.55, vWorldPos.y * 7.5));
    base *= mix(0.48, 1.62, grain * 0.46 + vein * 0.24 + fiber * 0.30);
    base *= mix(1.0, 0.50, smoothstep(0.66, 0.90, pore));

    float nearFret = abs(fract(vUv.x + 0.5) - 0.5);
    float fretMask = step(0.35, vUv.x) * step(vUv.x, 24.35);
    float ao = mix(1.0, mix(0.55, 1.0, smoothstep(0.0, 0.05, nearFret)), fretMask);
    base *= ao;
    rough = mix(0.50, 0.66, fiber);
    spec = 0.022;
  } else if (vMatId == 2) {
    // Świerk / cedr topu akustyka
    float ring = sin(vWorldPos.y * 1.55 + fbmAA(vWorldPos.xy * 0.045) * 2.2) * 0.5 + 0.5;
    ring = mix(ring, 0.5, smoothstep(0.8, 2.4, fwidth(vWorldPos.y * 1.55)));
    float silk = noiseAA(vec2(vWorldPos.x * 0.32, vWorldPos.y * 0.06));
    base *= mix(0.80, 1.16, ring * 0.65 + silk * 0.35);
    rough = 0.45;
    coat = 0.55;
  } else if (vMatId == 3) {
    // Klon / mahoń: spokojne słoje wzdłuż gryfu, satynowe wykończenie
    float cross = vWorldPos.y * 0.55 + vWorldPos.z * 0.85;
    float grain = fbmAA(vec2(vWorldPos.x * 0.010, cross * 0.42));
    float line = noiseAA(vec2(vWorldPos.x * 0.022, cross * 2.6));
    base *= mix(0.74, 1.24, grain * 0.6 + line * 0.4);
    rough = 0.46;
    coat = 0.25;
  } else if (vMatId == 4) {
    metal = 1.0;
    // Kolory osprzętu były dobrane jako albedo - podnosimy je do realnej odbijalności
    base = mix(base, vec3(dot(base, vec3(0.333))), 0.2) * 0.85 + 0.075;
    rough = 0.26;
  } else if (vMatId == 5) {
    // Masa perłowa: płatki o różnym połysku i delikatna iryzacja zależna od kąta
    vec2 c = vWorldPos.xy * vec2(0.20, 0.34);
    float flake = fbmAA(c + 3.0 * noise2(c * 0.6));
    float ph = flake * 9.0 + dot(N, V) * 5.0;
    vec3 iri = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + ph);
    base *= mix(0.60, 1.10, flake) * mix(vec3(1.0), 0.72 + 0.56 * iri, 0.24);
    rough = 0.26;
    spec = 0.07;
    coat = 0.35;
  } else if (vMatId == 7) {
    // Taśma uzwojeń, filc, wnętrza frezów: pełny mat
    rough = 0.92;
    spec = 0.015;
  } else {
    if (vColor.r > vColor.b * 1.4 && vColor.r < 0.38) {
      float tort = fbmAA(vWorldPos.xy * 0.14);
      base = mix(vec3(0.006, 0.002, 0.001), vec3(0.18, 0.022, 0.006), smoothstep(0.38, 0.66, tort));
    }
    rough = 0.38;
    coat = 0.25;
  }

  // Poszerzenie połysku tam, gdzie normalna zmienia się szybciej niż piksel (progi, struny)
  vec3 dx = dFdx(N);
  vec3 dy = dFdy(N);
  float variance = min(0.20, 0.35 * (dot(dx, dx) + dot(dy, dy)));
  rough = sqrt(clamp(rough * rough + variance, 0.0, 1.0));
  float coatRough = sqrt(clamp(0.0064 + variance, 0.0, 1.0));

  vec3 L1 = uLightDir;
  vec3 L2 = normalize(vec3(0.48, 0.44, 0.75));
  float ndotv = max(dot(N, V), 1e-3);
  float nl1 = max(dot(N, L1), 0.0);
  float nl2 = max(dot(N, L2), 0.0);
  float sh = nl1 > 0.0 ? shadowAt(vWorldPos, N) : 0.0;

  vec3 key = vec3(1.0, 0.955, 0.90) * 2.35 * sh;
  vec3 fill = vec3(0.80, 0.88, 1.0) * 0.55;
  vec3 amb = mix(vec3(0.20, 0.165, 0.14), vec3(0.40, 0.41, 0.44), N.z * 0.5 + 0.5) * mix(0.72, 1.0, sh);

  vec3 f0 = mix(vec3(spec), base, metal);
  vec3 albedo = base * (1.0 - metal);
  vec3 lit = albedo * (amb + key * nl1 * 0.62 + fill * nl2 * 0.62);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float a = max(0.02, rough * rough);
  float vis = 0.25 / mix(1.0, ndotv, 0.6);
  lit += f0 * vis * (key * nl1 * min(ggx(max(dot(N, H1), 0.0), a), 14.0) + fill * nl2 * min(ggx(max(dot(N, H2), 0.0), a), 14.0));

  vec3 R = reflect(-V, N);
  float occl = mix(0.55, 1.0, sh);
  lit += studioEnv(R, rough) * envBrdf(f0, rough, ndotv) * occl * mix(1.0, 2.1, metal);

  if (coat > 0.0) {
    float fc = (0.04 + 0.96 * pow(1.0 - ndotv, 5.0)) * coat;
    lit *= 1.0 - fc;
    lit += studioEnv(R, coatRough) * fc * 0.80 * occl;
    // Miękkie nasycenie zamiast twardego obcięcia: odblask lampy gaśnie płynnie, bez tarczy o ostrej krawędzi
    float hl = ggx(max(dot(N, H1), 0.0), max(0.045, coatRough * coatRough));
    lit += key * nl1 * fc * 0.25 * hl / (1.0 + hl / 9.0);
  }

  // Filmowa krzywa tonalna (ACES) i kodowanie sRGB + drobny dithering przeciw pasom na czerni
  vec3 x = lit * 0.74;
  x = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  x = pow(x, vec3(1.0 / 2.2));
  x += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(x, 1.0);
}
`;

/** Rzut ortograficzny światła obejmujący całą siatkę (kierunek X mapy wzdłuż gryfu). */
export function buildLightProj(vertices, stride) {
  const l = Math.hypot(...LIGHT_DIR);
  const w = LIGHT_DIR.map(v => v / l);
  const d = w[0];
  const ul = Math.hypot(1 - d * d, d * w[1], d * w[2]);
  const u = [(1 - d * d) / ul, (-d * w[1]) / ul, (-d * w[2]) / ul];
  const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += stride) {
    [u, v, w].forEach((ax, k) => {
      const t = ax[0] * vertices[i] + ax[1] * vertices[i + 1] + ax[2] * vertices[i + 2];
      if (t < lo[k]) lo[k] = t;
      if (t > hi[k]) hi[k] = t;
    });
  }
  const m = new Float32Array(16);
  [u, v, w].forEach((ax, k) => {
    const a = lo[k] - 3;
    const b = hi[k] + 3;
    const sg = k === 2 ? -1 : 1;           // bliżej światła = mniejsza głębia
    const sc = (2 * sg) / (b - a);
    m[k] = ax[0] * sc;
    m[4 + k] = ax[1] * sc;
    m[8 + k] = ax[2] * sc;
    m[12 + k] = (-sg * (a + b)) / (b - a);
  });
  m[15] = 1;
  return m;
}

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('WebGL shader compile error:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('WebGL program link error:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

function bindVertexLayout(gl) {
  const stride = VERTEX_STRIDE * 4;
  [[3, 0], [3, 12], [2, 24], [3, 32], [1, 44]].forEach(([size, offset], loc) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
  });
}

/** Napis na wzmacniaczach: pochyłe pismo odręczne z czcionek systemowych, bez cudzych znaków towarowych. */
function createLogoTexture(gl) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 144;
  const c2 = cv.getContext('2d');
  c2.fillStyle = '#000';
  c2.fillRect(0, 0, cv.width, cv.height);
  c2.fillStyle = '#fff';
  c2.strokeStyle = '#fff';
  c2.lineWidth = 5;
  c2.textAlign = 'center';
  c2.textBaseline = 'middle';
  c2.font = 'italic 700 128px "Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive';
  c2.fillText('Gitarowa', 256, 74, 480);
  c2.strokeText('Gitarowa', 256, 74, 480);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

const MAX_BACKDROP_W = 1920;

/**
 * Sceneria renderowana do tekstury i odświeżana tylko po zmianie kadru, więc podczas odtwarzania
 * ze stałą kamerą kosztuje jeden pełnoekranowy przebieg.
 */
function createBackdropRenderer(gl) {
  const prog = linkProgram(gl, BACKDROP_VERT_SRC, BACKDROP_FRAG_SRC);
  const comp = linkProgram(gl, BACKDROP_COMPOSITE_VERT_SRC, BACKDROP_COMPOSITE_FRAG_SRC);
  if (!prog || !comp) {
    if (prog) gl.deleteProgram(prog);
    if (comp) gl.deleteProgram(comp);
    return null;
  }
  const u = {};
  ['uViewProj', 'uMirror', 'uEye', 'uAmbient', 'uLightPos', 'uLightCol', 'uReflect', 'uFog', 'uLogo'].forEach(n => { u[n] = gl.getUniformLocation(prog, n); });
  const uc = {};
  ['uTex', 'uDim', 'uBlur'].forEach(n => { uc[n] = gl.getUniformLocation(comp, n); });
  const emptyVao = gl.createVertexArray();
  const logo = createLogoTexture(gl);
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
  const meshes = new Map();
  let target = null;
  let lastKey = '';

  function getMesh(scene) {
    if (meshes.has(scene.id)) return meshes.get(scene.id);
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, scene.vertices, gl.STATIC_DRAW);
    bindVertexLayout(gl);
    gl.bindVertexArray(null);
    const entry = { vao, vbo };
    meshes.set(scene.id, entry);
    return entry;
  }

  function freeTarget() {
    if (!target) return;
    gl.deleteFramebuffer(target.msaa);
    gl.deleteFramebuffer(target.fbo);
    gl.deleteRenderbuffer(target.color);
    gl.deleteRenderbuffer(target.depth);
    gl.deleteTexture(target.tex);
    target = null;
  }

  function ensureTarget(w, h) {
    if (target && target.w === w && target.h === h) return true;
    freeTarget();
    const t = { w, h, msaa: gl.createFramebuffer(), fbo: gl.createFramebuffer(), color: gl.createRenderbuffer(), depth: gl.createRenderbuffer(), tex: gl.createTexture() };
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, t.depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.msaa);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, t.color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, t.depth);
    let ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    ok = ok && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    target = t;
    if (!ok) freeTarget();
    return ok;
  }

  function drawScene(scene, view) {
    const mesh = getMesh(scene);
    const cam = buildBackdropCamera(view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.msaa);
    gl.viewport(0, 0, target.w, target.h);
    gl.clearColor(0.01, 0.01, 0.012, 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.uViewProj, false, cam.viewProj);
    gl.uniform3fv(u.uEye, cam.eye);
    gl.uniform3fv(u.uAmbient, scene.ambient);
    gl.uniform3fv(u.uFog, scene.fog);
    const pos = new Float32Array(20);
    const col = new Float32Array(15);
    scene.lights.slice(0, 5).forEach((l, i) => {
      pos.set([...l.pos, l.r], i * 4);
      col.set(l.col, i * 3);
    });
    gl.uniform4fv(u.uLightPos, pos);
    gl.uniform3fv(u.uLightCol, col);
    gl.uniform1f(u.uReflect, scene.reflect);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, logo);
    gl.uniform1i(u.uLogo, 0);
    gl.bindVertexArray(mesh.vao);
    if (scene.reflect > 0) {
      gl.uniform1f(u.uMirror, -1);
      gl.drawArrays(gl.TRIANGLES, scene.solid.first, scene.solid.count);
    }
    gl.uniform1f(u.uMirror, 1);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.drawArrays(gl.TRIANGLES, scene.floor.first, scene.floor.count);
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, scene.solid.first, scene.solid.count);
    if (scene.glow.count > 0) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.depthMask(false);
      gl.drawArrays(gl.TRIANGLES, scene.glow.first, scene.glow.count);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.msaa);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.fbo);
    gl.blitFramebuffer(0, 0, target.w, target.h, 0, 0, target.w, target.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  return {
    /** Rysuje scenerię na całym płótnie (przed gitarą). view: kadr nakładki w px CSS. */
    draw(scene, view, canvasW, canvasH) {
      const k = Math.min(1, MAX_BACKDROP_W / canvasW);
      const w = Math.max(1, Math.round(canvasW * k));
      const h = Math.max(1, Math.round(canvasH * k));
      const key = [scene.id, w, h, view.width, view.height, view.tabBottom.toFixed(1), view.panMm.toFixed(1), view.zoom.toFixed(3), view.angleDeg.toFixed(1)].join('|');
      if (!ensureTarget(w, h)) return false;
      if (key !== lastKey) {
        drawScene(scene, view);
        lastKey = key;
      }
      gl.viewport(0, 0, canvasW, canvasH);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(comp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.uniform1i(uc.uTex, 0);
      gl.uniform1f(uc.uDim, scene.dim);
      gl.uniform1f(uc.uBlur, h / 420);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      return true;
    },
    dispose() {
      freeTarget();
      for (const m of meshes.values()) {
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.vbo);
      }
      meshes.clear();
      gl.deleteTexture(logo);
      gl.deleteVertexArray(emptyVao);
      gl.deleteProgram(prog);
      gl.deleteProgram(comp);
    }
  };
}

export function createGuitarWebGLRenderer(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    return {
      isAvailable: () => false,
      resize: () => {},
      render: () => false,
      dispose: () => {}
    };
  }

  let gl = null;
  try {
    gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      depth: true,
      powerPreference: 'high-performance'
    });
  } catch (_) {
    gl = null;
  }

  if (!gl) {
    return {
      isAvailable: () => false,
      resize: () => {},
      render: () => false,
      dispose: () => {}
    };
  }

  const prog = linkProgram(gl, VERT_SRC, FRAG_SRC);
  if (!prog) {
    return {
      isAvailable: () => false,
      resize: () => {},
      render: () => false,
      dispose: () => {}
    };
  }

  const loc = (name) => gl.getUniformLocation(prog, name);
  const uViewProjLoc = loc('uViewProj');
  const uCamPosLoc = loc('uCamPos');
  const uLightDirLoc = loc('uLightDir');
  const uLightProjLoc = loc('uLightProj');
  const uShadowMapLoc = loc('uShadowMap');
  const uHasShadowLoc = loc('uHasShadow');
  const uEnvTintLoc = loc('uEnvTint');
  const shadowProg = linkProgram(gl, SHADOW_VERT_SRC, SHADOW_FRAG_SRC);
  const uShadowLightProjLoc = shadowProg ? gl.getUniformLocation(shadowProg, 'uLightProj') : null;
  const maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096);
  const lightLen = Math.hypot(...LIGHT_DIR);
  const gpuCache = new Map();
  let disposed = false;
  let backdrops = null; // tworzone przy pierwszym użyciu; false = GPU nie obsłużył scenerii

  // Siatka i światło są nieruchome, więc mapa cienia powstaje raz na model
  function renderShadowMap(vao, vertexCount, lightProj) {
    if (!shadowProg) return null;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, Math.min(maxSize, SHADOW_W), Math.min(maxSize, SHADOW_H));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) {
      gl.viewport(0, 0, Math.min(maxSize, SHADOW_W), Math.min(maxSize, SHADOW_H));
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      gl.useProgram(shadowProg);
      gl.uniformMatrix4fv(uShadowLightProjLoc, false, lightProj);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
      gl.bindVertexArray(null);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (!ok) {
      gl.deleteTexture(tex);
      return null;
    }
    return tex;
  }

  function getOrUploadMesh(meshData) {
    const key = `${meshData.model.id}:${meshData.nStr}`;
    if (gpuCache.has(key)) return gpuCache.get(key);

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, meshData.vertices, gl.STATIC_DRAW);

    bindVertexLayout(gl);

    gl.bindVertexArray(null);
    const lightProj = buildLightProj(meshData.vertices, VERTEX_STRIDE);
    const shadowTex = renderShadowMap(vao, meshData.vertexCount, lightProj);
    const entry = { vao, vbo, vertexCount: meshData.vertexCount, lightProj, shadowTex };
    gpuCache.set(key, entry);
    return entry;
  }

  return {
    isAvailable: () => !disposed && Boolean(gl && prog),
    /** Ustawia bufor obrazu w pikselach; zwraca faktyczny rozmiar (po ograniczeniu przez GPU). */
    resize(pixelW, pixelH) {
      if (disposed) return;
      const k = Math.min(1, maxSize / Math.max(1, pixelW, pixelH));
      const pw = Math.max(1, Math.round(pixelW * k));
      const ph = Math.max(1, Math.round(pixelH * k));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      gl.viewport(0, 0, pw, ph);
    },
    render(meshData, camState, { backdropId = 'plain', backdropView = null } = {}) {
      if (disposed || !meshData || !camState) return false;
      const gpuMesh = getOrUploadMesh(meshData);
      if (!gpuMesh || gpuMesh.vertexCount <= 0) return false;

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      const scene = backdropView ? buildBackdropScene(backdropId) : null;
      let tint = [1, 1, 1];
      if (scene) {
        if (backdrops === null) backdrops = createBackdropRenderer(gl) || false;
        if (backdrops && backdrops.draw(scene, backdropView, canvas.width, canvas.height)) tint = scene.tint;
        gl.enable(gl.DEPTH_TEST);
      }

      gl.useProgram(prog);
      gl.uniform3fv(uEnvTintLoc, tint);
      gl.uniformMatrix4fv(uViewProjLoc, false, camState.viewProj);
      gl.uniform3f(uCamPosLoc, camState.eye[0], camState.eye[1], camState.eye[2]);
      gl.uniform3f(uLightDirLoc, LIGHT_DIR[0] / lightLen, LIGHT_DIR[1] / lightLen, LIGHT_DIR[2] / lightLen);
      gl.uniformMatrix4fv(uLightProjLoc, false, gpuMesh.lightProj);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gpuMesh.shadowTex);
      gl.uniform1i(uShadowMapLoc, 0);
      gl.uniform1f(uHasShadowLoc, gpuMesh.shadowTex ? 1 : 0);

      gl.bindVertexArray(gpuMesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, gpuMesh.vertexCount);
      gl.bindVertexArray(null);
      return true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of gpuCache.values()) {
        gl.deleteVertexArray(entry.vao);
        gl.deleteBuffer(entry.vbo);
        if (entry.shadowTex) gl.deleteTexture(entry.shadowTex);
      }
      gpuCache.clear();
      if (backdrops) backdrops.dispose();
      if (prog) gl.deleteProgram(prog);
      if (shadowProg) gl.deleteProgram(shadowProg);
    }
  };
}
