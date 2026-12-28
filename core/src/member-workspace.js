// Member-owned preferences. These settings are deliberately separate from the owner's global NOVA state.
export function createMemberWorkspace({ db }) {
  let ready;
  const ensure = () => (ready ||= db.query(`
    create table if not exists nova_member_preferences (
      user_id text primary key references nova_users(id) on delete cascade,
      auto_approve boolean not null default true,
      updated_at timestamptz not null default now()
    )
  `).catch((error) => { ready = null; throw error; }));

  async function get(userId) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    await ensure();
    const result = await db.query(
      "insert into nova_member_preferences(user_id) values($1) on conflict(user_id) do nothing",
      [userId]
    );
    const row = (await db.query(
      "select auto_approve, updated_at from nova_member_preferences where user_id=$1",
      [userId]
    )).rows[0];
    return { autoApprove: row.auto_approve, updatedAt: row.updated_at };
  }

  async function update(userId, input = {}) {
    if (!userId) throw Object.assign(new Error("Member authentication is required."), { statusCode: 401 });
    if (typeof input.autoApprove !== "boolean") {
      throw Object.assign(new Error("autoApprove must be true or false."), { statusCode: 400 });
    }
    await ensure();
    const row = (await db.query(
      `insert into nova_member_preferences(user_id, auto_approve)
       values($1,$2)
       on conflict(user_id) do update set auto_approve=excluded.auto_approve, updated_at=now()
       returning auto_approve, updated_at`,
      [userId, input.autoApprove]
    )).rows[0];
    return { autoApprove: row.auto_approve, updatedAt: row.updated_at };
  }

  return { get, update };
}
