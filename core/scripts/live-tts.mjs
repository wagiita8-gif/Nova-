// REAL Gemini TTS call (uses your quota). Needs Node 20+, no npm install, no database.
//   GEMINI_API_KEY=... node scripts/live-tts.mjs
import { writeFile } from "node:fs/promises";
import { createCreator } from "../src/studio/creator.js";

let saved;
const creator = createCreator({ db: { query: async (sql, a) => { if (sql.startsWith("insert")) saved = { rate: a[2], pcm: a[3] }; return { rows: [] }; } } });
const { seconds } = await creator.narrate({ text: "Hello Joshua. This is NOVA, speaking for the first time.", voice: process.argv[2] || "Kore" });
let peak = 0;
for (let i = 0; i < saved.pcm.length; i += 2) peak = Math.max(peak, Math.abs(saved.pcm.readInt16LE(i)));
if (seconds < 1 || peak < 1000) throw new Error(`Suspicious audio: ${seconds}s, peak ${peak}`);
const header = Buffer.alloc(44), n = saved.pcm.length;
header.write("RIFF"); header.writeUInt32LE(36 + n, 4); header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
header.writeUInt32LE(saved.rate, 24); header.writeUInt32LE(saved.rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write("data", 36); header.writeUInt32LE(n, 40);
await writeFile("narration.wav", Buffer.concat([header, saved.pcm]));
console.log(`PASS: real narration, ${seconds}s. Play narration.wav and listen.`);
