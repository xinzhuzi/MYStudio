// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import { create } from "zustand";
import type { CardDef } from "./cards/types";

/** 界面语言。English 是默认；中文、Русский 可选。
 *  localStorage 只记这一项界面语言——写入点仅此一处(键见 STORAGE_KEY,在 UI 偏好白名单之内),
 *  且只在用户切换语言时写;挂载不写。语言只影响展示,不改写工程数据。
 *
 *  两类文案两套机制：
 *  - 界面 chrome（按钮 / 提示 / 弹窗 / 面板标题）：`t(key)` 查 STRINGS 表，键名稳定，三种语言都必须有。
 *  - 内容标签（卡片名 / schema 字段名 / 分类 / 轨道名）：卡片和翻译器里照中文原文写，
 *    展示时 `tx(text)` 按 LABELS 词典翻译；查不到就原样显示。 */
export type Locale = "en" | "zh" | "ru";
export const LOCALES: { id: Locale; label: string }[] = [
  { id: "en", label: "English" },
  { id: "zh", label: "中文" },
  { id: "ru", label: "Русский" },
];
const STORAGE_KEY = "manying.workbench.locale";

const readSaved = (): Locale => {
  try {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    return v === "zh" || v === "ru" ? v : "en";
  } catch {
    return "en";
  }
};
/** 只由工作台 App 调用（useEffect）：设置页面语言与标题 */
export const applyLocaleToDocument = (l: Locale) => {
  document.documentElement.lang = l === "zh" ? "zh-CN" : l;
  document.title = STRINGS[l]["app.title"];
};

export const useLocale = create<{ locale: Locale; setLocale: (l: Locale) => void }>((set) => ({
  locale: readSaved(),
  setLocale: (l) => {
    try { localStorage.setItem(STORAGE_KEY, l); } catch { /* 隐私模式等：只在本次会话生效 */ }
    set({ locale: l });
  },
}));

// —— 界面 chrome ——
const EN = {
  "app.title": "Post-production Workbench",
  "app.logoPrefix": "Post-production",
  "app.logoName": "Workbench",
  "lang.title": "Interface language",

  "undo": "↩ Undo",
  "undo.title": "Undo (⌘Z)",
  "redo": "↪ Redo",
  "redo.title": "Redo (⇧⌘Z)",
  "export.film": "Export video",
  "export.title": "Render the current project to MP4 with Remotion (saved to workbench/exports/)",
  "export.running": "Exporting {pct}%",
  "export.done": "✓ Exported · Show file",
  "export.revealTitle": "Show the exported MP4 in Finder",
  "export.again": "Export again",
  "export.failedRetry": "Export failed · Retry",
  "export.startFailed": "Export failed to start",
  "exportJson": "Export JSON",
  "split.library": "Drag to resize the chapter assets panel",
  "split.inspector": "Drag to resize the properties panel",
  "split.timeline": "Drag to resize the timeline",

  "tl.split": "✂ Split",
  "tl.split.title": "Split the selected clip at the playhead (S)",
  "tl.dup": "⧉ Duplicate",
  "tl.dup.title": "Duplicate the selected clip (⌘D)",
  "tl.del": "🗑 Delete",
  "tl.del.title": "Delete the selected clip (Delete)",
  "tl.addTrack": "＋ Track",
  "tl.addTrack.title": "Add a track (on top)",
  "tl.fit": "⤢ Fit",
  "tl.fit.title": "Zoom to fit all content",
  "tl.zoom": "Zoom",
  "tl.reorder.title": "Drag up or down to reorder tracks (upper tracks cover lower ones)",
  "tl.showTrack": "Show track",
  "tl.hideTrack": "Hide track",
  "tl.deleteTrack": "Delete track",
  "tl.deleteTrack.confirm": "Delete track “{name}” and its {n} clips?",

  "insp.title": "Properties",
  "insp.empty1": "Select a clip on the timeline",
  "insp.empty2": "to edit its content, timing,",
  "insp.empty3": "speed and layer.",
  "insp.shortcuts1": "Shortcuts: Space play · S split",
  "insp.shortcuts2": "Delete remove · ⌘Z undo · ⌘D duplicate",
  "insp.contentStyle": "Content & style",
  "insp.timing": "Timing & speed",
  "insp.start": "Start",
  "insp.duration": "Duration",
  "insp.speed": "Speed",
  "insp.inPoint": "In point",
  "insp.restore": "↺ Original duration",
  "insp.restore.title": "Restore the card’s original duration (scaled by the current speed)",
  "insp.fpsMismatch":
    "This card is timed at {src}fps and the project runs at {fps}fps: its duration was converted and speed set to {ratio}× to keep the rhythm. If the card times itself with useVideoConfig().fps (spring etc.), timing still drifts by {inv}×.",
  "insp.layer": "Layer",
  "insp.opacity": "Opacity",
  "insp.scale": "Scale",
  "insp.x": "Offset X",
  "insp.y": "Offset Y",
  "insp.deleteClip": "Delete clip",

  "lib.title": "Chapter assets",
  "lib.chapterOnly":
    "Assets come from this chapter only — shots, voice-over, subtitles and music. They are listed here once the chapter is connected.",

  "prev.toStart": "Go to start",
  "prev.playPause": "Play / Pause (Space)",
  "prev.loop": "Loop",

  "track.new": "Track {n}",

  "empty.title": "No chapter loaded",
  "empty.body": "Open this chapter's workbench from the Post-production node on the canvas.",
  "empty.note":
    "The workbench shows this chapter's assets only, never saves chapter data to the browser, and saves edits through the app.",

  "error.badProject": "Received data is not a valid workbench project.",
  "error.unknownCard": "Received data contains clips the workbench cannot carry: {ids}",
} as const;

export type StringKey = keyof typeof EN;

const ZH: Record<StringKey, string> = {
  "app.title": "后期制作工作台",
  "app.logoPrefix": "后期制作",
  "app.logoName": "工作台",
  "lang.title": "界面语言",

  "undo": "↩ 撤销",
  "undo.title": "撤销（⌘Z）",
  "redo": "↪ 重做",
  "redo.title": "重做（⇧⌘Z）",
  "export.film": "导出成片",
  "export.title": "用 Remotion 渲染当前工程为 MP4（输出到 workbench/exports/）",
  "export.running": "导出中 {pct}%",
  "export.done": "✓ 已导出 · 显示文件",
  "export.revealTitle": "在 Finder 中显示导出的 MP4",
  "export.again": "再次导出",
  "export.failedRetry": "导出失败 · 重试",
  "export.startFailed": "导出启动失败",
  "exportJson": "导出 JSON",
  "split.library": "拖拽调整素材面板宽度",
  "split.inspector": "拖拽调整属性面板宽度",
  "split.timeline": "拖拽调整时间轨高度",

  "tl.split": "✂ 分割",
  "tl.split.title": "在播放头处分割选中片段（S）",
  "tl.dup": "⧉ 复制",
  "tl.dup.title": "复制选中片段（⌘D）",
  "tl.del": "🗑 删除",
  "tl.del.title": "删除选中片段（Delete）",
  "tl.addTrack": "＋ 轨道",
  "tl.addTrack.title": "新增一条轨道（加在最上层）",
  "tl.fit": "⤢ 适配",
  "tl.fit.title": "缩放到适配全部内容",
  "tl.zoom": "缩放",
  "tl.reorder.title": "按住上下拖动调整轨道层序（上层盖住下层）",
  "tl.showTrack": "显示轨道",
  "tl.hideTrack": "隐藏轨道",
  "tl.deleteTrack": "删除轨道",
  "tl.deleteTrack.confirm": "删除轨道「{name}」及其 {n} 个片段？",

  "insp.title": "属性",
  "insp.empty1": "选中时间轨上的片段后，",
  "insp.empty2": "在这里调整它的内容、时间、",
  "insp.empty3": "变速与图层属性。",
  "insp.shortcuts1": "快捷键：空格 播放 · S 分割",
  "insp.shortcuts2": "Delete 删除 · ⌘Z 撤销 · ⌘D 复制",
  "insp.contentStyle": "内容与样式",
  "insp.timing": "时间与变速",
  "insp.start": "起点",
  "insp.duration": "时长",
  "insp.speed": "变速",
  "insp.inPoint": "裁入点",
  "insp.restore": "↺ 恢复原始时长",
  "insp.restore.title": "时长恢复为卡片原始时长（按当前变速换算）",
  "insp.fpsMismatch":
    "此卡按 {src}fps 编排，工程 {fps}fps：上轨时已换算时长并以 {ratio}× 变速保持节奏。卡内若按 useVideoConfig().fps 计时（spring 等），节奏仍会偏 {inv}×。",
  "insp.layer": "图层",
  "insp.opacity": "不透明度",
  "insp.scale": "缩放",
  "insp.x": "位移 X",
  "insp.y": "位移 Y",
  "insp.deleteClip": "删除片段",

  "lib.title": "本章素材",
  "lib.chapterOnly": "素材只来自本章：镜头、配音、字幕与音乐。章节接入后在这里列出。",

  "prev.toStart": "回到开头",
  "prev.playPause": "播放/暂停（空格）",
  "prev.loop": "循环",

  "track.new": "轨道 {n}",

  "empty.title": "未接入章节数据",
  "empty.body": "请从画布的「后期制作」节点打开本章工作台。",
  "empty.note": "工作台只显示本章素材，不向浏览器保存任何章节数据；改动一律经应用存盘。",

  "error.badProject": "收到的数据不是合法的工作台工程。",
  "error.unknownCard": "收到的数据里有工作台承载不了的片段：{ids}",
};

const RU: Record<StringKey, string> = {
  "app.title": "Монтажный стол постобработки",
  "app.logoPrefix": "Постобработка",
  "app.logoName": "Монтажный стол",
  "lang.title": "Язык интерфейса",

  "undo": "↩ Отменить",
  "undo.title": "Отменить (⌘Z)",
  "redo": "↪ Повторить",
  "redo.title": "Повторить (⇧⌘Z)",
  "export.film": "Экспорт видео",
  "export.title": "Отрендерить текущий проект в MP4 через Remotion (папка workbench/exports/)",
  "export.running": "Экспорт {pct}%",
  "export.done": "✓ Экспортировано · Показать файл",
  "export.revealTitle": "Показать экспортированный MP4 в Finder",
  "export.again": "Экспортировать ещё раз",
  "export.failedRetry": "Ошибка экспорта · Повторить",
  "export.startFailed": "Не удалось начать экспорт",
  "exportJson": "Экспорт JSON",
  "split.library": "Перетащите, чтобы изменить ширину панели материалов",
  "split.inspector": "Перетащите, чтобы изменить ширину панели свойств",
  "split.timeline": "Перетащите, чтобы изменить высоту таймлайна",

  "tl.split": "✂ Разделить",
  "tl.split.title": "Разделить выбранный клип по указателю воспроизведения (S)",
  "tl.dup": "⧉ Дублировать",
  "tl.dup.title": "Дублировать выбранный клип (⌘D)",
  "tl.del": "🗑 Удалить",
  "tl.del.title": "Удалить выбранный клип (Delete)",
  "tl.addTrack": "＋ Дорожка",
  "tl.addTrack.title": "Добавить дорожку (сверху)",
  "tl.fit": "⤢ Вписать",
  "tl.fit.title": "Уместить всё содержимое",
  "tl.zoom": "Масштаб",
  "tl.reorder.title": "Перетащите вверх или вниз, чтобы изменить порядок дорожек (верхние перекрывают нижние)",
  "tl.showTrack": "Показать дорожку",
  "tl.hideTrack": "Скрыть дорожку",
  "tl.deleteTrack": "Удалить дорожку",
  "tl.deleteTrack.confirm": "Удалить дорожку «{name}» и её клипы ({n})?",

  "insp.title": "Свойства",
  "insp.empty1": "Выберите клип на таймлайне,",
  "insp.empty2": "чтобы настроить его содержимое, время,",
  "insp.empty3": "скорость и слой.",
  "insp.shortcuts1": "Клавиши: Пробел — воспроизведение · S — разделить",
  "insp.shortcuts2": "Delete — удалить · ⌘Z — отменить · ⌘D — дублировать",
  "insp.contentStyle": "Содержимое и стиль",
  "insp.timing": "Время и скорость",
  "insp.start": "Начало",
  "insp.duration": "Длительность",
  "insp.speed": "Скорость",
  "insp.inPoint": "Точка входа",
  "insp.restore": "↺ Исходная длительность",
  "insp.restore.title": "Вернуть исходную длительность карточки (с учётом текущей скорости)",
  "insp.fpsMismatch":
    "Карточка рассчитана на {src} fps, а проект — на {fps} fps: длительность пересчитана, скорость {ratio}× сохраняет темп. Если карточка считает время через useVideoConfig().fps (spring и т. п.), темп всё равно смещается в {inv}×.",
  "insp.layer": "Слой",
  "insp.opacity": "Непрозрачность",
  "insp.scale": "Масштаб",
  "insp.x": "Смещение X",
  "insp.y": "Смещение Y",
  "insp.deleteClip": "Удалить клип",

  "lib.title": "Материалы главы",
  "lib.chapterOnly":
    "Материалы берутся только из этой главы: кадры, озвучка, субтитры и музыка. Они появятся здесь после подключения главы.",

  "prev.toStart": "В начало",
  "prev.playPause": "Воспроизвести / пауза (Пробел)",
  "prev.loop": "Повтор",

  "track.new": "Дорожка {n}",

  "empty.title": "Глава не загружена",
  "empty.body": "Откройте монтажный стол этой главы из узла постобработки на холсте.",
  "empty.note":
    "Монтажный стол показывает материалы только этой главы, ничего не сохраняет в браузере; правки сохраняются через приложение.",

  "error.badProject": "Полученные данные не являются корректным проектом монтажного стола.",
  "error.unknownCard": "В полученных данных есть клипы, которые монтажный стол не может обработать: {ids}",
};

export const STRINGS: Record<Locale, Record<StringKey, string>> = { en: EN, zh: ZH, ru: RU };

const fill = (s: string, params?: Record<string, string | number>) =>
  params ? s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : s;

/** 界面文案（非组件代码也能用：读当前语言，不订阅） */
export const t = (key: StringKey, params?: Record<string, string | number>): string =>
  fill(STRINGS[useLocale.getState().locale][key] ?? EN[key], params);

/** 组件里用：订阅语言变化，切换后重渲染 */
export const useT = () => {
  useLocale((s) => s.locale);
  return t;
};

// —— 内容标签词典（zh → en / ru）——
// 键是卡片 / 翻译器里写的中文原文；" · " 分隔的复合标签按段翻译。查不到会原样显示（中文），一眼能看出漏了。
const LABELS_ZH_EN: Record<string, string> = {
  // 分类
  "工作台": "Workbench",
  "音频": "Audio",
  "素材": "Media",
  // 轨道 / 片段种类
  "转场": "Transitions",
  "字幕": "Captions",
  "叠加层": "Overlays",
  "镜头": "Shots",
  "配音": "Voice-over",
  "音乐": "Music",
  "音效": "SFX",
  "轨道": "Track",
  // 卡名
  "视频素材": "Video clip",
  "解说字幕条": "Caption strip",
  // schema 字段 / 选项
  "文件（public/ 下）": "File (under public/)",
  "适配": "Fit",
  "完整显示": "Contain",
  "铺满裁切": "Cover",
  "静音": "Muted",
  "音量": "Volume",
  "文案": "Copy",
  "底距": "Bottom offset",
  "字号": "Font size",
  "文字色": "Text color",
  "方点色": "Dot color",
  "全大写": "Uppercase",
};
const LABELS_ZH_RU: Record<string, string> = {
  "工作台": "Встроенные",
  "音频": "Аудио",
  "素材": "Медиа",
  "转场": "Переходы",
  "字幕": "Субтитры",
  "叠加层": "Слои",
  "镜头": "Кадры",
  "配音": "Озвучка",
  "音乐": "Музыка",
  "音效": "SFX",
  "轨道": "Дорожка",
  "视频素材": "Видеоклип",
  "解说字幕条": "Полоса субтитров",
  "文件（public/ 下）": "Файл (в public/)",
  "适配": "Вписывание",
  "完整显示": "Целиком",
  "铺满裁切": "Заполнить с обрезкой",
  "静音": "Без звука",
  "音量": "Громкость",
  "文案": "Текст",
  "底距": "Отступ снизу",
  "字号": "Размер шрифта",
  "文字色": "Цвет текста",
  "方点色": "Цвет маркера",
  "全大写": "Заглавными",
};
const TO_ZH: Record<string, string> = {};
for (const dict of [LABELS_ZH_RU, LABELS_ZH_EN])
  for (const [zh, other] of Object.entries(dict)) TO_ZH[other] = zh;
const FROM_ZH: Record<Exclude<Locale, "zh">, Record<string, string>> = { en: LABELS_ZH_EN, ru: LABELS_ZH_RU };
/** 任意语言的已知标签 → 目标语言；查不到返回 undefined */
const lookup = (s: string, to: Locale): string | undefined => {
  const zh = s in LABELS_ZH_EN || s in LABELS_ZH_RU ? s : TO_ZH[s];
  if (!zh) return undefined;
  return to === "zh" ? zh : FROM_ZH[to][zh] ?? zh;
};
// 带数字的标签：「轨道 3」「音效 2」「Track 3」「Дорожка 3」→ 前缀查词典、数字照抄
const NUMBERED = /^(.*\S) (\d+)$/;

const translateSegment = (s: string, to: Locale): string => {
  const hit = lookup(s, to);
  if (hit) return hit;
  const m = NUMBERED.exec(s);
  const prefix = m && lookup(m[1], to);
  if (prefix) return `${prefix} ${m[2]}`;
  return s;
};

/** 内容标签按当前语言展示：中 / 英 / 俄任一已知写法 → 当前语言；查不到原样返回。" · " 复合标签逐段翻译。 */
export const tx = (s: string | undefined | null): string => {
  if (!s) return "";
  const to = useLocale.getState().locale;
  const whole = translateSegment(s, to);
  if (whole !== s || !s.includes(" · ")) return whole;
  return s.split(" · ").map((seg) => translateSegment(seg, to)).join(" · ");
};
export const useTx = () => {
  useLocale((s) => s.locale);
  return tx;
};

/** 卡片名按当前语言展示 */
export const cardName = (card: Pick<CardDef, "name">): string => tx(card.name);
