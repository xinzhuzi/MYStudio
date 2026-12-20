/**
 * MCP 设置页·ComfyUI 引擎区块(1124 超线文件拆分:自 McpSettingsTab 原样搬出;props=域模型对象)。
 * 1221 归属整治:区名改成与内容相称,区内分「用哪台引擎」「维护这台远端引擎」两块;
 * 状态各归各的模块(旧四枚总览胶囊撤掉,其中「本地备胎」量的其实是远端收藏数)。
 */
import type { ReactNode } from "react";
import {
  ENGINE_HOST_LABEL,
  McpRow,
  McpStateChip,
  maintNote,
  type ChipTone,
} from "./McpSettingsParts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EngineDeviceAddForm, EngineDeviceEditDialog } from "./McpDeviceForms";
import { EngineSyncSection } from "./McpEngineSyncSection";
import { TorchUpgradeSection } from "./McpTorchUpgradeSection";
import type { useRemoteEngineAdmin, EngineReach, LocalEngineState } from "./use-remote-engine-admin";
import type { useSshAdmin } from "./use-ssh-admin";
import type { useEngineSyncAdmin } from "./use-engine-sync-admin";
import type { useTorchUpgradeAdmin } from "./use-torch-upgrade-admin";
import type { SectionId } from "./McpSettingsParts";
import { hostnameOf } from "@/stores/settings/engine-presets-store";
import { Monitor, Pencil, Plus, Server, Trash2 } from "lucide-react";

/** 区内分块小标题:竖排,左侧一道主色竖条,与区头(图标+标题)区分层级。 */
function BlockTitle({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="h-3.5 w-0.5 shrink-0 rounded-full bg-primary" aria-hidden />
      <h5 className="text-sm font-semibold text-foreground">{children}</h5>
    </div>
  );
}

/** 远端引擎可达性胶囊(1221:旧胶囊只要配了地址就恒绿)。 */
const REACH_CHIP: Record<EngineReach, { tone: ChipTone; label: string }> = {
  unknown: { tone: "muted", label: "未探测" },
  checking: { tone: "muted", label: "探测中…" },
  ok: { tone: "ok", label: "可达" },
  down: { tone: "bad", label: "不可达" },
};

const LOCAL_ENGINE_CHIP: Record<Exclude<LocalEngineState, "unknown">, { tone: ChipTone; label: string }> = {
  ready: { tone: "ok", label: "已就绪" },
  missing: { tone: "warn", label: "未安装" },
};

/**
 * ComfyUI 引擎区块:当前引擎状态行 + 设备列表(本机行恒在+远端设备行)
 * + 探活结果与详情弹窗,内嵌引擎同步子区与 PyTorch/CUDA 升级子区。
 */
export function McpRemoteEngineSection({
  remoteAdmin,
  sshAdmin,
  syncAdmin,
  torchAdmin,
  collapsedSections,
  toggleSectionCollapsed,
}: {
  remoteAdmin: ReturnType<typeof useRemoteEngineAdmin>;
  sshAdmin: ReturnType<typeof useSshAdmin>;
  syncAdmin: ReturnType<typeof useEngineSyncAdmin>;
  torchAdmin: ReturnType<typeof useTorchUpgradeAdmin>;
  collapsedSections: Set<SectionId>;
  toggleSectionCollapsed: (sectionId: SectionId) => void;
}) {
  const {
    activateDevice,
    activeRemoteUrl,
    addingDevice,
    engineOkDialog,
    enginePresetRemove,
    enginePresets,
    engineReach,
    localEngineState,
    remoteActive,
    remoteProbing,
    remoteSaving,
    remoteTest,
    remoteEngineLoad,
    remoteEngineLoadError,
    setAddDraft,
    setAddingDevice,
    setEditDraft,
    setEditingDevice,
    setEngineOkDialog,
    setRemoteTest,
    testRemoteConnection,
  } = remoteAdmin;
  const {
    sshStatus,
  } = sshAdmin;
  const reach = REACH_CHIP[engineReach];
  const local = localEngineState === "unknown" ? null : LOCAL_ENGINE_CHIP[localEngineState];
  const maint = maintNote(activeRemoteUrl, sshStatus);
  // 状态条上的设备名:收藏里的自定义名。自动起的名就是「主机:端口」,与紧跟其后的
  // 地址重复,不显示两遍。
  const activeLabel = enginePresets.find((p) => p.url === activeRemoteUrl)?.label;
  const activeName =
    activeLabel && activeLabel !== hostnameOf(activeRemoteUrl) ? activeLabel : null;
  // 当前引擎还没读到(本地服务未就绪/读不到)时,不许把「没读到」说成「当前:本机」:
  // 区头与状态行说读取进度,本机行不标「当前生效」(1221 真机走查)。
  const engineLoaded = remoteEngineLoad === "ready";
  const localActive = engineLoaded && !remoteActive;
  return (
<McpRow
              sectionId="remote-engine"
              icon={Server}
              title="ComfyUI 引擎"
              pill={engineLoaded && remoteActive ? "ready" : "neutral"}
              pillLabel={
                engineLoaded
                  ? remoteActive
                    ? "当前:远端"
                    : "当前:本机"
                  : remoteEngineLoad === "loading"
                    ? "读取中…"
                    : "未读取"
              }
              collapsed={collapsedSections.has("remote-engine")}
              onToggle={toggleSectionCollapsed}
            >
              <div
                className="space-y-3 px-5 py-3"
                data-testid="remote-engine-section"
              >
                {/* 当前引擎(1221):一行说清现在出图走哪台、通不通——不依赖收藏列表,
                    生效地址不在收藏里时这里照样显示。可达性来自 hook 的探测。
                    外层沿用旧标识 engine-status-bar(按它取状态的用例/走查不受影响)。 */}
                <div className="space-y-1" data-testid="engine-status-bar">
                <div
                  className="flex flex-wrap items-center gap-2 text-xs"
                  data-testid="engine-current-line"
                >
                  <span className="text-muted-foreground">当前引擎:</span>
                  {!engineLoaded ? (
                    <span
                      className="text-muted-foreground"
                      data-testid="engine-current-pending"
                      data-load={remoteEngineLoad}
                    >
                      {remoteEngineLoad === "loading"
                        ? "正在读取当前引擎…"
                        : `未能读取当前引擎——${remoteEngineLoadError ?? "本地生图服务未运行"}`}
                    </span>
                  ) : remoteActive ? (
                    <>
                      {activeName && (
                        <span className="font-medium text-foreground">{activeName}</span>
                      )}
                      <span className="font-mono text-foreground">{activeRemoteUrl}</span>
                      <McpStateChip
                        tone={reach.tone}
                        data-testid="engine-reach"
                        data-reach={engineReach}
                      >
                        {reach.label}
                      </McpStateChip>
                    </>
                  ) : (
                    <span className="font-medium text-foreground">
                      本机({ENGINE_HOST_LABEL})
                    </span>
                  )}
                </div>
                {remoteActive && engineReach === "down" && (
                  <p
                    className="text-xs leading-4 text-destructive"
                    data-testid="engine-status-hint"
                  >
                    远端引擎不可达——出图会失败,请检查那台机器上的 ComfyUI
                  </p>
                )}
                </div>
                <BlockTitle>用哪台引擎</BlockTitle>
                {/* R1 设备列表(1103 devices-list 役,模仿 ZCode RemoteConnectionSelection):
                本机行恒在恒首 + N 远端设备行;行点击=激活;选中=圆点+高亮+「当前生效」
                徽标(恒恰一行);行内 测试/编辑/删除;底部「+ 添加设备」(ZCode 底部
                新建连接排范式)。多机真源=presets store;生效机=remote-engine.json
                单值切换——列表是配置管理,一时刻一生效机。 */}
                <div className="space-y-2" data-testid="engine-devices-list">
                  {/* 本机行(kind=local):恒在恒首不可删;点行=清地址切回本机 */}
                  <div
                    className={`rounded-xl border p-3 ${localActive ? "border-primary/60 bg-primary/5" : "border-border"}`}
                    data-testid="engine-device-local"
                  >
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="radio"
                        aria-checked={localActive}
                        onClick={() => {
                          if (remoteActive) activateDevice("");
                        }}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left"
                        data-testid="engine-device-local-select"
                        title="选中本机引擎(清空远端地址)"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                          <Monitor
                            className="size-4 text-muted-foreground"
                            aria-hidden
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span
                              className={`h-3 w-3 shrink-0 rounded-full border-2 ${localActive ? "border-primary bg-primary" : "border-muted-foreground/40 bg-transparent"}`}
                              aria-hidden
                            />
                            <span className="truncate text-sm font-medium">
                              本机引擎({ENGINE_HOST_LABEL})
                            </span>
                          </span>
                          <span className="block truncate font-mono text-xs text-muted-foreground">
                            本机 · 启停/模型在「设置 → 本地配置」
                          </span>
                        </span>
                      </button>
                      {localActive && (
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                          当前生效
                        </span>
                      )}
                      {local && (
                        <McpStateChip
                          tone={local.tone}
                          data-testid="engine-device-local-state"
                          data-state={localEngineState}
                          title="本机引擎是否已安装(接替旧「本地备胎」胶囊;装没装以本机引擎状态为准)"
                        >
                          {local.label}
                        </McpStateChip>
                      )}
                    </div>
                  </div>
                  {/* 远端设备行:presets 逐台;点行=保存该机地址生效(saveRemoteEngine
                  成功即自动收藏置顶+LRU 刷新) */}
                  {enginePresets.map((p) => {
                    const isActive = remoteActive && activeRemoteUrl === p.url;
                    return (
                      <div
                        key={p.url}
                        className={`rounded-xl border p-3 ${isActive ? "border-primary/60 bg-primary/5" : "border-border"}`}
                        data-testid="engine-device-remote"
                      >
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={isActive}
                            onClick={() => {
                              if (!isActive) activateDevice(p.url);
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-left"
                            data-testid="engine-device-remote-select"
                            data-url={p.url}
                            title={`切换到 ${p.label}`}
                          >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
                              <Server
                                className="size-4 text-muted-foreground"
                                aria-hidden
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span
                                  className={`h-3 w-3 shrink-0 rounded-full border-2 ${isActive ? "border-primary bg-primary" : "border-muted-foreground/40 bg-transparent"}`}
                                  aria-hidden
                                />
                                <span className="truncate text-sm font-medium">
                                  {p.label}
                                </span>
                              </span>
                              <span className="block truncate font-mono text-xs text-muted-foreground">
                                {p.url}
                              </span>
                            </span>
                          </button>
                          {isActive && (
                            <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                              当前生效
                            </span>
                          )}
                          <span className="flex shrink-0 items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => void testRemoteConnection(p.url)}
                              disabled={remoteProbing}
                              data-testid="engine-device-test"
                              data-url={p.url}
                              title="仅探活不保存"
                            >
                              测试
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => {
                                setEditingDevice(p);
                                setEditDraft({ label: p.label, url: p.url });
                              }}
                              data-testid="engine-device-edit"
                              data-url={p.url}
                            >
                              <Pencil className="mr-0.5 h-3 w-3" aria-hidden />
                              编辑
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                              onClick={() => enginePresetRemove(p.url)}
                              aria-label={`删除设备 ${p.label}`}
                              data-testid="engine-device-delete"
                              data-url={p.url}
                              title="删除设备条目(不改动当前生效引擎)"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden />
                            </Button>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {enginePresets.length === 0 && !addingDevice && (
                    <p
                      className="px-1 text-xs leading-5 text-muted-foreground"
                      data-testid="engine-devices-empty"
                    >
                      暂无远端设备——点下方「添加设备」录入其他机器的引擎地址,可配多台随时切换。
                    </p>
                  )}
                </div>
                {/* + 添加设备(ZCode 底部新建连接排范式):名字选填+地址;可先测试再保存生效 */}
                {!addingDevice ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => {
                      setAddingDevice(true);
                      setAddDraft({ label: "", url: "" });
                      setRemoteTest({ status: "idle" });
                    }}
                    disabled={remoteSaving || remoteProbing}
                    data-testid="engine-device-add"
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
                    添加设备
                  </Button>
                ) : (
                  <EngineDeviceAddForm remoteAdmin={remoteAdmin} />
                )}
                {/* 编辑设备(名字/地址):地址不变=只改名;地址变=删旧加新(自定义名带入),
                被编辑的正是生效机时无缝续活到新地址 */}
                <EngineDeviceEditDialog remoteAdmin={remoteAdmin} />
                {remoteTest.status === "ok" && (
                  <p
                    className="text-xs text-success"
                    data-testid="remote-engine-ok"
                  >
                    {remoteTest.text}
                  </p>
                )}
                {/* 添加表单开着时,错误显示在表单里(同一 testid),这里不重复 */}
                {remoteTest.status === "error" && !addingDevice && (
                  <p
                    className="text-xs text-destructive"
                    data-testid="remote-engine-error"
                  >
                    {remoteTest.message}
                  </p>
                )}
                {/* 1102 F4:探活成功详情弹窗(实机数据:版本/显卡来自 probe 实时取数) */}
                <Dialog
                  open={engineOkDialog !== null}
                  onOpenChange={(open) => !open && setEngineOkDialog(null)}
                >
                  <DialogContent
                    className="max-w-sm"
                    data-testid="remote-engine-ok-dialog"
                  >
                    <DialogHeader>
                      <DialogTitle>引擎连接</DialogTitle>
                      <DialogDescription>
                        {engineOkDialog?.headline}
                      </DialogDescription>
                    </DialogHeader>
                    <p className="text-sm text-muted-foreground">
                      {engineOkDialog?.note}
                    </p>
                    <DialogFooter>
                      <Button size="sm" onClick={() => setEngineOkDialog(null)}>
                        知道了
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
                {/* 维护块(1221):引擎同步与 PyTorch 升级动的是远端机的引擎,经下方
                    SSH 连接执行(1104 C4:留在引擎区,SSH 只是通道)。块首先说清
                    现在能不能维护、为什么不能。 */}
                {remoteActive && (
                  <>
                    <BlockTitle>维护这台远端引擎(经 SSH 执行)</BlockTitle>
                    <p
                      className="flex flex-wrap items-center gap-2 text-xs leading-5"
                      data-testid="engine-maint-note"
                      data-maint={maint.tone}
                    >
                      <McpStateChip tone={maint.tone} data-testid="engine-maint-badge">
                        {maint.badge}
                      </McpStateChip>
                      <span className="text-muted-foreground">{maint.text}</span>
                    </p>
                  </>
                )}
                <EngineSyncSection
                  syncAdmin={syncAdmin}
                  remoteAdmin={remoteAdmin}
                  sshAdmin={sshAdmin}
                  torchAdmin={torchAdmin}
                  collapsedSections={collapsedSections}
                  toggleSectionCollapsed={toggleSectionCollapsed}
                />
                <TorchUpgradeSection
                  remoteAdmin={remoteAdmin}
                  syncAdmin={syncAdmin}
                  torchAdmin={torchAdmin}
                  sshAdmin={sshAdmin}
                  collapsedSections={collapsedSections}
                  toggleSectionCollapsed={toggleSectionCollapsed}
                />
                {/* 1107 修:torch 区原在此 div 外=左缘比引擎同步浅 20px(px-5 容器差);搬入同容器 */}
              </div>
            </McpRow>
  );
}
