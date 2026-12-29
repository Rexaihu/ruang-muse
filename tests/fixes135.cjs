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
    await p.setViewportSize({width:320,height:720});
    const results=await p.evaluate(async()=>{
      const out=[];
      const note=(id,issue,data)=>out.push({id,issue,data});
      const check=(test,msg)=>{if(!test)throw new Error(msg);};
      const accounts=state.accounts=[1,2].map(id=>({id,name:"Studio",key:crypto.randomUUID(),email:"",pic:1,active:true}));
      const [a,b]=accounts;
      state.next=3;
      const snap=(x,data)=>hubEvent({kind:"snapshot",key:x.key,data});
      const ask=(x,text)=>snap(x,{state:"waiting",pending:["id"],requests:[{ticket:crypto.randomUUID(),text}]});
      const click=selector=>document.querySelector(selector).click();
      const close=async()=>{dialog.close(); await new Promise(r=>setTimeout(r,60));};
      const sleepList=()=>{
        const n=sent.length;
        updateAction("confirmSleep");
        return sent.slice(n).filter(s=>s.mode==="sleepAll").flatMap(s=>s.accounts.map(x=>accounts.find(a=>a.key===x.key).id));
      };
      ask(a,"Permintaan satu"); snap(b,{state:"working",run:"dua"});
      const sebelum=sleepList();
      updateAction("confirmWipe");
      const setelah=sleepList();
      note("A1",!!sebelum.length||!!setelah.length||pendingCount()!==1,{sebelum,setelah,izin:pendingCount(),aktif:liveTasks.size});
      snap(b,{state:"working",run:"dua"});
      ask(a,"Permintaan satu");
      const praJeda=sleepList();
      hubEvent({kind:"suspended"});
      const sebelumStatusBaru=sleepList();
      note("A2",!!praJeda.length || !!sebelumStatusBaru.length,{praJeda,sebelumStatusBaru});
      snap(a,{state:"",pending:[]});
      check(sleepList().join()==="1","Only the freshly checked idle profile may sleep");
      ask(a,"Izin identik");ask(b,"Izin identik");go("approval");
      check(document.documentElement.scrollWidth<=innerWidth, "Approval layout overflows");
      check(document.querySelector(".room-link").innerText.includes("Profil #1"),"Missing profile number");
      const screens=[];
      for(const x of accounts){
        click('[data-act=reviewPermission][data-id="'+x.id+'-0"]');
        check(dialog.innerText.includes("Profil #"+x.id),"Wrong profile number");
        check(!dialog.innerText.includes("Setujui sekali"),"Unsupported permission duration");
        screens.push(dialog.innerText);
        await close();
      }
      note("A3",screens[0]===screens[1],{sama:screens[0]===screens[1],teks:screens[0]});
      click("[data-act=reviewPermission]");
      const oldConfirm = dialog.querySelector("[data-act=allowOne]");
      ask(a,"Permintaan terbaru");
      check(!dialog.open,"Stale permission review stayed open");
      oldConfirm.click();
      check(!sent.some(c=>c.mode==="decide"),"Stale decision sent");
      await close();
      const daftar=document.querySelector(".permission-detail p").innerText;
      click("[data-act=reviewPermission]");
      const tinjauan=dialog.querySelector(".review").innerText;
      note("A4",daftar!==tinjauan||daftar!=="Permintaan terbaru",{daftar,tinjauan,perintah:sent.filter(c=>c.mode==="decide").length});
      await close();
      go("approval");
      hubEvent({kind:"paused",key:a.key});
      const sisa=document.querySelectorAll(".permission-detail").length;
      note("A5",sisa!==pendingCount(),{sisa,menunggu:pendingCount()});
      go("home");
      const first=Date.now()-20000, start=first-5000;
      const done={state:"done",run:"unik",startedAt:start};
      const realNow=Date.now;
      Date.now=()=>first;
      snap(a,done);
      const t1=work.last[a.key].elapsed;
      snap(a,{...done,state:"waiting",pending:["lain"]});
      Date.now=()=>first+20000;
      snap(a,done);
      Date.now=realNow;
      const t2=work.last[a.key].elapsed;
      go("stats");
      const label=document.querySelector(".chart").innerText.split("\n").find(l=>l.includes("Hari ini"));
      note("A6",t1!==5000 || t2!==t1 || !label?.includes("5 dtk"),{t1,t2,label});
      go("stock");
      state.stock=[{name:"Satu",text:"Kata satu",folder:""},{name:"Dua",text:"Kata dua",folder:"Umum"}];
      render();
      const semua=document.querySelectorAll("[data-entry]").length;
      const sel=document.querySelector("#stockFolder");
      sel.value="Umum";sel.dispatchEvent(new Event("change",{bubbles:true}));
      const terlihat=document.querySelectorAll("[data-entry]:not([hidden])").length;
      note("A7",terlihat!==2 || semua!==2,{semua,terlihat,folder:[...document.querySelectorAll("[data-entry] small")].map(e=>e.textContent)});
      state.skills=[{name:"Brand",text:"Cetak ABC"},{name:"Produk",text:"Cetak abc"}];
      go("skills");libraryAction("writeCollection","skills");
      const raw=sent.at(-1).body;
      state.skills=[];render();
      previewCollection("skills",raw);
      click('[data-act=commitImport]');
      note("A8",state.skills.length!==2,{diekspor:JSON.parse(raw).items.length,dipulihkan:state.skills.length});
      const formatted="  A\n  B  ";
      const items = [{name:"Cetak",text:formatted},{name:"Cetak",text:"A B"},
        {name:"Cetak",text:formatted},{name:"Lain",text:formatted}];
      previewCollection("skills",JSON.stringify({schema:"ruang-muse-1",kind:"skills",items}));
      click('[data-act=commitImport]');
      check(state.skills.length===5,"Only exact duplicates should be skipped");
      check(state.skills[2].text===formatted && JSON.parse(localStorage.config).skills[2].text===formatted,
        "Skill formatting changed");
      check(buildExportPayloadWithStats(state).payload.skills[2].text===formatted,"Backup trimmed Skill");
      go("stock");editStock(-1);
      dialog.querySelector("textarea").value="Draf belum disimpan";
      hubEvent({kind:"wakeResult",failed:[a.key],total:2});
      note("A9",dialog.querySelector("textarea")?.value!=="Draf belum disimpan",{dialog:dialog.querySelector("h2").textContent});
      await close();
      return out;
    });
    const assert=require("node:assert/strict");
    assert.equal(results.length,9);
    assert.deepEqual(results.filter(r=>r.issue),[]);
    await p.evaluate(()=>{
      state.accounts=Array.from({length:4},(_,i)=>({id:i+1,key:crypto.randomUUID(),name:"P"+i,keep:true,active:false,pic:1}));
      state.next=5;
      save();
    });
    await p.reload();
    const resumed=await p.evaluate(()=>{
      startKeptRooms();
      const original=sent.at(-1).accounts.length;
      const [a,b,c,d]=state.accounts;
      hubEvent({kind:"session",key:a.key});
      refreshSessions([a.key]);
      hubEvent({kind:"keptResult",key:b.key,ok:false});
      refreshSessions([]); // explicit manual sleep
      hubEvent({kind:"suspended"});
      startKeptRooms();
      return [original,sent.at(-1).mode,sent.at(-1).accounts.map(x=>x.name)];
    });
    assert.deepEqual(resumed,[4,"wakeKept",["P2","P3"]]);
    console.log("PASS 1.3.5 A1-A9, stale review, idle after resume, collection fidelity, startup interrupted");
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=2;});
