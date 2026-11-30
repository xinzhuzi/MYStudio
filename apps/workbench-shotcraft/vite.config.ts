import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 后期制作工作台(并入版)构建配置——只出静态包。
// - base "./":产物挂在 ComfyUI 的节点包静态子路径(/extensions/my-nodes/workbench/——
//   URL 根=WEB_DIRECTORY 即 my_nodes/web/,目录名 web 不进 URL;1130 复核裁定),
//   资源必须相对引用,根绝对引用在子路径下必 404。
// - 脚本件后缀 .mjs:ComfyUI 的 GET /extensions 把节点包网页目录下所有 .js 列为插件脚本,
//   前端逐个动态 import();产物若叫 .js,整个 bundle 会在宿主页启动时被当插件执行。
//   .mjs 不在该 glob 内,引擎按 text/javascript 提供。
// - 只构建到暂存目录 .build-staging/,由 scripts/build.mjs 断言后发布入库
//   (节点包目录不在这里直接写,防 outDir 配错伤到在役文件)。
const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root,
  base: "./",
  plugins: [react()],
  build: {
    outDir: ".build-staging",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name]-[hash].mjs",
        chunkFileNames: "assets/[name]-[hash].mjs",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
