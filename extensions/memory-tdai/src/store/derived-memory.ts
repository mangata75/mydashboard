/**
 * L2/L3 are read-through projections. A committed L1 change is visible on the
 * next read without rebuilding a persona, flushing a process cache or calling an LLM.
 */
import { createRequire } from "node:module";
import path from "node:path";
import type { Candidate, Scope } from "../recall-policy.js";

type DB = {
  exec(sql:string): unknown;
  prepare(sql:string): { run(...args:unknown[]): unknown; all(...args:unknown[]): unknown[]; get(...args:unknown[]): unknown };
};
type Fact = {
  record_id:string; session_key:string; scene_name:string; content:string;
  version:number; updated_time:string; type:string;
};

export function installDerived(db: DB) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tdai_retired_v52 (
      record_id TEXT PRIMARY KEY, replacement_id TEXT NOT NULL,
      session_key TEXT NOT NULL, replaced_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tdai_scope_topic_v52
      ON l1_records(session_key,topic_id,version);
    CREATE INDEX IF NOT EXISTS tdai_scope_type_v52
      ON l1_records(session_key,type,status,updated_time DESC);
    CREATE VIEW IF NOT EXISTS tdai_current_v52 AS
      SELECT r.* FROM l1_records r
      WHERE length(trim(r.session_key))>0 AND length(trim(r.content))>0
        AND NOT EXISTS (SELECT 1 FROM tdai_retired_v52 x WHERE x.record_id=r.record_id)
        AND CASE WHEN json_valid(r.metadata_json) THEN
          coalesce(json_extract(r.metadata_json,'$.polluted'),0)=0 ELSE 1 END;
    CREATE VIEW IF NOT EXISTS tdai_l2_v52 AS
      SELECT session_key,scene_name,record_id,topic_id,version,updated_time,type,content,status
      FROM tdai_current_v52 WHERE status IN ('stable','consensus')
        AND type IN ('instruction','episodic') AND length(trim(scene_name))>0;
    CREATE VIEW IF NOT EXISTS tdai_l3_v52 AS
      SELECT session_key,scene_name,record_id,topic_id,version,updated_time,type,content,status
      FROM tdai_current_v52 WHERE status='stable'
        AND (type='persona' OR (type='instruction' AND
          (instr(content,'偏好') OR instr(content,'习惯') OR instr(content,'默认使用'))));
  `);
}

// Only unambiguous replacements may retire another fact. Sharing a subject
// with unrelated facts is not sufficient. Called inside the L1 transaction.
export function retireTargets(db: DB, record: {id:string;sessionKey:string;topic_id?:number|null;
  version?:number;updatedAt:string}, targets:string[], expected:number|null) {
  const ids = new Set(targets);
  if (!ids.size && expected && record.topic_id && record.version === expected+1) {
    const matches = db.prepare(`SELECT record_id FROM tdai_current_v52
      WHERE session_key=? AND topic_id=? AND version=? AND record_id<>? LIMIT 2`)
      .all(record.sessionKey,record.topic_id,expected,record.id) as {record_id:string}[];
    if (matches.length === 1) ids.add(matches[0].record_id);
  }
  const mark = db.prepare(`INSERT OR IGNORE INTO tdai_retired_v52
    SELECT record_id,?,session_key,? FROM l1_records
    WHERE record_id=? AND session_key=? AND record_id<>? AND length(session_key)>0`);
  for (const id of ids) mark.run(record.id,record.updatedAt,id,record.sessionKey,record.id);
}

const localRequire = createRequire(import.meta.url);
const readerKey = Symbol.for("tdai.derived.reader.v52");
function reader(dir: string): DB {
  const file = process.env.TDAI_VECTORS_DB || path.join(dir,"vectors.db");
  const existing = Reflect.get(globalThis,readerKey);
  if (existing?.file === file) return existing.db;
  const Sqlite = localRequire("better-sqlite3");
  const db = new Sqlite(file,{readonly:true,fileMustExist:true,timeout:15});
  db.exec("PRAGMA query_only=ON");
  Reflect.set(globalThis,readerKey,{db,file});
  return db;
}

const parts = (text:string) => Array.from(new Set(
  text.toLowerCase().match(/[a-z0-9_]{2,}|[\u4e00-\u9fff]{2}/g) ?? []
)).filter(x=>!["什么","怎么","如何","之前","上次","帮我","现在","一下","这个","可以","使用","我的"].includes(x)).slice(0,24);

export function currentContext(dir:string,scope:Scope,text:string,rows:Candidate[]) {
  const db = reader(dir);
  const words = parts(text);
  const rank = (line:string) => words.reduce((n,w)=>n+Number(line.toLowerCase().includes(w)),0);
  const seen = new Set(rows.map(r=>r.content.replace(/\s/g,"")));
  const current = rows.filter(r=>r.source==="l1_vec" || r.source==="fts5_l1");
  const ids = current.map(r=>r.record_id).filter(Boolean);
  const matched = new Set<string>();
  const wantsPreferences = /偏好|习惯|按我|我的要求|我喜欢|以前的格式|平时的/.test(text);
  db.exec("BEGIN");
  try {
    if (ids.length) {
      const hits = db.prepare("SELECT scene_name FROM tdai_l2_v52 WHERE session_key=? AND record_id IN ("+
        ids.map(()=>"?").join(",")+")").all(scope.session,...ids) as {scene_name:string}[];
      for (const hit of hits) matched.add(hit.scene_name);
    }
    const collect = (layer:"l2"|"l3") => {
      const profile=layer==="l3";
      const facts=db.prepare("SELECT record_id,scene_name,content,version,updated_time FROM tdai_"+layer+
        "_v52 WHERE session_key=? ORDER BY updated_time DESC,record_id LIMIT "+(profile?80:160))
        .all(scope.session) as Fact[];
      const chosen:string[]=[];
      const scenes=new Set<string>();
      const ranked=facts.map(r=>{
        const direct=rank(r.content)+(profile?0:rank(r.scene_name)*2);
        return {r, score:direct && matched.has(r.scene_name) ? direct+3 : direct};
      }).sort((a,b)=>b.score-a.score);
      for (const {r,score} of ranked) {
        const body=r.content.trim().replace(/\s+/g," ");
        const fingerprint=body.replace(/\s/g,"");
        if (!score && !(profile && wantsPreferences && /偏好|习惯|称呼|语言|风格/.test(body))) continue;
        if (seen.has(fingerprint) || (!profile && scenes.has(r.scene_name))) continue;
        const value=profile ? body : "【"+r.scene_name.replace(/\s+/g," ")+"】"+body;
        if (Buffer.byteLength(value)>(profile?430:495)) continue;
        seen.add(fingerprint);
        scenes.add(r.scene_name);
        chosen.push(value);
        if (chosen.length===(wantsPreferences && profile ? 3 : 1)) break;
      }
      return chosen.join("\n");
    };
    // One consistent snapshot for both layers, including concurrent agent writes.
    const persona=scope.profile ? collect("l3") : "";
    const scene=collect("l2");
    return {persona,scene};
  } finally { db.exec("ROLLBACK"); }
}

