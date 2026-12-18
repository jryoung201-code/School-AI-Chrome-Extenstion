import {
  AutoModelForVision2Seq,
  AutoProcessor,
  env,
  RawImage
} from "@huggingface/transformers";
import {
  LOW_MEMORY_CONTEXT_MESSAGES,
  MAX_CONTEXT_MESSAGES,
  MODEL_ID,
  buildUserText,
  explainLoadError,
  generationOptions,
  historyForMode,
  normalizeMode,
  normalizeOptions,
  pageTextLimit,
  pickDevices,
  sessionOptionsFor,
  sanitizeStoredMessages,
  trimPageText,
  validateText
} from "./lib.js";

const STORAGE_KEYS = {
  messages: "chatMessages",
  options: "options"
};

// The model ships with the extension; inference never falls back to the network.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = chrome.runtime.getURL("models/");
env.useBrowserCache = false;
// One CPU thread keeps memory use small and avoids needing cross-origin isolation.
if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1;

let enginePromise;
const engineInfo = { device: null };
const status = { phase: "idle", message: "", percent: null };

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
  } catch (error) {
    console.warn(
      "Local Browser AI could not open on this tab. Chrome blocks extensions on some pages:",
      error
    );
  }
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handleRequest(request, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      });
    });
  return true;
});

async function handleRequest(request, sender) {
  switch (request?.type) {
    case "GET_STATE":
      return getState();
    case "SAVE_STATE":
      return saveState(request.state);
    case "GET_STATUS":
      return getStatus(Boolean(request.detail));
    case "SET_OPTIONS":
      return setLowMemory(request.lowMemory);
    case "LOAD_MODEL":
      return loadModelNow();
    case "CAPTURE_SCREEN":
      return captureScreen(sender);
    case "CHAT":
      return askLocalModel(request);
    default:
      throw new Error("Unsupported extension request.");
  }
}

// --- Keep the service worker alive during long downloads and generations -----

let keepAliveTimer;
let keepAliveUsers = 0;

async function withKeepAlive(work) {
  keepAliveUsers += 1;
  if (!keepAliveTimer) {
    keepAliveTimer = setInterval(() => {
      chrome.runtime.getPlatformInfo(() => void chrome.runtime.lastError);
    }, 20000);
  }
  try {
    return await work();
  } finally {
    keepAliveUsers = Math.max(0, keepAliveUsers - 1);
    if (!keepAliveUsers && keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = undefined;
    }
  }
}

// --- Options, status and chat storage ---------------------------------------

function setStatus(phase, message, percent = null) {
  status.phase = phase;
  status.message = message;
  status.percent = percent;
}

async function getOptions() {
  const saved = await chrome.storage.local.get(STORAGE_KEYS.options);
  return normalizeOptions(saved[STORAGE_KEYS.options]);
}

async function updateOptions(patch) {
  const next = normalizeOptions({ ...(await getOptions()), ...patch });
  await chrome.storage.local.set({ [STORAGE_KEYS.options]: next });
  return next;
}

async function getStatus() {
  return {
    status: { ...status },
    options: await getOptions(),
    device: engineInfo.device,
    loaded: Boolean(enginePromise) && status.phase !== "loading"
  };
}

async function setLowMemory(value) {
  const options = await updateOptions({ lowMemory: value === true });
  await resetEngine();
  return { options };
}

async function getState() {
  const saved = await chrome.storage.local.get(STORAGE_KEYS.messages);
  return {
    state: {
      messages: Array.isArray(saved[STORAGE_KEYS.messages])
        ? saved[STORAGE_KEYS.messages]
        : []
    }
  };
}

async function saveState(state) {
  if (!state) throw new Error("Invalid chat data.");
  const messages = sanitizeStoredMessages(state.messages);
  await chrome.storage.local.set({ [STORAGE_KEYS.messages]: messages });
  return {};
}

// --- Screen capture ---------------------------------------------------------

async function captureScreen(sender) {
  const tabId = sender?.tab?.id;
  const windowId = sender?.tab?.windowId;
  if (typeof tabId !== "number" || typeof windowId !== "number") {
    throw new Error("Could not identify the tab to capture.");
  }

  const [activeTab] = await chrome.tabs.query({ active: true, windowId });
  if (activeTab?.id !== tabId) {
    throw new Error("Switch back to the tab you want Local AI to scan, then try again.");
  }

  return {
    image: await chrome.tabs.captureVisibleTab(windowId, { format: "png" })
  };
}

// --- Model loading ----------------------------------------------------------

async function getEngine() {
  if (!enginePromise) {
    enginePromise = loadEngine().catch((error) => {
      enginePromise = undefined;
      setStatus("error", error instanceof Error ? error.message : String(error));
      throw error;
    });
  }
  return enginePromise;
}

async function loadEngine() {
  const options = await getOptions();
  setStatus("loading", "Preparing the local AI model…");

  try {
    // Ask Chrome not to evict the cached model when disk space runs low.
    await navigator.storage?.persist?.();
  } catch {
    // Not available everywhere; the cache still works without it.
  }

  let processor;
  try {
    processor = await AutoProcessor.from_pretrained(MODEL_ID);
  } catch (error) {
    throw new Error(explainLoadError([error instanceof Error ? error.message : String(error)]));
  }

  const devices = pickDevices(options.lowMemory, typeof navigator !== "undefined" && Boolean(navigator.gpu));
  const errors = [];
  let model;
  for (const device of devices) {
    try {
      model = await AutoModelForVision2Seq.from_pretrained(MODEL_ID, {
        device,
        dtype: "q4",
        session_options: sessionOptionsFor(options.lowMemory)
      });
      engineInfo.device = device;
      break;
    } catch (error) {
      errors.push(`${device}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (!model) throw new Error(explainLoadError(errors));

  await updateOptions({ modelReady: true });
  setStatus("ready", "Model ready");
  return { processor, model };
}

async function resetEngine() {
  const previous = enginePromise;
  enginePromise = undefined;
  engineInfo.device = null;
  setStatus("idle", "");
  if (previous) {
    try {
      const engine = await previous;
      await engine.model?.dispose?.();
    } catch {
      // The old engine never finished loading; nothing to free.
    }
  }
}

async function loadModelNow() {
  await withKeepAlive(getEngine);
  return { device: engineInfo.device };
}

// --- Answering --------------------------------------------------------------

async function askLocalModel(request) {
  const mode = normalizeMode(request.mode);
  const question = validateText(
    request.prompt,
    mode === "write" ? "Type what you want written." : "Type a question."
  );
  const options = await getOptions();

  if (mode === "screen" &&
      (typeof request.image !== "string" || !request.image.startsWith("data:image/"))) {
    throw new Error("Capture the screen before asking a question.");
  }

  let pageText = "";
  if (mode === "page") {
    pageText = trimPageText(request.pageText, pageTextLimit(options.lowMemory));
    if (!pageText) {
      throw new Error("This page has no readable text. Try /ask to read the screen instead.");
    }
  }

  return withKeepAlive(async () => {
    const { processor, model } = await getEngine();
    setStatus("answering", "Thinking…");
    try {
      const image = mode === "screen"
        ? await RawImage.fromURL(request.image)
        : new RawImage(new Uint8ClampedArray(224 * 224 * 3).fill(128), 224, 224, 3);
      const historyLimit = options.lowMemory ? LOW_MEMORY_CONTEXT_MESSAGES : MAX_CONTEXT_MESSAGES;
      const history = historyForMode(mode, request.messages, historyLimit);
      const messages = [
        ...history,
        {
          role: "user",
          content: [
            { type: "image" },
            { type: "text", text: buildUserText(mode, question, pageText) }
          ]
        }
      ];
      const prompt = processor.apply_chat_template(messages, {
        add_generation_prompt: true
      });
      const inputs = await processor(prompt, image, { do_image_splitting: false });
      const output = await model.generate({
        ...inputs,
        ...generationOptions(mode, options.lowMemory)
      });
      const newTokens = output.slice(null, [inputs.input_ids.dims.at(-1), null]);
      const [answer] = await processor.batch_decode(newTokens, {
        skip_special_tokens: true
      });

      if (typeof answer !== "string" || !answer.trim()) {
        throw new Error("The local model could not read an answer from this request.");
      }
      return { answer: answer.trim() };
    } finally {
      setStatus("ready", "Model ready");
    }
  });
}
