import test from "node:test";
import assert from "node:assert/strict";
import { parseReminder } from "../src/reminders.js";
const now = new Date("2026-12-31T12:00:00Z"); // 15:00 in Nairobi
const check = (msg, title, iso) => assert.deepEqual(parseReminder(msg, now), { title, dueAt: iso });
test("reminder times", () => {
  check("Hey NOVA, remind me tomorrow to check our Instagram performance.", "check our Instagram performance", "2027-01-01T06:00:00.000Z");
  check("remind me to call Sam at 5pm", "call Sam", "2026-12-31T14:00:00.000Z");
  check("remind me to post at 9am", "post", "2027-01-01T06:00:00.000Z");
  check("remind me in 20 minutes to stretch", "stretch", "2026-12-31T12:20:00.000Z");
  assert.equal(parseReminder("remind me to buy data", now), null);
});
