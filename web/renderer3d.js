/*
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.
 *
 * Zero-dependency offline WebGL2 3D Isometric MOBA Rift Renderer + 2D Overlay + Minimap.
 */

const MAP_SIZE = 120;

const STRUCTURE_COORDS = [
  { id: 0, team: 'blue', kind: 'nexus', x: 14, y: 14, range: 13.5 },
  { id: 1, team: 'blue', kind: 'turret', x: 14, y: 62, range: 12.5 },
  { id: 2, team: 'blue', kind: 'turret', x: 40, y: 40, range: 12.5 },
  { id: 3, team: 'blue', kind: 'turret', x: 62, y: 14, range: 12.5 },
  { id: 4, team: 'red', kind: 'nexus', x: 106, y: 106, range: 13.5 },
  { id: 5, team: 'red', kind: 'turret', x: 58, y: 106, range: 12.5 },
  { id: 6, team: 'red', kind: 'turret', x: 80, y: 80, range: 12.5 },
  { id: 7, team: 'red', kind: 'turret', x: 106, y: 58, range: 12.5 },
];

const BRUSH_ZONES = [
  { x: 34, y: 74, r: 5.5 },
  { x: 74, y: 34, r: 5.5 },
  { x: 46, y: 86, r: 5.0 },
  { x: 86, y: 46, r: 5.0 },
  { x: 45, y: 57, r: 4.5 },
  { x: 75, y: 63, r: 4.5 },
];

const JUNGLE_PROPS = [
  { x: 29, y: 52, s: 2.8, kind: 'pine' },
  { x: 52, y: 29, s: 2.8, kind: 'pine' },
  { x: 27, y: 86, s: 3.1, kind: 'rock' },
  { x: 86, y: 27, s: 3.1, kind: 'rock' },
  { x: 38, y: 92, s: 2.4, kind: 'pine' },
  { x: 92, y: 38, s: 2.4, kind: 'pine' },
  { x: 66, y: 92, s: 2.7, kind: 'pine' },
  { x: 92, y: 66, s: 2.7, kind: 'pine' },
  { x: 26, y: 34, s: 2.3, kind: 'rock' },
  { x: 34, y: 26, s: 2.3, kind: 'rock' },
  { x: 86, y: 94, s: 2.3, kind: 'rock' },
  { x: 94, y: 86, s: 2.3, kind: 'rock' },
];

const HERO_CLASS_RANGES = [
  [11, 6.5, 9.5, 12],   // vanguard
  [20, 15, 11.5, 18],   // arcanist
  [23, 18, 9.5, 34],    // marksman
  [16, 13, 5.8, 16],    // phantom
];

const HERO_SKILL_RADII = [
  [3.4, 6.5, 5.2, 8.5],
  [1.5, 5.4, 3.0, 7.8],
  [1.3, 4.0, 2.0, 2.2],
  [1.25, 3.4, 5.8, 4.5],
];

// --- Minimal 4x4 Column-Major Matrix Math ---

function mat4Identity() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4], b1 = b[col * 4 + 1], b2 = b[col * 4 + 2], b3 = b[col * 4 + 3];
    out[col * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  const m = new Float32Array(16);
  m[0] = xx; m[4] = xy; m[8] = xz;  m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[1] = yx; m[5] = yy; m[9] = yz;  m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[2] = zx; m[6] = zy; m[10] = zz; m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[3] = 0;  m[7] = 0;  m[11] = 0;  m[15] = 1;
  return m;
}

function mat4Invert(a) {
  const out = new Float32Array(16);
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];

  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return mat4Identity();
  det = 1 / det;

  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

function mat4Model(tx, ty, tz, rotY, sx, sy, sz) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  const m = new Float32Array(16);
  m[0] = c * sx;  m[4] = 0;  m[8] = s * sz;   m[12] = tx;
  m[1] = 0;       m[5] = sy; m[9] = 0;        m[13] = ty;
  m[2] = -s * sx; m[6] = 0;  m[10] = c * sz;  m[14] = tz;
  m[3] = 0;       m[7] = 0;  m[11] = 0;       m[15] = 1;
  return m;
}

// --- Procedural Geometry Helpers (pos[3], normal[3], color[3]) ---

function pushTri(verts, p0, p1, p2, col) {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  verts.push(
    p0[0], p0[1], p0[2], nx, ny, nz, col[0], col[1], col[2],
    p1[0], p1[1], p1[2], nx, ny, nz, col[0], col[1], col[2],
    p2[0], p2[1], p2[2], nx, ny, nz, col[0], col[1], col[2],
  );
}

function pushQuad(verts, p0, p1, p2, p3, col) {
  pushTri(verts, p0, p1, p2, col);
  pushTri(verts, p0, p2, p3, col);
}

function buildBoxVerts() {
  const v = [];
  const w = [1, 1, 1];
  const p = [
    [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
    [-0.5, -0.5, 0.5],  [0.5, -0.5, 0.5],  [0.5, 0.5, 0.5],  [-0.5, 0.5, 0.5],
  ];
  pushQuad(v, p[4], p[5], p[6], p[7], w); // +Z
  pushQuad(v, p[1], p[0], p[3], p[2], w); // -Z
  pushQuad(v, p[5], p[1], p[2], p[6], w); // +X
  pushQuad(v, p[0], p[4], p[7], p[3], w); // -X
  pushQuad(v, p[7], p[6], p[2], p[3], w); // +Y
  pushQuad(v, p[0], p[1], p[5], p[4], w); // -Y
  return new Float32Array(v);
}

function buildOctahedronVerts() {
  const v = [];
  const w = [1, 1, 1];
  const top = [0, 0.75, 0], bot = [0, -0.75, 0];
  const a = [0.5, 0, 0], b = [0, 0, 0.5], c = [-0.5, 0, 0], d = [0, 0, -0.5];
  pushTri(v, top, b, a, w);
  pushTri(v, top, c, b, w);
  pushTri(v, top, d, c, w);
  pushTri(v, top, a, d, w);
  pushTri(v, bot, a, b, w);
  pushTri(v, bot, b, c, w);
  pushTri(v, bot, c, d, w);
  pushTri(v, bot, d, a, w);
  return new Float32Array(v);
}

function buildPyramidVerts() {
  const v = [];
  const w = [1, 1, 1];
  const top = [0, 0.5, 0];
  const p0 = [-0.5, -0.5, -0.5], p1 = [0.5, -0.5, -0.5], p2 = [0.5, -0.5, 0.5], p3 = [-0.5, -0.5, 0.5];
  pushTri(v, top, p3, p2, w);
  pushTri(v, top, p2, p1, w);
  pushTri(v, top, p1, p0, w);
  pushTri(v, top, p0, p3, w);
  pushQuad(v, p0, p1, p2, p3, w);
  return new Float32Array(v);
}

function buildDiscVerts(segments = 20) {
  const v = [];
  const w = [1, 1, 1];
  const center = [0, 0, 0];
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    pushTri(v, center, [Math.cos(a1) * 0.5, 0, Math.sin(a1) * 0.5], [Math.cos(a0) * 0.5, 0, Math.sin(a0) * 0.5], w);
  }
  return new Float32Array(v);
}

function terrainSample(x, z) {
  // Game world uses (x, y) in [0..120], mapped directly to 3D (x, height, z = y)
  const dBlueBase = Math.hypot(x - 14, z - 14);
  const dRedBase = Math.hypot(x - 106, z - 106);

  // Perimeter cliffs
  if (x < 3.2 || x > MAP_SIZE - 3.2 || z < 3.2 || z > MAP_SIZE - 3.2) {
    return { h: 3.4 + Math.sin(x * 0.4 + z * 0.3) * 0.5, col: [0.13, 0.17, 0.24] };
  }

  // Blue & Red marble base courtyards
  if (dBlueBase < 16) {
    const fountain = Math.hypot(x - 8, z - 8) < 5.5;
    return {
      h: 0.35,
      col: fountain ? [0.18, 0.62, 0.88] : [0.16, 0.24, 0.38],
    };
  }
  if (dRedBase < 16) {
    const fountain = Math.hypot(x - 112, z - 112) < 5.5;
    return {
      h: 0.35,
      col: fountain ? [0.88, 0.24, 0.38] : [0.34, 0.17, 0.24],
    };
  }

  // Lanes: Top (x~14 or z~106), Bot (z~14 or x~106), Mid (|x-z| < 7.5)
  const onMid = Math.abs(x - z) < 6.4;
  const onTop = (Math.abs(x - 14) < 5.6 && z >= 10 && z <= 110) || (Math.abs(z - 106) < 5.6 && x >= 10 && x <= 110);
  const onBot = (Math.abs(z - 14) < 5.6 && x >= 10 && x <= 110) || (Math.abs(x - 106) < 5.6 && z >= 10 && z <= 110);

  // Diagonal River: x + z ~ 120
  const riverDist = Math.abs(x + z - MAP_SIZE) / Math.SQRT2;
  if (riverDist < 5.2 && !onTop && !onBot) {
    return {
      h: onMid ? -0.15 : -0.55,
      col: onMid ? [0.16, 0.34, 0.46] : [0.09, 0.36, 0.56],
    };
  }

  if (onMid || onTop || onBot) {
    const tile = ((Math.floor(x / 4) + Math.floor(z / 4)) & 1) === 0 ? 0.025 : 0;
    return {
      h: 0.12,
      col: [0.27 + tile, 0.29 + tile, 0.33 + tile],
    };
  }

  // Jungle floor with rich emerald gradient
  const shade = 0.03 * Math.sin(x * 0.21) * Math.cos(z * 0.21);
  return {
    h: 0.25 + shade * 2.5,
    col: [0.11 + shade, 0.26 + shade, 0.19 + shade],
  };
}

function buildTerrainVerts(grid = 48) {
  const v = [];
  const step = MAP_SIZE / grid;
  const samples = [];
  for (let gz = 0; gz <= grid; gz++) {
    const row = [];
    for (let gx = 0; gx <= grid; gx++) {
      row.push(terrainSample(gx * step, gz * step));
    }
    samples.push(row);
  }
  for (let gz = 0; gz < grid; gz++) {
    for (let gx = 0; gx < grid; gx++) {
      const x0 = gx * step, x1 = (gx + 1) * step;
      const z0 = gz * step, z1 = (gz + 1) * step;
      const s00 = samples[gz][gx];
      const s10 = samples[gz][gx + 1];
      const s11 = samples[gz + 1][gx + 1];
      const s01 = samples[gz + 1][gx];
      const c0 = [
        (s00.col[0] + s10.col[0] + s11.col[0]) / 3,
        (s00.col[1] + s10.col[1] + s11.col[1]) / 3,
        (s00.col[2] + s10.col[2] + s11.col[2]) / 3,
      ];
      const c1 = [
        (s00.col[0] + s11.col[0] + s01.col[0]) / 3,
        (s00.col[1] + s11.col[1] + s01.col[1]) / 3,
        (s00.col[2] + s11.col[2] + s01.col[2]) / 3,
      ];
      pushTri(v, [x0, s00.h, z0], [x0, s01.h, z1], [x1, s11.h, z1], c1);
      pushTri(v, [x0, s00.h, z0], [x1, s11.h, z1], [x1, s10.h, z0], c0);
    }
  }
  return new Float32Array(v);
}

const VERT_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 aCol;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uTint;

out vec3 vNormal;
out vec3 vWorldPos;
out vec3 vColor;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(mat3(uModel) * aNorm);
  vColor = aCol * uTint;
  gl_Position = uViewProj * wp;
}
`;

const FRAG_SHADER = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vWorldPos;
in vec3 vColor;

uniform vec3 uCamPos;
uniform float uEmissive;
uniform float uAlpha;

out vec4 outColor;

void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(0.45, 0.85, 0.35));
  vec3 V = normalize(uCamPos - vWorldPos);
  float ndl = max(dot(N, L), 0.0);
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(vec3(0.16, 0.20, 0.28), vec3(0.42, 0.48, 0.56), hemi);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 24.0) * 0.22;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.18;
  vec3 lit = vColor * (ambient + ndl * 0.78) + vec3(spec) + vColor * (uEmissive + rim);
  outColor = vec4(lit, uAlpha);
}
`;

export class MobaRenderer3D {
  constructor(glCanvas, overlayCanvas, minimapCanvas) {
    this.glCanvas = glCanvas;
    this.overlayCanvas = overlayCanvas;
    this.minimapCanvas = minimapCanvas;
    this.ctx2d = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.mmCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;

    this.width = 1280;
    this.height = 720;
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);

    this.camX = 60;
    this.camZ = 60;
    this.camZoom = 46;
    this.viewProj = mat4Identity();
    this.invViewProj = mat4Identity();
    this.camPos = [34, 44, 34];

    this.gl = null;
    this.program = null;
    this.meshes = {};
    this.initWebGL();
  }

  initWebGL() {
    if (!this.glCanvas) return;
    let gl = null;
    try {
      gl = this.glCanvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      gl = null;
    }
    if (!gl) return;
    this.gl = gl;

    const compile = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(sh) || 'Shader compile failed');
      }
      return sh;
    };

    const vs = compile(gl.VERTEX_SHADER, VERT_SHADER);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG_SHADER);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(prog) || 'Program link failed');
    }
    this.program = prog;
    this.uViewProj = gl.getUniformLocation(prog, 'uViewProj');
    this.uModel = gl.getUniformLocation(prog, 'uModel');
    this.uTint = gl.getUniformLocation(prog, 'uTint');
    this.uCamPos = gl.getUniformLocation(prog, 'uCamPos');
    this.uEmissive = gl.getUniformLocation(prog, 'uEmissive');
    this.uAlpha = gl.getUniformLocation(prog, 'uAlpha');

    this.meshes.terrain = this.createMesh(buildTerrainVerts(48));
    this.meshes.box = this.createMesh(buildBoxVerts());
    this.meshes.oct = this.createMesh(buildOctahedronVerts());
    this.meshes.pyramid = this.createMesh(buildPyramidVerts());
    this.meshes.disc = this.createMesh(buildDiscVerts(24));

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  createMesh(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const stride = 9 * 4;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 6 * 4);
    gl.bindVertexArray(null);
    return { vao, count: data.length / 9 };
  }

  resize(width, height) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    if (this.glCanvas) {
      this.glCanvas.width = Math.floor(this.width * this.dpr);
      this.glCanvas.height = Math.floor(this.height * this.dpr);
    }
    if (this.overlayCanvas) {
      this.overlayCanvas.width = Math.floor(this.width * this.dpr);
      this.overlayCanvas.height = Math.floor(this.height * this.dpr);
    }
    if (this.gl) {
      this.gl.viewport(0, 0, this.glCanvas.width, this.glCanvas.height);
    }
  }

  updateCamera(targetX, targetZ, zoom, instant = false) {
    this.camZoom = Math.max(26, Math.min(76, zoom));
    const tx = Math.max(12, Math.min(MAP_SIZE - 12, targetX));
    const tz = Math.max(12, Math.min(MAP_SIZE - 12, targetZ));
    if (instant) {
      this.camX = tx;
      this.camZ = tz;
    } else {
      this.camX += (tx - this.camX) * 0.14;
      this.camZ += (tz - this.camZ) * 0.14;
    }

    const eye = [
      this.camX - this.camZoom * 0.56,
      this.camZoom * 0.92,
      this.camZ - this.camZoom * 0.56,
    ];
    this.camPos = eye;
    const aspect = this.width / Math.max(1, this.height);
    const proj = mat4Perspective((42 * Math.PI) / 180, aspect, 1.0, 260.0);
    const view = mat4LookAt(eye, [this.camX, 0, this.camZ], [0, 1, 0]);
    this.viewProj = mat4Multiply(proj, view);
    this.invViewProj = mat4Invert(this.viewProj);
  }

  worldToScreen(wx, wy, wz) {
    const m = this.viewProj;
    const cx = m[0] * wx + m[4] * wy + m[8] * wz + m[12];
    const cy = m[1] * wx + m[5] * wy + m[9] * wz + m[13];
    const cw = m[3] * wx + m[7] * wy + m[11] * wz + m[15];
    if (cw <= 0.001) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    return {
      x: (ndcX * 0.5 + 0.5) * this.width,
      y: (0.5 - ndcY * 0.5) * this.height,
    };
  }

  screenToWorld(clientX, clientY) {
    const ndcX = (clientX / Math.max(1, this.width)) * 2 - 1;
    const ndcY = 1 - (clientY / Math.max(1, this.height)) * 2;
    const unproject = (ndcZ) => {
      const m = this.invViewProj;
      const x = m[0] * ndcX + m[4] * ndcY + m[8] * ndcZ + m[12];
      const y = m[1] * ndcX + m[5] * ndcY + m[9] * ndcZ + m[13];
      const z = m[2] * ndcX + m[6] * ndcY + m[10] * ndcZ + m[14];
      const w = m[3] * ndcX + m[7] * ndcY + m[11] * ndcZ + m[15];
      return [x / w, y / w, z / w];
    };
    const p0 = unproject(-1);
    const p1 = unproject(1);
    const dy = p1[1] - p0[1];
    if (Math.abs(dy) < 1e-5) return { x: this.camX, y: this.camZ };
    const t = -p0[1] / dy;
    return {
      x: Math.max(2, Math.min(MAP_SIZE - 2, p0[0] + (p1[0] - p0[0]) * t)),
      y: Math.max(2, Math.min(MAP_SIZE - 2, p0[2] + (p1[2] - p0[2]) * t)),
    };
  }

  drawMesh(mesh, model, tint, emissive = 0, alpha = 1) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.uModel, false, model);
    gl.uniform3f(this.uTint, tint[0], tint[1], tint[2]);
    gl.uniform1f(this.uEmissive, emissive);
    gl.uniform1f(this.uAlpha, alpha);
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  drawHero3D(hero, nowSec, isMine) {
    const teamCol = hero.team === 'blue' ? [0.22, 0.72, 0.98] : [0.97, 0.34, 0.48];
    const darkCol = hero.team === 'blue' ? [0.10, 0.24, 0.45] : [0.42, 0.11, 0.20];
    const goldCol = [0.98, 0.78, 0.22];
    const alpha = hero.inBrush ? 0.58 : 1.0;
    const bob = Math.sin(nowSec * 8 + hero.slot) * 0.14;
    const x = hero.x;
    const z = hero.y;
    const facing = Number.isFinite(hero.facing) ? hero.facing : (hero.team === 'blue' ? 0.785 : -2.356);
    const classIdx = typeof hero.classIdx === 'number'
      ? hero.classIdx
      : Math.max(0, ['vanguard', 'arcanist', 'marksman', 'phantom'].indexOf(hero.heroClass));
    const rot = -facing + Math.PI / 2;

    // Ground selection / team ring
    this.drawMesh(
      this.meshes.disc,
      mat4Model(x, 0.22, z, 0, isMine ? 3.9 : 3.2, 1, isMine ? 3.9 : 3.2),
      isMine ? goldCol : teamCol,
      0.55,
      isMine ? 0.52 : 0.28,
    );

    // Distinct silhouette by hero class (0: Vanguard, 1: Arcanist, 2: Marksman, 3: Phantom)
    if (classIdx === 0) {
      this.drawMesh(this.meshes.box, mat4Model(x, 1.45 + bob, z, rot, 1.75, 2.2, 1.35), darkCol, 0.05, alpha);
      this.drawMesh(this.meshes.box, mat4Model(x, 2.4 + bob, z, rot, 2.35, 0.7, 1.1), teamCol, 0.22, alpha);
      this.drawMesh(this.meshes.box, mat4Model(x, 3.0 + bob, z, rot, 0.95, 0.9, 0.95), [0.85, 0.90, 0.98], 0.15, alpha);
      const sx = x + Math.cos(facing) * 1.15;
      const sz = z + Math.sin(facing) * 1.15;
      this.drawMesh(this.meshes.box, mat4Model(sx, 1.75 + bob, sz, rot, 1.8, 2.2, 0.28), teamCol, 0.42, alpha);
    } else if (classIdx === 1) {
      this.drawMesh(this.meshes.pyramid, mat4Model(x, 1.75 + bob, z, rot, 1.8, 3.1, 1.8), darkCol, 0.12, alpha);
      this.drawMesh(this.meshes.oct, mat4Model(x, 3.6 + bob * 1.6, z, nowSec * 2.2, 0.95, 0.95, 0.95), [0.68, 0.55, 0.99], 0.65, alpha);
      const ox = x + Math.cos(facing + 0.5) * 1.4;
      const oz = z + Math.sin(facing + 0.5) * 1.4;
      this.drawMesh(this.meshes.oct, mat4Model(ox, 2.5 + Math.sin(nowSec * 5) * 0.25, oz, nowSec * 3, 0.65, 0.65, 0.65), teamCol, 0.8, alpha);
    } else if (classIdx === 2) {
      this.drawMesh(this.meshes.box, mat4Model(x, 1.55 + bob, z, rot, 1.15, 2.3, 1.0), teamCol, 0.2, alpha);
      this.drawMesh(this.meshes.box, mat4Model(x, 2.95 + bob, z, rot, 0.85, 0.85, 0.85), [0.92, 0.94, 0.98], 0.15, alpha);
      const bx = x + Math.cos(facing) * 1.25;
      const bz = z + Math.sin(facing) * 1.25;
      this.drawMesh(this.meshes.box, mat4Model(bx, 1.9 + bob, bz, rot, 2.4, 0.28, 0.32), goldCol, 0.6, alpha);
    } else {
      this.drawMesh(this.meshes.pyramid, mat4Model(x, 1.35 + bob, z, rot, 1.45, 2.1, 1.45), [0.14, 0.15, 0.24], 0.12, alpha);
      this.drawMesh(this.meshes.oct, mat4Model(x, 2.6 + bob, z, rot, 0.9, 0.8, 0.9), teamCol, 0.5, alpha);
      for (const side of [-1, 1]) {
        const bx = x + Math.cos(facing + side * 0.7) * 1.3;
        const bz = z + Math.sin(facing + side * 0.7) * 1.3;
        this.drawMesh(this.meshes.box, mat4Model(bx, 1.55 + bob, bz, rot + side * 0.3, 0.24, 0.24, 1.9), [0.95, 0.42, 0.95], 0.85, alpha);
      }
    }

    // Active shield bubble
    if (hero.shield > 0) {
      this.drawMesh(this.meshes.oct, mat4Model(x, 1.9, z, nowSec * 1.5, 3.1, 3.1, 3.1), [0.82, 0.95, 1.0], 0.6, 0.24);
    }
    // Stun indicator halo
    if (hero.stunned) {
      this.drawMesh(this.meshes.oct, mat4Model(x, 4.4, z, nowSec * 6, 1.1, 0.4, 1.1), goldCol, 0.9, 0.9);
    }
  }

  render(world, uiState, nowSec) {
    if (this.gl && this.program) {
      this.renderWebGL(world, uiState, nowSec);
    }
    if (this.ctx2d) {
      this.renderOverlay2D(world, uiState, nowSec);
    }
    if (this.mmCtx) {
      this.renderMinimap(world, uiState);
    }
  }

  renderWebGL(world, uiState, nowSec) {
    const gl = this.gl;
    gl.clearColor(0.04, 0.06, 0.11, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.program);

    gl.uniformMatrix4fv(this.uViewProj, false, this.viewProj);
    gl.uniform3f(this.uCamPos, this.camPos[0], this.camPos[1], this.camPos[2]);

    // 1. Terrain
    this.drawMesh(this.meshes.terrain, mat4Identity(), [1, 1, 1], 0.0, 1.0);

    // 2. Jungle brush patches & props
    for (let i = 0; i < BRUSH_ZONES.length; i++) {
      const b = BRUSH_ZONES[i];
      for (let t = 0; t < 5; t++) {
        const ang = (t / 5) * Math.PI * 2 + i;
        const ox = b.x + Math.cos(ang) * (b.r * 0.42);
        const oz = b.y + Math.sin(ang) * (b.r * 0.42);
        const sway = Math.sin(nowSec * 2 + t + i) * 0.06;
        this.drawMesh(
          this.meshes.pyramid,
          mat4Model(ox, 1.15, oz, ang + sway, 2.3, 2.2, 2.3),
          [0.09, 0.44, 0.24],
          0.06,
          0.92,
        );
      }
    }
    for (let i = 0; i < JUNGLE_PROPS.length; i++) {
      const p = JUNGLE_PROPS[i];
      if (p.kind === 'pine') {
        this.drawMesh(this.meshes.box, mat4Model(p.x, 1.0, p.y, 0, 0.7, 2.0, 0.7), [0.32, 0.22, 0.16], 0, 1);
        this.drawMesh(this.meshes.pyramid, mat4Model(p.x, 2.8, p.y, i, p.s, p.s * 1.35, p.s), [0.10, 0.34, 0.24], 0.04, 1);
      } else {
        this.drawMesh(this.meshes.oct, mat4Model(p.x, 1.3, p.y, i * 0.7, p.s * 1.1, p.s * 0.9, p.s), [0.24, 0.29, 0.38], 0.06, 1);
      }
    }

    // 3. Structures (Turrets & Nexuses)
    const structures = world?.structures ?? [];
    for (let i = 0; i < STRUCTURE_COORDS.length; i++) {
      const sc = STRUCTURE_COORDS[i];
      const st = structures[i];
      const alive = !st || st.hp > 0;
      const teamCol = sc.team === 'blue' ? [0.22, 0.76, 1.0] : [1.0, 0.32, 0.48];
      const baseCol = [0.25, 0.29, 0.37];

      if (sc.kind === 'nexus') {
        this.drawMesh(this.meshes.box, mat4Model(sc.x, 0.7, sc.y, Math.PI / 4, 6.4, 1.2, 6.4), baseCol, 0.05, 1);
        if (alive) {
          const hover = 4.2 + Math.sin(nowSec * 2.4) * 0.45;
          this.drawMesh(this.meshes.oct, mat4Model(sc.x, hover, sc.y, nowSec * 0.9, 4.2, 5.4, 4.2), teamCol, 0.65, 1);
          const shielded = sc.team === 'blue' ? world?.blueNexusShielded : world?.redNexusShielded;
          if (shielded) {
            this.drawMesh(
              this.meshes.oct,
              mat4Model(sc.x, 3.8, sc.y, -nowSec * 0.5, 7.6, 7.2, 7.6),
              [0.98, 0.84, 0.36],
              0.5,
              0.22,
            );
          }
        }
      } else {
        this.drawMesh(this.meshes.box, mat4Model(sc.x, 0.8, sc.y, 0, 3.8, 1.5, 3.8), baseCol, 0.04, 1);
        if (alive) {
          this.drawMesh(this.meshes.box, mat4Model(sc.x, 2.9, sc.y, Math.PI / 4, 2.3, 3.8, 2.3), [0.34, 0.39, 0.48], 0.05, 1);
          this.drawMesh(
            this.meshes.oct,
            mat4Model(sc.x, 5.9 + Math.sin(nowSec * 3.2 + i) * 0.25, sc.y, nowSec * 1.4, 2.1, 2.6, 2.1),
            teamCol,
            0.7,
            1,
          );
        }
      }
    }

    // 4. Minions
    const minions = world?.minions ?? [];
    for (let i = 0; i < minions.length; i++) {
      const m = minions[i];
      const col = m.team === 'blue' ? [0.24, 0.68, 0.96] : [0.96, 0.30, 0.44];
      const bob = Math.sin(nowSec * 10 + m.id) * 0.08;
      if (m.ranged) {
        this.drawMesh(this.meshes.pyramid, mat4Model(m.x, 0.95 + bob, m.y, nowSec, 1.35, 1.85, 1.35), col, 0.25, 1);
      } else {
        this.drawMesh(this.meshes.box, mat4Model(m.x, 0.85 + bob, m.y, 0, 1.35, 1.4, 1.35), col, 0.2, 1);
      }
    }

    // 5. Heroes
    const heroes = world?.heroes ?? [];
    for (let i = 0; i < heroes.length; i++) {
      const h = heroes[i];
      if (!h.alive) continue;
      this.drawHero3D(h, nowSec, uiState.mySlot === h.slot);
    }

    // 6. Skill Projectiles & AoE VFX
    const effects = world?.effects ?? [];
    for (let i = 0; i < effects.length; i++) {
      const e = effects[i];
      const col =
        e.skillSlot === 3
          ? [1.0, 0.78, 0.22]
          : e.team === 'blue'
            ? [0.35, 0.86, 1.0]
            : [1.0, 0.36, 0.56];
      if (e.kind === 2 || e.kind === 3) {
        // Expanding AoE shockwave / dash burst disc
        const radius = Math.max(1.5, Math.abs(e.dx)) * (0.45 + e.progress * 0.65);
        this.drawMesh(
          this.meshes.disc,
          mat4Model(e.x, 0.35 + e.progress * 0.4, e.y, nowSec * 3, radius * 2, 1, radius * 2),
          col,
          0.95,
          Math.max(0.08, (1 - e.progress) * 0.68),
        );
      } else {
        // Projectile / auto / turret laser orb
        const sz = e.kind === 4 ? 1.55 : e.kind === 1 ? 1.35 : 0.85;
        this.drawMesh(
          this.meshes.oct,
          mat4Model(e.x, 1.8, e.y, nowSec * 8, sz, sz, sz),
          e.kind === 4 ? [1.0, 0.85, 0.35] : col,
          1.1,
          0.95,
        );
      }
    }

    // 7. Click-move indicator ring
    if (uiState.moveMarker && nowSec - uiState.moveMarker.at < 0.75) {
      const t = (nowSec - uiState.moveMarker.at) / 0.75;
      const r = 3.6 * (1 - t * 0.55);
      this.drawMesh(
        this.meshes.disc,
        mat4Model(uiState.moveMarker.x, 0.28, uiState.moveMarker.y, 0, r, 1, r),
        [0.25, 0.95, 0.62],
        0.9,
        (1 - t) * 0.7,
      );
    }
  }

  renderOverlay2D(world, uiState, nowSec) {
    const ctx = this.ctx2d;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    // Fallback flat rift backdrop when WebGL2 is unavailable (e.g. headless DOM tests)
    if (!this.gl) {
      ctx.fillStyle = '#0c1626';
      ctx.fillRect(0, 0, this.width, this.height);
    }

    const heroes = world?.heroes ?? [];
    const metaHeroes = uiState.metaHeroes ?? [];
    const myHero = uiState.mySlot !== null ? heroes[uiState.mySlot] : null;

    // 1. Skill aiming indicator on ground
    if (myHero && myHero.alive && uiState.aimingSkill !== null) {
      const sk = uiState.aimingSkill;
      const range = HERO_CLASS_RANGES[myHero.classIdx]?.[sk] ?? 14;
      const radius = HERO_SKILL_RADII[myHero.classIdx]?.[sk] ?? 3;
      const origin = this.worldToScreen(myHero.x, 0.3, myHero.y);
      const dx = uiState.aimWorld.x - myHero.x;
      const dy = uiState.aimWorld.y - myHero.y;
      const d = Math.hypot(dx, dy) || 1;
      const clampedD = Math.min(range, d);
      const tx = myHero.x + (dx / d) * clampedD;
      const ty = myHero.y + (dy / d) * clampedD;
      const tip = this.worldToScreen(tx, 0.3, ty);

      if (origin && tip) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(tip.x, tip.y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, Math.max(12, radius * 6), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 2. Enemy turret range danger ring when myHero approaches
    const structures = world?.structures ?? [];
    for (let i = 0; i < STRUCTURE_COORDS.length; i++) {
      const sc = STRUCTURE_COORDS[i];
      const st = structures[i];
      if (!st || st.hp <= 0) continue;

      if (myHero && myHero.alive && sc.team !== myHero.team) {
        const distToSt = Math.hypot(myHero.x - sc.x, myHero.y - sc.y);
        if (distToSt < sc.range + 9) {
          ctx.beginPath();
          for (let s = 0; s <= 32; s++) {
            const ang = (s / 32) * Math.PI * 2;
            const p = this.worldToScreen(sc.x + Math.cos(ang) * sc.range, 0.3, sc.y + Math.sin(ang) * sc.range);
            if (!p) continue;
            if (s === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.strokeStyle = distToSt <= sc.range ? 'rgba(251, 113, 133, 0.85)' : 'rgba(251, 191, 36, 0.42)';
          ctx.lineWidth = distToSt <= sc.range ? 2.5 : 1.5;
          ctx.stroke();
        }
      }

      // Floating structure HP bar
      const pos = this.worldToScreen(sc.x, sc.kind === 'nexus' ? 7.8 : 7.4, sc.y);
      if (pos && pos.x > -40 && pos.x < this.width + 40 && pos.y > -20 && pos.y < this.height + 20) {
        const bw = sc.kind === 'nexus' ? 88 : 62;
        const bh = 8;
        const bx = pos.x - bw / 2;
        const by = pos.y - bh / 2;
        ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        const pct = Math.max(0, Math.min(1, st.hp / Math.max(1, st.maxHp)));
        ctx.fillStyle = sc.team === 'blue' ? '#38bdf8' : '#fb7185';
        ctx.fillRect(bx, by, bw * pct, bh);
        const shielded = sc.kind === 'nexus' && (sc.team === 'blue' ? world.blueNexusShielded : world.redNexusShielded);
        if (shielded) {
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(bx - 2, by - 2, bw + 4, bh + 4);
        }
      }
    }

    // 3. Minion micro HP bars
    const minions = world?.minions ?? [];
    for (let i = 0; i < minions.length; i++) {
      const m = minions[i];
      const pos = this.worldToScreen(m.x, 2.3, m.y);
      if (!pos || pos.x < -10 || pos.x > this.width + 10 || pos.y < -10 || pos.y > this.height + 10) continue;
      const bw = 22;
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.fillRect(pos.x - bw / 2, pos.y, bw, 3.5);
      ctx.fillStyle = m.team === 'blue' ? '#60a5fa' : '#f43f5e';
      ctx.fillRect(pos.x - bw / 2, pos.y, (bw * m.hpPct) / 100, 3.5);
    }

    // 4. Floating Hero HP bars, Level badges, and Name/Controller tags
    for (let i = 0; i < heroes.length; i++) {
      const h = heroes[i];
      if (!h.alive) continue;
      const pos = this.worldToScreen(h.x, 4.7, h.y);
      if (!pos || pos.x < -60 || pos.x > this.width + 60 || pos.y < -30 || pos.y > this.height + 30) continue;

      const meta = metaHeroes[i];
      const isMine = uiState.mySlot === i;
      const bw = 66;
      const bh = 8;
      const bx = pos.x - bw / 2;
      const by = pos.y;

      // Name + controller badge
      const label = meta?.displayName ?? `Hero #${i + 1}`;
      const tag = isMine
        ? uiState.msg.youTag
        : meta?.controller === 'agent'
          ? uiState.msg.aiTag
          : meta?.controller === 'bot'
            ? uiState.msg.botTag
            : '';
      ctx.font = '700 11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(2, 6, 23, 0.78)';
      ctx.fillText(tag ? `[${tag}] ${label}` : label, pos.x + 1, by - 5);
      ctx.fillStyle = isMine ? '#fde047' : h.team === 'blue' ? '#bae6fd' : '#fecdd3';
      ctx.fillText(tag ? `[${tag}] ${label}` : label, pos.x, by - 6);

      // Bar background
      ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);

      // HP fill
      const pct = Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp)));
      ctx.fillStyle = isMine ? '#34d399' : h.team === 'blue' ? '#38bdf8' : '#fb7185';
      ctx.fillRect(bx, by, bw * pct, bh);

      // Shield overlay
      if (h.shield > 0) {
        const sp = Math.min(1, h.shield / Math.max(1, h.maxHp));
        ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
        ctx.fillRect(bx + bw * (1 - sp), by, bw * sp, bh);
      }

      // Level pill on left
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(bx - 17, by - 2, 15, 12);
      ctx.strokeStyle = isMine ? '#fbbf24' : 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx - 17, by - 2, 15, 12);
      ctx.font = '800 9px -apple-system, sans-serif';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(String(h.level), bx - 9.5, by + 7);
    }

    ctx.restore();
  }

  renderMinimap(world, uiState) {
    const ctx = this.mmCtx;
    const size = this.minimapCanvas.width;
    const scale = size / MAP_SIZE;
    const toMm = (wx, wy) => ({ x: wx * scale, y: (MAP_SIZE - wy) * scale });

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0c1a16';
    ctx.fillRect(0, 0, size, size);

    // Draw lanes
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    // Mid
    const b0 = toMm(14, 14), r0 = toMm(106, 106), tl = toMm(14, 106), br = toMm(106, 14);
    ctx.moveTo(b0.x, b0.y); ctx.lineTo(r0.x, r0.y);
    // Top
    ctx.moveTo(b0.x, b0.y); ctx.lineTo(tl.x, tl.y); ctx.lineTo(r0.x, r0.y);
    // Bot
    ctx.moveTo(b0.x, b0.y); ctx.lineTo(br.x, br.y); ctx.lineTo(r0.x, r0.y);
    ctx.stroke();

    // River
    ctx.strokeStyle = 'rgba(14, 116, 144, 0.72)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    const rv1 = toMm(18, 102), rv2 = toMm(102, 18);
    ctx.moveTo(rv1.x, rv1.y); ctx.lineTo(rv2.x, rv2.y);
    ctx.stroke();

    // Structures
    const structures = world?.structures ?? [];
    for (let i = 0; i < STRUCTURE_COORDS.length; i++) {
      const sc = STRUCTURE_COORDS[i];
      if (structures[i] && structures[i].hp <= 0) continue;
      const p = toMm(sc.x, sc.y);
      ctx.fillStyle = sc.team === 'blue' ? '#38bdf8' : '#fb7185';
      const r = sc.kind === 'nexus' ? 5.5 : 3.5;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }

    // Minions
    for (const m of world?.minions ?? []) {
      const p = toMm(m.x, m.y);
      ctx.fillStyle = m.team === 'blue' ? '#93c5fd' : '#fda4af';
      ctx.fillRect(p.x - 1.2, p.y - 1.2, 2.4, 2.4);
    }

    // Heroes
    for (const h of world?.heroes ?? []) {
      if (!h.alive) continue;
      const p = toMm(h.x, h.y);
      const isMine = uiState.mySlot === h.slot;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isMine ? 4.6 : 3.4, 0, Math.PI * 2);
      ctx.fillStyle = isMine ? '#fde047' : h.team === 'blue' ? '#38bdf8' : '#fb7185';
      ctx.fill();
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Camera viewport box
    const camP = toMm(this.camX, this.camZ);
    const boxW = this.camZoom * 0.9 * scale;
    const boxH = this.camZoom * 0.62 * scale;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 1;
    ctx.strokeRect(camP.x - boxW / 2, camP.y - boxH / 2, boxW, boxH);
  }
}
