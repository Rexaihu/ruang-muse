const liveTasks = new Map(),
  diagnoses = new Map(),
  notified = new Map(),
  quotaLive = new Map();
let avatarForm = null,
  stagedAvatar = "",
  focusRoom = 0,
  diagnosticTimeout;
const photoValid = (name) =>
  typeof name === "string" && /^avatar-[0-9a-f-]{36}\.webp$/.test(name);
const cleanTask = (s) =>
  String(s || "")
    .replace(/^\s*(?:anda|you)\s*:\s*/i, "")
    .trim();
function dropStagedAvatar() {
  if (!stagedAvatar) return;
  const unused = stagedAvatar;
  stagedAvatar = "";
  native({ mode: "dropAvatar", name: unused });
}
function previewPhoto(name) {
  if (!photoValid(name)) return;
  if (!dialog.open || !avatarForm || avatarForm !== $("#edit"))
    return native({ mode: "dropAvatar", name });
  if (stagedAvatar && stagedAvatar !== name)
    native({ mode: "dropAvatar", name: stagedAvatar });
  stagedAvatar = name;
  const label = avatarForm.querySelector(".photoOption"),
    img = label.querySelector("img");
  label.hidden = false;
  img.src = name;
  label.querySelector("input").checked = true;
}
dialog.addEventListener("close", () => {
  dropStagedAvatar();
  avatarForm = null;
});
function taskLine(a) {
  const status = roomStatus.get(a.key);
  const task =
    work.last[a.key] ||
    (status && labels[status] ? { status, time: a.time } : null);
  const radar = deriveAccountStatus(a, {
    pendingCount: (pending.get(a.key) || []).length,
    hasLiveTask: liveTasks.has(a.key),
    roomStatus: status,
    lastTask: task,
  });
  return `<button type="button" class="activity-line" data-act="task" data-id="${a.id}" data-task="${a.id}">
 <span class="activity-meta"><span class="task-line radar-${radar.code}" data-radar="${radar.code}"><i></i><span>${escapeText(radar.label)}</span></span>
 <small data-time="${radar.when}">${relative(radar.when)}</small></span>
 ${radar.subLabel ? `<span class="radar-sub">${escapeText(radar.subLabel)}</span>` : ""}
 ${task?.text ? `<span class="snippet">${escapeText(cleanTask(task.text))}</span>` : ""}</button>`;
}
function showTask(a) {
  const status = roomStatus.get(a.key);
  const task =
    work.last[a.key] ||
    (status && labels[status] ? { status, time: a.time } : null);
  const radar = deriveAccountStatus(a, {
    pendingCount: (pending.get(a.key) || []).length,
    hasLiveTask: liveTasks.has(a.key),
    roomStatus: status,
    lastTask: task,
  });
  showDialog(
    "Aktivitas terakhir",
    identity(a, 38, true) +
      (task
        ? `<div class="task-detail"><b>${escapeText(radar.label)}${radar.subLabel ? " · " + escapeText(radar.subLabel) : ""}</b><small>${new Date(task.time).toLocaleString("id-ID")}</small>
 <p>${escapeText(cleanTask(task.detail || task.text))}</p>${!a.active ? "<small>Ruang tidur. Status ini berasal dari pemantauan terakhir.</small>" : ""}</div>`
        : `<p>Status: ${escapeText(radar.label)}. Belum ada tugas yang terdeteksi.</p>`) +
      btn("room", "MessageSquare", "Buka ruang", "primary", a.id),
  );
}
let canNotify = Ruang.completionAllowed?.() || false;
function completionSettings() {
  return `<div class="row privacy">
 <button type="button" role="switch" aria-checked="${!!state.notifyDone}" data-act="notifyDone">Notifikasi tugas selesai<span aria-hidden="true"></span></button>
 <small>Untuk tugas baru di ruang aktif. Notifikasi hanya memuat nama akun. ${state.notifyDone && !canNotify ? "Izinkan notifikasi tugas di Android." : ""}</small>
 ${state.notifyDone && !canNotify ? btn("alerts", "Bell", "Atur izin Android", "soft") : ""}</div>`;
}
function checkRooms() {
  clearTimeout(diagnosticTimeout);
  diagnoses.clear();
  if (!state.accounts.some((a) => a.active)) return;
  native({ mode: "diagnose" });
  diagnosticTimeout = setTimeout(() => {
    for (const a of state.accounts)
      if (a.active && !diagnoses.has(a.key))
        diagnoses.set(a.key, { reason: "timeout" });
    if (page === "diagnostics") render();
  }, 8500);
}
function quotaDiagnosticRow(a) {
  if (!a.active) return "";
  const live = quotaLive.get(a.key);
  const cached = sanitizeQuota(work?.quotas?.[a.key]);
  let cls = "quota-diag-muted";
  let text = "Belum terbaca";
  if (live?.status === "ok") {
    const src = formatQuotaSource(live.source);
    cls = "quota-diag-ok";
    text = src ? "Terbaca (" + src + ")" : "Terbaca";
  } else if (live?.status === "unauthenticated") {
    cls = "quota-diag-err";
    text = live.reason ? "Perlu login (" + live.reason + ")" : "Perlu login";
  } else if (live?.status === "error") {
    cls = "quota-diag-err";
    text = live.reason ? "Gagal (" + live.reason + ")" : "Gagal";
  } else if (live?.status === "loading") {
    text = "Membaca…";
  } else if (cached) {
    text = "Cache lokal (" + cached.remainingPercent + "%)";
  }
  return `<div class="between quota-diag" data-quota-diag="${a.id}"><span>Pembacaan kuota</span><strong class="${cls}">${escapeText(text)}</strong></div>`;
}
function quotaDiagnosticSummary() {
  const rows = [];
  for (const a of state.accounts) {
    if (!a.active) continue;
    const live = quotaLive.get(a.key);
    if (!live || (live.status !== "error" && live.status !== "unauthenticated"))
      continue;
    const code =
      live.reason ||
      (live.status === "unauthenticated" ? "login-diperlukan" : "tidak-diketahui");
    rows.push(`<li><b>Profil ${a.id}</b>: <span>${escapeText(code)}</span></li>`);
  }
  if (!rows.length) return "";
  return `<div class="quota-diag-summary" data-quota-summary><small>Diagnostik kuota aktif (kode alasan ringkas, tanpa data pribadi):</small><ul>${rows.join("")}</ul></div>`;
}
function diagnosticRoom(a) {
  const d = diagnoses.get(a.key);
  const liveQuota = quotaLive.get(a.key);
  const errors = {
    blocked: "Buka kembali muse.ai untuk memeriksa ruang ini.",
    loading: "Halaman masih dimuat. Periksa lagi sebentar.",
    missing: "Pemantauan belum tersambung. Muat ulang halaman Muse.",
    timeout: "Tidak ada respons. Periksa koneksi dan coba lagi.",
  };
  const msg = !a.active
    ? "Ruang tidur. Buka untuk memeriksa."
    : !d
      ? "Memeriksa…"
      : d.reason
        ? errors[d.reason] || errors.missing
        : "";
  const rows = [
    ["Halaman Muse", d?.page],
    ["Kolom pesan", d?.composer],
    ["Tombol kirim", d?.send],
    ["Penanda tugas", d?.task],
    ["Input berkas", d?.files],
  ];
  const quotaRow = a.active && (!msg || liveQuota) ? quotaDiagnosticRow(a) : "";
  return `<article class="workbox diagnostic">${identity(a, 38, true)}
 ${msg ? `<p>${msg}</p>` : rows.map(([label, yes]) => `<div class="between"><span>${label}</span><strong class="${yes ? "done" : ""}">${yes ? "Terdeteksi" : "Belum terlihat"}</strong></div>`).join("")}
 ${quotaRow}
 ${btn("room", "ArrowUpRight", a.active ? "Buka ruang" : "Bangunkan dan buka", "soft full", a.id)}</article>`;
}
function diagnostics() {
  const list = state.accounts.filter((a) => !focusRoom || a.id === focusRoom);
  return (
    title(
      "Diagnostik akun",
      "Periksa kontrol di halaman saat ini tanpa mengirim pesan.",
      btn("recheck", "RefreshCw", "Periksa lagi", "primary"),
    ) +
    `<p class="diag-note">Beberapa kontrol baru muncul setelah login, mengetik, atau membuka percakapan. Pemeriksaan ini tidak memastikan keberhasilan pengiriman.</p>
 ${focusRoom ? btn("checkAccount", "Users", "Semua akun", "border import-skill", 0) : ""}
 <div class="panels">${list.map(diagnosticRoom).join("") || empty("Tambahkan akun terlebih dahulu.")}</div>`
  );
}
function updateAction(act, id) {
  if (backupAndUpdateAction(act, id)) return true;
  switch (act) {
    case "snippets": {
      const previousSince = state.snippetSince;
      state.snippets = !state.snippets;
      state.snippetSince = state.snippets ? Date.now() : 0;
      if (!save()) {
        state.snippetSince = previousSince;
        state.snippets = !state.snippets;
      } else if (!state.snippets) {
        clearSnippetMemory();
        if (!stored()) {
          notice(
            "Cuplikan di memori dihapus, tetapi salinan di penyimpanan belum terhapus.",
          );
        }
      }
      render();
      break;
    }
    case "restore":
      confirmAction(
        "Pulihkan profil lokal?",
        "Ruang yang masih tersedia akan dicocokkan dengan profil perangkat (maksimal " +
          MAX_ACCOUNTS +
          " akun). Ruang tanpa label perlu dinamai lagi. Periksa akun saat membukanya.",
        "restoreNow",
        "Pulihkan",
      );
      break;
    case "restoreNow": {
      const found = records(getJSON(() => Ruang.existingProfiles?.()));
      const before = JSON.stringify(state);
      let skippedLimit = 0;
      for (const { key } of found) {
        if (!/^[0-9a-f-]{36}$/.test(key) || findByKey(key)) continue;
        if (state.accounts.length >= MAX_ACCOUNTS) {
          skippedLimit++;
          continue;
        }
        const id = state.next++;
        state.accounts.push({
          name: "Profil " + id,
          id,
          key,
          email: "",
          pic: 1,
          avatarColor: "",
          active: false,
          time: Date.now(),
        });
      }
      if (!state.accounts.length) {
        notice("Profil belum ditemukan. Data lama tetap dipertahankan.");
        break;
      }
      recovery = false;
      if (!save()) {
        recovery = true;
        Object.assign(state, JSON.parse(before));
        break;
      }
      problem("restore", "");
      if (state.accounts.length <= MAX_ACCOUNTS) problem("accountLimit", "");
      Object.assign(work, readWork());
      batches = work.batches;
      if (migrateActivity) stored();
      go("home");
      if (skippedLimit > 0) {
        notice(
          "Batas maksimal " +
            MAX_ACCOUNTS +
            " akun tercapai. " +
            skippedLimit +
            " profil lokal lainnya tidak ikut dimuat.",
        );
      }
      break;
    }
    case "wipe":
      confirmAction(
        "Hapus riwayat aktivitas?",
        "Bersihkan log, statistik, aktivitas terakhir dan riwayat Broadcast lokal. Akun, Skill dan isi percakapan di Muse tetap ada.",
        "confirmWipe",
        "Hapus",
      );
      break;
    case "task":
      showTask(account(id));
      break;
    case "checkAccount":
      focusRoom = Number(id);
      go("diagnostics");
      break;
    case "recheck":
      checkRooms();
      render();
      break;
    case "notifyDone":
      state.notifyDone = !state.notifyDone;
      if (!save()) state.notifyDone = !state.notifyDone;
      else if (state.notifyDone && !canNotify) native({ mode: "alerts" });
      render();
      break;
    case "wakeAll": {
      filter = "all";
      const sleeping = state.accounts.filter((a) => !a.active);
      if (!sleeping.length) break;
      const targets = sleeping.slice(0, MAX_ACCOUNTS);
      if (sleeping.length > MAX_ACCOUNTS) {
        notice(
          "Maksimal " +
            MAX_ACCOUNTS +
            " ruang dibangunkan sekaligus (" +
            (sleeping.length - MAX_ACCOUNTS) +
            " akun lainnya tidak dibangunkan).",
        );
      }
      command("wakeAll", targets);
      break;
    }
    case "sleepAll":
      confirmAction(
        "Tidurkan semua ruang?",
        "Pemantauan ruang yang ditidurkan akan berhenti. Ruang yang dijaga, sibuk, menunggu izin atau belum bisa diperiksa tetap terbuka. Simpan draf penting dahulu.",
        "confirmSleep",
        "Tidurkan",
      );
      break;
    case "confirmSleep": {
      filter = "all";
      const active = state.accounts.filter((a) => a.active && !a.keep && !protectedTask(a));
      if (!active.length) notice("Belum ada ruang yang aman untuk ditidurkan bersama.");
      for (let i = 0; i < active.length; i += MAX_ACCOUNTS) {
        command("sleepAll", active.slice(i, i + MAX_ACCOUNTS));
      }
      break;
    }
    case "retry":
      retryBatch(id);
      break;
    case "deleteHistory":
      confirmAction(
        "Hapus riwayat Broadcast?",
        "Riwayat Broadcast dan salinan teks terkait di aktivitas terakhir akan dihapus. Log Harian tetap memuat status pengiriman.",
        "confirmHistory",
        "Hapus",
      );
      break;
    case "confirmWipe":
    case "confirmHistory": {
      if (
        batches.some((b) => Object.values(b.states).includes("sending")) &&
        act === "confirmWipe"
      ) {
        notice("Tunggu pengiriman selesai sebelum menghapus aktivitas.");
        break;
      }
      const before = { ...work },
        previous = batches;
      const wipe = act === "confirmWipe";
      batches = wipe
        ? []
        : batches.filter(
            (b) => b.skill || Object.values(b.states).includes("sending"),
          );
      const removed = new Set(
        previous.filter((b) => !batches.includes(b)).map((b) => b.id),
      );
      if (wipe) {
        quotaLive.clear();
        Object.assign(work, {
          events: [],
          last: {},
          sessions: {},
          batches: [],
          quotas: {},
        });
      } else {
        work.last = Object.fromEntries(
          Object.entries(work.last).map(([k, x]) => [
            k,
            removed.has(x.batch)
              ? { time: x.time, status: x.status, key: k, text: "" }
              : x,
          ]),
        );
        work.events = work.events.map((row) =>
          removed.has(row.batch) ? { ...row, text: "Broadcast" } : row,
        );
      }
      if (!stored(wipe)) {
        Object.assign(work, before);
        batches = previous;
        notice("Gagal menghapus riwayat.");
        break;
      }
      if (draft.failedOnly) {
        draft = { text: "", recipients: [], files: [], token: "" };
        cancelFileSelection();
      }
      confirmation = null;
      render();
      notice("Riwayat dihapus.");
      break;
    }
    default:
      return false;
  }
  return true;
}
// Never retry an account whose delivery may have reached the conversation.
const retryable = new Set([
  "failed",
  "busy",
  "blocked",
  "approval",
  "attachment",
  "invalid",
  "lost",
]);
function failedIds(b) {
  return Object.entries(b.states)
    .filter(([id, status]) => account(id) && retryable.has(status))
    .map(([id]) => Number(id));
}
function retryBatch(id) {
  const b = batches.find((item) => item.id === id);
  if (!b || b.skill || !failedIds(b).length) return;
  if (draft.text || draft.files.length || reading)
    return notice("Selesaikan atau kosongkan draf Broadcast terlebih dahulu.");
  draft = {
    text: b.message || "",
    recipients: failedIds(b),
    failedOnly: failedIds(b),
    token: "",
    files: [],
    required: b.attachments || 0,
  };
  render();
  $("#broadcastText").focus();
  if (!draft.text)
    return notice(
      "Tulis ulang perintah. Hanya hasil pengiriman yang disimpan.",
    );
  notice(
    b.attachments
      ? "Pilih ulang lampiran sebelum mengirim."
      : "Tujuan yang gagal sudah dipilih. Periksa pesan sebelum mengirim.",
  );
}
