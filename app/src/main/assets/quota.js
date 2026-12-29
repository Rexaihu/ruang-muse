// Local quota sanitization/formatting, radar status derivation, avatar color palette,
// and quota-aware account sorting. Pure local logic, zero network access.
const AVATAR_COLORS = [
  { id: "violet", label: "Ungu" },
  { id: "indigo", label: "Nila" },
  { id: "plum", label: "Plum" },
  { id: "slate", label: "Batu" },
  { id: "teal", label: "Toska" },
  { id: "rose", label: "Mawar" },
];
const AVATAR_COLOR_SET = new Set(AVATAR_COLORS.map((c) => c.id));

function validAvatarColor(value) {
  return typeof value === "string" && AVATAR_COLOR_SET.has(value) ? value : "";
}

function avatarInitials(name) {
  const clean = String(name || "")
    .trim()
    .replace(/\s+/g, " ");
  if (!clean) return "M";
  const parts = clean.split(" ").filter(Boolean);
  if (parts.length >= 2) {
    return (Array.from(parts[0])[0] + Array.from(parts[1])[0]).toUpperCase();
  }
  return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
}

const SORT_MODES = {
  default: "Urutan bawaan",
  quota_desc: "Kuota terbanyak",
  quota_asc: "Kuota tersedikit",
};

function validSortMode(value) {
  return typeof value === "string" && Object.hasOwn(SORT_MODES, value)
    ? value
    : "default";
}

const QUOTA_SOURCES = {
  dom: "panel DOM",
  action: "server action",
  rest: "API",
  hydrated: "halaman",
};

const QUOTA_REASON_TOKEN_RE =
  /^(?:dom-tidak-ada|dom-parse-gagal|hash-tidak-ditemukan|action-(?:[1-5]\d\d|gagal|parse-gagal)|rest-(?:[1-5]\d\d|gagal|parse-gagal)|parse-gagal|login-diperlukan|timeout|jaringan-gagal|tidak-diketahui)$/;

function sanitizeQuotaSource(raw) {
  return typeof raw === "string" && Object.hasOwn(QUOTA_SOURCES, raw)
    ? raw
    : "";
}

function formatQuotaSource(source) {
  const s = sanitizeQuotaSource(source);
  return s ? QUOTA_SOURCES[s] : "";
}

function sanitizeQuotaReason(raw) {
  if (typeof raw !== "string") return "";
  const parts = raw
    .split(/[,\u00b7]+/)
    .map((p) => p.trim().toLowerCase())
    .filter((p) => QUOTA_REASON_TOKEN_RE.test(p));
  const unique = [];
  for (const p of parts) {
    if (!unique.includes(p)) unique.push(p);
    if (unique.length >= 4) break;
  }
  return unique.join(" · ");
}

function sanitizeQuota(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const pct = Number(raw.remainingPercent);
  const fetchedAt = Number(raw.fetchedAt);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
  if (!Number.isFinite(fetchedAt) || fetchedAt <= 0) return null;

  let extraTokens = null;
  if (raw.extraTokens !== null && raw.extraTokens !== undefined) {
    const extra = Number(raw.extraTokens);
    if (Number.isFinite(extra) && extra > 0 && extra <= 1e15) {
      extraTokens = Math.round(extra);
    }
  }

  let resetsAt = null;
  if (raw.resetsAt !== null && raw.resetsAt !== undefined) {
    const ts = Number(raw.resetsAt);
    if (Number.isFinite(ts) && ts >= 1577836800000 && ts <= 4102444800000) {
      resetsAt = Math.round(ts);
    }
  }

  const resetDateOnly = resetsAt !== null && raw.resetDateOnly === true;

  let plan = "";
  if (typeof raw.plan === "string") {
    plan = raw.plan
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 32);
  }

  const out = {
    remainingPercent: Math.round(pct),
    extraTokens,
    resetsAt,
    plan,
    fetchedAt: Math.round(fetchedAt),
  };
  if (resetDateOnly) out.resetDateOnly = true;
  return out;
}

function formatExtraTokens(tokens) {
  const n = Number(tokens);
  if (!Number.isFinite(n) || n <= 0) return "";
  const fmt = (val) => {
    const rounded = val >= 100 ? Math.round(val) : Math.round(val * 10) / 10;
    return String(rounded).replace(".", ",");
  };
  if (n >= 1e9) return "+" + fmt(n / 1e9) + " miliar token";
  if (n >= 1e6) return "+" + fmt(n / 1e6) + " jt token";
  if (n >= 1e3) return "+" + fmt(n / 1e3) + " rb token";
  return "+" + Math.round(n) + " token";
}

function formatResetTime(resetsAt, now = Date.now(), dateOnly = false) {
  const ts = Number(resetsAt);
  if (!Number.isFinite(ts) || ts <= 0) return "";
  const dt = new Date(ts);
  const nowDt = new Date(now);
  if (dateOnly) {
    const endOfDay = new Date(
      dt.getFullYear(),
      dt.getMonth(),
      dt.getDate(),
      23,
      59,
      59,
      999,
    ).getTime();
    if (endOfDay < now) return "Jadwal reset lewat";
  } else if (ts <= now) {
    return "Jadwal reset lewat";
  }
  const timeStr = dateOnly
    ? ""
    : dt.toLocaleTimeString("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
      });
  const sameDay =
    dt.getFullYear() === nowDt.getFullYear() &&
    dt.getMonth() === nowDt.getMonth() &&
    dt.getDate() === nowDt.getDate();
  if (sameDay) return dateOnly ? "Reset hari ini" : "Reset hari ini, " + timeStr;
  const tomorrow = new Date(
    nowDt.getFullYear(),
    nowDt.getMonth(),
    nowDt.getDate() + 1,
  );
  const isTomorrow =
    dt.getFullYear() === tomorrow.getFullYear() &&
    dt.getMonth() === tomorrow.getMonth() &&
    dt.getDate() === tomorrow.getDate();
  if (isTomorrow) return dateOnly ? "Reset besok" : "Reset besok, " + timeStr;
  const dateStr = dt.toLocaleDateString("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return dateOnly ? "Reset " + dateStr : "Reset " + dateStr + ", " + timeStr;
}

const RADAR_LABELS = {
  working: "Bekerja",
  done: "Selesai",
  waiting: "Menunggu persetujuan",
  asleep: "Tidur",
  unread: "Belum terbaca",
};

function mapRawToRadarLabel(rawStatus) {
  if (rawStatus === "waiting") return RADAR_LABELS.waiting;
  if (rawStatus === "working") return RADAR_LABELS.working;
  if (rawStatus === "done") return RADAR_LABELS.done;
  if (typeof labels === "object" && labels[rawStatus]) return labels[rawStatus];
  return "";
}

/**
 * Derives human-readable radar status from existing monitoring signals only
 * (active state, pending approvals map, roomStatus, liveTasks map, and work.last).
 * Never creates a second monitoring path.
 */
function deriveAccountStatus(a, ctx) {
  const active = !!a?.active;
  const pendingCount = Number(ctx?.pendingCount) || 0;
  const hasLiveTask = !!ctx?.hasLiveTask;
  const liveRoom = typeof ctx?.roomStatus === "string" ? ctx.roomStatus : "";
  const last = ctx?.lastTask || null;
  const effectiveLive = liveRoom || (hasLiveTask ? last?.status || "" : "");
  const when = last?.time || a?.time || Date.now();

  if (!active) {
    const prev = last ? mapRawToRadarLabel(last.status) : "";
    return {
      code: "asleep",
      label: RADAR_LABELS.asleep,
      subLabel: prev ? "Terakhir · " + prev : RADAR_LABELS.unread,
      when,
      fromLastMonitor: !!prev,
    };
  }

  if (pendingCount > 0 || effectiveLive === "waiting") {
    return {
      code: "waiting",
      label: RADAR_LABELS.waiting,
      subLabel: "",
      when,
      fromLastMonitor: false,
    };
  }
  if (effectiveLive === "working") {
    return {
      code: "working",
      label: RADAR_LABELS.working,
      subLabel: "",
      when,
      fromLastMonitor: false,
    };
  }
  if (effectiveLive === "done") {
    return {
      code: "done",
      label: RADAR_LABELS.done,
      subLabel: "",
      when,
      fromLastMonitor: false,
    };
  }
  const note = last && !effectiveLive ? mapRawToRadarLabel(last.status) : "";
  return {
    code: "unread",
    label: RADAR_LABELS.unread,
    subLabel: effectiveLive
      ? mapRawToRadarLabel(effectiveLive)
      : note
        ? "Terakhir · " + note
        : "",
    when,
    fromLastMonitor: !effectiveLive && !!note,
  };
}

/**
 * Sorts accounts by default order, most remaining weekly quota, or least
 * remaining weekly quota. Accounts with unreadable quota ALWAYS go last in
 * quota sorts and are never treated as 0.
 */
function sortAccounts(accounts, mode, quotas) {
  const list = Array.isArray(accounts) ? accounts.slice() : [];
  const sortMode = validSortMode(mode);
  if (sortMode === "default") return list;
  const map = quotas && typeof quotas === "object" ? quotas : {};
  const indexed = list.map((acc, idx) => {
    const q = sanitizeQuota(map[acc.key]);
    return {
      acc,
      idx,
      hasQuota: q !== null,
      remaining: q ? q.remainingPercent : null,
      extra: q && q.extraTokens ? q.extraTokens : 0,
    };
  });
  indexed.sort((x, y) => {
    if (x.hasQuota !== y.hasQuota) return x.hasQuota ? -1 : 1;
    if (!x.hasQuota && !y.hasQuota) return x.idx - y.idx;
    if (x.remaining !== y.remaining) {
      return sortMode === "quota_desc"
        ? y.remaining - x.remaining
        : x.remaining - y.remaining;
    }
    if (x.extra !== y.extra) {
      return sortMode === "quota_desc" ? y.extra - x.extra : x.extra - y.extra;
    }
    return x.idx - y.idx;
  });
  return indexed.map((item) => item.acc);
}

function quotaTone(pct) {
  if (pct <= 0) return "empty";
  if (pct <= 20) return "low";
  return "ok";
}

function quotaBlock(a) {
  const storedQuota = sanitizeQuota(work?.quotas?.[a.key]);
  const live = typeof quotaLive !== "undefined" ? quotaLive.get(a.key) : null;
  const active = !!a.active;

  if (!storedQuota) {
    const text =
      active && live?.status === "loading"
        ? "Membaca kuota…"
        : "Kuota belum terbaca";
    return `<div class="quota-box quota-empty" data-quota="${a.id}"><span class="quota-muted">${text}</span></div>`;
  }

  const pct = storedQuota.remainingPercent;
  const extraStr = formatExtraTokens(storedQuota.extraTokens);
  const resetStr = formatResetTime(
    storedQuota.resetsAt,
    Date.now(),
    storedQuota.resetDateOnly === true,
  );
  const failedRefresh =
    active && (live?.status === "error" || live?.status === "unauthenticated");
  const isFresh = active && live?.status === "ok";
  const tone = quotaTone(pct);

  const timePrefix = !active
    ? "Terakhir terbaca · "
    : isFresh
      ? "Dibaca "
      : "Terakhir · ";

  const metaParts = [];
  if (extraStr)
    metaParts.push(`<span class="quota-extra">${escapeText(extraStr)}</span>`);
  if (resetStr)
    metaParts.push(`<span class="quota-reset">${escapeText(resetStr)}</span>`);

  return `<div class="quota-box ${!active || failedRefresh ? "quota-stale" : ""}" data-quota="${a.id}">
    <div class="quota-head">
      <span class="quota-title">${failedRefresh ? "Kuota belum terbaca" : `Sisa kuota <b>${pct}%</b>`}</span>
      <small class="quota-time">${failedRefresh ? `Terakhir ${pct}% · ` : timePrefix}<span data-time="${storedQuota.fetchedAt}">${relative(storedQuota.fetchedAt)}</span></small>
    </div>
    <svg class="quota-bar" viewBox="0 0 100 6" preserveAspectRatio="none" role="progressbar" aria-label="Sisa kuota mingguan" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><rect width="100" height="6" rx="3" class="quota-track"></rect>${pct > 0 ? `<rect width="${pct}" height="6" rx="3" class="quota-fill ${tone}"></rect>` : ""}</svg>
    ${metaParts.length ? `<div class="quota-meta">${metaParts.join("")}</div>` : ""}
  </div>`;
}
