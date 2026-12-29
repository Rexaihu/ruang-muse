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
  const inputText = (e) => (e?.tagName === "TEXTAREA" ? e.value : e?.innerText);
  const wordSend =
    /^(kirim|kirim pesan|send|send message|send prompt|submit message)(\s*\(enter\))?$/i;
  const approve =
    /^(allow|allow once|approve|confirm|izinkan|izinkan sekali|setujui|konfirmasi|approve once)$/i;
  const deny =
    /^(deny|decline|reject|tolak|jangan izinkan|batalkan|cancel|don't allow)$/i;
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
  const JOB_TTL_MS = 120000;
  const JOB_IDLE_TTL_MS = 45000;
  let task = "",
    serial = 0,
    job = null,
    observed = null,
    mutating = false;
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
    const allUsers = all(document, userSelector);
    const users = allUsers.filter(visible);
    const user = users.at(-1);
    return {
      ...context(editor),
      editor,
      user,
      oldKey: messageKey(user),
      oldText: norm(user?.innerText),
      ids: new Set(allUsers.map(messageKey).filter(Boolean)),
      nodes: new Set(allUsers),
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
  const messageAttachmentSelector =
    'img[src^="blob:"],img[src^="data:"],video,audio,a[download],a[href^="blob:"],a[href^="data:"],[data-attachment-id],[data-testid="attachment"],[data-testid="attachment-preview"],[data-testid*="attachment" i],[data-file-name],[data-filename]';
  function messageBodyText(el) {
    if (!el) return "";
    if (!el.querySelector(messageAttachmentSelector)) return norm(el.innerText);
    const clone = el.cloneNode(true);
    clone
      .querySelectorAll(messageAttachmentSelector)
      .forEach((n) => n.remove());
    return norm(clone.textContent);
  }
  function hasMessageAttachment(el, files) {
    if (!files || !files.length) return true;
    if (!el) return false;
    if (
      el.matches(
        '[data-has-attachments="true"],[data-attachment-count]:not([data-attachment-count="0"])',
      )
    )
      return true;
    if (all(el, messageAttachmentSelector).some(visible)) return true;
    const names = files.map((f) => norm(f.name).toLowerCase()).filter(Boolean);
    if (
      names.length &&
      all(el, "img").some(
        (img) =>
          visible(img) &&
          names.some((n) =>
            [img.alt, img.title].some(
              (v) => v && norm(v).toLowerCase().includes(n),
            ),
          ),
      )
    )
      return true;
    return false;
  }
  function newMessage(a, text, files = null) {
    const ctxEditor = a.editor?.isConnected ? a.editor : composer();
    if (!sameContext(a, ctxEditor)) return false;
    const users = all(document, userSelector).filter(visible),
      latest = users.at(-1);
    if (!latest || latest === a.user || a.nodes?.has(latest)) return false;
    const hasFiles = !!(files && files.length);
    if (hasFiles && !hasMessageAttachment(latest, files)) return false;
    const target = norm(text);
    const textMatches =
      norm(latest.innerText) === target ||
      (hasFiles && messageBodyText(latest) === target);
    if (!textMatches) return false;
    const id = messageKey(latest);
    if (id) return !a.ids.has(id);
    return users.length > a.count && (!a.user || users.includes(a.user));
  }
  function inspect(req) {
    pruneJob(true);
    if (req?.idle === true && job && !job.clicked) releaseJob(true);
    if (job) return "busy";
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
  function remember(e, text, batch = "", files = []) {
    if (!norm(text)) return;
    const item = {
      ...anchor(e),
      text,
      at: Date.now(),
      batch,
      files: Array.isArray(files) ? files.slice() : [],
    };
    intent = item;
    setTimeout(() => {
      if (intent === item) intent = null;
    }, 30000);
  }
  function acceptIntent() {
    if (!intent) return;
    const ctxEditor = intent.editor?.isConnected ? intent.editor : composer();
    if (Date.now() - intent.at > 30000 || !sameContext(intent, ctxEditor)) {
      intent = null;
      return;
    }
    if (!newMessage(intent, intent.text, intent.files)) return;
    current = intent;
    intent = null;
    task = clean(current.text).slice(0, 2000);
    current.text = "";
    serial++;
  }
  function attachmentControl(target, root, editor) {
    if (!target || !root?.contains(target)) return false;
    if (target.matches?.("input[type=file]")) return true;
    const label = target.closest?.("label");
    if (label?.control?.matches?.("input[type=file]")) return true;
    const b = target.closest?.("button,[role=button]");
    if (!b || !root.contains(b) || b === sendControl(editor)) return false;
    const hint = [
      title(b),
      b.dataset?.testid,
      b.getAttribute("name"),
      b.getAttribute("data-action"),
    ].join(" ");
    return /attach|lampir|upload|unggah|file|berkas|image|gambar|photo|foto|media|library|pustaka|gallery|galeri|document|dokumen|paperclip|clip/i.test(
      hint,
    );
  }
  for (const event of ["input", "change", "drop", "paste"])
    document.addEventListener(
      event,
      (e) => {
        if (mutating || !e.isTrusted || !job || job.clicked) return;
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
      if (!event.isTrusted) return;
      if (
        !mutating &&
        job &&
        !job.clicked &&
        attachmentControl(event.target, scope(job.editor), job.editor)
      ) {
        job.edited = true;
      }
      const b = event.target.closest?.("button,[role=button]");
      if (!b) return;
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
  // Permission cards are observed in the same trusted document as the editor.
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
  // A snapshot is read-only even when an older caller supplies enabled rules.
  // Only explicit, unambiguous single-use choices may leave the Muse view.
  // Snapshots cannot act. Recheck the original DOM nodes at decision time.
  let choices = new Map();
  function choiceFor({id,card,yes}) {
    const actions=buttons(card), no=actions.find(b=>deny.test(title(b)));
    if(!id || actions.length!==2 || !live(no) || !live(yes) ||
       !/^(approve|allow|approve once|allow once|izinkan|izinkan sekali|setujui)$/i.test(title(yes)) ||
       !/^(deny|decline|reject|tolak|jangan izinkan|don't allow)$/i.test(title(no)) ||
       card.closest(assistantSelector+",form") ||
       card.querySelector("input,textarea,select,a,iframe,[hidden],[aria-hidden=true],[contenteditable]") ||
       card.dataset.status!=="pending" || card.outerHTML.length>12000) return null;
    const text=norm((card.dataset.action||"")+" "+card.innerText);
    if(!text || text.length>550 || /\p{Cf}/u.test(text)) return null;
    return {card,yes,no,text,label:title(yes),markup:card.outerHTML,context:context(card)};
  }
  function matchesChoice(x,y) {
    return x && y && x.card===y.card && x.yes===y.yes && x.no===y.no &&
      x.markup===y.markup && x.text===y.text && sameContext(x.context,y.card);
  }
  function listChoices(pending){
    const next=new Map();
    const rows=pending.slice(0,8).map(p=>{
      const choice=choiceFor(p);
      if(!choice || pending.filter(x=>x.id===p.id).length!==1)
        return {text:"Perlu ditinjau di Muse."};
      const existing=[...choices.values()].find(x=>matchesChoice(x,choice));
      const item=existing && performance.now()-existing.at<120000 ? existing : {...choice,ticket:crypto.randomUUID(),at:performance.now()};
      next.set(item.ticket,item);
      return {text:item.text,label:item.label,ticket:item.ticket};
    });
    choices=next;
    return rows;
  }
  function manualDecision(req){
    const item=choices.get(req.ticket);
    choices.delete(req.ticket);
    if(!item || performance.now()-item.at>=120000 || typeof req.allow!=="boolean")return "changed";
    const candidates=approvals().filter(p=>p.id===item.card.dataset.approvalId);
    if(candidates.length!==1 || !matchesChoice(item,choiceFor(candidates[0])))return "changed";
    (req.allow?item.yes:item.no).click();
    return "clicked";
  }
  function snapshot() {
    pruneJob(false);
    const pending = approvals();
    const user = last(userSelector);
    const msg = clean(messageBodyText(user));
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
    if (
      current &&
      !sameContext(
        current,
        current.editor?.isConnected ? current.editor : composer(),
      )
    ) {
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
        current = { ...context(composer()), batch: "", external: true, at: Date.now() };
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
      startedAt: current?.at || 0,
      run: task ? pageId + "-" + serial : "",
      completion: state === "done" && !!current && !current.external,
      batch: current?.batch || "",
      auto: [],
      requests:listChoices(pending),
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
  function jobExpired(j) {
    if (!j) return false;
    const now = Date.now();
    if (j.clicked) {
      return (
        now - j.touched > JOB_IDLE_TTL_MS ||
        now - j.at > JOB_TTL_MS + JOB_IDLE_TTL_MS
      );
    }
    return now - j.at > JOB_TTL_MS || now - j.touched > JOB_IDLE_TTL_MS;
  }
  function isJobConfirmed(j) {
    if (!j || !j.clicked) return false;
    if (j.confirmed) return true;
    if (newMessage(j, j.text, j.files)) {
      j.confirmed = true;
      acceptIntent();
      return true;
    }
    return false;
  }
  function sameUploadedFiles(j, root) {
    const f = j.input;
    return !!(
      f &&
      root &&
      root.contains(f) &&
      f.files.length === j.files.length &&
      j.files.every((file, i) => file === f.files[i]) &&
      !all(root, "input[type=file]").some((x) => x !== f && x.files.length)
    );
  }
  function hasForeignPreview(j, root) {
    const items = previews(root);
    if (!items.length) return false;
    const files = j.files || [];
    if (!files.length) return true;
    const thumbnails = all(
      root,
      'img[src^="blob:"],img[src^="data:"],[data-attachment-id] img',
    ).filter(visible);
    if (
      thumbnails.length >
      files.filter((file) => file.type.startsWith("image/")).length
    )
      return true;
    for (const selector of [
      "[data-attachment-id]",
      '[data-testid="attachment"]',
      '[data-testid="attachment-preview"]',
      '[aria-label*="remove attachment" i]',
      '[aria-label*="remove file" i]',
      '[aria-label*="hapus lampiran" i]',
    ]) {
      const count = all(root, selector).filter(visible).length;
      if (count > files.length) return true;
    }
    const names = files
      .map((file) => norm(file.name).toLowerCase())
      .filter(Boolean);
    for (const item of items) {
      if (item.matches("button,[role=button]")) continue;
      const clone = item.cloneNode(true);
      clone
        .querySelectorAll("button,[role=button],svg,script,style")
        .forEach((n) => n.remove());
      const label = norm(
        clone.textContent ||
          item.getAttribute("alt") ||
          item.getAttribute("data-file-name") ||
          item.getAttribute("data-filename") ||
          "",
      ).toLowerCase();
      if (label && !names.some((n) => label === n || label.includes(n))) {
        return true;
      }
    }
    return false;
  }
  function clearEditorText(e) {
    if (e.tagName === "TEXTAREA") {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      ).set.call(e, "");
      e.dispatchEvent(
        new InputEvent("input", {
          data: "",
          inputType: "deleteContentBackward",
          bubbles: true,
        }),
      );
      return;
    }
    const prev = document.activeElement;
    e.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(e);
    sel?.removeAllRanges();
    sel?.addRange(range);
    let deleted = false;
    try {
      mutating = true;
      deleted = document.execCommand("delete", false);
    } finally {
      mutating = false;
    }
    if (!deleted && norm(inputText(e))) {
      e.textContent = "";
      e.dispatchEvent(
        new InputEvent("input", {
          data: "",
          inputType: "deleteContentBackward",
          bubbles: true,
        }),
      );
    }
    if (
      prev &&
      prev !== e &&
      prev.isConnected &&
      typeof prev.focus === "function"
    ) {
      prev.focus();
    } else if (prev !== e && document.activeElement === e) {
      e.blur();
    }
  }
  // Partial safe cleanup: clean untouched bot text independently of file/preview/writing state,
  // clean files only when File object identities match exactly and no foreign previews exist.
  // Never clear genuine user drafts, user-edited text, or user-changed/clicked composer content.
  function cleanupComposer(j) {
    const result = { cleanedText: false, cleanedFiles: false, leftover: false };
    if (!j) return result;
    const e = j.editor;
    const validEditor = !!(
      e &&
      e.isConnected &&
      sameContext(j, e) &&
      composer() === e
    );
    if (
      j.clicked ||
      j.edited ||
      (!j.filledText && !j.filledFiles) ||
      !validEditor
    ) {
      result.leftover = !!(validEditor && hasDraft(e));
      return result;
    }
    const root = scope(e);
    const currentText = norm(inputText(e));
    if (j.filledText && currentText && currentText === norm(j.text)) {
      clearEditorText(e);
      result.cleanedText = !norm(inputText(e));
    }
    if (
      j.filledFiles &&
      sameUploadedFiles(j, root) &&
      !hasForeignPreview(j, root)
    ) {
      j.input.files = new DataTransfer().files;
      j.input.dispatchEvent(new Event("input", { bubbles: true }));
      j.input.dispatchEvent(new Event("change", { bubbles: true }));
      result.cleanedFiles = !j.input.files.length;
    }
    result.leftover = hasDraft(e);
    return result;
  }
  function releaseJob(clean = true) {
    const prev = job;
    job = null;
    if (clean && prev) return cleanupComposer(prev);
    return { cleanedText: false, cleanedFiles: false, leftover: false };
  }
  function pruneJob(allowConfirmed = false) {
    if (!job) return;
    if (job.clicked) {
      if ((allowConfirmed && isJobConfirmed(job)) || jobExpired(job)) {
        releaseJob(false);
      }
      return;
    }
    if (
      jobExpired(job) ||
      !job.editor?.isConnected ||
      !sameContext(job, job.editor)
    ) {
      releaseJob(true);
    }
  }
  function prepare(req) {
    pruneJob(true);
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
    const now = Date.now();
    job = {
      id: req.id,
      ...anchor(editor),
      batch: req.batch || "",
      files: [],
      chunks: [],
      clicked: false,
      confirmed: false,
      filledText: false,
      filledFiles: false,
      at: now,
      touched: now,
    };
    return "ok";
  }
  // Passive, read-only, same-origin Usage/quota reader.
  // Never navigates, never clicks any page element, never reads login fields,
  // and never sends requests outside location.origin (muse.ai / www.muse.ai).
  const QUOTA_OK_COOLDOWN_MS = 60000;
  const QUOTA_FORCE_COOLDOWN_MS = 15000;
  const QUOTA_ERR_COOLDOWN_MS = 60000;
  const QUOTA_FORCE_ERR_COOLDOWN_MS = 5000;
  const QUOTA_TIMEOUT_MS = 8000;
  const QUOTA_MAX_CHUNKS = 24;
  const QUOTA_MAX_BODY_CHARS = 512 * 1024;
  const QUOTA_MAX_DOM_NODES = 900;
  const QUOTA_MAX_DOM_CHARS = 16000;
  const QUOTA_MIN_TS = 1577836800000; // 2020-01-01
  const QUOTA_MAX_TS = 4102444800000; // 2100-01-01
  const PLAN_LABELS = {
    HATCH_FREE: "Gratis",
    FREE: "Gratis",
    PRODUCT_TIER_1: "Power",
    POWER: "Power",
    PRODUCT_TIER_2: "Maximum",
    MAXIMUM: "Maximum",
  };
  const DOM_MONTHS = {
    jan: 0,
    januari: 0,
    january: 0,
    feb: 1,
    februari: 1,
    february: 1,
    peb: 1,
    pebruari: 1,
    mar: 2,
    maret: 2,
    march: 2,
    apr: 3,
    april: 3,
    mei: 4,
    may: 4,
    jun: 5,
    juni: 5,
    june: 5,
    jul: 6,
    juli: 6,
    july: 6,
    agu: 7,
    agt: 7,
    agustus: 7,
    aug: 7,
    august: 7,
    sep: 8,
    sept: 8,
    september: 8,
    okt: 9,
    oktober: 9,
    oct: 9,
    october: 9,
    nov: 10,
    november: 10,
    nop: 10,
    nopember: 10,
    des: 11,
    desember: 11,
    dec: 11,
    december: 11,
  };
  const DOM_TOKEN_UNITS = {
    k: 1e3,
    rb: 1e3,
    ribu: 1e3,
    m: 1e6,
    jt: 1e6,
    juta: 1e6,
    million: 1e6,
    mio: 1e6,
    b: 1e9,
    bn: 1e9,
    bil: 1e9,
    billion: 1e9,
    miliar: 1e9,
    milyar: 1e9,
  };
  const DOM_SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "SVG",
    "TEXTAREA",
    "INPUT",
    "SELECT",
    "OPTION",
  ]);
  const DOM_CHAT_EXCLUDE =
    userSelector +
    "," +
    assistantSelector +
    ',.markdown,pre,code,[contenteditable="true"],[contenteditable="plaintext-only"]';
  const DOM_USAGE_PANEL_SELECTOR =
    'dialog,[role="dialog"],[aria-modal="true"],[role="tabpanel"],[data-testid*="usage" i],[data-testid*="subscription" i],[data-testid*="billing" i],[data-testid*="quota" i],[data-testid*="settings" i]';
  const DOM_USAGE_CONTEXT_RE =
    /\b(?:penggunaan|usage|paket\s+(?:gratis|power|maximum|pro|plus)|(?:free|power|maximum|pro|plus)\s+plan|batas\s+mingguan|kuota\s+(?:mingguan|penggunaan)|weekly\s+(?:limit|usage|quota)|token\s+tambahan|(?:extra|additional|bonus)\s+tokens?|top[- ]?up|langganan|subscription|billing|diatur\s+ulang\s+pada|resets?\s+(?:on|in)|tokens?\s+(?:left|remaining)|sisa\s+[\d.,]+\s*(?:k|rb|ribu|m|jt|juta|b|miliar)?\s*token)\b/i;
  let quotaActionId = "",
    quotaStatus = "idle",
    quotaData = null,
    quotaReason = "",
    quotaSource = "",
    quotaVersion = 0,
    quotaAttemptAt = 0,
    quotaDomSeq = 0,
    quotaInFlight = false;

  const isPlainObj = (v) =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  const clampPct = (v) => Math.max(0, Math.min(100, v));
  const finiteNum = (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string" && /^-?\d+(?:\.\d+)?$/.test(v.trim())) {
      const n = Number(v.trim());
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  function parseQuotaTimestamp(val, now) {
    if (val == null) return null;
    if (typeof val === "number" && Number.isFinite(val)) {
      const ms = val >= 1e9 && val < 1e12 ? val * 1000 : val;
      return ms >= QUOTA_MIN_TS && ms <= QUOTA_MAX_TS ? Math.round(ms) : null;
    }
    if (typeof val === "string") {
      let s = val.trim();
      if (!s || s.length > 64) return null;
      if (s.startsWith("$D")) s = s.slice(2);
      if (/^\d{10,13}$/.test(s)) return parseQuotaTimestamp(Number(s), now);
      const parsed = Date.parse(s);
      if (
        Number.isFinite(parsed) &&
        parsed >= QUOTA_MIN_TS &&
        parsed <= QUOTA_MAX_TS
      )
        return Math.round(parsed);
    }
    return null;
  }
  function parseRelativeReset(val, now) {
    const sec = finiteNum(val);
    if (sec === null || sec <= 0 || sec > 366 * 86400) return null;
    return Math.round(now + sec * 1000);
  }
  function parseRscOrJsonRoots(raw) {
    if (isPlainObj(raw) || Array.isArray(raw)) return [raw];
    if (typeof raw !== "string") return [];
    const text = raw.slice(0, QUOTA_MAX_BODY_CHARS).trim();
    if (!text) return [];
    if (text[0] === "{" || text[0] === "[") {
      try {
        const parsed = JSON.parse(text);
        return parsed != null ? [parsed] : [];
      } catch {}
    }
    const roots = [];
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^[0-9a-zA-Z]+:(.+)$/);
      if (!m) continue;
      const body = m[1].trim();
      if (!body || (body[0] !== "{" && body[0] !== "[")) continue;
      try {
        const parsed = JSON.parse(body);
        if (parsed != null) roots.push(parsed);
      } catch {}
    }
    return roots;
  }
  function firstNum(obj, keys) {
    for (const k of keys) {
      if (!hasOwn.call(obj, k)) continue;
      const n = finiteNum(obj[k]);
      if (n !== null) return n;
    }
    return null;
  }
  function extractPairPercent(obj, allowGeneric) {
    const weeklyPairs = [
      ["weekly_weighted_used", "weekly_weighted_limit", true],
      ["weeklyUsed", "weeklyLimit", true],
      ["weekly_used", "weekly_limit", true],
      ["weeklyTokensUsed", "weeklyTokensLimit", true],
      ["weekly_tokens_used", "weekly_tokens_limit", true],
      ["weeklyRemaining", "weeklyLimit", false],
      ["weekly_remaining", "weekly_limit", false],
      ["weeklyTokensRemaining", "weeklyTokensLimit", false],
      ["weekly_tokens_remaining", "weekly_tokens_limit", false],
    ];
    for (const [valKey, limKey, isUsed] of weeklyPairs) {
      const val = finiteNum(obj[valKey]);
      const lim = finiteNum(obj[limKey]);
      if (val !== null && lim !== null && lim > 0 && val >= 0) {
        return clampPct(isUsed ? ((lim - val) / lim) * 100 : (val / lim) * 100);
      }
    }
    if (!allowGeneric) return null;
    const lim = firstNum(obj, [
      "limit",
      "total",
      "cap",
      "tokenLimit",
      "token_limit",
      "totalTokens",
      "total_tokens",
      "allowance",
      "weeklyAllowance",
      "weekly_allowance",
    ]);
    if (lim === null || lim <= 0) return null;
    const rem = firstNum(obj, [
      "remaining",
      "left",
      "tokensRemaining",
      "tokens_remaining",
      "remainingTokens",
      "remaining_tokens",
    ]);
    if (rem !== null && rem >= 0) return clampPct((rem / lim) * 100);
    const used = firstNum(obj, [
      "used",
      "consumed",
      "tokensUsed",
      "tokens_used",
      "usedTokens",
      "used_tokens",
      "weightedUsed",
      "weighted_used",
    ]);
    if (used !== null && used >= 0) return clampPct(((lim - used) / lim) * 100);
    return null;
  }
  function extractPercentFromObj(obj, contextKey) {
    const remPct = firstNum(obj, [
      "weeklyRemainingPercent",
      "weekly_remaining_percent",
      "weeklyQuotaRemainingPercent",
      "weekly_quota_remaining_percent",
      "remainingPercent",
      "remaining_percent",
      "percentRemaining",
      "percent_remaining",
      "quotaRemainingPercent",
      "quota_remaining_percent",
    ]);
    if (remPct !== null && remPct >= 0 && remPct <= 100) return remPct;
    const usedPct = firstNum(obj, [
      "weeklyPercentUsed",
      "weekly_percent_used",
      "weeklyUsagePercent",
      "weekly_usage_percent",
      "weeklyQuotaUsedPercent",
      "weekly_quota_used_percent",
      "percentUsed",
      "percent_used",
      "usedPercent",
      "used_percent",
      "usagePercent",
      "usage_percent",
      "quotaUsedPercent",
      "quota_used_percent",
    ]);
    if (usedPct !== null && usedPct >= 0 && usedPct <= 100)
      return clampPct(100 - usedPct);
    const remRatio = firstNum(obj, [
      "weeklyRemainingRatio",
      "remainingRatio",
      "remaining_ratio",
    ]);
    if (remRatio !== null && remRatio >= 0 && remRatio <= 1)
      return clampPct(remRatio * 100);
    const usedRatio = firstNum(obj, [
      "weeklyUsedRatio",
      "usedRatio",
      "used_ratio",
      "usageRatio",
      "usage_ratio",
    ]);
    if (usedRatio !== null && usedRatio >= 0 && usedRatio <= 1)
      return clampPct((1 - usedRatio) * 100);
    const hasQuotaContext =
      /weekly|quota|usage|subscription|allowance|token|credit/i.test(
        contextKey,
      ) ||
      [
        "tierCode",
        "tier_code",
        "plan",
        "planName",
        "resetsAt",
        "resets_at",
        "resetAt",
        "reset_at",
        "weeklyResetsAt",
        "weekly_resets_at",
        "topupBalance",
        "topup_balance",
        "extraTokens",
        "extra_tokens",
        "quotaStatus",
        "quota_status",
      ].some((k) => hasOwn.call(obj, k));
    return extractPairPercent(obj, hasQuotaContext);
  }
  function extractExtraTokensFromObj(obj) {
    const direct = firstNum(obj, [
      "topupBalance",
      "topup_balance",
      "topUpBalance",
      "top_up_balance",
      "extraTokens",
      "extra_tokens",
      "additionalTokens",
      "additional_tokens",
      "bonusTokens",
      "bonus_tokens",
      "extraTokenBalance",
      "extra_token_balance",
      "addonTokens",
      "addon_tokens",
      "purchasedTokens",
      "purchased_tokens",
      "topupTokens",
      "topup_tokens",
      "extraBalance",
      "extra_balance",
      "additionalTokenBalance",
      "additional_token_balance",
    ]);
    if (direct !== null && direct > 0 && direct <= 1e15)
      return Math.round(direct);
    for (const k of [
      "topup",
      "topUp",
      "extra",
      "extraTokens",
      "additionalTokens",
      "addon",
    ]) {
      const sub = obj[k];
      if (!isPlainObj(sub)) continue;
      const n = firstNum(sub, [
        "balance",
        "remaining",
        "tokens",
        "amount",
        "available",
      ]);
      if (n !== null && n > 0 && n <= 1e15) return Math.round(n);
    }
    return null;
  }
  function extractResetFromObj(obj, now) {
    for (const k of [
      "weeklyResetsAt",
      "weekly_resets_at",
      "weeklyResetAt",
      "weekly_reset_at",
      "weeklyResetTime",
      "weekly_reset_time",
      "weeklyResetsAtMs",
      "weekly_resets_at_ms",
      "weeklyPeriodEnd",
      "weekly_period_end",
    ]) {
      if (!hasOwn.call(obj, k)) continue;
      const ts = parseQuotaTimestamp(obj[k], now);
      if (ts !== null) return { ts, priority: 2 };
    }
    for (const k of [
      "resetsAt",
      "resets_at",
      "resetAt",
      "reset_at",
      "resetsAtMs",
      "resets_at_ms",
      "nextResetAt",
      "next_reset_at",
      "quotaResetAt",
      "quota_reset_at",
      "quotaResetsAt",
      "quota_resets_at",
      "periodEnd",
      "period_end",
      "renewalDate",
      "renewal_date",
      "cycleEndsAt",
      "cycle_ends_at",
      "resetTime",
      "reset_time",
      "resetDate",
      "reset_date",
    ]) {
      if (!hasOwn.call(obj, k)) continue;
      const ts = parseQuotaTimestamp(obj[k], now);
      if (ts !== null) return { ts, priority: 1 };
    }
    for (const k of [
      "weeklyResetInSeconds",
      "weekly_reset_in_seconds",
      "resetsInSeconds",
      "resets_in_seconds",
      "resetInSeconds",
      "reset_in_seconds",
    ]) {
      if (!hasOwn.call(obj, k)) continue;
      const ts = parseRelativeReset(obj[k], now);
      if (ts !== null)
        return { ts, priority: k.toLowerCase().includes("weekly") ? 2 : 1 };
    }
    return null;
  }
  function extractPlanFromObj(obj) {
    for (const k of [
      "tierCode",
      "tier_code",
      "planName",
      "plan_name",
      "tierName",
      "tier_name",
      "plan",
      "tier",
    ]) {
      const v = obj[k];
      if (typeof v !== "string" || !v.trim()) continue;
      const clean = v
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      const mapped = PLAN_LABELS[clean.toUpperCase()];
      if (mapped) return mapped;
      if (clean.length <= 32) return clean;
    }
    return "";
  }
  function parseUsageResponse(raw, now = Date.now()) {
    const roots = parseRscOrJsonRoots(raw);
    if (!roots.length) return null;
    const queue = roots.map((node) => ({ node, key: "", depth: 0 }));
    const seen = new Set();
    let visited = 0;
    let remainingPercent = null,
      pctPriority = 0;
    let extraTokens = null;
    let resetsAt = null,
      resetPriority = 0;
    let plan = "";

    while (queue.length && visited < 250) {
      const { node, key, depth } = queue.shift();
      if (!node || typeof node !== "object" || seen.has(node) || depth > 8)
        continue;
      seen.add(node);
      visited++;
      if (Array.isArray(node)) {
        const cap = Math.min(node.length, 50);
        for (let i = 0; i < cap; i++) {
          if (node[i] && typeof node[i] === "object")
            queue.push({ node: node[i], key, depth: depth + 1 });
        }
        continue;
      }
      const isWeeklyCtx = /weekly/i.test(key);
      const isWindowCtx = /window|burst|5h|five.?hour/i.test(key);
      const candPct = extractPercentFromObj(node, key);
      if (candPct !== null) {
        const prio = isWeeklyCtx ? 3 : isWindowCtx ? 1 : 2;
        if (remainingPercent === null || prio > pctPriority) {
          remainingPercent = candPct;
          pctPriority = prio;
        }
      }
      if (extraTokens === null) {
        const candExtra = extractExtraTokensFromObj(node);
        if (candExtra !== null) extraTokens = candExtra;
      }
      const candReset = extractResetFromObj(node, now);
      if (candReset !== null) {
        const prio = isWeeklyCtx
          ? 3
          : isWindowCtx
            ? 0
            : candReset.priority;
        if (resetsAt === null || prio > resetPriority) {
          resetsAt = candReset.ts;
          resetPriority = prio;
        }
      }
      if (!plan) plan = extractPlanFromObj(node);

      const entries = Object.entries(node);
      const prioritized = [];
      const rest = [];
      for (const [k, v] of entries) {
        if (!v || typeof v !== "object") continue;
        if (
          /weekly|subscription|usage|quota|allowance|billing|entitlement|credit|topup|extra|data|result/i.test(
            k,
          )
        )
          prioritized.push([k, v]);
        else rest.push([k, v]);
      }
      for (const [k, v] of [...prioritized, ...rest]) {
        queue.push({ node: v, key: k, depth: depth + 1 });
      }
    }
    if (remainingPercent === null) return null;
    return {
      remainingPercent: Math.round(clampPct(remainingPercent)),
      extraTokens,
      resetsAt,
      plan,
      fetchedAt: Math.round(now),
    };
  }
  function sameOriginUrl(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    try {
      const u = new URL(raw, location.origin);
      if (u.origin !== location.origin) return "";
      if (!origins.includes(u.origin)) return "";
      return u.href;
    } catch {
      return "";
    }
  }
  function extractActionIdFromText(text) {
    if (typeof text !== "string" || !text.includes("fetchSubscriptionAction"))
      return "";
    const patterns = [
      /["']([0-9a-f]{40,44})["'][^;()\n]{0,160}["']fetchSubscriptionAction["']/,
      /["']fetchSubscriptionAction["'][^;()\n]{0,160}["']([0-9a-f]{40,44})["']/,
      /fetchSubscriptionAction\s*[:=]\s*[^;)\n]{0,120}["']([0-9a-f]{40,44})["']/,
    ];
    for (const re of patterns) {
      const m = re.exec(text);
      if (m && /^[0-9a-f]{40,44}$/.test(m[1])) return m[1];
    }
    return "";
  }
  function isDomNodeHidden(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return true;
    try {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return true;
    } catch {}
    return false;
  }
  function isDomCandidateShown(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest("[hidden],[aria-hidden=true]") || el.closest(DOM_CHAT_EXCLUDE))
      return false;
    if (isDomNodeHidden(el)) return false;
    if (
      !document.hidden &&
      document.documentElement?.clientWidth > 0 &&
      !el.getClientRects().length
    )
      return false;
    return true;
  }
  function extractDomUsageText(root) {
    if (!root) return "";
    const parts = [];
    let nodes = 0;
    let chars = 0;
    const blockTags = new Set([
      "DIV",
      "P",
      "SECTION",
      "ARTICLE",
      "ASIDE",
      "MAIN",
      "HEADER",
      "FOOTER",
      "DIALOG",
      "LI",
      "UL",
      "OL",
      "TR",
      "TD",
      "TH",
      "DT",
      "DD",
      "H1",
      "H2",
      "H3",
      "H4",
      "H5",
      "H6",
      "BR",
    ]);
    function walk(node) {
      if (!node || nodes >= QUOTA_MAX_DOM_NODES || chars >= QUOTA_MAX_DOM_CHARS)
        return;
      if (node.nodeType === 3) {
        const t = (node.nodeValue || "").replace(/\s+/g, " ").trim();
        if (t) {
          parts.push(t);
          chars += t.length + 1;
        }
        return;
      }
      if (node.nodeType !== 1) return;
      nodes++;
      if (DOM_SKIP_TAGS.has(node.tagName)) return;
      if (node !== root && isDomNodeHidden(node)) return;
      if (node.matches?.(DOM_CHAT_EXCLUDE)) return;
      const isBlock = blockTags.has(node.tagName);
      if (isBlock && parts.length && parts[parts.length - 1] !== "\n") {
        parts.push("\n");
      }
      for (let child = node.firstChild; child; child = child.nextSibling) {
        walk(child);
        if (nodes >= QUOTA_MAX_DOM_NODES || chars >= QUOTA_MAX_DOM_CHARS)
          break;
      }
      if (isBlock && parts.length && parts[parts.length - 1] !== "\n") {
        parts.push("\n");
      }
    }
    walk(root);
    return parts
      .join(" ")
      .replace(/[ \t]*\n[ \t]*/g, "\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }
  function lastMatchEnd(str, re) {
    let lastEnd = -1;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(str)) !== null) {
      lastEnd = m.index + m[0].length;
    }
    return lastEnd;
  }
  function domSegmentPriority(text, idx) {
    const before = text.slice(Math.max(0, idx - 120), idx);
    const lineEnd = text.indexOf("\n", idx);
    const sameLineAfter = text.slice(
      idx,
      lineEnd === -1 ? Math.min(text.length, idx + 80) : Math.min(lineEnd, idx + 80),
    );
    const weeklyRe =
      /\b(?:mingguan|weekly|paket\s+(?:gratis|power|maximum|pro|plus)|(?:free|power|maximum|pro|plus)\s+plan)\b/gi;
    const windowRe =
      /\b(?:5\s*[-]?\s*(?:jam|hours?|hrs?|h)|five[- ]?hour|burst|sesi|session|harian|daily|token\s+tambahan|(?:extra|additional|bonus)\s+tokens?|top[- ]?up)\b/gi;
    const lastWeekly = lastMatchEnd(before, weeklyRe);
    const lastWindow = lastMatchEnd(before, windowRe);
    if (lastWeekly >= 0 || lastWindow >= 0) {
      return lastWeekly > lastWindow ? 3 : 1;
    }
    if (weeklyRe.test(sameLineAfter)) return 3;
    if (windowRe.test(sameLineAfter)) return 1;
    return 2;
  }
  function parseDomPercent(text) {
    let best = null;
    const patterns = [
      {
        re: /(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:(?:telah|sudah)\s+)?(?:digunakan|terpakai|dipakai|used|consumed|utilized|spent)\b/gi,
        isUsed: true,
      },
      {
        re: /\b(?:digunakan|terpakai|dipakai|used|consumed)\s*:?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/gi,
        isUsed: true,
      },
      {
        re: /(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:tersisa|sisa|remaining|left|available)\b/gi,
        isUsed: false,
      },
      {
        re: /\b(?:sisa|tersisa|remaining|left|available)\s*(?:kuota\s*)?:?\s*(\d{1,3}(?:[.,]\d+)?)\s*%/gi,
        isUsed: false,
      },
    ];
    for (const { re, isUsed } of patterns) {
      let m;
      while ((m = re.exec(text)) !== null) {
        const val = Number(m[1].replace(",", "."));
        if (!Number.isFinite(val) || val < 0 || val > 100) continue;
        const prio = domSegmentPriority(text, m.index);
        const rem = clampPct(isUsed ? 100 - val : val);
        if (!best || prio > best.prio) {
          best = { rem, prio };
        }
      }
    }
    return best ? best.rem : null;
  }
  function buildDomTime(hourRaw, minRaw, ampmRaw) {
    if (hourRaw == null || minRaw == null) return null;
    let h = Number(hourRaw);
    const min = Number(minRaw);
    if (!Number.isInteger(h) || !Number.isInteger(min) || min < 0 || min > 59)
      return null;
    if (ampmRaw) {
      const ap = ampmRaw.toLowerCase();
      if (h < 1 || h > 12) return null;
      if (ap === "pm" && h < 12) h += 12;
      if (ap === "am" && h === 12) h = 0;
    } else if (h < 0 || h > 23) {
      return null;
    }
    return { h, min };
  }
  function resolveDomCalendarDate(month, day, explicitYear, timePart, now) {
    if (!Number.isInteger(month) || month < 0 || month > 11) return null;
    if (!Number.isInteger(day) || day < 1 || day > 31) return null;
    const nowDt = new Date(now);
    const h = timePart ? timePart.h : 0;
    const min = timePart ? timePart.min : 0;
    const makeDate = (y) => {
      const d = new Date(y, month, day, h, min, 0, 0);
      if (d.getFullYear() !== y || d.getMonth() !== month || d.getDate() !== day)
        return null;
      return d;
    };
    if (explicitYear != null) {
      const y = Number(explicitYear);
      if (!Number.isInteger(y) || y < 2020 || y > 2100) return null;
      const d = makeDate(y);
      if (!d) return null;
      const ts = d.getTime();
      return ts >= QUOTA_MIN_TS && ts <= QUOTA_MAX_TS
        ? { ts, dateOnly: !timePart }
        : null;
    }
    let y = nowDt.getFullYear();
    let d = makeDate(y);
    if (!d) {
      if (month === 1 && day === 29) {
        for (let k = 1; k <= 4 && !d; k++) d = makeDate(y + k);
      }
      if (!d) return null;
    } else {
      const endCheck = timePart
        ? d.getTime()
        : new Date(y, month, day, 23, 59, 59, 999).getTime();
      if (endCheck < now - 24 * 3600 * 1000) {
        const nextD = makeDate(y + 1);
        if (nextD) d = nextD;
      }
    }
    const ts = d.getTime();
    return ts >= QUOTA_MIN_TS && ts <= QUOTA_MAX_TS
      ? { ts, dateOnly: !timePart }
      : null;
  }
  function parseDomReset(text, now) {
    let best = null;
    const consider = (res, prio) => {
      if (!res) return;
      if (!best || prio > best.prio) best = { ...res, prio };
    };
    const resetPrefix =
      "(?:diatur\\s+ulang|atur\\s+ulang|direset|resets?|renews?|diperbarui|pembaruan)(?:\\s+(?:pada|on|at|tanggal))?\\s*:?\\s*";
    const dayNameOpt =
      "(?:(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu|sen|sel|rab|kam|jum|sab|min|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun)\\.?,?\\s+)?";
    const timeOpt =
      "(?:\\s*(?:,|at|pukul|jam)\\s*(\\d{1,2})[:.](\\d{2})(?:\\s*(am|pm))?)?";
    const dmyRe = new RegExp(
      resetPrefix +
        dayNameOpt +
        "(\\d{1,2})\\s+([a-zA-Z]{3,12})\\.?(?:[,\\s]+(\\d{4}))?" +
        timeOpt,
      "gi",
    );
    let m;
    while ((m = dmyRe.exec(text)) !== null) {
      const month = DOM_MONTHS[m[2].toLowerCase()];
      if (month === undefined) continue;
      const tp = buildDomTime(m[4], m[5], m[6]);
      const resolved = resolveDomCalendarDate(
        month,
        Number(m[1]),
        m[3] || null,
        tp,
        now,
      );
      consider(resolved, domSegmentPriority(text, m.index) * 2 + 1);
    }
    const mdyRe = new RegExp(
      resetPrefix +
        dayNameOpt +
        "([a-zA-Z]{3,12})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:[,\\s]+(\\d{4}))?" +
        timeOpt,
      "gi",
    );
    while ((m = mdyRe.exec(text)) !== null) {
      const month = DOM_MONTHS[m[1].toLowerCase()];
      if (month === undefined) continue;
      const tp = buildDomTime(m[4], m[5], m[6]);
      const resolved = resolveDomCalendarDate(
        month,
        Number(m[2]),
        m[3] || null,
        tp,
        now,
      );
      consider(resolved, domSegmentPriority(text, m.index) * 2 + 1);
    }
    const dayWordRe = new RegExp(
      resetPrefix + "(hari\\s+ini|besok|today|tomorrow)" + timeOpt,
      "gi",
    );
    while ((m = dayWordRe.exec(text)) !== null) {
      const word = m[1].toLowerCase().replace(/\s+/g, " ");
      const offset = word === "besok" || word === "tomorrow" ? 1 : 0;
      const tp = buildDomTime(m[2], m[3], m[4]);
      const nowDt = new Date(now);
      const d = new Date(
        nowDt.getFullYear(),
        nowDt.getMonth(),
        nowDt.getDate() + offset,
        tp ? tp.h : 0,
        tp ? tp.min : 0,
        0,
        0,
      );
      consider(
        { ts: d.getTime(), dateOnly: !tp },
        domSegmentPriority(text, m.index) * 2,
      );
    }
    const relRe =
      /(?:diatur\s+ulang|atur\s+ulang|direset|resets?|renews?)\s+(?:in|dalam)\s+((?:\d+\s*(?:days?|hari|d|hours?|hrs?|hr|jam|h|minutes?|mins?|menit|min|m)\b[\s,]*)+)/gi;
    while ((m = relRe.exec(text)) !== null) {
      let totalSec = 0;
      const chunkRe =
        /(\d+)\s*(days?|hari|d|hours?|hrs?|hr|jam|h|minutes?|mins?|menit|min|m)\b/gi;
      let cm;
      while ((cm = chunkRe.exec(m[1])) !== null) {
        const n = Number(cm[1]);
        const u = cm[2].toLowerCase();
        if (!Number.isFinite(n) || n <= 0) continue;
        if (u === "d" || u === "hari" || u.startsWith("day"))
          totalSec += n * 86400;
        else if (u === "h" || u === "jam" || u.startsWith("h"))
          totalSec += n * 3600;
        else totalSec += n * 60;
      }
      if (totalSec > 0 && totalSec <= 366 * 86400) {
        consider(
          { ts: Math.round(now + totalSec * 1000), dateOnly: false },
          domSegmentPriority(text, m.index) * 2,
        );
      }
    }
    return best ? { ts: best.ts, dateOnly: best.dateOnly } : null;
  }
  function parseScaledTokenCount(numStr, unitStr) {
    if (typeof numStr !== "string" || !numStr.trim()) return null;
    const raw = numStr.trim();
    let total = null;
    if (unitStr) {
      const mult = DOM_TOKEN_UNITS[unitStr.toLowerCase()];
      if (!mult) return null;
      const val = /^\d{1,3}(?:[.,]\d{3})+$/.test(raw)
        ? Number(raw.replace(/[.,]/g, ""))
        : Number(raw.replace(",", "."));
      if (!Number.isFinite(val)) return null;
      total = Math.round(val * mult);
    } else if (/^\d{1,3}(?:[.,]\d{3})+$/.test(raw)) {
      total = Number(raw.replace(/[.,]/g, ""));
    } else if (/^\d+$/.test(raw)) {
      total = Number(raw);
    }
    if (total === null || !Number.isFinite(total) || total <= 0 || total > 1e15)
      return null;
    return total;
  }
  function parseDomExtraTokens(text) {
    const unitPat =
      "(k|rb|ribu|m|jt|juta|million|mio|b|bn|bil|billion|miliar|milyar)";
    const notDateOrPct =
      "(?!\\s*(?:%|hari|jam|menit|detik|days?|hours?|hrs?|mins?|minutes?|months?|weeks?|jan|feb|peb|mar|apr|mei|may|jun|jul|agu|agt|aug|sep|okt|oct|nov|nop|des|dec)\\b)";
    const patterns = [
      new RegExp(
        "\\b(?:token\\s+tambahan|extra\\s+tokens?|additional\\s+tokens?|bonus\\s+tokens?|top[- ]?up(?:\\s+tokens?)?)[\\s:\\-\u2013\u2014]+(?:(?:sisa|tersisa|remaining|left|available)[\\s:\\-]+)?\\+?(\\d+(?:[.,]\\d+)*)\\s*" +
          unitPat +
          "?\\b" +
          notDateOrPct,
        "i",
      ),
      new RegExp(
        "\\b(?:sisa|tersisa|remaining|left)[\\s:\\-]+\\+?(\\d+(?:[.,]\\d+)*)\\s*" +
          unitPat +
          "?\\b(?!\\s*%)\\s*(?:(?:extra|additional|bonus|tambahan)\\s+)?tokens?\\b",
        "i",
      ),
      new RegExp(
        "(?:^|[\\s,+])(\\d+(?:[.,]\\d+)*)\\s*" +
          unitPat +
          "?\\b(?!\\s*%)\\s*(?:(?:extra|additional|bonus|top[- ]?up)\\s+)?tokens?\\s*(?:left|remaining|available|tersisa|sisa)\\b",
        "i",
      ),
      new RegExp(
        "(?:^|[\\s,+])(\\d+(?:[.,]\\d+)*)\\s*" +
          unitPat +
          "\\b(?!\\s*%)\\s*(?:extra|additional|bonus|top[- ]?up)\\s+tokens?\\b",
        "i",
      ),
    ];
    for (const re of patterns) {
      const m = re.exec(text);
      if (!m) continue;
      const n = parseScaledTokenCount(m[1], m[2] || "");
      if (n !== null) return n;
    }
    return null;
  }
  function parseDomPlan(text) {
    if (/\b(?:paket\s+gratis|free\s+plan)\b/i.test(text)) return "Gratis";
    if (/\b(?:paket\s+power|power\s+plan)\b/i.test(text)) return "Power";
    if (/\b(?:paket\s+maximum|maximum\s+plan)\b/i.test(text)) return "Maximum";
    if (/\b(?:paket\s+pro|pro\s+plan)\b/i.test(text)) return "Pro";
    return "";
  }
  const DOM_USAGE_STRONG_RE =
    /\b(?:paket\s+(?:gratis|power|maximum|pro|plus)|(?:free|power|maximum|pro|plus)\s+plan|batas\s+mingguan|kuota\s+(?:mingguan|penggunaan)|weekly\s+(?:limit|usage|quota)|token\s+tambahan|(?:extra|additional|bonus)\s+tokens?|diatur\s+ulang\s+pada|resets?\s+(?:on|in)|tokens?\s+(?:left|remaining)|sisa\s+[\d.,]+\s*(?:k|rb|ribu|m|jt|juta|b|miliar)?\s*token)\b/i;
  function parseDomUsageText(text, now = Date.now(), inPanel = false) {
    if (typeof text !== "string" || !text.trim())
      return { hasContext: false, data: null };
    if (!DOM_USAGE_CONTEXT_RE.test(text))
      return { hasContext: false, data: null };
    const hasPanelSignal =
      inPanel || DOM_USAGE_STRONG_RE.test(text) || /\d\s*%/.test(text);
    const remainingPercent = parseDomPercent(text);
    if (remainingPercent === null)
      return { hasContext: hasPanelSignal, data: null };
    const resetInfo = parseDomReset(text, now);
    const extraTokens = parseDomExtraTokens(text);
    const plan = parseDomPlan(text);
    const data = {
      remainingPercent: Math.round(clampPct(remainingPercent)),
      extraTokens,
      resetsAt: resetInfo ? resetInfo.ts : null,
      plan,
      fetchedAt: Math.round(now),
    };
    if (resetInfo?.dateOnly) data.resetDateOnly = true;
    return { hasContext: true, data };
  }
  function readDomQuota(now = Date.now()) {
    let sawContext = false;
    try {
      const visited = new Set();
      const candidates = [];
      for (const el of all(document, DOM_USAGE_PANEL_SELECTOR)) {
        if (!visited.has(el) && isDomCandidateShown(el)) {
          visited.add(el);
          candidates.push({ el, inPanel: true });
        }
      }
      for (const el of all(document, "main,[role=main],section,article,aside")) {
        if (!visited.has(el) && isDomCandidateShown(el)) {
          visited.add(el);
          candidates.push({ el, inPanel: false });
        }
      }
      if (document.body && !visited.has(document.body)) {
        candidates.push({ el: document.body, inPanel: false });
      }
      for (const { el, inPanel } of candidates) {
        const text = extractDomUsageText(el);
        if (!text) continue;
        const parsed = parseDomUsageText(text, now, inPanel);
        if (parsed.data) {
          return { data: parsed.data, reason: "" };
        }
        if (parsed.hasContext) sawContext = true;
      }
    } catch {}
    return {
      data: null,
      reason: sawContext ? "dom-parse-gagal" : "dom-tidak-ada",
    };
  }
  function sameQuotaValues(a, b) {
    if (!a || !b) return false;
    return (
      a.remainingPercent === b.remainingPercent &&
      (a.extraTokens ?? null) === (b.extraTokens ?? null) &&
      (a.resetsAt ?? null) === (b.resetsAt ?? null) &&
      !!a.resetDateOnly === !!b.resetDateOnly &&
      (a.plan || "") === (b.plan || "")
    );
  }
  function buildQuotaFailureReason(parts) {
    const unique = [];
    for (const p of parts) {
      if (typeof p === "string" && p && !unique.includes(p)) unique.push(p);
      if (unique.length >= 3) break;
    }
    return unique.join(", ") || "tidak-diketahui";
  }
  function readHydratedQuota(now) {
    try {
      const chunks = [];
      if (Array.isArray(window.__next_f)) {
        for (const entry of window.__next_f.slice(-80)) {
          if (Array.isArray(entry) && typeof entry[1] === "string") {
            chunks.push(entry[1]);
          }
        }
      }
      for (const s of all(document, "script:not([src])").slice(0, 60)) {
        const txt = s.textContent || "";
        if (
          /percentUsed|remainingPercent|weekly_weighted_used|weeklyUsed|topupBalance|fetchSubscriptionAction/i.test(
            txt,
          )
        ) {
          chunks.push(txt);
        }
      }
      for (const chunk of chunks) {
        if (!quotaActionId) {
          const foundId = extractActionIdFromText(chunk);
          if (foundId) quotaActionId = foundId;
        }
        const parsed = parseUsageResponse(chunk, now);
        if (parsed) return parsed;
      }
    } catch {}
    return null;
  }
  function collectSameOriginChunks() {
    const urls = new Set();
    for (const s of all(document, "script[src]")) {
      const u = sameOriginUrl(s.getAttribute("src"));
      if (u && /\/_next\/static\/chunks\/[^?#]+\.js(?:\?|$)/i.test(u))
        urls.add(u);
    }
    try {
      for (const e of performance.getEntriesByType("resource")) {
        const u = sameOriginUrl(e.name);
        if (u && /\/_next\/static\/chunks\/[^?#]+\.js(?:\?|$)/i.test(u))
          urls.add(u);
      }
    } catch {}
    const list = [...urls];
    const score = (u) =>
      /usage|subscription|billing|setting|account|quota/i.test(u)
        ? 0
        : /layout|app|page|main/i.test(u)
          ? 1
          : 2;
    list.sort((a, b) => score(a) - score(b));
    return list.slice(0, QUOTA_MAX_CHUNKS);
  }
  async function discoverActionId(signal) {
    if (quotaActionId) return quotaActionId;
    if (Array.isArray(window.__next_f)) {
      for (const entry of window.__next_f.slice(-80)) {
        if (Array.isArray(entry) && typeof entry[1] === "string") {
          const id = extractActionIdFromText(entry[1]);
          if (id) {
            quotaActionId = id;
            return id;
          }
        }
      }
    }
    for (const s of all(document, "script:not([src])").slice(0, 60)) {
      const id = extractActionIdFromText(s.textContent || "");
      if (id) {
        quotaActionId = id;
        return id;
      }
    }
    for (const url of collectSameOriginChunks()) {
      if (signal.aborted) return "";
      try {
        const res = await fetch(url, {
          method: "GET",
          credentials: "same-origin",
          redirect: "manual",
          signal,
        });
        if (!res.ok) continue;
        const text = await res.text();
        const id = extractActionIdFromText(text);
        if (id) {
          quotaActionId = id;
          return id;
        }
      } catch {}
    }
    return "";
  }
  async function invokeServerAction(actionId, signal) {
    const target = sameOriginUrl("/");
    if (!target || !/^[0-9a-f]{40,44}$/.test(actionId)) return null;
    try {
      const res = await fetch(target, {
        method: "POST",
        credentials: "include",
        redirect: "manual",
        headers: {
          Accept: "text/x-component",
          "Content-Type": "text/plain;charset=UTF-8",
          "Next-Action": actionId,
        },
        body: "[]",
        signal,
      });
      if (
        res.type === "opaqueredirect" ||
        res.status === 401 ||
        res.status === 403
      )
        return { unauth: true, reason: "login-diperlukan" };
      if (res.status === 400 || res.status === 404 || res.status === 409)
        return { stale: true, reason: "action-" + res.status };
      if (!res.ok)
        return {
          reason:
            res.status >= 100 && res.status <= 599
              ? "action-" + res.status
              : "action-gagal",
        };
      const body = await res.text();
      const parsed = parseUsageResponse(body, Date.now());
      return parsed ? { data: parsed } : { reason: "parse-gagal" };
    } catch {
      return { reason: signal?.aborted ? "timeout" : "action-gagal" };
    }
  }
  async function runQuotaFetch(force, domReason = "dom-tidak-ada") {
    if (quotaInFlight) return;
    if (
      document.querySelector(
        "input[type=password],input[autocomplete=one-time-code]",
      )
    ) {
      quotaStatus = "unauthenticated";
      quotaReason = "login-diperlukan";
      quotaSource = "";
      quotaAttemptAt = Date.now();
      quotaVersion++;
      return;
    }
    const startDomSeq = quotaDomSeq;
    quotaInFlight = true;
    quotaStatus = "loading";
    quotaAttemptAt = Date.now();
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), QUOTA_TIMEOUT_MS);
    const reasons = [];
    const stillCurrent = () => quotaDomSeq === startDomSeq;
    try {
      let actionId = await discoverActionId(ctrl.signal);
      if (actionId) {
        let out = await invokeServerAction(actionId, ctrl.signal);
        if (out?.stale) {
          quotaActionId = "";
          actionId = await discoverActionId(ctrl.signal);
          if (actionId) out = await invokeServerAction(actionId, ctrl.signal);
        }
        if (out?.data) {
          if (stillCurrent()) {
            quotaData = out.data;
            quotaStatus = "ok";
            quotaSource = "action";
            quotaReason = "";
            quotaAttemptAt = Date.now();
            quotaVersion++;
          }
          return;
        }
        if (out?.unauth) {
          if (stillCurrent()) {
            quotaStatus = "unauthenticated";
            quotaSource = "";
            quotaReason = "login-diperlukan";
            quotaAttemptAt = Date.now();
            quotaVersion++;
          }
          return;
        }
        if (out?.reason) reasons.push(out.reason);
      } else {
        reasons.push(ctrl.signal.aborted ? "timeout" : "hash-tidak-ditemukan");
      }
      let restReason = "";
      for (const path of ["/api/subscription", "/api/usage"]) {
        if (ctrl.signal.aborted) {
          restReason = "timeout";
          break;
        }
        const target = sameOriginUrl(path);
        if (!target) continue;
        try {
          const res = await fetch(target, {
            method: "GET",
            credentials: "include",
            redirect: "manual",
            headers: { Accept: "application/json" },
            signal: ctrl.signal,
          });
          if (
            res.type === "opaqueredirect" ||
            res.status === 401 ||
            res.status === 403
          ) {
            if (stillCurrent()) {
              quotaStatus = "unauthenticated";
              quotaSource = "";
              quotaReason = "login-diperlukan";
              quotaAttemptAt = Date.now();
              quotaVersion++;
            }
            return;
          }
          if (!res.ok) {
            if (res.status >= 100 && res.status <= 599) {
              if (!restReason || restReason === "rest-404")
                restReason = "rest-" + res.status;
            } else if (!restReason) {
              restReason = "rest-gagal";
            }
            continue;
          }
          const body = await res.text();
          const parsed = parseUsageResponse(body, Date.now());
          if (parsed) {
            if (stillCurrent()) {
              quotaData = parsed;
              quotaStatus = "ok";
              quotaSource = "rest";
              quotaReason = "";
              quotaAttemptAt = Date.now();
              quotaVersion++;
            }
            return;
          }
          restReason = "parse-gagal";
        } catch {
          if (!restReason)
            restReason = ctrl.signal.aborted ? "timeout" : "jaringan-gagal";
        }
      }
      if (restReason) reasons.push(restReason);
      if (quotaData === null) {
        const hydrated = readHydratedQuota(Date.now());
        if (hydrated) {
          if (stillCurrent()) {
            quotaData = hydrated;
            quotaStatus = "ok";
            quotaSource = "hydrated";
            quotaReason = "";
            quotaAttemptAt = Date.now();
            quotaVersion++;
          }
          return;
        }
      }
      if (domReason) reasons.push(domReason);
      if (stillCurrent()) {
        quotaStatus = "error";
        quotaSource = "";
        quotaReason = buildQuotaFailureReason(
          ctrl.signal.aborted ? ["timeout", ...reasons] : reasons,
        );
        quotaAttemptAt = Date.now();
        quotaVersion++;
      }
    } catch {
      if (stillCurrent()) {
        quotaStatus = "error";
        quotaSource = "";
        quotaReason = buildQuotaFailureReason([
          ctrl.signal.aborted ? "timeout" : "jaringan-gagal",
          domReason,
        ]);
        quotaAttemptAt = Date.now();
        quotaVersion++;
      }
    } finally {
      clearTimeout(kill);
      quotaInFlight = false;
    }
  }
  function readQuota(req) {
    if (
      document.querySelector(
        "input[type=password],input[autocomplete=one-time-code]",
      )
    ) {
      quotaStatus = "unauthenticated";
      quotaSource = "";
      quotaReason = "login-diperlukan";
      return {
        status: "unauthenticated",
        version: quotaVersion,
        source: "",
        reason: quotaReason,
        data: null,
      };
    }
    const now = Date.now();
    const force = req?.force === true;
    const dom = readDomQuota(now);
    if (dom.data) {
      const elapsed = now - quotaAttemptAt;
      if (
        quotaStatus !== "ok" ||
        quotaSource !== "dom" ||
        !sameQuotaValues(quotaData, dom.data) ||
        elapsed >= QUOTA_OK_COOLDOWN_MS
      ) {
        quotaData = dom.data;
        quotaStatus = "ok";
        quotaSource = "dom";
        quotaReason = "";
        quotaAttemptAt = now;
        quotaDomSeq++;
        quotaVersion++;
      }
      return {
        status: "ok",
        version: quotaVersion,
        source: "dom",
        reason: "",
        data: quotaData,
      };
    }
    const elapsed = now - quotaAttemptAt;
    const cooldown =
      quotaStatus === "ok"
        ? force
          ? QUOTA_FORCE_COOLDOWN_MS
          : QUOTA_OK_COOLDOWN_MS
        : force
          ? QUOTA_FORCE_ERR_COOLDOWN_MS
          : QUOTA_ERR_COOLDOWN_MS;
    if (!quotaInFlight && (quotaStatus === "idle" || elapsed >= cooldown)) {
      runQuotaFetch(force, dom.reason);
    }
    return {
      status: quotaStatus,
      version: quotaVersion,
      source: quotaStatus === "ok" ? quotaSource : "",
      reason: quotaStatus === "ok" || quotaStatus === "loading" ? "" : quotaReason,
      data: quotaStatus === "ok" ? quotaData : null,
    };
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
    if (req.op === "inspect") return inspect(req);
    if (req.op === "quota") return readQuota(req);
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
    if (req.op === "snapshot") return snapshot();
    if (req.op === "idleForSleep") {
      if (document.readyState !== "complete" || job || intent) return false;
      const editor = composer();
      if (ambiguous || (editor && hasDraft(editor))) return false;
      const info = snapshot();
      return !info.pending.length && ["", "done", "failed"].includes(info.state);
    }
    if (req.op === "decide") return manualDecision(req);
    if (req.op === "prepare") return prepare(req);
    if (req.op === "clear") {
      pruneJob(true);
      if (!job) return "ok";
      if (job.clicked) return "busy";
      if (req.id === job.id || req.force === true) {
        const res = releaseJob(true);
        return res.leftover ? "leftover" : "ok";
      }
      return "lost";
    }
    if (job && jobExpired(job)) {
      const wasClicked = job.clicked;
      releaseJob(!wasClicked);
      return req.op === "verify" && wasClicked ? "uncertain" : "lost";
    }
    if (!job || req.id !== job.id) return "lost";
    job.touched = Date.now();
    const e = job.editor;
    if (req.op === "verify") {
      if (!job.clicked) return "invalid";
      const ctxEditor = e?.isConnected ? e : composer();
      if (!sameContext(job, ctxEditor)) return "uncertain";
      if (newMessage(job, job.text, job.files)) {
        job.confirmed = true;
        acceptIntent();
        return "confirmed";
      }
      return "wait";
    }
    if (job.clicked) return "lost";
    if (!e.isConnected || composer() !== e) {
      releaseJob(false);
      return "lost";
    }
    if (!unchanged(job, e)) {
      releaseJob(sameContext(job, e));
      return "changed";
    }
    if (job.edited) {
      releaseJob(false);
      return "draft";
    }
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
      if (norm(inputText(e)) || previews(root).length || writing(root)) {
        releaseJob(false);
        return "draft";
      }
      if (all(root, "input[type=file]").some((f) => f.files.length)) {
        releaseJob(false);
        return "draft";
      }
      if (job.files.length) {
        const dt = new DataTransfer();
        job.files.forEach((file) => dt.items.add(file));
        const inputs = all(root, "input[type=file]").filter(
          (i) => !i.disabled && (job.files.length === 1 || i.multiple),
        );
        if (inputs.length !== 1) {
          releaseJob(false);
          return "attachment";
        }
        const f = (job.input = inputs[0]);
        job.filledFiles = true;
        f.files = dt.files;
        f.dispatchEvent(new Event("input", { bubbles: true }));
        f.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (!unchanged(job, e) || !e.isConnected || norm(inputText(e))) {
        releaseJob(true);
        return "draft";
      }
      job.text = req.text;
      job.filled = Date.now();
      job.filledText = true;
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
        let inserted = false;
        try {
          mutating = true;
          inserted = document.execCommand("insertText", false, req.text);
        } finally {
          mutating = false;
        }
        if (!inserted && !norm(inputText(e))) {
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
      if (norm(inputText(e)) !== norm(job.text)) {
        releaseJob(false);
        return "draft";
      }
      if (approvals().length) {
        const res = releaseJob(true);
        return res.leftover ? "leftover" : "approval";
      }
      if (
        !job.files.length &&
        (previews(root).length ||
          writing(root) ||
          all(root, "input[type=file]").some((f) => f.files.length))
      ) {
        releaseJob(false);
        return "draft";
      }
      if (job.files.length) {
        if (
          /failed to upload|upload failed|gagal mengunggah|unggahan gagal/i.test(
            root.innerText,
          )
        ) {
          const res = releaseJob(true);
          return res.leftover ? "leftover" : "attachment";
        }
        if (writing(root)) {
          job.filled = Date.now();
          return "wait";
        }
        if (Date.now() - job.filled < 1600) return "wait";
        if (!attached(root)) {
          if (Date.now() - job.filled > 6500) {
            const res = releaseJob(true);
            return res.leftover ? "leftover" : "attachment";
          }
          return "wait";
        }
      }
      const button = sendControl(e);
      if (!live(button)) return "wait";
      job.clicked = true;
      remember(e, job.text, job.batch, job.files);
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
