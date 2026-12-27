// Copies the animation engine into the dashboard. Run after editing any of these files: npm run sync-engine
import { copyFileSync, mkdirSync } from "node:fs";
const out = new URL("../../dashboard/src/engine/", import.meta.url);
mkdirSync(out, { recursive: true });
for (const f of ["brand.js", "characterArt.js", "rig.js", "film.js", "demo-film.js"]) copyFileSync(new URL(`../src/studio/${f}`, import.meta.url), new URL(f, out));
