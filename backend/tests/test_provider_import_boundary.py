"""Architecture guard must reject nested imports without loading models."""
from pathlib import Path
import subprocess
import sys

import pytest

GUARD = Path(__file__).resolve().parents[2] / "scripts" / "check_provider_imports.py"


@pytest.mark.parametrize("source", [
    "import torch.nn as nn",
    "def run():\n    from basic_pitch.inference import predict",
    "__import__('demucs.api')",
    "import importlib\nimportlib.import_module('transkun')",
])
def test_guard_rejects_model_import_outside_provider(tmp_path, source):
    app = tmp_path / "app"
    app.mkdir()
    (app / "service.py").write_text(source)
    result = subprocess.run([sys.executable, str(GUARD), str(app)], capture_output=True, text=True)
    assert result.returncode == 1
    assert "must be imported inside app/providers/" in result.stderr


def test_guard_accepts_provider_and_does_not_match_comments(tmp_path):
    app = tmp_path / "app"
    (app / "providers").mkdir(parents=True)
    (app / "providers" / "model.py").write_text("import torch\nfrom demucs.api import Separator")
    (app / "service.py").write_text('# import torch\nfrom app.providers.registry import ProviderRegistry')
    result = subprocess.run([sys.executable, str(GUARD), str(app)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_guard_fails_for_missing_application(tmp_path):
    result = subprocess.run([sys.executable, str(GUARD), str(tmp_path / "missing")], capture_output=True, text=True)
    assert result.returncode == 1
    assert "No application Python files" in result.stderr
