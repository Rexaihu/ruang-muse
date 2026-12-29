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
    const goto = page=>p.evaluate(name=>go(name),page);
    const action = name=>p.locator('[data-act="'+name+'"]').first().click();
    await p.evaluate(()=>{
      state.accounts=Array.from({length:5},(_,i)=>({id:i+1,key:crypto.randomUUID(),name:"Profil "+(i+1),pic:1,active:true}));
      state.next=6;
      for (const a of state.accounts) {
        hubEvent({kind:"snapshot",key:a.key,data:{state:"",pending:[]}});
        activityAction("keep",a.id);
      }
      updateAction("confirmSleep");
    });
    assert.equal(await p.evaluate(()=>sent.at(-1).accounts.length),1);
    await p.reload();
    await p.evaluate(()=>startKeptRooms());
    assert.equal(await p.evaluate(()=>sent.at(-1).accounts.length),4);
    for (let [hour,phase] of [[4,"malam"],[5,"pagi"],[9,"pagi"],[10,"siang"],[15,"sore"],[18,"malam"]]){
      await p.evaluate(h=>paintSky(new Date(2026,1,1,h)),hour);
      await p.waitForSelector("#sky[data-scene=\"0\"]");
      assert.equal(await p.locator(".hero").getAttribute("data-period"),phase);
      assert.equal(await p.evaluate(()=>landscape.naturalWidth),1254);
      if(process.env.CAPTURE) await p.locator(".hero").screenshot({path:"scratch/"+phase+".png"});
    }
    await goto("stock");
    await action("newStock");
    await p.fill("#stockForm [name=name]","<Uji>");
    await p.fill("#stockForm [name=folder]","Sosial");
    await p.fill("#stockForm textarea","Coba tulis");
    await p.click("#stockForm button.primary");
    await p.reload();
    await goto("stock");
    await p.fill("#librarySearch","lain");
    assert.equal(await p.locator("[data-entry]:visible").count(),0);
    await p.fill("#librarySearch","tulis");
    assert.equal(await p.locator("[data-entry]:visible").count(),1);
    await action("exportCollection");
    await action("writeCollection");
    const raw=await p.evaluate(()=>sent.at(-1).body);
    assert.ok(!raw.includes("Profil"));
    await p.evaluate(raw=>{
      previewCollection("stock",raw);
      const data=JSON.parse(raw);
      data.items.push({name:"Baru",folder:"Iklan",text:"Pesan baru"});
      previewCollection("stock",JSON.stringify(data));
    },raw);
    await action("commitImport");
    assert.equal(await p.locator("[data-entry]").count(),2);
    await p.selectOption("#stockFolder","Iklan");
    await p.locator('[data-act="useStock"]:visible').click();
    assert.equal(await p.inputValue("#broadcastText"),"Pesan baru");
    assert.equal(await p.locator('#broadcast input:checked').count(),0);
    await goto("skills");
    await p.fill("#librarySearch","penulis");
    assert.equal(await p.locator("[data-entry]:visible").count(),1);
    assert.ok(await p.evaluate(()=>duplicateEntry(state.skills,{...state.skills[0]})));
    assert.equal(await p.evaluate(()=>duplicateEntry(state.skills,{
      ...state.skills[0], text:state.skills[0].text.toUpperCase()
    })),false);
    await p.evaluate(()=>{
      const a=state.accounts[0];
      a.active=true;
      const sample=data=>hubEvent({kind:"snapshot",key:a.key,data});
      sample({state:"done",run:"r1",startedAt:Date.now()-12000});
      sample({state:"done",run:"r1",startedAt:Date.now()-12000});
      sample({state:"failed",run:"r2",startedAt:Date.now()-4000});
      sample({state:"waiting",pending:["abc"],requests:[{ticket:crypto.randomUUID(),text:"Izin rahasia"}]});
    });
    await goto("stats");
    assert.match(await p.innerText("#content"),/1 selesai · 1 gagal · rata-rata 8 dtk/);
    await goto("approval");
    await action("reviewPermission");
    assert.equal(await p.evaluate(()=>sent.some(c=>c.mode==="decide")),false);
    await action("denyOne");
    assert.equal(await p.evaluate(()=>sent.at(-1).allow),false);
    await p.evaluate(()=>hubEvent({kind:"decision",key:state.accounts[0].key,clicked:true,allow:false}));
    await p.reload();
    await goto("approval");
    assert.match(await p.innerText("#content"),/Izin ditolak/);
    assert.equal(await p.evaluate(()=>localStorage.work.includes("Izin rahasia")),false);
    await goto("stats");
    assert.match(await p.innerText("#content"),/1 selesai · 1 gagal · rata-rata 8 dtk/);
    for (const name of ["home","stock","approval","skills","stats"]){
      await goto(name);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
      if(process.env.CAPTURE) await p.screenshot({path:"scratch/"+name+".png"});
    }
    console.log("PASS 1.3.4 Alpine Lake, keep, collections, review, stats, reload and layout");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
