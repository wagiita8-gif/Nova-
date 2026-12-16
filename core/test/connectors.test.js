import test from "node:test";
import assert from "node:assert/strict";
import { verifyWebhook, whatsappEnabled } from "../src/connectors/whatsapp-utils.js";
import { providerStatus } from "../src/brain.js";

test("WhatsApp webhook verification requires the configured verify token", () => {
  process.env.WHATSAPP_VERIFY_TOKEN = "test-secret";
  assert.equal(verifyWebhook("subscribe", "test-secret", "challenge-123"), "challenge-123");
  assert.equal(verifyWebhook("subscribe", "wrong", "challenge-123"), null);
  assert.equal(verifyWebhook("unsubscribe", "test-secret", "challenge-123"), null);
});

test("WhatsApp is not reported connected without both Business API credentials", () => {
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  assert.equal(whatsappEnabled(), false);
  process.env.WHATSAPP_TOKEN = "token";
  assert.equal(whatsappEnabled(), false);
  process.env.WHATSAPP_PHONE_NUMBER_ID = "123";
  assert.equal(whatsappEnabled(), true);
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
});

test("AI provider status distinguishes API integrations from Meta AI import-only", () => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;
  delete process.env.OPENAI_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  const status = providerStatus();
  assert.equal(status.gemini.configured, false);
  assert.equal(status.openai.configured, false);
  assert.equal(status.claude.configured, false);
  assert.equal(status.meta_ai.mode, "import-only");
});
