export const whatsappEnabled = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
export function verifyWebhook(mode, token, challenge) {
  if (mode === "subscribe" && token && token === process.env.WHATSAPP_VERIFY_TOKEN) return challenge;
  return null;
}
