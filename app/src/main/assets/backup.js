// Backup & restore (SAF + optional AES-GCM/PBKDF2 via native) and native update checker UI.
const BACKUP_LIMITS = {
  maxAccounts: MAX_ACCOUNTS,
  maxSkills: 100,
  maxWatched: 4,
  maxDisplayName: 32,
  maxAccountName: 32,
  maxAccountEmail: 90,
  maxSkillName: 50,
  maxSkillText: 35000,
  maxRevision: 100000,
  minPassword: 10,
  maxPassword: 128,
  allowedRules: ["time", "weather", "math"],
};

const UPDATE_JS_TIMEOUT_MS = 30000;

const SAFE_AVATAR_RE =
  /^avatar-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

const EMAIL_LOCAL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;
const EMAIL_LABEL_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const EMAIL_TLD_RE = /^[A-Za-z]{2,63}$/;

const isSafeAvatarName = (name) =>
  typeof name === "string" && SAFE_AVATAR_RE.test(name);

const hasControlChars = (s) => /[\u0000-\u001f\u007f]/.test(s);

const hasForbiddenNameChars = (s) =>
  typeof s === "string" &&
  /[\u0000-\u001f\u007f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]|\p{Cf}/u.test(
    s,
  );

function isValidEmailJS(email) {
  if (
    typeof email !== "string" ||
    !email ||
    email.length > BACKUP_LIMITS.maxAccountEmail ||
    hasForbiddenNameChars(email)
  ) {
    return false;
  }
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@") || at >= email.length - 3) {
    return false;
  }
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    !EMAIL_LOCAL_RE.test(local)
  ) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!EMAIL_LABEL_RE.test(label)) return false;
  }
  return EMAIL_TLD_RE.test(labels[labels.length - 1]);
}

function emptyResetRules() {
  const out = {};
  for (const key of BACKUP_LIMITS.allowedRules) out[key] = false;
  return out;
}

function buildExportPayloadWithStats(st) {
  const stats = {
    droppedAccounts: 0,
    droppedSkills: 0,
    droppedWatched: 0,
    truncatedFields: 0,
  };
  const clip = (val, max, keepSpaces = false) => {
    const trimmed = keepSpaces ? asString(val) : asString(val).trim();
    if (trimmed.length > max) {
      stats.truncatedFields++;
      return trimmed.slice(0, max);
    }
    return trimmed;
  };
  const rules = emptyResetRules();
  const rawAccounts = Array.isArray(st.accounts) ? st.accounts : [];
  if (rawAccounts.length > BACKUP_LIMITS.maxAccounts) {
    stats.droppedAccounts = rawAccounts.length - BACKUP_LIMITS.maxAccounts;
  }
  const accounts = rawAccounts.slice(0, BACKUP_LIMITS.maxAccounts).map((a) => ({
    id: a.id,
    backupId: validBackupId(a.backupId) && a.backupId !== a.key ? a.backupId : "",
    name: clip(a.name, BACKUP_LIMITS.maxAccountName),
    email: clip(a.email, BACKUP_LIMITS.maxAccountEmail),
    pic: Number.isInteger(a.pic) && a.pic >= 1 && a.pic <= 6 ? a.pic : 1,
    photo: isSafeAvatarName(a.photo) ? a.photo : "",
    avatarColor: validAvatarColor(a.avatarColor),
  }));
  const validIds = new Set(accounts.map((a) => a.id));
  const rawWatched = (Array.isArray(st.watched) ? st.watched : []).filter(
    (id) => validIds.has(id),
  );
  if (rawWatched.length > BACKUP_LIMITS.maxWatched) {
    stats.droppedWatched = rawWatched.length - BACKUP_LIMITS.maxWatched;
  }
  const watched = rawWatched.slice(0, BACKUP_LIMITS.maxWatched);

  const rawSkills = Array.isArray(st.skills) ? st.skills : [];
  if (rawSkills.length > BACKUP_LIMITS.maxSkills) {
    stats.droppedSkills = rawSkills.length - BACKUP_LIMITS.maxSkills;
  }
  const skills = rawSkills.slice(0, BACKUP_LIMITS.maxSkills).map((s) => {
    const from = validIds.has(s.from) ? s.from : 0;
    const links = Array.isArray(s.links)
      ? [...new Set(s.links.filter((id) => validIds.has(id) && id !== from))]
      : [];
    return {
      name: clip(s.name, BACKUP_LIMITS.maxSkillName),
      text: clip(s.text, BACKUP_LIMITS.maxSkillText, true),
      from,
      links,
      revision:
        Number.isInteger(s.revision) &&
        s.revision >= 1 &&
        s.revision <= BACKUP_LIMITS.maxRevision
          ? s.revision
          : 1,
    };
  });
  return {
    payload: {
      settings: {
        name: clip(st.name, BACKUP_LIMITS.maxDisplayName),
        dark: st.dark === true,
        view: st.view === "list" ? "list" : "grid",
        panels: st.panels === 4 ? 4 : 2,
        notifyDone: st.notifyDone === true,
        snippets: st.snippets === true,
        autoApprove: false,
        rules,
      },
      accounts,
      watched,
      skills,
    },
    stats,
  };
}

function buildExportPayload(st) {
  return buildExportPayloadWithStats(st).payload;
}

function validateBackupPayloadJS(raw) {
  if (!isRecord(raw)) return { ok: false, error: "Backup contents are invalid." };
  if (!isRecord(raw.settings))
    return { ok: false, error: "Backup settings section not found." };
  if (!Array.isArray(raw.accounts))
    return { ok: false, error: "Backup account list is invalid." };
  if (raw.accounts.length > BACKUP_LIMITS.maxAccounts) {
    return {
      ok: false,
      error:
        "Number of accounts exceeds the maximum limit (" +
        BACKUP_LIMITS.maxAccounts +
        ").",
    };
  }

  const accounts = [];
  const accountIds = new Set();
  const backupIds = new Set();
  const emails = new Set();
  for (let i = 0; i < raw.accounts.length; i++) {
    const a = raw.accounts[i];
    if (!isRecord(a))
      return { ok: false, error: "Account entry " + (i + 1) + " is invalid." };
    if (!Number.isSafeInteger(a.id) || a.id <= 0 || a.id > 1000000) {
      return { ok: false, error: "ID of account " + (i + 1) + " is invalid." };
    }
    if (accountIds.has(a.id))
      return { ok: false, error: "Duplicate account ID found in backup." };
    accountIds.add(a.id);

    if (typeof a.name !== "string" || hasForbiddenNameChars(a.name)) {
      return { ok: false, error: "Name of account " + (i + 1) + " is invalid." };
    }
    const name = a.name.trim();
    if (!name || name.length > BACKUP_LIMITS.maxAccountName) {
      return {
        ok: false,
        error:
          "Account name length must be 1-" +
          BACKUP_LIMITS.maxAccountName +
          " characters.",
      };
    }

    const rawEmail = a.email == null ? "" : a.email;
    if (typeof rawEmail !== "string" || hasForbiddenNameChars(rawEmail)) {
      return { ok: false, error: "Email of account " + (i + 1) + " is invalid." };
    }
    const email = rawEmail.trim();
    if (email && !isValidEmailJS(email)) {
      return {
        ok: false,
        error: "Email format of account " + (i + 1) + " is invalid.",
      };
    }
    if (email) {
      const lower = email.toLowerCase();
      if (emails.has(lower)) {
        return {
          ok: false,
          error: "Duplicate account email found in backup.",
        };
      }
      emails.add(lower);
    }

    if (!Number.isSafeInteger(a.pic) || a.pic < 1 || a.pic > 6) {
      return {
        ok: false,
        error: "Default avatar of account " + (i + 1) + " is invalid.",
      };
    }
    const rawPhoto = a.photo == null ? "" : a.photo;
    if (typeof rawPhoto !== "string") {
      return {
        ok: false,
        error: "Avatar file name of account " + (i + 1) + " is invalid.",
      };
    }
    if (rawPhoto !== "" && !isSafeAvatarName(rawPhoto)) {
      return { ok: false, error: "Unsafe avatar file name rejected." };
    }
    const backupId = a.backupId ?? "";
    if (backupId !== "" && (!validBackupId(backupId) || backupIds.has(backupId)))
      return { ok: false, error: "Backup profile ID is invalid or duplicated." };
    if (backupId) backupIds.add(backupId);
    const rawAvatarColor = a.avatarColor == null ? "" : a.avatarColor;
    if (typeof rawAvatarColor !== "string") {
      return {
        ok: false,
        error: "Avatar color of account " + (i + 1) + " is invalid.",
      };
    }
    if (rawAvatarColor !== "" && !AVATAR_COLOR_SET.has(rawAvatarColor)) {
      return {
        ok: false,
        error: "Avatar color choice of account " + (i + 1) + " is not recognized.",
      };
    }
    accounts.push({
      id: a.id,
      name,
      email,
      pic: a.pic,
      photo: rawPhoto,
      backupId,
      avatarColor: rawAvatarColor,
    });
  }

  const watched = [];
  if (raw.watched !== undefined && raw.watched !== null) {
    if (!Array.isArray(raw.watched))
      return { ok: false, error: "Backup watch list is invalid." };
    if (raw.watched.length > BACKUP_LIMITS.maxWatched) {
      return {
        ok: false,
        error:
          "Watch list exceeds the maximum limit (" +
          BACKUP_LIMITS.maxWatched +
          ").",
      };
    }
    const seen = new Set();
    for (const id of raw.watched) {
      if (!Number.isSafeInteger(id) || !accountIds.has(id)) {
        return {
          ok: false,
          error: "Watch list refers to a nonexistent account.",
        };
      }
      if (!seen.has(id)) {
        seen.add(id);
        watched.push(id);
      }
    }
  }

  const skills = [];
  if (raw.skills !== undefined && raw.skills !== null) {
    if (!Array.isArray(raw.skills))
      return { ok: false, error: "Backup Skill list is invalid." };
    if (raw.skills.length > BACKUP_LIMITS.maxSkills) {
      return {
        ok: false,
        error:
          "Number of Skills exceeds the maximum limit (" +
          BACKUP_LIMITS.maxSkills +
          ").",
      };
    }
    for (let i = 0; i < raw.skills.length; i++) {
      const s = raw.skills[i];
      if (!isRecord(s))
        return {
          ok: false,
          error: "Skill entry " + (i + 1) + " is invalid.",
        };
      if (typeof s.name !== "string" || hasForbiddenNameChars(s.name)) {
        return {
          ok: false,
          error: "Name of Skill " + (i + 1) + " is invalid.",
        };
      }
      const name = s.name.trim();
      if (!name || name.length > BACKUP_LIMITS.maxSkillName) {
        return {
          ok: false,
          error:
            "Skill name length must be 1-" +
            BACKUP_LIMITS.maxSkillName +
            " characters.",
        };
      }
      if (typeof s.text !== "string" || s.text.includes("\0")) {
        return {
          ok: false,
          error: "Contents of Skill " + (i + 1) + " is invalid.",
        };
      }
      const text = s.text;
      if (!text.trim() || text.length > BACKUP_LIMITS.maxSkillText) {
        return {
          ok: false,
          error:
            "Skill content length must be 1-" +
            BACKUP_LIMITS.maxSkillText +
            " characters.",
        };
      }
      const from = s.from == null ? 0 : s.from;
      if (!Number.isSafeInteger(from) || (from !== 0 && !accountIds.has(from))) {
        return {
          ok: false,
          error: "Source of Skill " + (i + 1) + " refers to a nonexistent account.",
        };
      }
      const revision = s.revision == null ? 1 : s.revision;
      if (
        !Number.isSafeInteger(revision) ||
        revision < 1 ||
        revision > BACKUP_LIMITS.maxRevision
      ) {
        return {
          ok: false,
          error: "Revision number of Skill " + (i + 1) + " is invalid.",
        };
      }
      const links = [];
      if (s.links !== undefined && s.links !== null) {
        if (!Array.isArray(s.links))
          return { ok: false, error: "Skill links are invalid." };
        if (s.links.length > BACKUP_LIMITS.maxAccounts) {
          return { ok: false, error: "Skill links exceed the account limit." };
        }
        const seenLinks = new Set();
        for (const lid of s.links) {
          if (!Number.isSafeInteger(lid) || !accountIds.has(lid)) {
            return {
              ok: false,
              error: "Skill links refer to a nonexistent account.",
            };
          }
          if (lid !== from && !seenLinks.has(lid)) {
            seenLinks.add(lid);
            links.push(lid);
          }
        }
      }
      skills.push({ name, text, from, links, revision });
    }
  }

  const st = raw.settings;
  const rawName = st.name == null ? "" : st.name;
  if (typeof rawName !== "string" || hasForbiddenNameChars(rawName)) {
    return {
      ok: false,
      error: "Display name in backup settings is invalid.",
    };
  }
  const displayName = rawName.trim();
  if (displayName.length > BACKUP_LIMITS.maxDisplayName) {
    return {
      ok: false,
      error: "Display name exceeds the allowed length limit.",
    };
  }
  if (st.view !== "grid" && st.view !== "list") {
    return { ok: false, error: "Backup display mode is invalid." };
  }
  if (st.panels !== 2 && st.panels !== 4) {
    return { ok: false, error: "Number of watch panels must be 2 or 4." };
  }
  for (const bKey of ["dark", "notifyDone", "snippets"]) {
    if (st[bKey] !== undefined && typeof st[bKey] !== "boolean") {
      return { ok: false, error: "Setting '" + bKey + "' must be a boolean." };
    }
  }
  if (st.rules !== undefined && st.rules !== null) {
    if (!isRecord(st.rules))
      return { ok: false, error: "Backup Auto Approve rules are invalid." };
    const entries = Object.entries(st.rules);
    if (entries.length > BACKUP_LIMITS.allowedRules.length) {
      return {
        ok: false,
        error: "Number of Auto Approve rules exceeds the limit.",
      };
    }
    for (const [k, v] of entries) {
      if (!BACKUP_LIMITS.allowedRules.includes(k) || typeof v !== "boolean") {
        return {
          ok: false,
          error: "Unrecognized Auto Approve rule in backup.",
        };
      }
    }
  }

  return {
    ok: true,
    value: {
      settings: {
        name: displayName,
        dark: st.dark === true,
        view: st.view,
        panels: st.panels,
        notifyDone: st.notifyDone === true,
        snippets: st.snippets === true,
        autoApprove: false, // Always forced off on import
        rules: emptyResetRules(), // All imported rules reset to false (never pre-armed)
      },
      accounts,
      watched,
      skills,
    },
  };
}

function collectOrphanAvatars(safeMap, accounts) {
  const used = new Set(
    accounts.map((a) => a.photo).filter(isSafeAvatarName),
  );
  const orphans = [];
  const seen = new Set();
  for (const mapped of Object.values(safeMap)) {
    if (isSafeAvatarName(mapped) && !used.has(mapped) && !seen.has(mapped)) {
      seen.add(mapped);
      orphans.push(mapped);
    }
  }
  return orphans;
}

function applyBackupPlan(
  currentState,
  rawPayload,
  strategy,
  avatarMap = {},
  uuidFn = () => crypto.randomUUID(),
) {
  if (strategy !== "merge" && strategy !== "replace") {
    return { ok: false, error: "Invalid restore mode." };
  }
  const checked = validateBackupPayloadJS(rawPayload);
  if (!checked.ok) return checked;
  const payload = checked.value;
  const safeMap = isRecord(avatarMap) ? avatarMap : {};
  const resolvePhoto = (photo) =>
    photo && isSafeAvatarName(safeMap[photo]) ? safeMap[photo] : "";
  const now = Date.now();

  if (strategy === "replace") {
    const idMap = new Map();
    const accounts = [];
    let nextId = 1;
    for (const a of payload.accounts) {
      const newId = nextId++;
      idMap.set(a.id, newId);
      accounts.push({
        id: newId,
        key: uuidFn(),
        backupId: a.backupId || crypto.randomUUID(),
        name: a.name,
        email: a.email,
        pic: a.pic,
        photo: resolvePhoto(a.photo),
        avatarColor: validAvatarColor(a.avatarColor),
        time: now,
        active: false,
      });
    }
    const watched = payload.watched
      .map((id) => idMap.get(id))
      .filter(Boolean)
      .slice(0, BACKUP_LIMITS.maxWatched);
    const skills = payload.skills.map((s) => ({
      name: s.name,
      text: s.text,
      from: s.from ? idMap.get(s.from) || 0 : 0,
      links: [...new Set(s.links.map((id) => idMap.get(id)))].filter((id) => id && id !== idMap.get(s.from)),
      revision: s.revision,
    }));
    const removedKeys = (currentState.accounts || []).map((a) => a.key);
    const removedAvatars = (currentState.accounts || [])
      .map((a) => a.photo)
      .filter(isSafeAvatarName);
    const orphanAvatars = collectOrphanAvatars(safeMap, accounts);
    return {
      ok: true,
      nextState: {
        ...currentState,
        name: payload.settings.name,
        dark: payload.settings.dark,
        view: payload.settings.view,
        panels: payload.settings.panels,
        notifyDone: payload.settings.notifyDone,
        snippets: payload.settings.snippets,
        snippetSince: payload.settings.snippets ? now : 0,
        autoApprove: false,
        rules: emptyResetRules(),
        accounts,
        watched,
        skills,
        next: nextId,
      },
      removedKeys,
      removedAvatars,
      orphanAvatars,
      addedAccounts: accounts.length,
      skippedAccounts: 0,
      addedSkills: skills.length,
    };
  }

  // Never infer identity from a display name, avatar, or numeric ID.
  const existingAccounts = (currentState.accounts || []).map((a) => ({ ...a }));
  const existingByEmail = new Map();
  const existingById = new Map();
  for (const a of existingAccounts) {
    const email = asString(a.email).trim().toLowerCase();
    if (email) existingByEmail.set(email, a);
    if (a.backupId) existingById.set(a.backupId, a);
  }
  let nextId = existingAccounts.reduce(
    (m, a) => Math.max(m, a.id + 1),
    Number.isSafeInteger(currentState.next) ? currentState.next : 1,
  );
  const idMap = new Map();
  let addedAccounts = 0;
  let skippedAccounts = 0;
  const accounts = existingAccounts.slice();

  for (const a of payload.accounts) {
    const emailLower = a.email.toLowerCase();
    const byEmail = emailLower && existingByEmail.get(emailLower);
    const byId = a.backupId && existingById.get(a.backupId);
    const match = byId || byEmail;
    if (match) {
      if ((byId && byEmail && byId !== byEmail) ||
          (byId && emailLower && byId.email && byId.email.toLowerCase() !== emailLower) ||
          [...idMap.values()].includes(match.id)) {
        return { ok: false, error: "Profile identities conflict. Check the email and backup data before merging." };
      }
      idMap.set(a.id, match.id);
      skippedAccounts++;
      continue;
    }
    if (accounts.length >= BACKUP_LIMITS.maxAccounts) {
      return {
        ok: false,
        error:
          "Total accounts after merging exceeds the maximum limit (" +
          BACKUP_LIMITS.maxAccounts +
          "). Delete some accounts or use Replace mode.",
      };
    }
    const newId = nextId++;
    const resolvedPhoto = resolvePhoto(a.photo);
    const created = {
      id: newId,
      key: uuidFn(),
      backupId: a.backupId || crypto.randomUUID(),
      name: a.name,
      email: a.email,
      pic: a.pic,
      photo: resolvedPhoto,
      avatarColor: validAvatarColor(a.avatarColor),
      time: now,
      active: false,
    };
    idMap.set(a.id, newId);
    if (emailLower) existingByEmail.set(emailLower, created);
    existingById.set(created.backupId, created);
    accounts.push(created);
    addedAccounts++;
  }

  const existingSkills = (currentState.skills || []).map((s) => ({
    ...s,
    links: Array.isArray(s.links) ? s.links.slice() : [],
  }));
  const skillKeys = new Set(existingSkills.map((s) => s.name + "\0" + s.text));
  const skills = existingSkills.slice();
  let addedSkills = 0;
  for (const s of payload.skills) {
    const sig = s.name + "\0" + s.text;
    if (skillKeys.has(sig)) continue;
    if (skills.length >= BACKUP_LIMITS.maxSkills) {
      return {
        ok: false,
        error:
          "Total Skills after merging exceeds the maximum limit (" +
          BACKUP_LIMITS.maxSkills +
          ").",
      };
    }
    skillKeys.add(sig);
    skills.push({
      name: s.name,
      text: s.text,
      from: s.from ? idMap.get(s.from) || 0 : 0,
      links: [...new Set(s.links.map((id) => idMap.get(id)))].filter((id) => id && id !== idMap.get(s.from)),
      revision: s.revision,
    });
    addedSkills++;
  }

  // Map payload.watched via idMap (never silently auto-watch non-watched accounts).
  const watched = (currentState.watched || []).slice();
  for (const oldId of payload.watched) {
    if (watched.length >= BACKUP_LIMITS.maxWatched) break;
    const mappedId = idMap.get(oldId);
    if (mappedId && !watched.includes(mappedId)) watched.push(mappedId);
  }

  const orphanAvatars = collectOrphanAvatars(safeMap, accounts);

  return {
    ok: true,
    nextState: {
      ...currentState,
      name: currentState.name || payload.settings.name,
      autoApprove: false, // Always disabled after backup import
      rules: emptyResetRules(), // All rules reset to false (never pre-armed)
      accounts,
      watched,
      skills,
      next: nextId,
    },
    removedKeys: [],
    removedAvatars: [],
    orphanAvatars,
    addedAccounts,
    skippedAccounts,
    addedSkills,
  };
}

let backupSession = null;
let updateTimeoutId = null;
let updateInfo = {
  checking: false,
  status: "idle",
  current: appVersion,
  latest: "",
  url: "",
  message: "",
};

function backupSettingsSection() {
  return `<div class="settings-section">
    <h3>Backup &amp; Restore</h3>
    <p>Export your account list (name, email label, avatar), Team Skills, and settings to a versioned JSON file (5 MB file limit: max. 50 accounts, 100 Skills, local avatar &le; 128 KB/account).</p>
    <small class="backup-warn"><b>Login sessions and cookies are not backed up</b> because they are not portable and are dangerous to export. After restoring, log in again to each Muse account.</small>
    <div class="row settings-actions">
      ${btn("backupExport", "Archive", "Export Backup", "soft")}
      ${btn("backupImport", "FolderOpen", "Restore Backup", "border")}
    </div>
  </div>`;
}

function updateSettingsSection() {
  let summary = "Check whether a newer Ruang Muse release is available on GitHub.";
  if (updateInfo.status === "checking") {
    summary = "Checking for the latest version on GitHub…";
  } else if (updateInfo.status === "upToDate") {
    summary =
      "The app is already up to date (v" +
      escapeText(updateInfo.current || appVersion) +
      (updateInfo.latest
        ? " · GitHub release v" + escapeText(updateInfo.latest)
        : "") +
      ").";
  } else if (updateInfo.status === "available") {
    summary =
      "New version available: v" +
      escapeText(updateInfo.latest) +
      " (installed v" +
      escapeText(updateInfo.current || appVersion) +
      ").";
  } else if (updateInfo.status === "error") {
    summary = escapeText(updateInfo.message || "Failed to check for updates.");
  }
  return `<div class="settings-section">
    <div class="between"><h3>App Update</h3><small>v${escapeText(appVersion)}</small></div>
    <p class="${updateInfo.status === "error" ? "danger" : updateInfo.status === "available" ? "done" : ""}">${summary}</p>
    <div class="row settings-actions">
      ${btn("checkUpdate", "RefreshCw", updateInfo.checking ? "Checking…" : "Check for updates", "soft")}
      ${updateInfo.status === "available" && updateInfo.url ? btn("openRelease", "SquareArrowOutUpRight", "Open release page", "primary") : ""}
    </div>
    <small>Checking runs in native Android (the dashboard stays offline). Installation is done manually from the release page.</small>
  </div>`;
}

function showExportDialog() {
  const invalid = state.accounts.find(a => a.email && !isValidEmailJS(a.email));
  if (invalid) {
    showDialog(
      "Check email before exporting",
      "<p>Fix or clear the email label for profile " + invalid.id +
      " (" + escapeText(invalid.name) + "), then choose Export Backup again.</p>" +
      btn("edit", "", "Edit account", "primary", invalid.id),
    );
    return;
  }
  showDialog(
    "Export Backup",
    `<form id="backupExportForm">
      <p>The file contains your account list (name, email label, avatar), Team Skills, and settings. Total file limit <b>5 MB</b> (max. 50 accounts, 100 Skills, local avatar &le; 128 KB/account). <b>Login sessions and cookies are not exported</b>; after restoring, log in again to each account.</p>
      <label>Encryption password (recommended, AES-GCM + PBKDF2 600,000 iterations)
        <input type="password" name="password" autocomplete="new-password" maxlength="128" placeholder="At least 10 characters (leave blank for no password)">
      </label>
      <label>Repeat password
        <input type="password" name="confirm" autocomplete="new-password" maxlength="128" placeholder="Repeat password">
      </label>
      <small class="backup-warn">If the password is left blank, the JSON file is saved <b>without encryption</b> and its contents can be read by anyone who has the file.</small>
      <label class="backup-check"><input type="checkbox" name="allowPlain"><span>I understand the risk of saving without a password</span></label>
      <small class="error" role="alert"></small>
      <div class="row confirm">${btn("close", "", "Cancel", "border")}<button class="primary">Save File</button></div>
    </form>`,
  );
}

function showDecryptDialog(importId, errMsg = "") {
  backupSession = { kind: "decrypt", importId };
  showDialog(
    "Encrypted Backup",
    `<form id="backupDecryptForm" data-import-id="${escapeText(importId)}">
      <p>This backup file is protected with AES-GCM encryption. Enter the password to open it.</p>
      <label>Backup password
        <input type="password" name="password" required autocomplete="off" maxlength="128" placeholder="Enter password">
      </label>
      <small class="error" role="alert">${escapeText(errMsg)}</small>
      <div class="row confirm">${btn("backupCancel", "", "Cancel", "border")}<button class="primary">Open Backup</button></div>
    </form>`,
  );
}

function ruleLabel(key) {
  return (typeof categories === "object" && categories[key]) || key;
}

function showPreviewDialog(ev) {
  backupSession = { kind: "preview", importId: ev.importId, preview: ev };

  const detailedAccounts = Array.isArray(ev.accounts) ? ev.accounts : null;
  const fallbackNames = Array.isArray(ev.accountNames) ? ev.accountNames : [];
  const shownAccounts = detailedAccounts
    ? detailedAccounts.map((a) =>
        a.email
          ? escapeText(a.name) + " (" + escapeText(a.email) + ")"
          : escapeText(a.name),
      )
    : fallbackNames.map(escapeText);
  const extraAccounts = Math.max(
    0,
    (Number(ev.accountsCount) || 0) - shownAccounts.length,
  );
  const accountLine = shownAccounts.length
    ? shownAccounts.join(", ") +
      (extraAccounts > 0 ? " and " + extraAccounts + " more" : "")
    : "No accounts";

  const skillList = Array.isArray(ev.skillNames) ? ev.skillNames : [];
  const extraSkills = Math.max(
    0,
    (Number(ev.skillsCount) || 0) - skillList.length,
  );
  const skillLine = skillList.length
    ? skillList.map(escapeText).join(", ") +
      (extraSkills > 0 ? " and " + extraSkills + " more" : "")
    : "No Skills";

  const s = isRecord(ev.settings) ? ev.settings : null;
  const settingsLine = s
    ? [
        s.name ? "Name: " + escapeText(s.name) : "Name: (empty)",
        "Theme: " + (s.dark ? "Dark" : "Light"),
        "View: " + (s.view === "list" ? "List" : "Grid"),
        "Panels: " + (s.panels === 4 ? "4" : "2"),
        "Completion notifications: " + (s.notifyDone ? "Yes" : "No"),
        "Snippets: " + (s.snippets ? "Yes" : "No"),
      ].join(" · ")
    : "Follows the file (Replace mode)";

  const fileRules = Array.isArray(ev.fileActiveRules)
    ? ev.fileActiveRules.filter((k) => BACKUP_LIMITS.allowedRules.includes(k))
    : [];
  const localActiveRules = BACKUP_LIMITS.allowedRules.filter(
    (k) => state.rules?.[k] === true,
  );
  let rulesChangeLine =
    "All Auto Approve rules will be reset to inactive (safe).";
  if (fileRules.length || localActiveRules.length) {
    const parts = [];
    if (fileRules.length) {
      parts.push(
        "active in file: " + fileRules.map((k) => escapeText(ruleLabel(k))).join(", "),
      );
    }
    if (localActiveRules.length) {
      parts.push(
        "active on device: " +
          localActiveRules.map((k) => escapeText(ruleLabel(k))).join(", "),
      );
    }
    rulesChangeLine =
      "Rules changed → all reset to inactive (" + parts.join("; ") + ").";
  }

  showDialog(
    "Restore Backup",
    `<form id="backupPreviewForm" data-import-id="${escapeText(ev.importId)}">
      <div class="backup-summary">
        <div><b>${Number(ev.accountsCount) || 0}</b> accounts · <b>${Number(ev.skillsCount) || 0}</b> Skills${ev.avatarsCount ? " · <b>" + Number(ev.avatarsCount) + "</b> avatar" : ""}</div>
        <small><b>Accounts:</b> ${accountLine}</small>
        <small><b>Skills:</b> ${skillLine}</small>
        <small><b>File settings:</b> ${settingsLine}</small>
        <small><b>Auto Approve rules:</b> ${rulesChangeLine}</small>
        <small><b>File status:</b> ${ev.encrypted ? "Encrypted (AES-GCM)" : "Unencrypted"}${ev.exportedAt ? " · " + escapeText(ev.exportedAt) : ""}</small>
      </div>
      <small class="backup-warn"><b>Login sessions and cookies are not backed up.</b> After restoring, log in again to each Muse account. <b>Imported Auto Approve and all its rules are always off.</b></small>
      <fieldset class="backup-modes">
        <legend>Restore method</legend>
        <label class="backup-mode"><input type="radio" name="strategy" value="merge" checked><span><b>Merge with current data</b><small>Accounts and login sessions already on this device remain intact. Profiles are matched by backup ID or email. Profiles without an email from a different old file may be added as new profiles.</small></span></label>
        <label class="backup-mode"><input type="radio" name="strategy" value="replace"><span><b>Replace profiles and settings</b><small>Deletes the current account list, settings, and Skills on this device, then replaces them with the backup contents. Content Stock is kept. Android will ask for confirmation.</small></span></label>
      </fieldset>
      <small class="error" role="alert"></small>
      <div class="row confirm">${btn("backupCancel", "", "Cancel", "border")}<button class="primary">Continue</button></div>
    </form>`,
  );
}

function showReplaceConfirmDialog(importId) {
  backupSession = { kind: "confirmReplace", importId };
  showDialog(
    "Replace profiles and settings?",
    `<form id="backupReplaceConfirmForm" data-import-id="${escapeText(importId)}">
      <p>All accounts, settings, and Skills currently on this device will be replaced with the backup file contents. Local history will be deleted and all old rooms closed. Deleting old login data requires separate confirmation.</p>
      <p>After restoring, log in again to each Muse account. All permission requests must be reviewed individually.</p>
      <div class="row confirm">${btn("backupCancel", "", "Cancel", "border")}<button class="red">Yes, Replace Everything</button></div>
    </form>`,
  );
}

function applyCommittedBackup(ev) {
  const prevState = JSON.stringify(state);
  const prevRecovery = recovery;
  const plan = applyBackupPlan(state, ev.data, ev.mode, ev.avatarMap || {});
  if (!plan.ok) {
    for (const f of Object.values(ev.avatarMap || {})) {
      if (isSafeAvatarName(f)) native({ mode: "dropAvatar", name: f });
    }
    notice(plan.error);
    return;
  }

  Object.assign(state, plan.nextState);
  state.autoApprove = false;
  state.rules = emptyResetRules();
  recovery = false;
  if (!save("", ev.mode === "replace")) {
    Object.assign(state, JSON.parse(prevState));
    recovery = prevRecovery;
    for (const f of Object.values(ev.avatarMap || {})) {
      if (isSafeAvatarName(f)) native({ mode: "dropAvatar", name: f });
    }
    notice("Failed to save the restored backup.");
    return;
  }

  // Clean up orphan avatars (e.g. skipped accounts during merge).
  for (const orphan of plan.orphanAvatars || []) {
    if (isSafeAvatarName(orphan)) native({ mode: "dropAvatar", name: orphan });
  }

  problem("restore", "");
  if (state.accounts.length <= MAX_ACCOUNTS) problem("accountLimit", "");
  if (ev.mode === "replace") {
    cancelReview();
    skillOwner = statsOwner = focusRoom = logFilter.owner = 0;
    roomStatus.clear();
    startQueue.clear();
    requests.clear();
    pending.clear();
    privateRuns.clear();
    liveTasks.clear();
    diagnoses.clear();
    notified.clear();
    quotaLive.clear();
    draft = { text: "", recipients: [], token: "", files: [] };
    cancelFileSelection();
    updatePending();
    Object.assign(work, {
      events: [],
      last: {},
      sessions: {},
      batches: [],
      quotas: {},
    });
    batches = [];
    problem("recoverLog", "");
    problem("work", "");
    native({
      mode: "replaceProfiles",
      keys: plan.removedKeys,
      avatars: plan.removedAvatars,
    });
  }

  render();
  const skipped =
    plan.skippedAccounts > 0
      ? " (" + plan.skippedAccounts + " skipped because they already exist)"
      : "";
  notice(
    "Backup restored: " +
      plan.addedAccounts +
      " accounts" +
      skipped +
      ", " +
      plan.addedSkills +
      " Skills. Log in again for new profiles. All approvals are manual.",
  );
}

function clearUpdateTimeout() {
  if (updateTimeoutId != null) {
    clearTimeout(updateTimeoutId);
    updateTimeoutId = null;
  }
}

function backupAndUpdateAction(act, id) {
  switch (act) {
    case "checkUpdate":
      if (updateInfo.checking) return true;
      updateInfo = {
        ...updateInfo,
        checking: true,
        status: "checking",
        message: "Checking for the latest version on GitHub…",
      };
      clearUpdateTimeout();
      updateTimeoutId = setTimeout(() => {
        updateTimeoutId = null;
        if (!updateInfo.checking) return;
        updateInfo = {
          ...updateInfo,
          checking: false,
          status: "error",
          message:
            "Update check timed out (30 seconds). Check your connection and try again.",
        };
        if (page === "settings" && !dialog.open) render();
        notice(updateInfo.message);
      }, UPDATE_JS_TIMEOUT_MS);
      if (page === "settings") render();
      native({ mode: "checkUpdate" });
      return true;
    case "openRelease":
      if (updateInfo.url)
        native({ mode: "openReleaseUrl", url: updateInfo.url });
      return true;
    case "backupExport":
      showExportDialog();
      return true;
    case "backupImport":
      native({ mode: "importBackup" });
      return true;
    case "backupCancel":
      backupSession = null;
      native({ mode: "cancelBackup" });
      return true;
    default:
      return false;
  }
}

function backupAndUpdateSubmit(form, data) {
  if (form.id === "backupExportForm") {
    const password = String(data.get("password") || "");
    const confirm = String(data.get("confirm") || "");
    const allowPlain = data.get("allowPlain") === "on";
    const err = form.querySelector(".error");
    if (password || confirm) {
      if (password.length < BACKUP_LIMITS.minPassword) {
        err.textContent =
          "Password must be at least " + BACKUP_LIMITS.minPassword + " characters.";
        return true;
      }
      if (password.length > BACKUP_LIMITS.maxPassword) {
        err.textContent =
          "Password must be at most " + BACKUP_LIMITS.maxPassword + " characters.";
        return true;
      }
      if (/^\s+$/.test(password)) {
        err.textContent = "Password cannot consist only of spaces.";
        return true;
      }
      if (password !== confirm) {
        err.textContent = "Password confirmation does not match.";
        return true;
      }
    } else if (!allowPlain) {
      err.textContent =
        "Enter an encryption password or check the confirmation to save without a password.";
      return true;
    }
    // Migrate old profiles once. Session keys are never used as backup IDs.
    const migrated = new Map();
    for (const a of state.accounts) {
      if (!validBackupId(a.backupId) || a.backupId === a.key) {
        migrated.set(a, a.backupId);
        a.backupId = crypto.randomUUID();
      }
    }
    if (migrated.size && !save()) {
      for (const [a, prior] of migrated) a.backupId = prior;
      err.textContent = "Failed to save backup IDs. Try again once storage is available.";
      return true;
    }
    const { payload, stats } = buildExportPayloadWithStats(state);
    const check = validateBackupPayloadJS(payload);
    if (!check.ok) {
      err.textContent = check.error + " Fix the local data before exporting.";
      return true;
    }
    form.reset();
    dialog.close();
    notice(
      password
        ? "Encrypting and preparing the backup file…"
        : "Preparing the unencrypted backup file…",
    );
    native({ mode: "exportBackup", payload, password, meta: stats });
    return true;
  }
  if (form.id === "backupDecryptForm") {
    const importId = form.dataset.importId || "";
    const password = String(data.get("password") || "");
    const err = form.querySelector(".error");
    if (!password) {
      err.textContent = "Enter the backup password.";
      return true;
    }
    if (password.length > BACKUP_LIMITS.maxPassword) {
      err.textContent =
        "Password must be at most " + BACKUP_LIMITS.maxPassword + " characters.";
      return true;
    }
    err.textContent = "Decrypting…";
    form.querySelector("button.primary").disabled = true;
    form.reset();
    native({ mode: "decryptBackup", importId, password });
    return true;
  }
  if (form.id === "backupPreviewForm") {
    const importId = form.dataset.importId || "";
    const strategy = data.get("strategy") === "replace" ? "replace" : "merge";
    if (strategy === "replace") {
      showReplaceConfirmDialog(importId);
      return true;
    }
    backupSession = null;
    dialog.close();
    native({ mode: "commitBackup", importId, strategy: "merge" });
    notice("Restoring backup…");
    return true;
  }
  if (form.id === "backupReplaceConfirmForm") {
    const importId = form.dataset.importId || "";
    backupSession = null;
    dialog.close();
    native({ mode: "commitBackup", importId, strategy: "replace" });
    notice("Restoring backup…");
    return true;
  }
  return false;
}

function handleFeature13Event(event) {
  switch (event.kind) {
    case "updateResult":
      clearUpdateTimeout();
      updateInfo = {
        checking: false,
        status: event.status || "error",
        current: event.current || appVersion,
        latest: event.latest || "",
        url: event.url || "",
        name: event.name || "",
        publishedAt: event.publishedAt || "",
        message: event.message || "",
      };
      if (page === "settings" && !dialog.open) render();
      if (event.status === "available") {
        if (!dialog.open) {
          showDialog(
            "Update available",
            `<p>Ruang Muse <b>v${escapeText(updateInfo.latest)}</b> is available on GitHub Releases (installed version: v${escapeText(updateInfo.current)}).</p>
            <p>Download and install the update manually from the official release page.</p>
            <div class="row confirm">${btn("close", "", "Close", "border")}${btn("openRelease", "SquareArrowOutUpRight", "Open release page", "primary")}</div>`,
          );
        } else {
          notice("New version available: v" + updateInfo.latest);
        }
      } else if (event.status === "upToDate") {
        notice("The app is already up to date (v" + updateInfo.current + ").");
      } else {
        notice(updateInfo.message || "Failed to check for updates.");
      }
      return true;
    case "backupExported":
      notice(
        event.message ||
          (event.ok ? "Backup saved successfully." : "Backup export failed."),
      );
      return true;
    case "backupNeedPassword":
      showDecryptDialog(event.importId, "");
      return true;
    case "backupPasswordError":
      showDecryptDialog(
        event.importId,
        event.message || "Incorrect password or damaged backup file.",
      );
      return true;
    case "backupPreview":
      showPreviewDialog(event);
      return true;
    case "backupReadyApply":
      backupSession = null;
      applyCommittedBackup(event);
      return true;
    case "backupError":
      backupSession = null;
      if (dialog.open && $("#backupDecryptForm, #backupPreviewForm"))
        dialog.close();
      notice(event.message || "Failed to process the backup file.");
      return true;
    default:
      return false;
  }
}

dialog.addEventListener("close", () => {
  if (dialog.open) return;
  for (const field of dialog.querySelectorAll("input[type=password]")) field.value = "";
  if (backupSession) {
    backupSession = null;
    native({ mode: "cancelBackup" });
  }
});
