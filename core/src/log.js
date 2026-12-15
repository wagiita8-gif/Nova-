import { load, save } from "./store.js";

export async function logEvent(type, details = {}) {
  const log = await load("log", []);
  log.unshift({ time: new Date().toISOString(), type, details });
  await save("log", log.slice(0, 1000));
}
export const readLog = () => load("log", []);
