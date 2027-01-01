"""Run Chrome against a disposable local DB and regenerate the demo documents."""

import os, subprocess, tempfile, sys, time, urllib.request

with tempfile.TemporaryDirectory() as tmp:
    env = dict(
        os.environ,
        NEXUS_DB=tmp + "/demo.db",
        NEXUS_USERS=tmp + "/test.private",
        NEXUS_TEAM="0",
        NEXUS_HOST="",
        NEXUS_TEST_URL="http://127.0.0.1:8795/",
        NEXUS_TEST_WRITES="sandbox",
        # An intentionally missing local route exercises the model fallback.
        NEXUS_OLLAMA="http://127.0.0.1:8795/offline",
    )
    env.pop("ANTHROPIC_API_KEY", None)
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "app:app",
            "--host",
            "127.0.0.1",
            "--port",
            "8795",
            "--no-access-log",
        ],
        env=env,
    )
    try:
        for _ in range(240):
            if proc.poll() is not None:
                raise RuntimeError("test server unavailable")
            try:
                urllib.request.urlopen(
                    env["NEXUS_TEST_URL"] + "api/health", timeout=1
                ).close()
                time.sleep(0.5)
                if proc.poll() is None:
                    break
            except OSError:
                time.sleep(0.2)
        else:
            raise RuntimeError("test server timeout")
        subprocess.run([sys.executable, "tests/browser.py"], env=env, check=True)
    finally:
        proc.terminate()
        proc.wait(timeout=30)
