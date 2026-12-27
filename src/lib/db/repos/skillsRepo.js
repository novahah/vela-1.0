// src/lib/db/repos/skillsRepo.js — local library in the existing Vela SQLite store.
import { randomUUID } from "node:crypto";
import { getAdapter } from "../driver.js";
import { MAX_SKILLS, parseSkill, skillError } from "@/shared/utils/skillLibrary.js";
import policy from "../../../../cli/src/cli/utils/autoSkillPolicy.js";

// Keep Auto Skill consent local, outside exported settings and profile data.
export async function saveAutoSkillSettings(settings) {
  if (!policy.validSettings(settings)) throw skillError("type");
  const next = { enabled: settings.enabled, skillIds: [...settings.skillIds] };
  const db = await getAdapter();
  return db.transaction(() => {
    const available = new Set(policy.markdownCatalog(db).map(item => item.id));
    if (next.skillIds.some(id => !available.has(id))) throw skillError("type");
    db.run("INSERT OR REPLACE INTO kv(scope, key, value) VALUES(?, ?, ?)", ["autoSkills", "settings", JSON.stringify(next)]);
    return next;
  });
}

const scope = "skillLibrary";
const rows = db => db.all("SELECT key, value FROM kv WHERE scope = ?", [scope])
  .map(row => ({ id: row.key, ...JSON.parse(row.value) }))
  .sort((a, b) => b.createdAt - a.createdAt);

export async function listSkills() {
  return rows(await getAdapter());
}

export async function addSkills(files) {
  if (!Array.isArray(files) || !files.length || files.length > 20) throw skillError("count");
  const parsed = files.map(file => parseSkill(file ?? {}));
  const db = await getAdapter();
  db.transaction(() => {
    const existing = rows(db);
    if (existing.length + parsed.length > MAX_SKILLS) throw skillError("full");
    const names = new Set(["skill:agent-browser", "mcp:agent-browser"]);
    for (const { kind, name } of [...existing, ...parsed]) {
      const key = `${kind}:${name.normalize("NFC").toLowerCase()}`;
      if (names.has(key)) throw skillError("duplicate");
      names.add(key);
    }
    for (const item of parsed) {
      db.run("INSERT INTO kv(scope, key, value) VALUES(?, ?, ?)", [scope, randomUUID(), JSON.stringify({ ...item, createdAt: Date.now() })]);
    }
  });
}

export async function removeSkill(id) {
  if (typeof id !== "string" || !/^[\da-f-]{36}$/i.test(id)) throw skillError("missing");
  const db = await getAdapter();
  const result = db.run("DELETE FROM kv WHERE scope = ? AND key = ?", [scope, id]);
  if (!result.changes) throw skillError("missing");
}
