// Runs in a Muse document only. It has no Android bridge and never reads login fields.
((slot, probe, proof, nonce) => {
  "use strict";
  const origins = ["https://muse.ai", "https://www.muse.ai"];
  if (!origins.includes(location.origin) || top !== self) return false;
  if (
    typeof slot !== "string" ||
    !/^__rm_[0-9a-f]{32,}$/.test(slot) ||
    typeof probe !== "string" ||
    !/^[0-9a-f]{32,}$/.test(probe) ||
    typeof proof !== "string" ||
    !/^[0-9a-f]{32,}$/.test(proof) ||
    typeof nonce !== "string" ||
    !/^[0-9a-f]{32,}$/.test(nonce)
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
  const all = (root, sel) => Array.from(root.querySelectorAll(sel));
  const visible = (e) =>
    !!e &&
    !!e.getClientRects().length &&
    getComputedStyle(e).visibility !== "hidden" &&
    !e.closest("[hidden],[aria-hidden=true]");
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const title = (e) =>
    norm(e?.getAttribute("aria-label") || e?.title || e?.innerText);
  const live = (e) =>
    visible(e) && !e.disabled && e.getAttribute("aria-disabled") !== "true";
  const buttons = (root) => all(root, "button,[role=button]").filter(visible);
  const last = (sel) => all(document, sel).filter(visible).at(-1);
  const userSelector =
    '[data-message-author-role=user],[data-message-role=user],[data-role="user"],[data-testid="user-message"],[data-author="user"],[data-testid="message-user"]';
  const assistantSelector =
    '[data-message-author-role=assistant],[data-message-role=assistant],[data-role="assistant"],[data-testid="assistant-message"],[data-author="assistant"]';
  const content =
    userSelector +
    "," +
    assistantSelector +
    ",.markdown,pre,code,[data-message-content],[contenteditable=true]";
  const inputText = (e) => (e?.tagName === "TEXTAREA" ? e.value : e?.innerText);
  const wordSend =
    /^(kirim|kirim pesan|send|send message|send prompt|submit message)(\s*\(enter\))?$/i;
  const approve =
    /^(allow|allow once|approve|confirm|izinkan|izinkan sekali|setujui|konfirmasi|approve once)$/i;
  const deny =
    /^(deny|decline|reject|tolak|jangan izinkan|batalkan|cancel|don't allow)$/i;
  const sentCards = new Set();
  const pageId = crypto.randomUUID();
  const clean = (s) => norm(s).replace(/^(anda|you)\s*:\s*/i, "");
  let intent = null,
    reviewed = null,
    ambiguous = false,
    current = null;
  const finishSelector =
    '[data-testid="task-completed"],[data-task-status="completed"]';
  const errorSelector =
    '[data-status="failed"],[data-testid="message-error"],[data-testid="task-error"]';
  let task = "",
    serial = 0,
    job = null,
    observed = null;
  const messageKey = (e) => e?.dataset.messageId || e?.id || "";
  const conversationSelector =
    "[data-conversation-id],[data-thread-id],[data-chat-id],[data-conversation]";
  function context(editor) {
    // Only use markers on the editor's own branch. Other elements (for
    // example a conversation list or an account picker) can identify peers.
    const root = editor?.closest(conversationSelector);
    const owner = editor?.closest("[data-account-id],[data-current-user-id]");
    const account =
      owner?.dataset.accountId || owner?.dataset.currentUserId || "";
    const thread =
      root?.dataset.conversationId ||
      root?.dataset.threadId ||
      root?.dataset.chatId ||
      root?.dataset.conversation ||
      location.pathname.match(
        /^\/(?:chat|conversation|thread|c)\/([^/]+)\/?$/i,
      )?.[1] ||
      "";
    return { route: location.href, root, account, thread };
  }
  function sameContext(before, editor) {
    const now = context(editor);
    return ["route", "root", "account", "thread"].every(
      (k) => before[k] === now[k],
    );
  }
  function anchor(editor) {
    const users = all(document, userSelector).filter(visible);
    const user = users.at(-1);
    return {
      ...context(editor),
      editor,
      user,
      oldKey: messageKey(user),
      oldText: norm(user?.innerText),
      ids: new Set(users.map(messageKey).filter(Boolean)),
      count: users.length,
    };
  }
  function unchanged(a, editor) {
    return (
      a.editor === editor &&
      sameContext(a, editor) &&
      last(userSelector) === a.user &&
      messageKey(a.user) === a.oldKey &&
      norm(a.user?.innerText) === a.oldText
    );
  }
  function newMessage(a, text) {
    if (!sameContext(a, a.editor)) return false;
    const users = all(document, userSelector).filter(visible),
      latest = users.at(-1);
    if (!latest || latest === a.user || norm(latest.innerText) !== norm(text))
      return false;
    const id = messageKey(latest);
    return id
      ? !a.ids.has(id)
      : users.length > a.count && (!a.user || users.includes(a.user));
  }
  function inspect() {
    reviewed = null;
    const e = composer();
    if (!e) return ambiguous ? "ambiguous" : "wait";
    const a = anchor(e);
    if (
      [a.account, a.thread].some(
        (x) => !x.trim() || x.length > 100 || /^(new|undefined|null)$/i.test(x),
      )
    )
      return "manual";
    if (hasDraft(e)) return "draft";
    if (approvals().length) return "approval";
    reviewed = { ...a, ticket: crypto.randomUUID(), at: Date.now() };
    return {
      ticket: reviewed.ticket,
      account: a.account.slice(0, 100),
      thread: a.thread.slice(0, 100),
    };
  }
  const digest = (s) => {
    let h = 0;
    for (let i = 0; i < s.length; i++)
      h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
    return h.toString(36);
  };
  function composer() {
    ambiguous = false;
    if (
      document.querySelector(
        "input[type=password],input[autocomplete=one-time-code]",
      )
    )
      return null;
    const list = all(
      document,
      'textarea,[contenteditable=true],[contenteditable="plaintext-only"]',
    ).filter((e) => {
      if (
        !live(e) ||
        e.readOnly ||
        e.closest("dialog,[role=dialog]," + userSelector + ",.markdown,pre")
      )
        return false;
      const hint = [
        e.placeholder,
        e.getAttribute("aria-label"),
        e.getAttribute("data-placeholder"),
        e.getAttribute("aria-placeholder"),
        e.querySelector("[data-placeholder]")?.dataset.placeholder,
      ].join(" ");
      if (
        /\b(login|email|otp|password|sandi|passcode|comment|feedback|verification code|security code|kode verifikasi)\b|^\s*(search|cari|code|kode)\b/i.test(
          hint,
        )
      )
        return false;
      return (
        /kirim pesan|pesan untuk muse|tanya muse|ketik pesan|message muse|send a message|send message|ask muse|type a message|write a message|pesan ke muse|^\s*message\s*$|what can i help/i.test(
          hint,
        ) ||
        !!e.closest(
          '[data-testid*="composer" i],[data-composer],form[aria-label*="message" i]',
        ) ||
        !!(
          e.closest("form") &&
          buttons(e.closest("form")).some((b) =>
            /^(kirim pesan|send message)$/i.test(title(b)),
          )
        ) ||
        !!e.matches(".ProseMirror,[data-lexical-editor=true]") ||
        !!(
          e.parentElement &&
          /kirim pesan|message muse|ask muse|send a message/i.test(
            e.parentElement.innerText,
          )
        )
      );
    });
    ambiguous = list.length > 1;
    return list.length === 1 ? list[0] : null;
  }
  function scope(e) {
    const form = e.closest('form,[data-testid="composer"],[data-composer]');
    if (form) return form;
    for (let p = e.parentElement, i = 0; p && i < 6; i++, p = p.parentElement) {
      if (p === document.body || p.matches("main,[role=main]")) break;
      if (
        buttons(p).some((b) => wordSend.test(title(b))) ||
        p.querySelector("input[type=file]")
      )
        return p;
    }
    return e.parentElement?.parentElement || e.parentElement;
  }
  function sendControl(e) {
    const candidates = buttons(scope(e)).filter(
      (b) =>
        wordSend.test(title(b)) ||
        /^(send-button|send-message|composer-send|composer-send-button|send-message-button)$/.test(
          b.dataset.testid,
        ),
    );
    if (candidates.length === 1) return candidates[0];
    const submit = all(scope(e), "button[type=submit]").filter(visible);
    return candidates.length === 0 &&
      submit.length === 1 &&
      !title(submit[0]) &&
      e.closest("form")
      ? submit[0]
      : null;
  }
  // A key or button is only an intention. Never export its draft.
  function remember(e, text, batch = "") {
    if (!norm(text)) return;
    const item = { ...anchor(e), text, at: Date.now(), batch };
    intent = item;
    setTimeout(() => {
      if (intent === item) intent = null;
    }, 30000);
  }
  function acceptIntent() {
    if (!intent) return;
    if (Date.now() - intent.at > 30000 || !sameContext(intent, intent.editor)) {
      intent = null;
      return;
    }
    if (!newMessage(intent, intent.text)) return;
    current = intent;
    intent = null;
    task = clean(current.text).slice(0, 2000);
    current.text = "";
    serial++;
  }
  for (const event of ["input", "change", "drop", "paste"])
    document.addEventListener(
      event,
      (e) => {
        if (!e.isTrusted || !job || job.clicked) return;
        if (
          scope(job.editor)?.contains(e.target) ||
          e.target.matches?.("input[type=file]")
        )
          job.edited = true;
      },
      true,
    );
  document.addEventListener(
    "click",
    (event) => {
      const b = event.target.closest?.("button,[role=button]");
      if (!b || !event.isTrusted) return;
      const e = composer();
      if (e && sendControl(e) === b && live(b)) remember(e, inputText(e));
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (
        !event.isTrusted ||
        event.key !== "Enter" ||
        event.isComposing ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const e = composer();
      if (e?.contains(event.target) && live(sendControl(e)))
        remember(e, inputText(e));
    },
    true,
  );
  function approvals() {
    const found = new Map();
    for (const yes of buttons(document).filter(
      (b) => approve.test(title(b)) && live(b),
    )) {
      const box = yes.closest(
        '[data-approval-id],[data-testid*="approval" i],[role=alertdialog],[role=dialog],dialog',
      );
      let card = box;
      if (!card || !buttons(card).some((b) => deny.test(title(b)))) {
        card = yes.parentElement;
        for (let i = 0; i < 5 && card; i++, card = card.parentElement) {
          if (buttons(card).some((b) => deny.test(title(b)))) break;
        }
      }
      if (
        !card ||
        card === document.body ||
        card.closest(userSelector + ",.markdown,pre,code") ||
        !buttons(card).some((b) => deny.test(title(b)))
      )
        continue;
      const id = card.getAttribute("data-approval-id");
      found.set(card, { id, yes, card });
    }
    return [...found.values()];
  }
  // Auto approval needs an explicit, single read-only operation with an exact
  // label. A generic Approve button, prose or category alone never qualifies.
  const safeActions = {
    get_current_time: [
      "time",
      /^(get current time|check current time|lihat waktu saat ini|cek waktu saat ini)$/i,
    ],
    get_weather: [
      "weather",
      /^(get weather|check weather|lihat cuaca|cek cuaca)$/i,
    ],
    calculate: [
      "math",
      /^(calculate|basic calculation|hitung|perhitungan dasar)$/i,
    ],
  };
  function safeAction({ id, yes, card }, enabled) {
    if (
      !id ||
      sentCards.has(id) ||
      !card.isConnected ||
      card.closest(content) ||
      !card.matches("[data-approval-id][data-action]") ||
      card.dataset.status !== "pending" ||
      card.querySelector(
        "input,textarea,select,iframe,a,[contenteditable],[data-action],[data-approval-id],form",
      ) ||
      card.closest("form") ||
      buttons(card).length !== 2 ||
      !live(yes)
    )
      return;
    // Extra payload or controls make the operation ambiguous.
    const parentDialog = card.parentElement?.closest(
      "[role=dialog],[role=alertdialog],dialog,[data-approval-id],[data-action]",
    );
    if (
      parentDialog ||
      card.querySelectorAll("button,[role=button]").length !== 2
    )
      return;
    const allowedData = [
      "data-approval-id",
      "data-status",
      "data-action",
      "data-action-label",
      "data-testid",
    ];
    for (const el of [card, ...card.querySelectorAll("*")]) {
      if (
        el
          .getAttributeNames()
          .some(
            (name) => name.startsWith("data-") && !allowedData.includes(name),
          )
      )
        return;
    }
    if (
      !/^(allow once|izinkan sekali|setujui|approve|approve once)$/i.test(
        norm(yes.innerText),
      )
    )
      return;
    const action = card.getAttribute("data-action");
    if (!Object.hasOwn(safeActions, action)) return;
    const [category, label] = safeActions[action];
    const heading = card.querySelector(
      "[data-action-label],h2,h3,[role=heading]",
    );
    if (
      !visible(heading) ||
      !buttons(card).some((b) => live(b) && deny.test(title(b)))
    )
      return;
    if (!enabled.includes(category) || !label.test(norm(heading.innerText)))
      return;
    const clone = card.cloneNode(true);
    clone.querySelectorAll("button,[role=button]").forEach((b) => b.remove());
    if (!label.test(norm(clone.textContent))) return;
    // Reject high-risk class tokens while allowing purely decorative borders.
    if (
      [card, ...card.querySelectorAll("*")].some((el) =>
        /(?:^|[^a-z])(pay|payment|order|delete|remove|erase|password|credential|bayar|hapus|sandi|token|otp|pin)(?:$|[^a-z])/i.test(
          el.getAttribute("class") || "",
        ),
      )
    )
      return;
    const meta = [
      // Decorative classes like "border" are not instructions.
      card.textContent,
      ...[card, ...card.querySelectorAll("*")].flatMap((el) =>
        Array.from(el.attributes, (attr) =>
          attr.name === "class" || attr.name === "style" ? "" : attr.value,
        ),
      ),
      card.parentElement?.getAttribute("aria-label"),
    ].join(" ");
    if (
      /pay|checkout|beli|bayar|order|transfer|purchase|wallet|hapus|delete|remove|erase|destroy|kredensial|credential|sandi|password|passkey|login|sign.?in|token|secret|otp|auth|pin\b|payment|account|rekening|kartu|akses|permission|pembelian|transaksi|kunci|bank|email|verifikasi|saldo|api.key|reset/i.test(
        meta,
      )
    )
      return;
    if (
      !/^(allow once|izinkan sekali|setujui|approve|approve once)$/i.test(
        title(yes),
      )
    )
      return;
    sentCards.add(id);
    yes.click();
    return category;
  }
  function snapshot(req) {
    const pending = approvals();
    const auto = [];
    if (!document.hidden && req.enabled?.length)
      for (const item of pending) {
        const category = safeAction(item, req.enabled);
        if (category) auto.push(category);
      }
    const user = last(userSelector);
    const msg = clean(user?.innerText);
    const messageId = user?.dataset.messageId || user?.id || digest(msg);
    const busy =
      !!last(
        '[data-status=streaming],[data-status=working],[data-testid="stop-button"],[data-testid="stop-generating"]',
      ) ||
      buttons(document).some((b) =>
        /^(stop generating|stop response|stop working|hentikan respons|hentikan pembuatan|hentikan tugas|stop|hentikan)$/i.test(
          title(b),
        ),
      );
    acceptIntent();
    if (current && !sameContext(current, current.editor)) {
      current = null;
      task = "";
    }
    if (msg && messageId !== observed) {
      if (task && task !== msg.slice(0, 2000)) {
        task = "";
        current = null;
      }
      if (busy && !task && !intent) {
        task = msg.slice(0, 2000);
        serial++;
        current = { ...context(composer()), batch: "", external: true };
      }
      observed = messageId;
    }
    // A stream can pause for minutes. Only a marker after this user turn
    // can establish completion, even if the page recycled the same element.
    function currentMarker(sel) {
      const marker = last(sel);
      return !!(
        task &&
        user &&
        marker &&
        msg.slice(0, 2000) === task &&
        user.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    }
    const error = currentMarker(errorSelector),
      finished = currentMarker(finishSelector);
    const state = pending.length
      ? "waiting"
      : error
        ? "failed"
        : busy
          ? "working"
          : finished
            ? "done"
            : task
              ? "sent"
              : "";
    return {
      state,
      task,
      serial,
      run: task ? pageId + "-" + serial : "",
      completion: state === "done" && !!current && !current.external,
      batch: current?.batch || "",
      auto,
      pending: pending
        .map(({ id, card }, i) => digest(id || norm(card.innerText) + i))
        .slice(0, 100),
    };
  }
  const previews = (root) =>
    all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-testid="attachment"],[data-testid="attachment-preview"],[data-attachment-id],[aria-label*="remove file" i],[aria-label*="hapus lampiran" i],[aria-label*="remove attachment" i]',
    ).filter(visible);
  function attached(root) {
    const f = job.input,
      files = job.files;
    if (
      !f ||
      !root.contains(f) ||
      f.files.length !== files.length ||
      files.some((file, i) => file !== f.files[i]) ||
      all(root, "input[type=file]").some((x) => x !== f && x.files.length)
    )
      return false;
    const thumbnails = all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-attachment-id] img',
    ).filter(visible);
    if (
      thumbnails.length >
      files.filter((file) => file.type.startsWith("image/")).length
    )
      return false;
    for (const selector of [
      "[data-attachment-id]",
      '[data-testid="attachment"]',
      '[data-testid="attachment-preview"]',
      '[aria-label*="remove attachment" i]',
      '[aria-label*="remove file" i]',
      '[aria-label*="hapus lampiran" i]',
    ]) {
      const count = all(root, selector).filter(visible).length;
      if (count && count !== files.length) return false;
    }
    // Only accept an exact list. A substring or a count of anonymous thumbnails
    // cannot establish that these are the same uploads the user picked.
    const copy = root.cloneNode(true);
    copy
      .querySelectorAll(
        "input,textarea,[contenteditable],button,[role=button],svg,script,style",
      )
      .forEach((node) => node.remove());
    const names = files.map((file) => norm(file.name));
    if (new Set(names).size !== names.length) return false;
    const list = norm(copy.textContent);
    return [", ", ",", " ", "", " · ", "; "].some(
      (sep) => names.join(sep) === list,
    );
  }
  const writing = (root) =>
    !!all(
      root,
      "[role=progressbar],progress,[aria-busy=true],[data-uploading=true]",
    ).find(visible) || /uploading|mengunggah/i.test(root.innerText);
  function hasDraft(editor) {
    const root = scope(editor);
    return !!(
      norm(inputText(editor)) ||
      previews(root).length ||
      writing(root) ||
      all(root, "input[type=file]").some((f) => f.files.length)
    );
  }
  function prepare(req) {
    const editor = composer();
    if (!editor) return ambiguous ? "ambiguous" : "wait";
    if (job) return "busy";
    const approved = reviewed;
    reviewed = null;
    if (
      !req.ticket ||
      !approved ||
      approved.ticket !== req.ticket ||
      Date.now() - approved.at > 120000 ||
      !unchanged(approved, editor)
    )
      return "changed";
    if (hasDraft(editor)) return "draft";
    if (approvals().length) return "approval";
    job = {
      id: req.id,
      ...anchor(editor),
      batch: req.batch || "",
      files: [],
      chunks: [],
      clicked: false,
    };
    return "ok";
  }
  function dispatch(req) {
    if (!origins.includes(location.origin) || top !== self) return "blocked";
    if (typeof req === "string" && same(req, probe)) return proof;
    if (
      !req ||
      typeof req !== "object" ||
      !hasOwn.call(req, "nonce") ||
      !same(req.nonce, nonce)
    )
      return "blocked";
    if (req.op === "inspect") return inspect();
    if (req.op === "diagnose") {
      const editor = composer();
      return {
        page: document.readyState !== "loading",
        composer: !!editor,
        send: !!(editor && sendControl(editor)),
        task: !!(
          last(userSelector) ||
          last(assistantSelector) ||
          last(
            "[data-task-status],[data-status=working],[data-status=streaming]",
          )
        ),
        files: !!(editor && scope(editor).querySelector("input[type=file]")),
      };
    }
    if (req.op === "snapshot") return snapshot(req);
    if (req.op === "prepare") return prepare(req);
    if (!job || req.id !== job.id) return "lost";
    if (req.op === "clear") {
      job = null;
      return "ok";
    }
    const e = job.editor;
    if (req.op === "verify") {
      if (!sameContext(job, e)) return "uncertain";
      if (newMessage(job, job.text)) {
        acceptIntent();
        return "confirmed";
      }
      return e.isConnected && !norm(inputText(e)) ? "submitted" : "wait";
    }
    if (job.clicked || !e.isConnected || composer() !== e) return "lost";
    if (!unchanged(job, e)) return "changed";
    if (job.edited) return "draft";
    if (req.op === "chunk") {
      job.chunks.push(Uint8Array.from(atob(req.bytes), (c) => c.charCodeAt(0)));
      if (req.name) {
        job.files.push(new File(job.chunks, req.name, { type: req.mime }));
        job.chunks = [];
      }
      return "ok";
    }
    const root = scope(e);
    if (req.op === "fill") {
      if (norm(inputText(e)) || previews(root).length || writing(root))
        return "draft";
      if (all(root, "input[type=file]").some((f) => f.files.length))
        return "draft";
      if (job.files.length) {
        const dt = new DataTransfer();
        job.files.forEach((file) => dt.items.add(file));
        const inputs = all(root, "input[type=file]").filter(
          (i) => !i.disabled && (job.files.length === 1 || i.multiple),
        );
        if (inputs.length !== 1) return "attachment";
        const f = (job.input = inputs[0]);
        f.files = dt.files;
        f.dispatchEvent(new Event("input", { bubbles: true }));
        f.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (!unchanged(job, e) || !e.isConnected || norm(inputText(e)))
        return "draft";
      job.text = req.text;
      job.filled = Date.now();
      if (e.tagName === "TEXTAREA") {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        ).set.call(e, req.text);
        e.dispatchEvent(
          new InputEvent("input", {
            data: req.text,
            inputType: "insertText",
            bubbles: true,
          }),
        );
      } else {
        e.focus();
        if (
          !document.execCommand("insertText", false, req.text) &&
          !norm(inputText(e))
        ) {
          e.dispatchEvent(
            new InputEvent("beforeinput", {
              data: req.text,
              inputType: "insertText",
              bubbles: true,
              cancelable: true,
            }),
          );
        }
      }
      return "ok";
    }
    if (req.op === "send") {
      if (norm(inputText(e)) !== norm(job.text)) return "draft";
      if (approvals().length) return "approval";
      if (
        !job.files.length &&
        (previews(root).length ||
          writing(root) ||
          all(root, "input[type=file]").some((f) => f.files.length))
      )
        return "draft";
      if (job.files.length) {
        if (
          /failed to upload|upload failed|gagal mengunggah|unggahan gagal/i.test(
            root.innerText,
          )
        )
          return "attachment";
        if (writing(root)) {
          job.filled = Date.now();
          return "wait";
        }
        if (Date.now() - job.filled < 1600) return "wait";
        if (!attached(root))
          return Date.now() - job.filled > 6500 ? "attachment" : "wait";
      }
      const button = sendControl(e);
      if (!live(button)) return "wait";
      job.clicked = true;
      remember(e, job.text, job.batch);
      button.click();
      return "clicked";
    }
    return "invalid";
  }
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
