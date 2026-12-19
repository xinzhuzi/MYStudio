import type { ChangeEvent, ComponentType, ReactNode, RefObject } from "react";
import { useId } from "react";
import { Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SelectItem } from "@/components/ui/select";
import { getPresetVoiceOptions } from "@/lib/tts/voice-profile-capabilities";
import type { TtsEngine, VoiceProfile } from "@/types/tts";
import { NO_VOICE_OPTION } from "./LocalTtsPanelPresentation";

type SelectProps = { id?: string; value: string; onValueChange: (value: string) => void; children: ReactNode; className?: string };

export interface VoiceProfileSectionProps {
  profiles: VoiceProfile[]; name: string; language: string; mode: "preset" | "clone"; engine: TtsEngine; modelSize: string;
  voiceId: string; referencePath: string; referenceText: string; instruct: string; uploading: boolean;
  voices: Array<{ id: string; name: string; gender: string; engineLabel: string }>;
  presetSelection: { engine: TtsEngine } | null; supportsInstruction: boolean; referenceInputRef: RefObject<HTMLInputElement | null>;
  Select: ComponentType<SelectProps>; onName: (v: string) => void; onLanguage: (v: string) => void; onMode: (v: "preset" | "clone") => void;
  onEngine: (v: TtsEngine) => void; onModelSize: (v: string) => void; onVoice: (v: string) => void; onReferencePath: (v: string) => void;
  onReferenceText: (v: string) => void; onInstruct: (v: string) => void; onUpload: (e: ChangeEvent<HTMLInputElement>) => void; onCreate: () => void;
}

export function VoiceProfileSection(props: VoiceProfileSectionProps) {
  const { Select, profiles, voices, referenceInputRef } = props;
  const id = useId();
  return <Card variant="glass" className="p-5">
    <div className="mb-4 flex items-center justify-between gap-3"><div><h4 className="text-sm font-semibold text-foreground">声线库</h4><p className="mt-1 text-xs text-muted-foreground">全局 VoiceProfile；分镜内再把旁白或角色绑定到具体 profile。</p></div><span className="text-xs text-muted-foreground">{profiles.length} 个 profile</span></div>
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_150px_160px]"><div className="space-y-2"><Label htmlFor={`${id}-name`} className="text-sm font-medium">名称</Label><Input id={`${id}-name`} value={props.name} onChange={e => props.onName(e.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor={`${id}-language`} className="text-sm font-medium">语言</Label><Select id={`${id}-language`} value={props.language} onValueChange={props.onLanguage}><SelectItem value="zh">中文</SelectItem><SelectItem value="en">English</SelectItem><SelectItem value="ja">日本語</SelectItem><SelectItem value="ko">한국어</SelectItem><SelectItem value="es">Español</SelectItem><SelectItem value="fr">Français</SelectItem></Select></div>
      <div className="space-y-2"><Label htmlFor={`${id}-mode`} className="text-sm font-medium">音色来源</Label><Select id={`${id}-mode`} value={props.mode} onValueChange={v => props.onMode(v as "preset" | "clone")}><SelectItem value="preset">从音色库选</SelectItem><SelectItem value="clone">上传参考音频克隆</SelectItem></Select></div>
      {props.mode === "preset" ? <div className="space-y-2 md:col-span-3"><Label htmlFor={`${id}-voice`} className="text-sm font-medium">音色</Label><Select id={`${id}-voice`} value={props.voiceId} onValueChange={props.onVoice}><SelectItem value={NO_VOICE_OPTION} disabled>{voices.length ? "选择音色（引擎自动确定）" : "当前语言下没有可用音色"}</SelectItem>{voices.map(v => <SelectItem key={v.id} value={v.id}>{v.name} · {v.gender === "female" ? "女" : "男"} · {v.engineLabel}</SelectItem>)}</Select></div> : <>
        <div className="space-y-2 md:col-span-3"><Label htmlFor={`${id}-engine`} className="text-sm font-medium">克隆引擎</Label><Select id={`${id}-engine`} value={props.engine} onValueChange={v => props.onEngine(v as TtsEngine)}><SelectItem value="qwen">Qwen（中文最佳）</SelectItem><SelectItem value="chatterbox">Chatterbox（多语种）</SelectItem><SelectItem value="chatterbox_turbo">Chatterbox 极速版（英文）</SelectItem><SelectItem value="luxtts">LuxTTS（高速英文）</SelectItem><SelectItem value="tada">TADA 1B（英文长文本）</SelectItem></Select></div>
        <div className="space-y-2 md:col-span-3"><Label htmlFor={`${id}-path`} className="text-sm font-medium">参考音频路径</Label><div className="flex gap-2"><Input id={`${id}-path`} className="min-w-0" value={props.referencePath} onChange={e => props.onReferencePath(e.target.value)} /><input ref={referenceInputRef as RefObject<HTMLInputElement>} type="file" accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg" className="hidden" onChange={props.onUpload} /><Button type="button" variant="outline" onClick={() => referenceInputRef.current?.click()} disabled={props.uploading}>{props.uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}上传</Button></div></div>
        <div className="space-y-2 md:col-span-3"><Label htmlFor={`${id}-text`} className="text-sm font-medium">参考文本</Label><Textarea id={`${id}-text`} value={props.referenceText} onChange={e => props.onReferenceText(e.target.value)} rows={3} className="resize-none" /></div>
      </>}
      {props.supportsInstruction && <div className="space-y-2 md:col-span-3"><Label htmlFor={`${id}-instruct`} className="text-sm font-medium">风格指令</Label><Textarea id={`${id}-instruct`} value={props.instruct} onChange={e => props.onInstruct(e.target.value)} rows={2} /></div>}
    </div><div className="mt-4 flex justify-end"><Button variant="primary" onClick={props.onCreate}>创建声线</Button></div>
    {profiles.length > 0 && <div className="mt-4 divide-y divide-border/60 rounded-lg border border-border/60 bg-muted/30">{profiles.map(profile => { const options = profile.presetVoiceId ? getPresetVoiceOptions(profile.defaultEngine, profile.language) : []; const voiceLabel = profile.presetVoiceId ? (options.find(v => v.id === profile.presetVoiceId)?.name || profile.presetVoiceId) : profile.referenceAudioPath ? "克隆音色" : "—"; return <div key={profile.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,140px)] gap-3 px-3 py-2 text-sm"><span className="truncate text-foreground" title={profile.name}>{profile.name}</span><span className="text-xs text-muted-foreground">{profile.type === "preset" ? "预设" : "克隆"}</span><span className="truncate text-xs text-muted-foreground" title={voiceLabel}>{voiceLabel}</span></div>; })}</div>}
  </Card>;
}
