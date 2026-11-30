// 本件并入漫影工作室时已修改(来源、许可证与改动清单见包根 ATTRIBUTION-workbench.md)。
import ReactDOM from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// 不包 <React.StrictMode>:StrictMode 会把每个 Remotion Player 挂载两遍,用户看到的就是"闪"。
// 并入版页面由 ComfyUI 作为节点包静态目录提供,画布内以 iframe 载入;页面入口只有这一个。
ReactDOM.createRoot(document.getElementById("root")!).render(<App />);
