import {
  pageTextLimit,
  parseCommand,
  parseOnOff,
  parseWriteIntent,
  trimPageText
} from "./lib.js";

(() => {
  const ROOT_ID = "local-browser-ai-root";
  const IDLE_STATUS = "Runs locally on your device";
  const COMMANDS = [
    { name: "/ask", usage: "/ask <question>", description: "Ask about the screen (screenshot)" },
    { name: "/page", usage: "/page <question>", description: "Ask about the page text (faster)" },
    { name: "/scan", usage: "/scan [question]", description: "Summarize the visible screen" },
    { name: "/write", usage: "/write <instruction>", description: "Type into the focused text field" },
    { name: "/download", usage: "/download", description: "Load the bundled AI model (no network)" },
    { name: "/status", usage: "/status", description: "Show model and mode details" },
    { name: "/lowmem", usage: "/lowmem on|off", description: "Small-RAM mode (on by default)" },
    { name: "/clear", usage: "/clear", description: "Clear this conversation" },
    { name: "/hide", usage: "/hide", description: "Minimize Local AI" },
    { name: "/help", usage: "/help", description: "Show available commands" }
  ];
  const existing = document.getElementById(ROOT_ID);

  if (existing) {
    existing.style.display = existing.style.display === "none" ? "block" : "none";
    return;
  }

  const host = document.createElement("div");
  host.id = ROOT_ID;
  host.style.cssText = [
    "position:fixed",
    "z-index:2147483647",
    "right:20px",
    "bottom:20px",
    "width:min(410px,calc(100vw - 32px))",
    "height:min(640px,calc(100vh - 32px))",
    "min-width:300px",
    "min-height:320px",
    "resize:both",
    "overflow:hidden",
    "font-family:Arial,sans-serif",
    "color:#eef0f6"
  ].join(";");
  document.documentElement.appendChild(host);

  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      * { box-sizing: border-box; }
      .panel { height:100%; display:flex; flex-direction:column; overflow:hidden;
        background:#17191f; border:1px solid #3a3e49; border-radius:12px;
        box-shadow:0 12px 40px #0008; }
      header { display:flex; align-items:center; gap:8px; padding:11px 12px;
        background:#20232b; cursor:move; user-select:none; }
      .brand { flex:1; font-weight:700; white-space:nowrap; }
      .icon { padding:6px 9px; color:inherit; background:#343844; border:0;
        border-radius:6px; cursor:pointer; font-size:16px; }
      button:hover:not(:disabled) { background:#464b59; }
      button:disabled { opacity:.55; cursor:wait; }
      #messages { flex:1; min-height:0; overflow:auto; padding:14px; }
      .message { margin:0 0 12px; padding:10px 11px; border-radius:9px;
        white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.45; }
      .user { margin-left:28px; background:#303548; }
      .assistant { margin-right:12px; background:#242730; }
      .role { margin-bottom:4px; color:#aeb4c2; font-size:11px; font-weight:700; }
      .empty { color:#aeb4c2; text-align:center; padding:30px 12px; line-height:1.5; }
      #error { min-height:0; padding:0 12px; color:#ffb4ab; font-size:13px; }
      #error:not(:empty) { padding-bottom:8px; }
      .composer { display:flex; flex-direction:column; gap:8px; padding:11px;
        border-top:1px solid #343844; position:relative; }
      textarea { min-height:70px; max-height:150px; resize:vertical; padding:10px;
        color:inherit; background:#111318; border:1px solid #414653;
        border-radius:7px; font:inherit; }
      .command-menu { position:absolute; z-index:2; left:11px; right:11px;
        bottom:calc(100% + 6px); max-height:220px; overflow-y:auto; padding:5px;
        background:#20232b; border:1px solid #414653; border-radius:8px;
        box-shadow:0 8px 24px #0009; }
      .command-option { display:flex; width:100%; gap:10px; align-items:center;
        padding:9px; color:inherit; background:transparent; border:0;
        border-radius:5px; text-align:left; cursor:pointer; }
      .command-option.active, .command-option:hover { background:#343844; }
      .command-name { min-width:90px; color:#b9c0ff; font-family:monospace; }
      .command-description { color:#aeb4c2; font-size:12px; }
      .actions { display:flex; justify-content:space-between; align-items:center; gap:8px; }
      #status { color:#aeb4c2; font-size:12px; }
      #askScreen { padding:8px 11px; color:white; background:#565fe8;
        border:0; border-radius:6px; cursor:pointer; }
      #bubble { position:absolute; right:8px; bottom:8px; display:none; }
      [hidden] { display:none !important; }
    </style>
    <section class="panel">
      <header id="dragHandle">
        <span class="brand">Local AI · Screen Q&A</span>
        <button id="newChat" class="icon" title="Clear conversation" aria-label="Clear conversation">＋</button>
        <button id="hide" class="icon" title="Minimize panel" aria-label="Minimize panel">−</button>
        <button id="close" class="icon" title="Close panel" aria-label="Close panel">×</button>
      </header>
      <div id="messages" aria-live="polite"></div>
      <div id="error" role="alert"></div>
      <div class="composer">
        <div id="commandMenu" class="command-menu" role="listbox" aria-label="Commands" hidden></div>
        <textarea id="prompt" placeholder="Ask a question about this screen..." aria-label="Question about this screen"></textarea>
        <div class="actions">
          <span id="status">${IDLE_STATUS}</span>
          <button id="askScreen">Scan screen &amp; ask</button>
        </div>
      </div>
    </section>
    <button id="bubble" title="Show Local AI">Local AI</button>
  `;

  const elements = Object.fromEntries(
    ["messages", "prompt", "error", "status", "askScreen", "newChat",
      "hide", "close", "bubble", "dragHandle", "commandMenu"]
      .map((id) => [id, root.getElementById(id)])
  );
  const state = {
    messages: [],
    busy: false,
    ready: false,
    commandMatches: [],
    selectedCommand: 0
  };
  let lastEditable = null;
  let lastEditableSelection = null;

  function send(type, data = {}) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, ...data }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (!response?.ok) {
          reject(new Error(response?.error || "The extension request failed."));
        } else {
          resolve(response);
        }
      });
    });
  }

  function showError(error) {
    elements.error.textContent = error.message || String(error);
    elements.status.textContent = "Something went wrong";
  }

  async function persist() {
    await send("SAVE_STATE", { state: { messages: state.messages } });
  }

  function setBusy(busy) {
    state.busy = busy;
    elements.askScreen.disabled = busy;
    elements.prompt.disabled = busy;
    if (!busy) elements.prompt.focus();
  }

  // While the model loads or answers, show the background worker's status.
  function startStatusPolling() {
    const timer = setInterval(async () => {
      try {
        const { status } = await send("GET_STATUS");
        if (status.message && ["loading", "answering"].includes(status.phase)) {
          elements.status.textContent = status.message;
        }
      } catch {
        // Ignore polling errors; the main request reports real failures.
      }
    }, 800);
    return () => clearInterval(timer);
  }

  // --- Editable field tracking (for /write) --------------------------------

  function findEditable(target) {
    if (!(target instanceof HTMLElement)) return null;
    if (target instanceof HTMLTextAreaElement) {
      return target.disabled || target.readOnly ? null : target;
    }
    if (target instanceof HTMLInputElement) {
      const allowedTypes = ["text", "search", "url", "tel", "email"];
      return !target.disabled && !target.readOnly && allowedTypes.includes(target.type)
        ? target
        : null;
    }

    const editable = target.isContentEditable
      ? target
      : target.closest('[contenteditable]:not([contenteditable="false"])');
    return editable instanceof HTMLElement && editable.isContentEditable
      ? editable
      : null;
  }

  function rememberEditableSelection(editable) {
    if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
      lastEditableSelection = {
        start: editable.selectionStart ?? editable.value.length,
        end: editable.selectionEnd ?? editable.value.length
      };
      return;
    }

    const selection = document.getSelection();
    if (!selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (editable.contains(range.commonAncestorContainer)) {
      lastEditableSelection = { range: range.cloneRange() };
    }
  }

  function rememberPageEditable(event) {
    if (host.contains(event.target)) return;
    const editable = findEditable(event.target);
    if (!editable) return;
    lastEditable = editable;
    rememberEditableSelection(editable);
  }

  document.addEventListener("focusin", rememberPageEditable, true);
  document.addEventListener("pointerup", rememberPageEditable, true);
  document.addEventListener("keyup", rememberPageEditable, true);
  document.addEventListener("input", rememberPageEditable, true);
  document.addEventListener("selectionchange", () => {
    if (lastEditable?.isConnected && lastEditable.isContentEditable) {
      rememberEditableSelection(lastEditable);
    }
  });

  function insertTextIntoEditable(editable, text) {
    if (!editable?.isConnected) throw new Error("The focused text field is no longer available.");

    if (editable instanceof HTMLInputElement || editable instanceof HTMLTextAreaElement) {
      if (editable.disabled || editable.readOnly || editable.type === "password") {
        throw new Error("The selected text field cannot be edited.");
      }

      const value = editable.value;
      const start = Math.min(lastEditableSelection?.start ?? value.length, value.length);
      const end = Math.min(lastEditableSelection?.end ?? start, value.length);
      const nextValue = `${value.slice(0, start)}${text}${value.slice(end)}`;
      const valueSetter = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(editable),
        "value"
      )?.set;
      if (!valueSetter) throw new Error("Could not edit the selected text field.");

      editable.focus();
      valueSetter.call(editable, nextValue);
      editable.setSelectionRange(start + text.length, start + text.length);
      editable.dispatchEvent(new InputEvent("input", {
        bubbles: true,
        inputType: "insertText",
        data: text
      }));
      return;
    }

    if (!editable.isContentEditable) throw new Error("Click an editable text field first.");
    editable.focus();
    const selection = document.getSelection();
    if (!selection) throw new Error("Could not access the document text selection.");

    let range = lastEditableSelection?.range?.cloneRange();
    if (!range || !editable.contains(range.commonAncestorContainer)) {
      range = document.createRange();
      range.selectNodeContents(editable);
      range.collapse(false);
    }
    range.deleteContents();
    const inserted = document.createTextNode(text);
    range.insertNode(inserted);
    range.setStartAfter(inserted);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    editable.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: text
    }));
  }

  function resolveWriteTarget() {
    if (location.hostname === "docs.google.com") {
      throw new Error(
        "Typing into Google Docs is not supported in this version. " +
        "Use a normal text box, or ask for the text here and copy it."
      );
    }
    if (!lastEditable?.isConnected) {
      throw new Error("Click inside a text field first, then ask me to write.");
    }
    return lastEditable;
  }

  // --- Command menu ---------------------------------------------------------

  function hideCommandMenu() {
    elements.commandMenu.hidden = true;
    elements.prompt.removeAttribute("aria-activedescendant");
  }

  function updateCommandMenu() {
    const match = /^\/([^\s]*)$/.exec(elements.prompt.value);
    if (!match) {
      hideCommandMenu();
      return;
    }

    const query = match[1].toLowerCase();
    state.commandMatches = COMMANDS.filter((command) =>
      command.name.slice(1).startsWith(query));
    if (!state.commandMatches.length) {
      hideCommandMenu();
      return;
    }

    state.selectedCommand = Math.min(state.selectedCommand, state.commandMatches.length - 1);
    elements.commandMenu.replaceChildren();
    state.commandMatches.forEach((command, index) => {
      const option = document.createElement("button");
      option.type = "button";
      option.id = `local-ai-command-${index}`;
      option.className = `command-option${index === state.selectedCommand ? " active" : ""}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", String(index === state.selectedCommand));

      const name = document.createElement("span");
      name.className = "command-name";
      name.textContent = command.name;
      const description = document.createElement("span");
      description.className = "command-description";
      description.textContent = command.description;
      option.append(name, description);
      option.addEventListener("mousedown", (event) => event.preventDefault());
      option.addEventListener("click", () => selectCommand(command));
      elements.commandMenu.appendChild(option);
    });

    elements.commandMenu.hidden = false;
    elements.prompt.setAttribute(
      "aria-activedescendant",
      `local-ai-command-${state.selectedCommand}`
    );
  }

  function selectCommand(command) {
    elements.prompt.value = `${command.name} `;
    elements.prompt.setSelectionRange(elements.prompt.value.length, elements.prompt.value.length);
    hideCommandMenu();
    elements.prompt.focus();
  }

  function renderMessages() {
    elements.messages.replaceChildren();

    if (!state.messages.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent =
        "Ask about the page or what is visible in this tab. " +
        "Questions are answered by an AI model running on this computer. " +
        "Type /help to see commands.";
      elements.messages.appendChild(empty);
      return;
    }

    for (const message of state.messages) {
      const item = document.createElement("div");
      item.className = `message ${message.role}`;

      const role = document.createElement("div");
      role.className = "role";
      role.textContent = message.role === "user" ? "You" : "Local AI";

      const text = document.createElement("div");
      text.textContent = message.content;
      item.append(role, text);
      elements.messages.appendChild(item);
    }

    elements.messages.scrollTop = elements.messages.scrollHeight;
  }

  async function addAssistantMessage(content) {
    state.messages.push({ role: "assistant", content });
    renderMessages();
    await persist();
  }

  // --- Reading the page -----------------------------------------------------

  async function captureScreen() {
    const previousVisibility = host.style.visibility;
    host.style.visibility = "hidden";
    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
    try {
      return await send("CAPTURE_SCREEN");
    } finally {
      host.style.visibility = previousVisibility;
    }
  }

  async function currentLimit() {
    try {
      const { options } = await send("GET_STATUS");
      return pageTextLimit(options.lowMemory);
    } catch {
      return pageTextLimit(false);
    }
  }

  async function readPageText() {
    const limit = await currentLimit();
    const selected = String(document.getSelection?.() ?? "").trim();
    const body = document.body?.innerText || "";
    const text = selected
      ? `Selected text:\n${selected}\n\nFull page:\n${body}`
      : body;
    return trimPageText(text, limit);
  }

  // --- Asking the model -----------------------------------------------------

  async function ask(question, options = {}) {
    if (!question || state.busy || !state.ready) return;

    const mode = options.mode || "screen";
    const displayText = options.displayText || question;
    let writeTarget = null;
    if (mode === "write") {
      try {
        writeTarget = resolveWriteTarget();
      } catch (error) {
        showError(error);
        return;
      }
    }

    setBusy(true);
    elements.error.textContent = "";
    elements.status.textContent = mode === "screen" ? "Capturing screen…" : "Working locally…";
    const stopPolling = startStatusPolling();

    const userIndex = state.messages.push({ role: "user", content: displayText }) - 1;
    elements.prompt.value = "";
    hideCommandMenu();
    renderMessages();
    let answered = false;

    try {
      await persist();
      const request = {
        prompt: question,
        mode,
        messages: state.messages.slice(0, userIndex)
      };
      if (mode === "screen") {
        const { image } = await captureScreen();
        request.image = image;
      } else if (mode === "page") {
        request.pageText = await readPageText();
      }

      const result = await send("CHAT", request);
      state.messages.push({ role: "assistant", content: result.answer });
      answered = true;
      renderMessages();
      if (mode === "write") {
        insertTextIntoEditable(writeTarget, result.answer);
        elements.status.textContent = "Text inserted into the field";
      }
      await persist();
      if (mode !== "write") elements.status.textContent = IDLE_STATUS;
    } catch (error) {
      if (!answered && state.messages[userIndex]?.role === "user") {
        state.messages.splice(userIndex, 1);
      }
      renderMessages();
      try {
        await persist();
      } catch (saveError) {
        showError(saveError);
      }
      showError(error);
    } finally {
      stopPolling();
      setBusy(false);
    }
  }

  async function loadBundledModel() {
    if (state.busy || !state.ready) return;
    setBusy(true);
    elements.error.textContent = "";
    elements.prompt.value = "";
    hideCommandMenu();
    elements.status.textContent = "Loading bundled model…";
    const stopPolling = startStatusPolling();
    try {
      const { device } = await send("LOAD_MODEL");
      await addAssistantMessage(
        `The bundled model is ready (running on ${device === "webgpu" ? "the GPU" : "the CPU"}). ` +
        "You can ask questions now. No network download was needed."
      );
      elements.status.textContent = IDLE_STATUS;
    } catch (error) {
      showError(error);
    } finally {
      stopPolling();
      setBusy(false);
    }
  }

  async function showStatus() {
    elements.prompt.value = "";
    hideCommandMenu();
    try {
      const info = await send("GET_STATUS", { detail: true });
      const lines = [
        "Model bundled: yes",
        `Model loaded in memory: ${info.loaded ? "yes" : "no"}`,
        `Running on: ${info.device ? (info.device === "webgpu" ? "GPU (WebGPU)" : "CPU (WASM)") : "not started yet"}`,
        `Low-memory mode: ${info.options.lowMemory ? "on" : "off"}`
      ];
      await addAssistantMessage(lines.join("\n"));
      elements.status.textContent = IDLE_STATUS;
    } catch (error) {
      showError(error);
    }
  }

  async function setLowMemory(argument) {
    const value = parseOnOff(argument);
    if (value === null) return showUsage("/lowmem");
    elements.prompt.value = "";
    hideCommandMenu();
    try {
      await send("SET_OPTIONS", { lowMemory: value });
      await addAssistantMessage(
        value
          ? "Low-memory mode is on: CPU only, shorter answers, less page text, smaller memory settings."
          : "Low-memory mode is off: the GPU may be used and answers can be longer, but more RAM is needed."
      );
      elements.status.textContent = IDLE_STATUS;
    } catch (error) {
      showError(error);
    }
  }

  async function clearConversation() {
    if (state.busy || !state.messages.length) return;
    const previousMessages = state.messages;
    state.messages = [];
    elements.error.textContent = "";
    renderMessages();
    try {
      await persist();
      elements.status.textContent = "New chat";
    } catch (error) {
      state.messages = previousMessages;
      renderMessages();
      showError(error);
    }
  }

  async function addHelpMessage() {
    elements.prompt.value = "";
    hideCommandMenu();
    try {
      await addAssistantMessage([
        "Commands:",
        ...COMMANDS.map((command) => `${command.usage} — ${command.description}`),
        "",
        "Plain questions use the screenshot. For /write, click inside a text field first. " +
        "You can also type things like: write a short thank-you note."
      ].join("\n"));
      elements.status.textContent = IDLE_STATUS;
    } catch (error) {
      showError(error);
    }
  }

  function showUsage(command) {
    const suggestion = COMMANDS.find((item) => item.name === command);
    showError(new Error(suggestion
      ? `Usage: ${suggestion.usage}`
      : `Unknown command "${command}". Type / to see available commands.`));
  }

  async function submitPrompt() {
    const value = elements.prompt.value.trim();
    if (!value || state.busy) return;

    if (!value.startsWith("/")) {
      const instruction = parseWriteIntent(value);
      if (instruction) {
        await ask(`Write ${instruction}`, { displayText: value, mode: "write" });
        return;
      }
      await ask(value, { displayText: value });
      return;
    }

    const parsed = parseCommand(value);
    if (!parsed) {
      showError(new Error("Type / to choose a command from the list."));
      return;
    }
    const { name: command, argument } = parsed;

    switch (command) {
      case "/ask":
        if (!argument) return showUsage(command);
        await ask(argument, { displayText: value });
        break;
      case "/page":
        if (!argument) return showUsage(command);
        await ask(argument, { displayText: value, mode: "page" });
        break;
      case "/scan":
        await ask(
          argument || "Summarize the visible screen in a few sentences.",
          { displayText: value }
        );
        break;
      case "/write":
        if (!argument) return showUsage(command);
        await ask(argument, { displayText: value, mode: "write" });
        break;
      case "/download":
        if (argument) return showUsage(command);
        await loadBundledModel();
        break;
      case "/status":
        if (argument) return showUsage(command);
        await showStatus();
        break;
      case "/lowmem":
        await setLowMemory(argument);
        break;
      case "/clear":
        if (argument) return showUsage(command);
        await clearConversation();
        elements.prompt.value = "";
        break;
      case "/hide":
        if (argument) return showUsage(command);
        root.querySelector(".panel").hidden = true;
        elements.bubble.style.display = "block";
        break;
      case "/help":
        if (argument) return showUsage(command);
        await addHelpMessage();
        break;
      default:
        showUsage(command);
    }
  }

  elements.askScreen.addEventListener("click", submitPrompt);
  elements.prompt.addEventListener("input", () => {
    state.selectedCommand = 0;
    updateCommandMenu();
  });
  elements.prompt.addEventListener("keydown", (event) => {
    if (!elements.commandMenu.hidden) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const direction = event.key === "ArrowDown" ? 1 : -1;
        state.selectedCommand = (
          state.selectedCommand + direction + state.commandMatches.length
        ) % state.commandMatches.length;
        updateCommandMenu();
        return;
      }
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
        event.preventDefault();
        selectCommand(state.commandMatches[state.selectedCommand]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        hideCommandMenu();
        return;
      }
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submitPrompt();
    }
  });

  elements.newChat.addEventListener("click", clearConversation);

  elements.hide.addEventListener("click", () => {
    root.querySelector(".panel").hidden = true;
    elements.bubble.style.display = "block";
  });

  elements.bubble.addEventListener("click", () => {
    root.querySelector(".panel").hidden = false;
    elements.bubble.style.display = "none";
  });

  elements.close.addEventListener("click", () => host.remove());

  elements.dragHandle.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;

    const rect = host.getBoundingClientRect();
    const offsetX = event.clientX - rect.left;
    const offsetY = event.clientY - rect.top;
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
    host.style.right = "auto";
    host.style.bottom = "auto";
    elements.dragHandle.setPointerCapture(event.pointerId);

    const move = (moveEvent) => {
      const maxLeft = Math.max(0, window.innerWidth - host.offsetWidth);
      const maxTop = Math.max(0, window.innerHeight - host.offsetHeight);
      host.style.left = `${Math.min(maxLeft, Math.max(0, moveEvent.clientX - offsetX))}px`;
      host.style.top = `${Math.min(maxTop, Math.max(0, moveEvent.clientY - offsetY))}px`;
    };
    const stop = () => {
      elements.dragHandle.removeEventListener("pointermove", move);
      elements.dragHandle.removeEventListener("pointerup", stop);
      elements.dragHandle.removeEventListener("pointercancel", stop);
    };

    elements.dragHandle.addEventListener("pointermove", move);
    elements.dragHandle.addEventListener("pointerup", stop);
    elements.dragHandle.addEventListener("pointercancel", stop);
  });

  send("GET_STATE")
    .then(({ state: saved }) => {
      state.messages = Array.isArray(saved.messages) ? saved.messages : [];
      state.ready = true;
      renderMessages();
    })
    .catch((error) => {
      renderMessages();
      showError(error);
      elements.status.textContent = "Could not load chat";
    });
})();
