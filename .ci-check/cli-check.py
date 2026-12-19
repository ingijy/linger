"""Exercise two real daemon binaries against a deterministic local planner fixture."""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

FAKE_KIT = r"""
import json
import sys
from pathlib import Path

here = Path(__file__).parent
work = here.parent
args = sys.argv[1:]
scenario = (work / "case").read_text()
pinned = "--quant" in args
if args[:2] == ["library", "status"]:
    sys.exit(2)  # Pre-library-status release.
if args[:2] != ["stack", "plan"] or "--offline" not in args:
    sys.exit(3)
with (work / "attempts").open("a") as fp:
    print("pinned" if pinned else "first", file=fp)
out = Path(args[args.index("--out") + 1])
if scenario == "refused":
    print(json.dumps({"code":"DISK_INSUFFICIENT"}))
    sys.exit(2)
if scenario == "empty-first" or (scenario == "empty-retry" and pinned):
    sys.exit(0)
if scenario == "malformed":
    out.write_text("{")
    sys.exit(0)
name = "other-model" if scenario == "substitute" else "qwen3-4b"
quant = "Q4_K_M" if pinned or scenario == "match" else "Q8_0"
if scenario == "substitute-quant":
    quant = "Q8_0"
out.write_text(json.dumps({"llm":{"model":{"id":name,"quant":quant}},"budget":{"download_bytes":1024}}))
if scenario == "kit-offline" and not pinned:
    # The next invocation cannot start if the temporary kit went away.
    here.rename(work / "offline-kit")
"""

def check(binary, scenario):
    with TemporaryDirectory(prefix="localmodels-") as private:
        work = Path(private).resolve()
        for folder in ("kit", "state", "models", "home"):
            (work / folder).mkdir()
        (work / "case").write_text(scenario)
        (work / "kit/localmodels.py").write_text(FAKE_KIT)
        cmd = [binary, "localmodels", "setup-check", "qwen3-4b:Q4_K_M",
               "--json", "--state-dir", work/"state", "--base-dir", work/"models",
               "--module-dir", work/"kit", "--python", sys.executable]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=30, cwd=work,
                                env={"HOME":str(work/"home"), "PATH":os.environ["PATH"]})
        doc = json.loads(result.stdout)
        attempts = (work / "attempts").read_text().splitlines()
        assert attempts == (["first"] if scenario in ("kit-offline","empty-first","malformed","match","substitute")
                            else ["first","pinned"]), (scenario, attempts, doc, result.returncode)
        assert doc["schema"] == "linger.localmodels-setup-check/v1"
        assert doc["library"] == "qwen3-4b:Q4_K_M"
        return (result.returncode, doc["ok"], doc["fits"], doc.get("code",""), doc.get("error",{}).get("code",""))

for kind in ("kit-offline","empty-first","empty-retry","malformed","match","retry-match","substitute","substitute-quant","refused"):
    before, after = (check(str(Path(binary).resolve()),kind) for binary in sys.argv[1:])
    print(f"{kind:19} before={before} after={after}", flush=True)
    if kind == "kit-offline":
        assert before == (0, True, False, "TOOL_FAILED", "")
        assert after == (1, False, False, before[3], before[3])
    elif kind in ("empty-first","empty-retry","malformed"):
        assert before == (0, True, False, "MODEL_SUBSTITUTED", "")
        assert after == (0, True, False, "PLAN_FAILED", "")
    else:
        assert before == after
        if kind in ("match","retry-match"):
            assert after == (0,True,True,"","")
        else:
            assert after == (0,True,False,"DISK_INSUFFICIENT" if kind == "refused" else "MODEL_SUBSTITUTED","")
print("All 9 CLI comparisons passed.")
