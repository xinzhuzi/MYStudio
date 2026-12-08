import { describe, expect, it } from "vitest";
import sancaiApiTemplate from "./templates/h3-single-shot-template.api.json";
import { applySancaiRefSlots, dedupeSancaiRefs } from "./h3-sancai-ref-slots";
import type { ApiGraph } from "./h3-workflow-shared";

// 1208 用户裁定「同一张参考图只能占一个参考位,不能占多个」:参考位去重与装配两个纯函数的直接测试。
// 夹具＝API 模板原件的深克隆(模板里参考槽 11–18 全在、出厂旁路图名)。
const template = sancaiApiTemplate as unknown as ApiGraph;
const SANCAI_SLOT_IDS = [11, 12, 13, 14, 15, 16, 17, 18] as const;
const clone = (): ApiGraph => JSON.parse(JSON.stringify(template)) as ApiGraph;
const ref = (imageName: string, kind: "character" | "scene" = "character") => ({ name: imageName, kind, imageName });
const names = <T extends { imageName: string }>(items: T[]): string[] => items.map((item) => item.imageName);
const danglingRefs = (graph: ApiGraph): string[] => Object.entries(graph)
  .flatMap(([id, node]) => Object.entries(node.inputs)
    .filter(([, value]) => Array.isArray(value) && typeof value[0] === "string" && !(value[0] in graph))
    .map(([slot]) => `${id}.${slot}`));
/** 条件节点的参考图口(只数 ref_images.ref_image_N;2001 另有一个出厂的裸 ref_images 键,不计入)。 */
const refPorts = (graph: ApiGraph, id: string): string[] =>
  Object.keys(graph[id]!.inputs).filter((key) => key.startsWith("ref_images.ref_image_"));

describe("dedupeSancaiRefs(1208 同图单槽:同一张图只占一个参考位)", () => {
  it("同名参考只留第一张,保序", () => {
    const input = [ref("a.jpg"), ref("b.jpg", "scene"), ref("a.jpg"), ref("c.jpg"), ref("b.jpg", "scene")];
    const kept = dedupeSancaiRefs(input, "frame.jpg", 8);
    expect(names(kept)).toEqual(["a.jpg", "b.jpg", "c.jpg"]);
    expect(kept[1].kind).toBe("scene"); // 留的是原对象,不是拷贝
  });

  it("与主图同名的参考弃用(主图已经占 ref_image_0)", () => {
    expect(names(dedupeSancaiRefs([ref("frame.jpg"), ref("a.jpg"), ref("frame.jpg")], "frame.jpg", 8))).toEqual(["a.jpg"]);
  });

  it("先截槽数(8),再按异图预算(主图+参考 ≤ 8)截尾:最多留 7 张", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ref(`r${i + 1}.jpg`));
    expect(names(dedupeSancaiRefs(ten, "frame.jpg", 8))).toEqual(["r1.jpg", "r2.jpg", "r3.jpg", "r4.jpg", "r5.jpg", "r6.jpg", "r7.jpg"]);
    // 第 8 张超预算被截;它后面若是重复名,同样不占位(改前会照留)
    expect(names(dedupeSancaiRefs([...ten, ref("r1.jpg")], "frame.jpg", 8))).toHaveLength(7);
  });

  it("槽数小于 8 时先按槽数截,截掉的不参与去重", () => {
    const input = [ref("frame.jpg"), ref("a.jpg"), ref("b.jpg")];
    expect(names(dedupeSancaiRefs(input, "frame.jpg", 2))).toEqual(["a.jpg"]); // b.jpg 在第 3 位,先被槽数截掉
  });

  it("图名精确比对:A.jpg 与 a.jpg 是两张图", () => {
    expect(names(dedupeSancaiRefs([ref("A.jpg"), ref("a.jpg")], "frame.jpg", 8))).toEqual(["A.jpg", "a.jpg"]);
  });

  it("undefined 入参得空数组;返回结果互不同名且不含主图名", () => {
    expect(dedupeSancaiRefs(undefined, "frame.jpg", 8)).toEqual([]);
    const input = [ref("frame.jpg"), ref("a.jpg"), ref("a.jpg"), ref("b.jpg"), ref("frame.jpg"), ref("b.jpg")];
    const kept = dedupeSancaiRefs(input, "frame.jpg", 8);
    expect(names(kept)).toEqual(["a.jpg", "b.jpg"]);
    expect(new Set(names(kept)).size).toBe(kept.length);
    expect(names(kept)).not.toContain("frame.jpg");
  });
});

describe("applySancaiRefSlots(参考槽装配:没用到的槽整槽摘除,连输入口一起清)", () => {
  it("两张参考:11、12 写名;13–18 不在图;2001/3031 留 ref_image_0..2(依次连节点 1、11、12),ref_image_3..8 口不在", () => {
    const graph = clone();
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, [ref("a.jpg"), ref("b.jpg", "scene")]);
    expect(graph["11"]!.inputs.image).toBe("a.jpg");
    expect(graph["12"]!.inputs.image).toBe("b.jpg");
    for (let id = 13; id <= 18; id += 1) expect(graph[String(id)]).toBeUndefined();
    for (const id of ["2001", "3031"]) {
      expect(refPorts(graph, id)).toEqual(["ref_images.ref_image_0", "ref_images.ref_image_1", "ref_images.ref_image_2"]);
      expect(graph[id]!.inputs["ref_images.ref_image_0"]).toEqual(["1", 0]);
      expect(graph[id]!.inputs["ref_images.ref_image_1"]).toEqual(["11", 0]);
      expect(graph[id]!.inputs["ref_images.ref_image_2"]).toEqual(["12", 0]); // 节点 12 连的正是 ref_image_2,不能摘
      for (let n = 3; n <= 8; n += 1) expect(graph[id]!.inputs[`ref_images.ref_image_${n}`]).toBeUndefined();
    }
    // 扩写段的两个来源口:11、12 都在场 → 保留
    expect(graph["6033"]!.inputs.on_false).toEqual(["11", 0]);
    expect(graph["6034"]!.inputs.on_true).toEqual(["12", 0]);
    expect(danglingRefs(graph)).toEqual([]);
  });

  it("空数组＝参考槽全摘:11–18 不在图,2001/3031 只剩 ref_image_0,扩写段连到 11、12 的口被清;全图零悬空", () => {
    const graph = clone();
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, []);
    for (let id = 11; id <= 18; id += 1) expect(graph[String(id)]).toBeUndefined();
    for (const id of ["2001", "3031"]) {
      expect(refPorts(graph, id)).toEqual(["ref_images.ref_image_0"]);
      expect(graph[id]!.inputs["ref_images.ref_image_0"]).toEqual(["1", 0]);
    }
    expect(graph["6033"]!.inputs.on_false).toBeUndefined();
    expect(graph["6033"]!.inputs.on_true).toEqual(["31", 0]); // 不连参考槽的口不动
    expect(graph["6034"]!.inputs.on_true).toBeUndefined();
    expect(danglingRefs(graph)).toEqual([]);
  });

  it("一张参考:只留 11;6034.on_true(←12)被清、6033.on_false(←11)保留", () => {
    const graph = clone();
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, [ref("a.jpg")]);
    expect(graph["11"]!.inputs.image).toBe("a.jpg");
    expect(graph["12"]).toBeUndefined();
    expect(graph["6033"]!.inputs.on_false).toEqual(["11", 0]);
    expect(graph["6034"]!.inputs.on_true).toBeUndefined();
    for (const id of ["2001", "3031"]) expect(refPorts(graph, id)).toEqual(["ref_images.ref_image_0", "ref_images.ref_image_1"]);
    expect(danglingRefs(graph)).toEqual([]);
  });

  it("八张参考:全槽在图;除 11–18 的图名外,全图与模板逐键相同", () => {
    const graph = clone();
    const eight = Array.from({ length: 8 }, (_, i) => ref(`r${i + 1}.jpg`));
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, eight);
    expect(Object.keys(graph)).toEqual(Object.keys(template));
    const expected = clone();
    eight.forEach((item, i) => { expected[String(SANCAI_SLOT_IDS[i])]!.inputs.image = item.imageName; });
    expect(graph).toEqual(expected);
    expect(danglingRefs(graph)).toEqual([]);
  });

  it("只认连线数组:数字与字符串值恰好是「11」也不动;2001 出厂的裸 ref_images 键(空串)不动", () => {
    const graph = clone();
    graph["2001"]!.inputs.probe_number = 11;
    graph["2001"]!.inputs.probe_string = "11";
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, []);
    expect(graph["2001"]!.inputs.probe_number).toBe(11);
    expect(graph["2001"]!.inputs.probe_string).toBe("11");
    expect(graph["2001"]!.inputs.ref_images).toBe("");
    expect(graph["3031"]!.inputs.ref_images).toBeUndefined(); // 3031 出厂就没有这个裸键
  });

  it("模板漂移 fail-closed:要写名或要摘的槽号在图里不是 LoadImage → 抛错,不静默", () => {
    const wrongType = clone();
    wrongType["12"]!.class_type = "NotALoadImage";
    expect(() => applySancaiRefSlots(wrongType, SANCAI_SLOT_IDS, [ref("a.jpg"), ref("b.jpg")]))
      .toThrow(/drift: node 12 must be LoadImage/);
    const missing = clone();
    delete missing["18"];
    expect(() => applySancaiRefSlots(missing, SANCAI_SLOT_IDS, [])).toThrow(/drift: node 18 must be LoadImage/);
  });

  it("只在克隆上动手:模板原件的参考槽照旧全在", () => {
    const graph = clone();
    applySancaiRefSlots(graph, SANCAI_SLOT_IDS, []);
    for (let id = 11; id <= 18; id += 1) expect(template[String(id)]?.class_type).toBe("LoadImage");
    expect(refPorts(template, "3031")).toHaveLength(9);
  });
});
