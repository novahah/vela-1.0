// Shared by the local gateway and the read-only stdio client. No migrations or writes here.
const { createHash } = require("node:crypto");

// SHA-256 of the six reviewed Vela Essentials files, UTF-8 with LF line endings.
// A filename or a matching frontmatter name is never sufficient for default consent.
const trusted = new Map([
  ["api-integration", "48d9a959c7cf4f300ed8dbdcb4a65627b5feb21b3dbe52173edca64edf8b1288"],
  ["build-release", "48afce5c8759c5ab6fe1d26dcf33a72a5879caeba816c70cccaa30471cb160cf"],
  ["code-review", "406ff8f05dd1e1d4dfd8bb0690e52dad79abbdb9df16019838fe8c751a7adf49"],
  ["performance-profiling", "41b32382cc700ab3a77bb21c2cd0eb9f65e449ba8e83e29b605b62d20450c6b7"],
  ["regression-testing", "6c75a8e21373e4bcc98e4273617a3f619bd2f18cffe455691e9c93ff6d65ef3f"],
  ["systematic-debugging", "cf2eb25d58131edb4e2c568b674dd9d7cba58ab4e60a5b177c0cd1c8c68e3b4f"],
]);
const validId = id => typeof id === "string" && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);

function validSettings(value) {
  return typeof value?.enabled === "boolean" && Array.isArray(value.skillIds) &&
    Object.keys(value).length === 2 && value.skillIds.length <= 100 &&
    value.skillIds.every(validId) && new Set(value.skillIds).size === value.skillIds.length;
}

function parse(value) {
  try { return JSON.parse(value); } catch { return null; }
}

function preferences(db) {
  const row = db.get("SELECT value FROM kv WHERE scope = ? AND key = ?", ["autoSkills", "settings"]);
  if (!row) return null; // Only a missing preference row enables the factory defaults.
  const saved = parse(row.value);
  return validSettings(saved) ? saved : { enabled: false, skillIds: [] };
}

// Extract one literal display field, including folded/indented text. Never evaluate YAML.
function description(text) {
  const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  const value = front?.match(/^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m)?.[1] || "";
  return value.replace(/^[>|][+-]?\s*/, "").trim().replace(/\s+/g, " ")
    .replace(/^(["'])(.*)\1$/, "$2").slice(0, 512);
}

function readMarkdown(db, id) {
  if (!validId(id)) return null;
  const row = db.get("SELECT value FROM kv WHERE scope = ? AND key = ?", ["skillLibrary", id]);
  const item = parse(row?.value);
  if (item?.kind !== "skill" || typeof item.filename !== "string" || !/\.(md|markdown)$/i.test(item.filename)) return null;
  const { name, text } = item;
  if (typeof name !== "string" || !name.trim() || name.length > 128 || /[\p{Cc}\\/]/u.test(name) ||
      typeof text !== "string" || !text.trim() || text.length > 65_536 || text.includes("\0")) return null;
  // Do not treat a JSON configuration renamed to .md as an instruction document.
  if (/^\s*[\[{]/.test(text) && parse(text.trim())) return null;
  return { id, name, text };
}

function isTrusted({ name, text }) {
  return trusted.has(name) && trusted.get(name) === createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
}

// Library IDs are immutable: replacing an upload assigns a new UUID. Refresh membership
// on every call, retaining only bounded metadata, never file contents or user preferences.
const metadata = new Map();
function markdownCatalog(db) {
  const ids = new Set(db.all("SELECT key FROM kv WHERE scope = ? ORDER BY key LIMIT 101", ["skillLibrary"]).map(row => row.key));
  if (ids.size > 100) return [];
  for (const id of metadata.keys()) if (!ids.has(id)) metadata.delete(id);
  const catalog = [];
  for (const id of ids) {
    if (!metadata.has(id)) {
      const item = readMarkdown(db, id);
      metadata.set(id, item && {
        id, name: item.name, description: description(item.text), chars: item.text.length, trusted: isTrusted(item),
      });
    }
    const entry = metadata.get(id);
    if (entry) catalog.push(entry);
  }
  return catalog;
}

function eligible(db, saved) {
  const catalog = markdownCatalog(db);
  if (!saved) return catalog.filter(entry => entry.trusted);
  const byId = new Map(catalog.map(entry => [entry.id, entry]));
  return saved.skillIds.map(id => byId.get(id)).filter(Boolean);
}

function getAutoSkillSettings(db) {
  const saved = preferences(db);
  return { enabled: saved?.enabled ?? true, skillIds: eligible(db, saved).map(entry => entry.id) };
}

function candidates(db) {
  const saved = preferences(db);
  return saved?.enabled === false ? [] : eligible(db, saved);
}

function listAutoSkills(db) {
  return candidates(db).map(({ id, name, description }) => ({ id, name, description }));
}

function readAutoSkill(db, id) {
  const saved = preferences(db);
  if (saved && (!saved.enabled || !saved.skillIds.includes(id))) return null;
  const item = readMarkdown(db, id);
  // Recheck the actual bytes about to leave storage, not just the cached metadata.
  return item && (saved || isTrusted(item)) ? item : null;
}

module.exports = { listAutoSkills, readAutoSkill, getAutoSkillSettings, validSettings, markdownCatalog, candidates };
