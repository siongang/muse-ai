"""Check the provider-only ML import boundary without importing application code."""
from __future__ import annotations

import ast
from pathlib import Path
import sys

MODEL_MODULES = frozenset({
    "basic_pitch", "beat_this", "demucs", "duet", "keras", "madmom", "onnxruntime",
    "piano_transcription_inference", "tensorflow", "tensorflow_hub", "torch",
    "torchaudio", "transformers", "transkun",
})


def violations(app_root: Path) -> list[str]:
    findings = []
    providers = app_root / "providers"
    for path in sorted(app_root.rglob("*.py")):
        if path.is_relative_to(providers):
            continue
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        except (SyntaxError, UnicodeError) as error:
            findings.append(f"{path}: cannot parse: {error}")
            continue
        for node in ast.walk(tree):
            modules: list[str] = []
            if isinstance(node, ast.Import):
                modules = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                modules = [node.module]
            elif isinstance(node, ast.Call) and node.args:
                # Catch common literal dynamic imports as well as normal imports.
                func = node.func
                is_import = (
                    isinstance(func, ast.Name) and func.id in {"__import__", "import_module"}
                    or isinstance(func, ast.Attribute) and func.attr == "import_module"
                )
                if is_import and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                    modules = [node.args[0].value]
            for module in modules:
                if module.split(".")[0] in MODEL_MODULES:
                    findings.append(f"{path}:{node.lineno}: {module} must be imported inside app/providers/")
    return findings


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "backend" / "app"
    if not root.is_dir() or not any(root.rglob("*.py")):
        print(f"No application Python files at {root}", file=sys.stderr)
        return 1
    findings = violations(root)
    if findings:
        print("\n".join(findings), file=sys.stderr)
        return 1
    print("Provider import boundary passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
