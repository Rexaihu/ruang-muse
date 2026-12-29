// Live permission text and single-use handles stay in memory only.
const requests = new Map();
// Ephemeral state survives history deletion. Unknown is never safe for bulk sleep.
const roomStatus = new Map();
function protectedTask(a) {
  return pending.has(a.key) ||
    !["", "done", "failed"].includes(roomStatus.get(a.key)) ||
    batches.some(b => b.states[a.id] === "sending");
}
function resetRoomStatus(key) {
  roomStatus.delete(key);
  requests.delete(key);
  liveTasks.delete(key);
  if (pending.delete(key)) updatePending();
  checkOpenPermission();
}
function permissionRows(a) {
  const list = requests.get(a.key) || [];
  return list.map((r,i) => `<div class="permission-detail">
    <p dir="auto">${escapeText(r.text)}</p>
    ${r.ticket ? `<button class="soft" data-act="reviewPermission" data-id="${a.id}-${i}"
      data-owner="${a.id}" data-ticket="${r.ticket}">${icon("ShieldCheck")}Tinjau izin</button>`
      : "<small>Periksa langsung di ruang Muse.</small>"}
    </div>`).join("");
}
// Row order is presentation only. Bind the review to one profile and one
// single-use page ticket. A changed card must be reviewed again.
let permissionReview = null;
function currentPermission(review) {
  const a = review && account(review.owner);
  if (!a?.active || a.key !== review.key || !pending.has(a.key)) return false;
  const matches = requests.get(a.key)?.filter(r => r.ticket === review.ticket);
  return matches?.length === 1 && matches[0].text === review.text &&
    matches[0].label === review.label;
}
function checkOpenPermission() {
  if (!permissionReview || currentPermission(permissionReview)) return;
  permissionReview = null;
  if (dialog.open && dialog.querySelector("[data-act=allowOne]")) {
    dialog.close();
    notice("Permintaan berubah. Tinjau kembali sebelum memutuskan.");
  }
}
dialog.addEventListener("close", () => {
  if (dialog.open) return;
  permissionReview = null;
  if (dialog.querySelector("[data-act=allowOne]")) dialog.replaceChildren();
  if (page === "approval") render();
});
function decisionHistory(){
  const rows=work.events.filter(e=>["allowed","denied"].includes(e.status)).slice(0,50);
  return `<article class="workbox"><h3>Riwayat keputusan</h3>
    <small>50 pilihan terakhir dari pusat ini. Periksa hasil akhir di Muse.</small>
    ${rows.map(e=>`<p>Profil #${findByKey(e.key)?.id ?? "—"} · <bdi>${escapeText(findByKey(e.key)?.name||"")}</bdi> · ${labels[e.status]}<br><small>${new Date(e.time).toLocaleString("id-ID")}</small></p>`).join("")||"<p>Belum ada keputusan.</p>"}</article>`;
}
function activityAction(act,id,el){
  switch(act){
    case "keep":{
      const a=account(id);
      if(!a.keep && state.accounts.filter(x=>x.keep).length>=4){
        notice("Maksimal empat akun dijaga agar penggunaan RAM tetap terbatas.");break;
      }
      const old=a.keep;
      a.keep=!old;
      if(!save()){ a.keep=old; break; }
      native({mode:"keepChanged",key:a.key});
      if (!a.keep) startQueue.delete(a.key);
      if (a.keep && !a.active) command("wake",[a]);
      notice(a.keep?"Dijaga saat aplikasi aktif. Tidur manual tetap tersedia.":"Penjagaan dinonaktifkan.");
      render(); break;
    }
    case "reviewPermission": {
      const a = account(el?.dataset.owner);
      const ticket = el?.dataset.ticket;
      const item = requests.get(a?.key)?.find(r => r.ticket === ticket);
      const review = item && { ...item, owner:a.id, key:a.key };
      if (!ticket || !currentPermission(review)) {
        render();
        notice("Tinjau ulang di ruang Muse.");
        return true;
      }
      permissionReview = review;
      showDialog("Tinjau izin", `<div class="profile-number">Profil #${a.id}</div>
        ${identity(a,40)}
        <div class="review" dir="auto">${escapeText(review.text)}</div>
        <p>${review.label ? "Tombol di Muse “" + escapeText(review.label) + "”. " : ""}Cakupan dan durasi izin mengikuti Muse. Jika ragu, periksa langsung di ruang.</p>
        ${btn("room","MessageSquare","Buka ruang","border",a.id)}
        <div class="row confirm">${btn("denyOne","","Tolak","border",ticket)}${btn("allowOne","","Setujui","primary",ticket)}</div>`);
      break;
    }
    case "denyOne":
    case "allowOne": {
      const review = permissionReview;
      permissionReview = null;
      if (review?.ticket !== id || !currentPermission(review)) {
        notice("Permintaan berubah. Periksa ulang.");
        render();
        break;
      }
      const a = account(review.owner);
      requests.delete(a.key);
      native({mode:"decide",accounts:[{key:a.key,name:a.name}],ticket:id,allow:act==="allowOne"});
      render();
      break;
    }
    default: return false;
  }
  return true;
}
function taskStats(accounts,dates){
  const keys=new Set(accounts.map(a=>a.key));
  const days=dates.map(d=>dayKey(d));
  const totals=days.map(()=>({done:0,failed:0,ms:0,timed:0}));
  const seen=new Set();
  // Events are newest first. Prefer the first terminal observation per run,
  // including for old logs that contain repeated completion markers.
  for (let i = work.events.length - 1; i >= 0; i--) {
    const e = work.events[i];
    if(!keys.has(e.key)||!e.run||!["done","failed"].includes(e.status))continue;
    const key=e.key+"|"+e.run;
    if(seen.has(key))continue;
    seen.add(key);
    const d=totals[days.indexOf(dayKey(new Date(e.time)))];
    if(!d)continue;
    d[e.status]++;
    if(e.elapsed>0){d.ms+=e.elapsed;d.timed++;}
  }
  const sum=k=>totals.reduce((n,t)=>n+t[k],0);
  const max=Math.max(1,...totals.map(t=>t.done+t.failed));
  const active=accounts.filter(a=>a.active);
  const checking=active.filter(a=>!roomStatus.has(a.key)).length;
  const busy=active.filter(a=>roomStatus.has(a.key) && protectedTask(a)).length;
  const duration=(ms,n)=>n?Math.round(ms/n/1000)+" dtk":"—";
  const today=totals[6];
  return `<article class="workbox chart"><h3>Aktivitas tugas</h3>
    <p>${active.length} aktif · ${busy} sibuk / menunggu · ${checking} diperiksa · ${active.length-busy-checking} tanpa tugas aktif · ${accounts.length-active.length} tidur</p>
    <p><b>Hari ini</b> · ${today.done} selesai · ${today.failed} gagal · rata-rata ${duration(today.ms,today.timed)}</p>
    <p><b>7 hari</b> · ${sum("done")} selesai · ${sum("failed")} gagal · rata-rata ${duration(sum("ms"),sum("timed"))}</p>
    <div class="bars">${totals.map((d,i)=>`<div><b>${d.done+d.failed}</b>
    <svg width="20" height="72" viewBox="0 0 20 72"><rect width="20" height="72" rx="5" fill="var(--soft)"/>
    <rect width="20" y="${72-72*d.done/max}" height="${72*d.done/max}" fill="#138f77"/>
    <rect width="20" y="${72-72*(d.done+d.failed)/max}" height="${72*d.failed/max}" fill="#df694d"/></svg>
    <small>${dates[i].toLocaleDateString("id-ID",{weekday:"short"})}</small></div>`).join("")}</div>
    <small>Hijau selesai · Jingga gagal. Berdasarkan 3.000 peristiwa terakhir. Durasi dihitung hingga hasil terdeteksi bila waktu mulai tersedia.</small></article>`;
}
