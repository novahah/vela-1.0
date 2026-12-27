// src/lib/autoSkills.js — local, deterministic matching over Markdown metadata only.
import { getAdapter } from "./db/driver.js";
import policy from "../../cli/src/cli/utils/autoSkillPolicy.js";
export { saveAutoSkillSettings } from "./db/repos/skillsRepo.js";

const MAX_QUERY = 16_384;
const MAX_CONTENT = 16_384;
const MAX_MATCHES = 2;

export async function getAutoSkillSettings() {
  return policy.getAutoSkillSettings(await getAdapter());
}

export async function getAutoSkillOptions() {
  return policy.markdownCatalog(await getAdapter()).map(({ id, name, chars }) => ({ id, name, chars }));
}

function normalize(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// Task phrases from the six descriptions plus their English equivalents. Keep broad
// terms such as "performance", "build" and "biên dịch" tied to software contexts.
const tasks = new Map([
  ["code review", [
    /\b(?:review (?:this |the |my |our |a |lai )?(?:code|changes?|diff|pr|pull request|patch|commit|source)|pull request|git diff)\b/,
    /\b(?:ra soat (?:lai )?(?:ma|code|thay doi|ban|diff|pr)|kiem tra (?:ma nguon|diff|pr)|danh gia (?:code|ma nguon|thay doi))\b/,
    /\b(?:so sanh (?:hai |2 )?(?:phien ban|ban code)|truoc khi (?:merge|gop))\b/,
  ]],
  ["systematic debugging", [
    /\b(?:debug(?:ger|ging)?|troubleshoot(?:ing)?|root cause|stack ?trace|traceback|typeerror|referenceerror|segfault|bug ?fix)\b/,
    /\b(?:app|application|program|service|process|server|client|browser|code|vela|ung dung|phan mem|bi|hay|keeps?) crash(?:es|ed|ing)?\b/,
    /\bcrash(?:es|ed|ing)? (?:on startup|during startup|when|while|after|khi|luc|lien tuc|ngau nhien|log|report|dump)\b/,
    /\b(?:fix (?:this |the |a )?(?:bug|error|issue|failure)|intermittent (?:bug|error|failure)|runtime error|uncaught exception|build (?:errors?|fails?|failed|failure))\b/,
    /\b(?:(?:sua|tim|khac phuc|bi) (?:loi(?! (?:chinh ta|ngu phap|danh may))|bug)|tim nguyen nhan|loi (?:khi|chay|luc|ngau nhien|runtime))\b/,
    /\b(?:ket qua sai|luc co luc khong|go loi|khoanh vung loi|khong chay duoc)\b/,
  ]],
  ["regression testing", [
    /\b(?:regression tests?|test (?:cases?|suite|coverage)|(?:unit|integration|end to end|e2e|automated|smoke) tests?)\b/,
    /\b(?:write|add|create|run|generate|viet|them|chay) (?:a |the |some |cac |them |bo |ca )?(?:regression |unit |integration )?tests?\b/,
    /\b(?:kiem thu|test hoi quy|ngan loi quay lai|sua hanh vi|them tinh nang)\b/,
  ]],
  ["performance profiling", [
    /\b(?:profil(?:e the app|ing|er)|benchmark(?:ing)?|bottlenecks?|latency|memory leaks?|(?:high|excessive) (?:cpu|ram|memory)|(?:cpu|ram|memory) usage)\b/,
    /\b(?:(?:app|server|query|page|code|web|api|measure|improve|optimize|profile) (?:the )?performance|performance (?:issues?|optimization|analysis|problems?|regression))\b/,
    /\b(?:app|application|server|query|page|code|website|api|ung dung) (?:is |runs |too |very |bi |chay |qua |rat )*(?:slow|slowly|laggy|cham|giat|lag)\b/,
    /\b(?:hieu (?:nang|suat)|toi uu (?:hoa )?(?:toc do|bo nho|cpu|ram)|(?:ngon|ton|an) (?:nhieu )?(?:cpu|ram|bo nho)|do tre)\b/,
  ]],
  ["api integration", [
    /\b(?:apis?|restful|rest endpoint|http (?:client|endpoint|request|response)|webhooks?|sse|streaming (?:responses?|events?|data))\b/,
    /\b(?:response (?:stream|format|schema)|request (?:body|payload|schema)|luong (?:phan hoi|du lieu)|dong bo dinh dang du lieu)\b/,
  ]],
  ["build release", [
    /\b(?:deploy(?:ment|ing|ed)?|(?:npm|pnpm|yarn) (?:run )?build|(?:production|release|new) build|release (?:version|build|package|candidate)|build (?:errors?|fails?|failed|failure))\b/,
    /\b(?:prepare|publish|ship|cut|create|package) (?:a |the |new )*release\b/,
    /\b(?:compile|rebuild|build) (?:the |this |a |my )?(?:project|app|code|package|binary|release|production|vela|ban|du an|lai|va|and)\b/,
    /\b(?:bien dich|dong goi|phat hanh|trien khai) (?:lai |cho )?(?:ban|phien ban|app|ung dung|du an|ma nguon|code|vela|len|production|va)\b/,
    /\b(?:gop (?:hai|2) ban|build|bien dich|dong goi|phat hanh)$/,
  ]],
]);

const common = new Set(("the and for when with this from use using skill user asks help please need write create make about in on as of it is be to do we an at or if by " +
  "dung khi can cho voi cac mot cua nhung nguoi hay toi giup lam viet yeu cau thuc hien ho tro va la co de ve tu da se duoc nay ban ai").split(" "));

function score(entry, query, words) {
  const name = normalize(entry.name);
  if (name && ` ${query} `.includes(` ${name} `)) return 100;
  const task = tasks.get(name);
  if (task) return task.some(pattern => pattern.test(query)) ? 50 : 0;

  // A single incidental word in a custom description is not enough for disclosure.
  const terms = new Set(`${name} ${normalize(entry.description)}`.split(" "));
  let hits = 0;
  for (const word of terms) if (word.length >= 2 && !common.has(word) && words.has(word)) hits++;
  return hits >= 2 ? Math.min(40, hits * 10) : 0;
}

export async function selectAutoSkills(text) {
  if (typeof text !== "string") return [];
  const query = normalize(text.length <= MAX_QUERY ? text : `${text.slice(0, MAX_QUERY / 2)} ${text.slice(-MAX_QUERY / 2)}`);
  if (!query) return [];
  const words = new Set(query.split(" "));
  const db = await getAdapter();
  const ranked = policy.candidates(db)
    .filter(entry => entry.chars <= MAX_CONTENT)
    .map(entry => ({ ...entry, score: score(entry, query, words) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  const selected = [];
  let remaining = MAX_CONTENT;
  for (const entry of ranked) {
    if (entry.chars > remaining) continue;
    const item = policy.readAutoSkill(db, entry.id);
    if (!item || item.text.length > remaining) continue;
    selected.push(item);
    remaining -= item.text.length;
    if (selected.length === MAX_MATCHES) break;
  }
  return selected;
}
