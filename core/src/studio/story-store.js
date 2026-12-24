import { randomUUID } from "node:crypto";
import { validateSeries, validateCharacter, validateRelationship, validateEpisode, SERIES_TEMPLATES } from "./story-schema.js";

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const dup = (e, what) => (e?.code === "23505" ? httpError(409, `${what} already exists`) : e);

export function createStoryStore({ db }) {
  let ready;
  const ensure = () => {
    if (!ready) {
      ready = (async () => {
        await db.query(`create table if not exists nova_series (
          id text primary key, workspace text not null default 'nova_media', slug text not null, title text not null, genre text not null, audience text not null default 'general',
          premise text not null default '', tone text not null default '', style_guide text not null default '', content_rating text not null default 'PG', status text not null default 'active',
          created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(workspace, slug))`);
        await db.query(`create table if not exists nova_characters (
          id text primary key, series_id text not null references nova_series(id) on delete cascade, name text not null, role text not null default '',
          appearance jsonb not null, personality jsonb not null default '{}'::jsonb, voice jsonb not null default '{}'::jsonb, backstory text not null default '', status text not null default 'active',
          created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(series_id, name))`);
        await db.query(`create table if not exists nova_character_relationships (
          id bigserial primary key, series_id text not null references nova_series(id) on delete cascade,
          a_id text not null references nova_characters(id) on delete cascade, b_id text not null references nova_characters(id) on delete cascade,
          kind text not null, description text not null default '', since_episode integer, created_at timestamptz not null default now(),
          check (a_id <> b_id), unique(a_id, b_id, kind))`);
        await db.query(`create table if not exists nova_episodes (
          id text primary key, series_id text not null references nova_series(id) on delete cascade, number integer not null, title text not null, logline text not null default '',
          status text not null default 'idea', outline jsonb, script jsonb, flags jsonb not null default '{}'::jsonb,
          created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(series_id, number))`);
        await db.query(`create table if not exists nova_story_events (
          id bigserial primary key, series_id text not null references nova_series(id) on delete cascade, episode_id text references nova_episodes(id) on delete set null,
          kind text not null, text text not null, characters jsonb not null default '[]'::jsonb, created_at timestamptz not null default now())`);
      })().catch((e) => { ready = null; throw e; });
    }
    return ready;
  };
  const series = (r) => r && ({ id: r.id, workspace: r.workspace, slug: r.slug, title: r.title, genre: r.genre, audience: r.audience, premise: r.premise, tone: r.tone, styleGuide: r.style_guide, contentRating: r.content_rating, status: r.status, createdAt: r.created_at });
  const character = (r) => r && ({ id: r.id, seriesId: r.series_id, name: r.name, role: r.role, appearance: r.appearance, personality: r.personality, voice: r.voice, backstory: r.backstory, status: r.status });
  const relationship = (r) => r && ({ id: r.id, seriesId: r.series_id, aId: r.a_id, bId: r.b_id, kind: r.kind, description: r.description, sinceEpisode: r.since_episode });
  const episode = (r) => r && ({ id: r.id, seriesId: r.series_id, number: r.number, title: r.title, logline: r.logline, status: r.status, outline: r.outline, script: r.script, flags: r.flags, createdAt: r.created_at });

  const api = {
    ensure,
    async createSeries(input, workspace = "nova_media") {
      await ensure();
      const v = validateSeries(input);
      try {
        const id = randomUUID();
        await db.query("insert into nova_series(id,workspace,slug,title,genre,audience,premise,tone,style_guide,content_rating) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id, workspace, v.slug, v.title, v.genre, v.audience, v.premise, v.tone, v.styleGuide, v.contentRating]);
        return api.getSeries(id);
      } catch (e) { throw dup(e, "A series with that title"); }
    },
    async listSeries(workspace = "nova_media") { await ensure(); return (await db.query("select * from nova_series where workspace=$1 and status<>'archived' order by created_at desc", [workspace])).rows.map(series); },
    async getSeries(id) { await ensure(); return series((await db.query("select * from nova_series where id=$1", [String(id)])).rows[0]); },
    async updateSeries(id, patch) {
      const cur = await api.getSeries(id); if (!cur) throw httpError(404, "Series not found");
      const v = validateSeries({ ...cur, ...patch, slug: cur.slug });
      await db.query("update nova_series set title=$2,genre=$3,audience=$4,premise=$5,tone=$6,style_guide=$7,updated_at=now() where id=$1", [String(id), v.title, v.genre, v.audience, v.premise, v.tone, v.styleGuide]);
      return api.getSeries(id);
    },
    async archiveSeries(id) { await ensure(); return (await db.query("update nova_series set status='archived', updated_at=now() where id=$1", [String(id)])).rowCount > 0; },

    async addCharacter(seriesId, input) {
      await ensure();
      if (!(await api.getSeries(seriesId))) throw httpError(404, "Series not found");
      const v = validateCharacter(input);
      try {
        const id = randomUUID();
        await db.query("insert into nova_characters(id,series_id,name,role,appearance,personality,voice,backstory) values($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8)", [id, String(seriesId), v.name, v.role, JSON.stringify(v.appearance), JSON.stringify(v.personality), JSON.stringify(v.voice), v.backstory]);
        return api.getCharacter(id);
      } catch (e) { throw dup(e, `A character named "${v.name}"`); }
    },
    async getCharacter(id) { await ensure(); return character((await db.query("select * from nova_characters where id=$1", [String(id)])).rows[0]); },
    async listCharacters(seriesId) { await ensure(); return (await db.query("select * from nova_characters where series_id=$1 and status<>'retired' order by created_at", [String(seriesId)])).rows.map(character); },
    async updateCharacter(id, patch) {
      const cur = await api.getCharacter(id); if (!cur) throw httpError(404, "Character not found");
      const v = validateCharacter({ ...cur, ...patch, appearance: { ...cur.appearance, ...(patch.appearance || {}) }, personality: { ...cur.personality, ...(patch.personality || {}) }, voice: { ...cur.voice, ...(patch.voice || {}) } });
      try { await db.query("update nova_characters set name=$2,role=$3,appearance=$4::jsonb,personality=$5::jsonb,voice=$6::jsonb,backstory=$7,updated_at=now() where id=$1", [String(id), v.name, v.role, JSON.stringify(v.appearance), JSON.stringify(v.personality), JSON.stringify(v.voice), v.backstory]); }
      catch (e) { throw dup(e, `A character named "${v.name}"`); }
      return api.getCharacter(id);
    },
    async retireCharacter(id) { await ensure(); return (await db.query("update nova_characters set status='retired', updated_at=now() where id=$1", [String(id)])).rowCount > 0; },

    async addRelationship(seriesId, input) {
      await ensure();
      const v = validateRelationship(input);
      const both = (await db.query("select id from nova_characters where series_id=$1 and id = any($2::text[])", [String(seriesId), [v.aId, v.bId]])).rowCount;
      if (both !== 2) throw httpError(400, "Both characters must belong to this series");
      try {
        const r = await db.query("insert into nova_character_relationships(series_id,a_id,b_id,kind,description,since_episode) values($1,$2,$3,$4,$5,$6) returning *", [String(seriesId), v.aId, v.bId, v.kind, v.description, v.sinceEpisode]);
        return relationship(r.rows[0]);
      } catch (e) { throw dup(e, "That relationship"); }
    },
    async listRelationships(seriesId) { await ensure(); return (await db.query("select * from nova_character_relationships where series_id=$1 order by id", [String(seriesId)])).rows.map(relationship); },
    async removeRelationship(id) { await ensure(); return (await db.query("delete from nova_character_relationships where id=$1", [Number(id)])).rowCount > 0; },

    async addEpisode(seriesId, input) {
      await ensure();
      if (!(await api.getSeries(seriesId))) throw httpError(404, "Series not found");
      const v = validateEpisode(input);
      try {
        const id = randomUUID();
        await db.query("insert into nova_episodes(id,series_id,number,title,logline,status,outline,script) values($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)", [id, String(seriesId), v.number, v.title, v.logline, v.status, input.outline ? JSON.stringify(input.outline) : null, input.script ? JSON.stringify(input.script) : null]);
        return api.getEpisode(id);
      } catch (e) { throw dup(e, `Episode ${v.number}`); }
    },
    async getEpisode(id) { await ensure(); return episode((await db.query("select * from nova_episodes where id=$1", [String(id)])).rows[0]); },
    async listEpisodes(seriesId) { await ensure(); return (await db.query("select * from nova_episodes where series_id=$1 order by number", [String(seriesId)])).rows.map(episode); },
    async nextEpisodeNumber(seriesId) { await ensure(); return Number((await db.query("select coalesce(max(number),0)+1 as n from nova_episodes where series_id=$1", [String(seriesId)])).rows[0].n); },
    async saveScript(id, { script, flags, status = "scripted" }) {
      await ensure();
      const r = await db.query("update nova_episodes set script=$2::jsonb, flags=$3::jsonb, status=$4, updated_at=now() where id=$1 returning id", [String(id), JSON.stringify(script), JSON.stringify(flags || {}), status]);
      if (!r.rowCount) throw httpError(404, "Episode not found");
      return api.getEpisode(id);
    },
    async setEpisodeStatus(id, status) { const cur = await api.getEpisode(id); if (!cur) throw httpError(404, "Episode not found"); validateEpisode({ ...cur, status }); await db.query("update nova_episodes set status=$2, updated_at=now() where id=$1", [String(id), status]); return api.getEpisode(id); },

    async addEvent(seriesId, { episodeId = null, kind, text, characters = [] }) {
      await ensure();
      if (!["fact", "relationship_change", "status_change", "cliffhanger"].includes(kind)) throw httpError(400, "Event kind must be fact, relationship_change, status_change or cliffhanger");
      if (!String(text || "").trim()) throw httpError(400, "Event text is required");
      await db.query("insert into nova_story_events(series_id,episode_id,kind,text,characters) values($1,$2,$3,$4,$5::jsonb)", [String(seriesId), episodeId, kind, String(text).slice(0, 400), JSON.stringify(characters)]);
    },
    async listEvents(seriesId, limit = 60) { await ensure(); return (await db.query("select id,episode_id,kind,text,characters,created_at from nova_story_events where series_id=$1 order by id desc limit $2", [String(seriesId), limit])).rows; },

    /** Bundle of everything the AI needs to write consistently. */
    async storyBible(seriesId) {
      const s = await api.getSeries(seriesId); if (!s) throw httpError(404, "Series not found");
      const [characters, relationships, episodes, events] = await Promise.all([api.listCharacters(seriesId), api.listRelationships(seriesId), api.listEpisodes(seriesId), api.listEvents(seriesId)]);
      return { series: s, characters, relationships, episodes, events };
    },
    async createFromTemplate(key, workspace = "nova_media") {
      const t = SERIES_TEMPLATES[key]; if (!t) throw httpError(400, `Unknown template. Use one of: ${Object.keys(SERIES_TEMPLATES).join(", ")}`);
      const s = await api.createSeries(t.series, workspace);
      const made = [];
      for (const c of t.characters) made.push(await api.addCharacter(s.id, c));
      for (const [a, b, kind, description] of t.relationships) await api.addRelationship(s.id, { aId: made[a].id, bId: made[b].id, kind, description });
      return { series: s, characters: made };
    },
  };
  return api;
}
