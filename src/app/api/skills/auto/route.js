// src/app/api/skills/auto/route.js — /api/skills is local-only in dashboardGuard.
import { getAutoSkillOptions, getAutoSkillSettings, saveAutoSkillSettings, selectAutoSkills } from "@/lib/autoSkills.js";
import { MAX_SKILLS, skillError } from "@/shared/utils/skillLibrary.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 100 * 1024;
const MAX_QUERY = 16_384;
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function readBody(request) {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json" || !request.body) throw skillError("type");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw skillError("size");
  let size = 0;
  const chunks = [];
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw skillError("size");
    chunks.push(chunk);
  }
  let value;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch { throw skillError("type"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw skillError("type");
  return value;
}

async function handle(request) {
  if (request.headers.get("x-vela-skill") !== "1") return json({ error: "forbidden" }, 403);
  try {
    if (request.method === "GET") {
      const [settings, options] = await Promise.all([getAutoSkillSettings(), getAutoSkillOptions()]);
      return json({ ...settings, options });
    }
    const body = await readBody(request);
    if (request.method === "POST") {
      const { text } = body;
      if (Object.keys(body).length !== 1 || typeof text !== "string" || !text.trim() || text.includes("\0")) {
        throw skillError("type");
      }
      if (text.length > MAX_QUERY) throw skillError("size");
      const matches = await selectAutoSkills(text);
      return json({ names: matches.map(skill => skill.name) });
    }
    const { enabled, skillIds } = body;
    if (Object.keys(body).length !== 2 || typeof enabled !== "boolean" || !Array.isArray(skillIds) ||
      skillIds.length > MAX_SKILLS || skillIds.some(id => typeof id !== "string" || id.length !== 36)) {
      throw skillError("type");
    }
    // The selector validates membership against the current Markdown library, not the client's list.
    return json(await saveAutoSkillSettings({ enabled, skillIds }));
  } catch (error) {
    if (error?.skillCode === "size") return json({ error: "size" }, 413);
    if (error?.skillCode === "type") return json({ error: "invalid" }, 400);
    return json({ error: "storage" }, 500);
  }
}

export { handle as GET, handle as PUT, handle as POST };
