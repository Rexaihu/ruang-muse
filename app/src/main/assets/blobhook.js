// Runs in a Muse document only, installed at document start when the
// WebView supports it. It has no Android bridge and never reads login
// fields. It only retains references to Blobs the page itself turns into
// object URLs, so a download the page revokes right after the click can
// still be read by the native download flow. Page semantics are unchanged:
// createObjectURL returns the original URL and throws the original error,
// revokeObjectURL still revokes the URL for the page.
((slot, probe, proof, token) => {
  "use strict";
  const origins = ["https://muse.ai", "https://www.muse.ai"];
  if (!origins.includes(location.origin) || top !== self) return false;
  if (
    typeof slot !== "string" ||
    !/^__rm_dl_[0-9a-f]{32,}$/.test(slot) ||
    typeof probe !== "string" ||
    !/^[0-9a-f]{32,}$/.test(probe) ||
    typeof proof !== "string" ||
    !/^[0-9a-f]{32,}$/.test(proof) ||
    typeof token !== "string" ||
    !/^[0-9a-f]{32,}$/.test(token)
  )
    return false;
  const hasOwn = Object.prototype.hasOwnProperty;
  if (hasOwn.call(window, slot)) return false;
  const same = (a, b) => {
    if (
      typeof a !== "string" ||
      typeof b !== "string" ||
      a.length !== b.length
    )
      return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  };

  // Retention bounds mirror the native local-download cap (20 MB) so a
  // retained blob is always downloadable, and keep total memory bounded
  // even on pages that mint object URLs in a loop.
  const MAX_BLOB_BYTES = 20 * 1024 * 1024;
  const MAX_ENTRIES = 32;
  const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
  const TTL_MS = 10 * 60 * 1000;
  const REVOKED_TTL_MS = 5 * 60 * 1000;

  const registry = new Map(); // url -> {blob, size, at, revokedAt}
  let totalBytes = 0;
  let expiryTimer;
  const expires = (entry) => Math.min(
    entry.at + TTL_MS,
    entry.revokedAt ? entry.revokedAt + REVOKED_TTL_MS : Infinity,
  );

  const drop = (url) => {
    const entry = registry.get(url);
    if (entry) {
      totalBytes -= entry.size;
      registry.delete(url);
    }
  };
  const prune = (now) => {
    for (const [url, entry] of registry) {
      if (now >= expires(entry)) drop(url);
    }
    // Evict oldest first (Map keeps insertion order) until within caps.
    while (
      registry.size > MAX_ENTRIES ||
      totalBytes > MAX_TOTAL_BYTES
    ) {
      const oldest = registry.keys().next().value;
      if (oldest === undefined) break;
      drop(oldest);
    }
    // Release idle references too. Browser timers may pause in the background,
    // so each claim also performs its own expiry check.
    clearTimeout(expiryTimer);
    if (registry.size) {
      const next = Math.min(...Array.from(registry.values(), expires));
      expiryTimer = setTimeout(() => prune(Date.now()), Math.max(1, next - now));
    }
  };
  const retain = (url, obj) => {
    try {
      if (typeof url !== "string" || !url.startsWith("blob:")) return;
      if (!(obj instanceof Blob)) return; // MediaSource etc. not retained
      const size = obj.size;
      if (!Number.isFinite(size) || size <= 0 || size > MAX_BLOB_BYTES)
        return;
      drop(url);
      registry.set(url, { blob: obj, size, at: Date.now(), revokedAt: 0 });
      totalBytes += size;
      prune(Date.now());
      // The just-retained entry is the newest, so eviction above only
      // removes it if it alone busts a cap, which MAX_BLOB_BYTES prevents.
    } catch (e) {
      // Retention must never break the page's own object URL flow.
    }
  };

  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  if (typeof originalCreate !== "function") return false;

  URL.createObjectURL = function createObjectURL(obj) {
    const url = originalCreate.call(URL, obj);
    retain(url, obj);
    return url;
  };
  if (typeof originalRevoke === "function") {
    URL.revokeObjectURL = function revokeObjectURL(url) {
      try {
        const entry = registry.get(url);
        if (entry && !entry.revokedAt) {
          entry.revokedAt = Date.now();
          prune(entry.revokedAt);
        }
      } catch (e) {}
      return originalRevoke.call(URL, url);
    };
  }

  const dispatch = (req) => {
    if (req === probe) return proof;
    if (!req || typeof req !== "object" || !same(req.t, token))
      return "denied";
    if (req.op === "claim") {
      prune(Date.now());
      const entry =
        typeof req.url === "string" ? registry.get(req.url) : undefined;
      // Returned only inside the page to the native staging script,
      // which then streams it in chunks. Never crosses to native as-is.
      return entry ? entry.blob : null;
    }
    if (req.op === "stats") {
      prune(Date.now());
      return { entries: registry.size, totalBytes };
    }
    return "invalid";
  };

  try {
    Object.defineProperty(window, slot, {
      value: dispatch,
      writable: false,
      configurable: false,
      enumerable: false,
    });
    return true;
  } catch (e) {
    return false;
  }
})
