"""Compatibility entry point. The SVG is also the source for the poster PNG."""
from pathlib import Path
import subprocess

if __name__ == "__main__":
    root = Path(__file__).resolve().parent
    subprocess.run(["node", str(root / "scripts" / "render-gba-png.js")], cwd=root, check=True)
