// Spoken-style manager commands shared by dashboard chat and Android voice. Answers come only from saved records.
const TZ = "Africa/Nairobi";
const OPEN = (t) => !["done", "cancelled"].includes(t.status);
const day = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d));
const when = (d) => new Date(d).toLocaleString("en-KE", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });

export const stripWake = (text) => String(text).trim().replace(/^(?:(?:hey|ok|okay)[\s,]+nova|nova(?=[,:]))[\s,.:!]*/i, "") || String(text).trim();

export function createAssistant({ query, listTasks, updateTask, queueAll, now = () => new Date() }) {
  async function posts(where, order) {
    const { rows } = await query(`select item_id,platform,status,scheduled_at,updated_at from nova_publish_jobs where ${where} order by ${order} limit 30`);
    const titles = new Map((await queueAll()).map((i) => [i.id, i.title]));
    return rows.map((r) => ({ ...r, title: titles.get(r.item_id) || "Untitled post" }));
  }
  const line = (p) => `${p.platform}: ${p.title} (${p.status}, ${when(p.status === "posted" ? p.updated_at : p.scheduled_at)})`;
  const list = (head, rows, empty) => (rows.length ? `${head}\n${rows.map(line).join("\n")}` : empty);
  const tasks = async (userId) => (await listTasks({ ownerId: userId, limit: 200 })).filter(OPEN);
  const taskLines = (rows) => rows.slice(0, 10).map((t) => `#${t.id} ${t.title}${t.due_at ? ` (due ${when(t.due_at)})` : ""}`).join("\n");
  const today = async () => (await posts("status in ('scheduled','processing','posted','needs_review','failed')", "scheduled_at asc"))
    .filter((p) => day(p.scheduled_at) === day(now()));

  return async function handle(message, userId) {
    const text = message.trim().replace(/[?.!]+$/, "");
    if (/^what(?:'s| is| am i)? ?(?:am i )?posting today$/i.test(text))
      return list("Today's posts:", await today(), "Nothing is scheduled for today.");
    if (/^what(?:'s| is) (?:scheduled )?next$/i.test(text))
      return list("Next up:", (await posts("status='scheduled'", "scheduled_at asc")).slice(0, 3), "No upcoming posts are scheduled.");
    if (/^what(?:'s| has| have)?(?: already)? (?:been )?(?:published|posted)(?: already)?$/i.test(text))
      return list("Recently published:", (await posts("status='posted'", "updated_at desc")).slice(0, 8), "I have no record of published posts.");
    if (/^(?:what(?:'s| is| are)|show|list)(?: my)? (?:overdue|late)(?: tasks)?$/i.test(text)) {
      const late = (await tasks(userId)).filter((t) => t.due_at && new Date(t.due_at) < now());
      return late.length ? `${late.length} overdue:\n${taskLines(late)}` : "Nothing is overdue.";
    }
    if (/^(?:daily briefing|brief me|give me (?:my|a) briefing)$/i.test(text)) {
      const open = await tasks(userId);
      const late = open.filter((t) => t.due_at && new Date(t.due_at) < now());
      const due = open.filter((t) => t.due_at && new Date(t.due_at) >= now() && day(t.due_at) === day(now()));
      const bad = await posts("status in ('failed','needs_review')", "updated_at desc");
      return [
        `Open tasks: ${open.length}. Overdue: ${late.length}. Still due today: ${due.length}.`,
        taskLines([...late, ...due]),
        list("Posts today:", await today(), "No posts scheduled today."),
        list("Needs your attention:", bad.slice(0, 5), "No failed or uncertain posts."),
      ].filter(Boolean).join("\n");
    }
    const done = text.match(/^(?:complete|finish|mark)(?: the| my)? (.+?) task(?: as)? ?(?:done|complete)?$/i)
      || text.match(/^i(?:'ve| have)? (?:finished|completed|done) (?:the |my )?(.+?) task$/i);
    if (done) {
      const words = done[1].toLowerCase().split(/\s+/);
      const hits = (await tasks(userId)).filter((t) => words.every((w) => t.title.toLowerCase().includes(w)));
      if (!hits.length) return `I found no open task matching “${done[1]}”.`;
      if (hits.length > 1) return `Which one? Say “complete task” and the number.\n${taskLines(hits)}`;
      const task = await updateTask(hits[0].id, { status: "done" }, userId);
      return `Marked task #${task.id} complete: ${task.title}.`;
    }
    return null;
  };
}
