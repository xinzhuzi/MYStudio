# Copyright (c) 2025 hotflow2024
# Licensed under AGPL-3.0-or-later. See LICENSE for details.
# Commercial licensing available. See COMMERCIAL_LICENSE.md.
"""Windows 进程身份读取(`_windows_process_created*`)的契约测试(1217)。

为什么单测要在 Mac 上跑:真身用的是 `ctypes.WinDLL`,非 Windows 没有这个入口,以前的测试
一律把这两个函数整体替换掉,函数体从没被执行过。1217 Windows 实测:函数体把
`GetProcessTimes` 的后三个出参传成 None,系统照样写入→访问冲突→被 except 吞成 None→
`acquire_engine_lock` 恒拒绝→装机版本地服务的通用执行口全被拒(「无法确认 Windows 进程身份」)。
发 Ctrl-C 的那份源码串(`_WINDOWS_CTRL_C_SOURCE`;本进程 exec,看门狗才在子进程里跑)同一写法、且没有兜底,
评审补钉(1217)。这里伪造一个 kernel32,行为照系统来:四个出参哪个是空指针就往哪写、写不进去就抛访问冲突。
"""

from __future__ import annotations

import ctypes
import os
from ctypes import wintypes

import pytest
from comfyui import engine_manager as em

CREATION_TIME = (0x01DC << 32) | 0x1234_5678


def _fake_kernel32(*, open_ok: bool = True, times_ok: bool = True, created_value: int = CREATION_TIME):
    """返回 (kernel32 替身, 已关闭的句柄清单)。入口是普通函数,接受 argtypes/restype 赋值。"""
    closed: list[int] = []

    def OpenProcess(access, inherit, pid):  # 仿 Win32 命名
        return 412 if open_ok else 0

    def CloseHandle(handle):
        closed.append(handle)
        return 1

    def WaitForSingleObject(handle, milliseconds):
        return 258  # WAIT_TIMEOUT:进程还在

    def GetProcessTimes(handle, created, exit_time, kernel_time, user_time):
        # 系统不看这些指针是不是 NULL,照写:伪造件同样照写,写不进去就按系统行为抛访问冲突
        for pointer, value in ((created, created_value), (exit_time, 1), (kernel_time, 2), (user_time, 3)):
            target = getattr(pointer, "_obj", None)
            if target is None:
                raise OSError("exception: access violation writing 0x0000000000000000")
            target.dwHighDateTime = value >> 32
            target.dwLowDateTime = value & 0xFFFFFFFF
        return 1 if times_ok else 0

    class _Kernel32:
        pass

    kernel32 = _Kernel32()
    kernel32.OpenProcess = OpenProcess
    kernel32.CloseHandle = CloseHandle
    kernel32.WaitForSingleObject = WaitForSingleObject
    kernel32.GetProcessTimes = GetProcessTimes
    return kernel32, closed


@pytest.fixture
def install_kernel32(monkeypatch: pytest.MonkeyPatch):
    def _install(**kwargs):
        kernel32, closed = _fake_kernel32(**kwargs)
        monkeypatch.setattr(ctypes, "WinDLL", lambda *_args, **_kwargs: kernel32, raising=False)
        return kernel32, closed

    return _install


def test_reads_creation_time_from_a_bound_handle(install_kernel32):
    install_kernel32()
    assert em._windows_process_created_from_handle(412) == CREATION_TIME


def test_returns_none_when_the_api_fails_instead_of_raising(install_kernel32):
    install_kernel32(times_ok=False)
    assert em._windows_process_created_from_handle(412) is None


def test_returns_none_for_an_empty_handle(install_kernel32):
    _, closed = install_kernel32()
    assert em._windows_process_created_from_handle(0) is None
    assert closed == []


@pytest.mark.parametrize("pid", [0, -1, None, "7"])
def test_rejects_non_positive_or_non_integer_pids(install_kernel32, pid):
    install_kernel32()
    assert em._windows_process_created(pid) is None  # type: ignore[arg-type]


def test_opens_queries_and_closes_the_process_handle(install_kernel32):
    _, closed = install_kernel32()
    assert em._windows_process_created(31415) == CREATION_TIME
    assert closed == [412]


def test_returns_none_when_the_process_cannot_be_opened(install_kernel32):
    _, closed = install_kernel32(open_ok=False)
    assert em._windows_process_created(31415) is None
    assert closed == []


def test_the_fake_itself_mimics_the_null_pointer_access_violation():
    # 伪造件的自证:真给 None 就抛,保证上面几条用例对「传空指针」是红的
    kernel32, _ = _fake_kernel32()
    with pytest.raises(OSError, match="access violation"):
        kernel32.GetProcessTimes(412, ctypes.byref(wintypes.DWORD()), None, None, None)


def test_ctrl_c_helper_reads_identity_the_same_way(install_kernel32):
    # 发 Ctrl-C 的源码串里那份同名函数(本进程 exec;看门狗才在子进程里跑):同一写法,没有兜底
    kernel32, _ = install_kernel32()
    namespace: dict = {}
    exec(em._WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102
    assert namespace["_created_from_handle"](kernel32, 412) == CREATION_TIME
    assert namespace["_created_from_handle"](kernel32, 0) is None


def test_signal_helper_reads_identity_the_same_way(install_kernel32):
    # 弃子发信进程那份源码串(单独起进程跑,侧车本体不碰控制台)里的同名函数:同一写法,没有兜底
    kernel32, _ = install_kernel32()
    namespace: dict = {}
    helper_body = em._WINDOWS_SIGNAL_HELPER_SOURCE.rsplit("sys.exit(main(sys.argv))", 1)[0]
    exec(helper_body, namespace)  # noqa: S102
    assert namespace["_created_from_handle"](kernel32, 412) == CREATION_TIME
    assert namespace["_created_from_handle"](kernel32, 0) is None


@pytest.fixture
def as_windows(monkeypatch: pytest.MonkeyPatch):
    """让 `_pid_alive` 走 Windows 分支(Mac 上 os.name 是 posix)。"""
    monkeypatch.setattr(os, "name", "nt")


def test_a_different_process_reusing_the_pid_is_not_alive(install_kernel32, as_windows):
    install_kernel32(created_value=CREATION_TIME + 1)
    assert em._pid_alive(31415, CREATION_TIME) is False


def test_a_different_process_reusing_the_pid_is_not_the_manager(install_kernel32, as_windows):
    install_kernel32(created_value=CREATION_TIME + 1)
    assert em._pid_is_manager_process(31415, CREATION_TIME) is False


@pytest.mark.skipif(os.name != "nt", reason="只有 Windows 上才有真的 kernel32")
def test_real_kernel32_agrees_with_the_fake_on_windows():
    import ctypes
    from ctypes import wintypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.OpenProcess.restype = wintypes.HANDLE
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel32.OpenProcess(0x1000, False, os.getpid())
    assert handle
    try:
        namespace: dict = {}
        exec(em._WINDOWS_CTRL_C_SOURCE, namespace)  # noqa: S102
        via_helper = namespace["_created_from_handle"](kernel32, handle)
        via_module = em._windows_process_created_from_handle(handle)
    finally:
        kernel32.CloseHandle(handle)
    assert via_module is not None
    assert via_helper == via_module
    assert em._windows_process_created(os.getpid()) == via_module
