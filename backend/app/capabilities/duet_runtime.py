"""Configuration and lightweight discovery for the isolated DuET runtime."""
import os
from pathlib import Path
import subprocess
from dataclasses import dataclass

_RUNTIME_MODULES = ("duet", "torch", "safetensors", "scipy", "mido", "numpy", "pandas")


@dataclass(frozen=True)
class DuetRuntime:
    python: Path
    model_dir: Path
    pythonpath: str

    def subprocess_env(self) -> dict[str, str]:
        return {**os.environ, "PYTHONPATH": self.pythonpath, "PYTHONNOUSERSITE": "1"}


def duet_runtime() -> DuetRuntime | None:
    if os.getenv("MUSICAI_DUET_LOCAL_EVAL") != "1":
        return None
    python = os.getenv("MUSICAI_DUET_PYTHON")
    model_dir = os.getenv("MUSICAI_DUET_MODEL_DIR")
    if not python or not model_dir:
        return None
    # Preserve the executable's virtual environment symlink.
    executable = Path(python).expanduser().absolute()
    bundle = Path(model_dir).expanduser().resolve()
    if not executable.is_file() or not os.access(executable, os.X_OK):
        return None
    if not all((bundle / name).is_file() for name in ("config.json", "model.safetensors")):
        return None
    return DuetRuntime(executable, bundle, os.getenv("MUSICAI_DUET_PYTHONPATH", ""))


def duet_available() -> bool:
    runtime = duet_runtime()
    if runtime is None:
        return False
    try:
        probe = subprocess.run(
            [str(runtime.python), "-B", "-c",
             "from importlib.util import find_spec; import sys; "
             "sys.exit(not all(find_spec(name) for name in sys.argv[1:]))",
             *_RUNTIME_MODULES],
            cwd=runtime.model_dir, env=runtime.subprocess_env(),
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=3, check=False,
        )
        return probe.returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False
