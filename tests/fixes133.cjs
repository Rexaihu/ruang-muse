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
        history: () => "[]", command: () => {}
      };
    });
    await p.goto(base + "/index.html");
    const checks = [];
    const check = (name, pass, data) => checks.push({name, pass, data});
    const merge = await p.evaluate(() => {
      const person = (id, pic) => ({id, pic, backupId:crypto.randomUUID(), name:"Tim", email:"", photo:""});
      const payload = buildExportPayload({...state, accounts:[person(1,1), person(2,2)],
        watched:[1,2], skills:[{name:"Contoh",text:"Contoh instruksi",from:1,links:[2]}]});
      const plan = applyBackupPlan({...state, skills:[],accounts:[], watched:[]},payload,"merge");
      if (!plan.ok) throw Error(plan.error);
      const s = plan.nextState.skills[0];
      const repeated = applyBackupPlan(plan.nextState,payload,"merge");
      const invalid = structuredClone(payload);
      invalid.accounts[1].backupId = invalid.accounts[0].backupId;
      return {profiles:plan.nextState.accounts.length, watched:plan.nextState.watched, source:s.from, links:s.links,
        repeated:repeated.nextState.accounts.length, duplicateRejected:!validateBackupPayloadJS(invalid).ok};
    });
    check("Gabung mempertahankan dua profil berbeda dan tujuan Skill",merge.profiles===2 && merge.watched.length===2 && merge.links.length===1 && !merge.links.includes(merge.source) && merge.repeated===2 && merge.duplicateRejected, merge);
    const snippets = await p.evaluate(() => {
      const a = {id:1,key:crypto.randomUUID(),active:true,name:"Lama",email:"",pic:1,time:Date.now()};
      Object.assign(state,{accounts:[a],next:2,snippets:false}); save();
      const capture = status => hubEvent({kind:"snapshot",key:a.key,data:{run:"contoh-1",task:"Catatan lama",state:status}});
      const present = () => Ruang.readActivity().includes("Catatan lama");
      capture("working");
      const off = present();
      go("settings"); document.querySelector('[data-act="snippets"]').click();
      capture("done");
      const after = present();
      document.querySelector('[data-act="snippets"]').click();
      const scrubbed = !present();
      document.querySelector('[data-act="snippets"]').click();
      capture("done");
      return {off,after,scrubbed,reappears:present()};
    });
    check("Tugas yang dimulai saat cuplikan mati tetap privat",!snippets.off && !snippets.after && snippets.scrubbed && !snippets.reappears,snippets);
    const email = await p.evaluate(() => {
      edit();
      const f = document.querySelector("form#edit");
      f.elements.name.value = "Cabang";
      f.elements.email.value = "tim@kantor";
      const allowed = f.checkValidity();
      if (allowed) f.requestSubmit();
      const saved = JSON.parse(Ruang.read()).accounts.some(a=>a.name==="Cabang");
      const validation = validateBackupPayloadJS(buildExportPayload(state));
      return {allowed,saved,exportValid:validation.ok,reason:validation.error};
    });
    check("Semua label email tersimpan dapat dicadangkan",!email.saved || email.exportValid,email);
    await p.evaluate(() => {
      state.accounts = state.accounts.filter(a => a.name !== "Cabang");
      save();
    });
    await p.reload();
    const legacyEmail = await p.evaluate(() => {
      account(1).email = "lama@kantor";
      showExportDialog();
      const editButton = dialog.querySelector('[data-act="edit"]');
      const target = editButton?.dataset.id;
      editButton?.click();
      const form = dialog.querySelector("form#edit");
      if (!form) return false;
      form.elements.email.value = "";
      form.requestSubmit();
      return target==="1" && !account(1).email && !dialog.open;
    });
    check("Label lama yang tidak valid diarahkan ke formulir profil yang benar",legacyEmail,legacyEmail);
    const secret = await p.evaluate(async () => {
      go("settings"); showExportDialog();
      const f = document.querySelector("#backupExportForm");
      f.elements.password.value = f.elements.confirm.value = "contoh-sintetis";
      f.requestSubmit();
      await new Promise(resolve=>setTimeout(resolve,100));
      return {closed:!dialog.open,filled:[...dialog.querySelectorAll('input[type=password]')].filter(x=>x.value).length};
    });
    check("Form kata sandi kosong setelah ekspor diajukan",secret.closed && secret.filled===0,secret);
    const files = await p.evaluate(() => {
      go("broadcast");
      hubEvent({kind:"reading",requestId:"A"});
      hubEvent({kind:"files",requestId:"A",token:"pilihan1",names:["lama.txt"]});
      hubEvent({kind:"reading",requestId:"B"});
      const remove = document.querySelector('[data-act="unattach"]');
      if (!remove || remove.disabled) return {action:false};
      remove.click();
      const cleared = draft.files.length===0 && !draft.token;
      hubEvent({kind:"files",requestId:"B",token:"pilihan2",names:["baru.txt"]});
      return {action:true,cleared,remaining:draft.files,selected:!!draft.token};
    });
    check("Lepas saat membaca pengganti tidak memasang lampiran kembali",
      files.action && files.cleared && !files.remaining.length && !files.selected, files);
    const later = await p.evaluate(() => {
      hubEvent({kind:"reading",requestId:"C"});
      hubEvent({kind:"files",requestId:"B",token:"stale",names:["lama.txt"]});
      const waiting = reading && !draft.token;
      hubEvent({kind:"files",requestId:"C",token:"current",names:["benar.txt"]});
      return {waiting, selected:draft.token, done:!reading};
    });
    check("Hasil terlambat tidak menimpa pilihan berikutnya",later.waiting && later.selected==="current" && later.done,later);
    await p.reload();
    const replace = await p.evaluate(() => {
      batches = [{id:"lama",time:Date.now(),states:{1:"attachment"},attachments:1,skill:false}];
      if(!stored(true)) throw Error("Gagal menyiapkan data uji");
      const payload = buildExportPayload({...state,accounts:[{id:77,pic:1,name:"Baru",email:""}],watched:[],skills:[]});
      window.rejectReplace = true;
      applyCommittedBackup({mode:"replace",data:payload,avatarMap:{}});
      return {notice:document.querySelector("#notice").textContent,warning:problems.get("work")};
    });
    await p.reload();
    const result = await p.evaluate(() => ({
      account:account(1)?.name,oldBatch:batches.find(b=>b.id==="lama")?.states[1] || null,
      retryForOriginalAccount:batches.some(b=>b.id==="lama" && failedIds(b).includes(1))
    }));
    check("Transaksi gagal mempertahankan akun dan riwayat semula",
      result.account==="Lama" && result.oldBatch==="attachment" && !replace.notice.includes("Backup dipulihkan"), {...replace,...result});
    const identity = await p.evaluate(() => {
      const initial = account(1).key;
      account(1).key = crypto.randomUUID();
      const stale = readWork().batches.length;
      account(1).key = initial;
      const payload = buildExportPayload({...state,accounts:[{id:77,pic:1,name:"Baru",email:""}],watched:[],skills:[]});
      applyCommittedBackup({mode:"replace",data:payload,avatarMap:{}});
      return {stale, fresh:account(1).key !== initial, name:account(1).name};
    });
    await p.reload();
    check("Riwayat terikat profil dan kosong setelah Ganti Semua",
      identity.fresh && identity.stale===0 && identity.name==="Baru" &&
        await p.evaluate(()=>account(1).name==="Baru" && !batches.length),identity);
    for (const t of checks) console.log(t.pass?"LULUS":"GAGAL",t.name,JSON.stringify(t.data));
    if(checks.some(t=>!t.pass) && !process.exitCode) process.exitCode=1;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=2;});
