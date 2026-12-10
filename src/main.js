// 指尖冰雪 · 主入口：组装渲染、手部追踪、音乐、触摸降级、性能自适应
import { FrostScene } from './snowflake.js';
import { HandTracker } from './hand.js';

const $ = (id) => document.getElementById(id);
const el = {
  frost: $('frost'),
  status: $('status'),
  btnCamera: $('btnCamera'),
  btnPreview: $('btnPreview'),
  btnMusic: $('btnMusic'),
  previewWrap: $('previewWrap'),
  preview: $('preview'),
  cam: $('cam'),
  startOverlay: $('startOverlay'),
  btnStart: $('btnStart'),
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function setStatus(msg) {
  el.status.textContent = msg;
}

// ---------- 渲染场景 ----------
let scene;
try {
  scene = new FrostScene(el.frost);
} catch (e) {
  console.error(e);
  setStatus('当前浏览器不支持 WebGL，无法渲染冰雪');
  throw e;
}

// ---------- 背景音乐 ----------
const music = $('bgm-audio') || (() => {
  const a = document.createElement('audio');
  a.id = 'bgm-audio';
  a.src = './assets/music.mp3';
  a.loop = true;
  a.preload = 'auto';
  a.volume = 0.55;
  document.body.appendChild(a);
  return a;
})();
let musicOn = true;
el.btnMusic.addEventListener('click', () => {
  musicOn = !musicOn;
  if (musicOn) {
    if (started) music.play().catch(() => {});
  } else {
    music.pause();  // 真暂停，不留静音后台音轨
  }
  el.btnMusic.classList.toggle('on', musicOn);
  el.btnMusic.textContent = musicOn ? '♪ 音乐' : '♪ 已暂停';
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) music.pause();
  else if (musicOn && started) music.play().catch(() => {});
});
window.addEventListener('pagehide', () => music.pause());

// ---------- 手部追踪 ----------
const hand = new HandTracker({
  video: el.cam,
  preview: el.preview,
  onStatus: setStatus,
  onCameraChange(on) {
    el.btnCamera.textContent = on ? '关闭摄像头' : '开启摄像头';
    el.btnCamera.classList.toggle('on', on);
    el.btnPreview.classList.toggle('hidden', !on);
    if (!on) el.previewWrap.classList.add('hidden');
  },
  onBurst() {
    scene.triggerBurst();
  },
  onHandState(has) {
    if (!has && started) setStatus('没找到手掌——把手举到镜头前，或直接用手指触摸牵引');
  },
});

// ---------- 启动流程 ----------
let started = false;
let starting = false;
el.btnStart.addEventListener('click', async () => {
  if (starting || started) return;
  starting = true;
  el.btnStart.disabled = true;
  el.btnStart.textContent = '准 备 中 …';
  let camOk = false;
  try {
    await hand.start();
    camOk = true;
  } catch {
    /* 状态文案已由 HandTracker 设置 */
  }
  try {
    // 防重叠：只保留本页 BGM，停掉其它音轨
    document.querySelectorAll('audio, video').forEach((m) => {
      if (m !== music && !m.paused) m.pause();
    });
    await music.play();
  } catch { /* 自动播放被拦截时由用户手动开启 */ }
  el.startOverlay.classList.add('off');
  started = true;
  el.btnCamera.classList.remove('hidden');
  el.btnMusic.classList.add('on');
  setStatus(camOk
    ? '移动手掌牵引冰花 · 握拳/捏指炸成碎雪 · 也可手指触摸屏幕'
    : '手指触摸屏幕牵引冰花 · 双指点按炸散');
  starting = false;
});

el.btnCamera.addEventListener('click', async () => {
  if (hand.loading) return;
  if (hand.enabled) {
    hand.stop();
    return;
  }
  try {
    await hand.start();
  } catch { /* 文案已设置 */ }
});

el.btnPreview.addEventListener('click', () => {
  el.previewWrap.classList.toggle('hidden');
  el.btnPreview.classList.toggle('on');
});

// ---------- 触摸 / 鼠标降级 ----------
const touch = { active: false, x: 0, y: 0, lastMove: 0 };
const pointers = new Map();
function toWorld(cx, cy) {
  return { x: (cx - window.innerWidth / 2), y: (window.innerHeight / 2 - cy) };
}
function feedPointer(cx, cy) {
  if (hand.hasHand) return;
  const w = toWorld(cx, cy);
  touch.active = true;
  touch.x = w.x;
  touch.y = w.y;
  touch.lastMove = performance.now();
}
window.addEventListener('pointermove', (e) => feedPointer(e.clientX, e.clientY), { passive: true });
window.addEventListener('pointerdown', (e) => {
  pointers.set(e.pointerId, true);
  if (pointers.size >= 2) scene.triggerBurst(); // 双指点按 → 炸散
  feedPointer(e.clientX, e.clientY);
}, { passive: true });
window.addEventListener('pointerup', (e) => pointers.delete(e.pointerId), { passive: true });
window.addEventListener('pointercancel', (e) => pointers.delete(e.pointerId), { passive: true });

// ---------- 主循环 ----------
let lastT = performance.now();
let frames = 0;
let accum = 0;
let qualityStep = 0;

function loop(t) {
  requestAnimationFrame(loop);
  const dt = clamp((t - lastT) / 1000, 0.001, 0.1);
  lastT = t;

  hand.poll(t, dt);

  let target = null;
  let speed = 0;
  if (hand.hasHand) {
    target = hand.state.world;
    speed = hand.state.speed;
  } else if (touch.active && performance.now() - touch.lastMove < 1600) {
    target = { x: touch.x, y: touch.y };
    speed = 300;
  }
  scene.update(dt, { target, speed });

  // FPS 自适应降级（降 DPR）
  frames++;
  accum += dt;
  if (accum >= 2) {
    const fps = frames / accum;
    frames = 0;
    accum = 0;
    if (t > 6000 && fps < 26 && qualityStep < 2) {
      qualityStep++;
      const dprs = [Math.min(window.devicePixelRatio || 1, 2), 1.35, 1.0];
      scene.setQuality(dprs[qualityStep]);
      console.info('[perf] DPR 降级 →', dprs[qualityStep]);
    }
  }
}
requestAnimationFrame(loop);

setStatus('正在加载渲染…');
setTimeout(() => {
  if (!started) setStatus('点击「开启冰雪」开始 · 摄像头识别手势，画面仅在本机处理');
}, 1200);

// 调试句柄（不影响功能）
window.__frostDebug = {
  scene,
  hand,
  burst: () => scene.triggerBurst(),
  state: () => ({
    hand: hand.hasHand ? { ...hand.state } : null,
    burst: scene.burst.phase,
    dpr: scene.dpr,
  }),
};
