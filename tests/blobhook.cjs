// Regression tests for Ruang Muse 1.3.3 blob-download retention hook:
// a blob revoked right after the click must still be claimable by the
// native staging script (with the per-WebView token), while page semantics,
// caps, TTL, and origin gating stay intact. Offline, routed pages only.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");

const hook = fs.readFileSync(
  path.join(__dirname, "../app/src/main/assets/blobhook.js"),
  "utf8",
);
const newHook = () => ({
  slot: "__rm_dl_" + crypto.randomBytes(16).toString("hex"),
  probe: crypto.randomBytes(16).toString("hex"),
  proof: crypto.randomBytes(16).toString("hex"),
  token: crypto.randomBytes(32).toString("hex"),
});
// Mirrors Downloads.blobHookCode() exactly.
const installCode = (h) =>
  `(()=>{"use strict";` +
  `if(!['https://muse.ai','https://www.muse.ai'].includes(location.origin)||top!==self)return 'origin';` +
  `const d=Object.getOwnPropertyDescriptor(window,${JSON.stringify(h.slot)});` +
  `if(d){if(typeof d.value==='function'&&!d.writable&&!d.configurable){` +
  `try{if(d.value(${JSON.stringify(h.probe)})===${JSON.stringify(h.proof)})return 'ok';}catch(e){}}return 'conflict';}` +
  `const init=(\n${hook}\n);` +
  `return init(${JSON.stringify(h.slot)},${JSON.stringify(h.probe)},${JSON.stringify(h.proof)},${JSON.stringify(h.token)})?'ok':'conflict';})()`;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) =>
      r.fulfill({ contentType: "text/html", body: "<!doctype html><title>t</title>" }),
    );
    let h = newHook();
    const load = async (host = "muse.ai") => {
      h = newHook();
      await p.goto("https://" + host + "/");
      return p.evaluate(installCode(h));
    };
    const claim = (url, token = h.token) =>
      p.evaluate(
        ([slot, t, u]) => {
          const d = Object.getOwnPropertyDescriptor(window, slot);
          if (!d || typeof d.value !== "function") return { st: "missing" };
          const b = d.value({ op: "claim", t, url: u });
          if (b === "denied") return { st: "denied" };
          if (!b) return { st: "null" };
          return b.text().then((text) => ({
            st: "blob",
            size: b.size,
            type: b.type,
            text: text.slice(0, 64),
          }));
        },
        [h.slot, token, url],
      );
    const stats = () =>
      p.evaluate(
        ([slot, t]) =>
          Object.getOwnPropertyDescriptor(window, slot).value({
            op: "stats",
            t,
          }),
        [h.slot, h.token],
      );

    // 1. Install + idempotent reinstall (document-start + fallback inject).
    assert.equal(await load(), "ok", "install on muse.ai");
    assert.equal(await p.evaluate(installCode(h)), "ok", "reinstall idempotent");
    const desc = await p.evaluate(
      (slot) => {
        const d = Object.getOwnPropertyDescriptor(window, slot);
        return {
          enumerable: d.enumerable,
          writable: d.writable,
          configurable: d.configurable,
        };
      },
      h.slot,
    );
    assert.deepEqual(desc, {
      enumerable: false,
      writable: false,
      configurable: false,
    });

    // 2. Core bug: revoke immediately after "click"; fetch dies, claim lives.
    const url1 = await p.evaluate(() => {
      const blob = new Blob(["halo blob 1.3.3"], { type: "text/plain" });
      const u = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = u;
      a.download = "halo.txt";
      document.body.append(a);
      URL.revokeObjectURL(u); // page revokes before native staging reads it
      return u;
    });
    const fetchAfterRevoke = await p.evaluate(async (u) => {
      try {
        await fetch(u);
        return "ok";
      } catch (e) {
        return "failed";
      }
    }, url1);
    assert.equal(fetchAfterRevoke, "failed", "fetch(blob:) dies after revoke");
    assert.deepEqual(await claim(url1), {
      st: "blob",
      size: 15,
      type: "text/plain",
      text: "halo blob 1.3.3",
    });

    // 3. Token gate + unknown URL.
    assert.equal((await claim(url1, "0".repeat(64))).st, "denied");
    assert.equal((await claim("blob:https://muse.ai/tidak-ada")).st, "null");
    assert.deepEqual(await stats(), { entries: 1, totalBytes: 15 });

    // 4. Page semantics: original errors still throw, live blob still loads.
    const threw = await p.evaluate(() => {
      try {
        URL.createObjectURL("bukan blob");
        return "no-throw";
      } catch (e) {
        return e.constructor.name;
      }
    });
    assert.equal(threw, "TypeError", "original createObjectURL error kept");
    const imgOk = await p.evaluate(async () => {
      // 1x1 PNG
      const bytes = Uint8Array.from(
        atob(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
        ),
        (c) => c.charCodeAt(0),
      );
      const u = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      const ok = await new Promise((res) => {
        const im = new Image();
        im.onload = () => res(im.naturalWidth === 1);
        im.onerror = () => res(false);
        im.src = u;
      });
      URL.revokeObjectURL(u);
      return { ok, url: u };
    });
    assert.equal(imgOk.ok, true, "live blob image still loads for the page");
    assert.equal((await claim(imgOk.url)).type, "image/png");

    // 5. Oversize, empty, and MediaSource blobs are not retained.
    const skipped = await p.evaluate(() => {
      const big = URL.createObjectURL(
        new Blob([new Uint8Array(20 * 1024 * 1024 + 1)]),
      );
      const empty = URL.createObjectURL(new Blob([]));
      let media = null;
      if (typeof MediaSource !== "undefined") {
        media = URL.createObjectURL(new MediaSource());
      }
      return { big, empty, media };
    });
    assert.equal((await claim(skipped.big)).st, "null", ">20MB not retained");
    assert.equal((await claim(skipped.empty)).st, "null", "empty not retained");
    if (skipped.media)
      assert.equal((await claim(skipped.media)).st, "null", "MediaSource skipped");

    // 6. Entry cap: oldest evicted, newest kept.
    const many = await p.evaluate(() => {
      const urls = [];
      for (let i = 0; i < 40; i++)
        urls.push(URL.createObjectURL(new Blob(["x" + i])));
      return urls;
    });
    const st6 = await stats();
    assert.ok(st6.entries <= 32, "entries capped: " + st6.entries);
    assert.equal((await claim(many[0])).st, "null", "oldest evicted");
    assert.equal((await claim(many[39])).st, "blob", "newest retained");

    // 7. Total-bytes cap evicts oldest large blobs.
    assert.equal(await load(), "ok");
    const large = await p.evaluate(() => {
      const urls = [];
      for (let i = 0; i < 4; i++)
        urls.push(
          URL.createObjectURL(new Blob([new Uint8Array(17 * 1024 * 1024)])),
        );
      return urls;
    });
    const st7 = await stats();
    assert.ok(
      st7.totalBytes <= 64 * 1024 * 1024,
      "total capped: " + st7.totalBytes,
    );
    assert.equal((await claim(large[0])).st, "null", "oldest large evicted");
    assert.equal((await claim(large[3])).size, 17 * 1024 * 1024);

    // 8. TTL: revoked entries expire after 5 minutes.
    assert.equal(await load(), "ok");
    const ttlUrl = await p.evaluate(() => {
      const u = URL.createObjectURL(new Blob(["kedaluwarsa"]));
      URL.revokeObjectURL(u);
      return u;
    });
    assert.equal((await claim(ttlUrl)).st, "blob", "fresh revoked claimable");
    await p.evaluate(() => {
      const real = Date.now;
      window.__realNow = real;
      Date.now = () => real() + 6 * 60 * 1000;
    });
    assert.equal((await claim(ttlUrl)).st, "null", "revoked TTL expired");
    await p.evaluate(() => {
      Date.now = window.__realNow;
    });

    // An expired entry must not become eligible again on a late revoke.
    const lateUrl = await p.evaluate(() => {
      const u = URL.createObjectURL(new Blob(["lama"]));
      const real = Date.now;
      Date.now = () => real() + 11 * 60 * 1000;
      URL.revokeObjectURL(u);
      Date.now = real;
      return u;
    });
    assert.equal((await claim(lateUrl)).st, "null");
    // Simulate an idle document. Turn the clock back before querying so that
    // only timer-driven eviction can make this assertion pass.
    const idleUrl = await p.evaluate(() => {
      const original = window.setTimeout, now = Date.now;
      let timer;
      window.setTimeout = (fn, ms) => { timer = {fn, ms}; return 0; };
      const u = URL.createObjectURL(new Blob(["idle"]));
      URL.revokeObjectURL(u);
      window.setTimeout = original;
      if (!timer || timer.ms !== 300000) throw Error("TTL revoke");
      Date.now = () => now() + 301000;
      timer.fn();
      Date.now = now;
      return u;
    });
    assert.equal((await claim(idleUrl)).st, "null");
    // 9. Foreign origin: hook refuses, page URL functions untouched.
    assert.equal(await load("example.com"), "origin");
    const foreign = await p.evaluate((slot) => {
      const u = URL.createObjectURL(new Blob(["asing"]));
      return {
        hasSlot: Object.prototype.hasOwnProperty.call(window, slot),
        url: u,
      };
    }, h.slot);
    assert.equal(foreign.hasSlot, false, "no slot on foreign origin");

    assert.deepEqual(errors, [], "no page errors: " + errors.join("; "));
    console.log(
      "PASS Ruang Muse 1.3.3 blob hook: revoke-surviving claim, token gate, " +
        "page semantics, size/entry/total caps, revoked TTL, origin gate",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
