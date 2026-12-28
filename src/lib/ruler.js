export function emptyRuler() {
  return { enabled: false, text: "" };
}

export function parseRuler(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      typeof value.enabled !== "boolean" || typeof value.text !== "string" ||
      Object.keys(value).some(key => !["enabled", "text"].includes(key))) {
    return { error: "Cấu hình Ruler không hợp lệ." };
  }
  if (value.text.length > 65536 || value.text.includes("\0")) {
    return { error: "Ruler chỉ nhận văn bản tối đa 65.536 ký tự, không chứa ký tự NUL." };
  }
  if (value.enabled && !value.text.trim()) return { error: "Nhập quy tắc trước khi bật Ruler." };
  return { config: { enabled: value.enabled, text: value.text } };
}
