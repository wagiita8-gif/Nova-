import { load, save } from "./store.js";

// paused = kill switch. autoApprove = "authorize once, then leave it".
export const getState = () => load("state", { paused: false, autoApprove: false });
export async function setState(patch) {
  const next = { ...(await getState()), ...patch };
  await save("state", next);
  return next;
}
