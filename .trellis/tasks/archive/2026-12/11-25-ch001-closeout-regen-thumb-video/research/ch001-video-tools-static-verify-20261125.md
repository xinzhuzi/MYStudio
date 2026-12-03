# ch-001 视频门与核验脚本静态复核（2026-11-25）

## 结果

- 现存脚本已核实，不重写：`apps/build/scripts/campaigns/ch001_video_gate_1125.py`（12594 bytes，SHA-256 `7cdad290f35fc2807f5cb576e94f5563110d7951a311bbff3414cce95229feee`）；`apps/build/scripts/campaigns/ch001_video_postcheck_1125.py`（7469 bytes，SHA-256 `01c417b3ed5c2cf94d651cdada3d3e8ccd3fa8d532efa4a96b445fbbd0cf2391`）。
- 两脚本 `ast.parse` 均通过；各自 `python3 -I -B <script> --help` 均 exit 0，参数和计划一致。
- 首帧审阅材料：[19镜首帧缩略总览](ch001-19-first-frames_thumb.png) 与 [输入指纹清单](ch001-19-first-frames-review-20261125.json)。生成时核对 S01–S19 各一张、没有改原图；总览 754×697、638359 bytes（<1 MB）。
- 本轮静态快照：19 张均存在；距最近一张修改约454分钟，canonical-line PRD 距修改约345分钟；`_v3-wip` 的 `_work` 文件近30分钟计数为0。此快照只说明文件齐全/静默时间，不代表用户已审阅。

## 仍未做

- 未运行 `ch001_video_gate_1125.py`：其 G1 需要用户看过19张并确认；G3 还需要当时引擎队列为空及用户确认独占时间窗。
- 未运行产物 postcheck：当前尚无本轮新生成的视频。
- 未在 App 发车、未触发 TTS/视频生成、未改生产分镜数据或删除引擎文件。

## 任务台账校正

`prd.md` AC10 与本次实际盘点一致：门检脚本已经存在但未运行。`implement.md` Task 10 Step 1 仍未勾，现有两脚本的静态语法与 CLI 帮助复核完成后，可将该步骤登记为完成；AC10–AC13 继续开放。
