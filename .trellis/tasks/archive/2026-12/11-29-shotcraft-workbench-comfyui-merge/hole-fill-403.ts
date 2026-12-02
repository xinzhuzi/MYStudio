// 定谳(主会话独立核实补的一验):真源家两处 remote-image-token.txt 均在且前 8 位 39440165
// =取证抓到的令牌;1108 远端放行分支读的正是此文件 → 真机不应 403。403 只发生在冒烟克隆:
// run-visible-workflow-smoke.mjs:506-537 的「引擎机器级事实带进克隆」只拷 remote-engine.json
// 与 manifest.json,漏拷 remote-image-token.txt。修法落点=冒烟克隆补拷该文件(白名单 apps/build/smoke/**),
// 产品令牌链零改动;并立契约例钉住「三件齐拷」,防回潮。
const cloner = agent("冒烟克隆修复工", {
  system:
    "你是严格按证据施工的工人,TDD 先红后绿。" +
    "已定谳:bridge/storyboards 403 根因=冒烟克隆漏拷 remote-image-token.txt(run-visible-workflow-smoke.mjs:506-537 只拷 remote-engine.json+manifest.json),产品令牌链(image_gen/server.py 的 _authorized 远端放行分支、bridge-action.js 令牌链)**零改动**——真源家有该文件,真机不应 403。" +
    "白名单:apps/build/smoke/run-visible-workflow-smoke.mjs、apps/build/smoke/*.test.*、apps/frontend/config/build-scripts.test.ts(仅当其字面串锁测需要随改)。" +
    "修法:在该「引擎机器级事实带进克隆」段同款口径补拷 remote-image-token.txt(源=真源 comfyui 家,与 remote-engine.json 同源解析;目标=克隆 comfyui 家;文件不存在则跳过并打一行警告,不拦冒烟);加契约例钉「三件齐拷」(源码契约式,验红:撤补拷看红)。" +
    "实弹验证:MYSTUDIO_SMOKE_KEEP_CLONE=1 跑一次真项目冒烟(在 apps/ 下;带 MYSTUDIO_BACKGROUND_WORKFLOW_REPORT_PATH;先查用户在机 ioreg HIDIdleTime<120s 或他会话调试实例在驾则等,最多 30 分钟仍不满足就上报),冒烟 ok 后按取证员同款 CDP 法观察克隆实例 60 秒:GET /comfy/bridge/storyboards 零 403(sidecar 日志同窗核对)。禁 JXA/AppleScript 碰系统进程。" +
    "完工按路径提交。禁 push、禁 worktree、禁破坏性 git 命令;暂存区有他会话暂存件绝不吸走。同一思路失败两次停手上报。",
});
const fixOut = await cloner.ask<FixOut>(
  "按上述修法施工并实弹验证,返回 done/testTail(含验红与 60 秒零 403 读数)/commits/deviations。"
);
report({ ac: "403 修复", state: fixOut.commits.length > 0 ? "通过" : "未过", detail: fixOut.done.join(";").slice(0, 200) }, "board");return fixOut;
