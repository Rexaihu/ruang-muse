// Jalankan dari direktori proyek dengan Node.js, Playwright dan Chromium.
// Seluruh permintaan dicegat. Data dan penghubung Android disimulasikan.
// Kode keluar 1 menandai perilaku yang masih perlu diperbaiki.
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const assets = path.resolve(process.argv[2] || path.join(__dirname,".."), "app/src/main/assets");
if (!fs.existsSync(path.join(assets, "index.html"))) throw Error("Direktori proyek tidak ditemukan");
(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM || "/usr/bin/chromium"});
  try {
    const ctx = await browser.newContext({ offline: true, serviceWorkers: "block" });
    const base = "https://appassets.androidplatform.net";
    await ctx.route("**/*", route => {
      const u = new URL(route.request().url());
      if (u.origin === base && /^\/(assets\/)?[\w-]+\.(html|js|css|svg|webp|woff2)$/.test(u.pathname))
        return route.fulfill({ path: path.join(assets,u.pathname) });
      return route.abort();
    });
    const p = await ctx.newPage();
    p.on("pageerror", error => {console.error(error); process.exitCode = 2;});
    await p.addInitScript(() => {
      window.Ruang = {
        supported: () => true, notificationsAllowed: () => false, completionAllowed: () => false,
        screenshotsAllowed: () => false, autoSession: () => false, setAutoSession: () => {},
        read: () => localStorage.config || "null",
        save: v => {localStorage.config = v; return true;},
        replaceConfig: value => {
          if (window.rejectReplace) return false;
          localStorage.config = value;
          localStorage.removeItem("work");
          return true;
        },
        readActivity: () => localStorage.work || "null",
        writeActivity: v => {localStorage.work = v; return true;},
        history: () => "[]", command: v => (window.sent??=[]).push(JSON.parse(v))
      };
    });
    await p.goto(base + "/index.html");
    const assert = require("node:assert/strict");
    p.setDefaultTimeout(3000);
    await p.setViewportSize({width:360,height:800});
    await p.emulateMedia({reducedMotion:"reduce"});
    // All UI interactions use the bundled offline dashboard.
    const errors=[];
    p.on("pageerror", e=>errors.push(e.message));
    await p.waitForSelector("#sky[data-scene]");
    const open=async()=>{
      await p.evaluate(()=>go("settings"));
      await p.click('[data-id="appearance"]');
    };
    const capture=async(name,selector)=>{
      if(process.env.CAPTURE) await p.evaluate(()=>{window.scrollTo(0,0);document.activeElement.blur();});
      if(process.env.CAPTURE)
        await p.locator(selector).screenshot({path:"build/"+name+".png"});
    };
    assert.deepEqual(await p.evaluate(()=>state.look),{
      scene:0,motion:"balanced",color:"#7047EB",system:false,match:false,minute:null
    });
    await p.evaluate(()=>{state.name="YONS";render();});
    await open();
    await p.check("#matchHero");
    for(let s=0;s<5;s++){
      await p.selectOption("#scene",String(s));
      for(const m of [356,720,1035,1260]){
        await p.fill("#timeSlide",String(m));
        assert.equal(await p.locator("#sky").getAttribute("data-scene"),String(s));
        assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyValue("--accent")===scenes[lookDraft.scene][1]),true);
        await capture("hero-"+s+"-"+m,".hero");
      }
    }
    await capture("settings-136","body");
    await p.fill("#hexColor","#HHHHHH");
    assert.equal(await p.isDisabled("#saveLook"),true);
    await p.fill("#hexColor","#FFFF00");
    assert.equal(await p.evaluate(()=>getComputedStyle($("#applyLook")).color),"rgb(0, 0, 0)");
    await p.selectOption("#motion","full");
    await p.selectOption("#displayMode","dark");
    await p.uncheck("#liveClock");
    await p.click("#saveLook");
    await p.reload();
    await p.waitForSelector("#sky[data-scene]");
    assert.deepEqual(await p.evaluate(()=>[state.look,state.dark,state.autoApprove]),[
      {scene:4,motion:"full",color:"#FFFF00",system:false,match:false,minute:1260},true,false
    ]);
    await capture("dark-136","#content");
    await p.emulateMedia({reducedMotion:"no-preference"});
    await p.waitForSelector(".fog");
    await p.evaluate(()=>skyActive(false));
    assert.equal(await p.evaluate(()=>getComputedStyle($(".fog")).animationPlayState),"paused");
    await p.evaluate(()=>skyActive(true));
    assert.equal(await p.evaluate(()=>getComputedStyle($(".fog")).animationPlayState),"running");
    await open();
    await p.click("#resetLook");
    await p.click('#personal [data-id="settings"]');
    assert.equal(await p.evaluate(()=>state.look.color),"#FFFF00");
    await open();
    await p.click("#resetLook");
    await p.selectOption("#displayMode","system");
    await p.selectOption("#motion","eco");
    await p.click("#applyLook");
    await p.emulateMedia({colorScheme:"dark"});
    await p.waitForSelector("html.dark");
    assert.equal(await p.locator(".skyFx i").count(),0);
    await p.emulateMedia({colorScheme:"light"});
    await p.waitForSelector("html:not(.dark)");
    await p.evaluate(()=>paintSky(new Date(2026,11,29,5,56)));
    await capture("home-136","body");
    for(const width of [320,360,412,720,1120]){
      await p.setViewportSize({width,height:740});
      await open();
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,"width "+width);
      await p.click("#applyLook");
    }
    assert.equal(await p.evaluate(()=>state.look.minute),null);
    await p.setViewportSize({width:360,height:480});
    await p.evaluate(()=>{state.look.motion="balanced";state.look.minute=1260;render();});
    await p.waitForSelector(".spark");
    await p.evaluate(()=>{content.style.minHeight="1800px";window.scrollTo(0,1100);});
    await p.waitForSelector(".skyPaused",{state:"attached"});
    await p.evaluate(()=>window.scrollTo(0,0));
    await p.waitForSelector(".hero:not(.skyPaused)");
    await open();
    await p.fill("#hexColor","#AABBCC");
    await p.evaluate(()=>Ruang.save=()=>false);
    await p.click("#applyLook");
    assert.equal(await p.evaluate(()=>state.look.color),"#7047EB");
    assert.equal(await p.evaluate(()=>page),"appearance");
    assert.deepEqual(errors,[]);
    console.log("PASS Hero 5 scenes x 4 times, local settings, custom contrast, reset/cancel, dark/system, pause, reduced motion, layout");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
