"""Smoke-test a running COMEN Trainer using Chromium and Python Playwright."""

import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"))
    page = browser.new_page(viewport={"width":1440,"height":920}, accept_downloads=True)
    errors = []
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.on("response", lambda r: errors.append(str(r.status)+" "+r.url) if r.status>=400 else None)
    base = os.environ.get("COMEN_URL", "http://127.0.0.1:3000/")
    page.goto(base)
    expect(page.locator(".notice")).to_contain_text("Медицинская экспертиза не завершена")
    expect(page.locator(".notice")).to_contain_text("2.0-beta · Экспериментальная сборка")
    def ev(code): return page.evaluate(code)
    def advance(seconds):
        page.evaluate("""seconds => {
          const {dev,patient,screen,runner,patientMonitor}=CV1.app;
          for(let n=0;n<seconds*4;n++){dev.update(.25);screen.frame(.25);runner.tick();}
          patientMonitor.render();
        }""", seconds)
    def click(act): page.locator(f'[data-act="{act}"]:visible').first.click()
    def start(id):
        page.locator('[data-view="scen"]').click()
        expect(page.locator('[data-sc="start"]')).to_have_count(7)
        page.locator(f'[data-sc="start"][data-id="{id}"]').click()
        expect(page.locator("#view-sim")).to_have_class("view is-active")
        advance(.5)
    def finish(id):
        a=ev("(()=>{const a=CV1.app.runner.active;return {i:a.i,done:a.done,passed:a.passed,score:a.score,steps:a.stepDone,mistakes:a.mistakes}})()")
        assert a["done"] and a["passed"] and all(s=="ok" for s in a["steps"]), (id,a)
        with page.expect_download() as download:
            page.locator('[data-sc="export-txt"]').click()
        file=download.value
        assert file.suggested_filename.startswith(f"COMEN_V1_{id}_") and file.suggested_filename.endswith(".txt")
        report=Path(file.path()).read_text(encoding="utf-8-sig")
        assert all(t in report for t in ("COMEN V1 2.0-beta","Медицинская экспертиза не завершена","Выполнено",f'{a["score"]}/100'))
        assert report.count("[Выполнено]")==len(a["steps"])
        print(id, a, "TXT OK",flush=True)
    failures=[]
    def test(id, fn):
        try:
            page.goto(base)
            start(id)
            fn()
            finish(id)
        except Exception as e:
            print("FAIL",id,repr(e),ev("JSON.stringify({a:CV1.app.runner.active?.i, alarms:Object.keys(CV1.app.dev.alarms), mon:CV1.app.dev.mon, lim:CV1.app.dev.lim, logs:CV1.app.dev.logs.slice(0,8)})"),flush=True)
            failures.append(id)
    def set_param(key, target):
        click("param:"+key)
        for _ in range(100):
            value=ev("CV1.app.screen.dlg.state.val")
            if value==target: break
            click("param-step:1" if value<target else "param-step:-1")
        assert ev("CV1.app.screen.dlg.state.val")==target
        click("param-ok")
        advance(.5)
    def prep():
        page.locator('[data-hard="power"]').click()
        advance(4)
        click("syscheck")
        click("chk-continue")
        advance(40)
        expect(page.locator(".overall")).to_have_text("Итог: Passed")
        click("chk-close")
        click("quick")
        click("quickgo:70")
        advance(1)
        click("limits")
        advance(.5)
        click("close")
        set_param("o2",60)
    def alarm_settings():
        click("limits")
        advance(.5)
        expect(page.locator("#scr-dialog .experimental-note")).to_contain_text("ftotal")
        before = ev("structuredClone(CV1.app.dev.lim)")
        click("autolim")
        after = ev("CV1.app.dev.lim")
        assert before != after and 35 <= after["pawHigh"] <= 60 and after["tveLow"] < after["tveHigh"]
        advance(1)
        assert not ev("CV1.app.runner.active.done"), "Auto cannot complete the manual exercise"
        while ev("CV1.app.dev.lim.pawHigh") != 40:
            direction = 1 if ev("CV1.app.dev.lim.pawHigh") < 40 else -1
            click(f"limit:pawHigh:{direction}")
        advance(1)
    def newpatient():
        click("newpatient")
        click("np:sex:f")
        click("np:h:-10")
        click("np:mode:P-A/C")
        click("np:go")
        advance(1)
        for key,value in (("dpinsp",12),("peep",5),("f",14),("o2",40)): set_param(key,value)
        click("limits")
        for _ in range(ev("CV1.app.dev.lim.pawHigh")-30): click("limit:pawHigh:-1")
        click("close")
        advance(20)
        click("tools")
        hold=page.locator('[data-hold="insp"]')
        hold.hover()
        page.mouse.down()
        advance(4)
        page.mouse.up()
        advance(2)
    def emergency(fault, state, action):
        initial=ev("CV1.app.patient.snapshot()")
        advance(22)
        assert ev("CV1.app.dev.faults."+fault)
        expect(page.locator('[data-v="state"]')).to_have_text(state)
        low=ev("CV1.app.patient.snapshot()")
        # O2 reserve can preserve saturation during the initial seconds of a fault.
        if fault in ("disc","kink"):
            assert low["va"]<initial["va"]
        else:
            assert low["fio2"]<initial["fio2"]
        if fault == "disc":
            expect(page.locator('[data-v="etco2"]')).to_have_text("—")
            expect(page.locator('[data-v="co2-signal"]')).to_have_text("Нет сигнала")
        expect(page.locator("#v-alarm")).not_to_be_empty()
        click("alarmlist")
        advance(12)
        assert ev("CV1.app.dev.faults."+fault), "Fault self-cleared"
        click("close")
        page.locator(f'[data-bed="{action}"]').click()
        expect(page.locator("#bed-feedback")).to_have_attribute("data-kind", "changed")
        advance(50)
        assert not ev("CV1.app.dev.faults."+fault)
        expect(page.locator('[data-v="state"]')).to_have_text("Вентиляция выполняется")
        restored=ev("CV1.app.patient.snapshot()")
        if fault in ("disc","kink"):
            assert restored["va"]>low["va"]
        else:
            assert restored["fio2"]>low["fio2"]
        if fault=="disc":assert restored["etco2"] is not None
    test("prep",prep)
    test("newpatient",newpatient)
    test("alarms05",alarm_settings)
    for id,fault,state,action in (("disconnect05","disc","Разъединение контура","reconnect"),("pressure05","kink","Повышенное сопротивление","unkink"),("oxygen05","o2Lost","Проблема подачи кислорода","o2")):
        test(id,lambda: emergency(fault,state,action))
    def power():
        advance(8)
        assert not ev("CV1.app.dev.ac")
        click("alarmlist")
        advance(1)
        click("close")
        page.locator('[data-bed="ac"]').click()
        advance(10)
        assert ev("CV1.app.dev.ac")
    test("power17",power)
    # New gas exchange UI: no sample before starting; compare fixed samples and capnogram.
    page.goto(base)
    page.locator('.patient-abg summary').click()
    expect(page.locator('[data-abg="sample"]')).to_be_disabled()
    page.locator('[data-hard="power"]').click()
    advance(4)
    click("quick")
    click("quickgo:70")
    advance(65)
    expect(page.locator('[data-abg="sample"]')).to_be_enabled()
    page.locator('[data-abg="sample"]').click()
    expect(page.locator('.abg-table')).to_be_visible()
    first=ev("CV1.app.patient.samples.at(-1)")
    advance(15)
    assert ev("CV1.app.patient.samples.at(-1)")==first
    page.locator('[data-abg="sample"]').click()
    expect(page.locator('.abg-table thead')).to_contain_text("Пред.")
    assert ev("CV1.app.patient.samples.length")==2
    assert ev("CV1.app.patient.capnogram.some(x=>x.co2>5)")
    page.locator('.gas-controls summary').click()
    expect(page.locator('#gas-hb')).to_be_visible()
    page.locator('#gas-hb').fill('8')
    advance(15)
    assert ev("CV1.app.patient.snapshot().hb")==8
    page.locator('#gas-reset').click()
    assert ev("CV1.app.patient.snapshot().hb")==14
    print("Virtual ABG sampling, capnogram and gas controls OK",flush=True)
    page.goto(base)
    page.locator('[data-view="ref"]').click()
    page.locator('[data-rs="params"]').click()
    expect(page.locator("#ref-body")).to_contain_text("Apnea Tinsp")
    expect(page.locator("#ref-body")).to_contain_text("Требует проверки")
    page.locator('[data-rs="beta"]').click()
    checklist = page.locator('a[href="docs/expert-checklist.md"]')
    expect(checklist).to_be_visible()
    assert page.request.get(base + checklist.get_attribute("href")).ok
    page.locator('[data-view="quiz"]').click()
    page.locator('[data-qz="start"]').last.click()
    unconfirmed = ("апноэ-вентиляц", "F-Trig", "Tapnea", "верхний предел Paw рекомендуется", "IBW 25 кг")
    for question_number in range(60):
        if page.locator('[data-qz="menu"]:visible').count():
            break
        question = page.locator(".qz-q").inner_text()
        assert not any(term.casefold() in question.casefold() for term in unconfirmed), question
        page.locator('[data-qz="opt"]').first.click()
        page.locator('[data-qz="next"]').click()
    else:
        raise AssertionError("Full quiz did not finish")
    assert question_number >= 20
    print(f"Full quiz: {question_number} questions, pending topics excluded", flush=True)

    page.goto(base)
    page.set_viewport_size({"width": 1050, "height": 580})
    fit = ev("CV1.deviceViewport().scale")
    page.locator('[data-device-view="scroll"]').click()
    assert ev("CV1.deviceViewport().scale") == 1
    page.locator('[data-device-view="fit"]').click()
    assert ev("CV1.deviceViewport().scale") == fit < 1

    start("alarms05")
    click("mode")
    click("mode-pick:APRV")
    click("mode-ok")
    expect(page.locator('[data-act="param:tlow"]')).to_be_visible()
    expect(page.locator('[data-act="param:tv"]')).to_have_count(0)
    click("mode")
    click("mode-pick:CPAP/PSV")
    click("mode-ok")
    expect(page.locator('[data-act="param:apneaTinsp"] .experimental-mark')).to_be_visible()
    click("param:apneaTinsp")
    expect(page.locator("#scr-dialog .experimental-note")).to_contain_text("Apnea I:E")
    click("close")
    print("Desktop resize and mode-specific controls OK", flush=True)

    mobile=browser.new_page(viewport={"width":390,"height":844},is_mobile=True,has_touch=True,device_scale_factor=3)
    mobile.on("pageerror",lambda e: errors.append(str(e)))
    mobile.goto(base)
    expect(mobile.locator('[data-device-view="fit"]')).to_have_attribute("aria-pressed","true")
    fit=mobile.evaluate("CV1.deviceViewport()")
    assert fit["scale"]<1 and fit["deviceWidth"]<=fit["viewport"]
    assert mobile.evaluate("document.documentElement.scrollWidth===innerWidth")
    mobile.locator('[data-device-view="scroll"]').tap()
    scroll=mobile.evaluate("CV1.deviceViewport()")
    assert scroll["scale"]==1 and scroll["scrollWidth"]>scroll["viewport"]
    mobile.locator("#device-fit").evaluate("el=>el.scrollLeft=80")
    assert mobile.evaluate("CV1.deviceViewport().scrollLeft")>0
    mobile.reload()
    expect(mobile.locator('[data-device-view="scroll"]')).to_have_attribute("aria-pressed","true")
    mobile.locator('[data-device-view="fit"]').tap()
    mobile.locator('[data-view="scen"]').tap()
    expect(mobile.locator('[data-sc="start"]')).to_have_count(7)
    mobile.locator('[data-sc="start"][data-id="alarms05"]').tap()
    expect(mobile.locator("#card-patient")).to_be_visible()
    print("Mobile 390x844, touch, fit, scroll and persistence OK",flush=True)
    assert not errors, errors
    assert not failures, failures

    # 2.0: open task sharing, launch timed check, export, reload, offline navigation.
    page.on("dialog",lambda d:d.accept())
    page.goto(base+"index.html?task=alarms05&mode=check&pass=80#scen")
    expect(page.locator(".training-assignment")).to_contain_text("порог 80")
    page.locator('[data-sc="assignment"]').click()
    expect(page.locator("#attempt-clock")).to_contain_text("Осталось")
    expect(page.locator('#card-scenario [data-sc="hint"]')).to_have_count(0)
    expect(page.locator('#card-scenario [data-sc="skip"]')).to_have_count(0)
    page.locator('#card-scenario [data-sc="abort"]').click()
    page.locator('[data-view="history"]').click()
    expect(page.locator(".attempt-table")).to_contain_text("Прервано")
    page.locator('[data-sc="select"]').first.click()
    with page.expect_download() as dl:
        page.locator('#attempt-detail [data-sc="export-json"]').click()
    import json
    rec=json.loads(Path(dl.value.path()).read_text())
    assert rec["version"]=="2.0-beta" and rec["status"]=="aborted" and rec["passScore"]==80
    page.reload()
    page.locator('[data-view="history"]').click()
    expect(page.locator(".attempt-table")).to_contain_text("Прервано")
    page.wait_for_function("navigator.serviceWorker.controller !== null", timeout=20000)
    page.context.set_offline(True)
    page.goto(base+"index.html?task=alarms05&mode=practice#scen")
    expect(page.locator(".training-assignment")).to_contain_text("Пределы тревог")
    page.context.set_offline(False)
    print("2.0 check, history, JSON, assignment and offline OK")
    page.locator('[data-view="patients"]').click()
    expect(page.locator('.clinical-card')).to_have_count(10)
    page.get_by_role('searchbox').fill('ХОБЛ')
    expect(page.locator('.clinical-card')).to_have_count(1)
    page.locator('.clinical-details summary').click()
    expect(page.locator('.clinical-details')).to_contain_text("Исходные механика и газообмен")
    page.get_by_role('searchbox').fill('')
    page.locator('[data-load-case="tube"]').click()
    expect(page.locator('#view-sim')).to_have_class('view is-active')
    expect(page.locator('.clinical-summary')).to_be_visible()
    expect(page.locator('[data-v="profile"]')).to_have_text('Окклюзия дыхательного контура')
    assert ev('CV1.app.dev.faults.kink')
    page.locator('[data-bed="unkink"]').click()
    assert not ev('CV1.app.dev.faults.kink')
    page.locator('[data-view="patients"]').click()
    page.locator('[data-load-case="ards"]').click()
    assert ev('CV1.app.dev.clinicalCase.id') == 'ards'
    page.locator('#lung-preset').select_option('normal')
    expect(page.locator('.clinical-summary')).not_to_be_visible()
    assert not errors, errors
    print("2.0 clinical library, bedside action, reset and manual profiles OK")

