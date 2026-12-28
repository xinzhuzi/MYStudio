"""U3(1125 根修)「重启引擎」按钮单测:restart_remote_engine 三条路径。

旧实现只 schtasks /Run /TN EngineDurable——引擎在位时计划任务入口直接跳过
(engine_task.py 的端口在位门),界面却报成功。新实现三步:① curl.exe 查
/queue 守卫(非空拒,不动引擎)→ ② curl.exe 探 /system_stats,在跑先停
(PowerShell CIM 按 PID Stop-Process -Id;禁 taskkill /F /T 树杀——会误杀
SSH 服务)→ ③ schtasks /Run 拉起 + 轮询 /system_stats 就绪(ok 只在引擎
最终应答时为真)。

零真 SSH:run_remote_command 实例级替换(照 test_engine_sync.py 的
RemoteMystudioTests 桩法),按命令片段路由回 (code, out) 并翻转模拟引擎
状态;happy 路径轮询首轮即中,零 time.sleep。

1208 晚补:restart_remote_engine 多一个可选入参 abandon_prompt_ids(允许一并
放弃的单号)——队列里只有清单内的单才放行。第二组四例钉住:清单外有单照旧
拒绝 / 只有清单内的单放行 / 空清单零变 / 认不出单号按清单外处理。
"""

from __future__ import annotations

import base64
import json
import unittest

from remote_ssh.service import SSHService


class _RestartStub:
    """run_remote_command 桩:模拟一台 Windows 远端的引擎应答状态。

    - curl.exe /queue:引擎在跑回 self.queue 的 JSON;没跑回 exit 7(拒连);
    - curl.exe /system_stats:引擎在跑 exit 0,没跑 exit 7;
    - Stop-Process PowerShell(CIM 选靶 main.py+17000):把引擎翻成停;
    - schtasks /Run /TN EngineDurable:把引擎翻成跑(计划任务拉起)。
    """

    def __init__(self, engine_up: bool, queue: dict | None = None) -> None:
        self.engine_up = engine_up
        self.queue = queue if queue is not None else {
            "queue_running": [], "queue_pending": [],
        }
        self.commands: list[str] = []
        self.scripts: list[str] = []  # 解码后的 PowerShell 脚本体

    def __call__(self, command: str, timeout_s: float = 30) -> tuple[int, str]:
        self.commands.append(command)
        if "-EncodedCommand " in command:
            script = base64.b64decode(
                command.split("-EncodedCommand ", 1)[1]
            ).decode("utf-16le")
            self.scripts.append(script)
            if "Stop-Process -Id" in script:
                self.engine_up = False
                return 0, ""
            if "Invoke-RestMethod -Method Delete" in script:
                return 0, '{"ok":true}'
            raise AssertionError(f"unexpected powershell script: {script}")
        if "curl.exe" in command and "/queue" in command:
            if not self.engine_up:
                return 7, ""
            return 0, json.dumps(self.queue)
        if "curl.exe" in command and "/system_stats" in command:
            return (0 if self.engine_up else 7), ""
        if command == "schtasks /Run /TN EngineDurable":
            self.engine_up = True
            return 0, 'SUCCESS: The scheduled task "EngineDurable" has been started.\n'
        raise AssertionError(f"unexpected command: {command}")


def _service_with_stub(stub: _RestartStub) -> SSHService:
    svc = SSHService()
    svc._client = object()
    svc._connected = True
    svc.run_remote_command = stub  # type: ignore[method-assign]
    return svc


def _ticket(seq: int, prompt_id: str) -> list:
    """引擎 /queue 的一条单:(序号, 单号, 图, 附加数据, 要执行的输出节点)。"""
    return [seq, prompt_id, {"1": {"class_type": "LoadImage"}}, {"extra_pnginfo": {}}, ["9"]]


class RestartRemoteEngineTests(unittest.TestCase):
    """三条路径:在跑→先停后起 / 没跑→直接起 / 队列忙→拒绝。"""

    def test_running_engine_stops_then_starts_and_reports_ok(self) -> None:
        """在跑:先按 PID 停(Stop-Process -Id,零 taskkill)再拉起,最终 ok=true。"""
        stub = _RestartStub(engine_up=True)
        result = _service_with_stub(stub).restart_remote_engine()
        self.assertTrue(result["ok"])
        self.assertTrue(result["restarted"])
        self.assertEqual(result["reason"], "ok")
        # 停进程脚本:CIM 选靶 CommandLine 含 main.py 且含 17000,逐个 Stop-Process
        self.assertEqual(len(stub.scripts), 1)
        self.assertIn("Win32_Process", stub.scripts[0])
        self.assertIn("main\\.py", stub.scripts[0])
        self.assertIn("17000", stub.scripts[0])
        self.assertIn("Stop-Process -Id $_.ProcessId -Force", stub.scripts[0])
        # 禁树杀:整轮零 taskkill(会误杀 SSH 服务,仓内有案底)
        self.assertFalse(any("taskkill" in c for c in stub.commands))
        # 拉起走了计划任务
        self.assertIn("schtasks /Run /TN EngineDurable", stub.commands)
        # 命令序:队列探针 → 在跑探针 → 停 → 确认停探针 → 拉起 → 就绪探针
        self.assertTrue(stub.commands[0].startswith("curl.exe"))
        self.assertIn("/queue", stub.commands[0])
        self.assertIn("/system_stats", stub.commands[1])
        self.assertIn("-EncodedCommand ", stub.commands[2])
        self.assertIn("/system_stats", stub.commands[3])
        self.assertEqual(stub.commands[4], "schtasks /Run /TN EngineDurable")
        self.assertIn("/system_stats", stub.commands[5])
        # 停生效:桩在 Stop-Process 后不再应答,schtasks 后重新应答
        self.assertTrue(stub.engine_up)

    def test_stopped_engine_starts_directly_without_stop(self) -> None:
        """没跑:跳过停步直接拉起(ok=true,restarted=false,零 Stop-Process)。"""
        stub = _RestartStub(engine_up=False)
        result = _service_with_stub(stub).restart_remote_engine()
        self.assertTrue(result["ok"])
        self.assertFalse(result["restarted"])
        self.assertEqual(result["reason"], "ok")
        self.assertEqual(stub.scripts, [])  # 没发过任何 PowerShell 停进程命令
        self.assertFalse(any("Stop-Process" in c for c in stub.commands))
        self.assertIn("schtasks /Run /TN EngineDurable", stub.commands)
        # 队列探针在引擎没跑时拿不到回执(curl 拒连)也不拦路——引擎本就没在跑
        self.assertTrue(stub.commands[0].startswith("curl.exe"))
        self.assertIn("/queue", stub.commands[0])

    def test_busy_queue_refuses_without_touching_engine(self) -> None:
        """队列忙:拒绝(reason=queue-busy+detail 带任务数),零停/零拉起。"""
        stub = _RestartStub(
            engine_up=True,
            queue={"queue_running": ["<task0>"], "queue_pending": ["<task1>", "<task2>"]},
        )
        result = _service_with_stub(stub).restart_remote_engine()
        self.assertFalse(result["ok"])
        self.assertFalse(result["restarted"])
        self.assertEqual(result["reason"], "queue-busy")
        self.assertEqual(result["detail"], "队列里有 3 个任务")
        # 只发过队列探针一条命令——没动引擎(无停进程、无 schtasks)
        self.assertEqual(len(stub.commands), 1)
        self.assertIn("/queue", stub.commands[0])
        self.assertEqual(stub.scripts, [])
        self.assertFalse(any("schtasks" in c for c in stub.commands))
        self.assertTrue(stub.engine_up)  # 引擎状态未被翻转

    # ── 1208 晚:队列守卫给「只有本机自己的取证单」留口子(可选清单 abandon_prompt_ids) ──

    def test_abandon_remote_engine_queue_deletes_only_pending_targets(self) -> None:
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": [_ticket(3, "pid-run")],
            "queue_pending": [_ticket(4, "pid-a"), _ticket(5, "pid-other")],
        })
        svc = _service_with_stub(stub)
        result = svc.abandon_remote_engine_queue(["pid-a", "pid-run", "pid-unknown"])
        self.assertTrue(result["ok"])
        self.assertEqual(result["deletedPromptIds"], ["pid-a"])
        self.assertEqual(result["runningPromptIds"], ["pid-run"])
        self.assertTrue(any("Invoke-RestMethod -Method Delete" in script for script in stub.scripts))
        self.assertTrue(any('"delete":["pid-a"]' in script for script in stub.scripts))
        self.assertFalse(any("schtasks" in command for command in stub.commands))

    def test_abandon_remote_engine_queue_rejects_bad_delete_receipt(self) -> None:
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": [], "queue_pending": [_ticket(4, "pid-a")],
        })
        original = stub
        def command(command: str, timeout_s: float = 30):
            if "-EncodedCommand " in command:
                script = base64.b64decode(command.split("-EncodedCommand ", 1)[1]).decode("utf-16le")
                if "Invoke-RestMethod -Method Delete" in script:
                    return 0, "{\"ok\":false}"
            return original(command, timeout_s)
        svc = _service_with_stub(stub)
        svc.run_remote_command = command  # type: ignore[method-assign]
        result = svc.abandon_remote_engine_queue(["pid-a"])
        self.assertFalse(result["ok"])
        self.assertIn("回执无效", result["detail"])

    def test_allow_list_lets_restart_through_when_queue_holds_only_listed_tickets(self) -> None:
        """只有清单内的单:放行(停旧→拉起→应答),回执写明放弃了几单。"""
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": [_ticket(3, "pid-a")],
            "queue_pending": [_ticket(4, "pid-b")],
        })
        result = _service_with_stub(stub).restart_remote_engine(["pid-b", "pid-a", "pid-stale"])
        self.assertTrue(result["ok"])
        self.assertTrue(result["restarted"])
        self.assertEqual(result["reason"], "ok")
        self.assertEqual(result["detail"], "")
        self.assertEqual(result["output"],
                         "已放弃队列里 2 个任务;已停旧引擎并由 EngineDurable 拉起,/system_stats 已应答")
        # 命令恰 6 条,次序与不带清单的在跑路径相同(不多探、不少停)
        self.assertEqual(len(stub.commands), 6)
        self.assertIn("/queue", stub.commands[0])
        self.assertIn("/system_stats", stub.commands[1])
        self.assertIn("-EncodedCommand ", stub.commands[2])
        self.assertIn("/system_stats", stub.commands[3])
        self.assertEqual(stub.commands[4], "schtasks /Run /TN EngineDurable")
        self.assertIn("/system_stats", stub.commands[5])
        self.assertFalse(any("taskkill" in c for c in stub.commands))
        self.assertTrue(stub.engine_up)

    def test_allow_list_refuses_when_any_ticket_is_outside_the_list(self) -> None:
        """清单外有单:照旧拒绝(queue-busy),说明几单不在清单里、是哪几单;零停/零拉起。"""
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": [_ticket(3, "pid-a")],
            "queue_pending": [_ticket(4, "pid-x"), _ticket(5, "pid-y")],
        })
        result = _service_with_stub(stub).restart_remote_engine(["pid-a"])
        self.assertFalse(result["ok"])
        self.assertFalse(result["restarted"])
        self.assertEqual(result["reason"], "queue-busy")
        self.assertEqual(result["detail"], "队列里有 3 个任务,其中 2 个不在允许放弃的清单里")
        self.assertEqual(result["output"],
                         "队列里有 3 个任务,其中 2 个不在允许放弃的清单里,未动引擎;拦住的是:pid-x, pid-y")
        # 只发过队列探针一条命令——没动引擎(无停进程、无 schtasks)
        self.assertEqual(len(stub.commands), 1)
        self.assertEqual(stub.scripts, [])
        self.assertFalse(any("schtasks" in c for c in stub.commands))
        self.assertTrue(stub.engine_up)
        # 拦住的超过 5 单:只列前 5 个,末尾带「 等」
        six = _RestartStub(engine_up=True, queue={
            "queue_running": [],
            "queue_pending": [_ticket(i, f"pid-{i}") for i in range(6)],
        })
        result = _service_with_stub(six).restart_remote_engine(["pid-a"])
        self.assertEqual(result["reason"], "queue-busy")
        self.assertEqual(result["detail"], "队列里有 6 个任务,其中 6 个不在允许放弃的清单里")
        self.assertTrue(result["output"].endswith("拦住的是:pid-0, pid-1, pid-2, pid-3, pid-4 等"))
        self.assertEqual(len(six.commands), 1)

    def test_empty_allow_list_behaves_exactly_as_before(self) -> None:
        """空清单零变:不带、[]、() 三种调用,回执与命令逐项相同,且就是改前那两句。"""
        busy = {"queue_running": [_ticket(3, "pid-a")],
                "queue_pending": [_ticket(4, "pid-b"), _ticket(5, "pid-c")]}
        for queue, expected, command_count in (
            (busy,
             {"ok": False, "restarted": False, "reason": "queue-busy",
              "detail": "队列里有 3 个任务", "output": "队列里有 3 个任务,未动引擎"}, 1),
            ({"queue_running": [], "queue_pending": []},
             {"ok": True, "restarted": True, "reason": "ok", "detail": "",
              "output": "已停旧引擎并由 EngineDurable 拉起,/system_stats 已应答"}, 6),
        ):
            results, command_logs = [], []
            for args in ((), ([],), ((),)):
                with self.subTest(queue=queue, args=args):
                    stub = _RestartStub(engine_up=True, queue=queue)
                    results.append(_service_with_stub(stub).restart_remote_engine(*args))
                    command_logs.append(list(stub.commands))
                    self.assertEqual(len(stub.commands), command_count)
            self.assertEqual(results, [expected] * 3)
            self.assertEqual(command_logs, [command_logs[0]] * 3)

    def test_unidentifiable_queue_entry_blocks_even_with_allow_list(self) -> None:
        """认不出单号的条目按清单外处理:带了清单也拒绝(对不上单号的单不默认放弃)。"""
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": ["<task0>"],
            "queue_pending": [_ticket(4, "pid-a")],
        })
        result = _service_with_stub(stub).restart_remote_engine(["pid-a"])
        self.assertFalse(result["ok"])
        self.assertFalse(result["restarted"])
        self.assertEqual(result["reason"], "queue-busy")
        self.assertEqual(result["detail"], "队列里有 2 个任务,其中 1 个不在允许放弃的清单里")
        self.assertEqual(result["output"],
                         "队列里有 2 个任务,其中 1 个不在允许放弃的清单里,未动引擎;拦住的是:<认不出单号>")
        self.assertEqual(len(stub.commands), 1)
        self.assertTrue(stub.engine_up)


# ── 1209 上午:只读清单端点(结果弹窗「被拦→列单→勾选→带清单重发」用) ──

def _rich_ticket(seq: int, prompt_id: str) -> list:
    """带认得出的输入的一条单:MyShot 的分镜号、SaveVideo 的存盘前缀、装载的图、自起的节点标题。"""
    graph = {
        "1": {"class_type": "LoadImage", "inputs": {"image": "keyframes/ch001/s05.png"}},
        "21": {"class_type": "PrimitiveStringMultiline", "inputs": {"value": "…"},
               "_meta": {"title": "台词与画面"}},
        "3061": {"class_type": "MyShot", "inputs": {"shot_id": "sb-05", "video": ["4003", 0]}},
        "4003": {"class_type": "SaveVideo",
                 "inputs": {"filename_prefix": "video/漫影/chapter-001/sb-05/ambient",
                            "video": ["4002", 0]}},
    }
    return [seq, prompt_id, graph, {"extra_pnginfo": {}}, ["4003"]]


class _BadJsonStub(_RestartStub):
    """/queue 回一段不是 JSON 的文本(回执解析失败路);其余同 _RestartStub。"""

    def __call__(self, command: str, timeout_s: float = 30) -> tuple[int, str]:
        if "curl.exe" in command and "/queue" in command:
            self.commands.append(command)
            return 0, "<html>not json</html>"
        return super().__call__(command, timeout_s)


class ListRemoteEngineQueueTests(unittest.TestCase):
    """GET /comfy/ssh/engine-queue 的服务层:逐单清单(单号/在跑或在排/一句概要),
    只发探针、不动引擎;重启守卫的队列探针返回值不变。"""

    def test_lists_running_then_pending_with_summary(self) -> None:
        """在跑的在前、在排的在后;概要带存盘前缀与分镜号;只发一条队列探针,不动引擎。"""
        stub = _RestartStub(
            engine_up=True,
            queue={
                "queue_running": [_rich_ticket(7, "pid-run")],
                "queue_pending": [[8, "pid-wait", {"1": {"class_type": "PreviewImage",
                                                         "inputs": {"filename_prefix": "探针"}}},
                                   {}, ["1"]]],
            },
        )
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertEqual(result["ok"], True)
        self.assertEqual(result["reason"], "ok")
        self.assertEqual(result["detail"], "队列里有 2 个任务")
        self.assertEqual([job["promptId"] for job in result["jobs"]], ["pid-run", "pid-wait"])
        self.assertEqual([job["state"] for job in result["jobs"]], ["running", "pending"])
        self.assertEqual(result["jobs"][0]["number"], 7)
        self.assertIn("filename_prefix=video/漫影/chapter-001/sb-05/ambient",
                      result["jobs"][0]["summary"])
        self.assertIn("shot_id=sb-05", result["jobs"][0]["summary"])
        self.assertEqual(result["jobs"][1]["summary"], "filename_prefix=探针")
        self.assertEqual(len(stub.commands), 1)
        self.assertIn("/queue", stub.commands[0])
        self.assertTrue(stub.engine_up)

    def test_summary_pools_cap_and_fallback(self) -> None:
        """概要的取料顺序:存盘前缀(只取第一处)→ 分镜号 → 装载的图/音频名(只取最后
        一段)→ 自起的节点标题,最多 3 段,每段的值截到 60 字(超长的头尾都留);一个
        都认不出回「N 个节点」;形状认不出的单回空串。"""
        from remote_ssh.engine_queue_probe import queue_entry_summary as _queue_entry_summary

        graph = {
            "1": {"class_type": "LoadImage", "inputs": {"image": "a/b/ref.png"}},
            "9": {"class_type": "LoadAudio", "inputs": {"audio": "voice.mp3"}},
            "5": {"class_type": "KSampler", "inputs": {"seed": 1}, "_meta": {"title": "自己的标题"}},
            "6": {"class_type": "PreviewImage", "inputs": {"filename_prefix": "a" * 60 + "tail-end"}},
        }
        summary = _queue_entry_summary([1, "p", graph, {}, []])
        self.assertEqual(summary, f"filename_prefix={'a' * 34}…{'a' * 17}tail-end · ref.png · voice.mp3")
        titled = {"5": {"class_type": "KSampler", "inputs": {}, "_meta": {"title": "自己的标题"}},
                  "6": {"class_type": "PreviewImage", "inputs": {}, "_meta": {"title": "PreviewImage"}}}
        self.assertEqual(_queue_entry_summary([1, "p", titled, {}, []]), "「自己的标题」")
        bare = {"1": {"class_type": "LoadImage", "inputs": {"image": ""}},
                "2": {"class_type": "X", "inputs": {}}}
        self.assertEqual(_queue_entry_summary([1, "p", bare, {}, []]), "2 个节点")
        # 存盘前缀的另一个键名(prefix)也认,键名照写进概要
        alt = {"6": {"class_type": "SaveAnimatedWEBP", "inputs": {"prefix": "video/x/p1"}}}
        self.assertEqual(_queue_entry_summary([1, "p", alt, {}, []]), "prefix=video/x/p1")
        self.assertEqual(_queue_entry_summary("<task0>"), "")
        self.assertEqual(_queue_entry_summary([1, "p"]), "")

    def test_summary_lists_first_prefix_only(self) -> None:
        """真实单镜图的样子(1209 F1 实况):一段图里有三个存盘节点,前缀同目录、只差末段。
        概要只列第一处前缀——同目录重复三遍把 3 段名额占满,认不出是谁的单;省下的
        名额给装载的图名。"""
        from remote_ssh.engine_queue_probe import queue_entry_summary as _queue_entry_summary

        shot = {
            "1": {"class_type": "LoadImage", "inputs": {"image": "refs/ycx4k-ref.png"}},
            "2061": {"class_type": "SaveVideo",
                     "inputs": {"filename_prefix": "video/漫影/h3pe-1207/f1_i2v_on/p1-preview"}},
            "3071": {"class_type": "SaveVideo",
                     "inputs": {"filename_prefix": "video/漫影/h3pe-1207/f1_i2v_on/p2-final"}},
            "4003": {"class_type": "SaveVideo",
                     "inputs": {"filename_prefix": "video/漫影/h3pe-1207/f1_i2v_on/p3-recavsr"}},
        }
        self.assertEqual(
            _queue_entry_summary([1, "p", shot, {}, []]),
            "filename_prefix=video/漫影/h3pe-1207/f1_i2v_on/p1-preview · ycx4k-ref.png",
        )

    def test_odd_shapes_never_raise_and_restart_guard_keeps_working(self) -> None:
        """回执与图里的怪形状一律不抛:节点类名是列表或字典、图里节点不是字典、输入与附加数据
        不是字典、序号是布尔、前缀值与标题不是字符串。概要解析挂在重启守卫链上,不许多出
        一条会炸的路(1209 独立评审必改项:改前守卫只读单号、不碰图)。"""
        from remote_ssh.engine_queue_probe import queue_entry_summary as _queue_entry_summary

        graph = {
            "1": {"class_type": ["LoadImage"], "inputs": {"image": "a.png"}},
            # 类名是字典的这一个也要带着字典输入:类名当字典去查装载器类名表会抛(不可哈希),
            # 输入不是字典的话在类名判断之前就被跳过,走不到那一步(二轮评审指出)
            "2": {"class_type": {"x": 1}, "inputs": {"image": "b.png"}},
            "3": "不是字典",
            "4": {"class_type": "SaveVideo",
                  "inputs": {"filename_prefix": ["不是字符串"], "prefix": {"也不是": 1}}},
            "5": {"class_type": "KSampler", "inputs": {"seed": 1}, "_meta": {"title": ["标题不是字符串"]}},
            "6": {"class_type": "LoadAudio", "inputs": {"audio": "x.wav"}},
        }
        self.assertEqual(_queue_entry_summary([1, "p", graph, {}, []]), "x.wav")
        stub = _RestartStub(engine_up=True, queue={
            "queue_running": [[True, "pid", graph, "不是字典", []]], "queue_pending": []})
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertTrue(result["ok"])
        self.assertEqual(result["jobs"],
                         [{"promptId": "pid", "state": "running", "number": None, "summary": "x.wav"}])
        # 重启守卫自己那份队列探针:照旧只认单号,怪形状照拦、不抛、不动引擎
        refused = _service_with_stub(stub).restart_remote_engine()
        self.assertEqual((refused["ok"], refused["reason"]), (False, "queue-busy"))
        self.assertEqual(len(stub.commands), 2)  # 清单一次 + 守卫一次,都是只读探针
        self.assertTrue(stub.engine_up)

    def test_probe_shape_gates(self) -> None:
        """探针的三道形状闸:curl 退出码非零(哪怕体是合法 JSON)=没拿到回执;顶层不是字典
        =没拿到;图里节点不是字典=跳过不抛。回执缺两个队列键按空队列(既有口径)。"""
        from remote_ssh.engine_queue_probe import probe_engine_queue

        def probe(code: int, out: str) -> tuple:
            return probe_engine_queue(lambda command, timeout_s: (code, out), 5)

        self.assertEqual(probe(7, '{"queue_running": [[1, "p", {}, {}, []]]}'), (0, False, []))
        self.assertEqual(probe(0, "[1, 2]"), (0, False, []))
        self.assertEqual(
            probe(0, '{"queue_running": [[1, "p", {"1": "不是字典"}, {}, []]], "queue_pending": "不是列表"}'),
            (1, True, [{"promptId": "p", "state": "running", "number": 1, "summary": "0 个节点"}]))
        self.assertEqual(probe(0, '{"other": 1}'), (0, True, []))

    def test_unidentifiable_entry_is_listed_with_empty_id(self) -> None:
        """认不出单号的单照列(单号空串、序号空),界面据此禁勾。"""
        stub = _RestartStub(engine_up=True,
                            queue={"queue_running": ["<task0>"], "queue_pending": []})
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertTrue(result["ok"])
        self.assertEqual(result["jobs"],
                         [{"promptId": "", "state": "running", "number": None, "summary": ""}])

    def test_empty_queue_is_ok_with_no_jobs(self) -> None:
        stub = _RestartStub(engine_up=True)
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertEqual(result, {"ok": True, "reason": "ok", "detail": "队列里有 0 个任务", "jobs": []})
        self.assertEqual(len(stub.commands), 1)

    def test_engine_down_reports_engine_down_without_jobs(self) -> None:
        """引擎没在应答:ok 为假、reason=engine-down;只多探一次在跑,零停零拉起。"""
        stub = _RestartStub(engine_up=False)
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertEqual(result, {"ok": False, "reason": "engine-down",
                                  "detail": "引擎没在应答", "jobs": []})
        self.assertEqual(len(stub.commands), 2)  # 队列探针 + 在跑探针
        self.assertFalse(stub.engine_up)

    def test_unparseable_queue_reports_queue_unknown(self) -> None:
        """/queue 回执解析失败而引擎仍在应答:ok 为假、reason=queue-unknown,不动引擎。"""
        stub = _BadJsonStub(engine_up=True)
        result = _service_with_stub(stub).list_remote_engine_queue()
        self.assertEqual(result, {"ok": False, "reason": "queue-unknown",
                                  "detail": "/queue 回执解析失败", "jobs": []})
        self.assertEqual(len(stub.commands), 2)
        self.assertTrue(stub.engine_up)

    def test_restart_guard_probe_keeps_its_shape(self) -> None:
        """重启守卫用的队列探针返回值不变:(总数, 是否拿到回执, 逐单的单号),认不出的记 None。"""
        stub = _RestartStub(engine_up=True,
                            queue={"queue_running": [_rich_ticket(7, "pid-run")],
                                   "queue_pending": ["<task0>"]})
        self.assertEqual(_service_with_stub(stub)._remote_engine_queue_depth(),
                         (2, True, ["pid-run", None]))


if __name__ == "__main__":
    unittest.main()
