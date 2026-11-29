# A.6 官方对话框/提示服务探针(2026-11-28 13:41,真机网页视图内执行,只读)

环境:漫影工作室装机版(12:43 打包)自起实例 9397;引擎网页视图 `http://192.168.0.101:17000`(ComfyUI 前端 1.59.6 / 内核 0.46.3,远端 Windows);执行方式=CDP `Runtime.evaluate`。

## ① 实际方法名

`Object.keys(app.extensionManager.dialog)`(全文):

```
showExecutionErrorDialog, showErrorDialog, prompt, confirm, showExtensionDialog,
showLayoutDialog, showSmallLayoutDialog, showApiNodesSignInDialog, showSignInDialog,
showUpdatePasswordDialog, showTopUpCreditsDialog, showSubscriptionRequiredDialog,
showBillingComingSoonDialog, showCancelSubscriptionDialog, showCancelSubscriptionFlow,
showDowngradeToPersonalDialog, showDeleteWorkspaceDialog, showCreateWorkspaceDialog,
showTeamWorkspacesDialog, showLeaveWorkspaceDialog, showEditWorkspaceDialog,
showRemoveMemberDialog, showChangeMemberRoleDialog, showSetMemberCreditLimitDialog,
showRevokeInviteDialog, showInviteMemberDialog, showInviteMemberUpsellDialog,
showInviteLinkInvalidDialog, showInviteWrongAccountDialog, showCloudNotification, showPublishDialog
```

`Object.keys(app.extensionManager.toast)`:

```
add, addAlert, dismiss, dismissAll, error, info, loading, success, warning
```

**注意:两处都没有 `show`**——盘点档 §5 静态分析写的 `showDialog(...)`/`dialog.show` 在本版不存在;盘点 §5 的 `confirm({title,message,type})`、`prompt({title,message,defaultValue})` 与实际方法名吻合;富内容入口应为 **`showExtensionDialog`**(另有 `showLayoutDialog`/`showSmallLayoutDialog` 两个布局变体)。

## ② 富内容承载三项

1. `import("/scripts/vue.js")` → **失败**,报错原文:
   `Failed to fetch dynamically imported module: http://192.168.0.101:17000/scripts/vue.js`
2. `window.Vue` = **undefined**;`window.ComfyVue` = **undefined**。
3. `app.extensionManager.dialog.show` = **undefined**(无此方法,传只带 `render` 的普通对象无从谈起)。改试最近似入口:
   `dialog.showExtensionDialog({ title: "stageA 探针", render: () => HTMLDivElement })`
   → **调用不抛错,返回 `[object Object]`**;但 600ms 后截屏(a6-official-dialog-probe.png)画面上**没有出现任何居中对话框/遮罩**——普通 DOM render 函数未被渲染,推断该口需要 Vue 组件形态的入参(签名细节未再深挖,超本探针范围)。

## 结论(供 design.md §8.3 第二期选型)

- 提示/确认/输入:官方路径**通畅**——`toast.add/info/error/success/warning/loading` 与 `dialog.prompt/confirm` 均在案、方法名已钉死。
- 富内容(详情、分镜表、看图):**Vue 不可得**(`/scripts/vue.js` 404、`window.Vue/ComfyVue` 无、运行时 Vue 在哈希命名的 vendor chunk 里不暴露);`showExtensionDialog` 存在但普通 DOM render 无声无息。
- → 第二期若走官方对话框承载富内容,必须先解决「把手工 DOM 包装成 Vue 组件」(如运行时 `h()`/`defineComponent` 从 vendor chunk 再导出——未验证);否则按盘点 §5 的退路:**统一自绘浮层壳**(一套代币、复用最大化/层级/焦点规则)。方案 A/B 取舍交主会话按本探针裁定。

## 附:探针过程中的发现

- 引擎前端把 `app.extensionManager` 挂满 27 个键(含我们已在用的 `workflow/setting/registerSidebarTab`),服务面比盘点 §5 记的更宽。
- 本探针在实例④冲刺窗口完成;探针对话框未在画面留残(600ms 快照无窗,Esc 兜底已发)。
