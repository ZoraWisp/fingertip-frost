// 指尖冰雪 · 渲染核心：背景合成 + 小冰花群（每片轮廓清晰的六瓣冰晶聚成一团）+ 辉光 + 氛围雪
// 正交相机：世界单位 = CSS 像素，掌心坐标直接映射
import * as THREE from '../libs/three/three.module.js';

const FLAKE_N = 240;    // 冰花群：每片自带清晰六瓣轮廓
const SPARK_N = 60;     // 群内微光点（加色闪烁）
const AMBIENT_N = 340;  // 暴雪级氛围飘雪（保留）

// ---------- 工具 ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOutSine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 贴图图集：3 款小冰花造型 + 柔光点 ----------
function drawSnowflakeSprite(ctx, cx, cy, R, seedRnd, style) {
  const rot0 = seedRnd() * 6.2831853;

  // 底部柔光晕
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.22);
  glow.addColorStop(0, 'rgba(190, 228, 255, 0.30)');
  glow.addColorStop(0.55, 'rgba(170, 215, 255, 0.10)');
  glow.addColorStop(1, 'rgba(170, 215, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.22, 0, 6.2831853);
  ctx.fill();

  // 中心六角核
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot0);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.2831853;
    const px = Math.cos(a) * R * 0.16, py = Math.sin(a) * R * 0.16;
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(235, 248, 255, 0.95)';
  ctx.fill();

  const armW = R * (style === 2 ? 0.045 : 0.062);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.2831853;
    const dx = Math.cos(a), dy = Math.sin(a);
    const tipT = style === 2 ? 0.92 : 1.0;

    // 主枝
    ctx.beginPath();
    ctx.moveTo(dx * R * 0.10, dy * R * 0.10);
    ctx.lineTo(dx * R * tipT, dy * R * tipT);
    ctx.lineWidth = armW;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(240, 250, 255, 0.98)';
    ctx.stroke();

    // 主枝上的菱形冰棱（高光）
    ctx.beginPath();
    ctx.moveTo(dx * R * 0.42, dy * R * 0.42);
    ctx.lineTo(dx * R * 0.52 + (-dy) * armW * 1.4, dy * R * 0.52 + dx * armW * 1.4);
    ctx.lineTo(dx * R * 0.62, dy * R * 0.62);
    ctx.lineTo(dx * R * 0.52 - (-dy) * armW * 1.4, dy * R * 0.52 - dx * armW * 1.4);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fill();

    // 人字短枝（2-3 对）
    const tiers = style === 0 ? [0.40, 0.62, 0.82]
                : style === 1 ? [0.34, 0.58, 0.80]
                : [0.46, 0.74];
    for (const t of tiers) {
      const L = R * 0.26 * (1 - t * 0.52);
      const side = t * 100 % 2 < 1 ? 1 : 1; // 两层对称
      for (const s of [-1, 1]) {
        const ca = Math.cos(a + s * 0.60), cd = Math.sin(a + s * 0.60);
        ctx.beginPath();
        ctx.moveTo(dx * R * t, dy * R * t);
        ctx.lineTo(dx * R * t + ca * L, dy * R * t + cd * L);
        ctx.lineWidth = armW * 0.72;
        ctx.stroke();
      }
    }

    // 枝端小 V
    ctx.beginPath();
    ctx.moveTo(dx * R * tipT, dy * R * tipT);
    ctx.lineTo(dx * R * (tipT - 0.10) + Math.cos(a - 0.5) * R * 0.12,
               dy * R * (tipT - 0.10) + Math.sin(a - 0.5) * R * 0.12);
    ctx.moveTo(dx * R * tipT, dy * R * tipT);
    ctx.lineTo(dx * R * (tipT - 0.10) + Math.cos(a + 0.5) * R * 0.12,
               dy * R * (tipT - 0.10) + Math.sin(a + 0.5) * R * 0.12);
    ctx.lineWidth = armW * 0.6;
    ctx.stroke();
  }
  ctx.restore();

  // 枝端微光
  for (let i = 0; i < 6; i++) {
    const a = rot0 + (i / 6) * 6.2831853;
    const px = cx + Math.cos(a) * R * 1.02;
    const py = cy + Math.sin(a) * R * 1.02;
    const g2 = ctx.createRadialGradient(px, py, 0, px, py, R * 0.14);
    g2.addColorStop(0, 'rgba(255,255,255,0.85)');
    g2.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(px, py, R * 0.14, 0, 6.2831853);
    ctx.fill();
  }
}

function makeFrostAtlas() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const tile = size / 2;
  const pos = (v) => [(v % 2) * tile + tile / 2, Math.floor(v / 2) * tile + tile / 2];

  // tile 0/1/2：三款冰花
  for (const v of [0, 1, 2]) {
    const [x, y] = pos(v);
    drawSnowflakeSprite(ctx, x, y, tile * 0.40, mulberry32(7000 + v * 131), v);
  }
  // tile 3：柔光点（氛围雪 / 微光用）
  {
    const [x, y] = pos(3);
    const g = ctx.createRadialGradient(x, y, 0, x, y, tile * 0.44);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.38)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, tile * 0.44, 0, 6.2831853);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// ---------- 冰花群着色器（整团旋转 + 每片自转 + 炸散重聚） ----------
const FLAKE_VERT = /* glsl */ `
precision highp float;
attribute vec2  aLocal;   // 云内偏移（单位空间）
attribute vec4  aSeed;
attribute float aTex;     // 0..2 冰花造型, 3 光点
attribute float aRel;     // 相对尺寸（×uScale）
attribute float aRotSpd;  // 自转速度

uniform float uTime;
uniform vec2  uCenter;
uniform float uScale;
uniform float uSpin;
uniform float uBurst;
uniform float uBurstAge;
uniform float uDpr;

varying vec2  vTile;
varying float vAlpha;
varying float vRot;
varying float vTex;

const float PI = 6.28318530718;

mat2 rot(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }

void main() {
  // 云内位置：整体自旋 + 每片缓慢游移
  vec2 orbit = 0.055 * vec2(
    sin(uTime * (0.5 + aSeed.x * 0.7) + aSeed.y * PI),
    cos(uTime * (0.4 + aSeed.z * 0.6) + aSeed.w * PI)
  );
  vec2 local = aLocal + orbit;

  // 炸散：每片沿自身方向飞出 + 翻滚坠落
  if (uBurst > 0.001) {
    vec2 bd = normalize(aLocal + (aSeed.xy - 0.5) * 0.8 + vec2(0.0001));
    vec2 burstOff = bd * (0.9 + aSeed.w * 1.9) * uBurst;
    burstOff.y -= (0.30 + aSeed.z * 0.55) * uBurstAge * uBurst * 0.85;
    burstOff += vec2(-bd.y, bd.x) * uBurst * (aSeed.x - 0.5) * 0.8;
    local += burstOff;
  }

  vec2 world = uCenter + rot(uSpin) * local * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 0.0, 1.0);

  float breathe = 1.0 + 0.06 * sin(uTime * (1.0 + aSeed.y * 1.2) + aSeed.z * PI);
  gl_PointSize = clamp(uScale * aRel * breathe * uDpr, 6.0 * uDpr, 110.0 * uDpr);

  vRot = aSeed.w * PI + uTime * aRotSpd + uBurst * uBurstAge * (1.6 + aSeed.x * 2.4);
  vAlpha = 0.78 + 0.18 * aSeed.z;
  vTex = aTex;
  vTile = vec2(mod(aTex, 2.0) * 0.5, floor(aTex / 2.0) * 0.5);
}
`;

const FLAKE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
varying vec2  vTile;
varying float vAlpha;
varying float vRot;
varying float vTex;

void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float ca = cos(vRot), sa = sin(vRot);
  pc = vec2(pc.x * ca - pc.y * sa, pc.x * sa + pc.y * ca);
  vec4 tex = texture2D(uMap, vTile + (pc + 0.5) * 0.5);
  float a = tex.a * vAlpha;
  if (a < 0.01) discard;
  vec3 col = tex.rgb;
  if (vTex < 2.5) col = mix(col, vec3(0.62, 0.86, 1.0), 0.22); // 冰花淡蓝染色
  gl_FragColor = vec4(col, a);
}
`;

// ---------- 群内微光着色器（加色闪烁） ----------
const SPARK_VERT = /* glsl */ `
precision highp float;
attribute vec2  aLocal;
attribute vec4  aSeed;
uniform float uTime;
uniform vec2  uCenter;
uniform float uScale;
uniform float uSpin;
uniform float uBurst;
uniform float uBurstAge;
uniform float uDpr;
varying vec2  vTile;
varying float vAlpha;
const float PI = 6.28318530718;
mat2 rot(float a) { return mat2(cos(a), -sin(a), sin(a), cos(a)); }
void main() {
  vec2 orbit = 0.09 * vec2(
    sin(uTime * (0.8 + aSeed.x) + aSeed.y * PI),
    cos(uTime * (0.7 + aSeed.z) + aSeed.w * PI)
  );
  vec2 local = aLocal + orbit;
  if (uBurst > 0.001) {
    vec2 bd = normalize(aLocal + (aSeed.xy - 0.5) * 0.8 + vec2(0.0001));
    vec2 burstOff = bd * (1.1 + aSeed.w * 2.1) * uBurst;
    burstOff.y -= (0.3 + aSeed.z * 0.5) * uBurstAge * uBurst * 0.9;
    local += burstOff;
  }
  vec2 world = uCenter + rot(uSpin * 1.15) * local * uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 0.0, 1.0);
  float tw = pow(0.5 + 0.5 * sin(uTime * (2.0 + aSeed.y * 3.0) + aSeed.x * PI), 2.0);
  gl_PointSize = clamp(uScale * (0.05 + aSeed.w * 0.06) * uDpr, 3.0 * uDpr, 40.0 * uDpr);
  vAlpha = (0.25 + 0.55 * tw) * mix(1.0, 1.4, uBurst);
  vTile = vec2(0.5, 0.5); // tile 3 光点
}
`;
const SPARK_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
varying vec2  vTile;
varying float vAlpha;
void main() {
  vec4 tex = texture2D(uMap, vTile + gl_PointCoord * 0.5);
  float a = tex.a * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.72, 0.90, 1.0) * a, a);
}
`;

// ---------- 背景着色器（cover + 视差 + 呼吸 + 冷调） ----------
const BG_VERT = /* glsl */ `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BG_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec2  uCover;
uniform float uZoom;
uniform vec2  uPan;
varying vec2  vUv;

void main() {
  vec2 uv2 = (vUv - 0.5) * uCover / uZoom + 0.5 + uPan;
  vec3 col = texture2D(uMap, uv2).rgb;
  col *= 1.05;
  col = mix(col, col * vec3(0.96, 1.0, 1.07), 0.30);   // 冷调
  col += vec3(0.002, 0.005, 0.012);
  gl_FragColor = vec4(col, 1.0);
}
`;

// ---------- 中心辉光着色器 ----------
const GLOW_FRAG = /* glsl */ `
precision highp float;
uniform vec3  uColor;
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(smoothstep(1.0, 0.0, d), 2.3) * uAlpha;
  gl_FragColor = vec4(uColor * a, a);
}
`;

// ---------- 霜影衬底 ----------
const FROST_FRAG = /* glsl */ `
precision highp float;
uniform float uAlpha;
uniform vec3  uColor;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  float a = pow(smoothstep(1.0, 0.0, d), 1.8) * uAlpha;
  gl_FragColor = vec4(uColor, a);
}
`;

// ---------- 氛围雪着色器（背景保留） ----------
const AMBIENT_VERT = /* glsl */ `
precision highp float;
attribute vec4 aSeed;
uniform float uTime;
uniform float uHalfW;
uniform float uHalfH;
uniform float uDpr;
varying vec2  vTile;
varying float vAlpha;
const float PI = 6.28318530718;
void main() {
  float xRange = uHalfW + 4.0;
  float yRange = uHalfH + 4.0;
  float fall = 52.0 + aSeed.w * 48.0;   // 暴雪：急速下坠
  float y = yRange - mod(aSeed.y * 2.0 * yRange + uTime * fall, 2.0 * yRange);
  float wind = sin(uTime * 0.7) * 6.0 + 10.0;  // 暴雪横向风
  float x = (aSeed.x * 2.0 - 1.0) * xRange
          + sin(uTime * (1.6 + aSeed.z * 2.0) + aSeed.w * PI) * 2.2
          + (yRange - y) / (2.0 * yRange) * wind;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, 2.0, 1.0);
  float v = aSeed.z < 0.16 ? 3.0 : floor(aSeed.z * 2.2);  // 暴雪以雪花为主，少量光点
  vTile = vec2(mod(v, 2.0) * 0.5, floor(v / 2.0) * 0.5);
  vAlpha = 0.5 + aSeed.w * 0.34;
  gl_PointSize = (v < 0.5 ? (20.0 + aSeed.w * 15.0) : (6.5 + aSeed.w * 7.0)) * uDpr;
}
`;
const AMBIENT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform float uTime;
varying vec2  vTile;
varying float vAlpha;
void main() {
  vec2 pc = gl_PointCoord - 0.5;
  float ca = cos(uTime * 0.4), sa = sin(uTime * 0.4);
  pc = vec2(pc.x * ca - pc.y * sa, pc.x * sa + pc.y * ca);
  vec4 tex = texture2D(uMap, vTile + (pc + 0.5) * 0.5);
  float a = tex.a * vAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.90, 0.95, 1.0) * a, a);
}
`;

// ---------- 主场景 ----------
export class FrostScene {
  constructor(canvas) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setClearColor(0x0a1018, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 60);
    this.camera.position.z = 20;

    this.atlas = makeFrostAtlas();

    this.halfW = 1;
    this.halfH = 1;
    this.uScale = 130;
    this.pos = new THREE.Vector2(0, 0);
    this.prevPos = new THREE.Vector2(0, 0);
    this.vel = new THREE.Vector2(0, 0);
    this.spin = 0;
    this.time = 0;
    this.burst = { phase: 'idle', t: 0, age: 0 };
    this.burstKick = 0;

    this._buildBackground();
    this._buildGlow();
    this._buildFlakes();
    this._buildSparks();
    this._buildAmbient();

    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.pos.set(0, this.halfH * 0.05);
  }

  _buildBackground() {
    const loader = new THREE.TextureLoader();
    this.bgTex = loader.load('./assets/bg-winter.jpg');
    this.bgTex.colorSpace = THREE.NoColorSpace;
    this.bgTex.minFilter = THREE.LinearFilter;
    this.bgTex.wrapS = this.bgTex.wrapT = THREE.ClampToEdgeWrapping;
    this.uniformsBg = {
      uMap: { value: this.bgTex },
      uCover: { value: new THREE.Vector2(1, 1) },
      uZoom: { value: 1.0 },
      uPan: { value: new THREE.Vector2(0, 0) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniformsBg,
      vertexShader: BG_VERT,
      fragmentShader: BG_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.bg.position.z = -10;
    this.bg.renderOrder = 0;
    this.bg.frustumCulled = false;
    this.scene.add(this.bg);
  }

  _buildGlow() {
    const geo = new THREE.PlaneGeometry(2, 2);
    {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(0.05, 0.13, 0.26) },
          uAlpha: { value: 0.30 },
        },
        vertexShader: BG_VERT,
        fragmentShader: FROST_FRAG,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      this.frostBase = new THREE.Mesh(geo, mat);
      this.frostBase.renderOrder = 1;
      this.frostBase.frustumCulled = false;
      this.scene.add(this.frostBase);
    }
    const mk = (color, alpha, order) => {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(color[0], color[1], color[2]) },
          uAlpha: { value: alpha },
        },
        vertexShader: BG_VERT,
        fragmentShader: GLOW_FRAG,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = order;
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.glowOuter = mk([0.50, 0.78, 1.0], 0.14, 2);
    this.glowInner = mk([0.80, 0.92, 1.0], 0.15, 2);
  }

  _buildFlakes() {
    const n = FLAKE_N;
    const pos = new Float32Array(n * 3);
    const local = new Float32Array(n * 2);
    const seed = new Float32Array(n * 4);
    const tex = new Float32Array(n);
    const rel = new Float32Array(n);
    const rotSpd = new Float32Array(n);

    const rnd = mulberry32(20261209);
    for (let i = 0; i < n; i++) {
      // 云状分布：中心密、外围疏
      const r = Math.pow(rnd(), 0.62);
      const a = rnd() * 6.2831853;
      local[i * 2] = Math.cos(a) * r;
      local[i * 2 + 1] = Math.sin(a) * r * 0.92;

      seed[i * 4] = Math.random();
      seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();

      tex[i] = Math.floor(rnd() * 3);          // 三款造型混排
      rel[i] = 0.14 + Math.pow(rnd(), 1.4) * 0.17;  // 相对尺寸 0.14~0.31
      rotSpd[i] = (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.65);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('aTex', new THREE.BufferAttribute(tex, 1));
    geo.setAttribute('aRel', new THREE.BufferAttribute(rel, 1));
    geo.setAttribute('aRotSpd', new THREE.BufferAttribute(rotSpd, 1));

    this.uniformsFlakes = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uScale: { value: this.uScale },
      uSpin: { value: 0 },
      uBurst: { value: 0 },
      uBurstAge: { value: 0 },
      uDpr: { value: this.dpr },
      uMap: { value: this.atlas },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniformsFlakes,
      vertexShader: FLAKE_VERT,
      fragmentShader: FLAKE_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.flakes = new THREE.Points(geo, mat);
    this.flakes.frustumCulled = false;
    this.flakes.renderOrder = 3;
    this.scene.add(this.flakes);
  }

  _buildSparks() {
    const n = SPARK_N;
    const pos = new Float32Array(n * 3);
    const local = new Float32Array(n * 2);
    const seed = new Float32Array(n * 4);
    const rnd = mulberry32(88881);
    for (let i = 0; i < n; i++) {
      const r = 0.15 + Math.pow(rnd(), 0.7) * 0.85;
      const a = rnd() * 6.2831853;
      local[i * 2] = Math.cos(a) * r;
      local[i * 2 + 1] = Math.sin(a) * r * 0.92;
      seed[i * 4] = Math.random();
      seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aLocal', new THREE.BufferAttribute(local, 2));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.uniformsSparks = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector2(0, 0) },
      uScale: { value: this.uScale },
      uSpin: { value: 0 },
      uBurst: { value: 0 },
      uBurstAge: { value: 0 },
      uDpr: { value: this.dpr },
      uMap: { value: this.atlas },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniformsSparks,
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    this.sparks = new THREE.Points(geo, mat);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 4;
    this.scene.add(this.sparks);
  }

  _buildAmbient() {
    const n = AMBIENT_N;
    const pos = new Float32Array(n * 3);
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      seed[i * 4] = Math.random();
      seed[i * 4 + 1] = Math.random();
      seed[i * 4 + 2] = Math.random();
      seed[i * 4 + 3] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    this.uniformsAmbient = {
      uTime: { value: 0 },
      uHalfW: { value: 1 },
      uHalfH: { value: 1 },
      uDpr: { value: this.dpr },
      uMap: { value: this.atlas },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniformsAmbient,
      vertexShader: AMBIENT_VERT,
      fragmentShader: AMBIENT_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.ambient = new THREE.Points(geo, mat);
    this.ambient.frustumCulled = false;
    this.ambient.renderOrder = 6;
    this.scene.add(this.ambient);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.halfW = w / 2;
    this.halfH = h / 2;
    this.renderer.setSize(w, h, false);
    this.camera.left = -this.halfW;
    this.camera.right = this.halfW;
    this.camera.top = this.halfH;
    this.camera.bottom = -this.halfH;
    this.camera.updateProjectionMatrix();

    this.uScale = clamp(Math.min(w, h) * 0.24, 80, 260);
    this.uniformsFlakes.uScale.value = this.uScale;
    this.uniformsFlakes.uDpr.value = this.dpr;
    this.uniformsSparks.uScale.value = this.uScale;
    this.uniformsSparks.uDpr.value = this.dpr;
    this.uniformsAmbient.uHalfW.value = this.halfW;
    this.uniformsAmbient.uHalfH.value = this.halfH;
    this.uniformsAmbient.uDpr.value = this.dpr;
    this.bg.scale.set(this.halfW, this.halfH, 1);

    const img = this.bgTex.image;
    if (img && img.width) {
      const scrA = w / h;
      const imgA = img.width / img.height;
      if (imgA > scrA) this.uniformsBg.uCover.value.set(scrA / imgA, 1);
      else this.uniformsBg.uCover.value.set(1, imgA / scrA);
    }
  }

  setQuality(dpr) {
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.resize();
  }

  triggerBurst() {
    if (this.burst.phase !== 'idle') return;
    this.burst = { phase: 'blast', t: 0, age: 0 };
    this.burstKick = 1;
  }

  get burstActive() {
    return this.burst.phase !== 'idle';
  }

  update(dt, input) {
    this.time += dt;
    this.uniformsFlakes.uTime.value = this.time;
    this.uniformsSparks.uTime.value = this.time;
    this.uniformsAmbient.uTime.value = this.time;

    // ---- 目标点：手 / 触摸 / 空闲漂浮 ----
    let tx, ty;
    if (input && input.target) {
      tx = input.target.x;
      ty = input.target.y;
    } else {
      const t = this.time;
      const rx = this.halfW * 0.20;
      const ry = this.halfH * 0.12;
      tx = Math.sin(t * 0.32) * rx;
      ty = this.halfH * 0.02 + Math.sin(t * 0.21 + 1.3) * ry;
    }

    // ---- 平滑跟随 ----
    this.prevPos.copy(this.pos);
    const k = 1 - Math.exp(-dt * (input && input.target ? 6.5 : 1.6));
    this.pos.x += (tx - this.pos.x) * k;
    this.pos.y += (ty - this.pos.y) * k;
    const ivx = (this.pos.x - this.prevPos.x) / Math.max(dt, 0.001);
    const ivy = (this.pos.y - this.prevPos.y) / Math.max(dt, 0.001);
    this.vel.x += (ivx - this.vel.x) * 0.25;
    this.vel.y += (ivy - this.vel.y) * 0.25;
    const speed = Math.hypot(this.vel.x, this.vel.y);

    // ---- 爆散状态机 ----
    const b = this.burst;
    const uf = this.uniformsFlakes;
    const us = this.uniformsSparks;
    if (b.phase === 'blast') {
      b.t += dt;
      const p = Math.min(1, b.t / 0.32);
      uf.uBurst.value = us.uBurst.value = easeOutCubic(p);
      uf.uBurstAge.value = us.uBurstAge.value = b.age += dt;
      if (p >= 1) b.phase = 'hold';
    } else if (b.phase === 'hold') {
      uf.uBurst.value = us.uBurst.value = 1;
      uf.uBurstAge.value = us.uBurstAge.value = b.age += dt;
      b.t += dt;
      if (b.t >= 0.85) { b.phase = 'reform'; b.t = 0; }
    } else if (b.phase === 'reform') {
      b.t += dt;
      const p = Math.min(1, b.t / 0.95);
      uf.uBurst.value = us.uBurst.value = 1 - easeInOutSine(p);
      if (p >= 1) {
        b.phase = 'idle';
        uf.uBurst.value = us.uBurst.value = 0;
        uf.uBurstAge.value = us.uBurstAge.value = 0;
      }
    } else {
      uf.uBurst.value = us.uBurst.value = 0;
      uf.uBurstAge.value = us.uBurstAge.value = 0;
    }

    // ---- 旋转：慢速自转 + 手速加成 + 炸散加速 ----
    const speedK = clamp(speed / 900, 0, 2.8);
    const burstBoost = b.phase === 'hold' || b.phase === 'blast' ? 1.5 : 0;
    this.spin += dt * (0.26 + speedK * 0.8 + burstBoost);
    uf.uSpin.value = us.uSpin.value = this.spin;
    uf.uCenter.value.copy(this.pos);
    us.uCenter.value.copy(this.pos);

    // ---- 霜影 + 辉光 ----
    const breathe = 1 + 0.08 * Math.sin(this.time * 1.35);
    const burstGlow = b.phase === 'blast' || b.phase === 'hold'
      ? 1 + 0.9 * easeOutCubic(Math.min(1, b.t / 0.32)) : 1;
    this.frostBase.scale.set(this.uScale * 2.2 * breathe * burstGlow, this.uScale * 2.2 * breathe * burstGlow, 1);
    this.frostBase.position.set(this.pos.x, this.pos.y, -6);
    this.frostBase.material.uniforms.uAlpha.value = 0.30 / burstGlow;
    this.glowOuter.scale.set(this.uScale * 2.9 * breathe * burstGlow, this.uScale * 2.9 * breathe * burstGlow, 1);
    this.glowOuter.position.set(this.pos.x, this.pos.y, -5);
    this.glowInner.scale.set(this.uScale * 1.1 * breathe, this.uScale * 1.1 * breathe, 1);
    this.glowInner.position.set(this.pos.x, this.pos.y, -5);
    this.glowOuter.material.uniforms.uAlpha.value = 0.13 * burstGlow;
    this.glowInner.material.uniforms.uAlpha.value = 0.14 * (2 - burstGlow * 0.5);

    // ---- 背景：视差 + 呼吸 ----
    this.burstKick = Math.max(0, this.burstKick - dt * 1.8);
    const panK = 0.022;
    this.uniformsBg.uPan.value.set(
      -(this.pos.x / this.halfW) * panK + Math.sin(this.time * 0.05) * 0.006,
      (this.pos.y / this.halfH) * panK * 0.6 + Math.sin(this.time * 0.04 + 2.0) * 0.004,
    );
    this.uniformsBg.uZoom.value = 1.0 + 0.012 * Math.sin(this.time * 0.10) + this.burstKick * 0.03;

    this.renderer.render(this.scene, this.camera);
  }
}
