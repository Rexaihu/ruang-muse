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
    "Latest activity",
    identity(a, 38, true) +
      (task
        ? `<div class="task-detail"><b>${escapeText(radar.label)}${radar.subLabel ? " · " + escapeText(radar.subLabel) : ""}</b><small>${new Date(task.time).toLocaleString("en-US")}</small>
 <p>${escapeText(cleanTask(task.detail || task.text))}</p>${!a.active ? "<small>Room is asleep. This status is from the last monitoring check.</small>" : ""}</div>`
        : `<p>Status: ${escapeText(radar.label)}. No task has been detected yet.</p>`) +
      btn("room", "MessageSquare", "Open room", "primary", a.id),
  );
}
let canNotify = Ruang.completionAllowed?.() || false;
function completionSettings() {
  return `<div class="row privacy">
 <button type="button" role="switch" aria-checked="${!!state.notifyDone}" data-act="notifyDone">Task completion notifications<span aria-hidden="true"></span></button>
 <small>For new tasks in active rooms. Notifications only include the account name. ${state.notifyDone && !canNotify ? "Allow task notifications in Android." : ""}</small>
 ${state.notifyDone && !canNotify ? btn("alerts", "Bell", "Manage Android permission", "soft") : ""}</div>`;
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
  let text = "Not read yet";
  if (live?.status === "ok") {
    const src = formatQuotaSource(live.source);
    cls = "quota-diag-ok";
    text = src ? "Read (" + src + ")" : "Read";
  } else if (live?.status === "unauthenticated") {
    cls = "quota-diag-err";
    text = live.reason ? "Login required (" + live.reason + ")" : "Login required";
  } else if (live?.status === "error") {
    cls = "quota-diag-err";
    text = live.reason ? "Failed (" + live.reason + ")" : "Failed";
  } else if (live?.status === "loading") {
    text = "Reading…";
  } else if (cached) {
    text = "Local cache (" + cached.remainingPercent + "%)";
  }
  return `<div class="between quota-diag" data-quota-diag="${a.id}"><span>Quota reading</span><strong class="${cls}">${escapeText(text)}</strong></div>`;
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
    rows.push(`<li><b>Profile ${a.id}</b>: <span>${escapeText(code)}</span></li>`);
  }
  if (!rows.length) return "";
  return `<div class="quota-diag-summary" data-quota-summary><small>Active quota diagnostics (short reason codes, no personal data):</small><ul>${rows.join("")}</ul></div>`;
}
function diagnosticRoom(a) {
  const d = diagnoses.get(a.key);
  const liveQuota = quotaLive.get(a.key);
  const errors = {
    blocked: "Reopen muse.ai to check this room.",
    loading: "The page is still loading. Check again in a moment.",
    missing: "Monitoring is not connected yet. Reload the Muse page.",
    timeout: "No response. Check your connection and try again.",
  };
  const msg = !a.active
    ? "Room is asleep. Open it to check."
    : !d
      ? "Checking…"
      : d.reason
        ? errors[d.reason] || errors.missing
        : "";
  const rows = [
    ["Muse page", d?.page],
    ["Message field", d?.composer],
    ["Send button", d?.send],
    ["Task indicator", d?.task],
    ["File input", d?.files],
  ];
  const quotaRow = a.active && (!msg || liveQuota) ? quotaDiagnosticRow(a) : "";
  return `<article class="workbox diagnostic">${identity(a, 38, true)}
 ${msg ? `<p>${msg}</p>` : rows.map(([label, yes]) => `<div class="between"><span>${label}</span><strong class="${yes ? "done" : ""}">${yes ? "Detected" : "Not visible yet"}</strong></div>`).join("")}
 ${quotaRow}
 ${btn("room", "ArrowUpRight", a.active ? "Open room" : "Wake and open", "soft full", a.id)}</article>`;
}
function diagnostics() {
  const list = state.accounts.filter((a) => !focusRoom || a.id === focusRoom);
  return (
    title(
      "Account diagnostics",
      "Check the controls on the current page without sending a message.",
      btn("recheck", "RefreshCw", "Check again", "primary"),
    ) +
    `<p class="diag-note">Some controls only appear after logging in, typing, or opening a conversation. This check does not guarantee successful delivery.</p>
 ${focusRoom ? btn("checkAccount", "Users", "All accounts", "border import-skill", 0) : ""}
 <div class="panels">${list.map(diagnosticRoom).join("") || empty("Add an account first.")}</div>`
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
            "Snippets in memory were deleted, but the stored copy has not been deleted yet.",
          );
        }
      }
      render();
      break;
    }
    case "restore":
      confirmAction(
        "Restore local profiles?",
        "Rooms that are still available will be matched with device profiles (up to " +
          MAX_ACCOUNTS +
          " accounts). Unlabeled rooms will need to be named again. Check each account when you open it.",
        "restoreNow",
        "Restore",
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
          name: "Profile " + id,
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
        notice("No profiles found yet. Existing data has been kept.");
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
          "Maximum limit of " +
            MAX_ACCOUNTS +
            " accounts reached. " +
            skippedLimit +
            " other local profiles were not loaded.",
        );
      }
      break;
    }
    case "wipe":
      confirmAction(
        "Delete activity history?",
        "Clear local logs, statistics, latest activity, and Broadcast history. Accounts, Skills, and conversation content in Muse will remain.",
        "confirmWipe",
        "Delete",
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
          "A maximum of " +
            MAX_ACCOUNTS +
            " rooms are woken at once (" +
            (sleeping.length - MAX_ACCOUNTS) +
            " other accounts were not woken).",
        );
      }
      command("wakeAll", targets);
      break;
    }
    case "sleepAll":
      confirmAction(
        "Put all rooms to sleep?",
        "Monitoring will stop for rooms put to sleep. Rooms that are kept active, busy, waiting for permission, or not yet checkable will stay open. Save important drafts first.",
        "confirmSleep",
        "Put to sleep",
      );
      break;
    case "confirmSleep": {
      filter = "all";
      const active = state.accounts.filter((a) => a.active && !a.keep && !protectedTask(a));
      if (!active.length) notice("There are no rooms that can safely be put to sleep together yet.");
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
        "Delete Broadcast history?",
        "Broadcast history and related text copies in latest activity will be deleted. The Daily Log will still contain delivery statuses.",
        "confirmHistory",
        "Delete",
      );
      break;
    case "confirmWipe":
    case "confirmHistory": {
      if (
        batches.some((b) => Object.values(b.states).includes("sending")) &&
        act === "confirmWipe"
      ) {
        notice("Wait for delivery to finish before deleting activity.");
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
        notice("Failed to delete history.");
        break;
      }
      if (draft.failedOnly) {
        draft = { text: "", recipients: [], files: [], token: "" };
        cancelFileSelection();
      }
      confirmation = null;
      render();
      notice("History deleted.");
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
    return notice("Finish or clear the Broadcast draft first.");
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
      "Rewrite the command. Only delivery results are saved.",
    );
  notice(
    b.attachments
      ? "Reselect the attachments before sending."
      : "The failed recipients have been selected. Check the message before sending.",
  );
}
