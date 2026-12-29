const $ = (s) => document.querySelector(s);
const escapeText = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name, size = 18) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
const btn = (act, ico, label, cls = "", id = "", size = 18) =>
  `<button class="${cls}" data-act="${act}" data-id="${id}">${ico ? icon(ico, size) : ""}${label}</button>`;
const tool = (act, ico, title, id = "", cls = "", size = 18) =>
  `<button class="tool ${cls}" title="${title}" aria-label="${title}" data-act="${act}" data-id="${id}">${icon(ico, size)}</button>`;
const navItems = {
  home: ["LayoutDashboard", "Overview"],
  monitor: ["Monitor", "Monitor Mode"],
  chat: ["MessagesSquare", "Chat Room"],
  broadcast: ["Send", "Broadcast"],
  stock: ["FolderOpen", "Content Stock"],
  approval: ["ShieldCheck", "Approvals"],
  log: ["History", "Daily Log"],
  stats: ["Activity", "Statistics"],
  diagnostics: ["MonitorCheck", "Diagnostics"],
  skills: ["Blocks", "Team Skills"],
  appearance: ["Settings", "Personalization"],
  settings: ["Settings", "Settings"],
};
const state = readConfig({
  name: "",
  dark: false,
  look: cleanLook(),
  view: "grid",
  sort: "default",
  panels: 2,
  next: 1,
  autoApprove: false,
  rules: {},
  accounts: [],
  stock: [],
  watched: [],
  skills: [
    {
      name: "Content Writer",
      text: "Help me write content. First ask about the audience, goal, and publishing channel. Then prepare three headlines and one draft with a call to action.",
    },
    {
      name: "Research Assistant",
      text: "Help me research the topic I give you. Summarize the key findings with sources and publication dates. Separate facts from assumptions and flag any unverified information.",
    },
  ],
});
let page = "home",
  filter = "all",
  timer;
const supported = Ruang.supported();
const command = (mode, accounts = [], text = "") =>
  Ruang.command(
    JSON.stringify({
      mode,
      accounts: accounts.map(({ key, name }) => ({ key, name })),
      text,
    }),
  );
state.accounts.forEach((a) => (a.active = false));
window.refreshSessions = (keys) => {
  let changed = false;
  for (const a of state.accounts) {
    const active = keys.includes(a.key);
    if (active !== a.active) {
      if (!active) {
        resetRoomStatus(a.key);
        diagnoses.delete(a.key);
        quotaLive.delete(a.key);
      }
      a.active = active;
      if (active) startQueue.delete(a.key);
      a.time = Date.now();
      changed = true;
    }
  }
  if (changed) {
    if (page === "diagnostics") checkRooms();
  }
  if (!dialog.open && changed && page !== "settings" && page !== "appearance") render();
};
window.goBack = () => {
  if (dialog.open) dialog.close();
  else if (document.body.classList.contains("expanded"))
    document.body.classList.remove("expanded");
  else if (page === "appearance") go("settings");
  else if (page !== "home") go("home");
  else return false;
  return true;
};
const dialog = $("dialog"),
  content = $("#content");
const account = (id) => state.accounts.find((a) => a.id === Number(id));
const portrait = (a, size = 46) => {
  const color = validAvatarColor(a?.avatarColor);
  if (photoValid(a?.photo)) {
    return `<img alt="" class="avatar${color ? " avatar-ring ring-" + color : ""}" width="${size}" height="${size}" src="${a.photo}">`;
  }
  if (color) {
    return `<span class="avatar avatar-swatch swatch-${color} av-${size}" aria-hidden="true">${escapeText(avatarInitials(a?.name))}</span>`;
  }
  return `<img alt="" class="avatar" width="${size}" height="${size}" src="assets/${Number(a?.pic) || 1}.webp">`;
};
function identity(a, size = 46, withStatus = false) {
  return `<div class="identity">${withStatus ? `<span class="face">${portrait(a, size)}${status(a)}</span>` : portrait(a, size)}<div class="truncate"><b>${escapeText(a.name)}</b><small>${escapeText(a.email || "muse.ai")}</small></div></div>`;
}
function status(a) {
  const label = a.active ? "Active" : "Asleep";
  return `<span class="presence ${a.active ? "active" : "asleep"}" role="img" aria-label="${label}" title="${label}">${a.active ? "" : icon("Moon", 13)}</span>`;
}
function relative(time) {
  const n = Math.max(0, Math.floor((Date.now() - time) / 60000));
  return n < 1
    ? "Just now"
    : n < 60
      ? n + " min ago"
      : n < 1440
        ? Math.floor(n / 60) + " hr ago"
        : Math.floor(n / 1440) + " days ago";
}
function save(removing = "", replace = false) {
  if (recovery) {
    notice("Restore the profile list in Settings first.");
    return false;
  }
  const config = JSON.stringify({ ...state, autoApprove: false, rules: {} });
  let success = false;
  try {
    if (replace) success = Ruang.replaceConfig(config);
    else if (removing && Ruang.saveRemoving) success = Ruang.saveRemoving(config, removing);
    else success = Ruang.save(config);
  } catch {}
  if (!success) {
    const msg =
      config.length > 2000000
        ? "Configuration storage limit exceeded. Trim your Skills or Content Stock."
        : "Your data hasn't been saved yet. Check your storage space.";
    problem("config", msg);
    const err = dialog.open && dialog.querySelector("form");
    if (err) {
      let label = err.querySelector(".error");
      if (!label) {
        label = document.createElement("p");
        label.className = "error";
        err.append(label);
      }
      label.textContent = msg;
    }
    notice(msg);
    return false;
  }
  problem("config", "");
  return true;
}
function notice(text) {
  clearTimeout(timer);
  $("#notice").textContent = text;
  $("#notice").classList.add("show");
  timer = setTimeout(() => $("#notice").classList.remove("show"), 2700);
}
function sidebar() {
  $("aside").innerHTML =
    `<div class="brand"><img alt="" src="assets/mark.svg">Ruang Muse${tool("nav", "X", "Close menu", "", "mobile")}</div>
 <div class="side-scroll"><h4>Main menu</h4>
 <nav>${Object.entries(navItems)
   .filter(([k]) => k !== "settings" && k !== "appearance")
   .map(([k, [ico, label]]) =>
     btn(
       "go",
       ico,
       label + (k === "approval" ? badge() : ""),
       page === k ? "selected" : "",
       k,
       19,
     ),
   )
   .join("")}</nav>
 <div class="side-rule"></div>
 <h4>My accounts ${tool("add", "Plus", "Add account", "", "", 17)}</h4>
 <div class="shortcuts">${state.accounts.map((a) => btn("room", "", portrait(a, 26) + `<span>${escapeText(a.name)}</span><i class="dot ${a.active ? "on" : ""}"></i>`, "", a.id)).join("")}</div></div>
 <div class="bottom">${btn("go", "Settings", "Settings", page === "settings" ? "selected" : "", "settings", 20)}
 <button class="profile" data-act="go" data-id="settings"><span class="avatar profile-icon">${icon("UserRound", 20)}</span><div class="truncate"><b>${escapeText(state.name || "My Profile")}</b><small>Version ${escapeText(appVersion)}</small></div>${icon("ChevronsUpDown", 16)}</button></div>`;
  $("header").innerHTML =
    `${tool("nav", "PanelLeft", "Open or close menu", "", "desktop", 20)}${tool("nav", "Menu", "Open menu", "", "mobile", 21)}<span class="bar"></span><span class="crumb">Workspace ${icon("ChevronRight", 15)}</span><strong>${navItems[page][1]}</strong>
 <button class="search" aria-label="Search accounts" data-act="search">${icon("Search", 17)}<span>Search accounts...</span><kbd>Ctrl K</kbd></button>
 ${tool("theme", state.dark ? "Sun" : "Moon", "Toggle theme", "", "", 20)}
 <button class="tool shield" aria-label="Approvals" data-act="go" data-id="approval">${icon("ShieldCheck", 20)}${badge()}</button>`;
}
function card(a) {
  return `<article class="card">
 <div class="card-head">${identity(a, 46, true)}${tool("more", "Ellipsis", "Options for " + escapeText(a.name), a.id, "more", 21)}</div>
 <div class="summary">${a.keep ? '<small class="keep-badge">☀ Kept awake</small>' : ""}${taskLine(a)}${quotaBlock(a)}</div>
 <div class="actions">${a.active ? btn("room", "", "Open Room " + icon("ArrowUpRight", 16), "soft", a.id) + tool("toggle", "Moon", "Put " + escapeText(a.name) + " to sleep", a.id, "border") : btn("toggle", "Sun", "Wake up", "border", a.id, 17) + tool("room", "MessageSquare", "Open room", a.id, "border")}</div>
 </article>`;
}
function home() {
  const all = state.accounts,
    on = all.filter((a) => a.active).length;
  const sortMode = validSortMode(state.sort);
  const filtered = all.filter(
    (a) => filter === "all" || a.active === (filter === "on"),
  );
  const list = sortAccounts(filtered, sortMode, work?.quotas);
  const filters = { all: "All statuses", on: "Active", off: "Asleep" };
  return `<div class="hero">
 <canvas id="sky" aria-hidden="true"></canvas>
 <div class="date">${icon("CalendarDays", 16)}<time></time></div>
 <h1></h1>
 <p>${all.length ? on + " of " + all.length + " rooms active · " + (all.length - on) + " asleep" : "Manage your Muse accounts in separate sessions."}</p>
 <div class="row">${btn("add", "Plus", "Add Account", "primary")}${btn("go", "Monitor", "Monitor Mode", "white", "monitor")}</div>
 </div>
 ${!supported ? '<article class="guide"><h3>Separate profiles are not available yet</h3><p>Update Android System WebView and Chrome in the Play Store, then reopen the app. Rooms stay locked until your device supports profile separation.</p></article>' : ""}
 <div class="section-head"><h2>My Accounts <span class="count">${list.length}</span></h2>
 <div class="section-controls">
 <div class="filter">${icon("SlidersHorizontal", 16)}<span>${filters[filter]}</span>${icon("ChevronDown", 15)}<select aria-label="Filter by status" id="filter">${Object.entries(
   filters,
 )
   .map(
     ([k, l]) =>
       `<option value="${k}" ${filter === k ? "selected" : ""}>${l}</option>`,
   )
   .join("")}</select></div>
 <div class="filter sort-control">${icon("ChevronsUpDown", 16)}<span>${SORT_MODES[sortMode]}</span>${icon("ChevronDown", 15)}<select aria-label="Sort accounts" id="sort">${Object.entries(
   SORT_MODES,
 )
   .map(
     ([k, l]) =>
       `<option value="${k}" ${sortMode === k ? "selected" : ""}>${l}</option>`,
   )
   .join("")}</select></div>
 <div class="switch">${tool("view", "LayoutGrid", "Card view", "grid", state.view === "grid" ? "chosen" : "", 17)}${tool("view", "List", "List view", "list", state.view === "list" ? "chosen" : "", 18)}</div></div></div>
 ${all.length > 1 ? `<div class="bulk">${on < all.length ? btn("wakeAll", "Sun", "Wake up all", "soft", "", 15) : ""}${on ? btn("sleepAll", "Moon", "Put all to sleep", "border", "", 15) : ""}</div>` : ""}
 <div class="accounts ${state.view}">${list.map(card).join("")}
 ${!all.length ? `<article class="guide"><span class="profile-icon">${icon("Users", 23)}</span><h3>Start with your first account</h3><p>Name the room, then sign in directly on muse.ai. Each account uses its own browser profile.</p>${btn("add", "Plus", "Add Account", "soft")}</article>` : filter === "all" ? btn("add", "", `<span class="add-circle">${icon("Plus", 23)}</span>Add Account`, "add-card") : list.length ? "" : empty("No accounts with this status.", btn("clear", "", "Show all", "soft"))}</div>`;
}
function empty(msg, action = "") {
  return `<div class="empty">${icon("CircleCheck", 28)}${msg}${action}</div>`;
}
function title(text, sub, action = "") {
  return `<div class="title"><div><h2>${text}</h2><p>${sub}</p></div>${action}</div>`;
}
function showDialog(title, html) {
  dialog.innerHTML = `<div class="dialog-head"><h2>${title}</h2>${tool("close", "X", "Close")}</div>${html}`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("input:not([type=radio]):not([type=checkbox])")?.focus();
}
function edit(a) {
  if (!a && state.accounts.length >= MAX_ACCOUNTS) {
    notice(
      "You've reached the maximum of " +
        MAX_ACCOUNTS +
        " accounts. Delete an unused account first.",
    );
    return;
  }
  dropStagedAvatar();
  const custom = photoValid(a?.photo);
  const selectedColor = validAvatarColor(a?.avatarColor);
  showDialog(
    a ? "Edit Account" : "Add Account",
    `<form id="edit" data-id="${a?.id || ""}">
 <p>Name and email only label the room on this device. You sign in directly on muse.ai.</p>
 <label>Account name<input required name="name" maxlength="32" placeholder="e.g. Design Team" value="${escapeText(a?.name || "")}"></label>
 <label>Email (optional)<input type="email" name="email" maxlength="90" placeholder="name@example.com" value="${escapeText(a?.email || "")}"></label>
 <strong>Avatar color</strong>
 <div class="color-palette" role="radiogroup" aria-label="Avatar color">
   <label class="color-choice" title="Default"><input type="radio" name="avatarColor" value="" aria-label="Default color" ${!selectedColor ? "checked" : ""}><span class="swatch-dot swatch-none" aria-hidden="true">${icon("X", 14)}</span></label>
   ${AVATAR_COLORS.map((c) => `<label class="color-choice" title="${c.label}"><input type="radio" name="avatarColor" value="${c.id}" aria-label="Color ${c.label}" ${selectedColor === c.id ? "checked" : ""}><span class="swatch-dot swatch-${c.id}" aria-hidden="true"></span></label>`).join("")}
 </div>
 <strong>Avatar</strong><div class="avatars">${Array.from({ length: 6 }, (_, j) => `<label><input type="radio" name="pic" value="${j + 1}" aria-label="Avatar ${j + 1}" ${!custom && (a?.pic || (state.accounts.length % 6) + 1) === j + 1 ? "checked" : ""}>${portrait({ pic: j + 1 }, 40)}</label>`).join("")}</div>
 <div class="photoPick"><label class="photoOption" ${custom ? "" : "hidden"}><input type="radio" name="pic" aria-label="Chosen photo" value="photo" ${custom ? "checked" : ""}><img class="avatar" alt="" width="40" height="40" ${custom ? 'src="' + a.photo + '"' : ""}></label>
 <button type="button" data-photo class="border">${icon("Image", 16)}Choose from gallery</button></div>
 <small class="error" role="alert"></small><button class="primary">${a ? "Save Changes" : "Save and Open Muse"}</button></form>`,
  );
}
function options(a) {
  showDialog(
    "Account Options",
    `<div class="option-head">${identity(a, 46, true)}</div><div class="options">
 ${btn("room", "MessageSquare", "Chat Room", "", a.id)}
 ${btn("keep","Sun",a.keep?"Stop keeping account awake":"Keep awake · max. 4","",a.id)}
 ${btn("accountSkills", "Blocks", "Account skills", "", a.id)}
 ${btn("checkAccount", "MonitorCheck", "Account diagnostics", "", a.id)}
 ${btn("edit", "Pencil", "Edit account", "", a.id)}
 ${btn("toggle", a.active ? "Moon" : "Sun", a.active ? "Put account to sleep" : "Wake up account", "", a.id)}
 ${btn("remove", "Trash2", "Delete account", "danger", a.id)}</div>`,
  );
}
function search(query = "") {
  const list = state.accounts.filter((a) =>
    (a.name + " " + a.email).toLowerCase().includes(query.trim().toLowerCase()),
  );
  $("#results").innerHTML =
    list
      .map((a) => btn("room", "", identity(a, 36, true), "", a.id))
      .join("") || "<p>No accounts found.</p>";
}
function monitor() {
  if (!state.accounts.length)
    return empty(
      "Add an account to get started.",
      btn("add", "Plus", "Add Account", "primary"),
    );
  const ids = state.watched.slice(0, state.panels);
  return (
    title(
      "Monitor Mode",
      "Choose up to four accounts. While monitoring, tap 1 Column or Grid to change the layout. Tap an account name to enlarge it.",
    ) +
    `<div class="row monitor-head"><div class="switch">${[2, 4].map((n) => btn("panels", n === 2 ? "Columns2" : "LayoutGrid", n + " accounts", state.panels === n ? "chosen" : "", n, 16)).join("")}</div>${btn("watch", "SlidersHorizontal", "Choose Accounts", "border")}</div>
 ${ids
   .map((id) => {
     const a = account(id);
     return `<article class="option-head">${identity(a, 38, true)}</article>`;
   })
   .join("")}
 ${ids.length ? btn("start", "Monitor", "Open Monitor Mode", "primary full") : ""}`
  );
}
function chat() {
  return (
    title(
      "Chat Room",
      "Choose an account to open Muse. Sign-in and conversations happen on the Muse site.",
    ) +
    `<div class="accounts grid">${state.accounts.map((a) => btn("room", "", identity(a, 38) + icon("ChevronRight"), "room-link", a.id)).join("")}
 ${btn("add", "Plus", "Add Account", "border")}</div>`
  );
}
function linksHistory() {
  const events = records(getJSON(() => Ruang.history())).reverse();
  return (
    title(
      "External links",
      "History of the last 50 decisions for links leading outside muse.ai. A prompt appears when you open a link.",
    ) +
    (events.length
      ? events
          .map((r) => {
            const a = state.accounts.find((t) => t.key === r.key);
            return `<article class="request"><div><b>${escapeText(a?.name || "Deleted account")}</b><p>${escapeText(r.host)}</p><small>${new Date(r.time).toLocaleString("en-US")}</small></div><strong>${r.allowed ? "Allowed" : "Denied"}</strong></article>`;
          })
          .join("")
      : empty("No permission requests yet."))
  );
}
function pickAccounts() {
  showDialog(
    "Choose Accounts",
    `<form id="watch"><p>Choose up to ${state.panels} accounts to monitor.</p>
 <div class="choices">${state.accounts.map((a) => `<label>${identity(a, 34)}<input type="checkbox" name="accounts" value="${a.id}" ${state.watched.slice(0, state.panels).includes(a.id) ? "checked" : ""}></label>`).join("")}</div>
 <small class="error" role="alert"></small><button class="primary">Save</button></form>`,
  );
}
function skillPage() {
  const matches = state.skills
    .map((item, i) => ({ ...item, i }))
    .filter(
      (item) =>
        !skillOwner ||
        item.from === skillOwner ||
        item.links?.includes(skillOwner),
    );
  return (
    title(
      "Team Skills",
      "One version of the instructions for all linked accounts. Send revisions to Muse when you're ready.",
      btn("skill", "Plus", "Add Skill", "primary"),
    ) +
    btn(
      "importSkill",
      "FolderOpen",
      "Import .md / .txt",
      "border import-skill",
    ) +
    `<label>Account skills<select id="skillOwner">${accountOptions(skillOwner, "All skills")}</select></label>` +
    collectionTools("skills") + '<small id="libraryCount"></small>' +
    (matches.length
      ? `<div class="panels">${matches
          .map(
            ({
              name,
              text,
              i,
            }) => `<article class="skill" data-entry="${i}"><div class="row">${icon("FileText", 22)}<h3>${escapeText(name)}</h3></div><p>${escapeText(text)}</p>
 ${skillLinks(i)}
 <div class="row">${tool("editSkill", "Pencil", "Edit skill", i)}${tool("deleteSkill", "Trash2", "Delete skill", i, "danger")}${btn("copySkill", "FileText", "Copy", "soft", i)}</div></article>`,
          )
          .join("")}</div>`
      : empty("No linked skills yet. Add or import instructions.")) +
    `<div id="resultsBatch">${deliveries()}</div>`
  );
}
function editSkill(i, imported) {
  const skill = state.skills[i] || imported;
  showDialog(
    i >= 0 ? "Edit Skill" : "Add Skill",
    `<form id="skill" data-index="${i}"><label>Name<input name="name" maxlength="50" required value="${escapeText(skill?.name || "")}"></label><label>Instructions<textarea name="text" maxlength="35000" required>${escapeText(skill?.text || "")}</textarea></label><label>Source<select name="owner">${accountOptions(i >= 0 ? skill?.from || 0 : skillOwner, "Team Skills")}</select></label><small class="error" role="alert"></small><button class="primary">Save</button></form>`,
  );
}
function settings() {
  return (
    title(
      "Settings",
      "Ruang Muse " +
        escapeText(appVersion) +
        " · An independent app for Android.",
    ) +
    `<article class="prefs"><form id="profile"><label>Display name<input name="name" maxlength="32" placeholder="Your name" value="${escapeText(state.name)}" required></label><button class="primary">Save</button></form>
 <div class="row settings-link">${btn("go","Sun","Appearance &amp; Personalization","soft full","appearance")}</div>
 <div class="row privacy">
   <button type="button" role="switch" data-act="screenshots" aria-checked="${Ruang.screenshotsAllowed()}" aria-describedby="capture-hint">
     Allow screenshots<span aria-hidden="true"></span>
   </button>
   <small id="capture-hint">Applies to all accounts and Monitor Mode. When on, screen content can also appear in screen recordings and the app preview.</small>
 </div>
 ${completionSettings()}
 <div class="row privacy"><button type="button" role="switch" aria-checked="${!!state.snippets}" data-act="snippets">Save task snippets<span aria-hidden="true"></span></button>
 <small>Optional, up to 110 characters per task on this device. Broadcast content and drafts aren't saved in new history. Avoid entering secrets.</small></div>
 <div class="row settings-link">${btn("wipe", "Trash2", "Delete activity history", "border")}</div>
 ${recovery ? btn("restore", "RefreshCw", "Restore local profiles", "soft full") : ""}
 ${backupSettingsSection()}
 ${updateSettingsSection()}
 <div class="row settings-link">${btn("go", "ShieldCheck", "Notifications and Approvals", "soft", "approval")}</div>
 <div class="row settings-link">${btn("go", "MonitorCheck", "Account & quota diagnostics", "border", "diagnostics")}</div>
 ${quotaDiagnosticSummary()}
 <div class="row">Separate WebView profiles <b>${supported ? "Supported" : "Not available yet"}</b></div>
 <div class="row"><p>Active status means the browser room is open. Sleeping closes the room and keeps the session data the site allows. To sign out of an account, use the sign-out menu in Muse.</p></div></article>`
  );
}
function render() {
  const focused = document.activeElement;
  const cursor =
    focused?.id === "broadcastText"
      ? [focused.selectionStart, focused.selectionEnd, focused.scrollTop]
      : null;
  const oldDetails = $(".history")?.open;
  applyLook();
  document.title = navItems[page][1] + " · Ruang Muse";
  sidebar();
  content.innerHTML = {
    home,
    monitor,
    chat,
    approval,
    broadcast,
    log: dailyLog,
    stats: statistics,
    diagnostics,
    skills: skillPage,
    stock: stockPage,
    settings,
    appearance,
  }[page]();
  if (page === "appearance") bindAppearance();
  startSky();
  filterCollection();
  if (cursor && $("#broadcastText")) {
    const area = $("#broadcastText");
    area.focus({ preventScroll: true });
    area.setSelectionRange(cursor[0], cursor[1]);
    area.scrollTop = cursor[2];
  }
  if (oldDetails && $(".history")) $(".history").open = true;

}
function go(to) {
  if (to === "appearance") beginLook();
  page = to;
  if (to === "diagnostics") checkRooms();
  filter = "all";
  document.body.classList.remove("expanded");
  window.scrollTo(0, 0);
  render();
}
function confirmAction(title, text, action, label, id = "") {
  showDialog(
    title,
    `<p>${text}</p><div class="row confirm">${btn("close", "", "Cancel", "border")}${btn(action, "", label, "red", id)}</div>`,
  );
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-photo]")) {
    avatarForm = $("#edit");
    native({ mode: "pickAvatar" });
    return;
  }
  const el = e.target.closest("[data-act]");
  if (!el) {
    if (e.target === dialog) {
      const b = dialog.getBoundingClientRect();
      if (
        e.clientX < b.left ||
        e.clientX > b.right ||
        e.clientY < b.top ||
        e.clientY > b.bottom
      )
        dialog.close();
    }
    return;
  }
  e.preventDefault();
  const { act, id } = el.dataset,
    a = account(id);
  if (dialog.open) dialog.close();
  if (act !== "nav") document.body.classList.remove("expanded");
  if(libraryAction(act,id) || activityAction(act,id,el)) return;
  if (workAction(act, id, el)) return;
  const before = { ...state, skills: state.skills.slice() };
  switch (act) {
    case "close":
      return;
    case "nav":
      document.body.classList.toggle(
        matchMedia("(max-width: 850px)").matches ? "expanded" : "collapsed",
      );
      return;
    case "go":
      if (id === "skills") skillOwner = 0;
      if (id === "diagnostics") focusRoom = 0;
      return go(id);
    case "room":
      a.time = Date.now();
      save();
      return command("open", [a]);
    case "screenshots": {
      const allow = el.getAttribute("aria-checked") !== "true";
      const saved = Ruang.setScreenshotsAllowed(allow);
      el.setAttribute("aria-checked", String(Ruang.screenshotsAllowed()));
      if (!saved) notice("Couldn't save your choice. Screenshots remain blocked.");
      return;
    }
    case "theme":
      if (page === "appearance") return toggleLook();
      state.look = { ...state.look, system: false };
      state.dark = !state.dark;
      break;
    case "view":
      state.view = id;
      break;
    case "clear":
      filter = "all";
      break;
    case "add":
      return edit();
    case "edit":
      return edit(a);
    case "more":
      return options(a);
    case "search":
      showDialog(
        "Search Accounts",
        '<input id="query" autocomplete="off" aria-label="Search by name or email" placeholder="Type a name or email..."><div id="results" class="options"></div>',
      );
      return search();
    case "toggle":
      return command(a.active ? "sleep" : "wake", [a]);
    case "start":
      return command(
        "monitor",
        state.watched.slice(0, state.panels).map(account),
      );
    case "remove":
      return confirmAction(
        "Delete account?",
        `The local profile for ${escapeText(a.name)} will be deleted. Session data cleanup may finish after the app restarts. The Muse account itself will remain.`,
        "delete",
        "Delete",
        id,
      );
    case "delete":
      state.accounts = state.accounts.filter((t) => t !== a);
      state.watched = state.watched.filter((i) => i !== a.id);
      if (save(a.key)) {
        if (state.accounts.length <= MAX_ACCOUNTS) problem("accountLimit", "");
        if (a.photo) native({ mode: "dropAvatar", name: a.photo });
        forgetWork(a);
        command("remove", [a]);
        notice("Local profile deleted");
      } else Object.assign(state, before);
      return render();
    case "watch":
      return pickAccounts();
    case "panels":
      state.panels = Number(id);
      break;
    case "skill":
      return editSkill(-1);
    case "editSkill":
      return editSkill(Number(id));
    case "deleteSkill":
      return confirmAction(
        "Delete skill?",
        "These instructions will be deleted from this device.",
        "dropSkill",
        "Delete",
        id,
      );
    case "dropSkill":
      state.skills.splice(Number(id), 1);
      break;
    case "copySkill":
      return command("copy", [], state.skills[Number(id)].text);
  }
  if (!save()) Object.assign(state, before);
  render();
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target,
    data = new FormData(form),
    id = Number(form.dataset.id),
    name = data.get("name")?.trim();
  const ids = data.getAll("accounts").map(Number);
  if (data.has("name") && !name) return form.elements.name.focus();
  if (e.submitter?.name) data.set(e.submitter.name, e.submitter.value);
  if (name && hasForbiddenNameChars(name)) {
    let error = form.querySelector(".error");
    if (!error) {
      error = document.createElement("p");
      error.className = "error";
      form.append(error);
    }
    error.textContent = "The name contains formatting characters that backups don't support.";
    return;
  }
  if(form.id==="stockForm") return saveStock(form,data);
  if (workSubmit(form, data)) return;
  const before = { ...state, skills: state.skills.slice() };
  switch (form.id) {
    case "edit": {
      const email = data.get("email").trim();
      if (email && !isValidEmailJS(email)) {
        form.querySelector(".error").textContent =
          "Enter a full email address like name@example.com, or leave this field empty.";
        return;
      }
      if (
        email &&
        state.accounts.some(
          (a) => a.id !== id && a.email.toLowerCase() === email.toLowerCase(),
        )
      )
        return ($(".error").textContent = "That email is already in use.");
      const custom = data.get("pic") === "photo";
      const photo = custom
        ? form.querySelector(".photoOption img").getAttribute("src")
        : "";
      if (custom && !photoValid(photo)) return;
      const attrs = {
        name,
        email,
        photo,
        pic: custom ? account(id)?.pic || 1 : Number(data.get("pic")),
        avatarColor: validAvatarColor(data.get("avatarColor")),
      };
      if (id) {
        const item = account(id),
          before = { ...item };
        Object.assign(item, attrs);
        if (!save()) {
          Object.assign(item, before);
          return;
        }
        if (stagedAvatar === photo) stagedAvatar = "";
        if (before.photo && before.photo !== photo)
          native({ mode: "dropAvatar", name: before.photo });
        dialog.close();
        render();
        notice("Account updated");
        return;
      } else {
        if (state.accounts.length >= MAX_ACCOUNTS) {
          const msg =
            "You've reached the maximum of " +
            MAX_ACCOUNTS +
            " accounts. Delete an unused account first.";
          $(".error").textContent = msg;
          notice(msg);
          return;
        }
        const newId = state.next++;
        const added = {
          ...attrs,
          id: newId,
          key: crypto.randomUUID(),
          backupId: crypto.randomUUID(),
          active: false,
          time: Date.now(),
        };
        state.accounts.push(added);
        if (state.watched.length < 4) state.watched.push(newId);
        filter = "all";
        if (!save()) {
          state.accounts.pop();
          state.next = newId;
          state.watched = state.watched.filter((v) => v !== newId);
          return;
        }
        if (stagedAvatar === photo) stagedAvatar = "";
        dialog.close();
        render();
        command("open", [added]);
        return;
      }
    }
    case "profile":
      state.name = name;

      break;
    case "watch":
      if (!ids.length || ids.length > state.panels)
        return ($(".error").textContent =
          "Choose 1 to " + state.panels + " accounts.");
      state.watched = ids;
      break;
    case "skill": {
      const text = data.get("text"),
        index = Number(form.dataset.index);
      if (!text.trim()) return form.elements.text.focus();
      if (text.length > BACKUP_LIMITS.maxSkillText || text.includes("\0"))
        return form.querySelector(".error").textContent = "The Skill content is invalid or too long.";
      if (duplicateEntry(state.skills,{name,text},index)) return form.querySelector(".error").textContent="These Skill instructions already exist.";
      if(index<0 && state.skills.length>=collectionMax) return form.querySelector(".error").textContent="Maximum of 100 Skills.";
      const from = Number(data.get("owner")) || 0;
      if (index < 0)
        state.skills.push({ name, text, from, links: [], revision: 1 });
      else {
        const item = state.skills[index];
        state.skills[index] = Object.assign({}, item, {
          name,
          text,
          from,
          links: (item.links || []).filter((id) => id !== from),
          revision: (item.revision || 1) + 1,
        });
      }
      break;
    }
  }
  if (!save()) {
    Object.assign(state, before);
    return;
  }
  if (form.id === "profile") notice("Name saved");
  dialog.close();
  render();
});
document.addEventListener("input", (e) => {
  if (e.target.id === "query") search(e.target.value);
  if (e.target.id === "broadcastText") draft.text = e.target.value;
});
document.addEventListener("change", (e) => {
  if (workChange(e.target)) return;
  if (e.target.id === "filter") {
    filter = e.target.value;
    render();
  }
  if (e.target.id === "sort") {
    const prev = state.sort;
    state.sort = validSortMode(e.target.value);
    if (!save()) state.sort = prev;
    render();
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!dialog.open) $(".search").click();
  }
  if (e.key === "Enter" && e.target.id === "query")
    $("#results button")?.click();
  if (e.key === "Escape") document.body.classList.remove("expanded");
});
setInterval(
  () =>
    !document.hidden &&
    document
      .querySelectorAll("[data-time]")
      .forEach((el) => (el.textContent = relative(Number(el.dataset.time)))),
  30000,
);
