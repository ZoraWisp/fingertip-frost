// 手部追踪（MediaPipe Hand Landmarker，本地推理，视频不出本机）
// 输出：掌心世界坐标（正交像素，原点=屏幕中心，x 已镜像）+ 手速 + 握拳/捏指事件
import { FilesetResolver, HandLandmarker } from '../libs/mediapipe/vision_bundle.mjs';

const FIST_ON = 1.02;    // 指尖-手腕均距 / 掌径 低于此值 → 握拳
const FIST_OFF = 1.18;
const PINCH_ON = 0.42;
const PINCH_OFF = 0.56;
const BURST_COOLDOWN = 1100; // ms

function lerpPt(a, b, k) {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export class HandTracker {
  constructor({ video, preview, onStatus, onCameraChange, onBurst, onHandState }) {
    this.video = video;
    this.preview = preview;
    this.onStatus = onStatus || (() => {});
    this.onCameraChange = onCameraChange || (() => {});
    this.onBurst = onBurst || (() => {});
    this.onHandState = onHandState || (() => {});
    this.enabled = false;
    this.loading = false;
    this.landmarker = null;
    this.stream = null;
    this.lastVideoTime = -1;
    this.lastSeen = 0;
    this.hasHand = false;

    // 输出状态
    this.state = {
      world: { x: 0, y: 0 },   // 掌心（屏幕像素，原点中心）
      speed: 0,                // px/s（平滑）
      fist: false,
      pinch: false,
    };

    this._prevWorld = null;
    this._lastBurstT = 0;
    this._handSeenEver = false;
  }

  async _getUserMediaSafe() {
    // 多级降级：高配约束 → 简配 → 默认，兼容更多手机/微信内核
    const tries = [
      { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      { facingMode: 'user' },
      true,
    ];
    let lastErr;
    for (const t of tries) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: t, audio: false });
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  }

  async start() {
    if (this.enabled || this.loading) return;
    this.loading = true;
    try {
      this.onStatus('正在开启摄像头…');
      this.stream = await this._getUserMediaSafe();
      this.video.srcObject = this.stream;
      await this.video.play();
      if (!this.landmarker) await this._initModel();
      this.enabled = true;
      this.onCameraChange(true);
      this.onStatus('把手掌举到镜头前——冰花会飞向你的指尖');
    } catch (e) {
      console.error('[camera/model]', e);
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      const insecure = !window.isSecureContext;
      const noApi = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
      const wechat = /MicroMessenger/i.test(navigator.userAgent);
      this.onStatus(noApi
        ? '当前浏览器不支持摄像头（微信内置浏览器常见）——请点右上角「…」选「在浏览器中打开」；手指触摸也能牵引冰花'
        : insecure
          ? '摄像头需 HTTPS 环境——请用完整 https 链接打开；手指触摸也能牵引冰花'
          : denied
            ? (wechat
                ? '微信内未能授权摄像头——点右上角「开启摄像头」重试，或点「…」选「在浏览器中打开」'
                : '摄像头权限被拒绝——点右上角「开启摄像头」重试；手指触摸也能牵引冰花')
            : '摄像头启动失败——点右上角「开启摄像头」重试；手指触摸也能牵引冰花');
      this._cleanup();
      throw e;
    } finally {
      this.loading = false;
    }
  }

  async _initModel() {
    this.onStatus('正在加载手部识别模型（首次约20MB，等待时可先用手指触摸玩）…');
    // 双线路：国内 CDN（快）→ 本站 GitHub Pages（备用）
    const CDN_BASE = 'https://aka.doubaocdn.com/s';
    const lines = [
      {
        tag: '国内加速',
        fileset: {
          wasmLoaderPath: `${CDN_BASE}/vaC7QFWOoz`,
          wasmBinaryPath: `${CDN_BASE}/Yju8CUDUPQ`,
        },
        model: `${CDN_BASE}/nmXRU4X2VN`,
      },
      {
        tag: '本站',
        fileset: null, // 用 FilesetResolver 走本站相对路径
        model: './libs/mediapipe/models/hand_landmarker.task',
      },
    ];
    const withTimeout = (p, ms, msg) => Promise.race([
      p,
      new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms)),
    ]);
    let lastErr;
    for (const line of lines) {
      try {
        let fileset = line.fileset;
        if (!fileset) {
          fileset = await withTimeout(
            FilesetResolver.forVisionTasks('./libs/mediapipe/wasm'),
            45000, 'wasm 加载超时');
        }
        const opts = (delegate) => ({
          baseOptions: { modelAssetPath: line.model, delegate },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        try {
          this.landmarker = await withTimeout(
            HandLandmarker.createFromOptions(fileset, opts('GPU')),
            90000, '模型加载超时');
        } catch (e) {
          console.warn('[mediapipe] GPU 不可用，回退 CPU：', e);
          this.landmarker = await withTimeout(
            HandLandmarker.createFromOptions(fileset, opts('CPU')),
            90000, '模型加载超时');
        }
        return;
      } catch (e) {
        lastErr = e;
        console.warn('[model] 线路失败:', line.tag, e);
        this.onStatus('模型加载较慢，正在切换备用线路…');
      }
    }
    throw lastErr;
  }

  stop() {
    this._cleanup();
    this.onCameraChange(false);
    this.onStatus('摄像头已关闭——手指触摸屏幕也可牵引冰花');
  }

  _cleanup() {
    this.enabled = false;
    if (this.hasHand) {
      this.hasHand = false;
      this.onHandState(false);
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this._prevWorld = null;
  }

  // 每帧调用：有新视频帧时做一次推理
  poll(t, dt) {
    if (!this.enabled || !this.landmarker) return;
    const v = this.video;
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      // 距上次见手过久则视为重新出现，防止速度跳变
      if (this.lastSeen && t - this.lastSeen > 400) this._prevWorld = null;

      let res = null;
      try {
        res = this.landmarker.detectForVideo(v, t);
      } catch (e) {
        return; // 忽略单帧推理失败
      }
      const hands = res && res.landmarks;
      if (hands && hands.length) {
        const lm = hands[0];

        const px = (lm[0].x + lm[9].x) * 0.5;      // wrist + middle MCP ≈ 掌心
        const py = (lm[0].y + lm[9].y) * 0.5;
        const mx = 1 - px;                          // 镜像，照镜子直觉
        // 竖屏加大位移增益：手不必伸到镜头边缘就能让冰花到达屏幕边
        const W = window.innerWidth;
        const H = window.innerHeight;
        const portrait = H > W;
        const gain = portrait ? 1.55 : 1.15;
        const world = {
          x: clamp((mx - 0.5) * gain, -0.5, 0.5) * W,
          y: clamp((0.5 - py) * gain, -0.5, 0.5) * H,
        };

        // 掌径（归一化空间）
        const palmSize = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y) || 1e-4;

        // 握拳度：指尖(8/12/16/20)到腕(0)均距 / 掌径
        let tipSum = 0;
        for (const idx of [8, 12, 16, 20]) {
          tipSum += Math.hypot(lm[idx].x - lm[0].x, lm[idx].y - lm[0].y);
        }
        const fistRatio = tipSum / 4 / palmSize;
        const pinchRatio = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y) / palmSize;

        // 平滑掌心 + 手速（px/s，EMA）
        const prev = this._prevWorld;
        const sm = prev ? lerpPt(prev, world, 0.5) : world;
        const dtp = Math.max(dt, 0.001);
        if (prev) {
          const vRaw = Math.hypot((sm.x - prev.x) / dtp, (sm.y - prev.y) / dtp);
          this.state.speed = this.state.speed * 0.72 + vRaw * 0.28;
        } else {
          this.state.speed = 0;
        }
        this._prevWorld = sm;
        this.state.world = sm;

        // 握拳 / 捏指（滞回 + 连续3帧确认，防手机识别抖动误触炸散）
        const closedFist = this.state.fist ? fistRatio < FIST_OFF : fistRatio < FIST_ON;
        const closedPinch = this.state.pinch ? pinchRatio < PINCH_OFF : pinchRatio < PINCH_ON;
        this._fistFrames = closedFist ? (this._fistFrames || 0) + 1 : 0;
        this._pinchFrames = closedPinch ? (this._pinchFrames || 0) + 1 : 0;
        const wasFist = this.state.fist;
        const wasPinch = this.state.pinch;
        if (!this.state.fist && this._fistFrames >= 3) this.state.fist = true;
        else if (this.state.fist && this._fistFrames === 0) this.state.fist = false;
        if (!this.state.pinch && this._pinchFrames >= 3) this.state.pinch = true;
        else if (this.state.pinch && this._pinchFrames === 0) this.state.pinch = false;
        const now = performance.now();
        if (((!wasFist && this.state.fist) || (!wasPinch && this.state.pinch))
          && now - this._lastBurstT > BURST_COOLDOWN) {
          this._lastBurstT = now;
          this.onBurst();
        }

        if (!this.hasHand) {
          this.hasHand = true;
          if (!this._handSeenEver) {
            this._handSeenEver = true;
            this.onStatus('检测到手掌——移动它，冰花跟你走；握拳炸成碎雪');
          }
          this.onHandState(true);
        }
        this.lastSeen = t;
      }
      // 预览每帧都刷新（手离开也继续显示实时画面，避免定格成照片）
      this._drawPreview((hands && hands.length) ? hands[0] : null);
    }
    if (this.hasHand && t - this.lastSeen > 400) {
      this.hasHand = false;
      this._prevWorld = null;
      this.state.speed = 0;
      this.onHandState(false);
    }
  }

  _drawPreview(lm) {
    const c = this.preview;
    if (!c) return;
    const ctx = c.getContext('2d');
    const W = c.width, H = c.height;
    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    const s = Math.max(W / vw, H / vh);
    const dw = vw * s, dh = vh * s;
    const dx = (W - dw) / 2, dy = (H - dh) / 2;

    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, dx, dy, dw, dh);
    ctx.restore();

    if (!lm) return; // 无手时只显示实时画面

    ctx.fillStyle = 'rgba(140, 225, 255, 0.9)';
    for (const p of lm) {
      const x = W - (dx + p.x * dw);
      const y = dy + p.y * dh;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, 6.2832);
      ctx.fill();
    }
    const px = (lm[0].x + lm[9].x) * 0.5;
    const py = (lm[0].y + lm[9].y) * 0.5;
    const x = W - (dx + px * dw);
    const y = dy + py * dh;
    ctx.strokeStyle = 'rgba(140, 225, 255, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, 6.2832);
    ctx.stroke();
  }
}
