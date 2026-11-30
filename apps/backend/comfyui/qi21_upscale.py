"""Sidecar access to the node package's pure policy without loading its nodes."""
import importlib.util
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "_manying_qi21_upscale_policy", Path(__file__).parent / "my_nodes/qi21_upscale_policy.py"
)
_policy = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_policy)
guard_upscale_graph = _policy.guard_upscale_graph
resolve_upscale = _policy.resolve_upscale
