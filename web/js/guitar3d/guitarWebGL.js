/**
 * Lekki renderer WebGL2 (PBR-lite + proceduralne słoje drewna, lakier i metal) dla modeli gitar 3D.
 * Zero zewnętrznych bibliotek — działa w 100% offline w jednym pliku .exe.
 */

import { VERTEX_STRIDE } from './guitarMeshBuilder.js';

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
out float vMatId;

void main() {
  vWorldPos = aPos;
  vNormal = aNormal;
  vUv = aUv;
  vColor = aColor;
  vMatId = aMatId;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
in float vMatId;

uniform vec3 uCamPos;
uniform float uTimeSec;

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
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm2(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    v += amp * noise2(p);
    p *= 2.07;
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  if (dot(N, V) < 0.0) N = -N;
  int mat = int(floor(vMatId + 0.5));

  vec3 baseCol = vColor;
  float specPower = 38.0;
  float specStrength = 0.35;
  float metalness = 0.0;
  float fresnelBoost = 0.25;

  if (mat == 0) {
    // Lakier korpusu / fortepianowa czerń główki (czysty połysk bez brązowienia czerni)
    float flake = hash21(floor(vWorldPos.xy * 1.9));
    baseCol *= (0.96 + 0.06 * flake);
    specPower = 94.0;
    specStrength = 0.78;
    fresnelBoost = 0.44;
  } else if (mat == 1) {
    // Podstrunnica (palisander: wyraźne podłużne słoje, sęki i pory + ciasne AO przy progach)
    float grain = fbm2(vec2(vWorldPos.x * 0.018, vWorldPos.y * 1.45));
    float darkVein = sin(vWorldPos.y * 2.15 + grain * 6.4) * 0.5 + 0.5;
    float fineFibers = noise2(vec2(vWorldPos.x * 0.14, vWorldPos.y * 5.2));
    float pore = noise2(vec2(vWorldPos.x * 1.25, vWorldPos.y * 3.6));
    baseCol *= mix(0.62, 1.38, grain * 0.48 + darkVein * 0.34 + fineFibers * 0.18);
    baseCol *= mix(0.80, 1.06, pore);

    // Ciasna okluzja (AO) wokół drutów progów i siodełka bez przyciemniania środka progu
    float nearFret = abs(fract(vUv.x + 0.5) - 0.5);
    float fretMask = step(0.35, vUv.x) * step(vUv.x, 24.35);
    float fretAO = mix(1.0, mix(0.32, 1.0, smoothstep(0.0, 0.044, nearFret)), fretMask);
    float nutAO = mix(0.38, 1.0, smoothstep(0.0, 0.055, vUv.x));
    float edgeVignette = mix(0.86, 1.05, 1.0 - pow(clamp(abs(vUv.y), 0.0, 1.0), 2.4));
    baseCol *= fretAO * nutAO * edgeVignette;

    specPower = 44.0;
    specStrength = 0.34;
    fresnelBoost = 0.22;
  } else if (mat == 2) {
    // Ciepły cedr/świerk top akustyka (drobne gęste równoległe słoje, wierny odcień oryginału)
    float ring = sin(vWorldPos.y * 1.55 + fbm2(vWorldPos.xy * 0.045) * 1.6) * 0.5 + 0.5;
    float silking = noise2(vec2(vWorldPos.x * 0.32, vWorldPos.y * 0.06));
    baseCol *= mix(0.93, 1.08, ring * 0.65 + silking * 0.35);
    specPower = 52.0;
    specStrength = 0.44;
    fresnelBoost = 0.30;
  } else if (mat == 3) {
    // Mahoń / klon (boczki i szyjka)
    float grain = fbm2(vec2(vWorldPos.x * 0.032, (vWorldPos.y + vWorldPos.z) * 0.30));
    baseCol *= mix(0.84, 1.16, grain);
    specPower = 36.0;
    specStrength = 0.30;
    fresnelBoost = 0.22;
  } else if (mat == 4) {
    // Metal (chrom / stal nierdzewna progów i kluczy) z wysokim kontrastem odbić
    metalness = 0.88;
    specPower = 88.0;
    specStrength = 1.35;
    fresnelBoost = 0.62;
  } else if (mat == 5) {
    // Masa perłowa (wyraźna, elegancka iryzacja)
    float pearl = sin(vWorldPos.x * 0.12 + vWorldPos.y * 0.18) * 0.5 + 0.5;
    baseCol *= mix(0.92, 1.06, pearl);
    specPower = 48.0;
    specStrength = 0.45;
    fresnelBoost = 0.24;
  } else {
    // Tworzywo / kość / kremowy binding / pickguard tortoise
    if (baseCol.r > baseCol.b * 1.4 && baseCol.r < 0.38) {
      float tort = fbm2(vWorldPos.xy * 0.14);
      baseCol = mix(vec3(0.08, 0.03, 0.02), vec3(0.46, 0.15, 0.05), smoothstep(0.32, 0.72, tort));
    }
    specPower = 44.0;
    specStrength = 0.34;
    fresnelBoost = 0.22;
  }

  // Oświetlenie studyjne — ciepłe na drewnie, neutralne chłodno-białe na czarnym lakierze i chromie
  vec3 L1 = normalize(vec3(-0.34, -0.52, 0.78));
  vec3 L2 = normalize(vec3(0.48, 0.44, 0.75));
  vec3 Lrim = normalize(vec3(-0.18, -0.85, 0.42));

  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = pow(max(dot(N, H1), 0.0), specPower);
  float spec2 = pow(max(dot(N, H2), 0.0), specPower * 0.65);

  float ndotv = max(dot(N, V), 0.0);
  float fresnel = pow(1.0 - ndotv, 3.2);
  float rim = fresnel * (0.45 + 0.55 * max(dot(N, Lrim), 0.0));

  float isCoolGloss = (mat == 0 || mat == 4) ? 1.0 : 0.0;
  float lum = dot(baseCol, vec3(0.299, 0.587, 0.114));
  float darkPaint = (mat == 0) ? (1.0 - smoothstep(0.03, 0.12, lum)) : 0.0;
  vec3 ambLow = mix(vec3(0.10, 0.085, 0.075), vec3(0.035, 0.038, 0.045), isCoolGloss);
  vec3 ambHigh = mix(vec3(0.22, 0.19, 0.165), vec3(0.105, 0.110, 0.125), isCoolGloss);
  vec3 hemiAmb = mix(ambLow, ambHigh, N.z * 0.5 + 0.5);
  float keyScale = mix(1.0, 0.58, darkPaint);
  vec3 diffuseLight = hemiAmb + vec3(0.94, 0.90, 0.85) * diff1 * keyScale + vec3(0.32, 0.34, 0.38) * diff2 * keyScale;

  vec3 specTint = mix(vec3(0.95, 0.97, 1.0), baseCol, metalness * 0.45);
  vec3 R = reflect(-V, N);
  float envMain = smoothstep(0.38, 0.95, R.z * 0.78 - R.y * 0.42) * 0.36;
  float envAccent = pow(max(0.0, R.z * 0.60 + R.x * 0.45), 6.0) * 0.22;
  float paintSheen = (mat == 0) ? smoothstep(0.55, 0.98, R.z * 0.82 - R.y * 0.38) * 0.09 : 0.0;
  float envBand = (mat == 4) ? (envMain + envAccent) : paintSheen;
  vec3 specLight = specTint * (spec1 * specStrength + spec2 * specStrength * 0.38 + envBand);
  vec3 rimTint = mix(vec3(0.95, 0.78, 0.54), vec3(0.74, 0.78, 0.86), isCoolGloss);
  vec3 rimLight = mix(rimTint, baseCol * 1.45, metalness) * rim * fresnelBoost;

  vec3 lit = baseCol * diffuseLight * (1.0 - metalness * 0.45) + specLight + rimLight;
  // Miękka kompresja jasnych świateł bez wypalania detali
  lit = lit / (vec3(1.0) + lit * 0.34);
  lit = clamp(lit, 0.0, 1.0);

  outColor = vec4(lit, 1.0);
}
`;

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

  const uViewProjLoc = gl.getUniformLocation(prog, 'uViewProj');
  const uCamPosLoc = gl.getUniformLocation(prog, 'uCamPos');
  const uTimeSecLoc = gl.getUniformLocation(prog, 'uTimeSec');
  const gpuCache = new Map();
  let disposed = false;

  function getOrUploadMesh(meshData) {
    const key = `${meshData.model.id}:${meshData.nStr}`;
    if (gpuCache.has(key)) return gpuCache.get(key);

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, meshData.vertices, gl.STATIC_DRAW);

    const strideBytes = VERTEX_STRIDE * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, strideBytes, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, strideBytes, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, strideBytes, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 3, gl.FLOAT, false, strideBytes, 32);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 1, gl.FLOAT, false, strideBytes, 44);

    gl.bindVertexArray(null);
    const entry = { vao, vbo, vertexCount: meshData.vertexCount };
    gpuCache.set(key, entry);
    return entry;
  }

  return {
    isAvailable: () => !disposed && Boolean(gl && prog),
    resize(w, h, dpr) {
      if (disposed) return;
      const pw = Math.max(1, Math.floor(w * dpr));
      const ph = Math.max(1, Math.floor(h * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      gl.viewport(0, 0, pw, ph);
    },
    render(meshData, camState, timeSec = 0) {
      if (disposed || !meshData || !camState) return false;
      const gpuMesh = getOrUploadMesh(meshData);
      if (!gpuMesh || gpuMesh.vertexCount <= 0) return false;

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(prog);
      gl.uniformMatrix4fv(uViewProjLoc, false, camState.viewProj);
      gl.uniform3f(uCamPosLoc, camState.eye[0], camState.eye[1], camState.eye[2]);
      gl.uniform1f(uTimeSecLoc, timeSec);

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
      }
      gpuCache.clear();
      if (prog) gl.deleteProgram(prog);
    }
  };
}
