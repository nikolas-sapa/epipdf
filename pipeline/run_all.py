"""Full pipeline orchestration: extract all -> verify -> build dataset. One command."""
import subprocess, sys, os, time

BASE = os.path.dirname(os.path.abspath(__file__))
def run(script, label):
    t = time.time()
    print(f"\n=== {label} ===")
    r = subprocess.run([sys.executable, os.path.join(BASE, script)], capture_output=False)
    print(f"--- {label} done in {time.time()-t:.0f}s (rc={r.returncode})")
    return r.returncode

if __name__ == "__main__":
    rc = 0
    rc += run("extract.py", "extraction")
    if os.path.exists(os.path.join(BASE, "verify.py")):
        rc += run("verify.py", "verification")
    rc += run("build_data.py", "dataset build")
    print(f"\nPIPELINE COMPLETE rc={rc}")
    sys.exit(1 if rc else 0)
