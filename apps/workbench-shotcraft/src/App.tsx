// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
// 1130 复核:摘除上游 dev-server 导出死路(ExportButton /api/export×3)与「导出 JSON」
// 浏览器下载出口——P0 过桥纪律(页面零裸 fetch、工程不经浏览器外发),导出归 P4 双通道。
import React, { useCallback, useEffect, useRef, useState } from "react";
import { LibraryPanel } from "./panels/LibraryPanel";
import { Inspector } from "./panels/Inspector";
import { PreviewPanel } from "./preview/PreviewPanel";
import { Timeline } from "./timeline/Timeline";
import { useStore } from "./store";
import { seekTo, togglePlay } from "./playerRef";
import { applyLocaleToDocument, LOCALES, STRINGS, useLocale, useT, type Locale } from "./i18n";
import { attachPageBridge, SAVE_DECLINED_NO_PROJECT, type ChapterContext } from "./bridge";

const isEditable = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 面板尺寸:可拖拽调整。只在用户拖分隔条时落 localStorage(界面偏好,在写入白名单内);
 *  挂载只读不写——打开工作台不产生任何写入。 */
const usePanelSize = (key: string, def: number) => {
  const [v, setV] = useState<number>(() => {
    const s = localStorage.getItem(key);
    const n = s ? Number(s) : NaN;
    return Number.isFinite(n) && n > 0 ? n : def;
  });
  const set = useCallback(
    (next: number) => {
      setV(next);
      try {
        localStorage.setItem(key, String(next));
      } catch {
        /* 存储满/隐私模式:本次会话内生效 */
      }
    },
    [key],
  );
  return [v, set] as const;
};

/** 拖拽分隔条:pointerdown 后跟踪位移,交给回调换算尺寸 */
const startSplit = (
  e: React.PointerEvent,
  onMove: (dx: number, dy: number) => void,
) => {
  e.preventDefault();
  const sx = e.clientX;
  const sy = e.clientY;
  const mm = (ev: PointerEvent) => onMove(ev.clientX - sx, ev.clientY - sy);
  const up = () => window.removeEventListener("pointermove", mm);
  window.addEventListener("pointermove", mm);
  window.addEventListener("pointerup", up, { once: true });
};

/** 空态:没有本章上下文时不回落任何示例工程,只说明从哪里打开。
 *  failure=宿主给的打开失败原因(1201 U-P6-1(a):素材盘上缺失的可读拒清单等)——原文多行显示
 *  (保留换行、长路径可折行、可选中复制、过长可滚动),按纯文本渲染;有说明时不再显示
 *  「请从节点打开」那句(用户正是从节点打开的)。说明只存组件态,不落任何浏览器存储。
 *  标题(1202 第六轮 C):有说明=拒答态,取中文可读标题——宿主的拒因行文恒为中文(可读拒清单
 *  经宿主主进程写就),标题与之同语,不再把英文「No chapter loaded」与中文清单混排;默认空态照旧走界面语言。 */
const WorkbenchEmpty: React.FC<{ failure?: string | null }> = ({ failure }) => {
  const t = useT();
  const detail = failure?.trim() ?? "";
  return (
    <div className="app">
      <div
        className="empty-state"
        role="status"
        style={detail ? { justifyContent: "flex-start", overflow: "auto" } : undefined}
      >
        <div className="empty-title">{detail ? STRINGS.zh["empty.failedTitle"] : t("empty.title")}</div>
        {detail ? (
          <pre
            className="empty-failure"
            style={{
              margin: 0,
              flex: "none",
              width: "100%",
              maxWidth: 760,
              maxHeight: "56vh",
              overflow: "auto",
              boxSizing: "border-box",
              padding: "12px 14px",
              textAlign: "left",
              whiteSpace: "pre-wrap",
              overflowWrap: "anywhere",
              fontFamily: "inherit",
              fontSize: 13,
              lineHeight: 1.65,
              color: "var(--text)",
              background: "var(--panel)",
              border: "1px solid var(--line)",
              borderRadius: "var(--r-s)",
              userSelect: "text",
            }}
          >
            {detail}
          </pre>
        ) : (
          <p>{t("empty.body")}</p>
        )}
        <p className="dim">{t("empty.note")}</p>
      </div>
    </div>
  );
};

export const App: React.FC = () => {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const setLocale = useLocale((s) => s.setLocale);
  useEffect(() => applyLocaleToDocument(locale), [locale]);
  // P3 桥:上下文载入/存盘回执/脏状态(工作台工程数据只经宿主桥进出)
  const [context, setContext] = useState<ChapterContext | null>(null);
  // 打开失败说明(1201 U-P6-1(a) 呈现层):宿主可读拒清单等,呈现在空态;只存组件态
  const [openFailure, setOpenFailure] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const lastSavedPastLength = useRef(0);
  const project = useStore((s) => s.project);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const updateName = (name: string) =>
    useStore.setState((s) => (s.project ? { project: { ...s.project, name } } : s));
  const [libW, setLibW] = usePanelSize("manying.workbench.panel.lib-w", 224);
  const [inspW, setInspW] = usePanelSize("manying.workbench.panel.insp-w", 300);
  const [tlH, setTlH] = usePanelSize("manying.workbench.panel.tl-h", 264);

  useEffect(() => {
    const bridge = attachPageBridge({
      onContext: (ctx) => {
        setOpenFailure(null);
        setContext(ctx);
        // 载入本章工程:撤销栈清零(上下文载入不是用户编辑),脏基线归零
        useStore.setState({ project: ctx.project, past: [], future: [], selectedClipId: null, playhead: 0 });
        lastSavedPastLength.current = 0;
      },
      onSaved: (reply) => {
        setSaveMessage(reply.ok ? reply.message || "已保存" : `存盘失败:${reply.message}`);
        if (reply.ok) {
          lastSavedPastLength.current = useStore.getState().past.length;
          useStore.setState({ past: [], future: [] });
        }
      },
      onSaveRequested: (requestId) => {
        // 守卫存盘路径:同 requestId 回发 SAVE(整份工作台工程;宿主互斥锁落盘)
        const project = useStore.getState().project;
        // 空态没有工程(宿主打开被拒/上下文未到):即时回绝(1202 第六轮 C)。此前不回话,宿主要
        // 等满存盘窗口(15s)才报「未响应导出存盘请求」,与空态已写明的拒因不呼应
        if (!project) {
          bridgeRef.current?.sendSaveDeclined(requestId, SAVE_DECLINED_NO_PROJECT);
          return;
        }
        bridgeRef.current?.sendSave(requestId, project);
      },
      onOpenFailed: (failure) => {
        setOpenFailure(failure.message);
      },
    });
    bridgeRef.current = bridge;
    return bridge.detach;
  }, []);
  const bridgeRef = useRef<ReturnType<typeof attachPageBridge> | null>(null);
  // 脏状态:撤销栈深度偏离保存基线即报宿主守卫
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  useEffect(() => {
    const dirty = past !== lastSavedPastLength.current || future > 0;
    bridgeRef.current?.sendDirty(dirty);
  }, [past, future]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isEditable(e.target)) return;
      const s = useStore.getState();
      // 没有本章上下文时快捷键一律不响应(空态没有可操作对象)
      if (!s.project) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "Backspace" || e.key === "Delete") {
        if (s.selectedClipId) s.removeClip(s.selectedClipId);
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        if (s.selectedClipId) s.splitClip(s.selectedClipId, s.playhead);
      } else if (e.key.toLowerCase() === "d" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (s.selectedClipId) s.duplicateClip(s.selectedClipId);
      } else if (e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" ? -1 : 1);
        const f = Math.max(0, s.playhead + step);
        seekTo(f);
        s.setPlayhead(f);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // 没有本章上下文:空态与说明(含宿主给的打开失败原因),不显示任何编辑面(无数据不开演示)
  if (!project) return <WorkbenchEmpty failure={openFailure} />;

  return (
    <div className="app">
      <header className="topbar">
        <span className="logo">
          {t("app.logoPrefix")} <b>{t("app.logoName")}</b>
        </span>
        <input
          className="project-name"
          value={project.name}
          onChange={(e) => updateName(e.target.value)}
          spellCheck={false}
        />
        <span style={{ flex: 1 }} />
        <button className="btn" disabled={!canUndo} onClick={undo} title={t("undo.title")}>
          {t("undo")}
        </button>
        <button className="btn" disabled={!canRedo} onClick={redo} title={t("redo.title")}>
          {t("redo")}
        </button>
        {saveMessage && <span className="save-note dim">{saveMessage}</span>}
        <span className="tl-sep" />
        <select
          className="btn"
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale)}
          title={t("lang.title")}
          aria-label={t("lang.title")}
        >
          {LOCALES.map((l) => (
            <option key={l.id} value={l.id}>{l.label}</option>
          ))}
        </select>
      </header>

      <main className="main">
        <div className="panel-wrap" style={{ width: libW }}>
          <LibraryPanel mediaUrls={context?.mediaUrls} />
        </div>
        <div
          className="splitter v"
          title={t("split.library")}
          onPointerDown={(e) => {
            const start = libW;
            startSplit(e, (dx) => setLibW(clamp(start + dx, 160, 440)));
          }}
        />
        <PreviewPanel />
        <div
          className="splitter v"
          title={t("split.inspector")}
          onPointerDown={(e) => {
            const start = inspW;
            startSplit(e, (dx) => setInspW(clamp(start - dx, 220, 500)));
          }}
        />
        <div className="panel-wrap" style={{ width: inspW }}>
          <Inspector />
        </div>
      </main>

      <div
        className="splitter h"
        title={t("split.timeline")}
        onPointerDown={(e) => {
          const start = tlH;
          startSplit(e, (_dx, dy) => setTlH(clamp(start - dy, 150, 600)));
        }}
      />
      <div className="panel-wrap" style={{ height: tlH }}>
        <Timeline />
      </div>
    </div>
  );
};
