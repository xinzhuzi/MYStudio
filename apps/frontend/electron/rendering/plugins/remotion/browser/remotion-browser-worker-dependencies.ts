import { RenderInternals } from "@remotion/renderer";
import {
  createPreparedVersionFileStore,
  type RemotionBrowserWorkerServiceDependencies,
} from "./remotion-browser-worker-service";

// 把真库和运行时目录接进 worker 服务的地方。单独成件是为了能对着真 @remotion/renderer 测
// (入参只有运行时目录);worker.ts 自己一加载就认 process.parentPort,测试里导不进来。
export function createRemotionBrowserWorkerDependencies(options: {
  runtimeDir: string;
}): RemotionBrowserWorkerServiceDependencies {
  return {
    // 接的是库底层那一个,不是对外那个 ensureBrowser:4.0.550 起对外的那个不管浏览器装没装都先调
    // onBrowserDownload(为了让调用方指定版本),而状态探测靠「调不调回调」判断装没装,走它就恒判未装。
    // 适配器那边传 preferRequestedVersion:false,本机已有默认浏览器就直接返回,只有真要下载才调回调。
    ensureBrowser: RenderInternals.internalEnsureBrowser,
    store: createPreparedVersionFileStore(options.runtimeDir),
  };
}
