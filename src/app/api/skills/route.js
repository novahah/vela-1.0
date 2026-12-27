// src/app/api/skills/route.js — Next.js / local authenticated dashboard.
import { addSkills, listSkills, removeSkill } from "@/lib/db/repos/skillsRepo.js";
import { skillError } from "@/shared/utils/skillLibrary.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BYTES = 1024 * 1024;
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function readFiles(request) {
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body) throw skillError("type");
  if (Number(request.headers.get("content-length")) > MAX_BYTES) throw skillError("size");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw skillError("size");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)))?.files;
  } catch { throw skillError("encoding"); }
}

async function handle(request) {
  try {
    const { method } = request;
    if (request.headers.get("x-vela-skill") !== "1") return json({ error: "forbidden" }, 403);
    if (method === "POST") await addSkills(await readFiles(request));
    if (method === "DELETE") await removeSkill(new URL(request.url).searchParams.get("id"));
    if (method !== "GET") return json({ ok: true }, method === "POST" ? 201 : 200);
    const id = new URL(request.url).searchParams.get("id");
    const items = await listSkills();
    if (id) {
      const item = items.find(entry => entry.id === id);
      return item ? json({ item }) : json({ error: "missing" }, 404);
    }
    return json({ items: items.map(({ id, kind, name, filename, createdAt }) => ({ id, kind, name, filename, createdAt })) });
  } catch (error) {
    const code = error.skillCode;
    if (!code) return json({ error: "storage" }, 500);
    const status = { size: 413, duplicate: 409, missing: 404 }[code] || 400;
    return json({ error: code }, status);
  }
}

export { handle as GET, handle as POST, handle as DELETE };
