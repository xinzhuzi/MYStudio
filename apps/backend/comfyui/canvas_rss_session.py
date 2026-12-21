"""画布重挂 RSS 专用测量会话(sidecar 侧;1221 计划·切片 B)。

测量会话由唯一的环境变量开启:MYSTUDIO_CANVAS_RSS_SESSION_DIR=<会话目录绝对路径>,
只在监督器拉起的诊断版应用进程上设置,经主进程 → sidecar → 引擎的环境透传链路
原样传下去;不设即常规模式。变量缺席或为空串时,本模块的每个入口都是空操作。
业务模块不读环境变量,只调本模块;本模块只依赖标准库。

现有三件公共的事:
  session_dir()                  会话目录;不在会话回 None
  is_prompt_submit(method, url)  是否「POST 且 url 去尾斜杠后以 /prompt 结尾」,
                                 与 execute._http_json、comfyui_bridge._http_json
                                 里 /prompt 400 透传那一句同式(含 /api/prompt 别名)
  dispatch_sealed(method, url)   上面两条同时成立:派发口封住。两个 _http_json
                                 都在构造请求之前先调它,成立即抛各自的既有错误
                                 类型,不发网络请求;GET /prompt(只读队列计数)
                                 与其他路由不受影响。
画布直连引擎不经 sidecar,由引擎侧封口(canvas_rss_queue_guard)负责。
"""
from __future__ import annotations

import os

SESSION_ENV_VAR = "MYSTUDIO_CANVAS_RSS_SESSION_DIR"
DISPATCH_SEALED_MESSAGE = "画布 RSS 测量会话进行中,本进程不向引擎提交工作流"


def session_dir() -> str | None:
    """会话目录;变量缺席或为空串 = 不在会话,回 None。每次现读环境,不缓存。"""
    return os.environ.get(SESSION_ENV_VAR) or None


def is_prompt_submit(method: str, url: str) -> bool:
    """这次调用是否向引擎提交工作流:POST 且 url 去尾斜杠后以 /prompt 结尾。"""
    return method.upper() == "POST" and url.rstrip("/").endswith("/prompt")


def dispatch_sealed(method: str, url: str) -> bool:
    """派发口是否封住:在测量会话里,且这次调用是向 /prompt 提交。"""
    return session_dir() is not None and is_prompt_submit(method, url)
