import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_MESSAGE_LENGTH,
  MODEL_ID,
  buildUserText,
  explainLoadError,
  generationOptions,
  historyForMode,
  normalizeMode,
  normalizeOptions,
  pageTextLimit,
  parseCommand,
  parseOnOff,
  parseWriteIntent,
  pickDevices,
  sanitizeHistory,
  sanitizeStoredMessages,
  sessionOptionsFor,
  trimPageText,
  validateText
} from "../src/lib.js";

test("validateText trims, truncates and rejects empty input", () => {
  assert.equal(validateText("  hi  ", "x"), "hi");
  assert.equal(validateText("a".repeat(MAX_MESSAGE_LENGTH + 50), "x").length, MAX_MESSAGE_LENGTH);
  assert.throws(() => validateText("   ", "empty"), /empty/);
  assert.throws(() => validateText(42, "not text"), /not text/);
});

test("sanitizeHistory keeps only valid chat messages and the last N", () => {
  const messages = [
    { role: "system", content: "no" },
    { role: "user", content: 5 },
    null,
    { role: "user", content: "one" },
    { role: "assistant", content: "two" },
    { role: "user", content: "three" }
  ];
  assert.deepEqual(sanitizeHistory(messages, 2), [
    { role: "assistant", content: "two" },
    { role: "user", content: "three" }
  ]);
  assert.deepEqual(sanitizeHistory("nope"), []);
});

test("historyForMode excludes previous AI answers from fresh screen requests", () => {
  const messages = [
    { role: "user", content: "What is this?" },
    { role: "assistant", content: "A meeting document." },
    { role: "user", content: "What do you see now?" },
    { role: "assistant", content: "A meeting document." }
  ];
  assert.deepEqual(historyForMode("screen", messages), [
    { role: "user", content: "What is this?" },
    { role: "user", content: "What do you see now?" }
  ]);
  assert.deepEqual(historyForMode("page", messages, 2), messages.slice(-2));
  assert.deepEqual(historyForMode("write", messages), []);
});

test("sanitizeStoredMessages rejects non-arrays and caps length", () => {
  assert.throws(() => sanitizeStoredMessages(undefined), /Invalid chat data/);
  const many = Array.from({ length: 600 }, (_, i) => ({ role: "user", content: `m${i}` }));
  const stored = sanitizeStoredMessages(many);
  assert.equal(stored.length, 500);
  assert.equal(stored.at(-1).content, "m599");
});

test("trimPageText collapses whitespace and cuts long text", () => {
  assert.equal(trimPageText("a   b\n\n\n c \t d"), "a b\nc d");
  const cut = trimPageText("x".repeat(100), 20);
  assert.ok(cut.startsWith("x".repeat(20)));
  assert.ok(cut.endsWith("[page text cut off]"));
  assert.equal(trimPageText(undefined), "");
});

test("pageTextLimit is smaller in low-memory mode", () => {
  assert.ok(pageTextLimit(true) < pageTextLimit(false));
});

test("parseWriteIntent recognises write requests only", () => {
  assert.equal(parseWriteIntent("write a poem about frogs"), "a poem about frogs");
  assert.equal(parseWriteIntent("Please type hello there"), "hello there");
  assert.equal(parseWriteIntent("could you insert two sentences"), "two sentences");
  assert.equal(parseWriteIntent("can you tell me a story that i can paste in"), "a story");
  assert.equal(parseWriteIntent("can you tell me a story that i can past in"), "a story");
  assert.equal(parseWriteIntent("what does this page say?"), null);
  assert.equal(parseWriteIntent("writer's block tips"), null);
  assert.equal(parseWriteIntent("write"), null);
});

test("parseCommand and parseOnOff", () => {
  assert.deepEqual(parseCommand("/ASK what is this"), { name: "/ask", argument: "what is this" });
  assert.deepEqual(parseCommand("/help"), { name: "/help", argument: "" });
  assert.equal(parseCommand("hello"), null);
  assert.equal(parseOnOff("ON"), true);
  assert.equal(parseOnOff("off"), false);
  assert.equal(parseOnOff("maybe"), null);
  assert.equal(parseOnOff(""), null);
});

test("normalizeMode and buildUserText", () => {
  assert.equal(normalizeMode("ask"), "screen");
  assert.equal(normalizeMode("page"), "page");
  assert.equal(normalizeMode("write"), "write");
  assert.equal(buildUserText("screen", "What is this?"), "What is this?");
  assert.match(buildUserText("write", "a haiku"), /Instruction: a haiku$/);
  const page = buildUserText("page", "Who wrote it?", "By Ada.");
  assert.match(page, /By Ada\./);
  assert.match(page, /Question: Who wrote it\?$/);
});

test("generationOptions: write samples, others are greedy, low memory shortens", () => {
  assert.equal(generationOptions("write").do_sample, true);
  assert.equal(generationOptions("screen").do_sample, false);
  assert.ok(generationOptions("write", true).max_new_tokens < generationOptions("write").max_new_tokens);
  assert.ok(generationOptions("page", true).max_new_tokens < generationOptions("page").max_new_tokens);
});

test("pickDevices skips WebGPU in low-memory mode or when unavailable", () => {
  assert.deepEqual(pickDevices(false, true), ["webgpu", "wasm"]);
  assert.deepEqual(pickDevices(true, true), ["wasm"]);
  assert.deepEqual(pickDevices(false, false), ["wasm"]);
});

test("normalizeOptions defaults to low-memory and the bundled model is always available", () => {
  assert.deepEqual(normalizeOptions(undefined), { lowMemory: true, modelReady: true });
  assert.deepEqual(normalizeOptions({ lowMemory: false, modelReady: false }), { lowMemory: false, modelReady: true });
  assert.deepEqual(normalizeOptions({ lowMemory: "no", modelReady: "no" }), { lowMemory: true, modelReady: true });
  assert.equal(MODEL_ID, "HuggingFaceTB/SmolVLM-500M-Instruct");
});

test("sessionOptionsFor reduces ONNX memory only in low-memory mode", () => {
  assert.equal(sessionOptionsFor(true).enableCpuMemArena, false);
  assert.deepEqual(sessionOptionsFor(false), {});
});

test("explainLoadError points to bundled model files", () => {
  assert.match(explainLoadError(["missing file"]), /dist folder contains its models directory/);
  assert.match(explainLoadError(["wasm: out of memory"]), /wasm: out of memory/);
});
