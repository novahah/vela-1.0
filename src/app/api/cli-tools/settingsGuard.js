import fs from "fs/promises";
import { NextResponse } from "next/server";

const isTable = value => Object.prototype.toString.call(value) === "[object Object]";
export const validSections = (...values) => values.every(value => value === undefined || isTable(value));
export const validStrings = (...values) => values.every(value => value === undefined || typeof value === "string");

// Only a missing file can start a new configuration. Never use the dashboard's
// tolerant status reads as the basis for rewriting a user's settings.
export async function readForUpdate(file, validate, parse = JSON.parse) {
  let content;
  try {
    content = await fs.readFile(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  // A lossy UTF-8 read can turn invalid bytes inside strings into valid, changed settings.
  const text = typeof content === "string" ? content : new TextDecoder("utf-8", { fatal: true }).decode(content);
  const config = parse(text);
  if (!isTable(config) || !validate(config)) throw new Error("Invalid CLI settings");
  return config;
}

// Parse errors can include excerpts of configuration files. Don't log or return them.
export function invalidConfig() {
  return NextResponse.json({ error: "Không thể đọc cấu hình hiện tại. Không ghi đè tệp." }, { status: 400 });
}

// Dashboard placeholders are not credentials. In particular, switching between
// local endpoints that do not require authentication must keep working.
export function explicitCliKey(value) {
  const selected = value?.trim() || "";
  return ["sk_vela", "sk_9router"].includes(selected) ? "" : selected;
}

export function destinationConflict() {
  return NextResponse.json({ error: "Địa chỉ API đã thay đổi. Hãy chọn khóa khác hoặc kiểm tra cấu hình cũ trước khi lưu." }, { status: 409 });
}
