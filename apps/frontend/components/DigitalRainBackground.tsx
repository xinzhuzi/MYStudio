// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { useEffect, useRef } from "react";
import { useThemeStore } from "@/stores/app/theme-store";

/**
 * DigitalRainBackground — 黑客帝国机械波浪式数字雨背景。
 *
 * 设计要点：
 * - 竖向字符瀑布流（英文字母 + 数字），每列独立速度。
 * - 左右方向的正弦波浪式明暗起伏（机械波浪感），周期 ~8s。
 * - 拖尾效果：每帧用半透明背景色覆盖而非 clearRect。
 * - 头部字符高亮，拖尾逐级衰减。
 * - 仅深色模式渲染；浅色模式返回 null。
 * - 受 enableScanlines 开关控制（复用现有视觉特效开关）。
 * - 不可见时暂停 rAF 省电；prefers-reduced-motion 时静态渲染。
 * - 被页面壳完全盖住时不画（首页、设置页稳定后整屏是不透明底板，雨一点都露不出来）；
 *   切页签时页面从透明淡入的那一小会儿雨是露出来的，照常画。
 */
export function DigitalRainBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const theme = useThemeStore((s) => s.theme);
  const enableScanlines = useThemeStore((s) => s.enableScanlines);

  // 浅色模式或开关关闭时不渲染
  if (theme !== "dark" || enableScanlines === false) return null;

  return <DigitalRainCanvas canvasRef={canvasRef} />;
}

// ─── 实现细节 ──────────────────────────────────────────────

interface RainColumn {
  /** 当前字符顶部 y 坐标（像素，CSS 空间） */
  y: number;
  /** 下落速度（px/frame） */
  speed: number;
  /** 该列尾部长度（可见字符数） */
  trailLength: number;
  /** 字符序列（循环缓冲） */
  chars: string[];
  /** 波浪相位偏移（让每列波浪不完全同步） */
  wavePhase: number;
}

const CHARSET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

const COLUMN_WIDTH = 18; // px
const FONT_SIZE = 14; // px
const WAVE_PERIOD_MS = 8000; // 机械波浪周期
const BASE_OPACITY = 0.13; // 低调氛围强度
const TRAIL_FADE = 0.085; // 拖尾衰减覆盖 alpha
const DPR_CAP = 2;
/** 氛围背景不需要 60fps;30fps 足够,主线程让给交互 */
const FRAME_INTERVAL_MS = 33;
/** 首页与设置页的页面壳：背景不透明、铺满视口，数字雨在它们后面一点都露不出来 */
const COVERING_PAGE_ROOTS = ".dashboard-shell, .settings-workspace";
/** 「盖没盖住」隔多久复看一眼：切页签时页面从不透明度 0 淡入，那一小会儿雨露在外面，要按时跟上 */
const COVERED_RECHECK_MS = 50;
/** 页面壳矩形与视口差多少像素以内仍算铺满 */
const COVERED_EDGE_TOLERANCE_PX = 1;

function randomChar() {
  return CHARSET[Math.floor(Math.random() * CHARSET.length)];
}

function isOpaqueColor(cssColor: string): boolean {
  const match = cssColor.match(/^rgba?\(([^)]+)\)$/);
  if (!match) return false;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return parts.length === 3 || parts[3] === 1;
}

/**
 * 页面壳此刻是否把数字雨完全盖住了——盖住就不必画（画面停在最后一帧，反正看不见）。
 * 页面壳没挂上（切页签的一瞬、加载占位期间）、没铺满视口、
 * 或它到根的任一级祖先不透明度不到 1（页面正在淡入）时都算露出。
 * 只看背景色与不透明度；这条祖先链上目前没有 visibility / mask / clip-path，有的话要一并算进来。
 */
function isCoveredByPageRoot(): boolean {
  const root = document.querySelector<HTMLElement>(COVERING_PAGE_ROOTS);
  if (!root) return false;
  const rect = root.getBoundingClientRect();
  // 留 1 像素容差:非整数缩放比例下,壳的矩形与取整后的视口宽高会差零点几像素
  const fillsViewport =
    rect.left <= COVERED_EDGE_TOLERANCE_PX &&
    rect.top <= COVERED_EDGE_TOLERANCE_PX &&
    rect.right >= window.innerWidth - COVERED_EDGE_TOLERANCE_PX &&
    rect.bottom >= window.innerHeight - COVERED_EDGE_TOLERANCE_PX;
  if (!fillsViewport) return false;
  for (let el: HTMLElement | null = root; el; el = el.parentElement) {
    if (Number(getComputedStyle(el).opacity) < 1) return false;
  }
  return isOpaqueColor(getComputedStyle(root).backgroundColor);
}

function DigitalRainCanvas({
  canvasRef,
}: {
  canvasRef: React.RefObject<HTMLCanvasElement | null>; // React 19:useRef<T>(null) 产 RefObject<T | null>(1003 B3)
}) {
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    let cssWidth = 0;
    let cssHeight = 0;
    let columns: RainColumn[] = [];
    let rafId = 0;
    const startTime = performance.now();
    let running = true;
    /** 主题色每帧 getComputedStyle 是同步样式计算,缓存到 resize/可见性恢复时刷新 */
    let cachedBgRgb: [number, number, number] = [23, 25, 28];
    let cachedPrimaryHsl: [number, number, number] = [212, 100, 48];
    let lastFrameAt = 0;
    /** 任意指针按下(拖节点/拖画布/点按钮)期间暂停绘制,交互优先 */
    let pointerHeld = false;
    /** 滚轮/触控板捏合缩放期间也暂停(滚轮没有 pointerdown,得单独拦) */
    let wheelScrolling = false;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    /** 页面壳把雨完全盖住了:这一帧不画(判断见 isCoveredByPageRoot) */
    let coveredByPage = false;
    let lastCoveredCheckAt = -Infinity;
    const syncCovered = () => {
      coveredByPage = isCoveredByPageRoot();
    };

    // 读取主题色（CSS 变量 --primary 是 "H S%" 三元组字符串）
    function readPrimaryHsl(): [number, number, number] {
      const raw = getComputedStyle(document.documentElement)
        .getPropertyValue("--primary")
        .trim();
      const parts = raw.split(/\s+/).map(Number);
      if (parts.length >= 3 && parts.every((n) => !isNaN(n))) {
        return [parts[0], parts[1], parts[2]];
      }
      return [212, 100, 48]; // fallback: #0091ff
    }

    function readBackgroundRgb(): [number, number, number] {
      const raw = getComputedStyle(document.documentElement)
        .getPropertyValue("--background")
        .trim();
      const parts = raw.split(/\s+/).map(Number);
      if (parts.length >= 3 && parts.every((n) => !isNaN(n))) {
        // HSL → RGB
        return hslToRgb(parts[0], parts[1] / 100, parts[2] / 100);
      }
      return [23, 25, 28]; // fallback: #17191c
    }

    function hslToRgb(h: number, s: number, l: number): [number, number, number] {
      h /= 360;
      let r: number, g: number, b: number;
      if (s === 0) {
        r = g = b = l;
      } else {
        const hue2rgb = (p: number, q: number, t: number) => {
          if (t < 0) t += 1;
          if (t > 1) t -= 1;
          if (t < 1 / 6) return p + (q - p) * 6 * t;
          if (t < 1 / 2) return q;
          if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
          return p;
        };
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        r = hue2rgb(p, q, h + 1 / 3);
        g = hue2rgb(p, q, h);
        b = hue2rgb(p, q, h - 1 / 3);
      }
      return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
    }

    function initColumns() {
      const colCount = Math.max(1, Math.ceil(cssWidth / COLUMN_WIDTH));
      const oldColumns = columns;
      columns = [];
      for (let i = 0; i < colCount; i++) {
        const trailLength = 8 + Math.floor(Math.random() * 14);
        const chars: string[] = [];
        for (let j = 0; j < trailLength; j++) chars.push(randomChar());
        // 尽量复用旧列状态，避免 resize 时全部重置
        const old = oldColumns[i];
        columns.push({
          y: old ? old.y : Math.random() * cssHeight,
          speed: 0.4 + Math.random() * 0.8,
          trailLength,
          chars,
          wavePhase: (i / colCount) * Math.PI * 2,
        });
      }
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      cssWidth = canvas!.clientWidth || window.innerWidth;
      cssHeight = canvas!.clientHeight || window.innerHeight;
      canvas!.width = Math.round(cssWidth * dpr);
      canvas!.height = Math.round(cssHeight * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      initColumns();
      syncCovered();
    }

    function drawFrame() {
      if (!running) return;
      rafId = requestAnimationFrame(drawFrame);

      const now = performance.now();
      // 每 50ms 复看一眼盖没盖住:按时间查,不依赖动画事件——降动效时路由壳的动画被关掉,根本没有事件可听
      if (now - lastCoveredCheckAt >= COVERED_RECHECK_MS) {
        lastCoveredCheckAt = now;
        syncCovered();
      }
      if (coveredByPage) return; // 被页面壳完全盖住:不画,画面停在最后一帧
      if (pointerHeld || wheelScrolling) return; // 交互(拖/缩放)期间让出主线程
      if (now - lastFrameAt < FRAME_INTERVAL_MS) return;
      lastFrameAt = now;
      paintFrame(now);
    }

    /** 画一帧：拖尾覆盖、各列字符、下落。不登记下一帧。 */
    function paintFrame(now: number) {
      const elapsed = now - startTime;

      // 拖尾覆盖（用背景色半透明覆盖整个 canvas）
      const [bgR, bgG, bgB] = cachedBgRgb;
      ctx!.fillStyle = `rgba(${bgR}, ${bgG}, ${bgB}, ${TRAIL_FADE})`;
      ctx!.fillRect(0, 0, cssWidth, cssHeight);

      const [h, s, l] = cachedPrimaryHsl;
      const waveT = (elapsed % WAVE_PERIOD_MS) / WAVE_PERIOD_MS;
      const waveAngle = waveT * Math.PI * 2;

      ctx!.font = `${FONT_SIZE}px "JetBrains Mono", "SF Mono", "Menlo", monospace`;
      ctx!.textBaseline = "top";

      const colCount = columns.length;
      for (let i = 0; i < colCount; i++) {
        const col = columns[i];

        // 机械波浪：基于列索引 + 时间的正弦调制
        const waveMod = 0.5 + 0.5 * Math.sin((i / colCount) * Math.PI * 3 + waveAngle + col.wavePhase);
        const colOpacity = BASE_OPACITY * (0.35 + waveMod * 0.65);

        // 偶尔刷新尾部字符
        if (Math.random() < 0.08) {
          const idx = Math.floor(Math.random() * col.chars.length);
          col.chars[idx] = randomChar();
        }

        // 绘制拖尾字符（从尾到头，alpha 递增）
        for (let j = 0; j < col.trailLength; j++) {
          const charY = col.y - j * FONT_SIZE;
          if (charY < -FONT_SIZE || charY > cssHeight) continue;

          const trailRatio = j / col.trailLength;
          const charAlpha = (1 - trailRatio) * colOpacity;
          const isHead = j === 0;

          if (isHead) {
            // 头部高亮
            ctx!.fillStyle = `hsla(${h}, ${s}%, ${Math.min(l + 25, 80)}%, ${Math.min(charAlpha * 2.5, 0.9)})`;
          } else {
            ctx!.fillStyle = `hsla(${h}, ${s}%, ${l}%, ${charAlpha})`;
          }

          ctx!.fillText(col.chars[j], i * COLUMN_WIDTH, charY);
        }

        // 下落
        col.y += col.speed * 1.2;
        // 超出底部后从顶部重新开始（带随机延迟）
        if (col.y - col.trailLength * FONT_SIZE > cssHeight) {
          col.y = -Math.random() * 200;
          col.speed = 0.4 + Math.random() * 0.8;
          col.trailLength = 8 + Math.floor(Math.random() * 14);
          for (let j = 0; j < col.trailLength; j++) col.chars[j] = randomChar();
        }
      }
    }

    // ─── 启动 ───
    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const refreshThemeCache = () => {
      cachedBgRgb = readBackgroundRgb();
      cachedPrimaryHsl = readPrimaryHsl();
    };
    refreshThemeCache();
    resize();

    if (prefersReducedMotion) {
      // 静态单帧:直接画,不走「盖住不画」——就这一帧省不出什么,盖住时跳过的话之后露出来就是空白
      paintFrame(performance.now());
      running = false;
    } else {
      running = true;
      rafId = requestAnimationFrame(drawFrame);
    }

    // ─── 事件监听 ───
    let resizeTimer: ReturnType<typeof setTimeout>;
    const onResize = () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!running) {
          resize();
          paintFrame(performance.now()); // 静态模式:画布重设尺寸后已清空,补画那一帧
        } else {
          resize();
        }
      }, 200);
    };
    window.addEventListener("resize", onResize);

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(rafId);
      } else if (!prefersReducedMotion) {
        running = true;
        refreshThemeCache(); // 回来顺手刷新主题色(可能刚切了主题)
        syncCovered();
        rafId = requestAnimationFrame(drawFrame);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    const onPointerDown = () => {
      pointerHeld = true;
    };
    const onPointerUp = () => {
      pointerHeld = false;
    };
    window.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    window.addEventListener("pointerup", onPointerUp, { capture: true, passive: true });
    window.addEventListener("pointercancel", onPointerUp, { capture: true, passive: true });

    // 滚轮/捏合缩放没有 pointerdown,得靠 wheel 事件 + 去抖判断「正在缩放」
    const onWheel = () => {
      wheelScrolling = true;
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => { wheelScrolling = false; }, 180);
    };
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });

    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      clearTimeout(resizeTimer);
      clearTimeout(wheelTimer);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", onPointerDown, { capture: true });
      window.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener("pointercancel", onPointerUp, { capture: true });
      window.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [canvasRef]);

  return (
    <canvas
      ref={canvasRef}
      className="digital-rain-canvas"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
      aria-hidden="true"
    />
  );
}
