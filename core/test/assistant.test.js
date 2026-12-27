import test from "node:test";
import assert from "node:assert/strict";
import { createAssistant, stripWake } from "../src/assistant.js";

const make = (tasks = [], rows = []) => createAssistant({
  query: async () => ({ rows }), queueAll: async () => [{ id: "a", title: "Launch" }],
  listTasks: async () => tasks, updateTask: async (id) => tasks.find((t) => t.id === id),
});

test("strips the wake phrase", () => {
  assert.equal(stripWake("Hey NOVA, pause publishing"), "pause publishing");
  assert.equal(stripWake("Nova Scotia facts"), "Nova Scotia facts");
});
test("completes a task by name, asks when ambiguous", async () => {
  const t = [{ id: 1, title: "Check Instagram performance", status: "todo" }, { id: 2, title: "Reply Instagram DMs", status: "todo" }];
  assert.match(await make(t)("complete the performance task"), /#1/);
  assert.match(await make(t)("complete the Instagram task"), /Which one/);
});
test("never invents posts", async () => {
  assert.match(await make()("What has been published?"), /no record/);
  assert.equal(await make()("tell me a joke"), null);
});
