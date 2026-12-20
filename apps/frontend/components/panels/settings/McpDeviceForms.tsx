/**
 * MCP 设置页·远程设备表单与弹窗(1124 超线文件拆分:自 McpSettingsTab 原样搬出;props=域模型对象,块内零改动)。
 */
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useRemoteEngineAdmin } from "./use-remote-engine-admin";

/**
 * 添加设备表单(名字选填+地址;可先测试再保存生效)。
 * 1221:地址只填 IP 也行(解析时自动补协议与端口);存不成表单不收起,错误显示在表单里。
 */
export function EngineDeviceAddForm({
  remoteAdmin,
}: {
  remoteAdmin: ReturnType<typeof useRemoteEngineAdmin>;
}) {
  const {
    addDraft,
    remoteProbing,
    remoteSaving,
    remoteTest,
    setAddDraft,
    setAddingDevice,
    setRemoteTest,
    submitAddDevice,
    testRemoteConnection,
  } = remoteAdmin;
  return (
<div
                    className="space-y-2.5 rounded-xl border border-border p-3"
                    data-testid="engine-device-add-form"
                  >
                    <div className="grid gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="engine-device-name">设备名(选填)</Label>
                        <Input
                          id="engine-device-name"
                          value={addDraft.label}
                          onChange={(e) =>
                            setAddDraft((prev) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          placeholder="如:Windows 主力(缺省=主机地址)"
                          data-testid="engine-device-add-name"
                          spellCheck={false}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="engine-device-url">引擎地址</Label>
                        <Input
                          id="engine-device-url"
                          value={addDraft.url}
                          onChange={(e) =>
                            setAddDraft((prev) => ({
                              ...prev,
                              url: e.target.value,
                            }))
                          }
                          placeholder="只填 IP 也可以(自动补 http:// 与端口 17000)"
                          data-testid="engine-device-add-url"
                          spellCheck={false}
                        />
                      </div>
                    </div>
                    {/* 1221:错误显示在表单里;testid 与区外的错误行相同(同一时刻只渲染一处) */}
                    {remoteTest.status === "error" && (
                      <p
                        className="text-xs text-destructive"
                        data-testid="remote-engine-error"
                      >
                        {remoteTest.message}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void testRemoteConnection(addDraft.url)
                        }
                        disabled={
                          remoteProbing || remoteSaving || !addDraft.url.trim()
                        }
                        data-testid="engine-device-add-test"
                      >
                        {remoteProbing ? "测试中…" : "测试连接"}
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void submitAddDevice()}
                        disabled={remoteSaving || !addDraft.url.trim()}
                        data-testid="engine-device-add-save"
                      >
                        {remoteSaving ? "保存中…" : "保存并生效"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          // 取消=这次添加作废,表单里的测试结果一并清掉(1221 真机走查:
                          // 不清的话,表单一收错误提示就跳到按钮下方留着的)
                          setAddingDevice(false);
                          setRemoteTest({ status: "idle" });
                        }}
                        // 测试进行中不让取消:表单先收起的话,迟到的测试结果会落到按钮下方
                        disabled={remoteSaving || remoteProbing}
                        data-testid="engine-device-add-cancel"
                      >
                        取消
                      </Button>
                    </div>
                  </div>
  );
}

/**
 * 编辑设备弹窗(改名或换地址;生效中的设备换地址自动切到新地址)。
 */
export function EngineDeviceEditDialog({
  remoteAdmin,
}: {
  remoteAdmin: ReturnType<typeof useRemoteEngineAdmin>;
}) {
  const {
    editDraft,
    editingDevice,
    setEditDraft,
    setEditingDevice,
    submitEditDevice,
  } = remoteAdmin;
  return (
<Dialog
                  open={editingDevice !== null}
                  onOpenChange={(open) => !open && setEditingDevice(null)}
                >
                  <DialogContent
                    className="max-w-sm"
                    data-testid="engine-device-edit-dialog"
                  >
                    <DialogHeader>
                      <DialogTitle>编辑设备</DialogTitle>
                      <DialogDescription>
                        改名或换地址;正在生效的设备换地址会自动切到新地址。
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="engine-device-edit-name">设备名</Label>
                        <Input
                          id="engine-device-edit-name"
                          value={editDraft.label}
                          onChange={(e) =>
                            setEditDraft((prev) => ({
                              ...prev,
                              label: e.target.value,
                            }))
                          }
                          data-testid="engine-device-edit-name"
                          spellCheck={false}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="engine-device-edit-url">引擎地址</Label>
                        <Input
                          id="engine-device-edit-url"
                          value={editDraft.url}
                          onChange={(e) =>
                            setEditDraft((prev) => ({
                              ...prev,
                              url: e.target.value,
                            }))
                          }
                          data-testid="engine-device-edit-url"
                          placeholder="只填 IP 也可以(自动补 http:// 与端口 17000)"
                          spellCheck={false}
                        />
                      </div>
                    </div>
                    <DialogFooter>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingDevice(null)}
                      >
                        取消
                      </Button>
                      <Button
                        size="sm"
                        onClick={submitEditDevice}
                        data-testid="engine-device-edit-save"
                      >
                        保存
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
  );
}
