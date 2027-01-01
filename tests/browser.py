import os
import time, subprocess, json, base64, tempfile, urllib.request
from pathlib import Path
from websockets.sync.client import connect

with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    p = subprocess.Popen(
        [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "--headless",
            "--disable-gpu",
            "--disable-background-networking",
            "--no-first-run",
            "--remote-debugging-port=0",
            "--user-data-dir=" + tmp,
            os.getenv("NEXUS_TEST_URL", "http://127.0.0.1:8790/"),
        ],
        stderr=subprocess.DEVNULL,
    )
    try:
        path = Path(tmp) / "DevToolsActivePort"
        for _ in range(240):
            if path.exists():
                break
            time.sleep(0.2)
        url = "http://127.0.0.1:" + path.read_text().splitlines()[0] + "/json"
        tab = next(
            x for x in json.load(urllib.request.urlopen(url)) if x["type"] == "page"
        )
        with connect(
            tab["webSocketDebuggerUrl"],
            proxy=None,
            ping_interval=None,
            max_size=30000000,
        ) as ws:

            def call(method, **params):
                ws.send(json.dumps(dict(id=1, method=method, params=params)))
                return json.loads(ws.recv(timeout=100))["result"]

            def js(script):
                return call("Runtime.evaluate", expression=script, returnByValue=True)[
                    "result"
                ].get("value")

            def size(w, h, scale=1):
                call(
                    "Emulation.setDeviceMetricsOverride",
                    width=w,
                    height=h,
                    deviceScaleFactor=scale,
                    mobile=False,
                )

            def detail(name, first, last=None, pad=0):
                time.sleep(0.9)
                clip = js(f"""(() => {{
                    const a = document.querySelector('{first}').getBoundingClientRect();
                    const b = document.querySelector('{last or first}').getBoundingClientRect();
                    return {{x:a.x-{pad}+scrollX,y:a.y-{pad}+scrollY,
                        width:a.width+2*{pad},height:b.bottom-a.y+2*{pad},scale:1}};
                }})()""")
                assert clip, name
                data = call("Page.captureScreenshot", format="png",
                            captureBeyondViewport=clip["y"]+clip["height"] > js("innerHeight"), clip=clip)["data"]
                Path(f"docs/{name}.png").write_bytes(base64.b64decode(data))

            def shot(name):
                time.sleep(1)
                Path("docs/" + name + ".png").write_bytes(
                    base64.b64decode(
                        call("Page.captureScreenshot", format="png")["data"]
                    )
                )

            size(1440, 960)
            for _ in range(180):
                if js("!!document.querySelector('.metric')"):
                    break
                time.sleep(0.2)
            print(js("document.body.innerText.slice(0,240)"), flush=True)
            assert js("!!document.querySelector('.metric')"), js("location.href")
            shot("dashboard")
            js("document.querySelector('.alert').click()")
            time.sleep(0.5)
            js("document.querySelector('.review').click()")
            time.sleep(0.5)
            assert js("document.querySelector('.drawer').innerText.includes('다쳤')")
            shot("review")
            size(1440, 960, 2)
            detail("focus-review", ".drawer h2", ".drawer .primary", 18)
            size(1440, 960)
            js("document.querySelector('.drawer button').click()")
            for i in [2, 3, 4, 5, 6, 7, 0]:
                js(f"document.querySelectorAll('aside button')[{i}].click()")
                time.sleep(0.45)
                print(js("document.querySelector('h1').innerText"))
                if i == 2:
                    js(
                        "document.querySelector('.flowGrid .row button:not(.step button)').click()"
                    )
                    time.sleep(0.5)
                    assert js("document.querySelectorAll('.step').length===2")
                    js(
                        "document.querySelectorAll('.step')[1].querySelector('button').click()"
                    )
                    time.sleep(0.3)
                    assert js(
                        "document.querySelector('.step').textContent.includes('CS 답변')"
                    )
                    js("document.querySelector('.panel .primary').click()")
                    for _ in range(60):
                        if js("document.body.innerText.includes('일괄 초안 생성')"):
                            break
                        time.sleep(0.25)
                    assert js("document.body.innerText.includes('일괄 초안 생성')")
                    shot("workflow")
                    size(1135, 1100, 2)
                    detail("focus-workflow", ".flowGrid", ".panel + .panel article", 8)
                    size(1440, 960)
                    time.sleep(0.5)
                    if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                        js("document.querySelectorAll('.panel .primary')[1].click()")
                        for _ in range(60):
                            if js(
                                "document.body.innerText.includes('중복 또는 검토 대기')"
                            ):
                                break
                            time.sleep(0.25)
                        assert js(
                            "document.body.innerText.includes('중복 또는 검토 대기')"
                        )
                if i == 3 and os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                    js("document.querySelectorAll('aside button')[2].click()")
                    time.sleep(0.5)
                    js(
                        """Array.from(document.querySelectorAll('.flowGrid button')).find(b=>b.textContent.includes('광고 문구')).click()"""
                    )
                    time.sleep(0.4)
                    js("document.querySelector('.panel .primary').click()")
                    time.sleep(0.8)
                    js("document.querySelectorAll('.panel .primary')[1].click()")
                    for _ in range(80):
                        if js(
                            "document.body.innerText.includes('중복 또는 검토 대기')"
                        ):
                            break
                        time.sleep(0.25)
                    js("document.querySelectorAll('aside button')[3].click()")
                    time.sleep(0.6)
                    js(
                        """Array.from(document.querySelectorAll('.review')).find(b=>b.textContent.includes('텀블러')&&b.textContent.includes('광고 문구')).click()"""
                    )
                    time.sleep(0.7)
                    js(
                        """(()=>{const el=document.querySelector('.drawer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,'출근길에 챙길 한 잔, 데일리 보온 텀블러 900ml.'); el.dispatchEvent(new Event('input',{bubbles:true}))})()"""
                    )
                    time.sleep(1)
                    assert js(
                        "document.querySelector('.adcheck').innerText.includes('900ml')"
                    )
                    shot("copy")
                    size(1440, 1100, 2)
                    js("document.querySelector('.drawer textarea').style.height='96px'")
                    detail("focus-copy", ".drawer h3", ".adcheck", 14)
                    js("document.querySelector('.drawer textarea').style.height=''")
                    size(1440, 960)
                    js("document.querySelector('.adcheck button').click()")
                    time.sleep(0.9)
                    assert js(
                        "document.querySelector('.adcheck').innerText.includes('통과')"
                    )
                    js("document.querySelector('.drawer button').click()")
                if i == 7:
                    time.sleep(0.5)
                    assert js("document.body.innerText.includes('IKEA Family')")
                    shot("market")
                    for w in (360, 390):
                        size(w, 844, 2)
                        time.sleep(0.8)
                        assert js("""document.documentElement.scrollWidth <= innerWidth &&
                            [...document.querySelectorAll(
                              '.phoneOffers,.offerCard,.comparePrices,.comparePrices tr,.offerRow'
                            )].every(x => x.scrollWidth <= x.clientWidth + 1) &&
                            document.querySelectorAll('.offerCard').length > 0 &&
                            document.querySelectorAll('.offerRow').length ===
                              document.querySelectorAll('.desktopOffers tbody tr').length &&
                            document.querySelectorAll('.comparePrices button').length === 3"""), w
                        if w == 360:
                            shot("mobile-market")
                            size(360, 1350, 2)
                            detail("offer0", ".offerCard:first-child")
                            detail("offer1", ".offerCard:nth-child(2)")
                            size(360, 844, 2)
                            js("document.querySelector('.comparePrices').scrollIntoView()")
                            shot("mobile-compare")
                            js("scrollTo(0,0)")
                    size(1440, 960)
                    time.sleep(0.5)
                if i == 4:
                    shot("evaluation")
                    size(930, 1260, 2)
                    detail("focus-evaluation", ".panel + .panel", pad=4)
                    size(1440, 960)
                    js("document.querySelector('.panel button').click()")
                    for j in range(14):
                        time.sleep(0.13)
                        js(
                            """(()=>{const el=document.querySelector('article select');el.value='일반';el.dispatchEvent(new Event('change',{bubbles:true}))})()"""
                        )
                        time.sleep(0.1)
                        js("document.querySelector('article button.primary').click()")
                    time.sleep(0.3)
                    assert js("document.body.innerText.includes('마지막 실험')")
                    assert js("""document.querySelector('a[download="trials.json"]') !== null""")
                    js("document.querySelectorAll('aside button')[0].click()")
                    time.sleep(0.5)
                    js("document.querySelectorAll('aside button')[4].click()")
                    time.sleep(0.5)
                    assert js("document.body.innerText.includes('누적 비교 · 1회')")
                    if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                        js("document.querySelector('.panel + .panel h2 button').click()")
                        for _ in range(80):
                            if js("document.body.innerText.includes('최근 실행 기록')"):
                                break
                            time.sleep(0.25)
                        assert js("document.body.innerText.includes('최근 실행 기록')")
                        assert js("document.querySelector('details[open] tbody').innerText.includes('10 / 10')")
            size(900, 960, 2)
            detail("focus-dashboard", ".heading", ".charts", 7)
            size(390, 844)
            shot("mobile")
            assert js("document.documentElement.scrollWidth<=390")
            print("Browser OK", flush=True)
            size(1123, 794)
            call("Page.navigate", url=Path("docs/portfolio.html").resolve().as_uri())
            for i in range(120):
                time.sleep(0.3)
                if js(
                    "document.querySelectorAll('section').length===5 && [...document.images].every(x=>x.complete&&x.naturalWidth)"
                ):
                    break
            print(
                js(
                    "[...document.querySelectorAll('section')].map(x=>x.lastElementChild.getBoundingClientRect().top-x.lastElementChild.previousElementSibling.getBoundingClientRect().bottom)"
                ),
                flush=True,
            )
            assert js("document.querySelectorAll('section').length===5")
            pdf = call("Page.printToPDF", printBackground=True, preferCSSPageSize=True)
            Path("docs/NEXUS-Portfolio.pdf").write_bytes(base64.b64decode(pdf["data"]))
    finally:
        p.terminate()
        try:
            p.wait(timeout=30)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
