// dashboard/skills/library.js — browser-side library operations and translated errors.
import { BROWSER_SKILL, MAX_SKILL_CHARS, parseSkill, skillError } from "@/shared/utils/skillLibrary.js";

export async function library(path = "", options = {}) {
  const response = await fetch(`/api/skills${path}`, {
    cache: "no-store", ...options, headers: { "X-Vela-Skill": "1", "Content-Type": "application/json" },
  });
  if (response.status === 401 || response.status === 403) throw skillError("forbidden");
  const data = await response.json();
  if (!response.ok) throw skillError(data.error);
  return data;
}

export async function loadItem(id) {
  if (id === BROWSER_SKILL.id) return BROWSER_SKILL;
  return (await library(`?id=${encodeURIComponent(id)}`)).item;
}

export async function upload(files, enable = false) {
  if (!files.length || files.length > 20) throw skillError("count");
  if (files.some(file => file.size > MAX_SKILL_CHARS * 4)) throw skillError("length");
  if (files.reduce((size, file) => size + file.size, 0) > 1048576) throw skillError("size");
  const batch = await Promise.all(files.map(async file => {
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
    catch { throw skillError("encoding"); }
    const entry = { filename: file.name, text };
    return parseSkill(entry);
  }));
  return saveSkills(batch, enable);
}

// Saving a file is not consent. Only activate explicitly selected, reviewed Markdown.
export async function saveSkills(items, enable) {
  const files = items.map(({ filename, text }) => ({ filename, text }));
  await library("", { method: "POST", body: JSON.stringify({ files }) });
  const markdown = items.filter(item => item.kind === "skill");
  if (!enable || !markdown.length) return "saved";
  try {
    const { options, skillIds } = await library("/auto");
    const additions = [];
    for (const item of markdown) {
      const target = options.find(entry => entry.name === item.name);
      if (!target || target.chars > 16_384 || (await loadItem(target.id)).text !== item.text) return "partial";
      additions.push(target.id);
    }
    const next = { enabled: true, skillIds: [...new Set([...skillIds, ...additions])] };
    const saved = await library("/auto", { method: "PUT", body: JSON.stringify(next) });
    return saved.enabled && additions.every(id => saved.skillIds.includes(id)) ? "enabled" : "partial";
  } catch {
    // Upload succeeded; do not silently re-upload after an uncertain settings write.
    return "partial";
  }
}

export function errorMessage(error, t) {
  return ({
    count: t("Choose 1–20 files.", "Chọn từ 1 đến 20 tệp."),
    size: t("Upload at most 1 MiB per batch, including formatting.", "Mỗi lần tải lên tối đa 1 MiB, gồm cả định dạng."),
    type: t("Choose a Markdown skill or a JSON MCP configuration.", "Chọn skill Markdown hoặc cấu hình MCP dạng JSON."),
    full: t("The library holds up to 100 files.", "Thư viện lưu tối đa 100 tệp."),
    encoding: t("Choose UTF-8 text files.", "Chọn tệp văn bản UTF-8."),
    empty: t("Empty and binary files are not supported.", "Không hỗ trợ tệp trống hoặc tệp nhị phân."),
    length: t("Limit each file or rule set to 65,536 characters.", "Mỗi tệp hoặc bộ quy tắc có tối đa 65.536 ký tự."),
    secrets: t("Use variable references such as ${API_KEY} in env and headers, not credentials.", "Dùng biến như ${API_KEY} trong env và headers, không nhập khóa trực tiếp."),
    mcp: t("Invalid MCP configuration. Provide mcpServers or a server with command or url.", "Cấu hình MCP không hợp lệ. Cần mcpServers hoặc một máy chủ có command hoặc url."),
    duplicate: t("This name is already in use. Rename the skill or tool. No files were added.", "Trùng tên. Hãy đổi tên skill hoặc công cụ. Chưa thêm tệp nào."),
    missing: t("Item not found. Refresh the library.", "Không tìm thấy mục này. Hãy tải lại thư viện."),
    forbidden: t("Sign in on the machine running Vela.", "Hãy đăng nhập trên máy đang chạy Vela."),
    browser: t("Could not run the test. Check agent-browser and Chromium.", "Không chạy được kiểm tra. Hãy kiểm tra agent-browser và Chromium."),
  })[error.skillCode] || t("Could not access the library. Try again.", "Không truy cập được thư viện. Hãy thử lại.");
}
