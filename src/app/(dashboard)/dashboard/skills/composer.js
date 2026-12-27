import { parseSkill, skillError } from "@/shared/utils/skillLibrary.js";
import { library, loadItem } from "./library";

export const DRAFT_LIMIT = 16_384;
const instructions = `Bạn soạn skill cho Vela. Trả về duy nhất một tài liệu Markdown tiếng Việt hoàn chỉnh theo mẫu sau, không bọc trong khối mã:
---
name: ten-skill-ngan
description: Khi nào dùng skill, gồm các từ khóa cụ thể người dùng thường nhập.
---
# Tiêu đề
Các bước thực hiện, điều kiện cần hỏi lại, định dạng đầu ra và ví dụ ngắn.
Tên và mô tả mỗi mục một dòng, mô tả tối đa 512 ký tự. Toàn văn dưới 12.000 ký tự.
Chỉ viết hướng dẫn, không thực hiện tác vụ, không tạo cấu hình MCP, không chứa bí mật. Khi sửa, giữ các phần không liên quan của bản nháp.`;

// Read only literal metadata. The Markdown body is never interpreted or rendered as HTML.
export function reviewDraft(text) {
  if (typeof text !== "string" || text.length > DRAFT_LIMIT || text.includes("\0")) throw skillError("draft");
  const parts = text.match(/^---\r?\nname:[ \t]*([^\r\n]+)\r?\ndescription:[ \t]*([^\r\n]+)\r?\n---\r?\n([\s\S]+)$/);
  if (!parts || !parts[3].trim()) throw skillError("draft");
  const name = parts[1].trim().replace(/^(["'])(.*)\1$/, "$2");
  const description = parts[2].trim().replace(/^(["'])(.*)\1$/, "$2");
  if (!name || !description.trim() || description.length > 512 || !/[\p{L}\p{N}]/u.test(name)) throw skillError("draft");
  const item = parseSkill({ filename: "SKILL.md", text });
  if (item.name !== name) throw skillError("draft");
  return item;
}

export async function requestDraft({ model, prompt, draft, previous, signal, apiKey = "" }) {
  const messages = [{ role: "system", content: instructions }];
  if (draft) messages.push({ role: "user", content: previous }, { role: "assistant", content: draft });
  messages.push({ role: "user", content: prompt.trim() });
  const response = await fetch("/v1/chat/completions", {
    method: "POST", mode: "same-origin", redirect: "error", signal,
    headers: { "Content-Type": "application/json", Accept: "application/json",
      ...(apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}) },
    body: JSON.stringify({ model, messages, stream: false }),
  });
  if (response.status === 401 || response.status === 403) throw skillError("access");
  if (!response.ok) throw skillError("model");
  const data = await response.json();
  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== "string" || choice.finish_reason === "length" || choice.message.tool_calls?.length) throw skillError("draft");
  const text = content.trim().replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
  return reviewDraft(text).text;
}

export async function saveDraft(text, enable) {
  const item = reviewDraft(text);
  await library("", { method: "POST", body: JSON.stringify({ files: [{ filename: item.filename, text }] }) });
  if (!enable) return "saved";
  try {
    // Upload returns no ID. Verify the exact reviewed bytes before consenting to an immutable ID.
    const { options, skillIds } = await library("/auto");
    const target = options.find(entry => entry.name === item.name);
    if (!target || (await loadItem(target.id)).text !== text) return "partial";
    const next = { enabled: true, skillIds: [...new Set([...skillIds, target.id])] };
    const saved = await library("/auto", { method: "PUT", body: JSON.stringify(next) });
    return saved.enabled && saved.skillIds.includes(target.id) ? "enabled" : "partial";
  } catch {
    // The file has already been saved. Do not retry the upload after an uncertain settings write.
    return "partial";
  }
}
