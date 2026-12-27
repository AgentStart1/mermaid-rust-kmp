"""Build the optimized Wasm package with the generator's matching type dependencies."""
import argparse
import os
from pathlib import Path
import platform
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CRATE = ROOT / "mermaid-ffi"

def adapt_loaders(pkg):
    facade = (ROOT / "templates/wasm/render.js").read_text(encoding="utf-8")
    for name in ("web", "bundler", "node"):
        path = pkg / f"{name}.js"
        loader = path.read_text(encoding="utf-8")
        if name == "node":
            # BoltFFI instantiates synchronously on Node.
            loader += 'import { initialized, renderMermaidConfigured } from "./mermaid_ffi_node.js";\nlet ready = true;\n'
        else:
            init = "await init(response);"
            if loader.count(init) != 1:
                raise RuntimeError(f"Unexpected BoltFFI loader in {path.name}")
            loader = loader.replace(init, 'if (!response.ok) throw new Error("Mermaid Wasm HTTP " + response.status);\n  ' + init)
            loader += 'import { renderMermaidConfigured } from "./mermaid_ffi.js";\nlet ready = false;\n'
        path.write_text(loader + facade, encoding="utf-8")
    with (pkg / "mermaid_ffi.d.ts").open("a", encoding="utf-8") as types:
        types.write("""
export declare const initialized: Promise<void>;
export declare function renderConfigured(input: string, spaced: boolean, nodeSpacing: number,
    rankSpacing: number, dark: boolean, background: string, text: string, fill: string,
    border: string, line: string): string;
""")


def build(boltffi):
    npm = ["cmd", "/d", "/c", "npm"] if platform.system() == "Windows" else ["npm"]
    subprocess.run([*npm, "install", "--prefix", str(CRATE / "dist/wasm"), "--no-save", "--package-lock=false", "typescript@5.9.3", "@types/node@22.19.0", "@boltffi/runtime@0.32.0"], cwd=CRATE, check=True)
    environment = os.environ.copy()
    environment["PATH"] = str(CRATE / "dist/wasm/node_modules/.bin") + os.pathsep + environment.get("PATH", "")
    subprocess.run([boltffi, "pack", "wasm", "--release", "--deny-skipped"], cwd=CRATE, env=environment, check=True)
    adapt_loaders(CRATE / "dist/wasm/pkg")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--boltffi", default="boltffi")
    build(parser.parse_args().boltffi)
