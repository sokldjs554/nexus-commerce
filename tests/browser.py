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
            "--no-proxy-server",
            "--disable-features=OptimizationGuideModelDownloading,MediaRouter",
            "--disable-default-apps",
            "--disable-background-networking",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-component-update",
            "--disable-extensions",
            "--disable-sync",
            "--use-mock-keychain",
            "--disable-renderer-backgrounding",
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
                data = call(
                    "Page.captureScreenshot",
                    format="png",
                    captureBeyondViewport=clip["y"] + clip["height"]
                    > js("innerHeight"),
                    clip=clip,
                )["data"]
                Path(f"docs/{name}.png").write_bytes(base64.b64decode(data))

            def shot(name):
                time.sleep(1)
                Path("docs/" + name + ".png").write_bytes(
                    base64.b64decode(
                        call("Page.captureScreenshot", format="png")["data"]
                    )
                )

            size(1440, 960)
            for tick in range(160):
                if tick in (15, 80) and js("location.href === 'about:blank'"):
                    call(
                        "Page.navigate",
                        url=os.getenv("NEXUS_TEST_URL", "http://127.0.0.1:8790/"),
                    )
                if js("!!document.querySelector('.nxStarts')"):
                    break
                time.sleep(0.2)
            print(js("document.body.innerText.slice(0,240)"), flush=True)

            def check(expr):
                for _ in range(70):
                    if js(expr):
                        return
                    time.sleep(0.15)
                raise AssertionError((expr, js("document.body.innerText.slice(-800)")))

            def click(selector):
                check("!!document.querySelector(" + json.dumps(selector) + ")")
                js("document.querySelector(" + json.dumps(selector) + ").click()")
                time.sleep(0.25)

            check("!!document.querySelector('.nxStarts')")
            shot("conversation")
            size(360, 800)
            time.sleep(0.25)
            assert js(
                "document.documentElement.scrollWidth<=360 && document.querySelector('.nxArea').scrollWidth<=360"
            )
            shot("conversation-mobile")
            size(1440, 960)
            if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                click(".nxModes button:last-child")
                check(
                    "document.querySelector('.nxLanding h1').innerText.includes('함께')"
                )
                click(".nxModes button")
                js(
                    """(()=>{const transfer=new DataTransfer();transfer.items.add(new File(["rating,text,product,date,id,extra\\n2,배송이 늦었어요,주전자,2026-12-02,Z002,x"],"columns.csv",{type:"text/csv"}));document.querySelector(".nxRoom").dispatchEvent(new DragEvent("drop",{bubbles:true,dataTransfer:transfer}))})()"""
                )
                check("document.querySelectorAll('dialog select').length===5")
                assert js(
                    "[...document.querySelectorAll('dialog select')].map(e=>e.value).join()==='4,3,2,0,1'"
                )
                click(".nxGo")
                check(
                    "document.querySelector('.nxSource').innerText.includes('columns.csv')"
                )
                click(".nxSource")
                click(".nxDialog .nxRow:last-child")
                check(
                    "document.querySelector('.nxSource').innerText.includes('모노리빙')"
                )
            js("document.querySelector('.toast')?.click()")
            click(".nxStarts button")
            check("document.body.innerText.includes('135 / 544')")
            click(".nxTask:last-of-type")
            check("document.body.innerText.includes('28 / 132')")
            click(".nxShortcuts button")
            check("document.body.innerText.includes('45 / 132')")
            js(
                """(()=>{const field=document.querySelector('.nxNotebook>input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'R0457');field.dispatchEvent(new Event('input',{bubbles:true}))})()"""
            )
            check("document.querySelector('.nxEvidence').innerText.includes('R0457')")
            shot("conversation-evidence")
            click(".nxEvidence .nxLine button")
            check("document.body.innerText.includes('44 / 131')")
            click(".nxTabs button:last-child")
            click(".nxEvidence .nxLine button")
            check(
                "document.querySelector('.nxTurn:last-child').innerText.includes('45 / 132')"
            )
            js(
                """(()=>{const field=document.querySelector('.nxComposer textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'물류팀 요청서와 마케팅팀 보류 사유를 각각 써 줘');field.dispatchEvent(new Event('input',{bubbles:true}))})()"""
            )
            check("!document.querySelector('.nxSubmit').disabled")
            click(".nxSubmit")
            check("document.querySelectorAll('.nxDocs textarea').length===2")
            shot("conversation-docs")
            click(".nxTurn:last-child .nxActions button:last-child")
            click(".nxGo")
            click(".nxTop button[aria-label='저장한 기준']")
            click(".nxSaved button")
            click(".nxGo")
            check(
                "document.querySelector('.nxTurn:last-child').innerText.includes('저장한 기준')"
            )
            size(360, 800)
            time.sleep(0.3)
            assert js("document.querySelector('.nxArea').scrollWidth<=360")
            click(".nxNotebook .nxLine button")
            assert js("document.querySelector('.nxArea').scrollWidth<=360")
            size(1440, 960)
            if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                js("window.confirm=()=>true")
                click(".nxTop [aria-label='새 대화']")
                check("!!document.querySelector('.nxSignal')")
                click(".nxSignal")
                check(
                    "document.querySelector('.nxComposer textarea').value.includes('급증')"
                )
                click(".nxSubmit")
                check("document.querySelectorAll('.nxDocs textarea').length===2")
                check(
                    "document.querySelector('.nxAnswer').innerText.includes('20.3%p')"
                )
                click(".nxTrace summary")
                check("document.querySelector('.nxTrace').innerText.includes('17건')")
                js("document.querySelector('.toast')?.click()")
                shot("agent")
                click(".nxShortcuts button:last-child")
                click(".nxSaveChat")
                check("document.querySelector('.nxTop').innerText.includes('보관함 1')")
                call("Page.reload", ignoreCache=True)
                check("!!document.querySelector('.nxStarts')")
                click(".nxTop [aria-label='대화 보관함']")
                click(".nxResume")
                check("document.querySelectorAll('.nxDocs textarea').length===2")
                size(360, 800)
                click(".nxNotebook .nxLine button")
                assert js(
                    "document.querySelector('.nxArea').scrollWidth<=360 && document.querySelector('.nxControls').scrollWidth<=document.querySelector('.nxControls').clientWidth"
                )
                size(1440, 960)
                print("Agent and saved conversation OK", flush=True)
                js("window.confirm=()=>true")
                click(".nxTop [aria-label='새 대화']")
                click(".nxModes button")
                click(".coQuick")
                click(".coDemo")
                check("document.querySelector('.coPreview')?.innerText.includes('280')")
                click(".coConfirm")
                check("!!document.querySelector('.coAsk')")
                js(
                    """(()=>{const s=document.querySelector('.coFilters select');s.value='데일리 보온 텀블러 600ml';s.dispatchEvent(new Event('change',{bubbles:true}))})()"""
                )
                check(
                    "document.querySelector('.coChart')?.innerText.includes('10.0%') && document.querySelector('.coColumns').innerText.includes('540.0%')"
                )
                shot("performance")
                size(360, 800)
                time.sleep(0.4)
                assert js("document.documentElement.scrollWidth <= innerWidth")
                size(1440, 960)
                click(".coAsk")
                check(
                    "document.querySelector('.nxTurn .coChart')?.innerText.includes('+6.7%p') && document.querySelector('.nxTurn').innerText.includes('540.0%')"
                )
                shot("performance-chat")
                size(360, 800)
                time.sleep(0.4)
                assert js("document.querySelector('.nxArea').scrollWidth<=360")
                size(1440, 960)
                click(".nxShortcuts button")
                check(
                    "document.querySelector('.nxTurn:last-child .coChart')?.innerText.includes('최근 14일')"
                )
                check(
                    "document.querySelector('.nxTurn:last-child .coChart')?.innerText.includes('비교 보류')"
                )
                click(".nxShortcuts button:last-child")
                check(
                    "document.querySelectorAll('.nxTurn:last-child .coOffer').length===2"
                )
                print("Performance and agent OK", flush=True)
            print("Conversation OK", flush=True)
            click(".nxTools")
            click(".nxRow")
            check("!!document.querySelector('.desk')")

            shot("dashboard")
            assert js("document.querySelector('.trend').innerText.includes('21.2%')")
            assert js("document.querySelector('.trend').innerText.includes('1/105')")
            js("document.querySelector('.evidenceHead button').click()")
            time.sleep(0.2)
            js("document.querySelectorAll('.issueFilters button')[2].click()")
            time.sleep(0.2)
            assert js("document.querySelectorAll('.issueList button').length===1")
            js("document.querySelector('.evidenceLabel button').click()")
            time.sleep(0.35)
            assert js("document.querySelectorAll('.review').length===28")
            js("document.querySelector('aside button').click()")
            time.sleep(0.35)
            assert js(
                "document.querySelector('.evidenceHead button').getAttribute('aria-pressed')==='true'"
            )
            js("document.querySelector('.evidenceHead button').click()")
            time.sleep(0.2)
            js("document.querySelector('.signal').click()")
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
                print(js("document.querySelector('main h1').innerText"))
                if i == 7:
                    click(".coWatch summary")
                    check("document.querySelectorAll('.coWatch input').length===2")
                    click(".coWatch .row button:nth-child(2)")
                    check("document.querySelectorAll('.coWatch input').length===3")
                    click(".coWatch summary")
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
                        assert js(
                            """document.documentElement.scrollWidth <= innerWidth &&
                            [...document.querySelectorAll(
                              '.phoneOffers,.offerCard,.comparePrices,.comparePrices tr,.offerRow'
                            )].every(x => x.scrollWidth <= x.clientWidth + 1) &&
                            document.querySelectorAll('.offerCard').length > 0 &&
                            document.querySelectorAll('.offerRow').length ===
                              document.querySelectorAll('.desktopOffers tbody tr').length &&
                            document.querySelectorAll('.comparePrices button').length === 3"""
                        ), w
                        if w == 360:
                            shot("mobile-market")
                            size(360, 1350, 2)
                            detail("offer0", ".offerCard:first-child")
                            detail("offer1", ".offerCard:nth-child(2)")
                            size(360, 844, 2)
                            js(
                                "document.querySelector('.comparePrices').scrollIntoView()"
                            )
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
                    assert js(
                        """document.querySelector('a[download="trials.json"]') !== null"""
                    )
                    js("document.querySelectorAll('aside button')[0].click()")
                    time.sleep(0.5)
                    js("document.querySelectorAll('aside button')[4].click()")
                    time.sleep(0.5)
                    assert js("document.body.innerText.includes('누적 비교 · 1회')")
                    if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                        js(
                            "document.querySelector('.panel + .panel h2 button').click()"
                        )
                        for _ in range(80):
                            if js("document.body.innerText.includes('최근 실행 기록')"):
                                break
                            time.sleep(0.25)
                        assert js("document.body.innerText.includes('최근 실행 기록')")
                        assert js(
                            "document.querySelector('details[open] tbody').innerText.includes('10 / 10')"
                        )
            size(940, 952, 2)
            detail("focus-dashboard", ".desk", pad=1)
            for w in (1024, 800, 390, 360):
                size(w, 820)
                time.sleep(0.4)
                assert js("document.documentElement.scrollWidth <= innerWidth"), w
                if w <= 390:
                    js("document.querySelector('.issueList button').click()")
                    time.sleep(0.3)
                    assert js(
                        "document.querySelector('.evidence').clientWidth > 0 && document.documentElement.scrollWidth <= innerWidth"
                    )
                    if w == 390:
                        shot("mobile-issue")
                    js("document.querySelector('.backToList').click()")
                    time.sleep(0.3)
            size(1440, 960)
            time.sleep(0.5)
            if os.getenv("NEXUS_TEST_WRITES") == "sandbox":
                assert js(
                    "document.querySelector('.deskActions').innerText.includes('개선 요청 열기')"
                )
                js("document.querySelector('.deskActions .primary').click()")
                time.sleep(0.4)
                assert js(
                    "document.querySelector('.drawer').innerText.includes('개선 요청')"
                )
                js("document.querySelector('.drawer button').click()")
                time.sleep(0.2)
                js("document.querySelectorAll('.issueList button')[1].click()")
                time.sleep(0.3)
                js("document.querySelector('.deskActions .primary').click()")
                for _ in range(40):
                    if js("!!document.querySelector('.drawer textarea')"):
                        break
                    time.sleep(0.2)
                assert js(
                    "document.querySelector('.drawer textarea').value.includes('배송 지연')"
                )
                js("document.querySelector('aside button').click()")
                time.sleep(0.5)
            size(390, 844)
            shot("mobile")
            assert js("document.documentElement.scrollWidth<=390")
            print("Browser OK", flush=True)
            size(1123, 794)
            call("Page.navigate", url=Path("docs/portfolio.html").resolve().as_uri())
            for i in range(120):
                time.sleep(0.3)
                if js(
                    "document.querySelectorAll('section').length===7 && [...document.images].every(x=>x.complete&&x.naturalWidth)"
                ):
                    break
            print(
                js(
                    "[...document.querySelectorAll('section')].map(x=>x.lastElementChild.getBoundingClientRect().top-x.lastElementChild.previousElementSibling.getBoundingClientRect().bottom)"
                ),
                flush=True,
            )
            assert js("document.querySelectorAll('section').length===7")
            pdf = call("Page.printToPDF", printBackground=True, preferCSSPageSize=True)
            Path("docs/NEXUS-Portfolio.pdf").write_bytes(base64.b64decode(pdf["data"]))
    finally:
        p.terminate()
        try:
            p.wait(timeout=30)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()
