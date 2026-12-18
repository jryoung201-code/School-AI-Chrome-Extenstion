// Pure helpers shared by the background worker and the page panel.
// Nothing in this file touches chrome.* or the DOM, so it can be unit tested in Node.

export const MODEL_ID = "HuggingFaceTB/SmolVLM-500M-Instruct";
export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_CONTEXT_MESSAGES = 12;
export const LOW_MEMORY_CONTEXT_MESSAGES = 4;
export const MAX_STORED_MESSAGES = 500;
export const PAGE_TEXT_LIMIT = 6000;
export const PAGE_TEXT_LIMIT_LOW_MEMORY = 2500;

export function normalizeOptions(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  return {
    // Low-memory mode is the default; only an explicit `false` turns it off.
    lowMemory: source.lowMemory !== false,
    modelReady: true
  };
}

export function validateText(value, errorMessage) {
  if (typeof value !== "string" || !value.trim()) throw new Error(errorMessage);
  return value.trim().slice(0, MAX_MESSAGE_LENGTH);
}

function isChatMessage(message) {
  return Boolean(
    message &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string"
  );
}

export function sanitizeHistory(messages, limit = MAX_CONTEXT_MESSAGES) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(isChatMessage)
    .slice(-limit)
    .map((message) => ({
      role: message.role,
      content: message.content.slice(0, MAX_MESSAGE_LENGTH)
    }));
}

export function historyForMode(mode, messages, limit = MAX_CONTEXT_MESSAGES) {
  const normalizedMode = normalizeMode(mode);
  if (normalizedMode === "write") return [];
  const source = normalizedMode === "screen" && Array.isArray(messages)
    ? messages.filter((message) => message && message.role === "user")
    : messages;
  return sanitizeHistory(source, limit);
}

export function sanitizeStoredMessages(messages) {
  if (!Array.isArray(messages)) throw new Error("Invalid chat data.");
  return sanitizeHistory(messages, MAX_STORED_MESSAGES);
}

export function normalizeMode(mode) {
  return mode === "write" || mode === "page" ? mode : "screen";
}

export function pageTextLimit(lowMemory) {
  return lowMemory ? PAGE_TEXT_LIMIT_LOW_MEMORY : PAGE_TEXT_LIMIT;
}

// Collapses whitespace and cuts long page text so it fits the small model's context.
export function trimPageText(text, limit = PAGE_TEXT_LIMIT) {
  if (typeof text !== "string") return "";
  const clean = text
    .replace(/\r/g, "")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit).trimEnd()}\n[page text cut off]`;
}

// "type a poem about frogs" -> "a poem about frogs"; returns null when it is not a write request.
export function parseWriteIntent(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  const match = /^(?:(?:please|can you|could you|would you|i want you to)\s+)?(?:type|write|enter|insert)\s+([\s\S]+)$/i
    .exec(text);
  if (match) return match[1].trim();

  const pasteIntent = /^(?:(?:please|can you|could you|would you)\s+)?(?:tell me|give me|make me|create|generate)\s+([\s\S]+?)\s+(?:(?:that|which)\s+)?i\s+can\s+past(?:e)?(?:\s+in)?[.!?]?$/i
    .exec(text);
  return pasteIntent ? pasteIntent[1].trim() : null;
}

export function parseCommand(value) {
  if (typeof value !== "string") return null;
  const match = /^\/([a-z][a-z0-9-]*)(?:\s+([\s\S]*))?$/i.exec(value.trim());
  if (!match) return null;
  return { name: `/${match[1].toLowerCase()}`, argument: (match[2] || "").trim() };
}

export function parseOnOff(argument) {
  const value = String(argument || "").trim().toLowerCase();
  if (["on", "yes", "true", "1"].includes(value)) return true;
  if (["off", "no", "false", "0"].includes(value)) return false;
  return null;
}

export function buildUserText(mode, question, pageText = "") {
  switch (normalizeMode(mode)) {
    case "write":
      return "Follow the user's writing instruction. Do not describe the image or " +
        "copy interface text. Return only the requested text. Instruction: " + question;
    case "page":
      return "Answer the question using only the page text below. If the answer is not " +
        `in the text, say you cannot find it.\n\nPage text:\n"""\n${pageText}\n"""\n\n` +
        `Question: ${question}`;
    default:
      return question;
  }
}

export function generationOptions(mode, lowMemory = false) {
  switch (normalizeMode(mode)) {
    case "write":
      return {
        max_new_tokens: lowMemory ? 256 : 512,
        do_sample: true,
        temperature: 0.6,
        top_p: 0.9,
        repetition_penalty: 1.15,
        no_repeat_ngram_size: 3
      };
    case "page":
      return { max_new_tokens: lowMemory ? 120 : 200, do_sample: false };
    default:
      return { max_new_tokens: lowMemory ? 100 : 160, do_sample: false };
  }
}

// Low-memory mode skips WebGPU and uses the CPU (WASM) path only.
export function pickDevices(lowMemory, hasWebGpu) {
  return lowMemory || !hasWebGpu ? ["wasm"] : ["webgpu", "wasm"];
}

// ONNX Runtime settings that trade a little speed for less RAM.
export function sessionOptionsFor(lowMemory) {
  return lowMemory
    ? { enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: "basic" }
    : {};
}

// Turns model-loading errors into something a student can act on.
export function explainLoadError(errors) {
  const details = (Array.isArray(errors) ? errors : [errors]).filter(Boolean).join(" | ");
  return "The bundled AI model could not start. Make sure the extension's dist folder " +
    "contains its models directory. " + `Details: ${details}`.trim();
}
