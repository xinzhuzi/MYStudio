// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import React, { useRef, useState } from "react";
import type { PropField } from "../cards/types";
import { cardFps, cardProps, inOffsetFps, sourceLength } from "../cards/types";
import { CARDS } from "../cards/registry";
import { findClip, useChapterProject, useStore } from "../store";
import { cardName, tx, useT, useTx } from "../i18n";
import type { ClipData } from "../types";

type DraftChange<T> = (value: T, control: HTMLElement) => void;

function NumberDraft({ value, min, max, step = 1, onChange }: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: DraftChange<number>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clampValue = (value: number) => Math.max(min ?? -Infinity, Math.min(max ?? Infinity, value));
  return (
    <input
      type="text"
      className="number-draft"
      inputMode="decimal"
      role="spinbutton"
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      value={draft ?? String(value)}
      onChange={(event) => {
        const input = event.currentTarget;
        const text = input.value;
        setDraft(text);
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return;
        const parsed = Number(text);
        if (Number.isFinite(parsed)) onChange(clampValue(parsed), input);
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        const next = clampValue(Number((value + (event.key === "ArrowUp" ? step : -step)).toPrecision(12)));
        setDraft(String(next));
        onChange(next, event.currentTarget);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

const isHexColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

function ColorDraft({ value, fallback, onChange }: {
  value: string;
  fallback: string;
  onChange: DraftChange<string>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const nativeValue = isHexColor(value) ? value : isHexColor(fallback) ? fallback : "#000000";
  return (
    <span className="ctl-row">
      <input
        type="color"
        value={nativeValue}
        onChange={(event) => {
          setDraft(null);
          onChange(event.currentTarget.value, event.currentTarget);
        }}
      />
      <input
        type="text"
        className="color-text"
        value={draft ?? value}
        onChange={(event) => {
          const input = event.currentTarget;
          setDraft(input.value);
          if (isHexColor(input.value) && input.value.toLowerCase() !== value.toLowerCase()) {
            onChange(input.value.toLowerCase(), input);
          }
        }}
        onBlur={() => setDraft(null)}
      />
    </span>
  );
}

/** 单个属性控件：按 schema 字段类型渲染 */
const PropControl: React.FC<{
  field: PropField;
  value: unknown;
  onChange: (value: unknown, control?: HTMLElement) => void;
}> = ({ field, value, onChange }) => {
  switch (field.type) {
    case "text":
      return (
        <input
          type="text"
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value, e.target)}
        />
      );
    case "textarea":
      return (
        <textarea
          rows={3}
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value, e.target)}
        />
      );
    case "number":
      return (
        <span className="ctl-row">
          <NumberDraft
            value={Number(value ?? 0)}
            min={field.min}
            max={field.max}
            step={field.step ?? 1}
            onChange={onChange}
          />
          {field.unit && <span className="unit">{field.unit}</span>}
        </span>
      );
    case "slider":
      return (
        <span className="ctl-row">
          <input
            type="range"
            value={Number(value ?? field.default)}
            min={field.min}
            max={field.max}
            step={field.step}
            onChange={(e) => onChange(Number(e.target.value), e.target)}
          />
          <span className="slider-val">
            {Number(value ?? field.default)}
            {field.unit ?? ""}
          </span>
        </span>
      );
    case "color":
      return <ColorDraft value={String(value ?? field.default)} fallback={field.default} onChange={onChange} />;
    case "select":
      return (
        <select
          value={String(value ?? field.default)}
          onChange={(e) => onChange(e.target.value)}
        >
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {tx(o.label)}
            </option>
          ))}
        </select>
      );
    case "boolean":
      return (
        <input
          type="checkbox"
          checked={Boolean(value ?? field.default)}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
  }
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="prop-row">
    <span className="prop-label">{label}</span>
    <span className="prop-ctl">{children}</span>
  </label>
);

export const Inspector: React.FC = () => {
  const t = useT();
  const tx = useTx();
  const project = useChapterProject();
  const selectedClipId = useStore((s) => s.selectedClipId);
  const updateClip = useStore((s) => s.updateClip);
  const updateClipProps = useStore((s) => s.updateClipProps);
  const removeClip = useStore((s) => s.removeClip);
  const commit = useStore((s) => s.commit);

  const hit = selectedClipId ? findClip(project, selectedClipId) : null;
  const session = useRef<{ control: EventTarget; committed: boolean } | null>(null);

  if (!hit) {
    return (
      <div className="inspector">
        <div className="panel-title">{t("insp.title")}</div>
        <div className="inspector-empty dim">
          {t("insp.empty1")}
          <br />
          {t("insp.empty2")}
          <br />
          {t("insp.empty3")}
          <br />
          <br />
          {t("insp.shortcuts1")}
          <br />
          {t("insp.shortcuts2")}
        </div>
      </div>
    );
  }

  const { track, clip } = hit;
  const card = CARDS[clip.cardId];
  const fps = project.fps;
  // 卡片编排帧率 ≠ 工程帧率（只有逐帧编排的卡需要提示；媒体卡按墙钟走无此问题）
  const srcFps = card ? cardFps(card) : fps;
  const fpsMismatch = !!card && card.timing !== "realtime" && srcFps !== fps;
  // 裁入点按源帧计（见 inOffsetFps），秒数换算不能一律用工程 fps
  const inFps = inOffsetFps(card, fps);
  const recordEdit = (control?: HTMLElement) => {
    const current = session.current;
    if (!control || control !== current?.control) {
      commit();
      return;
    }
    if (!current.committed || useStore.getState().past.length === 0) commit();
    current.committed = true;
  };
  const editClip = (patch: Partial<ClipData>, control?: HTMLElement) => {
    const current = findClip(useStore.getState().project, clip.id)?.clip;
    if (!current || Object.entries(patch).every(([key, value]) => Object.is(current[key as keyof ClipData], value))) return;
    recordEdit(control);
    updateClip(clip.id, patch);
  };
  const editProp = (field: PropField, value: unknown, control?: HTMLElement) => {
    const current = findClip(useStore.getState().project, clip.id)?.clip;
    if (!card || !current || Object.is(cardProps(card, current.props)[field.key] ?? field.default, value)) return;
    recordEdit(control);
    updateClipProps(clip.id, { [field.key]: value });
  };

  return (
    <div className="inspector">
      <div className="panel-title" title={`${card ? cardName(card) : clip.cardId} · ${tx(track.name)}`}>
        {card ? cardName(card) : clip.cardId}
        <span className="dim" style={{ marginLeft: 8, fontWeight: 400 }}>
          {tx(track.name)}
        </span>
      </div>

      <div
        key={clip.id}
        className="inspector-scroll"
        onFocusCapture={(event) => { session.current = { control: event.target, committed: false }; }}
        onBlurCapture={(event) => { if (session.current?.control === event.target) session.current = null; }}
        onPointerDownCapture={(event) => {
          const control = event.target;
          if (control instanceof HTMLInputElement && (control.type === "range" || control.type === "color")) {
            session.current = { control, committed: false };
          }
        }}
      >
        {card && card.schema.length > 0 && (
          <section>
            <div className="sec-title">{t("insp.contentStyle")}</div>
            {card.schema.map((field) => (
              <Row key={field.key} label={tx(field.label)}>
                <PropControl
                  field={field}
                  value={cardProps(card, clip.props)[field.key] ?? field.default}
                  onChange={(value, control) => editProp(field, value, control)}
                />
              </Row>
            ))}
          </section>
        )}

        <section>
          <div className="sec-title">{t("insp.timing")}</div>
          <Row label={t("insp.start")}>
            <span className="ctl-row">
              <NumberDraft
                value={Number((clip.start / fps).toFixed(2))}
                min={0}
                step={0.1}
                onChange={(value, control) => editClip({ start: Math.round(value * fps) }, control)}
              />
              <span className="unit">s</span>
            </span>
          </Row>
          <Row label={t("insp.duration")}>
            <span className="ctl-row">
              <NumberDraft
                value={Number((clip.duration / fps).toFixed(2))}
                min={2 / fps}
                step={0.1}
                onChange={(value, control) => editClip({ duration: Math.max(2, Math.round(value * fps)) }, control)}
              />
              <span className="unit">s</span>
            </span>
          </Row>
          <Row label={t("insp.speed")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={clip.speed}
                onChange={(e) => editClip({ speed: Number(e.target.value) }, e.target)}
              />
              <span className="slider-val">{clip.speed}×</span>
            </span>
          </Row>
          <Row label="">
            <span className="ctl-row preset-row">
              {[0.5, 1, 1.5, 2].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`mini preset${clip.speed === v ? " on" : ""}`}
                  onClick={() => editClip({ speed: v })}
                >
                  {v}×
                </button>
              ))}
            </span>
          </Row>
          <Row label={t("insp.inPoint")}>
            <span className="ctl-row">
              <NumberDraft
                value={Number((clip.inOffset / inFps).toFixed(2))}
                min={0}
                step={0.1}
                onChange={(value, control) => editClip({ inOffset: Math.round(value * inFps) }, control)}
              />
              <span className="unit">s</span>
            </span>
          </Row>
          {card && (
            <Row label="">
              <button
                type="button"
                className="mini"
                title={t("insp.restore.title")}
                onClick={() => {
                  editClip({
                    duration: Math.max(
                      2,
                      Math.round((sourceLength(card, fps) - clip.inOffset) / clip.speed),
                    ),
                  });
                }}
              >
                {t("insp.restore")}
              </button>
            </Row>
          )}
          {fpsMismatch && (
            <div className="dim" style={{ fontSize: 11, lineHeight: 1.5, padding: "4px 0 2px" }}>
              {t("insp.fpsMismatch", { src: srcFps, fps, ratio: (srcFps / fps).toFixed(2), inv: (fps / srcFps).toFixed(2) })}
            </div>
          )}
        </section>

        <section>
          <div className="sec-title">{t("insp.layer")}</div>
          <Row label={t("insp.opacity")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={clip.opacity}
                onChange={(e) => editClip({ opacity: Number(e.target.value) }, e.target)}
              />
              <span className="slider-val">{Math.round(clip.opacity * 100)}%</span>
            </span>
          </Row>
          <Row label={t("insp.scale")}>
            <span className="ctl-row">
              <input
                type="range"
                min={0.2}
                max={3}
                step={0.01}
                value={clip.scale}
                onChange={(e) => editClip({ scale: Number(e.target.value) }, e.target)}
              />
              <span className="slider-val">{clip.scale.toFixed(2)}</span>
            </span>
          </Row>
          <Row label={t("insp.x")}>
            <span className="ctl-row">
              <NumberDraft
                value={clip.x}
                step={2}
                onChange={(value, control) => editClip({ x: value }, control)}
              />
              <span className="unit">px</span>
            </span>
          </Row>
          <Row label={t("insp.y")}>
            <span className="ctl-row">
              <NumberDraft
                value={clip.y}
                step={2}
                onChange={(value, control) => editClip({ y: value }, control)}
              />
              <span className="unit">px</span>
            </span>
          </Row>
        </section>

        <section>
          <button className="btn danger" onClick={() => removeClip(clip.id)}>
            {t("insp.deleteClip")}
          </button>
        </section>
      </div>
    </div>
  );
};
