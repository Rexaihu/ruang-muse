// Tests for Ruang Muse 1.4.0 merged features (offline, intercepted pages & mocked bridge):
// PART A: Passive same-origin Usage/quota reader in muse.js (DOM ID/EN primary path,
//         Server Action chunk discovery + hash rotation retry, REST fallback, __next_f
//         fallback, 60s periodic throttle + mid-cooldown DOM capture, diagnostic codes,
//         zero fabrication, zero clicks/navigation, security gates, manual approval intact).
// PART B: Dashboard quota honesty, 5-state radar integrated with 1.3.6 roomStatus &
//         manual approval, avatar color palette per slot, quota sorting (unread last, != 0),
//         and PII-free diagnostics in Diagnostics & Settings.
// PART C: 1.4.0 combined-branch integration regressions:
//         1. Light/dark themes + all 5 Hero scenes + custom accent colors (including
//            extreme #FFFF00 & #18181B): quota visible & WCAG-readable in every theme.
//         2. Mass sleep/wake + keep account (Jaga tetap aktif) + active tasks do not
//            corrupt quota readings or fresh/cached labels.
//         3. Legacy 1.3.2, GPT 1.3.6, Hydro 1.3.5, and 1.4.0 backup restore (merge &
//            replace) followed by fresh quota re-read on restored profiles.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const assets = path.resolve(__dirname, "../app/src/main/assets");
const adapter = fs.readFileSync(path.join(assets, "muse.js"), "utf8");

const newBridge = () => ({
  slot: "__rm_" + crypto.randomBytes(16).toString("hex"),
  probe: crypto.randomBytes(16).toString("hex"),
  proof: crypto.randomBytes(16).toString("hex"),
  nonce: crypto.randomBytes(32).toString("hex"),
});

const installCode = (b) =>
  `(()=>{"use strict";` +
  `if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'origin';` +
  `const init=(\n${adapter}\n);` +
  `return init(${JSON.stringify(b.slot)},${JSON.stringify(b.probe)},${JSON.stringify(b.proof)},${JSON.stringify(b.nonce)})?'ok':'conflict';})()`;

const callCode = (b, args) =>
  `(()=>{"use strict";return window[${JSON.stringify(b.slot)}](${JSON.stringify({ ...args, nonce: b.nonce })});})()`;

async function waitQuotaSettled(page, bridge, force = false) {
  let res = await page.evaluate(callCode(bridge, { op: "quota", force }));
  for (let i = 0; i < 30 && res && res.status === "loading"; i++) {
    await page.waitForTimeout(40);
    res = await page.evaluate(callCode(bridge, { op: "quota", force: false }));
  }
  return res;
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    // =========================================================================
    // PART A: muse.js passive same-origin Usage / quota reader & parser
    // =========================================================================
    const museCtx = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
      viewport: { width: 390, height: 760 },
    });
    const museErrors = [];
    const musePage = await museCtx.newPage();
    musePage.setDefaultTimeout(5000);
    musePage.on("pageerror", (e) => museErrors.push(e.message));

    let scenario = "action_ok";
    let chunkVersion = 1;
    let fetchLog = [];
    const HASH_V1 = "40a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
    const HASH_V2 = "40fedcba9876543210fedcba9876543210abcdef12";

    await museCtx.route("**/*", async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      fetchLog.push({
        method: req.method(),
        origin: u.origin,
        pathname: u.pathname,
        nextAction: req.headers()["next-action"] || "",
      });
      if (u.origin !== "https://muse.ai") {
        if (u.origin === "https://example.com" && u.pathname === "/") {
          return route.fulfill({
            contentType: "text/html",
            body: "<!doctype html><html><body>foreign</body></html>",
          });
        }
        return route.abort();
      }
      if (u.pathname === "/chat/demo") {
        if (scenario === "login_page") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body><form><input type="password" name="pw"></form></body></html>`,
          });
        }
        if (scenario === "hydrated") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <script>window.__next_f = [[1, '1:{"subscription":{"remainingPercent":84,"resetInSeconds":7200,"tierCode":"HATCH_FREE"}}\\n']];</script>
              <main>Chat</main>
            </body></html>`,
          });
        }
        const chunkTag =
          scenario === "rest_fallback" ||
          scenario === "error_empty" ||
          scenario === "error_404" ||
          scenario === "dom_id" ||
          scenario === "dom_en" ||
          scenario === "dom_weekly_priority" ||
          scenario === "dom_chat_decoy" ||
          scenario === "dom_unmatched_panel" ||
          scenario === "zero_remaining" ||
          scenario === "redirect_unauth"
            ? ""
            : `<script src="/_next/static/chunks/settings-usage.js"></script>` +
              `<script src="https://evil.example/_next/static/chunks/usage.js"></script>`;
        if (scenario === "dom_id") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <main><button id="trapBtn" onclick="window.__clicked=(window.__clicked||0)+1">Usage</button></main>
              <div role="dialog" aria-modal="true">
                <h2>Penggunaan</h2>
                <div>Paket gratis</div>
                <div>72% digunakan</div>
                <div>Diatur ulang pada 3 Jan</div>
                <div>Token tambahan</div>
                <div>Sisa 1 M token</div>
              </div>
            </body></html>`,
          });
        }
        if (scenario === "dom_en") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <main><button id="trapBtn" onclick="window.__clicked=(window.__clicked||0)+1">Usage</button></main>
              <div role="dialog" aria-modal="true">
                <h2>Usage</h2>
                <p>Free plan · 72% used</p>
                <p>Resets on Jan 3</p>
                <p>1M tokens left</p>
              </div>
            </body></html>`,
          });
        }
        if (scenario === "dom_weekly_priority") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <section data-testid="usage-panel">
                <h2>Usage</h2>
                <div><h3>5-hour window</h3><p>90% used</p><p>Resets in 2 hours</p></div>
                <div><h3>Weekly limit</h3><p>25% used</p><p>Resets on Jan 3</p></div>
                <div><h3>Extra tokens</h3><p>500K tokens remaining</p></div>
              </section>
            </body></html>`,
          });
        }
        if (scenario === "dom_chat_decoy") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <main>
                <div data-message-author-role="assistant">Paket gratis 72% digunakan, diatur ulang pada 3 Jan, sisa 1 M token</div>
                <div class="markdown">Usage: 72% used, Resets on Jan 3, 1M tokens left</div>
                <div role="dialog" hidden>Penggunaan Paket gratis 72% digunakan</div>
                <div role="dialog" style="display:none">Usage Free plan 72% used</div>
              </main>
            </body></html>`,
          });
        }
        if (scenario === "dom_unmatched_panel") {
          return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><html><body>
              <div role="dialog" aria-modal="true">
                <h2>Penggunaan</h2>
                <p>Paket gratis · Memuat rincian kuota...</p>
              </div>
            </body></html>`,
          });
        }
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html><head>${chunkTag}</head><body>
            <main><button id="trapBtn" onclick="window.__clicked=(window.__clicked||0)+1">Usage</button></main>
          </body></html>`,
        });
      }
      if (u.pathname === "/_next/static/chunks/settings-usage.js") {
        const activeHash = chunkVersion === 1 ? HASH_V1 : HASH_V2;
        const decoyHash = "400000000000000000000000000000000000000001";
        return route.fulfill({
          contentType: "application/javascript",
          body: `(self.webpackChunk_N_E=self.webpackChunk_N_E||[]).push([[99],{1234:function(e,t,r){var a=(0,r.createServerReference)("${decoyHash}",t.callServer,void 0,r.findSourceMapURL,"otherAction"),f=(0,r.createServerReference)("${activeHash}",t.callServer,void 0,r.findSourceMapURL,"fetchSubscriptionAction");}}]);`,
        });
      }
      if (u.pathname === "/" && req.method() === "POST") {
        const actId = req.headers()["next-action"];
        if (scenario === "action_ok" && actId === HASH_V1) {
          const resetSec = Math.floor(Date.now() / 1000) + 3 * 86400;
          return route.fulfill({
            status: 200,
            contentType: "text/x-component",
            body:
              `0:{"a":"$@1","f":"","b":"build123"}\n` +
              `1:${JSON.stringify({
                subscription: {
                  tierCode: "PRODUCT_TIER_1",
                  percentUsed: 28,
                  resetsAt: resetSec,
                  topupBalance: 500000000,
                },
              })}\n`,
          });
        }
        if (scenario === "action_rotate") {
          if (actId === HASH_V1) {
            chunkVersion = 2;
            return route.fulfill({ status: 409, body: "Server Action not found" });
          }
          if (actId === HASH_V2) {
            return route.fulfill({
              status: 200,
              contentType: "text/x-component",
              body: `1:${JSON.stringify({
                data: {
                  weekly: { used: 300000000, limit: 3000000000 },
                  weeklyResetsAt: "$D2027-01-10T10:00:00.000Z",
                  tierCode: "PRODUCT_TIER_2",
                },
              })}\n`,
            });
          }
        }
        return route.fulfill({ status: 404, body: "not found" });
      }
      if (u.pathname === "/api/subscription") {
        if (scenario === "redirect_unauth") {
          return route.fulfill({
            status: 302,
            headers: { location: "https://auth.meta.com/login" },
            body: "",
          });
        }
        return route.fulfill({ status: 404, body: "not found" });
      }
      if (u.pathname === "/api/usage") {
        if (scenario === "rest_fallback" || scenario === "dom_chat_decoy") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              window_weighted_used: 90,
              window_weighted_limit: 100,
              window_resets_at: "2026-12-29T08:00:00.000Z",
              weekly_weighted_used: 150000000,
              weekly_weighted_limit: 500000000,
              weekly_resets_at: "$D2027-01-05T08:00:00.000Z",
              extra_tokens: 1250000,
            }),
          });
        }
        if (scenario === "error_404" || scenario === "dom_unmatched_panel") {
          return route.fulfill({ status: 404, body: "not found" });
        }
        if (scenario === "error_empty") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ ok: true, user: "anonymous", message: "no plan" }),
          });
        }
        if (scenario === "zero_remaining") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ percentUsed: 100, extraTokens: 0 }),
          });
        }
        return route.fulfill({ status: 500, body: "server error" });
      }
      return route.fulfill({ status: 404, body: "" });
    });

    // Q1: Next.js Server Action chunk discovery + RSC Flight parse + non-interference
    scenario = "action_ok";
    chunkVersion = 1;
    let bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    const urlBefore = musePage.url();
    const histBefore = await musePage.evaluate(() => history.length);
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    assert.equal(
      await musePage.evaluate(
        (slot) => window[slot]({ op: "quota", nonce: "0".repeat(64) }),
        bridge.slot,
      ),
      "blocked",
    );
    const q1 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q1.status, "ok");
    assert.equal(q1.source, "action");
    assert.equal(q1.data.remainingPercent, 72);
    assert.equal(q1.data.extraTokens, 500000000);
    assert.equal(q1.data.plan, "Power");
    assert.ok(q1.data.resetsAt > Date.now());
    assert.ok(q1.data.fetchedAt > 0);
    assert.equal(musePage.url(), urlBefore);
    assert.equal(await musePage.evaluate(() => history.length), histBefore);
    assert.equal(await musePage.evaluate(() => window.__clicked || 0), 0);
    assert.equal(
      fetchLog.some((f) => f.origin === "https://evil.example"),
      false,
      "cross-origin script must never be fetched",
    );

    // Q2: Stale action hash 409 -> re-discover updated hash -> succeeds
    scenario = "action_rotate";
    chunkVersion = 1;
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q2 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q2.status, "ok");
    assert.equal(q2.data.remainingPercent, 90);
    assert.equal(q2.data.extraTokens, null);
    assert.equal(q2.data.plan, "Maximum");
    assert.equal(q2.data.resetsAt, Date.parse("2027-01-10T10:00:00.000Z"));

    // Q3: REST JSON fallback & weekly priority over 5h burst window
    scenario = "rest_fallback";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q3 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q3.status, "ok");
    assert.equal(q3.source, "rest");
    assert.equal(q3.data.remainingPercent, 70);
    assert.equal(q3.data.extraTokens, 1250000);
    assert.equal(q3.data.resetsAt, Date.parse("2027-01-05T08:00:00.000Z"));

    // Q4: Inline hydrated __next_f fallback
    scenario = "hydrated";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q4 = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(q4.status, "ok");
    assert.equal(q4.source, "hydrated");
    assert.equal(q4.data.remainingPercent, 84);
    assert.equal(q4.data.plan, "Gratis");
    assert.ok(q4.data.resetsAt > Date.now());

    // Q5: Missing quota fields -> "error" with diagnostic reason, zero fabrication
    scenario = "error_empty";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q5 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q5.status, "error");
    assert.equal(q5.data, null);
    assert.match(q5.reason, /parse-gagal/);
    assert.match(q5.reason, /dom-tidak-ada/);

    // Q5b: Genuine 0% remaining (percentUsed: 100) returns 0; extraTokens: 0 omitted
    scenario = "zero_remaining";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q5b = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q5b.status, "ok");
    assert.equal(q5b.data.remainingPercent, 0);
    assert.equal(q5b.data.extraTokens, null);

    // Q6: Redirect to auth.meta.com -> "unauthenticated" without following redirect
    scenario = "redirect_unauth";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q6 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q6.status, "unauthenticated");
    assert.equal(q6.reason, "login-diperlukan");
    assert.equal(q6.data, null);
    assert.equal(
      fetchLog.some((f) => f.origin === "https://auth.meta.com"),
      false,
      "must not follow redirect to auth.meta.com",
    );

    // Q7: Login/OTP form visible -> immediate "unauthenticated" with zero fetches
    scenario = "login_page";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const q7 = await waitQuotaSettled(musePage, bridge, true);
    assert.equal(q7.status, "unauthenticated");
    assert.equal(q7.reason, "login-diperlukan");
    assert.equal(q7.data, null);
    assert.equal(fetchLog.length, 0);

    // Q7b: Passive DOM Usage panel — Indonesian
    scenario = "dom_id";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qDomId = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qDomId.status, "ok");
    assert.equal(qDomId.source, "dom");
    assert.equal(qDomId.reason, "");
    assert.equal(qDomId.data.remainingPercent, 28);
    assert.equal(qDomId.data.extraTokens, 1000000);
    assert.equal(qDomId.data.plan, "Gratis");
    assert.equal(qDomId.data.resetDateOnly, true);
    {
      const dt = new Date(qDomId.data.resetsAt);
      assert.equal(dt.getMonth(), 0);
      assert.equal(dt.getDate(), 3);
      assert.ok(qDomId.data.resetsAt >= Date.now() - 86400 * 1000);
    }
    assert.equal(fetchLog.length, 0);
    assert.equal(await musePage.evaluate(() => window.__clicked || 0), 0);

    // Q7c: Passive DOM Usage panel — English
    scenario = "dom_en";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qDomEn = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qDomEn.status, "ok");
    assert.equal(qDomEn.source, "dom");
    assert.equal(qDomEn.data.remainingPercent, 28);
    assert.equal(qDomEn.data.extraTokens, 1000000);
    assert.equal(qDomEn.data.plan, "Gratis");
    assert.equal(qDomEn.data.resetDateOnly, true);
    assert.equal(fetchLog.length, 0);

    // Q7d: Passive DOM Usage panel — weekly beats 5-hour window
    scenario = "dom_weekly_priority";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qDomWeekly = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qDomWeekly.status, "ok");
    assert.equal(qDomWeekly.source, "dom");
    assert.equal(qDomWeekly.data.remainingPercent, 75);
    assert.equal(qDomWeekly.data.extraTokens, 500000);
    assert.equal(fetchLog.length, 0);

    // Q7e: Chat/markdown & hidden DOM decoys ignored -> falls back to REST
    scenario = "dom_chat_decoy";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qDomDecoy = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qDomDecoy.status, "ok");
    assert.equal(qDomDecoy.source, "rest");
    assert.equal(qDomDecoy.data.remainingPercent, 70);
    assert.equal(qDomDecoy.data.extraTokens, 1250000);

    // Q7f: Open Usage panel with unmatched text -> dom-parse-gagal, never fabricates
    scenario = "dom_unmatched_panel";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qDomBad = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qDomBad.status, "error");
    assert.equal(qDomBad.data, null);
    assert.match(qDomBad.reason, /dom-parse-gagal/);
    assert.match(qDomBad.reason, /rest-404/);

    // Q7g: Periodic polling throttle (60s) + immediate DOM capture mid-cooldown
    scenario = "error_404";
    bridge = newBridge();
    await musePage.goto("https://muse.ai/chat/demo");
    fetchLog = [];
    assert.equal(await musePage.evaluate(installCode(bridge)), "ok");
    const qFail1 = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qFail1.status, "error");
    assert.match(qFail1.reason, /hash-tidak-ditemukan/);
    assert.match(qFail1.reason, /rest-404/);
    assert.match(qFail1.reason, /dom-tidak-ada/);
    const fetchesAfterFirst = fetchLog.length;
    assert.ok(fetchesAfterFirst >= 2);

    for (let i = 0; i < 6; i++) {
      const r = await musePage.evaluate(callCode(bridge, { op: "quota", force: false }));
      assert.equal(r.status, "error");
    }
    assert.equal(fetchLog.length, fetchesAfterFirst);

    await musePage.evaluate(() => {
      const realNow = Date.now.bind(Date);
      window.__clockOffset = 30000;
      Date.now = () => realNow() + window.__clockOffset;
    });
    for (let i = 0; i < 3; i++) {
      await musePage.evaluate(callCode(bridge, { op: "quota", force: false }));
    }
    assert.equal(fetchLog.length, fetchesAfterFirst);

    await musePage.evaluate(() => {
      window.__clockOffset = 65000;
    });
    const qFail2 = await waitQuotaSettled(musePage, bridge, false);
    assert.equal(qFail2.status, "error");
    const fetchesAfterSecond = fetchLog.length;
    assert.equal(fetchesAfterSecond, fetchesAfterFirst * 2);

    await musePage.evaluate(() => {
      const panel = document.createElement("div");
      panel.setAttribute("role", "dialog");
      panel.innerHTML =
        "<h2>Penggunaan</h2><p>Paket gratis 72% digunakan, reset 3 Jan, token tambahan sisa 1 M</p>";
      document.body.appendChild(panel);
    });
    const qLiveDom = await musePage.evaluate(
      callCode(bridge, { op: "quota", force: false }),
    );
    assert.equal(qLiveDom.status, "ok");
    assert.equal(qLiveDom.source, "dom");
    assert.equal(qLiveDom.reason, "");
    assert.equal(qLiveDom.data.remainingPercent, 28);
    assert.equal(qLiveDom.data.extraTokens, 1000000);
    assert.equal(fetchLog.length, fetchesAfterSecond);

    // Q8: Foreign origin rejected
    bridge = newBridge();
    await musePage.goto("https://example.com/");
    assert.equal(await musePage.evaluate(installCode(bridge)), "origin");

    assert.deepEqual(museErrors, [], "no muse page errors: " + museErrors.join("; "));
    await museCtx.close();

    // =========================================================================
    // PART B: Dashboard — Quota UI, Radar (with 1.3.6 signals), Avatar Colors, Sort
    // =========================================================================
    const dashCtx = await browser.newContext({
      offline: true,
      serviceWorkers: "block",
      viewport: { width: 390, height: 780 },
    });
    const unhandled = [];
    await dashCtx.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (
        u.origin === "https://appassets.androidplatform.net" &&
        /^\/avatar-[0-9a-f-]{36}\.webp$/.test(u.pathname)
      ) {
        return route.fulfill({ path: path.join(assets, "assets/1.webp") });
      }
      if (
        u.origin === "https://appassets.androidplatform.net" &&
        /^\/(assets\/)?[\w-]+\.(html|js|css|svg|webp|woff2)$/.test(u.pathname)
      ) {
        return route.fulfill({ path: path.join(assets, u.pathname) });
      }
      unhandled.push(u.href);
      return route.abort();
    });

    const p = await dashCtx.newPage();
    p.setDefaultTimeout(5000);
    const errors = [];
    const consoleErrors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await p.addInitScript(() => {
      if (location.hostname !== "appassets.androidplatform.net") return;
      window.active = new Set();
      window.cmds = [];
      window.Ruang = {
        supported: () => true,
        screenshotsAllowed: () => false,
        setScreenshotsAllowed: () => true,
        notificationsAllowed: () => false,
        completionAllowed: () => false,
        read: () => localStorage.getItem("config") || "null",
        readBackup: () => localStorage.getItem("configBackup") || "",
        save: (s) => {
          localStorage.setItem("config", s);
          localStorage.setItem("configBackup", s);
          return true;
        },
        saveRemoving: (s) => {
          localStorage.setItem("config", s);
          localStorage.setItem("configBackup", s);
          return true;
        },
        replaceConfig: (s) => {
          localStorage.setItem("config", s);
          localStorage.setItem("configBackup", s);
          localStorage.removeItem("work");
          window.active.clear();
          setTimeout(() => refreshSessions([]), 0);
          return true;
        },
        readActivity: () => localStorage.getItem("work") || "null",
        writeActivity: (s) => {
          localStorage.setItem("work", s);
          return true;
        },
        history: () => "[]",
        command: (s) => {
          const cmd = JSON.parse(s);
          window.cmds.push(cmd);
          const key = cmd.accounts?.[0]?.key;
          if (["open", "wake"].includes(cmd.mode) && key) window.active.add(key);
          if (["sleep", "remove"].includes(cmd.mode) && key)
            window.active.delete(key);
          if (cmd.mode === "sleepAll")
            cmd.accounts.forEach((a) => window.active.delete(a.key));
          if (cmd.mode === "wakeAll" || cmd.mode === "wakeKept")
            cmd.accounts.forEach((a) => window.active.add(a.key));
          if (
            ["open", "wake", "sleep", "remove", "sleepAll", "wakeAll", "wakeKept"].includes(
              cmd.mode,
            )
          ) {
            setTimeout(() => refreshSessions([...window.active]), 0);
          }
        },
      };
    });

    await p.goto("https://appassets.androidplatform.net/index.html");
    assert.equal(await p.evaluate(() => appVersion), "1.4.0");
    assert.equal(await p.evaluate(() => state.autoApprove), false);

    // 1. Add 5 accounts via form, choosing avatar colors
    const defs = [
      { name: "Akun Alpha", color: "violet" },
      { name: "Tim Beta", color: "teal" },
      { name: "Studio Gamma", color: "plum" },
      { name: "Riset Delta", color: "" },
      { name: "Cadangan Epsilon", color: "rose" },
    ];
    for (const def of defs) {
      await p.locator(".hero .primary").click();
      await p.fill('#edit [name="name"]', def.name);
      await p
        .locator(`#edit input[name="avatarColor"][value="${def.color}"]`)
        .check({ force: true });
      await p.locator("#edit button.primary").click();
      await p.waitForFunction(() => !document.querySelector("dialog").open);
    }
    await p.waitForFunction(
      () => document.querySelectorAll(".card .presence.active").length === 5,
    );

    const avatarCheck = await p.evaluate(() =>
      state.accounts.map((a) => {
        const card = document.querySelectorAll(".card")[a.id - 1];
        const sw = card.querySelector(".avatar-swatch");
        const img = card.querySelector(".face img");
        return {
          name: a.name,
          color: a.avatarColor,
          swatchClass: sw ? sw.className : "",
          initials: sw ? sw.textContent : "",
          hasImg: !!img,
        };
      }),
    );
    assert.match(avatarCheck[0].swatchClass, /swatch-violet/);
    assert.equal(avatarCheck[0].initials, "AA");
    assert.match(avatarCheck[1].swatchClass, /swatch-teal/);
    assert.equal(avatarCheck[1].initials, "TB");
    assert.match(avatarCheck[2].swatchClass, /swatch-plum/);
    assert.equal(avatarCheck[2].initials, "SG");
    assert.equal(avatarCheck[3].color, "");
    assert.equal(avatarCheck[3].hasImg, true);
    assert.match(avatarCheck[4].swatchClass, /swatch-rose/);
    assert.equal(avatarCheck[4].initials, "CE");

    // 2. Initial unread quota & unread radar status
    for (let id = 1; id <= 5; id++) {
      assert.match(
        await p.locator(`[data-quota="${id}"]`).innerText(),
        /Kuota belum terbaca/,
      );
      assert.equal(
        await p.locator(`[data-task="${id}"] [data-radar]`).getAttribute("data-radar"),
        "unread",
      );
      assert.match(
        await p.locator(`[data-task="${id}"]`).innerText(),
        /Belum terbaca/,
      );
    }

    // 3. Radar status transitions using existing 1.3.6 snapshot & manual approval signals
    await p.evaluate(() => {
      const [a1, a2, a3] = state.accounts;
      hubEvent({
        kind: "snapshot",
        key: a1.key,
        data: { state: "working", task: "Menulis ringkasan", pending: [], serial: 1 },
      });
      hubEvent({
        kind: "snapshot",
        key: a2.key,
        data: { state: "done", task: "Selesai analisis", pending: [], serial: 1 },
      });
      hubEvent({
        kind: "snapshot",
        key: a3.key,
        data: {
          state: "waiting",
          task: "Izin alat",
          pending: ["p1"],
          requests: [{ ticket: crypto.randomUUID(), text: "Izinkan baca berkas?", label: "Allow once" }],
          serial: 1,
        },
      });
    });
    assert.equal(
      await p.locator('[data-task="1"] [data-radar]').getAttribute("data-radar"),
      "working",
    );
    assert.match(await p.locator('[data-task="1"]').innerText(), /Bekerja/);
    assert.equal(
      await p.locator('[data-task="2"] [data-radar]').getAttribute("data-radar"),
      "done",
    );
    assert.match(await p.locator('[data-task="2"]').innerText(), /Selesai/);
    assert.equal(
      await p.locator('[data-task="3"] [data-radar]').getAttribute("data-radar"),
      "waiting",
    );
    assert.match(
      await p.locator('[data-task="3"]').innerText(),
      /Menunggu persetujuan/,
    );
    assert.equal(
      await p.locator('[data-task="4"] [data-radar]').getAttribute("data-radar"),
      "unread",
    );

    // 3b. 1.3.6 roomStatus survival across history wipe (confirmWipe clears work.last,
    //     radar MUST keep showing Bekerja & Menunggu persetujuan from roomStatus/pending!)
    await p.evaluate(() => updateAction("confirmWipe"));
    assert.equal(
      await p.locator('[data-task="1"] [data-radar]').getAttribute("data-radar"),
      "working",
    );
    assert.equal(
      await p.locator('[data-task="3"] [data-radar]').getAttribute("data-radar"),
      "waiting",
    );
    // Re-seed work.last for a1/a2/a3 for remaining tests
    await p.evaluate(() => {
      const [a1, a2, a3] = state.accounts;
      hubEvent({
        kind: "snapshot",
        key: a1.key,
        data: { state: "working", task: "Menulis ringkasan", pending: [], serial: 2 },
      });
      hubEvent({
        kind: "snapshot",
        key: a2.key,
        data: { state: "done", task: "Selesai analisis", pending: [], serial: 2 },
      });
      hubEvent({
        kind: "snapshot",
        key: a3.key,
        data: {
          state: "waiting",
          task: "Izin alat",
          pending: ["p2"],
          requests: [{ ticket: crypto.randomUUID(), text: "Izinkan baca berkas?", label: "Allow once" }],
          serial: 2,
        },
      });
    });

    // 4. Quota events: loading -> ok -> failed refresh -> diagnostics & settings (PII stripped)
    const futureReset = Date.now() + 2 * 86400 * 1000;
    const pastReset = Date.now() - 3600 * 1000;
    await p.evaluate(
      ([fReset, pReset]) => {
        const [, a2, a3, a4] = state.accounts;
        hubEvent({ kind: "quota", key: a2.key, status: "loading" });
        hubEvent({
          kind: "quota",
          key: a2.key,
          status: "ok",
          source: "action",
          data: {
            remainingPercent: 0,
            extraTokens: 500000000,
            resetsAt: fReset,
            plan: "Power",
            fetchedAt: Date.now(),
          },
        });
        hubEvent({
          kind: "quota",
          key: a3.key,
          status: "ok",
          source: "rest",
          data: {
            remainingPercent: 85,
            extraTokens: null,
            resetsAt: fReset,
            plan: "Maximum",
            fetchedAt: Date.now(),
          },
        });
        hubEvent({
          kind: "quota",
          key: a4.key,
          status: "ok",
          source: "rest",
          data: {
            remainingPercent: 40,
            extraTokens: null,
            resetsAt: pReset,
            plan: "Gratis",
            fetchedAt: Date.now() - 3 * 3600 * 1000,
          },
        });
      },
      [futureReset, pastReset],
    );

    const q2Text = await p.locator('[data-quota="2"]').innerText();
    assert.match(q2Text, /Sisa kuota 0%/);
    assert.match(q2Text, /\+500 jt token/);
    assert.match(q2Text, /Reset/);
    assert.match(q2Text, /Dibaca/);

    const q3Text = await p.locator('[data-quota="3"]').innerText();
    assert.match(q3Text, /Sisa kuota 85%/);
    assert.doesNotMatch(q3Text, /token/);

    const q4Text = await p.locator('[data-quota="4"]').innerText();
    assert.match(q4Text, /Sisa kuota 40%/);
    assert.match(q4Text, /Jadwal reset lewat/);

    await p.evaluate(() => {
      hubEvent({
        kind: "quota",
        key: state.accounts[2].key,
        status: "error",
        reason: "hash-tidak-ditemukan, rest-404, dom-tidak-ada",
      });
      hubEvent({
        kind: "quota",
        key: state.accounts[0].key,
        status: "error",
        reason: "rest-404, yons@secret.example, <script>raw-response</script>",
      });
    });
    const q3Stale = await p.locator('[data-quota="3"]').innerText();
    assert.match(q3Stale, /Kuota belum terbaca/);
    assert.match(q3Stale, /Terakhir 85%/);

    await p.evaluate(() => {
      const [a1, a2, a3] = state.accounts;
      hubEvent({
        kind: "quota",
        key: a2.key,
        status: "ok",
        source: "dom",
        data: {
          remainingPercent: 0,
          extraTokens: 500000000,
          resetsAt: new Date(2027, 0, 3, 0, 0, 0).getTime(),
          resetDateOnly: true,
          plan: "Power",
          fetchedAt: Date.now(),
        },
      });
      go("diagnostics");
      for (const a of [a1, a2, a3]) {
        hubEvent({
          kind: "diagnostic",
          key: a.key,
          data: { page: true, composer: true, send: true, task: false, files: true },
        });
      }
    });
    const diagA3 = await p.locator('[data-quota-diag="3"]').innerText();
    assert.match(diagA3, /Pembacaan kuota/);
    assert.match(diagA3, /hash-tidak-ditemukan · rest-404 · dom-tidak-ada/);
    const diagA1 = await p.locator('[data-quota-diag="1"]').innerText();
    assert.match(diagA1, /rest-404/);
    assert.doesNotMatch(diagA1, /secret\.example|raw-response|script/i);
    const diagA2 = await p.locator('[data-quota-diag="2"]').innerText();
    assert.match(diagA2, /Terbaca \(panel DOM\)/);

    await p.evaluate(() => go("settings"));
    const settingsText = await p.locator("#content").innerText();
    assert.match(settingsText, /Notifikasi dan Persetujuan/);
    assert.doesNotMatch(settingsText, /Notifikasi dan Auto Approve/);
    assert.match(settingsText, /Tampilan & Personalisasi/);
    const settingsDiagText = await p.locator("[data-quota-summary]").innerText();
    assert.match(
      settingsDiagText,
      /Profil 3: hash-tidak-ditemukan · rest-404 · dom-tidak-ada/,
    );
    assert.match(settingsDiagText, /Profil 1: rest-404/);
    assert.doesNotMatch(settingsDiagText, /secret\.example|raw-response|Akun Alpha/i);

    await p.evaluate(() => go("home"));
    const q2DateOnly = await p.locator('[data-quota="2"]').innerText();
    assert.match(q2DateOnly, /Reset .*3 Jan/);
    assert.doesNotMatch(q2DateOnly, /00[.:]00/);

    // 5. Sort accounts by quota: unreadable ALWAYS LAST, never treated as 0
    const cardOrder = () =>
      p.evaluate(() =>
        [...document.querySelectorAll(".card .identity b")].map((el) => el.textContent),
      );
    assert.deepEqual(await cardOrder(), [
      "Akun Alpha",
      "Tim Beta",
      "Studio Gamma",
      "Riset Delta",
      "Cadangan Epsilon",
    ]);

    await p.selectOption("#sort", "quota_desc");
    assert.deepEqual(await cardOrder(), [
      "Studio Gamma",
      "Riset Delta",
      "Tim Beta",
      "Akun Alpha",
      "Cadangan Epsilon",
    ]);

    await p.selectOption("#sort", "quota_asc");
    assert.deepEqual(await cardOrder(), [
      "Tim Beta",
      "Riset Delta",
      "Studio Gamma",
      "Akun Alpha",
      "Cadangan Epsilon",
    ]);

    const tieOrder = await p.evaluate(() => {
      const accs = [
        { id: 1, key: "k1", name: "Unread" },
        { id: 2, key: "k2", name: "ZeroPlain" },
        { id: 3, key: "k3", name: "ZeroExtra" },
      ];
      const q = {
        k2: { remainingPercent: 0, extraTokens: null, resetsAt: null, fetchedAt: 1000 },
        k3: { remainingPercent: 0, extraTokens: 2000000, resetsAt: null, fetchedAt: 1000 },
      };
      return {
        desc: sortAccounts(accs, "quota_desc", q).map((a) => a.name),
        asc: sortAccounts(accs, "quota_asc", q).map((a) => a.name),
      };
    });
    assert.deepEqual(tieOrder.desc, ["ZeroExtra", "ZeroPlain", "Unread"]);
    assert.deepEqual(tieOrder.asc, ["ZeroPlain", "ZeroExtra", "Unread"]);

    // Live quota update re-orders cards when sorted
    await p.selectOption("#sort", "quota_desc");
    await p.evaluate((fReset) => {
      hubEvent({
        kind: "quota",
        key: state.accounts[0].key,
        status: "ok",
        source: "dom",
        data: { remainingPercent: 95, extraTokens: null, resetsAt: fReset, fetchedAt: Date.now() },
      });
    }, futureReset);
    assert.deepEqual(await cardOrder(), [
      "Akun Alpha",
      "Studio Gamma",
      "Riset Delta",
      "Tim Beta",
      "Cadangan Epsilon",
    ]);
    await p.selectOption("#sort", "default");

    // =========================================================================
    // PART C1: Integration regression — Dark/Light themes, all 5 Hero scenes,
    //          and custom accent colors (including extreme #FFFF00 & #18181B)
    // =========================================================================
    const themeMatrix = [
      { label: "Light Muse Purple", dark: false, look: { scene: 0, motion: "balanced", color: "#7047EB", match: false, system: false, minute: null } },
      { label: "Dark Muse Purple", dark: true, look: { scene: 0, motion: "balanced", color: "#7047EB", match: false, system: false, minute: null } },
      { label: "Light Extreme Yellow #FFFF00", dark: false, look: { scene: 1, motion: "eco", color: "#FFFF00", match: false, system: false, minute: 720 } },
      { label: "Dark Extreme Yellow #FFFF00", dark: true, look: { scene: 1, motion: "eco", color: "#FFFF00", match: false, system: false, minute: 1260 } },
      { label: "Light Midnight Black #18181B", dark: false, look: { scene: 2, motion: "balanced", color: "#18181B", match: false, system: false, minute: 356 } },
      { label: "Dark Midnight Black #18181B", dark: true, look: { scene: 2, motion: "balanced", color: "#18181B", match: false, system: false, minute: 1260 } },
      { label: "Light Match Hero Tropical", dark: false, look: { scene: 3, motion: "full", color: "#7047EB", match: true, system: false, minute: 720 } },
      { label: "Dark Match Hero Misty Forest", dark: true, look: { scene: 4, motion: "full", color: "#7047EB", match: true, system: false, minute: 1035 } },
    ];

    for (const cfg of themeMatrix) {
      await p.evaluate(({ dark, look }) => {
        state.dark = dark;
        state.look = cleanLook(look);
        render();
      }, cfg);

      const contrastCheck = await p.evaluate(() => {
        const parseRgb = (str) => {
          const m = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
          if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
          const s = str.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
          return s ? [Number(s[1]) * 255, Number(s[2]) * 255, Number(s[3]) * 255] : null;
        };
        const lum = (rgb) =>
          rgb.reduce((s, v, i) => {
            const c = v / 255;
            return s + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
          }, 0);
        const ratio = (a, b) => {
          const l1 = lum(a), l2 = lum(b);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        };
        const cardBg = parseRgb(getComputedStyle(document.querySelector(".card")).backgroundColor);
        const quotaCount = document.querySelectorAll(".card [data-quota]").length;
        const boldPct = document.querySelector('[data-quota="1"] .quota-title b');
        const extra = document.querySelector('[data-quota="2"] .quota-extra');
        const muted = document.querySelector('[data-quota="5"] .quota-muted');
        const barFill = document.querySelector('[data-quota="1"] .quota-fill.ok');
        const barTrack = document.querySelector('[data-quota="1"] .quota-track');
        const radarWork = document.querySelector('[data-task="1"] .radar-working');
        const radarDone = document.querySelector('[data-task="2"] .radar-done');
        const radarWait = document.querySelector('[data-task="3"] .radar-waiting');
        const radarUnread = document.querySelector('[data-task="4"] .radar-unread');
        return {
          quotaCount,
          pctRatio: ratio(parseRgb(getComputedStyle(boldPct).color), cardBg),
          extraRatio: ratio(parseRgb(getComputedStyle(extra).color), cardBg),
          mutedRatio: ratio(parseRgb(getComputedStyle(muted).color), cardBg),
          barFillTrackRatio: ratio(
            parseRgb(getComputedStyle(barFill).fill),
            parseRgb(getComputedStyle(barTrack).fill),
          ),
          workRatio: ratio(parseRgb(getComputedStyle(radarWork).color), cardBg),
          doneRatio: ratio(parseRgb(getComputedStyle(radarDone).color), cardBg),
          waitRatio: ratio(parseRgb(getComputedStyle(radarWait).color), cardBg),
          unreadRatio: ratio(parseRgb(getComputedStyle(radarUnread).color), cardBg),
        };
      });

      assert.equal(contrastCheck.quotaCount, 5, `${cfg.label}: all 5 cards must render quota`);
      assert.ok(contrastCheck.pctRatio >= 4.4, `${cfg.label}: quota % contrast ${contrastCheck.pctRatio}`);
      assert.ok(contrastCheck.extraRatio >= 4.4, `${cfg.label}: extra tokens contrast ${contrastCheck.extraRatio}`);
      assert.ok(contrastCheck.mutedRatio >= 4.4, `${cfg.label}: unread quota contrast ${contrastCheck.mutedRatio}`);
      assert.ok(contrastCheck.barFillTrackRatio >= 2.5, `${cfg.label}: quota bar fill vs track contrast ${contrastCheck.barFillTrackRatio}`);
      assert.ok(contrastCheck.workRatio >= 4.4, `${cfg.label}: radar working contrast ${contrastCheck.workRatio}`);
      assert.ok(contrastCheck.doneRatio >= 4.4, `${cfg.label}: radar done contrast ${contrastCheck.doneRatio}`);
      assert.ok(contrastCheck.waitRatio >= 4.4, `${cfg.label}: radar waiting contrast ${contrastCheck.waitRatio}`);
      assert.ok(contrastCheck.unreadRatio >= 4.4, `${cfg.label}: radar unread contrast ${contrastCheck.unreadRatio}`);
    }

    // Reset theme to default light for clean subsequent checks
    await p.evaluate(() => {
      state.dark = false;
      state.look = cleanLook();
      save();
      render();
    });

    // =========================================================================
    // PART C2: Integration regression — Mass sleep/wake + keep account (Jaga)
    //          must NOT corrupt fresh or cached quota readings
    // =========================================================================
    await p.evaluate((fReset) => {
      const [a1, a2, a3, a4, a5] = state.accounts;
      // a1: kept + idle + fresh quota 60%
      a1.keep = true;
      hubEvent({ kind: "snapshot", key: a1.key, data: { state: "", pending: [] } });
      hubEvent({
        kind: "quota",
        key: a1.key,
        status: "ok",
        source: "dom",
        data: { remainingPercent: 60, extraTokens: null, resetsAt: fReset, fetchedAt: Date.now() },
      });
      // a2: not kept + WORKING task (protected) + fresh quota 45%
      a2.keep = false;
      hubEvent({ kind: "snapshot", key: a2.key, data: { state: "working", run: "run-keep-test", pending: [] } });
      hubEvent({
        kind: "quota",
        key: a2.key,
        status: "ok",
        source: "action",
        data: { remainingPercent: 45, extraTokens: null, resetsAt: fReset, fetchedAt: Date.now() },
      });
      // a3: not kept + idle (eligible for sleepAll) + fresh quota 80%
      a3.keep = false;
      hubEvent({ kind: "snapshot", key: a3.key, data: { state: "", pending: [] } });
      hubEvent({
        kind: "quota",
        key: a3.key,
        status: "ok",
        source: "dom",
        data: { remainingPercent: 80, extraTokens: 1000000, resetsAt: fReset, fetchedAt: Date.now() },
      });
      // a4: not kept + idle + unreadable quota
      a4.keep = false;
      delete work.quotas[a4.key];
      quotaLive.delete(a4.key);
      hubEvent({ kind: "snapshot", key: a4.key, data: { state: "", pending: [] } });
      // a5: already sleeping + cached quota 30%
      a5.keep = false;
      work.quotas[a5.key] = { remainingPercent: 30, extraTokens: null, resetsAt: fReset, fetchedAt: Date.now() - 600000 };
      window.active.delete(a5.key);
      stored();
      save();
      refreshSessions([...window.active]);
    }, futureReset);
    await p.waitForFunction(
      () => document.querySelectorAll(".card .presence.active").length === 4,
    );

    // Trigger mass sleep: ONLY a3 & a4 should sleep; a1 (kept) & a2 (working) MUST stay active with fresh quota!
    await p.locator('[data-act="sleepAll"]').click();
    await p.locator('[data-act="confirmSleep"]').click();
    await p.waitForFunction(
      () => document.querySelectorAll(".card .presence.active").length === 2,
    );

    const postSleepState = await p.evaluate(() => ({
      a1Active: state.accounts[0].active,
      a2Active: state.accounts[1].active,
      a3Active: state.accounts[2].active,
      a4Active: state.accounts[3].active,
      a5Active: state.accounts[4].active,
      q1: document.querySelector('[data-quota="1"]').innerText,
      q2: document.querySelector('[data-quota="2"]').innerText,
      q3: document.querySelector('[data-quota="3"]').innerText,
      q4: document.querySelector('[data-quota="4"]').innerText,
      q5: document.querySelector('[data-quota="5"]').innerText,
      keepBadge1: document.querySelectorAll(".card")[0].innerText.includes("Dijaga"),
    }));
    assert.equal(postSleepState.a1Active, true, "kept account must stay active");
    assert.equal(postSleepState.a2Active, true, "busy account must stay active");
    assert.equal(postSleepState.a3Active, false, "idle account should sleep");
    assert.equal(postSleepState.a4Active, false, "idle unread account should sleep");
    assert.equal(postSleepState.a5Active, false);
    assert.equal(postSleepState.keepBadge1, true);
    assert.match(postSleepState.q1, /Sisa kuota 60%[\s\S]*Dibaca/);
    assert.match(postSleepState.q2, /Sisa kuota 45%[\s\S]*Dibaca/);
    assert.match(postSleepState.q3, /Sisa kuota 80%[\s\S]*Terakhir terbaca/);
    assert.match(postSleepState.q3, /\+1 jt token/);
    assert.match(postSleepState.q4, /Kuota belum terbaca/);
    assert.match(postSleepState.q5, /Sisa kuota 30%[\s\S]*Terakhir terbaca/);

    // Trigger mass wake: sleeping accounts wake up, keep cached quota honestly until fresh read arrives
    await p.locator('[data-act="wakeAll"]').click();
    await p.waitForFunction(
      () => document.querySelectorAll(".card .presence.active").length === 5,
    );
    assert.match(await p.locator('[data-quota="3"]').innerText(), /Sisa kuota 80%[\s\S]*Terakhir ·/);
    assert.match(await p.locator('[data-quota="5"]').innerText(), /Sisa kuota 30%[\s\S]*Terakhir ·/);
    // Fresh quota read arrives for woken a3 -> upgrades to "Dibaca" with new value
    await p.evaluate((fReset) => {
      hubEvent({
        kind: "quota",
        key: state.accounts[2].key,
        status: "ok",
        source: "dom",
        data: { remainingPercent: 78, extraTokens: 1000000, resetsAt: fReset, fetchedAt: Date.now() },
      });
    }, futureReset);
    assert.match(await p.locator('[data-quota="3"]').innerText(), /Sisa kuota 78%[\s\S]*Dibaca/);
    // Kept a1 fresh quota untouched throughout
    assert.match(await p.locator('[data-quota="1"]').innerText(), /Sisa kuota 60%[\s\S]*Dibaca/);

    // App backgrounded (suspended) -> clears live freshness, preserves cached work.quotas on disk
    await p.evaluate(() => hubEvent({ kind: "suspended" }));
    assert.match(await p.locator('[data-quota="1"]').innerText(), /Sisa kuota 60%[\s\S]*Terakhir ·/);

    // =========================================================================
    // PART C3: Integration regression — Backup compatibility (1.3.2 legacy,
    //          GPT 1.3.6, Hydro 1.3.5, 1.4.0) + fresh quota re-read after restore
    // =========================================================================
    const backupChecks = await p.evaluate(() => {
      const exported = buildExportPayload(state);
      const exportedColors = exported.accounts.map((a) => a.avatarColor);
      const exportedHasBackupIds = exported.accounts.every(
        (a) => a.backupId === "" || validBackupId(a.backupId),
      );

      // (a) Legacy 1.3.2 backup (no backupId, no avatarColor, legacy autoApprove: true)
      const legacy132 = {
        settings: {
          name: "Yons 132",
          dark: false,
          view: "grid",
          panels: 2,
          notifyDone: false,
          snippets: false,
          autoApprove: true,
          rules: { weather: true },
        },
        accounts: [
          { id: 1, name: "Akun 132", email: "lama132@example.com", pic: 3, photo: "" },
        ],
        watched: [1],
        skills: [],
      };
      const legacy132Valid = validateBackupPayloadJS(legacy132);
      const legacy132Plan = applyBackupPlan(state, legacy132, "replace");

      // (b) GPT-branch 1.3.6 backup (has backupId, no avatarColor)
      const gptBackupId = "11111111-2222-3333-4444-555555555555";
      const gpt136 = {
        ...legacy132,
        accounts: [
          {
            id: 1,
            backupId: gptBackupId,
            name: "Akun 136",
            email: "gpt136@example.com",
            pic: 2,
            photo: "",
          },
        ],
      };
      const gpt136Plan = applyBackupPlan(state, gpt136, "replace");

      // (c) Hydro-branch 1.3.5 backup (no backupId, has avatarColor)
      const hydro135 = {
        ...legacy132,
        accounts: [
          {
            id: 1,
            name: "Akun 135",
            email: "hydro135@example.com",
            pic: 1,
            photo: "",
            avatarColor: "indigo",
          },
        ],
      };
      const hydro135Plan = applyBackupPlan(state, hydro135, "replace");

      // (d) Invalid avatarColor rejected
      const badColor = {
        ...legacy132,
        accounts: [
          { id: 1, name: "Bad", email: "", pic: 1, photo: "", avatarColor: "neon-rainbow" },
        ],
      };
      const badColorValid = validateBackupPayloadJS(badColor);

      return {
        exportedColors,
        exportedHasBackupIds,
        exportedAutoApprove: exported.settings.autoApprove,
        exportedRules: exported.settings.rules,
        legacy132Ok: legacy132Valid.ok,
        legacy132AutoApprove: legacy132Valid.value?.settings.autoApprove,
        legacy132Rules: legacy132Valid.value?.settings.rules,
        legacy132Color: legacy132Plan.nextState?.accounts[0].avatarColor,
        gpt136BackupId: gpt136Plan.nextState?.accounts[0].backupId,
        gpt136Color: gpt136Plan.nextState?.accounts[0].avatarColor,
        hydro135Color: hydro135Plan.nextState?.accounts[0].avatarColor,
        badColorOk: badColorValid.ok,
      };
    });
    assert.deepEqual(backupChecks.exportedColors, [
      "violet",
      "teal",
      "plum",
      "",
      "rose",
    ]);
    assert.equal(backupChecks.exportedHasBackupIds, true);
    assert.equal(backupChecks.exportedAutoApprove, false);
    assert.deepEqual(backupChecks.exportedRules, {
      time: false,
      weather: false,
      math: false,
    });
    assert.equal(backupChecks.legacy132Ok, true);
    assert.equal(backupChecks.legacy132AutoApprove, false);
    assert.deepEqual(backupChecks.legacy132Rules, {
      time: false,
      weather: false,
      math: false,
    });
    assert.equal(backupChecks.legacy132Color, "");
    assert.equal(backupChecks.gpt136BackupId, "11111111-2222-3333-4444-555555555555");
    assert.equal(backupChecks.gpt136Color, "");
    assert.equal(backupChecks.hydro135Color, "indigo");
    assert.equal(backupChecks.badColorOk, false);

    // End-to-end Replace restore -> old quotas cleared -> restored account wakes -> quota re-read succeeds & persists!
    await p.evaluate(() => {
      hubEvent({
        kind: "backupReadyApply",
        mode: "replace",
        avatarMap: {},
        data: {
          settings: {
            name: "Yons Pulih",
            dark: false,
            view: "grid",
            panels: 2,
            notifyDone: false,
            snippets: false,
            autoApprove: true,
            rules: { time: true, weather: true, math: true },
          },
          accounts: [
            {
              id: 1,
              backupId: "22222222-3333-4444-5555-666666666666",
              name: "Pulih Utama",
              email: "pulih@example.com",
              pic: 2,
              photo: "",
              avatarColor: "teal",
            },
          ],
          watched: [1],
          skills: [],
        },
      });
    });
    await p.waitForFunction(() => state.accounts.length === 1 && !state.accounts[0].active);
    assert.equal(await p.evaluate(() => Object.keys(work.quotas || {}).length), 0, "replace must wipe old quotas");
    assert.equal(await p.evaluate(() => state.autoApprove), false, "replace must keep autoApprove false");
    assert.match(await p.locator('[data-quota="1"]').innerText(), /Kuota belum terbaca/);

    // Wake restored account and deliver fresh quota (simulating post-restore DOM panel read on phone)
    await p.locator('[data-act="toggle"][data-id="1"]').click();
    await p.waitForFunction(() => state.accounts[0].active === true);
    await p.evaluate(() => {
      hubEvent({
        kind: "quota",
        key: state.accounts[0].key,
        status: "ok",
        source: "dom",
        data: {
          remainingPercent: 28,
          extraTokens: 1000000,
          resetsAt: new Date(2027, 0, 3, 0, 0, 0).getTime(),
          resetDateOnly: true,
          plan: "Gratis",
          fetchedAt: Date.now(),
        },
      });
    });
    const restoredQuotaText = await p.locator('[data-quota="1"]').innerText();
    assert.match(restoredQuotaText, /Sisa kuota 28%/);
    assert.match(restoredQuotaText, /\+1 jt token/);
    assert.match(restoredQuotaText, /Reset .*3 Jan/);
    assert.match(restoredQuotaText, /Dibaca/);

    // Reload after post-restore quota read -> quota & avatar color persist cleanly
    await p.reload();
    assert.equal(await p.evaluate(() => state.accounts[0].avatarColor), "teal");
    assert.match(await p.locator('[data-quota="1"]').innerText(), /Sisa kuota 28%[\s\S]*Terakhir terbaca/);

    // Merge restore adds a second account without wiping first account's cached quota
    await p.evaluate(() => {
      hubEvent({
        kind: "backupReadyApply",
        mode: "merge",
        avatarMap: {},
        data: {
          settings: {
            name: "Lain",
            dark: true,
            view: "list",
            panels: 4,
            notifyDone: false,
            snippets: false,
          },
          accounts: [
            {
              id: 1,
              name: "Pulih Kedua",
              email: "kedua@example.com",
              pic: 4,
              photo: "",
              avatarColor: "plum",
            },
          ],
          watched: [1],
          skills: [],
        },
      });
    });
    assert.equal(await p.evaluate(() => state.accounts.length), 2);
    assert.match(await p.locator('[data-quota="1"]').innerText(), /Sisa kuota 28%/);
    assert.match(await p.locator('[data-quota="2"]').innerText(), /Kuota belum terbaca/);

    // Responsive layout check across 320..1200px, grid/list, light/dark
    for (const dark of [false, true]) {
      await p.evaluate((d) => {
        state.dark = d;
        render();
      }, dark);
      for (const width of [320, 360, 390, 414, 800, 1200]) {
        await p.setViewportSize({ width, height: 740 });
        for (const view of ["grid", "list"]) {
          await p.evaluate((v) => {
            state.view = v;
            render();
          }, view);
          assert.equal(
            await p.evaluate(() => document.body.scrollWidth <= innerWidth),
            true,
            `overflow at ${width}px view=${view} dark=${dark}`,
          );
        }
      }
    }

    assert.deepEqual(errors, [], "dashboard errors: " + errors.join("; "));
    assert.deepEqual(
      consoleErrors,
      [],
      "dashboard console/CSP errors: " + consoleErrors.join("; "),
    );
    assert.deepEqual(
      unhandled,
      [],
      "dashboard must stay strictly offline: " + unhandled.join(", "),
    );
    await dashCtx.close();

    console.log(
      "PASS Ruang Muse 1.4.0: quota DOM ID/EN + RSC/REST/hydrated + 60s throttle + diagnostics, 5-state radar with 1.3.6 signals, avatar color palette, quota sorting, theme contrast (light/dark/custom accents), mass sleep/wake + keep account, legacy/GPT/Hydro backup restore + quota re-read, responsive layout",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
