// 12-01 台词通道任务 R5/D8:派发门判据用例(implement.md Task 4 Step 1)。
// 两条判据:①张嘴+画外角色声同镜=拒绝(文案含「拆」);②英译物料缺失或过期=
// 拒绝(文案含「英文画面描述」)。物料有效=放行(空数组)。
import { describe, expect, it } from "vitest";

import type { StoryboardItem } from "@/types/studio";
import type { StoryboardH3DescEn } from "@/types/studio-storyboard-types";
import { h3DescEnSourceSha256 } from "./h3-desc-en";
import { storyboardH3DispatchIssues } from "./h3-dispatch-gate";

function makeShot(overrides: Partial<StoryboardItem> = {}): StoryboardItem {
  return {
    id: "sb-7",
    episodeId: "chapter-001",
    index: 7,
    trackKey: "main",
    trackId: "track-1",
    duration: 5,
    state: "idle",
    prompt: "备用画面描述",
    videoDesc: "雨夜中的石桥，桥下河水泛起涟漪",
    assetIds: [],
    lines: "赵四（冷笑）：想活命？",
    shotSemantics: {
      sceneViewpointId: "bridge",
      personFree: true,
      visibleCharacters: [],
      visibleProps: [],
      actionIn: "雨幕落下",
      actionOut: "水面泛起涟漪",
    },
    ...overrides,
  } as StoryboardItem;
}

async function validMaterial(shot: StoryboardItem): Promise<StoryboardH3DescEn> {
  return {
    videoDesc: "A stone bridge in the rainy night",
    action: "Rain falls; ripples spread",
    sourceSha256: await h3DescEnSourceSha256(shot),
    origin: "auto",
    updatedAt: 1,
  };
}

describe("storyboardH3DispatchIssues", () => {
  it("张嘴+画外角色声同镜→1 条 issue,文案逐字(含「拆」与行数)", async () => {
    // U-A5 后 OS 记法=内心独白(旁白声线,走 mixed 档,与张嘴同镜不再冲突);触发本拒绝的是「画外音」画外人声记法。
    const shot = makeShot({ lines: "赵四（冷笑）：想活命？\n晏燎（画外音、涩）：画外一句" });
    shot.h3DescEn = await validMaterial(shot);
    expect(storyboardH3DispatchIssues(shot)).toEqual([
      "镜头 S07 同时有张嘴台词和画外角色声(2 行),成片混音无法兼顾——请把画外句拆到单独一镜,或改写为「旁白：」/ 内心独白记法「角色名（OS、情绪）：」后重试",
    ]);
  });

  // 1201 U-A5 放宽:张嘴+OS 内心独白同镜不再拒绝(内心独白归旁白声线,走 mixed 档可兼顾)。
  it("张嘴+OS 内心独白同镜→无 issue(U-A5:内心独白归旁白声线,与张嘴同镜走 mixed)", async () => {
    const shot = makeShot({ lines: "赵四（冷笑）：想活命？\n晏燎（OS、涩）：画外一句" });
    shot.h3DescEn = await validMaterial(shot);
    expect(storyboardH3DispatchIssues(shot)).toEqual([]);
  });

  it("张嘴+旁白同镜(库内 S15 形态)+物料有效→无 issue", async () => {
    const shot = makeShot({ lines: "赵四（冷笑）：想活命？\n旁白：雨还在下" });
    shot.h3DescEn = await validMaterial(shot);
    expect(storyboardH3DispatchIssues(shot)).toEqual([]);
  });

  it("物料缺失→issue 含「英文画面描述」", () => {
    const issues = storyboardH3DispatchIssues(makeShot());
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("英文画面描述");
    expect(issues[0]).toContain("镜头 S07");
  });

  it("物料过期(中文源已改)→issue 含「英文画面描述」", async () => {
    const shot = makeShot();
    const material = await validMaterial(shot);
    shot.h3DescEn = material;
    shot.videoDesc = "雨夜中的石桥，桥下河水泛起波纹";
    const issues = storyboardH3DispatchIssues(shot);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("英文画面描述");
  });

  it("物料有效且无通道冲突→空数组(放行)", async () => {
    const shot = makeShot();
    shot.h3DescEn = await validMaterial(shot);
    expect(storyboardH3DispatchIssues(shot)).toEqual([]);
  });
});
