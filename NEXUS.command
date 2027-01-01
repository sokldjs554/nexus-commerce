#!/bin/zsh
set -e
cd "${0:A:h}"
if [[ ! -x .venv/bin/python ]]; then
 python3 -m venv .venv
 .venv/bin/python -m pip install -r requirements.txt
fi
if [[ "$1" != "--headless" ]]; then
 .venv/bin/python -c 'import time,webbrowser,urllib.request
for i in range(100):
    try:
        urllib.request.urlopen("http://127.0.0.1:8790/api/health",timeout=1).close()
        webbrowser.open("http://127.0.0.1:8790")
        break
    except OSError: time.sleep(.25)' &
fi
exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8790 --no-access-log
