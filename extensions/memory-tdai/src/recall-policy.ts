/** One boundary for automatic recall and explicit memory tools. */
import fs from "node:fs";
import path from "node:path";

export interface Scope {
  session: string;
  mode: "session" | "hybrid" | "global";
  allowed: string[];
  profile: boolean;
}
export interface Candidate {
  record_id?: string;
  content: string;
  session_key?: string;
  timestamp?: number;
  source: string;
  type: string;
}
type Provider = (text: string, scope: Scope) => Promise<Candidate[]>;
export const providerSlot = Symbol.for("tdai.candidates.v5");

function read(file: string) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")) ?? {}; }
  catch { return {}; }
}

export function scopeFor(key?: string, home = process.env.OPENCLAW_HOME || "/root/.openclaw"): Scope {
  const session = key && !/[\\/\x00-\x1f]/.test(key) && key !== ".." && key !== "." ? key : "";
  const state = session ? read(path.join(home, "sessions", session, "mode_state.json")) : {};
  const mode = ["hybrid", "global"].includes(state.memoryScope) ? state.memoryScope : "session";
  // No implicit sharing between channels or projects. The grant file is operator-owned.
  const grants = read(path.join(home, "memory-tdai", "recall-grants.json"));
  const allowed = session ? [session] : [];
  if (session && mode !== "session" && Array.isArray(grants.groups)) {
    for (const group of grants.groups) {
      if (!Array.isArray(group) || !group.includes(session)) continue;
      for (const k of group) {
        if (typeof k === "string" && k && !allowed.includes(k) && allowed.length < 32) allowed.push(k);
      }
    }
  }
  const profile = !!session && (/^agent:[^:]+:main$/.test(session) ||
    (Array.isArray(grants.profiles) && grants.profiles.includes(session)));
  return { session, mode, allowed, profile };
}

export function isSmallTalk(text: string) {
  return /^(你好|谢谢|好的?|嗯+|哦+|哈哈+|收到|ok|hi|hello|thanks)[!！。,.，~\s]*$/i.test(text.trim());
}

export async function candidates(text: string, scope: Scope, maxWait = 450): Promise<Candidate[]> {
  const provider = Reflect.get(globalThis, providerSlot) as Provider | undefined;
  if (!provider || !scope.session) return [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([provider(text, scope), new Promise<Candidate[]>(resolve => {
      timer = setTimeout(() => resolve([]), maxWait);
    })]);
  } catch { return []; }
  finally { clearTimeout(timer); }
}

// Never emit a sentence cut in the middle. Restrict both code points and UTF-8 bytes.
// Bytes bound input size without a tokenizer or a model call.
export function compose(text: string, scope: Scope, rows: Candidate[], persona = "", scene = "") {
  if (!scope.session || isSmallTalk(text)) return "";
  const deep = /之前|上次|回忆|历史|曾经|昨天|当时|复盘|记得/.test(text);
  const maxBytes = deep ? 4500 : 2700;
  const start = "<relevant-memories>\n历史参考，当前明确指令优先；讨论内容不代表已确认事实。";
  const end = "\n</relevant-memories>";
  const seen = new Set<string>();
  let out = start;
  function add(label: string, value: string, bytes: number) {
    let used = 0;
    const lines = value.split(/\r?\n/).map(s => s.trim()).filter(s => s && !/^#|^[-|:\s]+$/.test(s));
    for (const line of lines) {
      const clean = line.replace(/^[-*]\s*/, "").replace(/</g,"＜").replace(/>/g,"＞");
      const id = clean.toLowerCase().replace(/\s+/g, "");
      if (!id || seen.has(id) || clean.endsWith("…")) continue;
      const part = "\n[" + label + "] " + clean;
      const size = Buffer.byteLength(part);
      if (size + used > bytes || Buffer.byteLength(out + part + end) > maxBytes) continue;
      out += part;
      used += size;
      seen.add(id);
    }
  }
  if (scope.profile) add("L3 偏好", persona, 480);
  add("L2 场景", scene, 540);
  const evidence = rows.filter(row => row.session_key && scope.allowed.includes(row.session_key));
  for (const row of evidence) {
    if (!Number.isFinite(row.timestamp) || !(Number(row.timestamp) > 0)) continue;
    const date = new Date(row.timestamp!);
    if (!Number.isFinite(date.getTime())) continue;
    const label = row.source === "time_window" || row.source === "fts5_l0" ? "L0" : row.type === "qa" ? "QA" : "L1";
    const localDate = [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
    add(label + " " + localDate,
      row.content.replace(/\s+/g," "), deep ? 1350 : 840);
  }
  return out === start ? "" : out + end;
}
