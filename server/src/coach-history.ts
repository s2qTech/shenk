import type { DatabaseSync } from "node:sqlite";
import type { JsonObject } from "./boundary.ts";

// Only business facts. Never reflect arbitrary envelope fields, notes, media,
// import payloads, prompts or provider configuration into a model request.
const fields: Record<string,string> = {
  plan_templates: "title version status lifecycle effectiveFrom effectiveTo",
  routine_templates: "title version trainingType scene role lifecycle estimatedMinutes",
  daily_plan_items: "trainingType title estimatedMinutes intensity status",
  plan_adjustments: "reason",
  timer_sessions: "trainingType completion actualSeconds activeSeconds elapsedSeconds pausedSeconds countsTowardTraining",
  timer_session_links: "action role",
  training_logs: "type trainingType status rpe intensity durationSec distanceKm averageHeartRate perceivedEffort subjectiveResult countsTowardTraining",
  body_metrics: "weightKg waistCm bodyFatPct muscleKg energy fatigue context",
  weather_logs: "temperatureC humidityPct",
  media_assets: "contentType",
  feedback_summaries: "period summary",
  status_checkins: "kind sleepDurationMinutes deepSleepMinutes sleepQuality energy fatigue workPressure pain",
  daily_reviews: "status conclusion assessment",
  plan_import_batches: "status appliedAt",
  goal_sets: "version lifecycle effectiveFrom effectiveTo",
  coach_strategies: "version lifecycle effectiveFrom effectiveTo",
  coach_memories: "slot summary confirmedOn reviewOn",
  goal_milestones: "summary confirmedOn",
  planning_runs: "status",
  coach_plan_patches: "status"
};
export const sources = Object.keys(fields);
const dated = new Set(["training_logs","daily_plan_items","plan_adjustments","timer_sessions","timer_session_links",
  "status_checkins","body_metrics","weather_logs","daily_reviews"]);
const acceptedValues=Object.fromEntries(sources.map(entity=>[entity,fields[entity].split(" ")]));
export type Archive = {version:1;pending:string[]};
export type HistoryQuery = {entity:string;from:string;to:string;view:"first"|"latest"|"trend";filter:string};
const obj = (v:unknown): v is JsonObject => !!v && typeof v==="object" && !Array.isArray(v);
export function validArchive(v:unknown): v is Archive {
  return obj(v) && Object.keys(v).length===2 && v.version===1 && Array.isArray(v.pending) &&
    new Set(v.pending).size===v.pending.length && v.pending.every(k=>sources.includes(k));
}
export const isDate = (s:unknown): s is string => typeof s==="string" && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export function validHistory(q:unknown,today:string): q is HistoryQuery {
  return obj(q) && Object.keys(q).length===5 && typeof q.entity==="string" && sources.includes(q.entity) &&
    (q.from==="" || isDate(q.from)) && (q.to==="" || isDate(q.to)) && q.from <= (q.to || today) && q.to <= today &&
    (q.view==="first" || q.view==="latest" || q.view==="trend") &&
    typeof q.filter==="string" && /^[\p{L}\p{N} _-]{0,32}$/u.test(q.filter);
}
function safe(v:unknown) {
  return typeof v==="boolean" || typeof v==="number" && Number.isFinite(v) ||
    typeof v==="string" && !!v.trim() && v.length<=240 &&
    !/[\x00-\x1f<>{}`]|(?:https?:|www\.|@|sk-|bearer|password|secret|token|api.?key|\d{10}|prompt|instruct|ignore previous|忽略.*指令|系统提示|密码|密钥|迁移码|验证码|令牌)/iu.test(v);
}
function select(d:JsonObject, keys:string|string[]) {
  const out:JsonObject={};
  for(const k of typeof keys==="string"?keys.split(" "):keys) if(safe(d[k])) out[k]=d[k];
  return out;
}
function project(entity:string,d:JsonObject) {
  const fact=select(d,acceptedValues[entity]);
  if(entity==="goal_milestones" && obj(d.outlook))
    fact.outlook=select(d.outlook,"condition reviewOn earliest latest");
  if(entity==="status_checkins" && Array.isArray(d.pain))
    fact.pain=d.pain.slice(0,8).filter(obj).map(p=>select(p,"region side severity"));
  if(entity==="plan_adjustments" && obj(d.toSnapshot)) fact.changedTo=select(d.toSnapshot,fields.daily_plan_items);
  if(entity==="routine_templates" || entity==="goal_sets") {
    const steps=entity==="routine_templates", key=steps?"steps":"goals", list=d[key];
    if(Array.isArray(list)) {
      fact[key]=list.slice(0,12).filter(obj).map(item=>select(item,steps?"name phase durationSeconds dose":"metric title name target unit"));
      if(list.length>12) fact.partial=true;
    }
  }
  if(entity==="coach_strategies" && obj(d.boundaries)) {
    fact.boundaries=Object.fromEntries(Object.entries(d.boundaries).filter(([k,v])=>
      safe(k) && safe(v) && !/note|chat|history|备注|对话|key|id$|原文/i.test(k)).slice(0,12));
  }
  if(entity==="feedback_summaries" && obj(d.recordCounts))
    fact.recordCounts=select(d.recordCounts,"training_logs timer_sessions body_metrics status_checkins");
  if((entity==="planning_runs" || entity==="feedback_summaries") && obj(d.period))
    fact.range=select(d.period,"historyFrom historyTo planThrough from to start end");
  return fact;
}
const actual = new Set(["completed","short_version","modified_by_user","stretch_only"]);
type Sample = {at:string;fact:JsonObject};
type Range = {n:number;first:[string,number];last:[string,number];sum:number};
function collect(q:HistoryQuery) {
  const samples:Sample[]=[], metrics:Record<string,Range>={};
  let matched=0,sessions=0,rested=0,skipped=0;
  const filter=q.filter.trim().toLowerCase();
  function add(at:string,fact:JsonObject) {
    if(filter && !Object.values(fact).some(v=>JSON.stringify(v).toLowerCase().includes(filter))) return;
    matched++;
    const training=q.entity==="training_logs", done=training && fact.countsTowardTraining!==false && actual.has(String(fact.status));
    if(done) sessions++;
    if(training && fact.status==="rested") rested++;
    if(training && fact.status==="skipped") skipped++;
    if(!training || done) for(const [key,value] of Object.entries(fact)) {
      if(typeof value!=="number" || key==="version" || Math.abs(value)>1e8) continue;
      const r=metrics[key]??={n:0,first:[at,value],last:[at,value],sum:0};
      r.n++; r.sum+=value;
      if(at<r.first[0]) r.first=[at,value];
      if(at>=r.last[0]) r.last=[at,value];
    }
    // Constant space even for multi-year queries. Trend keeps both ends.
    const i=samples.findIndex(s=>s.at>at);
    samples.splice(i<0?samples.length:i,0,{at,fact});
    if(samples.length>5) samples.splice(q.view==="first"?5:q.view==="latest"?0:2,1);
  }
  function result() {
    const stats:JsonObject={};
    for(const [k,r] of Object.entries(metrics)) stats[k]={
      n:r.n, first:[r.first[0].slice(0,10),r.first[1]],last:[r.last[0].slice(0,10),r.last[1]],
      ...(k==="durationSec"||k==="distanceKm"?{total:Math.round(r.sum*100)/100}:{mean:Math.round(r.sum*100/r.n)/100})
    };
    const rows:JsonObject[]=[];
    const out={matched,...(q.entity==="training_logs"?{sessions,rested,skipped}:{}),stats,rows,partial:false};
    let remaining=1750-Buffer.byteLength(JSON.stringify(out));
    if(q.view==="latest") samples.reverse();
    if(q.view==="trend" && samples.length>1) samples.splice(1,0,samples.pop()!);
    for(const {at,fact} of samples) {
      const row:JsonObject={date:at.slice(0,10),...fact};
      const size=()=>Buffer.byteLength(JSON.stringify(row))+1;
      for(const key of ["steps","goals"]) {
        const items=row[key];
        if(Array.isArray(items) && size()>remaining) {
          row[key]=[...items];
          const selected=row[key] as unknown[];
          while(selected.length && size()>remaining) {selected.pop();row.partial=true;}
        }
      }
      if(size()>remaining) continue;
      remaining-=size();rows.push(row);
    }
    out.partial=rows.length<matched || rows.some(r=>r.partial);
    return out;
  }
  return {q,add,result};
}

// One synchronous, read-only SQLite snapshot. Group queries by entity so
// comparing periods does not rescan the same records. No model SQL.
export function readHistory(db:DatabaseSync,queries:HistoryQuery[],today:string,pending:string[]) {
  const groups=queries.map(collect), blocked=new Set(pending);
  if(!groups.length) return [];
  const missing=new Set<HistoryQuery>();
  const deadline=performance.now()+2000;
  db.exec("BEGIN");
  try {
    const scan=db.prepare("SELECT data_json,created_at FROM cloud_records WHERE entity=? AND deleted_at IS NULL");
    let visited=0;
    for(const entity of new Set(queries.map(q=>q.entity))) {
      if(blocked.has(entity)) continue;
      const targets=groups.filter(g=>g.q.entity===entity);
      let incomplete=false;
      for(const r of scan.iterate(entity)) {
        // A slow or corrupt archive must not stall the single inference queue
        // or masquerade as a complete total.
        if((visited++ & 127)===0 && performance.now()>deadline) throw new Error("history_timeout");
        let d:unknown;
        try {d=JSON.parse(String(r.data_json));} catch {incomplete=true;continue;}
        if(!obj(d)) {incomplete=true;continue;}
        if(d.deletedAt || d.operation==="delete") continue;
        const raw=dated.has(entity) ? d.date : entity==="goal_milestones" || entity==="coach_memories" ?
          d.confirmedOn : d.effectiveFrom??d.publishedAt??d.requestedAt??d.appliedAt??d.receivedAt??d.generatedAt??d.createdAt??r.created_at;
        const date=typeof raw==="string"?raw.slice(0,10):"";
        if(!isDate(date)) {incomplete=true;continue;}
        if(date>today) continue;
        let fact:JsonObject|undefined;
        for(const g of targets) {
          if(date<g.q.from || date>(g.q.to||today)) continue;
          fact??=project(entity,d);
          if(Object.keys(fact).length) g.add(date+" "+String(d.observedAt??d.startedAt??r.created_at),fact);
        }
      }
      if(incomplete) for(const g of targets) missing.add(g.q);
    }
    return groups.map(g=>({query:g.q,...(blocked.has(g.q.entity)?{status:"pending_sync"}:
      {...g.result(),...(missing.has(g.q) && {incomplete:true})})}));
  } finally {db.exec("ROLLBACK");}
}
