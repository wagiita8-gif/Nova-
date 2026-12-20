import test from "node:test";
import assert from "node:assert/strict";
import { parseChatGPTExport, parseClaudeExport, parseTranscript, parseGeneric, detectFormat, parseByFormat, messageHash, ImportError } from "../src/importers.js";

const gpt = [{
  id: "c1", title: "Plan a trip", create_time: 1700000000, current_node: "n4",
  mapping: {
    root: { id: "root", parent: null, message: null },
    n1: { id: "n1", parent: "root", message: { author: { role: "system" }, create_time: 1700000001, content: { content_type: "text", parts: [""] } } },
    n2: { id: "n2", parent: "n1", message: { author: { role: "user" }, create_time: 1700000002, content: { content_type: "text", parts: ["Where should I go?"] } } },
    old: { id: "old", parent: "n2", message: { author: { role: "assistant" }, create_time: 1700000003, content: { parts: ["abandoned branch"] } } },
    n3: { id: "n3", parent: "n2", message: { author: { role: "assistant" }, create_time: 1700000004, content: { parts: ["Try Lisbon."] }, metadata: { model_slug: "gpt-x" } } },
    n4: { id: "n4", parent: "n3", message: { author: { role: "user" }, create_time: 1700000005, content: { parts: ["Thanks", { content_type: "image_asset_pointer" }] } } },
  },
}];

test("ChatGPT export: follows the active branch, skips system/hidden, keeps order and metadata", () => {
  const [c] = parseChatGPTExport(gpt);
  assert.equal(c.title, "Plan a trip");
  assert.equal(c.externalId, "c1");
  assert.deepEqual(c.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.ok(!c.messages.some((m) => m.content.includes("abandoned")));
  assert.equal(c.messages[1].model, "gpt-x");
  assert.match(c.messages[2].content, /\[non-text attachment\]/);
  assert.equal(c.messages[0].createdAt, new Date(1700000002 * 1000).toISOString());
});
test("ChatGPT export: rejects the wrong shape", () => {
  assert.throws(() => parseChatGPTExport({ nope: 1 }), ImportError);
});

const claude = [{ uuid: "u1", name: "Chat A", created_at: "2026-01-01T10:00:00Z", chat_messages: [
  { sender: "human", text: "Hi", created_at: "2026-01-01T10:00:01Z" },
  { sender: "assistant", text: "", content: [{ type: "text", text: "Hello there" }], created_at: "2026-01-01T10:00:02Z" },
  { sender: "assistant", text: "   " },
] }];
test("Claude export: maps senders, falls back to content blocks, drops empties", () => {
  const [c] = parseClaudeExport(claude);
  assert.deepEqual(c.messages.map((m) => [m.role, m.content]), [["user", "Hi"], ["assistant", "Hello there"]]);
  assert.equal(c.externalId, "u1");
});

test("pasted transcript (for services with no export, e.g. Meta AI)", () => {
  const [c] = parseTranscript("You: hello\nthere\nMeta AI: hi!\nsecond line", { title: "T" });
  assert.deepEqual(c.messages.map((m) => [m.role, m.content]), [["user", "hello\nthere"], ["assistant", "hi!\nsecond line"]]);
  assert.throws(() => parseTranscript("just text"), ImportError);
  assert.throws(() => parseTranscript("  "), ImportError);
});
test("generic JSON import validates roles", () => {
  const [c] = parseGeneric({ title: "X", messages: [{ role: "human", content: "a" }, { role: "ai", content: "b" }] });
  assert.deepEqual(c.messages.map((m) => m.role), ["user", "assistant"]);
  assert.throws(() => parseGeneric({ messages: [{ role: "wizard", content: "a" }] }), /Unknown message role/);
});
test("format detection and dispatch", () => {
  assert.equal(detectFormat(gpt), "chatgpt");
  assert.equal(detectFormat(claude), "claude");
  assert.equal(detectFormat({ messages: [] }), "generic");
  assert.equal(detectFormat({}), null);
  assert.equal(parseByFormat(null, gpt).format, "chatgpt");
  assert.throws(() => parseByFormat(null, { random: true }), /Could not recognise/);
});
test("messageHash is stable and sensitive to every part", () => {
  const a = messageHash("user", "t", "hello");
  assert.equal(a, messageHash("user", "t", "hello"));
  assert.notEqual(a, messageHash("assistant", "t", "hello"));
  assert.notEqual(a, messageHash("user", "t2", "hello"));
  assert.notEqual(a, messageHash("user", "t", "hello!"));
});
