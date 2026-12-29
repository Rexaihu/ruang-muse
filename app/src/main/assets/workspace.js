// Local activity, per-account connections, and commands sent by the dashboard.
const labels = {
  allowed: "Permission approved",
  denied: "Permission denied",
  session: "Session opened",
  sent: "Submitted",
  working: "Working",
  waiting: "Waiting for approval",
  done: "Done",
  failed: "Failed",
  auto: "Automatic permission",
  review: "Needs review",
  transfer: "Skill linked",
  confirmed: "Message detected",
};
const categories = {
  time: "Check the current time",
  weather: "Check the weather",
  math: "Basic calculations",
};
const outcomes = {
  sending: "Preparing…",
  manual: "Couldn't confirm the account or chat identity. Check the room.",
  ambiguous: "There are multiple message boxes. Open the intended chat.",
  changed: "The conversation changed. Review it again before sending.",
  inspect: "Checking the account and conversation…",
  limit: "Device memory is almost full. Put another room to sleep first.",
  leftover: "Sending stopped. Check the draft and attachments in this room.",

  confirmed: "Message visible in chat",
  submitted: "Result uncertain · check the chat before retrying",
  busy: "A previous send is still in progress",
  lost: "The room changed or was closed",
  blocked: "Open muse.ai first",
  draft: "Check the existing draft or attachments",
  attachment: "Couldn't verify the attachment. Check the draft in this room.",
  approval: "There's a permission to review",
  invalid: "Chat controls not recognized",
  timeout: "Timed out · check sign-in, draft, and uploads",
  uncertain: "Result uncertain · check the chat before retrying",
};
const summaryText = (text) =>
  /\b(password|passphrase|kata sandi|kata kunci rahasia|pin|otp|secret|api[-_ ]?key|token|kredensial|cvv|bearer|sk-[a-z0-9-]+)\b|(?:\d[ -]?){6,}|^\s*\d{4,}\s*$|[a-z0-9_-]{30,}\.[a-z0-9_-]{10,}/i.test(
    text,
  )
    ? "Text hidden"
    : text.slice(0, 110);
const work = readWork();
// Keep only the opaque ID of the last private run for each profile.
const privateRuns = new Map(
  Object.entries(work.last).filter(([,v]) => v.run && !v.text).map(([k,v]) => [k,v.run]),
);
const pending = new Map();
let rowLimit = 100;
let permit = Ruang.notificationsAllowed?.() || false;
let draft = { text: "", recipients: [], token: "", files: [] },
  reading = false,
  fileRequest = "",
  confirmation = null,
  batches = work.batches || [];
let logFilter = { day: dayKey(new Date()), owner: 0, status: "" };
let statsOwner = 0,
  skillOwner = 0;
const native = (payload) => Ruang.command(JSON.stringify(payload));
const stored = writeWork;
const findByKey = (key) => state.accounts.find((a) => a.key === key);
const pendingCount = () =>
  [...pending.values()].reduce((n, ids) => n + ids.length, 0);
const badge = () =>
  `<span class="badge" ${pendingCount() ? "" : "hidden"}>${pendingCount()}</span>`;
function dayKey(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}
function accountOptions(id, all = "All accounts") {
  return (
    `<option value="0">${all}</option>` +
    state.accounts
      .map(
        (a) =>
          `<option value="${a.id}" ${a.id === id ? "selected" : ""}>${escapeText(a.name)}</option>`,
      )
      .join("")
  );
}
function logEvent(a, status, text, at = Date.now()) {
  const item = {
    key: a.key,
    status,
    text: String(text || "").slice(0, 110),
    time: at,
  };
  work.events.unshift(item);
  work.events.length = Math.min(work.events.length, 3000);
  if (status === "session") {
    const days = (work.sessions[a.key] ??= {});
    const day = dayKey(new Date(at));
    days[day] = (days[day] || 0) + 1;
    for (const d of Object.keys(days).sort().slice(0, -90)) delete days[d];
  }
  return item;
}
function updatePending(notify = true) {
  const ids = [...pending]
    .flatMap(([key, entries]) => entries.map((id) => key + ":" + id))
    .sort();
  if (notify)
    native({ mode: "pending", count: ids.length, ids: ids.join("|") });
  document.querySelectorAll(".badge").forEach((b) => {
    b.hidden = !ids.length;
    b.textContent = ids.length;
  });
}
function forgetWork(a) {
  roomStatus.delete(a.key);
  startQueue.delete(a.key);
  requests.delete(a.key);
  if (skillOwner === a.id) skillOwner = 0;
  if (statsOwner === a.id) statsOwner = 0;
  if (logFilter.owner === a.id) logFilter.owner = 0;
  liveTasks.delete(a.key);
  privateRuns.delete(a.key);
  diagnoses.delete(a.key);
  notified.delete(a.key);
  quotaLive.delete(a.key);
  for (const batch of batches) delete batch.states[a.id];
  batches = batches.filter((b) => Object.keys(b.states).length);
  pending.delete(a.key);
  delete work.sessions[a.key];
  delete work.last[a.key];
  if (work.quotas) delete work.quotas[a.key];
  work.events = work.events.filter((row) => row.key !== a.key);
  for (const skill of state.skills) {
    if (skill.from === a.id) skill.from = 0;
    skill.links = (skill.links || []).filter((id) => id !== a.id);
  }
  draft.recipients = draft.recipients.filter((id) => id !== a.id);
  updatePending();
  stored();
  save();
}
function clearSnippetMemory() {
  for (const [key, item] of Object.entries(work.last)) {
    if (item?.run) privateRuns.set(key, item.run);
  }
  for (const [key, run] of liveTasks) {
    if (run) privateRuns.set(key, run);
  }
  for (const row of work.events) {
    if (!row.batch) row.text = "";
  }
  for (const item of Object.values(work.last)) {
    if (!item) continue;
    if (!item.batch) item.text = "";
    if ("detail" in item) item.detail = "";
  }
}
function observe(a, data) {
  const ids = Array.isArray(data.pending)
    ? data.pending.filter((x) => typeof x === "string").slice(0, 100)
    : [];
  requests.set(a.key,records(data.requests).slice(0,8).map(r=>({
    text:asString(r.text).slice(0,600),
    label:asString(r.label).slice(0,40),
    ticket:/^[0-9a-f-]{36}$/.test(r.ticket)?r.ticket:""
  })));
  const before = pending.get(a.key) || [];
  if (ids.join() !== before.join()) {
    if (ids.length) pending.set(a.key, ids);
    else pending.delete(a.key);
    updatePending();
  }
  const prior = work.last[a.key];
  const status = ids.length ? "waiting" : data.state;
  roomStatus.set(a.key, status);
  checkOpenPermission();
  const run = String(data.run || data.serial || "").slice(0, 64);
  const eligible = state.snippets === true && !!run &&
    (!state.snippetSince || !data.startedAt || data.startedAt >= state.snippetSince);
  if (run && !eligible) privateRuns.set(a.key, run);
  const collect = eligible && privateRuns.get(a.key) !== run;
  const detail = collect ? cleanTask(data.task) : "";
  const batch = asString(data.batch);
  const text = batch
    ? "Broadcast or Skill"
    : collect
      ? summaryText(detail)
      : "";
  if (status) liveTasks.set(a.key, run);
  else liveTasks.delete(a.key);
  if (["waiting", "sent", "done", "working", "failed"].includes(status)) {
    if (batch) {
      const match = batches.find((b) => b.id === batch);
      if (match && match.states[a.id] === "uncertain") {
        match.states[a.id] = "confirmed";
        refreshResults();
      }
    }
    const same = prior?.text === text && prior?.status === status;
    if (!same || prior.run !== run) {
      const terminal = run && ["done", "failed"].includes(status);
      const first = terminal && work.events.findLast(e =>
        e.key === a.key && e.run === run && ["done","failed"].includes(e.status));
      // A permission dialog may temporarily overlay a previously completed task.
      // Do not add time, duplicate the log or move the task to another day.
      const item = first ? { ...first, status, text } : logEvent(a, status, text);
      item.batch = batch;
      item.run = run;
      if (!first && terminal && Number.isSafeInteger(data.startedAt) &&
          data.startedAt > 0 && data.startedAt < item.time)
        item.elapsed = item.time - data.startedAt;
      work.last[a.key] = {
        ...item,
        run,
        detail:
          !collect || batch || text === "Text hidden"
            ? ""
            : detail.slice(0, 2000),
      };
    }
    if (
      status === "done" &&
      data.completion === true &&
      run &&
      notified.get(a.key) !== run
    ) {
      notified.set(a.key, run);
      if (state.notifyDone && canNotify && a.active)
        native({ mode: "completed", key: a.key });
    }
  } else if (prior?.status === "waiting" && !ids.length) {
    work.last[a.key] = logEvent(a, "review", "Request no longer visible");
  }
  const line = $('[data-task="' + a.id + '"]');
  if (line) line.outerHTML = taskLine(a);
}
function refreshResults() {
  const output = $("#resultsBatch");
  if (output) output.innerHTML = deliveries();
}
window.hubEvent = (event) => {
  if(event.kind==="collection") return previewCollection(event.collection,event.body);
  if (handleFeature13Event(event)) return;
  const a = findByKey(event.key);
  switch (event.kind) {
    case "decision":
      if(a && event.clicked){
        logEvent(a,event.allow?"allowed":"denied","");
        stored();
        notice("Your choice was forwarded. Check the result in Muse.");
      } else notice("The permission changed or expired. Review it again.");
      break;
    case "inspection":
      return inspection(event);
    case "keptResult":
      startQueue.delete(event.key);
      if (!event.ok && a) notice("Profile #" + a.id + " isn't active yet. Try waking it again.");
      return;
    case "wakeResult": {
      for (const key of event.failed) startQueue.delete(key);
      if (event.failed.length) {
        const names = event.failed.map(k => findByKey(k)?.name || "Profile").join(", ");
        const message = "Failed to open " + event.failed.length + " rooms. " + names +
          ". Check WebView support or put another room to sleep.";
        // A delayed wake result must never take over the shared dialog.
        if (dialog.open) {
          const info = dialog.querySelector(".wake-info") || document.createElement("p");
          info.className = "wake-info";
          info.setAttribute("role", "status");
          info.textContent = message;
          dialog.append(info);
        } else showDialog("Activation result", "<p>" + escapeText(message) + "</p>");
      } else notice(event.total + " rooms activated.");
      return;
    }
    case "suspended":
      if (confirmation) {
        finishReview();
        if (dialog.open && $("#reviewTargets")) dialog.close();
      }
      permissionReview = null;
      if (dialog.open && dialog.querySelector('[data-act="allowOne"]')) dialog.close();
      roomStatus.clear();
      requests.clear();
      pending.clear();
      liveTasks.clear();
      quotaLive.clear();
      updatePending();
      if (["approval","home","stats"].includes(page)) render();
      return;
    case "paused": {
      resetRoomStatus(event.key);
      if (a && confirmation?.checks[a.id]?.ticket) {
        confirmation.checks[a.id] = { status: "changed" };
        drawChecks();
      }
      if (page === "approval" || page === "stats") render();
      const row = a && $('[data-task="' + a.id + '"]');
      if (row) row.outerHTML = taskLine(a);
      return;
    }
    case "avatar":
      previewPhoto(event.name);
      return;
    case "openLog":
      if (dialog.open) dialog.close();
      logFilter = { day: "", owner: 0, status: "done" };
      go("log");
      return;
    case "diagnostic":
      if (a?.active) {
        diagnoses.set(a.key, event.data);
        if (page === "diagnostics") render();
      }
      return;
    case "permission":
      canNotify = !!event.completion;
      if (
        page === "settings" &&
        !dialog.open &&
        document.activeElement?.id !== "profile" &&
        !document.activeElement?.closest("#profile")
      )
        render();
      permit = event.enabled;
      if (page === "approval" && !dialog.open) render();
      return;
    case "openApproval":
      if (dialog.open) dialog.close();
      go("approval");
      return;
    case "session":
      if (a) {
        startQueue.delete(a.key);
        resetRoomStatus(a.key);
        logEvent(a, "session", "Room activated");
      }
      break;
    case "snapshot":
      if (a?.active) observe(a, event.data);
      break;
    case "quota": {
      if (!a) return;
      const st = event.status || "";
      const reason = sanitizeQuotaReason(event.reason);
      const source = sanitizeQuotaSource(event.source);
      if (st === "ok") {
        const clean = sanitizeQuota(event.data);
        if (clean) {
          quotaLive.set(a.key, {
            status: "ok",
            source,
            reason: "",
            at: Date.now(),
          });
          work.quotas ??= {};
          work.quotas[a.key] = clean;
          stored();
        } else {
          quotaLive.set(a.key, {
            status: "error",
            source: "",
            reason: reason || "parse-gagal",
            at: Date.now(),
          });
        }
      } else if (
        st === "loading" ||
        st === "error" ||
        st === "unauthenticated"
      ) {
        quotaLive.set(a.key, {
          status: st,
          source: "",
          reason: st === "loading" ? "" : reason,
          at: Date.now(),
        });
      }
      if (page === "home" && !dialog.open) {
        if (validSortMode(state.sort) !== "default" && st === "ok") {
          render();
        } else {
          const box = $('[data-quota="' + a.id + '"]');
          if (box) box.outerHTML = quotaBlock(a);
        }
      } else if (
        (page === "diagnostics" ||
          (page === "settings" &&
            document.activeElement?.id !== "profile" &&
            !document.activeElement?.closest("#profile"))) &&
        !dialog.open
      ) {
        render();
      }
      return;
    }
    case "reading":
      fileRequest = event.skill ? "" : event.requestId || "legacy";
      reading = true;
      notice("Reading file…");
      break;
    case "files":
      if (!fileRequest || fileRequest !== (event.requestId || "legacy")) return;
      fileRequest = "";
      reading = false;
      if (draft.reselect && !draft.failedOnly) draft.required = 0;
      draft.reselect = false;
      draft.token = event.token;
      draft.files = event.names;
      notice("Attachments ready");
      break;
    case "fileError":
      if (event.skill !== true) {
        if (!fileRequest || fileRequest !== (event.requestId || "legacy")) return;
        draft.token = "";
        draft.files = [];
        cancelFileSelection();
        draft.required = draft.required || 1;
        draft.reselect = true;
      }
      reading = false;
      notice(event.message);
      break;
    case "skillFile":
      reading = false;
      editSkill(-1, { text: event.text, name: "" });
      return;
    case "delivery": {
      const batch = batches.find((b) => b.id === event.batch);
      if (!batch || !a) return;
      const rawOutcome = Object.hasOwn(outcomes, event.status)
        ? event.status
        : "invalid";
      const outcome = rawOutcome === "submitted" ? "uncertain" : rawOutcome;
      batch.states[a.id] = outcome;
      const status =
        outcome === "confirmed"
          ? "confirmed"
          : outcome === "uncertain"
            ? "review"
            : "failed";
      const t = logEvent(
        a,
        status,
        (batch.skill ? "Transfer Skill" : "Broadcast") +
          " · " +
          outcomes[outcome],
      );
      t.batch = batch.id;
      if (!work.last[a.key] || work.last[a.key].time < batch.time) {
        // A send result is not evidence that Muse has finished its task.
        if (status === "confirmed" || status === "review")
          roomStatus.set(a.key, status);
        liveTasks.set(a.key, batch.id);
        work.last[a.key] = { ...t };
      }
      const line = $('[data-task="' + a.id + '"]');
      if (line) line.outerHTML = taskLine(a);
      refreshResults();
      if (!Object.values(batch.states).includes("sending"))
        notice("Sending finished processing. Check the result for each account.");
      break;
    }
  }
  if (["snapshot", "session", "delivery"].includes(event.kind)) stored();
  if (
    page === "broadcast" &&
    ["files", "reading", "fileError"].includes(event.kind)
  ) {
    const panel = $("#attachments");
    if (panel) panel.innerHTML = attachmentPanel();
    return;
  }
  if (
    !dialog.open &&
    (["log", "stats", "approval"].includes(page) ||
      (page === "broadcast" &&
        ["files", "reading", "fileError"].includes(event.kind)))
  )
    render();
};
function approval() {
  const total = pendingCount();
  return (
    title(
      "Approvals",
      "Permissions detected in active rooms. Open the account to review them directly in Muse.",
    ) +
    `<article class="workbox"><div class="between"><h3>Waiting <span class="count purple">${total}</span></h3>${btn("alerts", "Bell", permit ? "Notification settings" : "Enable", "soft", "", 16)}</div>
 <p>${permit ? "Android notifications are on." : "Allow Android notifications so you know when Muse asks for permission."}</p>
 ${[...pending]
   .map(([key, ids]) => {
     const a = findByKey(key);
     return a
       ? btn(
           "room",
           "",
           `<span class="profile-number">Profile #${a.id}</span>` +
           identity(a, 34) + `<span class="count purple">${ids.length}</span>`,
           "room-link",
           a.id,
         ) + permissionRows(a)
       : "";
   })
   .join("")}
 <small>The count only includes permissions visible while rooms are monitored. Monitoring stops when the app is in the background.</small></article>
 <article class="workbox"><h3>Manual approval</h3>
 <p>Auto Approve is disabled. Review requests one by one. For unrecognized requests, open the Muse room.</p></article>
 ${decisionHistory()}
 <details class="history"><summary>External link history</summary>${linksHistory()}</details>`
  );
}
function dailyLog() {
  const rows = work.events.filter(
    (r) =>
      (!logFilter.day || dayKey(new Date(r.time)) === logFilter.day) &&
      (!logFilter.owner || account(logFilter.owner)?.key === r.key) &&
      (!logFilter.status || r.status === logFilter.status),
  );
  return (
    title(
      "Daily Log",
      "Local time when the activity was detected on this device.",
    ) +
    `<article class="workbox filters"><label>Date<input type="date" data-log="day" value="${logFilter.day}"></label>
 <label>Account<select data-log="owner">${accountOptions(logFilter.owner)}</select></label>
 <label>Status<select data-log="status"><option value="">All statuses</option>${Object.entries(
   labels,
 )
   .map(
     ([k, v]) =>
       `<option ${logFilter.status === k ? "selected" : ""} value="${k}">${v}</option>`,
   )
   .join(
     "",
   )}</select></label>${btn("clearLogFilters", "Filter", "All dates", "soft")}</article>
 <div class="between subhead"><strong>${rows.length} activities</strong>${btn("today", "CalendarDays", "Today", "border")}</div>` +
    (rows.length
      ? `<article class="timeline">${rows
          .slice(0, rowLimit)
          .map((r) => {
            const a = findByKey(r.key),
              dt = new Date(r.time);
            if (!a) return "";
            return `<div class="event">${portrait(a, 32)}<div><div class="between"><b>${escapeText(a.name)}</b><small>${logFilter.day ? "" : dt.toLocaleDateString("en-US", { day: "numeric", month: "short" }) + " · "}${dt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}</small></div><strong class="${r.status}">${labels[r.status]}</strong><p>${escapeText(r.text)}</p></div></div>`;
          })
          .join(
            "",
          )}</article>${rows.length > rowLimit ? btn("moreEvents", "ChevronDown", "Load more", "border full") : ""}`
      : empty("No activity matches these filters yet."))
  );
}
function statistics() {
  const now = new Date(),
    dates = Array.from(
      { length: 7 },
      (_, i) =>
        new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i),
    );
  const start = 6 - ((now.getDay() + 6) % 7);
  const accounts = state.accounts.filter(
    (a) => !statsOwner || a.id === statsOwner,
  );
  const series = accounts.map((a) =>
    dates.map((d) => work.sessions[a.key]?.[dayKey(d)] || 0),
  );
  const weekly = (values) => values.slice(start).reduce((a, b) => a + b, 0);
  const maximum = Math.max(1, ...series.flat());
  return (
    title(
      "Statistics",
      "A session is counted when a room is created or woken. Switching views doesn't add a session.",
    ) +
    `<article class="workbox totals"><div><small>Sessions this week · since Monday</small><strong>${series.reduce((n, x) => n + weekly(x), 0)}</strong></div><select id="statsOwner" aria-label="Filter by account">${accountOptions(statsOwner)}</select></article>
 ${taskStats(accounts,dates)}<h3 class="subhead">Sessions in the last 7 days</h3>` +
    (accounts.length
      ? `<div class="panels">${accounts
          .map(
            (
              a,
              i,
            ) => `<article class="workbox chart"><div class="between">${identity(a, 36)}<small>${weekly(series[i])} this week</small></div>
 <div class="bars">${series[i].map((n, j) => `<div class="${j === 6 ? "now" : ""}"><b>${n}</b><svg width="24" height="80" viewBox="0 0 24 80" aria-hidden="true"><rect width="24" height="80" rx="6" fill="var(--soft)"/><rect x="0" y="${80 - (78 * n) / maximum}" width="24" height="${(78 * n) / maximum}" rx="5" fill="currentColor"/></svg><small>${dates[j].toLocaleDateString("en-US", { weekday: "short" })}</small><small>${dates[j].getDate()}</small></div>`).join("")}</div></article>`,
          )
          .join("")}</div>`
      : empty("Add an account to start tracking sessions."))
  );
}
function recipients(selected = [], skip = 0, allowed = null) {
  const choices = state.accounts.filter(
    (a) => a.id !== Number(skip) && (!allowed || allowed.includes(a.id)),
  );
  if (!choices.length) return "<p>Add a destination account first.</p>";
  return `<label class="between pick-all">${allowed ? "All failed destinations" : "Select all accounts"}<input type="checkbox" data-all ${choices.every((a) => selected.includes(a.id)) ? "checked" : ""}></label>
 <div class="choices">${choices.map((a) => `<label>${identity(a, 34)}<input type="checkbox" name="dest" value="${a.id}" ${selected.includes(a.id) ? "checked" : ""}></label>`).join("")}</div>`;
}
function deliveries() {
  const history = batches.filter((b) => b.skill === (page === "skills"));
  if (!history.length) return "";
  return (
    (page === "skills"
      ? ""
      : `<div class="between history-head"><h3>Broadcast history</h3>${tool("deleteHistory", "Trash2", "Delete history")}</div>`) +
    history
      .map(
        (batch) =>
          `<article class="workbox"><small class="batch-date">${new Date(batch.time).toLocaleString("en-US")}${batch.attachments ? " · " + batch.attachments + " attachments" : ""}</small><h3>${escapeText(batch.summary)}</h3>${Object.entries(
            batch.states,
          )
            .map(([id, status]) =>
              account(id)
                ? btn(
                    "room",
                    "",
                    portrait(account(id), 29) +
                      `<span><b>${escapeText(account(id).name)}</b><small>${outcomes[status]}</small></span>` +
                      icon("ChevronRight", 16),
                    "room-link batch",
                    id,
                  )
                : "",
            )
            .join(
              "",
            )}${!batch.skill && failedIds(batch).length && !Object.values(batch.states).includes("sending") ? btn("retry", "RotateCcw", "Retry failed (" + failedIds(batch).length + ")", "soft full", batch.id) : ""}</article>`,
      )
      .join("")
  );
}
function cancelFileSelection() {
  if (fileRequest) reading = false;
  fileRequest = "";
  native({ mode: "clearFiles" });
}
function attachmentPanel() {
  return `<div class="between">${btn("attach", "FolderOpen", reading ? "Reading…" : "Attach", "border")}${draft.files.length || draft.reselect || fileRequest ? btn("unattach", "X", "Remove", "soft") : ""}</div>
 <p class="file-list">${draft.reselect ? "Couldn't replace the attachment. Choose again or tap Remove before continuing." : draft.files.length ? draft.files.map(escapeText).join(" · ") : "Images and documents · up to 10 files, 24 MB total"}</p>`;
}
function broadcast() {
  return (
    title(
      "Broadcast",
      "Send one command to the open chat in each destination account.",
    ) +
    (state.accounts.length
      ? `<form id="broadcast" class="workbox"><label>Command<textarea id="broadcastText" required maxlength="12000" placeholder="Write a message for the destination accounts…">${escapeText(draft.text)}</textarea></label>
 <div id="attachments">${attachmentPanel()}</div>
 ${draft.failedOnly ? `<p>${draft.required ? "Reselect " + draft.required + " attachments for this send." : "Only failed destinations are shown."}</p>${btn("cancelRetry", "X", "Cancel retry", "border")}` : ""}
 <h3>Destination accounts</h3>${recipients(draft.recipients, 0, draft.failedOnly)}
 <small>History keeps the results of 30 sends. Retry text is only available during this session.</small><small class="error" role="alert"></small><button class="primary full">${icon("Send")} Review Broadcast</button></form>`
      : empty(
          "Add an account first.",
          btn("add", "Plus", "Add Account", "primary"),
        )) +
    `<div id="resultsBatch">${deliveries()}</div>`
  );
}
function skillLinks(i) {
  const skill = state.skills[i],
    owner = account(skill.from);
  const linked = (skill.links || []).map(account).filter(Boolean);
  return `<small class="linked">Source · ${owner ? escapeText(owner.name) : "Team Skills"} · v${skill.revision || 1}</small>
 ${linked.length ? `<small class="linked">Synced locally · ${linked.map((a) => escapeText(a.name)).join(", ")}</small>` : ""}
 ${btn("transfer", "Users", "Transfer Skill", "border full", i)}`;
}
function transfer(i) {
  const item = state.skills[i];
  showDialog(
    "Transfer Skill",
    `<form id="transfer" data-index="${i}"><h3>${escapeText(item.name)}</h3>
 <p>Choose a source from your local collection. Linked accounts use the same text when the skill is edited.</p>
 <label>Source<select name="origin">${accountOptions(item.from || 0, "Team Skills")}</select></label>
 <strong>Destination accounts</strong><div id="destinations">${recipients(item.links, item.from)}</div>
 <p>Sending asks Muse to save the skill via chat. Check the installation in Muse on each account.</p>
 <small class="error" role="alert"></small>
 <button class="primary" name="operation" value="send">Review and Send to Muse</button>
 <button class="border full" name="operation" value="link">Save local link only</button></form>`,
  );
}
function linkSkill(i, from, ids) {
  const item = state.skills[i];
  const copy = { ...item, from, links: ids };
  state.skills[i] = copy;
  if (!save()) {
    state.skills[i] = item;
    return false;
  }
  for (const id of ids)
    logEvent(
      account(id),
      "transfer",
      item.name + " · v" + (item.revision || 1),
    );
  stored();
  return true;
}
function review(job) {
  if (job.ids.length > MAX_ACCOUNTS) {
    notice(
      "Choose at most " + MAX_ACCOUNTS + " destination accounts per send.",
    );
    return;
  }
  job.review = crypto.randomUUID();
  job.checks = {};
  confirmation = job;
  const targets = job.ids.map(account);
  job.expires = Date.now() + 120000;
  showDialog(
    "Review send",
    `<p>${targets.length} accounts · ${targets.map((a) => escapeText(a.name) + " (profile " + a.id + (a.email ? " · " + escapeText(a.email) : "") + ")").join(", ")}</p>
    <div class="review">${escapeText(job.text)}</div>
    <p>${job.token ? "Attachments · " + draft.files.map(escapeText).join(", ") : "No attachments"}</p>
    <small>Names and emails are local labels. Check the signed-in account and destination conversation. Sleeping rooms will be woken.</small>
    <div id="reviewTargets"></div>
    <div class="row confirm">${btn("cancelSend", "", "Cancel", "border")}<button data-act="dispatch" class="primary" disabled>${icon("Send")}Send</button></div>`,
  );
  drawChecks();
  native({
    mode: "inspect",
    review: job.review,
    accounts: targets.map(({ key, name }) => ({ key, name })),
  });
  job.timeout = setTimeout(() => {
    if (confirmation !== job || !dialog.open) return;
    for (const a of targets)
      if (!job.checks[a.id]) job.checks[a.id] = { status: "manual" };
    drawChecks();
  }, 25000);
  job.expiryTimer = setTimeout(() => {
    if (confirmation !== job || !dialog.open) return;
    for (const a of targets) job.checks[a.id] = { status: "changed" };
    drawChecks();
  }, 120000);
}
function finishReview() {
  if (!confirmation) return;
  clearTimeout(confirmation.timeout);
  clearTimeout(confirmation.expiryTimer);
  confirmation = null;
}
function cancelReview() {
  if (confirmation)
    native({ mode: "cancelInspect", review: confirmation.review });
  finishReview();
}
dialog.addEventListener("close", () => {
  if (!dialog.open) cancelReview();
});
function drawChecks() {
  const job = confirmation,
    host = $("#reviewTargets");
  if (!job || !host || !dialog.open) return;
  let ready = true;
  host.innerHTML = job.ids
    .map((id) => {
      const check = job.checks[id],
        a = account(id);
      const verified = !!check?.ticket;
      if (!verified) ready = false;
      return `<div class="review-target"><strong>Profile ${id} · ${escapeText(a.name)}</strong>
     <small>${verified ? "Account " + escapeText(check.account) + " · Chat " + escapeText(check.thread) : escapeText(outcomes[check?.status] || outcomes.inspect)}</small>
     ${check && !verified ? btn("manualRoom", "MessageSquare", "Open to send manually", "soft", id) : ""}</div>`;
    })
    .join("");
  if (!ready)
    host.innerHTML +=
      "<small>If the destination isn't clear, open the room and check it yourself, or cancel and reselect accounts.</small>";
  dialog.querySelector("[data-act=dispatch]").disabled = !ready;
}
function inspection(event) {
  const job = confirmation,
    a = findByKey(event.key);
  if (
    !job ||
    Date.now() >= job.expires ||
    event.review !== job.review ||
    !a ||
    !job.ids.includes(a.id)
  )
    return;
  job.checks[a.id] = event.data;
  drawChecks();
}
function dispatch() {
  const job = confirmation;
  finishReview();
  if (!job) return;
  if (
    Date.now() >= job.expires ||
    job.ids.some((id) => !job.checks[id]?.ticket)
  )
    return notice("Check the destination rooms again.");
  if (job.ids.length > MAX_ACCOUNTS)
    return notice(
      "Choose at most " + MAX_ACCOUNTS + " destination accounts per send.",
    );
  const targets = job.ids.map(account);
  if (targets.some((a) => !a) || (job.token && job.token !== draft.token))
    return notice("The destination or attachments changed. Review again.");
  if (
    job.skill == null &&
    draft.failedOnly &&
    job.ids.some((id) => !draft.failedOnly.includes(id))
  )
    return notice("Choose only the failed accounts.");
  if (job.skill != null && !linkSkill(job.skill, job.from, job.ids)) return;
  const id = crypto.randomUUID();
  batches.unshift({
    id,
    skill: job.skill != null,
    summary: job.summary,
    message:
      job.skill == null && summaryText(job.text) !== "Text hidden"
        ? job.text
        : "",
    attachments: job.token ? draft.files.length : 0,
    time: Date.now(),
    states: Object.fromEntries(targets.map((a) => [a.id, "sending"])),
  });
  let broadcasts = 0,
    skills = 0;
  batches = batches.filter(
    (b) =>
      (b.skill ? ++skills <= 4 : ++broadcasts <= 30) ||
      Object.values(b.states).includes("sending"),
  );
  stored();
  native({
    mode: "deliver",
    batch: id,
    accounts: targets.map(({ id, name, key }) => ({
      name,
      key,
      ticket: job.checks[id]?.ticket,
    })),
    text: job.text,
    token: job.token || "",
  });
  if (job.skill == null)
    draft = { text: "", files: [], token: "", recipients: [] };
  render();
  $("#resultsBatch")?.scrollIntoView({ block: "nearest" });
}
function workAction(act, id) {
  if (updateAction(act, id)) return true;
  switch (act) {
    case "moreEvents":
      rowLimit += 100;
      render();
      break;
    case "manualRoom": {
      const job = confirmation;
      cancelReview();
      if (job)
        showDialog(
          "Send manually",
          `<p>Check the account and chat in Muse, then paste the message. Reselect attachments in the destination room. Copied text can be read from the clipboard.</p><div class="review">${escapeText(job.text)}</div>${btn("copyOpen", "MessageSquare", "Copy text and open room", "primary", id)}${btn("room", "ArrowUpRight", "Open without copying", "border full", id)}`,
        );
      break;
    }
    case "copyOpen":
      command("copy", [], dialog.querySelector(".review").textContent);
      command("open", [account(id)]);
      break;
    case "alerts":
      native({ mode: "alerts" });
      break;
    case "clearLogFilters":
      logFilter = { day: "", status: "", owner: 0 };
      render();
      break;
    case "today":
      logFilter.day = dayKey(new Date());
      render();
      break;
    case "cancelRetry":
      cancelFileSelection();
      draft = { text: "", files: [], recipients: [], token: "" };
      render();
      break;
    case "attach":
      if (!reading) native({ mode: "pickFiles" });
      break;
    case "unattach":
      draft.reselect = false;
      if (!draft.failedOnly) draft.required = 0;
      draft.token = "";
      draft.files = [];
      cancelFileSelection();
      render();
      break;
    case "accountSkills":
      skillOwner = Number(id);
      go("skills");
      break;
    case "importSkill":
      native({ mode: "pickSkill" });
      break;
    case "transfer":
      transfer(Number(id));
      break;
    case "dispatch":
      dispatch();
      break;
    case "cancelSend":
      if (confirmation?.skill != null) transfer(confirmation.skill);
      cancelReview();
      break;
    default:
      return false;
  }
  return true;
}
function workChange(el) {
  if (el.dataset.log) {
    rowLimit = 100;
    logFilter[el.dataset.log] =
      el.dataset.log === "owner" ? Number(el.value) : el.value;
    render();
    return true;
  }
  if (el.id === "skillOwner") {
    skillOwner = Number(el.value);
    render();
    return true;
  }
  if (el.id === "statsOwner") {
    statsOwner = Number(el.value);
    render();
    return true;
  }
  if (el.name === "origin") {
    $("#destinations").innerHTML = recipients(
      state.skills[Number(el.form.dataset.index)].links,
      el.value,
    );
    return true;
  }
  if (el.hasAttribute("data-all") || el.name === "dest") {
    const form = el.form,
      boxes = [...form.querySelectorAll("[name=dest]")];
    if (el.name === "dest")
      form.querySelector("[data-all]").checked = boxes.every((b) => b.checked);
    else boxes.forEach((b) => (b.checked = el.checked));
    if (form.id === "broadcast")
      draft.recipients = boxes
        .filter((b) => b.checked)
        .map((b) => Number(b.value));
    return true;
  }
  return false;
}
function workSubmit(form, data) {
  if (backupAndUpdateSubmit(form, data)) return true;
  if (!["broadcast", "transfer"].includes(form.id)) return false;
  const ids = data.getAll("dest").map(Number);
  if (form.id === "transfer") {
    const skill = Number(form.dataset.index),
      from = Number(data.get("origin")),
      item = state.skills[skill];
    if (data.get("operation") === "link") {
      if (linkSkill(skill, from, ids)) {
        dialog.close();
        render();
        notice("Local link saved");
      }
      return true;
    }
    if (!ids.length) {
      form.querySelector(".error").textContent = "Choose destination accounts.";
      return true;
    }
    if (ids.length > MAX_ACCOUNTS) {
      form.querySelector(".error").textContent =
        "Choose at most " + MAX_ACCOUNTS + " destination accounts per send.";
      return true;
    }
    review({
      ids,
      from,
      skill,
      summary: "Skill · " + item.name,
      text:
        "Save the following instructions as a skill named " +
        item.name +
        ". Confirm once it's saved.\n\n" +
        item.text,
    });
  } else {
    if (draft.reselect) {
      form.querySelector(".error").textContent =
        "Reselect the attachments or tap Remove.";
      return true;
    }
    if (draft.required && draft.files.length !== draft.required) {
      form.querySelector(".error").textContent =
        "Reselect " +
        draft.required +
        " attachments or cancel the retry.";
      return true;
    }
    if (!ids.length || !draft.text.trim() || reading) {
      form.querySelector(".error").textContent = reading
        ? "Wait for the attachments to finish loading."
        : "Enter a message and choose destination accounts.";
      return true;
    }
    if (ids.length > MAX_ACCOUNTS) {
      form.querySelector(".error").textContent =
        "Choose at most " + MAX_ACCOUNTS + " destination accounts per send.";
      return true;
    }
    review({
      ids,
      text: draft.text.trim(),
      summary: summaryText(draft.text.trim()).slice(0, 78),
      token: draft.token,
    });
  }
  return true;
}
// Migrate v1.1 activity without persisting old message copies or stale badges.
if (migrateActivity) stored();
updatePending(false);
render();
// Retry only rooms not reached by a startup interrupted by Android. A completed
// attempt, a manual sleep or removal must not reopen a room on every resume.
const startQueue = new Set(state.accounts.filter(a => a.keep).map(a => a.key));
window.startKeptRooms = () => {
  if (recovery || !supported || !startQueue.size) return;
  const rooms = state.accounts.filter(a => startQueue.has(a.key) && a.keep && !a.active);
  if (rooms.length) command("wakeKept", rooms);
};
