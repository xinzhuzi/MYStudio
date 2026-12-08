# ComfyUI 故障处理手册（AICG3D，98 条）

来源：https://www.aigcsi.cn/comfyui-fix.html · 抓取日期 2026-12-07 · 仅作排错参考，命令中的 Windows 路径/实例名需按本机替换。

## A01 最后合成视频报「最后合成需要 FFmpeg」（缺 imageio-ffmpeg）
关键词：最后合成需要 FFmpeg · RuntimeError · imageio-ffmpeg · AICG3D_H3SequenceCombine · No module named 'imageio_ffmpeg' · 13 号无限长视频

**现象**

多段视频 / 13 号无限长视频工作流跑到最后合成那一步，节点抛 RuntimeError，提示合成需要 FFmpeg。

**原因**

合成节点要用 FFmpeg 推视频流；当前实例的 .venv 里没有 imageio-ffmpeg，系统 PATH 里也没有 ffmpeg.exe。

**处理**

- 先确认当前在跑的是哪个实例（见 D01），后面所有命令都用这个实例的 python.exe，否则装了也白装。

- 激活虚拟环境后安装（推荐，imageio-ffmpeg 自带 ffmpeg.exe，不用另外下载）。

```
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\.venv\Scripts\Activate.ps1
python -m pip install imageio-ffmpeg -i https://pypi.tuna.tsinghua.edu.cn/simple
```

- 不想激活也可以直接用绝对路径安装，路径含空格和括号时引号和 & 都不能省。

```
& "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\.venv\Scripts\python.exe" -m pip install imageio-ffmpeg -i https://pypi.tuna.tsinghua.edu.cn/simple
```

- 看到 Successfully installed 后，完全关闭 ComfyUI（任务管理器结束所有 python.exe），再重新启动。

          
          验证　python -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())" → 打印出 ...\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-*.exe 的路径 = 正常；报 ModuleNotFoundError = 装到别的实例了，回第 1 步。
          备注　装完必须完全重启 ComfyUI 才生效，只关窗口不够。

---

## A02 安装系统级 FFmpeg 并加入 PATH
关键词：winget · Gyan.FFmpeg · ffmpeg-release-full · PATH · 环境变量 · ffmpeg -version

**现象**

需要系统级 ffmpeg（多个软件共用），或 imageio-ffmpeg 方案不生效。

**原因**

节点或脚本按 PATH 去找 ffmpeg。

**处理**

- 命令行装最省事（winget 自带完整包，含 ffprobe，一般会自动写 PATH）。

```
winget install --id=Gyan.FFmpeg -e
```

- 或从官网下载 ffmpeg-release-full.7z，解压到固定目录（例如 C:\ffmpeg），确认 C:\ffmpeg\bin 里有 ffmpeg.exe、ffprobe.exe、ffplay.exe。

- Win 搜索「编辑系统环境变量」→ 环境变量 → 系统变量里选中 Path → 编辑 → 新建 → 粘贴 C:\ffmpeg\bin → 连点三次确定。

- 关掉所有已开的终端窗口，重新打开一个，再重启 ComfyUI。

          
          验证　ffmpeg -version
          备注　winget 装在 %LOCALAPPDATA%\Microsoft\WinGet\Packages\Gyan.FFmpeg_...\ffmpeg-x.x-full_build\bin（管理员运行时装在 C:\Program Files\WinGet\Packages\ 下）。解压常见「套娃」两层同名目录，别把外层当 bin。

---

## A03 用 VHS_FORCE_FFMPEG_PATH 精确指定 ffmpeg.exe
关键词：VHS_FORCE_FFMPEG_PATH · VideoHelperSuite · 指定 ffmpeg 路径

**现象**

机器上已有 ffmpeg.exe，只想告诉节点它在哪，不想动系统 PATH。

**原因**

VHS 系（Video Helper Suite）相关节点会优先读这个环境变量。

**处理**

- 「编辑系统环境变量」→ 环境变量 → 新建变量：变量名 VHS_FORCE_FFMPEG_PATH，变量值填 ffmpeg.exe 的完整路径（例如 C:\ffmpeg\bin\ffmpeg.exe，是文件不是目录）。

- 保存后完全重启 ComfyUI。

          
          验证　重跑节点不再报 FFmpeg 缺失
          备注　节点会在这个 exe 的同级目录里顺便找 ffprobe.exe；只对 VHS 相关系节点有效，其他节点仍走 PATH。

---

## A04 物理搬运法（把 exe 丢进 .venv\Scripts，最终兜底）
关键词：ffprobe · ffmpeg.exe · 物理搬运 · .venv\Scripts · 找不到 ffmpeg · 成功率最高

**现象**

环境变量怎么配都不生效，节点依旧报找不到 ffmpeg / ffprobe。

**原因**

ComfyUI 走不到系统 PATH 时，会到自己 Python 环境的 Scripts 目录里找工具。

**处理**

- 打开 FFmpeg 的 bin 目录（例如 C:\ffmpeg-7.1.1-full_build\ffmpeg-7.1.1-full_build\bin）。

- 选中 ffmpeg.exe、ffplay.exe、ffprobe.exe 三个文件，Ctrl+C 复制。

- 粘贴到 <实例根>\.venv\Scripts（和 python.exe 同一个文件夹，提示需要权限点「继续」）。

- 彻底关闭 ComfyUI 后台和网页，重新启动。

          
          验证　目视确认 Scripts 里有 ffprobe.exe，再跑节点
          备注　纯鼠标操作、成功率最高，代价是换环境 / 重装后要再做一遍；只搬 ffmpeg.exe 不够，ffprobe.exe 必须一起搬。

---

## A05 视频裁剪节点报「需要与 FFmpeg 配套的 ffprobe」
关键词：ffprobe · 需要与 FFmpeg 配套 · MiniMax H3 Aicg 视频裁剪 · ffmpeg 有但缺 ffprobe

**现象**

裁剪 / 分析视频的节点报错，提示需要 ffprobe；或 ffmpeg 装了但节点仍报找不到配套工具。

**原因**

只装了 ffmpeg.exe，没装 ffprobe.exe；或 ffprobe 不在 PATH / Scripts 里。

**处理**

- 装完整版 FFmpeg（winget、官网 full 包、国内镜像见 A06 均可），确认 bin 里三个 exe 都在。

- 把 bin 加进系统 PATH（A02），或直接用物理搬运法（A04）放到 .venv\Scripts。

- 完全重启 ComfyUI 再跑节点。

          
          验证　新开 CMD 输入 ffprobe -version
          备注　绿色版 FFmpeg 里 ffmpeg.exe、ffprobe.exe、ffplay.exe 是三个独立文件，缺一个就会报这套错。

---

## A06 FFmpeg 国内下载渠道（winget / 官网都太慢时）
关键词：FFmpeg 下载慢 · 国内镜像 · Gitee · 夸克网盘 · 蓝奏云 · full_build

**现象**

winget install 或官网下载龟速、中断。

**原因**

下载源在境外。

**处理**

- 优先 Gitee 上同步的 GitHub Windows 构建版（搜 ffmpeg win64 gpl，下载 zip，解压取 bin）。

- 备选国内网盘分享的 ffmpeg-x.x-full_build.7z（夸克 / 蓝奏云），同样只取 bin。

- 解压后按 A02 加 PATH，或按 A04 物理搬运。

          
          验证　ffprobe -version
          备注　下载完先看清 bin 在第几层目录；路径里带中文/空格不影响运行，但建议放 C:\ffmpeg 这种干净路径。

---

## A07 PATH 配了 ffprobe 仍不生效的排查清单
关键词：无法将 ffprobe 识别为 cmdlet · 不是内部或外部命令 · 环境变量没生效 · 套娃目录 · 重启终端 · setx

**现象**

明明把 bin 加进了 Path，ffprobe -version 还是报「无法将 ffprobe 项识别为 cmdlet」。

**原因**

四种常见原因：①路径少了 \bin；②解压套娃、加的是外层目录；③加到了用户变量 / 系统变量里错的那一边；④旧终端没刷新环境变量（或「确定」没点够没保存）。

**处理**

- 先定位真实文件：Get-ChildItem -Path C:\ffmpeg -Recurse -Filter ffprobe.exe，复制它上一级 bin 目录的完整路径。

- 打开「编辑系统环境变量」→ 环境变量 → 系统变量 Path → 编辑 → 新建 → 粘贴该 bin 路径 → 连点三次确定关掉所有窗口。

- 关掉电脑上所有 PowerShell / CMD 窗口，重新开一个全新窗口测试。

          
          验证　全新 CMD 里 ffprobe -version 能刷出版本号
          备注　不要用 setx 去拼 PATH（会截断原有变量、可能搞坏系统环境）；还不行就走 A04 物理搬运或 A08 启动脚本注入。

---

## A08 启动脚本里注入 PATH（绕过系统环境变量）
关键词：bat 注入 PATH · set PATH · 启动脚本 · 绕过环境变量

**现象**

系统环境变量怎么改都不生效、没有权限改，或只想让 ComfyUI 看到 ffmpeg。

**原因**

在进程内临时改 PATH，最省事也最稳。

**处理**

- 找到启动用的 .bat（桌面版没有就自建，见 E03），右键「编辑」。

- 在 @echo off 下面加一行，路径换成自己的 bin。

```
set PATH=C:\ffmpeg-7.1.1-full_build\ffmpeg-7.1.1-full_build\bin;%PATH%
```

- 保存，以后只用这个 bat 启动 ComfyUI。

          
          验证　用该 bat 启动后跑节点不再报缺 ffprobe
          备注　只影响用这个 bat 启动的进程，不影响系统其他软件。

---

## B01 启动卡在自动安装 imageio-ffmpeg（38.9MB，卡 20 分钟）
关键词：ComfyUI-Manager · EXECUTE => pip install · install-scripts.txt · 启动卡住 · 卡 20 分钟 · progress 卡住

**现象**

启动日志出现 [ComfyUI-Manager] EXECUTE => [... 'pip','install','imageio-ffmpeg']，然后长时间不动，约 20 分钟后报超时。

**原因**

Manager 读到插件 requirements.txt 里的 imageio-ffmpeg，走境外 PyPI 下载 38.9MB 的包，速度只有几十 kB/s，看起来像卡死。

**处理**

- 先手动装好（走清华源，几秒完成），装的必须是当前实例的 python。

- 结束所有 python.exe，再删掉 Manager 的任务队列文件，否则它还会重试。

```
& "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\.venv\Scripts\python.exe" -m pip install imageio-ffmpeg -i https://pypi.tuna.tsinghua.edu.cn/simple
Remove-Item -LiteralPath "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\__manager\install-scripts.txt" -Force
```

- 顺手让以后的 pip 都走镜像：在启动 .bat 里 @echo off 之后加 set PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple。

          
          验证　重启后日志里不再出现 EXECUTE => pip install
          备注　删 install-scripts.txt 只是清空队列，Manager 下次启动仍会扫描插件重新生成任务，根治看 B02 / B03。

---

## B02 删了队列还卡：真正的触发源是插件 requirements.txt / install.py
关键词：requirements.txt · install.py · Execute management script for · 重复安装 · aicg3d-h3-suite

**现象**

install-scripts.txt 删了（甚至根本不存在），启动依旧执行 pip install 某个包。

**原因**

Manager 每次启动都会扫描每个插件目录下的 requirements.txt 与 install.py 并执行其中的安装；队列文件只是「未完成任务记录」。

**处理**

- 在日志里找 ## Execute management script for '...\custom_nodes\<插件名>'，确定是哪个插件在触发。

- 打开该插件的 requirements.txt，把卡住的那一行前面加 # 注释掉；没有 requirements.txt 就看 install.py 里有没有写死 pip install / subprocess 调用。

- 如果注释不生效（见 B03），直接把文件改名，或加黑名单（B06）兜底。

          
          验证　重启后该插件的 pip install 行消失
          备注　触发源也可能藏在插件 __init__.py 里动态调 pip；这种只能靠黑名单或临时把插件目录改名 .bak 验证。

---

## B03 注释 requirements.txt 没生效，最彻底的做法是改名
关键词：注释无效 · 改名 requirements.txt.bak · Manager 仍安装 · 改错实例 · 编码 BOM

**现象**

已经把 imageio-ffmpeg / librosa 那行注释掉了，日志里照样在装。

**原因**

①改的是另一个实例（机器上常有 ComfyUI 与 ComfyUI (1) 两套）；②编辑器保存时加了 BOM / 换了换行，Manager 解析异常；③插件目录里有 install.py，优先执行，绕过了 requirements.txt。

**处理**

- 先结束所有 python.exe，确认改的就是当前实例（见 D01）。

- 把 requirements.txt 直接改名为 requirements.txt.bak，让 Manager 找不到安装清单；有 install.py 一并改名。

- 依赖已手动装好，插件运行时不需要这两个文件，改名不影响使用。

```
Rename-Item -LiteralPath "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\custom_nodes\aicg3d-h3-suite\requirements.txt" -NewName "requirements.txt.bak" -Force
```

          
          验证　重启日志里不再出现 [ComfyUI-Manager] Starting dependency installation 下面那一串 EXECUTE
          备注　插件升级 / 重装会还原清单，升级前后记得处理；平时留着 .bak 备份即可。

---

## B04 config.ini 两项：禁止启动时装依赖 + 强制离线
关键词：config.ini · always_lazy_install · network_mode offline · ComfyUI-Manager 配置

**现象**

想让 Manager 别在启动阶段自动跑 pip、别联网拉节点列表。

**原因**

默认 public 模式会联网检查依赖并安装。

**处理**

- 编辑 <实例根>\user\__manager\config.ini，保留你原来的 channel_url / bypass_ssl / security_level，加上这两项。

```
[default]
channel_url = https://cdn.jsdelivr.net/gh/ltdrdata/ComfyUI-Manager@main
bypass_ssl = true
security_level = normal
network_mode = offline
always_lazy_install = False
```

- 保存后完全关闭 ComfyUI（结束所有 python.exe）再启动。

          
          验证　日志出现 [ComfyUI-Manager] network_mode: offline，且不再有 EXECUTE => pip install
          备注　offline 会让「安装缺失节点 / 更新节点列表」暂时不可用；以后要装插件改回 public，但 always_lazy_install = False 建议保留。offline 只管联网，管不住 pip 依赖安装。

---

## B05 channels.list 不是 pip 源，别乱改
关键词：channels.list · 节点数据库 · pip 源 · 改错文件

**现象**

以为 channels.list 是下载源，想在里面加国内镜像来解决 pip 慢。

**原因**

它只决定 Manager 从哪个地址拉「节点数据库」（GitHub 上的节点/插件清单），和 Python 包下载完全是两件事。

**处理**

- 保持原样不动。

- pip 慢的问题去改 config.ini（B04）、加黑名单（B06），或在命令行手动用镜像装（C01）。

          
          验证　无需验证，改错反而会让「安装缺失节点」失效
          备注　记住这条区分：节点数据库 = GitHub；Python 包 = PyPI。

---

## B06 pip_blacklist.list 黑名单（阻止 Manager 碰指定包）
关键词：pip_blacklist.list · 黑名单 · 阻止自动安装 · pip_blacklist.list.txt · 包名不带版本号

**现象**

想让 Manager 彻底不再尝试安装某几个包。

**原因**

Manager 执行 pip 前会读这个黑名单，命中就跳过。

**处理**

- 在 <实例根>\user\__manager 下新建 pip_blacklist.list（注意扩展名，别变成 .list.txt）。

- 每行写一个包名，不带版本号、不带空格。

```
imageio-ffmpeg
librosa
numba
llvmlite
lark
```

- 保存后完全重启 ComfyUI。

          
          验证　重启日志里不再尝试安装这些包
          备注　黑名单只挡自动安装，不影响你手动装好的包；排查顺序是 队列 → requirements → config → 黑名单。

---

## B07 pip_auto_fix.list：每次启动都被「自动修复安装」
关键词：pip_auto_fix.list · 自动恢复安装 · 反复安装同一个包

**现象**

某个包每次启动都被重新安装 / 反复触发。

**原因**

pip_auto_fix.list 里列出的包会在启动时被自动补装。

**处理**

- 打开 <实例根>\user\__manager\pip_auto_fix.list。

- 把对应那一行删掉或注释，保存后重启。

          
          验证　重启后不再触发该包的安装
          备注　这个文件不常用，容易被忽略；B01→B07 按顺序排查一遍基本能定位触发源。

---

## B08 卡在 librosa（其实是卡 numba / llvmlite，Python 3.13 的坑）
关键词：librosa · numba · llvmlite · 35 kB/s · Python 3.13 · 卡住不动 · llvmlite-0.50.0

**现象**

日志装到 librosa 后不动；llvmlite 41.9MB 只有 35kB/s，十几二十分钟没进展。

**原因**

自动安装走境外源；且 Python 3.13 上旧版 numba / llvmlite 可能没有预编译 wheel，会转去源码编译，看起来就是卡死。

**处理**

- 把 librosa、numba、llvmlite 写进 pip_blacklist.list（B06），并在插件 requirements.txt 里注释 librosa（或直接改名 B03）。

- 手动安装明确支持 Python 3.13 的组合：numba 0.61.0 + llvmlite 0.44.0。

- 验证版本号后完全重启。

```
python -m pip install "numba==0.61.0" "llvmlite==0.44.0" -i https://pypi.tuna.tsinghua.edu.cn/simple
python -c "import numba, llvmlite; print(numba.__version__, llvmlite.__version__)"
```

          
          验证　打印出 0.61.0 0.44.0
          备注　顺序别反：先手动装好，再拉黑。Manager 自动装不走镜像，这是它慢的根本原因；llvmlite 0.45.0 需要 LLVM 20，优先用 0.44.0。

---

## B09 启动卡在 65% / install lark
关键词：lark · lark-parser · 启动卡 65% · Easy-Use

**现象**

启动进度卡在 65%，日志停在 install lark...。

**原因**

连海外源超时；或环境里同时存在 lark 与 lark-parser 两个时代的包，互相冲突。

**处理**

- 结束所有 python.exe，激活虚拟环境。

- 先卸掉冲突包，再从镜像装 lark。

- 验证版本号后重启。

```
python -m pip uninstall lark-parser lark -y
python -m pip install lark -i https://pypi.tuna.tsinghua.edu.cn/simple
python -c "import lark; print(lark.__version__)"
```

          
          验证　打印出版本号（如 1.2.x）
          备注　装好后把 lark 也写进 pip_blacklist.list，免得下次启动又被 Manager 拉去装。

---

## C01 万能套路：缺什么就装什么（三步走）
关键词：万能命令 · No module named · requires · 清华镜像 · pip install · ModuleNotFoundError

**现象**

各种 No module named 'xxx'、requires xxx、ImportError。

**原因**

插件依赖没有装进当前实例的 .venv。

**处理**

- 激活环境（提示符出现 (.venv) 才算成功）。

- 用镜像安装对应包，包名替换成报错里那个模块对应的 pip 包（对照见附录 APX1）。

- 验证能 import，再完全重启 ComfyUI。

```
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\.venv\Scripts\Activate.ps1
python -m pip install  -i https://pypi.tuna.tsinghua.edu.cn/simple
python -c "import ; print(.__version__)"
```

          
          验证　验证命令能打印版本号
          备注　装完还报同样的错，只有两种可能：装错环境（D01）或没彻底重启（只关窗口不算）。

---

## C02 pip 报 Could not find a version / No matching distribution
关键词：Could not find a version · No matching distribution · 镜像不通 · 升级 pip · SSLError · from versions: none

**现象**

pip 装包时报找不到版本（from versions: none），例如 imageio-ffmpeg。

**原因**

镜像临时不稳定 / pip 版本过旧解析失败 / 代理或 SSL 拦截。

**处理**

- 依次换镜像源（阿里云、豆瓣）重试。

- 升级 pip 再试一次。

- 锁一个已知可用版本，或临时用官方源。

- 全程关掉 Clash / v2ray 等代理再试（SSL 报错基本都是代理导致）。

```
python -m pip install imageio-ffmpeg -i https://mirrors.aliyun.com/pypi/simple/
python -m pip install imageio-ffmpeg -i https://pypi.doubanio.com/simple/
python -m pip install --upgrade pip
python -m pip install "imageio-ffmpeg==0.6.0" -i https://pypi.tuna.tsinghua.edu.cn/simple
```

          
          验证　装完按 C01 第 3 步验证
          备注　三个源都不通，优先怀疑网络 / 代理，而不是包名写错。

---

## C03 缺 cv2（CSRPersonTracker、人物轨迹、换脸类节点）
关键词：cv2 · opencv · CSRPersonTracker · import cv2 · opencv-python-headless · 多个 opencv 冲突

**现象**

节点报缺 OpenCV（cv2），启动日志里一堆插件因为 cv2 加载失败。

**原因**

环境没装 OpenCV，或装了多个变体（opencv-python / headless / contrib）互相覆盖。

**处理**

- 先卸干净所有 OpenCV 变体。

- 装 headless 版，直接锁 4.10.0.84（见 C04，别装最新）。

- 验证版本与接口后重启。

```
python -m pip uninstall opencv-python opencv-python-headless opencv-contrib-python opencv-contrib-python-headless -y
python -m pip install opencv-python-headless==4.10.0.84 -i https://pypi.tuna.tsinghua.edu.cn/simple
python -c "import cv2; print(cv2.__version__); print(hasattr(cv2, 'CascadeClassifier'))"
```

          
          验证　输出 4.10.0 和 True
          备注　ComfyUI 场景首选 headless（不带 GUI 依赖，避免和界面库冲突）。

---

## C04 cv2 装上了却报 no attribute 'CascadeClassifier'
关键词：CascadeClassifier · OpenCV 5.0 · 版本过高 · 级联分类器 · has no attribute

**现象**

OpenCV 装成功后，节点报 module 'cv2' has no attribute 'CascadeClassifier'。

**原因**

OpenCV 5.x 把这个级联分类器接口从主包移除了，而节点用的是 4.x 的 API。

**处理**

- 卸载所有 OpenCV 变体。

- 装回 4.10.0.84（headless 版）。

- 重启 ComfyUI 再跑工作流。

```
python -m pip uninstall opencv-python opencv-python-headless opencv-contrib-python -y
python -m pip install opencv-python-headless==4.10.0.84 -i https://pypi.tuna.tsinghua.edu.cn/simple
```

          
          验证　python -c "import cv2; print(cv2.__version__, hasattr(cv2,'CascadeClassifier'))" 输出 4.10.0 True
          备注　这是版本问题不是安装问题，越升级越糟。

---

## C05 反推节点报 requires accelerate
关键词：accelerate · requires accelerate · AICG3D_SKILLS_PromptExpander · 显存分配

**现象**

提示词反推节点（AICG3D_SKILLS_PromptExpander）本地跑模型时报需要 accelerate。

**原因**

HuggingFace 系模型加载要用它做显存 / 设备智能分配，不是 ComfyUI 默认依赖。

**处理**

- 激活环境后从镜像安装。

- 完全重启 ComfyUI 再跑反推。

```
python -m pip install accelerate -i https://pypi.tuna.tsinghua.edu.cn/simple
```

          
          验证　python -c "import accelerate; print(accelerate.__version__)"
          备注　同一份日志里往往还缺 cv2、skimage、watchdog、soundfile，一起补齐省得反复重启（见 APX1）。

---

## C06 安装 dlib 报 UnicodeDecodeError（GBK 编码）
关键词：dlib · UnicodeDecodeError · GBK · cp313 · 预编译 whl · mediapipe

**现象**

pip install dlib 时构建脚本报 UnicodeDecodeError（中文系统 GBK 解码失败）。

**原因**

本地源码编译时构建脚本用 GBK 读文件，遇到非 GBK 字符就崩。

**处理**

- 别本地编译，装 Python 3.13 的预编译 wheel（cp313 对应 3.13）。

- dlib 装好后再单独装 mediapipe。

- （备选）在安装前临时切 UTF-8 编码再试。

```
python -m pip install "C:\你的下载路径\dlib-20.0.99-cp313-cp313-win_amd64.whl"
python -m pip install mediapipe -i https://pypi.tuna.tsinghua.edu.cn/simple
chcp 65001
```

          
          验证　python -c "import dlib, mediapipe" 不报错
          备注　优先 whl；源码编译在 Windows + 中文环境下很容易翻车。

---

## C07 本地装 llama-cpp-python 的 whl 报 SSLError
关键词：SSLError · llama_cpp_python whl · numpy · HTTPSConnectionPool · pypi 连不上

**现象**

明明装的是本地 .whl，pip 仍去 PyPI 查 numpy 元数据时 SSL 连接被中断。

**原因**

代理 / 防火墙拦了 PyPI；本地 whl 的依赖仍然需要联网解析。

**处理**

- 给安装命令加镜像源，让依赖解析走国内。

- 或先单独把 numpy 按版本装好，再装 whl（pip 就不会再联网查）。

- 装完确认版本号。

```
python -m pip install "C:\W\llama_cpp_python-0.4.5+cu130-cp313-cp313-win_amd64.whl" -i https://pypi.tuna.tsinghua.edu.cn/simple
python -m pip install "numpy>=1.21.6,
          
          验证　打印出目标版本号
          备注　装完顺手删掉 site-packages 下卸载残留的 ~lama_cpp 目录。

---

## C08 pip install git+https 失败 / whl 直链 404
关键词：git clone · Connection was reset · exit code 128 · ghproxy · 404 · Release 不存在

**现象**

pip install "llama-cpp-python @ git+https://github.com/..." 报 Recv failure、exit code 128；或别人给的 whl 链接打开 404。

**原因**

GitHub 网络不稳；或引用了不存在的版本号 / 文件名。

**处理**

- 不走 git，直接下官方 Release 里的预编译 whl（必须以 Release 页面 Assets 里实际存在的文件名为准）。

- GitHub 下载慢就加 ghproxy 前缀加速，或改用国内 PyPI 索引源强制覆盖安装。

- 安装后核对版本号（"already satisfied" 说明它给你留在了旧版）。

```
python -m pip install llama-cpp-python --index-url https://pypi.cnb.cool/O.o-AI/whl/cu130/-/packages/simple --force-reinstall
```

          
          验证　python -c "import llama_cpp; print(llama_cpp.__version__)" 是目标版本
          备注　选 whl 三要素必须同时匹配：版本号、cu 标签、cp313（Python 3.13）；抄来的链接经常 404，回 Release 页看 Assets。

---

## D01 多实例装错环境（「装了却没用」的第一嫌疑）
关键词：多实例 · ComfyUI (1) · 装错环境 · CommandNotFoundException · 两个 ComfyUI · python.exe 不存在

**现象**

明明 Successfully installed，节点还报缺包；或 & "F:\...\ComfyUI (1)\...\python.exe" 报「无法识别为 cmdlet」（该路径根本不存在）。

**原因**

机器上有多套 ComfyUI（ComfyUI、ComfyUI (1)、桌面版数据目录），你修的是 A，实际跑的是 B。

**处理**

- 列一下有几个实例：Get-ChildItem "F:\Comfy-Desktop\ComfyUI-Installs"。

- 以启动日志里的 python.exe 路径、或日志头 ** User directory 行为准，确定「当前实例」。

- 只在这个实例的 .venv 里装包、改文件；路径含空格和括号时必须加引号并用 &。

          
          验证　在该实例里 python -c "import 包名" 不报错
          备注　一切「装了没用」先查这条，成本最低、命中率最高。

---

## D02 PowerShell 操作坑合集（路径当命令 / 续行 / 多行粘贴）
关键词：无法将项识别为 cmdlet · 路径当命令 · & 操作符 · Remove-Item · LiteralPath · >> 续行 · 多行粘贴失败 · 禁止运行脚本

**现象**

把文件路径直接回车报 CommandNotFound；删文件报找不到路径；提示符变成 >> 卡住；多行脚本粘不进去。

**原因**

①把路径当命令执行；②路径含空格 / 括号没加引号；③引号没配对进了续行状态；④多行脚本粘贴被终端截断。

**处理**

- 删文件用 Remove-Item -LiteralPath "完整路径" -Force；确认存在用 Test-Path -LiteralPath "完整路径"。

- 出现 >> 续行状态按 Ctrl+C 退出。

- 多行脚本粘不进去就改成逐行单条粘，或直接在资源管理器里手动改文件（最不容易出错）。

- 激活 venv 后直接用 python，不用再写全路径。

- 报「禁止运行脚本」时先放开当前会话策略，或改用 CMD（CMD 里不要开头的 &）。

```
Remove-Item -LiteralPath "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\__manager\install-scripts.txt" -Force
Test-Path -LiteralPath "E:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\user\__manager\pip_blacklist.list"
python -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"
```

          
          验证　Test-Path 返回 True/False 即为正确结果
          备注　提示符 (.venv) 只说明环境已激活，不代表在正确实例里；看清前面的完整路径。

---

## D03 拿旧日志判断「改了没用」
关键词：日志没变 · 时间戳 · 同一份日志 · 判断是否生效

**现象**

按建议改完，贴出来的报错和上一次一字不差。

**原因**

贴的是同一份旧日志文件，不是重启后新产生的日志。

**处理**

- 每次改完都重新启动，并只看新日志里的启动时间戳。

- 判断成功的标志：出现 To see the GUI go to: http://127.0.0.1:8188，且相关的 EXECUTE => pip install 行消失。

          
          验证　时间戳变了 + 关键行消失
          备注　排查任何「改了没用」之前，先确认日志是新的，能省掉一半无效操作。

---

## E01 日志刷满 Cannot connect to host 127.0.0.1:7890（代理冲突 + 机械硬盘）
关键词：127.0.0.1:7890 · Cannot connect to host · 代理 · Clash · v2ray · 机械硬盘 · HDD · 启动慢 · --enable-agent

**现象**

启动日志大量 Cannot connect to host 127.0.0.1:7890 红字，界面迟迟不出来，感觉像卡死。

**原因**

系统代理（Clash / v2ray 常见 7890 端口）没关干净，Manager 与 Agent 联网全部超时重试；再叠加机械硬盘读插件慢。

**处理**

- 先别盯黑框，浏览器直接开 http://127.0.0.1:8188 判断后端是否活着。

- 彻底退出代理软件；Win+I → 网络和 Internet → 代理 → 关掉「使用代理服务器」。

- 环境变量里删掉 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY。

- config.ini 改 network_mode = offline（B04）。

- 启动参数删 --enable-agent（桌面版在设置里删），可加 --no-manager-cache 跳过 Manager 网络请求。

          
          验证　红字大幅减少，浏览器能正常进界面
          备注　[WARNING] KJNodes: PatchTritonVAE node could not be imported（缺 triton）不影响出图，直接无视；HDD 首次进界面要等 1~3 分钟属正常。

---

## E02 官方桌面版启动卡在 80% / 82%
关键词：桌面版 · Comfy Desktop · 卡 80% · 卡 82% · Electron · 白屏 · 卡加载页

**现象**

官方 ComfyUI Desktop 的启动页进度条卡 80~82% 不动然后报错，但浏览器开 8188 完全正常。

**原因**

Electron 外壳要同时读几百个插件的前端 JS/CSS 文件，机械硬盘随机读扛不住，主线程假死；跟网络、跟参数都无关。

**处理**

- 先确认后端是好的：日志末尾有 To see the GUI go to: http://127.0.0.1:8188。

- 找到桌面版真正的配置目录（桌面版数据在安装盘，不在 %APPDATA%）：看日志里的 ** User directory / ComfyUI-Manager config path，进去改 config.ini（B04）。

- 桌面版设置里删掉 --enable-agent。

- 清 Electron 缓存：%APPDATA% 下 ComfyUI / Comfy Desktop 里的 Cache、Code Cache、GPUCache、Local Storage 全删。

- 还是卡就走 E03 绕过外壳，别死磕。

          
          验证　浏览器能进 8188 且节点面板正常 = 后端已修好
          备注　HDD + 大量自定义节点，桌面壳基本必卡；这不是 ComfyUI 坏了。

---

## E03 绕过桌面壳：自建 bat 启动 + 浏览器（推荐长期方案）
关键词：自建启动脚本 · 启动.bat · main.py · 浏览器 · 安装为应用 · 绕过 Electron · msedge --app

**现象**

桌面版壳卡死，想要一个稳定、启动快的入口。

**原因**

后端本来就是跑 main.py，壳只是显示层，绕开它零损失。

**处理**

- 在 <实例根> 新建 启动ComfyUI.bat，内容如下（启动参数照抄桌面版日志里那一行，yaml 文件名每台机器不同）。

- 双击 bat，等黑框出现 To see the GUI go to: http://127.0.0.1:8188。

- 浏览器打开 8188 → 右上角菜单「应用 / 将此站点安装为应用」→ 勾选在窗口中打开，以后就是独立窗口。

```
@echo off
cd /d "L:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI"
start "ComfyUI Server" /min .venv\Scripts\python.exe -s main.py --enable-manager --disable-cuda-malloc --extra-model-paths-config "C:\Users\Administrator\AppData\Roaming\Comfy Desktop\instance-model-paths\inst-xxxx.yaml" --input-directory L:\Comfy-Desktop\ComfyUI-Shared\input --output-directory L:\Comfy-Desktop\ComfyUI-Shared\output
timeout /t 15 /nobreak >nul
start msedge --app=http://127.0.0.1:8188
exit
```

          
          验证　双击 bat 后弹出一个无地址栏的独立窗口
          备注　cd /d 必须写；Edge 用 msedge --app，Chrome 用 chrome --app；黑框别关，关了服务就停。

---

## E04 bat 三个坑：main.py 路径重叠 / 不自动弹浏览器
关键词：can't open file · Errno 2 · main.py · 不跳转浏览器 · start 阻塞 · 端口监视 · 8188

**现象**

bat 报 can't open file '...\ComfyUI\ComfyUI\main.py'；或 Python 起来了但浏览器不自动弹出。

**原因**

①写成 ComfyUI\main.py 导致多套一层目录；②python 那行是阻塞命令，写在它后面的 start 永远执行不到；③timeout 猜的时间不够（HDD 慢）。

**处理**

- 用 cd /d 定位到实例根目录，直接跑 main.py，不要再套 ComfyUI\。

- 要自动弹浏览器，就别靠猜时间，后台死盯 8188 端口，一通就打开。

```
@echo off
cd /d "L:\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI"
start /b powershell -WindowStyle Hidden -Command "while(!(Test-NetConnection -ComputerName 127.0.0.1 -Port 8188 -InformationLevel Quiet)) { Start-Sleep -Seconds 1 }; Start-Process 'http://127.0.0.1:8188'"
.venv\Scripts\python.exe -s main.py --enable-manager
pause
```

          
          验证　端口一通浏览器自动弹出
          备注　给 bat 建桌面快捷方式、换图标、运行方式设「最小化」，就得到一个自制 ComfyUI 图标。

---

## E05 内存不足：DefaultCPUAllocator: not enough memory
关键词：DefaultCPUAllocator · not enough memory · allocate bytes · RelayVSR · 超分 · 虚拟内存 · RAM · 内存溢出

**现象**

跑视频超分 / 长视频时崩溃，报 tried to allocate 2806824960 bytes（约 2.8GB）。

**原因**

是系统内存 RAM 耗尽，不是显存；前一个模型占着 20GB+ 没释放，RelayVSR 又要一大块，切换模型时内存叠加。

**处理**

- 关掉浏览器等占内存的程序；任务管理器结束所有 python.exe 后重启 ComfyUI 清缓存。

- 加大虚拟内存：此电脑→属性→高级系统设置→性能设置→高级→虚拟内存更改→取消自动管理→自定义 初始 16384MB / 最大 32768MB 或更高→重启电脑生效。

- 降低节点压力：超分倍数 2x 降到 1.5x，缩短片段时长，减小 tile / block。

          
          验证　同一工作流能跑完不崩
          备注　32GB 物理内存跑大视频模型本来就紧；把模型放 SSD 能明显缓解加载与换页压力。

---

## F01 反推报 Failed to load mtmd context（Qwen3.5 视觉）
关键词：mtmd · Failed to load mtmd context · mmproj · qwen3.5 · image_min_tokens · llama-cpp-python · Qwen-VL models require at minimum 1024 image tokens

**现象**

AICG3D_SKILLS_PromptExpander 反推时 Failed to load mtmd context，或提示 Qwen-VL 至少需要 1024 个图像 token。

**原因**

四个环节之一：①llama-cpp-python 是官方版（0.3.4x），不含 Qwen3.5 多模态适配；②mmproj 与主模型不是同一次发布的配套文件；③没传 image_min_tokens=1024；④模型路径含中文。

**处理**

- 换成 JamePeng 维护的 fork 版预编译 whl（官方 PyPI 版本号再新也可能没有视觉支持）。

- 校验配对：qwen3.5mmproj-BF16.gguf 必须与主模型（如 qwen3.5-9b-Q8_0.gguf）同源，不确定就一起重新下载。

- 节点里设 image_min_tokens = 1024（或 2048），n_ctx 提到 16384；界面没暴露就走「模型设置 JSON」传 {"image_min_tokens": 1024}。

- 保证完整路径全英文，mmproj 文件名以 mmproj- 开头便于自动识别。

```
python -m pip uninstall llama-cpp-python -y
python -m pip install "C:\下载\llama_cpp_python-0.4.5+cu130-cp313-cp313-win_amd64.whl"
python -c "import llama_cpp; print(llama_cpp.__version__)"
```

          
          验证　版本 0.4.x 以上，反推不再报 mtmd
          备注　急用可临时在节点里关闭视觉模型（纯文本推理）或切线上 API 绕过；卸载失败的 ~lama_cpp 残留目录手动删。

---

## F02 千问 Image 2.1 同参数，别人电脑出图糊
关键词：千问 image 2.1 · Qwen Image · 画质不清 · 糊 · int8 · GGUF 量化 · VAE · bf16 · Turbo LoRA · 预览模糊

**现象**

同一套提示词、种子、参数，你的图很清晰，对方电脑出来很糊。

**原因**

问题不在参数，在模型精度、VAE、量化和采样环境：Latent2RGB 预览天生模糊；低比特量化（Q4/Q2 GGUF）损细节；fp16 版 VAE 可能出 NaN / 纹理异常；在 int8 模型上再叠 Turbo LoRA 会二次损失精度；非正方形尺寸下调度器错位会出网格纹。

**处理**

- 先看 output 目录里的最终图片文件，别用预览判断画质（可装 TAE 预览解码器改善预览）。

- 核对主模型精度，双方统一换 bf16 / fp16 全精度模型做一次对比测试。

- 确认 VAE 是官方 qwen_image_2.1_vae_bf16.safetensors，别用 fp16 版或别的模型的 VAE。

- LoRA 不要在已量化的模型上二次加载，直接用融合好的 Turbo 模型。

- 启动参数加 --use-pytorch-cross-attention，排除注意力后端差异。

          
          验证　双方都换 bf16 后出图效果一致
          备注　排查顺序：成品 → 模型精度 → VAE → LoRA → 注意力后端。

---

## G01 便携版解压后找不到 main.py / 双击启动报 Errno 2
关键词：main.py · Errno 2 · can't open file · 解压套娃 · 7-Zip · 文件被锁定 · ComfyUI_windows_portable

**现象**

双击 run_nvidia_gpu.bat 黑窗一闪而过；用命令行跑报 can't open file '...\main.py': [Errno 2] No such file or directory。

**原因**

①解压出「套娃」目录（压缩包里还有一层同名文件夹）；②直接在压缩包里双击、没真正解压；③.7z 被 Windows 标记为「已锁定」导致解压不完整。

**处理**

- 用 7-Zip 解压（Windows 自带解压对大包不稳），解到纯英文短路径，例如 D:\AI\ComfyUI_windows_portable。

- 核对目录：这一层必须直接看到 ComfyUI、python_embeded、update、run_nvidia_gpu.bat；如果多套了一层同名目录，把内层内容整体移上来。

- 右键 .7z → 属性 → 勾「解除锁定」→ 确定，再重新解压；文件明显偏小说明下载不完整，重新下。

          
          验证　ComfyUI\main.py 存在（资源管理器能看到这个文件）
          备注　便携版是「一个文件夹自带 Python」，不是安装程序；换目录后 bat 里的相对路径仍有效，但快捷方式要重建。
          
            docs.comfy.org/zh/installation/comfyui_portable_windows
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide

---

## G02 双击启动闪退、看不到报错（怎么留住错误信息）
关键词：闪退 · 黑窗一闪而过 · 启动失败 · python_embeded · --windows-standalone-build

**现象**

双击 bat 后窗口闪一下就没了，完全不知道报什么错。

**原因**

报错确实打印了，但进程退出时窗口随之关闭；常见根因是显卡驱动过旧、路径含中文/空格、依赖被破坏。

**处理**

- 在便携版文件夹里右键「在终端中打开」，手动执行启动命令，把 pause 留住窗口。

```
.\python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build
pause
```

- 抄下红字最后 20 行（最关键的是最后一个 File 行和异常名），再按驱动 / 路径 / 依赖三条线排查。

- 先更新 NVIDIA 驱动（这是官方排在第一位的修复），再确认路径纯英文。

          
          验证　窗口停在 pause 处，能看到完整 Traceback
          备注　桌面版没有黑窗，去 帮助 → 打开日志，或看 %APPDATA%\ComfyUI\logs；日志路径也是提交 issue 必带的。
          
            docs.comfy.org/zh/troubleshooting/overview
            tuskyai.com/ai-media/comfyui-install-troubleshooting/

---

## G03 启动报 c10.dll / DLL load failed / libomp140 缺失
关键词：c10.dll · DLL load failed · libomp140.x86_64.dll · ImportError DLL · VC++ Redistributable

**现象**

启动即报 c10.dll 相关错误，或 ImportError: DLL load failed while importing torch。

**原因**

①系统缺 Microsoft Visual C++ 运行库；②PyTorch 2.4.0 在 Windows 上缺 libomp140.x86_64.dll 这个已知 bug。

**处理**

- 装 VC++ 2015-2022 x64 运行库（官方链接 aka.ms/vc14/vc_redist.x64.exe），装完重启电脑。

- 便携版启动时如果提示了 VC Redist 链接，就是这个问题，按提示装即可。

- 仍报 libomp140 → 升级 torch 到新版本（新版已修）；或在同目录补 libiomp5md.dll 副本（老办法）。

          
          验证　python -c "import torch; print(torch.__version__)" 能正常打印
          备注　驱动过旧也会以「DLL/内核」形式报错，装完 VC 还不行就先更新驱动。
          
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide
            deepwiki.com/hiddenswitch/ComfyUI/12.1-installation-issues

---

## G04 便携版包选错：10 系卡与 20 系以上不是一个包
关键词：cu126 · cu130 · GeForce 10 · GTX 1080 · RTX 50 · 选错安装包 · no kernel image

**现象**

便携版启动就报错，或跑模型报 CUDA error: no kernel image is available for execution on the device。

**原因**

包与显卡代际不匹配：20 系及以上要 cu130 包（内置 Python 3.13），10 系及更老要 cu126 包（Python 3.12）；RTX 50 系必须 cu128 以上，cu121 编译的包在这类卡上根本跑不起来。

**处理**

- 回 Release 页面按显卡代际重下对应包（nvidia / nvidia_cu126 / amd / intel）。

- 不想重下就按 C01 的思路把 torch 三件套装到匹配的 cu 版本。

- 换包或换 torch 之前，先更新显卡驱动到最新。

          
          验证　python -c "import torch; print(torch.__version__, torch.version.cuda)"
          备注　最常犯的错：给 4060 下了 cu126 包，或给 1080 下了默认 cu130 包。
          
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide
            docs.comfy.org/zh/installation/comfyui_portable_windows

---

## G05 安装路径含中文 / 空格 / 用户名带空格导致各种报错
关键词：中文路径 · 路径空格 · 用户名带空格 · CreateVirtualEnv · exit code -999 · 路径解析

**现象**

模型加载失败、写缓存失败、节点报奇怪错误；桌面版安装报 Failed to create virtual environment: exit code -999。

**原因**

底层依赖（以及老版本桌面版的 uv 调用）对非 ASCII 路径和空格处理不好，路径被从空格处截断。

**处理**

- 新装一律用纯英文无空格路径，例如 D:\AI\ComfyUI（别放 C 盘根、别放「我的软件」这类中文目录）。

- 已装好的整体搬到英文路径，然后改 bat 里的 cd /d 与快捷方式目标。

- 桌面版升级到 0.3.18 之后版本（该版本修了空格路径问题）；升级不了就把 Windows 用户名/实例目录迁到无空格路径。

          
          验证　启动无报错、模型能加载、输出目录能写入
          备注　这是社区统计里排第一的高频报错源，装之前就避开最省事。
          
            m.sohu.com/a/1087556252_122983263/
            forum.comfy.org/t/cant-install-comfyui-0-3-15/483/1

---

## G06 Python 版本怎么选（3.12 / 3.13 / 3.14）
关键词：Python 3.13 · Python 3.12 · 3.14 · No matching distribution · 版本要求

**现象**

装依赖时大量 No matching distribution found，或某个插件编译失败。

**原因**

3.14 / 自由线程版很多依赖还没出预编译 wheel；3.13 个别老插件依赖也不全。

**处理**

- 首选 Python 3.13（官方推荐，支持良好）。

- 节点兼容性优先时用 3.12（社区实测最稳）。

- 3.14 只在确认依赖齐全时用；自由线程版（free-threading）目前不算完全支持。

          
          验证　python --version 与安装的 wheel 标签（cp312 / cp313）一致
          备注　便携版自带 3.13，不要手动换；手动装才有得选。
          
            docs.comfy.org/zh/installation/system_requirements

---

## G07 手动安装标准顺序（照着做基本不会错）
关键词：手动安装 · venv · git clone · requirements.txt · pip 顺序

**现象**

想从源码装，但不知道先装什么、装完各种版本冲突。

**原因**

顺序错了：requirements 里会带 torch，先装 requirements 再装 torch 容易装成 CPU 版或版本不符。

**处理**

- 装好 Git 与 Python，克隆仓库并建虚拟环境。

- 先装与显卡匹配的 torch 三件套。

- 再装 requirements（走国内镜像），最后启动。

```
git clone https://github.com/comfyanonymous/ComfyUI
cd ComfyUI
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu130
python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
python main.py
```

          
          验证　日志出现 To see the GUI go to: http://127.0.0.1:8188
          备注　Linux 把激活换成 source venv/bin/activate；torch 的 cu 标签按显卡选（cu126/cu128/cu130）。
          
            docs.comfy.org/zh/installation/manual_install
            codegenes.net/blog/comfyui-install-pytorch-with-cuda/

---

## G08 Linux 部署：库路径、缺 libGL、权限
关键词：Linux · Ubuntu · LD_LIBRARY_PATH · libGL.so.1 · libnccl.so · Permission denied · WebSocket

**现象**

Linux 启动报 libcuda.so.1 / libnccl.so 找不到；或 libGL.so.1 缺失；或写 models 目录 Permission denied；或反代后界面一直 Connecting。

**原因**

①PyTorch 自带 CUDA 库路径没进 LD_LIBRARY_PATH；②系统缺 OpenGL/glib；③root 克隆、普通用户运行；④Nginx 没透传 WebSocket 升级头。

**处理**

- 先确认驱动通：nvidia-smi。

- 补系统库并修目录权限。

- 把 nvidia 库目录加进 LD_LIBRARY_PATH（写进 venv 的 activate 或 ~/.bashrc 永久生效）。

```
nvidia-smi
sudo apt install -y libgl1 libglib2.0-0
sudo chown -R $USER:$USER ~/ComfyUI
export LD_LIBRARY_PATH=$(python -c "import site; print(site.getsitepackages()[0])")/nvidia/nvjitlink/lib:$LD_LIBRARY_PATH
```

          
          验证　python -c "import torch; print(torch.cuda.is_available())" 输出 True
          备注　不需要单独装 CUDA Toolkit，装驱动 + PyTorch wheel 就够；反代要加 Upgrade / Connection 头，否则队列不走。
          
            docs.comfy.org/zh/troubleshooting/overview
            idcbest.com/idcnews/11018987.html
            serverman.co.uk/ai/comfyui/how-to-install-comfyui-linux/

---

## G09 Mac（Apple Silicon）跑得慢 / MPS 报错
关键词：Mac · MPS · Apple Silicon · Metal · 首次生成慢 · --mps · --cpu

**现象**

Mac 上装完能开但极慢，或报 MPS backend not available。

**原因**

装的是稳定版 CPU wheel；MPS 需要 nightly 版 PyTorch；首次运行要编译 Metal 内核，慢属正常。

**处理**

- 用 nightly 版 torch（MPS 支持更好）。

- 验证 MPS 可用后再启动；内存吃紧加 --force-fp16，8G 统一内存加 --lowvram。

- MPS 死活不通时用 --cpu 兜底（慢但能出图）。

```
pip install --pre torch torchvision torchaudio --index-url https://download.pytorch.org/whl/nightly/cpu
python -c "import torch; print(torch.backends.mps.is_available())"
```

          
          验证　打印 True，且活动监视器里能看到 GPU 占用
          备注　macOS 需 12.3+；官方桌面版只支持 Apple Silicon；Intel Mac 只能 CPU 跑，别指望加速。
          
            docs.comfy.org/zh/troubleshooting/overview
            comfyui-cheatsheet.com/guides/installation-mac

---

## G10 AMD / Intel 显卡：装对后端（别装 CUDA 版）
关键词：AMD · ROCm · Intel Arc · XPU · rocm7.2 · 不要装 CUDA

**现象**

A 卡 / I 卡启动报 CUDA 不可用，或 torch.cuda.is_available() 为 False。

**原因**

装成了 NVIDIA 的 CUDA wheel；AMD/Intel 要用各自后端。

**处理**

- AMD（Linux）用 rocm7.2 wheel；AMD（Windows）用 AMD 多架构 PyTorch（ROCm 10.0，无需 HIP SDK）。

- Intel Arc 用原生 XPU wheel，不要装 CUDA 版。

- 装完启动 ComfyUI，让它自动选后端。

```
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/rocm7.2
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/xpu
```

          
          验证　Intel：python -c "import torch; print(hasattr(torch,'xpu') and torch.xpu.is_available())" 为 True
          备注　Windows 桌面版只支持带 CUDA 的 NVIDIA 卡，A/I 卡请用便携版或手动安装。
          
            docs.comfy.org/zh/troubleshooting/overview
            docs.comfy.org/zh/installation/system_requirements

---

## G11 桌面版安装失败 / 跳到维护页（Maintenance）
关键词：桌面版 · Maintenance · Unable to start · python 下载失败 · 镜像设置 · 15GB

**现象**

桌面版装到一半跳到 Maintenance 页，或提示 Unable to start ComfyUI Desktop。

**原因**

下载 Python / torch 失败（网络），磁盘不足 15GB，没以管理员运行，缺 Git / VC++。

**处理**

- 以管理员身份运行安装器，保证至少 15GB 空间。

- 维护页点 All 看具体失败项；下载类失败改镜像（python-build-standalone、阿里云 PyPI、torch 镜像）。

- 点 Recreate 重建虚拟环境；用 Show Terminal / Open Logs 看完整报错。

          
          验证　安装完成能进初始设置页
          备注　镜像设置只影响下载，不改变运行环境；维护页本身就是官方给的自救入口。
          
            docs.comfy.org/zh-CN/installation/desktop/macos
            docs.comfy.org/zh/troubleshooting/overview

---

## G12 尽量别用来源不明的整合包 / 下载站版本
关键词：整合包 · 秋叶 · 下载站 · 捆绑 · 渠道

**现象**

装完一堆莫名报错、版本很旧、被塞了广告或挖矿程序。

**原因**

非官方渠道打包，版本黑盒、依赖被改过。

**处理**

- 只用 GitHub Release 的便携版或 comfy.org 的桌面版；判别看域名只有 github.com 与 comfy.org 可信。

- 压缩包体积明显偏小（几百 MB 以下）直接删，重下。

- 整合包只当过渡，出了问题没法定位版本链。

          
          验证　版本号能在 GitHub Release 页面对上
          备注　出问题时先确认版本来源，比逐条排查省时间。
          
            tuskyai.com/ai-media/comfyui-install-troubleshooting/

---

## H01 端口 8188 被占用（Port 8188 already in use）
关键词：Port 8188 already in use · address already in use · --port · netstat

**现象**

启动直接报端口占用退出，或浏览器打开是另一个程序。

**原因**

已有 ComfyUI 实例在跑，或其他程序占了 8188。

**处理**

- 查占用进程并结束，或换端口启动。

- 桌面版在设置里找「If Port is Busy」，让它自动挑下一个空闲端口。

```
netstat -ano | findstr :8188
taskkill /PID  /F
python main.py --port 8189
```

          
          验证　日志地址变成 http://127.0.0.1:8189，浏览器能进
          备注　换端口后书签、内网穿透、反代的目标端口都要跟着改。
          
            freakyjolly.com/comfyui-errors-and-fixes/
            docs.comfy.org/zh/troubleshooting/overview

---

## H02 界面一直 Connecting / Reconnecting（连不上后端）
关键词：Reconnecting · Connecting · Failed to connect to server · WebSocket · 无法连接服务器

**现象**

界面显示「Reconnecting…」，画布点不动，队列不刷新。

**原因**

①后端进程崩了（OOM 或节点异常）；②端口与地址不一致；③防火墙/杀软拦截；④浏览器插件（广告拦截、VPN）；⑤反向代理没透传 WebSocket。

**处理**

- 先看后端窗口是否还在，有 Traceback 就是崩了 → 重启 ComfyUI 再刷新浏览器。

- 核对浏览器地址端口与日志里的端口是否一致。

- 用隐私窗口试（排除插件）；防火墙/杀软把 python.exe 加白名单。

- 反代场景补 WebSocket 升级头（Upgrade、Connection），再 reload。

          
          验证　右上角连接状态恢复，能正常提交任务
          备注　刷新浏览器不会重载 Python 代码；装完节点/改完依赖必须重启服务。
          
            floyo.ai/blog/troubleshooting-comfui
            idcbest.com/idcnews/11018987.html

---

## H03 局域网 / 手机访问 ComfyUI
关键词：--listen · 0.0.0.0 · 手机访问 · 局域网 · 防火墙 · ipconfig

**现象**

本机能用，另一台设备打不开 http://IP:8188。

**原因**

默认只监听 127.0.0.1；防火墙没放行。

**处理**

- 启动加 --listen（默认监听 0.0.0.0），日志会显示 http://0.0.0.0:8188。

- 用 ipconfig 查本机局域网 IP，手机访问 http://<局域网IP>:8188。

- Windows 防火墙首次弹窗要允许「专用网络」。

```
.\python_embeded\python.exe -s ComfyUI\main.py --listen --windows-standalone-build
```

          
          验证　另一台设备能打开界面并出图
          备注　只在可信网络开 --listen；要暴露公网必须加认证（内网穿透配 HTTP Auth），否则别人能提交任务烧你的显卡。
          
            docs.comfy.org/zh/installation/comfyui_portable_windows
            developer.cloud.tencent.com/article/2771078

---

## H04 非本机访问时登录不上
关键词：登录 · localhost · API key · --api-key

**现象**

局域网/远程打开界面，卡在登录或提示鉴权失败。

**原因**

普通登录只在 localhost 有效。

**处理**

- 在 platform.comfy.org/login 生成 API Key。

- 在登录框填 API Key，或启动时用 --api-key。

          
          验证　远程能进入界面
          备注　别把 API Key 写进共享脚本里。
          
            docs.comfy.org/zh/troubleshooting/overview

---

## H05 前端白屏 / UI 错位 / 节点预览图丢失
关键词：白屏 · 界面空白 · UI 错位 · 预览图消失 · 浏览器缓存 · 前端扩展

**现象**

打开 8188 是空白页、节点错位、保存图片节点没预览。

**原因**

①浏览器缓存了旧前端资源；②自定义节点的前端扩展与当前前端版本不兼容。

**处理**

- 先 Ctrl+Shift+R 强制刷新；不行就 F12 → Network 勾选 Disable cache 后 F5。

- 清缓存目录 %APPDATA%\ComfyUI\Cache\Cache_Data，必要时重启电脑。

- 设置 → 扩展，先全部禁用第三方扩展 → 重启 → 一次启用一半定位。

- 进不去界面就走 --disable-all-custom-nodes 判断是核心还是插件。

          
          验证　界面正常渲染、预览恢复
          备注　桌面版没有 F12 时，可用 帮助 → 打开日志 佐证；浏览器建议 Chrome 143 以上。
          
            docs.comfy.org/zh/troubleshooting/custom-node-issues
            gitlab.com/pixaroma/comfyui-pixaroma/-/work_items/18
            docs.comfy.org/zh/installation/system_requirements

---

## H06 提示 Frontend or Templates Package Not Updated / 模板找不到
关键词：Frontend or Templates Package Not Updated · 模板缺失 · 前端包 · Falling back to the default frontend

**现象**



**原因**

只 git pull 更新了代码，没更新依赖（前端包、模板包、帮助文档都是 pip 包）。

**处理**

- 在 ComfyUI 环境里重装依赖（镜像加速）。

- 批量失败就按 requirements.txt 里的版本号逐个装。

```
python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
python -m pip install comfyui-frontend-package== comfyui-workflow-templates==
```

          
          验证　日志不再出现 Falling back to the default frontend
          备注　不要自行升到最新版，按 requirements.txt 指定的版本装。
          
            docs.comfy.org/zh/installation/update_comfyui

---

## H07 工作流验证失败弹窗 / Can't Find Custom Node
关键词：validation · Error Toast · Can't Find Custom Node · 节点验证

**现象**

提交任务弹「工作流验证失败」，或提示找不到某节点。

**原因**

缺节点或节点版本与工作流不匹配；验证器过于严格。

**处理**

- 先按 J01/J02 补齐节点，这是根因。

- 临时应急：设置里关闭节点验证 / 工作流验证。

          
          验证　工作流能提交
          备注　关验证只是让错误延后暴露，节点真缺了照样跑不出来。
          
            docs.comfy.org/zh/troubleshooting/overview

---

## H08 界面卡顿、渲染异常（浏览器版本问题）
关键词：浏览器 · Chrome 143 · 卡顿 · 渲染异常

**现象**

界面掉帧、连线卡、局部渲染错乱。

**原因**

旧版 Chrome 与前端不兼容。

**处理**

- 升到 Chrome 143 或更高（或最新 Edge）。

          
          验证　
          备注　Chrome 142 及更早有已知视觉故障与性能问题。
          
            docs.comfy.org/zh/installation/system_requirements

---

## I01 CUDA out of memory 的正确降载顺序
关键词：CUDA out of memory · OOM · 显存不足 · torch.OutOfMemoryError

**现象**

采样、解码或放大阶段报 torch.OutOfMemoryError: CUDA out of memory。

**原因**

显存峰值超容量：模型 + 文本编码器 + VAE + latent + 放大/控制分支叠加，或换模型时旧模型没释放。

**处理**

- batch 改成 1（最容易被忽略的显存倍增器）。

- 分辨率降一档（SD1.5 用 512×512，SDXL 先 768×768）。

- 关掉放大，ControlNet / IPAdapter 只留一个，先把基础流程跑通。

- 换更小的模型或量化版（fp8 / GGUF）。

- 关掉其他占显存的程序，重启 ComfyUI 清碎片。

- 以上都不行再加启动参数（见 I02）。

          
          验证　同一工作流连跑 3 次都不 OOM
          备注　放大阶段 OOM 最常见，把放大拆成第二个工作流单独做；"第二次运行才 OOM" 多半是旧任务没释放。
          
            aipixelguide.com/guides/cuda-out-of-memory/
            comfylab.dev/blog/errors/cuda-out-of-memory-comfyui/
            docs.comfy.org/zh-CN/troubleshooting/model-issues

---

## I02 显存/缓存启动参数速查
关键词：--lowvram · --novram · --reserve-vram · --disable-smart-memory · --cache-none · --highvram

**现象**

不知道该加哪个参数。

**原因**

参数分两类：显存模式（互斥）与缓存策略（互斥），乱加会互相抵消。

**处理**

- 按显存从宽到紧选一个显存模式；OOM 偶发加 --disable-smart-memory；内存紧用 --cache-none；显存富裕想更快用 --highvram。

```
python main.py --lowvram              低显存（文本编码器走 CPU）
python main.py --novram                更低，几乎全放内存
python main.py --reserve-vram 2        给系统留 2GB 显存
python main.py --disable-smart-memory  关闭智能显存管理（治偶发 OOM）
python main.py --cache-none            少占内存，但每次重算
python main.py --highvram              模型常驻显存，速度快
```

          
          验证　能稳定跑完，日志里 vram state 与预期一致
          备注　--gpu-only / --highvram / --lowvram / --novram / --cpu 互斥，只能选一个；缓存类参数也互斥。
          
            docs.comfy.org/zh/development/comfyui-server/startup-flags
            docs.comfy.org/zh/troubleshooting/overview

---

## I03 加了 --lowvram 没用（动态显存 DynamicVRAM）
关键词：DynamicVRAM · dynamic vram · lowvram 无效

**现象**

日志出现 DynamicVRAM support detected and enabled，加了 --lowvram 还是 OOM。

**原因**

PyTorch 2.8+ 在新 NVIDIA 卡上自动启用动态显存，此模式下 --lowvram 不生效。

**处理**

- 直接用 --reserve-vram 2 给系统留空间。

- 仍不行用 --novram。

- 最后才 --cpu（速度极慢）。

          
          验证　日志里的 vram state 变化，能跑通
          备注　这是新版行为，不是参数写错。
          
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide

---

## I04 显存不够就上量化模型（fp8 / GGUF 怎么选）
关键词：GGUF · fp8 · 量化 · Q4_K_M · UnetLoaderGGUF · ComfyUI-GGUF

**现象**

大模型（Flux 等）在 8~16G 卡上必 OOM。

**原因**

全精度权重太大。

**处理**

- 装 ComfyUI-GGUF（Manager 搜 GGUF）；模型放 models\unet；用 UnetLoaderGGUF 替换 CheckpointLoaderSimple；文本编码器也可换 fp8 版。

- 按显存选档：16G 用 fp8；10G 用 Q8_0；8G 用 Q4_K_M；6G 以下用 Q3。

```
Flux 显存参考（加载占用）
bf16        24GB   质量 100%
fp8         12GB   约 99%
GGUF Q8_0   8-10GB 约 98%
GGUF Q4_K_M 6-8GB  约 95%
GGUF Q3_K_M 5-6GB  约 90%
```

          
          验证　能跑通且出图质量可接受
          备注　Q4_K_M 是多数人的甜点；T5 编码器 fp16 9GB → fp8 4.5GB，省得很明显。
          
            comfylab.dev/blog/errors/cuda-out-of-memory-comfyui/

---

## I05 生成突然变得极慢（日志 loaded partially）
关键词：loaded partially · 变慢 · 模型没进显存

**现象**

没报错，但每步都要几十秒，控制台出现 loaded partially。

**原因**

模型没完全放进显存，一部分留在内存里，每步来回搬。

**处理**

- 换小一档量化让整模型进显存。

- NVIDIA 控制面板里关掉 ComfyUI python 的「CUDA Sysmem Fallback Policy」，宁可报 OOM 也不要静默变慢。

          
          验证　
          备注　8~16G 卡跑大模型这属正常现象，不是故障。
          
            freakyjolly.com/comfyui-errors-and-fixes/

---

## I06 系统内存不足（DefaultCPUAllocator / not enough memory）
关键词：not enough memory · DefaultCPUAllocator · 虚拟内存 · 页面文件 · RAM

**现象**

报 tried to allocate xxx bytes，进程被系统杀掉。

**原因**

是系统内存（RAM）不够，不是显存；虚拟内存太小。

**处理**

- 关浏览器等占内存程序，结束所有 python.exe 后重启。

- 虚拟内存设 16~32GB 或更高，重启生效。

- 减小 tile / 分辨率 / 帧数；模型放 SSD 减少换页。

          
          验证　同样工作流能跑完
          备注　判断口诀：CUDA out of memory 是显存，DefaultCPUAllocator 是内存。
          
            docs.comfy.org/zh-CN/troubleshooting/model-issues

---

## I07 启动报 unrecognized arguments: --normalvram
关键词：unrecognized arguments · --normalvram · 参数已移除

**现象**



**原因**

该参数已在 2026 年 5 月被移除，老教程还在教。

**处理**

- 从启动脚本 / 桌面版启动参数里删掉这一项。

          
          验证　能正常启动
          备注　该功能现在由动态显存自动管理。
          
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide

---

## I08 SageAttention 装不上 / No module named 'sageattention'
关键词：sageattention · --use-sage-attention · triton-windows · No module named 'sageattention' · 加速

**现象**

启动报 ModuleNotFoundError: No module named 'sageattention'，或 KJ 的 SageAttention 节点报错。

**原因**

①装到了系统 Python；②从 PyPI 装到旧版 1.0.6（会掉速甚至黑图）；③缺 triton；④wheel 与 torch/CUDA 版本不匹配。

**处理**

- 必须用跑 ComfyUI 的那个解释器安装（便携版是 python_embeded\python.exe）。

- 先装 triton-windows，再装 2.2.x 的 SageAttention wheel（woct0rdho 的 Release，文件名里的 cu 与 torch 版本要对上）。

- 便携版还要把 triton-windows 的 include、libs 两个目录复制进 python_embeded。

- 启动加 --use-sage-attention，或在节点里把 attention 模式设为 sage。

```
.\python_embeded\python.exe -m pip uninstall -y triton sageattention
.\python_embeded\python.exe -m pip install -U triton-windows
.\python_embeded\python.exe -m pip install sageattention==2.2.0 --no-build-isolation
.\python_embeded\python.exe -c "import sageattention, triton; print('ok', triton.__version__)"
```

          
          验证　打印 ok，启动日志不再报缺 sageattention
          备注　Linux 装 triton 即可；Mac 不支持，节点里把 attention 设回 sdpa；sageattn3 需要 RTX50 单独包。
          
            freakyjolly.com/install-sageattention-windows-comfyui/
            floyo.ai/blog/troubleshooting-comfui
            forum.comfy.org/t/modulenotfounderror-no-module-named-sageattention/4552/2

---

## I09 triton 导入失败（libtriton / Triton 编译失败）
关键词：libtriton · ImportError: DLL load failed while importing libtriton · Triton compilation failed

**现象**

启动报 libtriton 导入失败，或节点报 Triton compilation failed。

**原因**

装了官方 triton（Windows 不支持）；triton 与 torch 版本不匹配；RTX50 需要支持 sm_120 的构建。

**处理**

- 卸载 triton，只留 triton-windows，版本对齐当前 torch。

- RTX50 系换成声明支持 Blackwell 的 3.x 版本，别自己混编。

- 编译场景需要 MSVC：先执行 vcvars64.bat 再装。

          
          验证　python -c "import triton; print(triton.__version__)"
          备注　用不上就删掉 --enable-triton-backend，缺 triton 的黄字警告不影响出图。
          
            forum.comfy.org/t/it-doesnt-run-after-automatic-update-to-0-7-2/4138
            artificialguy.com/blog/comfyui-acceleration-stack/

---

## I10 Blackwell / RTX 50 系第一个注意力层就崩（cuDNN 无执行计划）
关键词：cuDNN Frontend error · No valid execution plans built · sm_120 · RTX 5090 · Blackwell

**现象**

生成刚开始就失败，报 cuDNN Frontend error: No valid execution plans built（FLUX 尤其必现）。

**原因**

PyTorch 默认 SDPA 会选 cuDNN 后端，而该后端对 Blackwell 没有可用执行计划。

**处理**

- 启动加 --use-split-cross-attention 绕开 SDPA。

- 确认 torch 是 cu128 及以上版本（cu121 编译的在这类卡上跑不起来）。

- SageAttention / triton 也要换成支持 Blackwell 的构建。

          
          验证　FLUX 能正常出图
          备注　用代码关 cudnn_sdp 不生效（标志位在 CUDA 初始化后丢失），只有启动参数可靠。
          
            docs.comfy.org/zh/troubleshooting/overview
            blog.kingsclaw.org/comfyui-sageattention-rtx-50-blackwell-triton-compile-fail-fix/

---

## I11 老卡（GTX 10 系 / Pascal）跑不起来：torch 2.9 不兼容
关键词：GTX 1070 · Pascal · no kernel image · torch 2.9 · 老显卡

**现象**

老 Pascal 卡装最新 torch 后报内核相关错误，或直接 no kernel image。

**原因**

新版 torch 不再为 Pascal 出对应内核。

**处理**

- 降到 torch 2.8.0 + cu128 这一档。

- 用 force-reinstall 确保真的换掉了。

```
python -m pip install torch==2.8.0 torchvision torchaudio --index-url https://download.pytorch.org/whl/cu128 --force-reinstall
```

          
          验证　python -c "import torch; print(torch.__version__, torch.version.cuda)"
          备注　20 系以上没有这个问题，别跟着降。
          
            github.com/Comfy-Org/ComfyUI/issues/9929

---

## I12 xformers / flash-attention 版本对不上
关键词：xformers · flash-attention · 版本矩阵 · 加速库

**现象**

装了 xformers 起不来，或 flash-attn 编译一晚上还失败。

**原因**

这两个库与 torch / CUDA 强绑定，版本错一个就崩。

**处理**

- xformers 用与 torch 同一 cu 索引源安装，版本自动匹配。

- flash-attn 在 Windows 需自行编译，失败率高且非必需，出问题直接卸掉。

```
python -m pip install -U xformers --index-url https://download.pytorch.org/whl/cu128
```

          
          验证　启动无报错、速度正常
          备注　两者都可选；装了不匹配反而更慢或起不来，不确定就先不装。
          
            artificialguy.com/blog/comfyui-acceleration-stack/

---

## J01 IMPORT FAILED 的正确读法（先读 Traceback 再动手）
关键词：IMPORT FAILED · Cannot import ... module for custom nodes · Traceback · Failed to import

**现象**

启动列表里某个插件后面写着 (IMPORT FAILED)，它的节点全部消失。

**原因**

该插件 import 时抛异常，ComfyUI 跳过整个包继续启动。

**处理**

- 在日志里找到 (IMPORT FAILED) 对应的插件目录名。

- 往上翻到该插件的 Traceback，看最后一行异常。

- 按类型处理：ModuleNotFoundError → 补包（J02/C01）；NameError / AttributeError / SyntaxError → 插件 bug，更新它或加 .disabled；子模块被库移除（如 diffusers.models.controlnet）→ 升级插件，别动共享库；权限问题 → 检查文件权限。

          
          验证　重启后该行变成「x.x seconds」而不是 IMPORT FAILED
          备注　插件自己 catch 了异常时不会显示 IMPORT FAILED，但节点缺失，搜日志里的 Error importing。
          
            carlosaragon.online/blog/comfyui-custom-node-import-failed
            freakyjolly.com/comfyui-import-failed-missing-nodes-fix/

---

## J02 用二分法锁定坏插件（含 comfy-cli 自动 bisect）
关键词：--disable-all-custom-nodes · 二分 · bisect · 禁用插件 · custom_nodes_temp

**现象**

不知道是哪个插件把环境搞坏的。

**原因**

插件多了只能靠排除法。

**处理**

- 先用 --disable-all-custom-nodes 启动，确认核心正常。

- 备份 custom_nodes，然后一次移出一半插件重启，逐步二分。

- 有 comfy-cli 就用自动 bisect；也可以用目录改名 .disabled 的方式禁用。

```
python main.py --disable-all-custom-nodes
comfy-cli node bisect start
comfy-cli node bisect good
comfy-cli node bisect bad
comfy-cli node bisect reset
```

          
          验证　锁定到单个插件目录
          备注　动手前一定备份 custom_nodes；日志里 (IMPORT FAILED) 已经点名时不用二分。
          
            docs.comfy.org/zh/troubleshooting/custom-node-issues
            docs.comfy.ac.cn/troubleshooting/custom-node-issues

---

## J03 前端扩展类插件优先排查（UI 问题多半是它）
关键词：前端扩展 · Extensions · UI 崩溃 · 重载前端

**现象**

UI 错位、白屏、连线异常、节点预览不出、前后端通信异常。

**原因**

前端扩展与前端版本不兼容，这类冲突占比最高。

**处理**

- 能进界面：设置 → 扩展（Extensions），先禁用全部第三方扩展，重启一次。

- 再一次性启用一半，逐轮二分；每次只需重载前端，不用重启进程。

- 进不去界面就跳过这步，直接 J02 全量二分。

          
          验证　UI 恢复正常
          备注　名字相似的扩展通常来自同一个插件。
          
            docs.comfy.org/zh/troubleshooting/custom-node-issues

---

## J04 插件装了重启还是红 / 目录有残留
关键词：.disabled · .old- · 双重嵌套 · 节点仍缺失

**现象**

插件目录明明在，工作流里的节点还是红的。

**原因**

①目录以 .disabled 结尾（被跳过）；②存在 xxx.old-时间戳 的残留目录；③装成双层嵌套目录。

**处理**

- 在 custom_nodes 里检查是否有 .disabled 和 .old-* 的目录，删掉残留、去掉 .disabled。

- 确认目录层级是 custom_nodes\<插件名>\__init__.py，不是多套一层。

- 重启后再点「Install Missing Custom Nodes」补齐。

          
          验证　节点出现在菜单里
          备注　以 .disabled 结尾的目录 ComfyUI 直接不加载，看起来就像没装。
          
            blog.kingsclaw.org/comfyui-missing-node-import-failed-diagnostic-walkthrough/

---

## J05 Manager 不显示 / 装错位置 / 更新失败
关键词：Manager 不显示 · git_exe · ComfyUI-Manager-main · Overlapped Object · bypass_ssl

**现象**

菜单里没有 Manager 按钮，或更新 Manager 一直失败。

**原因**

目录名或层级不对（-main 后缀、双层嵌套、文件摊在 custom_nodes 下）；git 不在默认路径；Windows 事件循环报错；证书校验失败。

**处理**

- 目录必须是 custom_nodes\comfyui-manager（或 ComfyUI-Manager），层级只一层。

- git 不在默认路径就在 config.ini 里写 git_exe=完整路径。

- 更新失败用 git update-ref 那条命令救；Windows Overlapped 报错加 windows_selector_event_loop_policy=True；证书报错加 bypass_ssl=True。

```
git_exe = C:\Program Files\Git\bin\git.exe
windows_selector_event_loop_policy = True
bypass_ssl = True
```

          
          验证　菜单出现 Manager，能打开面板
          备注　从压缩包直接解压、没按结构放，是最常见的装错方式。
          
            docs.comfy.org/zh/manager/troubleshooting

---

## J06 Manager 节点列表空白 / KeyError: 'favorites'
关键词：节点列表空白 · KeyError: 'favorites' · DB Channel · 缓存

**现象**

Manager 打开是空的，控制台报 KeyError: 'favorites'。

**原因**

本地缓存的数据结构不完整（新系统/新 Python 上常见）。

**处理**

- Manager 设置里把 DB Channel 切成 remote。

- 清掉 Manager 缓存后重启。

- 还不行就回滚 Manager 到上一个稳定 commit。

          
          验证　列表能正常加载
          备注　本地 DB 模式适合 GitHub 不通时应急，但看不到新插件。
          
            adg.csdn.net/6970934f437a6b40336ac657.html
            quelllm.fr/guide/comfyui-manager-installer-noeuds

---

## J07 Manager 装不上插件（安全级别 / 证书）
关键词：security_level · Install via git url 灰 · 风险等级 · SSL CERTIFICATE_VERIFY_FAILED

**现象**

「Install via git url」是灰的，或 pip 安装被拦。

**原因**

安全级别过高；公司网/代理导致证书校验失败。

**处理**

- config.ini 里 security_level 设 normal（或 weak，自己评估风险）。

- 证书报错加 bypass_ssl=True，或用系统证书。

```
security_level = normal
bypass_ssl = True
```

          
          验证　能正常安装节点
          备注　高安全级别会禁用 git url 安装、pip install、fix 等能力。
          
            floyo.ai/blog/troubleshooting-comfui
            docs.comfy.org/zh/manager/troubleshooting

---

## J08 Manager 拉不到列表 / GitHub 连不上
关键词：GITHUB_ENDPOINT · ghproxy · 拉不到列表 · 离线

**现象**



**原因**

Manager 在运行 ComfyUI 的那台机器上联网，代理/防火墙/DNS 都可能挡住。

**处理**

- 设 GITHUB_ENDPOINT 指向 ghproxy 镜像。

- 或改用本地 DB 模式，先用手头已有的插件列表。

- 彻底不通就手动 git clone 插件 + 手动装依赖（J09）。

```
$env:GITHUB_ENDPOINT="https://mirror.ghproxy.com/https://github.com"
```

          
          验证　Manager 能刷出列表
          备注　浏览器能上网不代表那台机器上的 Python 能上网。
          
            docs.comfy.org/zh/manager/troubleshooting
            quelllm.fr/guide/comfyui-manager-installer-noeuds

---

## J09 插件把 torch 降级了（依赖钉死导致连锁崩）
关键词：torch==2.4.1 · 依赖冲突 · 装完 torch 变 CPU 版 · --no-deps

**现象**

装完某插件后，整个 ComfyUI 起不来或一堆 nms/DLL 报错。

**原因**

插件 requirements 里钉死了旧 torch 或不兼容版本，pip 直接覆盖。

**处理**

- 打开该插件 requirements.txt，看有没有 torch/torchvision/numpy 的硬版本。

- 用 --no-deps 只装它自己的轻量依赖，torch 保持你装好的那份。

- 如果已经被覆盖，重装 torch 三件套回原版本。

```
python -m pip install -r custom_nodes\\requirements.txt --no-deps
python -m pip install --force-reinstall torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu130
```

          
          验证　python -c "import torch; print(torch.version.cuda)" 与之前一致
          备注　这是 IMPORT FAILED 最常见的隐形根因：插件"装成功了"，但把环境搞坏了。
          
            docs.comfy.org/zh/troubleshooting/custom-node-issues
            github.com/comfyanonymous/ComfyUI/issues/2747

---

## J10 numpy / opencv 版本冲突（dtype size changed / DictValue）
关键词：numpy.dtype size changed · cv2 has no attribute DictValue · libGL.so.1 · numpy 2

**现象**

启动或跑节点报 numpy.dtype size changed，或 cv2.dnn 没有 DictValue 属性。

**原因**

插件对 numpy 版本敏感；装了三套 OpenCV 互相打架。

**处理**

- 按报错把 numpy 锁到兼容区间（ComfyUI 要求 >=1.24.4 且 <2.3）。

- OpenCV 只留 headless 一套，其余卸干净。

- Linux 缺 libGL 装 libgl1。

```
python -m pip install "numpy>=1.26,
          
          验证　python -c "import numpy, cv2; print(numpy.__version__, cv2.__version__)"
          备注　只有老插件确实要 numpy 1.x 才降级，优先升级插件。
          
            deepwiki.com/hiddenswitch/ComfyUI/12.1-installation-issues
            freakyjolly.com/comfyui-import-failed-missing-nodes-fix/

---

## J11 Could not run 'torchvision::nms' with arguments from the 'CUDA' backend
关键词：torchvision::nms · FaceDetailer · object detection · 版本不匹配

**现象**

人脸检测 / 检测类节点报 nms CUDA 后端不可用。

**原因**

torch 与 torchvision 版本错位（装别的插件时被单独升级了一个）。

**处理**

- 三个包一起强制重装到同一个 cu 版本。

- 便携版务必用 python_embeded\python.exe 执行。

```
python -m pip install --force-reinstall torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu121
```

          
          验证　节点能跑通
          备注　光重装 torchvision 不够，三个包必须同版本。
          
            github.com/comfyanonymous/ComfyUI/issues/2747

---

## J12 包明明装了却报 No module named（装到系统 Python 了）
关键词：装到系统 Python · ModuleNotFoundError · 装错解释器 · venv

**现象**

pip 显示 Successfully installed，ComfyUI 仍报缺包。

**原因**

pip 用的是系统 Python，ComfyUI 用的是自带/虚拟环境。

**处理**

- 先确认 ComfyUI 用的解释器：便携版 python_embeded\python.exe；桌面版 .venv\Scripts\python.exe；手动/venv 先 activate；StabilityMatrix 在 Packages\ComfyUI\venv。

- 用该解释器执行 -m pip install。

- 用该解释器验证 import。

```
.\python_embeded\python.exe -s -c "import sys; print(sys.executable)"
.\python_embeded\python.exe -m pip install 
```

          
          验证　同一个解释器 import 不报错
          备注　判断标准只有一条：跑 ComfyUI 的那个 python 能 import。
          
            floyo.ai/blog/troubleshooting-comfui
            freakyjolly.com/install-sageattention-windows-comfyui/

---

## K01 加载器里没有模型 / Value not in list: ckpt_name
关键词：Value not in list: ckpt_name · not in [] · 模型不显示 · 下拉为空

**现象**

提交任务报 CheckpointLoaderSimple: Value not in list: ckpt_name ... not in []，或下拉里空的。

**原因**

文件不在对应子目录；文件名被改；放进去时程序没刷新。

**处理**

- 确认目录：checkpoints → models\checkpoints，LoRA → models\loras，VAE → models\vae，ControlNet → models\controlnet，UNET → models\unet。

- 保持下载时的原始文件名（改名后工作流里就对不上）。

- 按 R 刷新节点定义，或重启 ComfyUI。

- 桌面版在胶囊菜单 Storage 里确认模型目录。

          
          验证　下拉里能选到该模型
          备注　放错子目录是最常见的，扩展名相同也救不了。
          
            docs.comfy.org/zh-CN/troubleshooting/model-issues
            docs.comfy.org/zh/basic-concepts/models

---

## K02 多个模型目录 / 共享模型库（extra_model_paths.yaml）
关键词：extra_model_paths.yaml · 模型共享 · 外挂目录 · base_path

**现象**

模型在别的盘，ComfyUI 认不到。

**原因**

只扫默认 models 目录。

**处理**

- 复制 extra_model_paths.yaml.example 为 extra_model_paths.yaml，放在 ComfyUI 根目录。

- 按 base_path + 子目录写法配置；YAML 只能用空格缩进。

- 桌面版直接在 胶囊菜单 → Storage 加目录；改完必须重启。

```
my_models:
    base_path: D:/models
    checkpoints: checkpoints
    loras: loras
    vae: vae
    controlnet: controlnet
```

          
          验证　重启后加载器里出现外挂目录的模型
          备注　桌面版请在原配置上新增，别覆盖安装时生成的内容，改前先备份。
          
            docs.comfy.org/zh/basic-concepts/models
            docs.comfy.org/zh/installation/manual_install

---

## K03 出图全黑 / 全紫 / 严重噪点
关键词：黑图 · 紫图 · 缺 VAE · LoRA 不匹配 · vae-ft-mse

**现象**

能跑完但图是黑的、紫的或全是噪点。

**原因**

①微调版 checkpoint 剥离了 VAE，没手动加载；②LoRA 与底模代际不符（不报错，只出废图）。

**处理**

- 加 Load VAE 节点，接 checkpoint 的 vae 输出（SD1.5 常用 vae-ft-mse-840000-ema-pruned）。

- 核对 LoRA 与底模同代：SD1.5 的 LoRA 不能配 SDXL，SDXL 也不能配 Flux。

- SDXL 多数自带 VAE，个别微调版同样要手动加载。

          
          验证　出图正常
          备注　这类问题不报错，最容易误判成模型文件坏了。
          
            agent.eake.cn/2026/05/15/comfyui-guide-5-model-management/

---

## K04 架构不匹配：通道数 / 矩阵维度报错
关键词：expected input to have 4 channels but got 16 · mat1 and mat2 shapes · size mismatch · Flux VAE · DualClip

**现象**

报 expected input[...] to have 4 channels, but got 16 channels，或 mat1 and mat2 shapes cannot be multiplied，或 size mismatch for ...

**原因**

混用了不同架构家族：Flux/SD3 是 16 通道潜空间，SD1.5/SDXL 是 4 通道；Flux 用了 SDXL 的 VAE；DualClip 两个槽都塞了 T5；ControlNet 与底模不同代。

**处理**

- 一个工作流只用一个架构家族的模型。

- Flux 用 ae.safetensors 作 VAE，CLIP 一槽 t5xxl、另一槽 clip_l。

- ControlNet 必须与底模同代（SD1.5 配 SD1.5）。

          
          验证　生成不再报维度错误
          备注　看报错里的通道数就能判断：4 = SD 系，16 = Flux/SD3。
          
            docs.comfy.org/zh-CN/troubleshooting/model-issues

---

## K05 Error while deserializing header（模型文件坏了）
关键词：Error while deserializing header · 模型损坏 · 下载中断

**现象**

加载模型时报 Error while deserializing header。

**原因**

文件下载不完整或被截断。

**处理**

- 重新下载同一个模型（换下载方式，用支持断点续传的）。

- 检查磁盘剩余空间与文件权限。

- 换别的模型测一下，确认是单个文件问题还是系统性问题。

          
          验证　模型能加载
          备注　大文件下到 90% 断掉最常见，一定要用能续传的方式。
          
            docs.comfy.org/zh-CN/troubleshooting/model-issues

---

## K06 控制台刷 lora key not loaded
关键词：lora key not loaded · LoRA 无效 · 静默跳过

**现象**

日志里成百上千行 lora key not loaded，效果几乎为零。

**原因**

LoRA 与底模不匹配，ComfyUI 跳过无法映射的 key。

**处理**

- 换同代 LoRA。

- 如果仓库里同时提供 diffusers 版和 comfyui 版，用文件名带 comfyui 的那个。

- 少量 key 跳过属正常，成百上千就是配错了。

          
          验证　效果明显生效，日志只剩少量跳过
          备注　不报错、只是效果不对，最容易被忽略。
          
            freakyjolly.com/comfyui-errors-and-fixes/

---

## K07 HuggingFace 下载慢 / 连不上（Cannot connect to host huggingface.co）
关键词：Cannot connect to host huggingface.co · HF_ENDPOINT · hf-mirror · huggingface-cli · 断点续传

**现象**

缺模型自动下载卡住，或日志报 SSL/超时。

**原因**

直连 HuggingFace 不稳。

**处理**

- 设 HF_ENDPOINT 指向国内镜像（临时用 $env:，长期写用户环境变量）。

- 用 huggingface-cli 下载，带 --resume-download；只要单文件用 --include。

- 实在不行手动下载后放进对应 models 子目录。

```
$env:HF_ENDPOINT="https://hf-mirror.com"
python -m pip install -U huggingface_hub
huggingface-cli download  --resume-download --local-dir D:\models\xxx
```

          
          验证　文件下完且大小与仓库一致
          备注　有些镜像对大文件会 302 甩回境外，断了就换镜像或手动下；下载目录别用中文。
          
            hf-mirror.net/docs/quick-start
            github.com/comfyanonymous/ComfyUI/issues/5184

---

## K08 模型放在机械硬盘 → 每次切换都等半天
关键词：加载慢 · HDD · SSD · NVMe · --fast-disk

**现象**

换模型/开始生成前长时间无响应。

**原因**

大模型在 HDD 上随机读太慢。

**处理**

- 把模型移到 SSD / NVMe。

- NVMe 场景可加 --fast-disk，让动态加载走磁盘。

          
          验证　
          备注　机械硬盘还会拖慢插件扫描与首次启动，能换就换。
          
            docs.comfy.org/zh-CN/troubleshooting/model-issues
            docs.comfy.org/zh/development/comfyui-server/startup-flags

---

## L01 更新后前端功能缺失 / 模板找不到 / 帮助文档过期
关键词：Falling back to the default frontend · 前端功能缺失 · 模板缺失 · git pull

**现象**

更新完界面少功能、模板空、节点帮助没了。

**原因**

只更新代码没更新依赖（前端包、模板包、文档包都是 pip 包）。

**处理**

- 先整体装依赖（镜像）。

- 批量失败就按 requirements.txt 里的版本号逐个装，别升到最新。

- 装完重启 ComfyUI。

```
python -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
python -m pip install comfyui-frontend-package== comfyui-workflow-templates== comfyui-embedded-docs==
```

          
          验证　日志里不再出现 Falling back to the default frontend
          备注　日志出现 Falling back 就是依赖更新失败、自动回退了。
          
            docs.comfy.org/zh/installation/update_comfyui

---

## L02 三个 update bat 该用哪个
关键词：update_comfyui.bat · update_comfyui_stable.bat · update_comfyui_and_python_dependencies.bat

**现象**

不知道该双击哪个更新脚本。

**原因**

三个脚本做的事不一样。

**处理**

- 跟最新提交 / 补依赖 → update_comfyui.bat。

- 想回到最新稳定 tag → update_comfyui_stable.bat。

- 依赖彻底坏了才用 update_comfyui_and_python_dependencies.bat（它会重装所有包，最慢也最重）。

          
          验证　启动正常、版本号变化符合预期
          备注　想精确回到更新前那一刻，两个脚本都做不到，得用 git checkout 或桌面版快照。
          
            iimagined.ai/blog/comfyui-installation-setup-complete-beginner-guide
            junetapa.com/blog/dev/posts/ai-tools/comfyui-update-broke-rollback.html

---

## L03 更新后坏了怎么回滚（代码 / 桌面版快照）
关键词：回滚 · git checkout · Snapshot · 降级版本 · v0.3.66

**现象**

更新后起不来或节点大面积失效。

**原因**

新版与某些插件/依赖不兼容。

**处理**

- 手动装：git log --oneline 找到更新前的 commit → git checkout <hash>（或 git checkout v0.3.66 这种 tag）→ 再装一遍 requirements。

- 桌面版：管理 → 快照（Snapshot）→ 选更新前那条 → Restore，会同时还原节点与 pip 包。

- 便携版：直接换回旧的整包解压（最省事）。

```
git log --oneline -20
git checkout 
pip install -r requirements.txt
```

          
          验证　能启动，且最小工作流（加载模型→采样→保存）能出图
          备注　回滚后如果报 ASSETS_STARTUP_FAILED: newer_revision，见 L04。
          
            devsakaso.com/comfyui-snapshot-rollback/
            junetapa.com/blog/dev/posts/ai-tools/comfyui-update-broke-rollback.html

---

## L04 回滚后报 ASSETS_STARTUP_FAILED: newer_revision
关键词：ASSETS_STARTUP_FAILED · newer_revision · 资产数据库 · --disable-assets

**现象**

降到旧版本后启动失败，提示 newer_revision。

**原因**

新版已经把资产数据库格式升级，旧版打不开。

**处理**

- 按提示把那个数据库文件移到别的文件夹（先别删），旧版会重建一个新的。

- 不想动数据库就加 --disable-assets，跳过资产系统启动。

          
          验证　旧版本能正常启动
          备注　移走而不是删除，之后升回新版还能用。
          
            junetapa.com/blog/dev/posts/ai-tools/comfyui-update-broke-rollback.html

---

## L05 更新后直接起不来（libtriton / torch 冲突）
关键词：libtriton · 更新后打不开 · torch 2.9 · ImportError DLL

**现象**

自动更新后启动报 ImportError: DLL load failed while importing libtriton，或 torch 相关崩溃。

**原因**

新版捆绑的 torch / triton 与机器或插件不匹配（例如 2.9 + cu130 组合）。

**处理**

- 先更新 NVIDIA 驱动（官方给的第一个建议）。

- 卸掉 triton 或换 triton-windows 匹配版本（I09）。

- 仍不行把 torch 降到之前能用的版本（I11），或整体回滚（L03）。

          
          验证　能进界面
          备注　桌面版自动更新无法拦截，建议先做快照再更新。
          
            forum.comfy.org/t/it-doesnt-run-after-automatic-update-to-0-7-2/4138

---

## L06 大版本升级前的备份清单
关键词：备份 · 升级前 · pip freeze · 快照 · 迁移

**现象**

升级出问题后没法快速还原。

**原因**

没有可回退的状态记录。

**处理**

- 备份 custom_nodes、user（含配置与工作流）、workflows、models 目录清单。

- 记录版本：pip freeze > requirements.lock，并写下 ComfyUI 版本与 torch/cu 版本。

- 桌面版做一次快照；便携版整包复制一份改名备用。

          
          验证　出问题时能在 30 分钟内还原
          备注　迁移桌面版时模型只做链接不复制，换机后要重新指路径。
          
            devsakaso.com/comfyui-snapshot-rollback/
            tuskyai.com/ai-media/comfyui-install-troubleshooting/

---

## M01 五步定位法（任何新报错都先走这五步）
关键词：排查流程 · 定位 · 五步 · 通用方法

**现象**

遇到没见过的报错，不知道从哪下手。

**原因**

大部分报错集中在四类：装错环境、缺依赖、版本不匹配、路径/网络。

**处理**

- ①看完整报错（不是只看最后一行），找到第一个异常与它的 File 路径。

- ②用 --disable-all-custom-nodes 判断是不是插件引起。

- ③用官方默认工作流测试，区分「环境坏」还是「工作流/模型缺件」。

- ④核对三件套：显卡驱动 / torch+cu / ComfyUI 版本，三者必须互相匹配。

- ⑤最小复现：只保留必需节点与模型，能复现就把范围缩到那一个环节。

          
          验证　能把问题归到某一类，而不是"整个都不行"
          备注　先分类再修，比乱装包快得多；每改一次只看新日志。
          
            docs.comfy.org/zh/troubleshooting/overview
            aipixelguide.com/guides/cuda-out-of-memory/

---

## M02 要报 issue / 求助时需要准备的信息
关键词：报错求助 · issue · 日志 · 版本信息

**现象**

想找人帮忙但说不清环境。

**原因**

缺关键信息，别人只能猜。

**处理**

- 带上版本三件套与系统信息。

- 带上完整日志（不是截图的一段），以及能复现的最小工作流 JSON。

- 说明最近改动：新装了什么节点、更新了什么版本。

```
python --version
python -c "import torch; print(torch.__version__, torch.version.cuda, torch.cuda.is_available())"
systeminfo | findstr /C:"OS Name" /C:"OS Version"
wmic path win32_VideoController get name
```

          
          验证　信息齐全，别人能直接复现
          备注　桌面版日志在 %APPDATA%\ComfyUI\logs；浏览器 F12 控制台的报错也要带上。
          
            docs.comfy.org/zh/troubleshooting/overview

---

## Z01 缺失依赖速查表（报错模块名 → 要装的包）
关键词：速查表 · 模块名对照 · 包名 · 依赖清单

**现象**

报 No module named 'xxx'，不知道该装哪个包。

**原因**

Python 模块名和 pip 包名经常不一致。

**处理**

- 照下表装；命令统一是 python -m pip install <包名> -i https://pypi.tuna.tsinghua.edu.cn/simple。

- 一次装多个可以空格并列；装完记得完全重启 ComfyUI。

```
cv2            -> opencv-python-headless==4.10.0.84   （别装最新，5.x 移除了 CascadeClassifier）
skimage        -> scikit-image
soundfile      -> soundfile
watchdog       -> watchdog
pywt           -> PyWavelets
accelerate     -> accelerate
lark           -> lark                            （先 pip uninstall lark-parser -y）
dlib           -> 预编译 dlib-20.0.99-cp313-cp313-win_amd64.whl
mediapipe      -> mediapipe
modelscope     -> modelscope                      （FlashVSR 等插件需要）
imageio_ffmpeg -> imageio-ffmpeg
triton         -> Windows 上难装，只影响 KJNodes 单节点，可忽略
```

          
          验证　python -c "import <模块名>" 无报错
          备注　triton 缺失的那条黄色警告不影响出图、生视频，别为它折腾。

---

## Z02 三条心法（比记命令更重要）
关键词：心法 · 排查原则 · 经验

**现象**

遇到没见过的新报错。

**原因**

绝大多数 ComfyUI 报错都是「装错环境 / 缺依赖 / 网络源慢 / 路径没生效」四类。

**处理**

- 报错缺什么包，就激活当前实例的 .venv，用清华源装什么包。

- 装完还报同样的错，先查「装错环境」（多实例 D01），再查「没彻底重启」。

- 缺 .exe 工具（ffmpeg / ffprobe）实在配不好，直接丢进 .venv\Scripts（A04），百分百能找到。

- 启动类卡死优先怀疑 Manager 自动安装 + 代理（B 区 / E01），别在界面里瞎点。

          
          验证　反复出现同一个错时，照着上面四类逐一排除
          备注　改动前先备份（requirements.txt → .bak、config.ini 记下原值），改完只看新日志。

---

## Z03 关键文件与目录对照
关键词：目录对照 · config.ini 位置 · pip_blacklist 位置 · install-scripts 位置 · user 目录

**现象**

想改配置但不知道文件在哪。

**原因**

ComfyUI-Manager 的文件都在 user\__manager 下；桌面版数据目录在安装盘，不在 %APPDATA%。

**处理**

- 位置对照见下表（<实例根> 以启动日志 python.exe 路径为准）。

- 找不到目录就看启动日志里的 ** User directory 与 ComfyUI-Manager config path 两行。

```
\user\__manager\config.ini            Manager 配置（network_mode / always_lazy_install）
\user\__manager\pip_blacklist.list    自动安装黑名单
\user\__manager\pip_auto_fix.list     启动时自动补装清单
\user\__manager\install-scripts.txt   Manager 未完成安装任务队列
\custom_nodes\\requirements.txt  插件依赖清单（会被 Manager 自动安装）
\custom_nodes\\install.py        插件安装脚本（优先级高于 requirements.txt）
\.venv\Scripts\python.exe             当前实例的 Python（装包必须用它）
\.venv\Scripts\                        ffmpeg.exe / ffprobe.exe 物理搬运目的地
\models\                              模型放这里（子目录分 checkpoints / loras / LLM 等）
```

          
          验证　按日志路径逐一 Test-Path 确认
          备注　桌面版请在客户端设置里看 Server-Config / Launch Arguments，没有 .bat 可用（改用 E03 自建脚本）。

---
