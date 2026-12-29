import { sources } from "./coach-history.ts";
import { concepts, studyTypes } from "./coach-evidence.ts";
import type { JsonObject } from "./boundary.ts";
import type { Situation } from "./coach-situation.ts";

export const activities = ["easy_walk", "quality_walk", "strength", "indoor_cardio", "travel_strength", "recovery", "stretch", "warmup", "cooldown", "seat_recovery", "rest"];
export const reasons = ["request", "recovery", "continuity", "availability"];
export const slots = ["goal", "access", "rhythm", "preference", "milestone", "activity"];

// Only opt in for known first-party model families. Other endpoints keep
// the JSON-object contract. No schema, URL or capabilities come from a message.
export function supportsStrict(provider: unknown) {
  const p = provider as JsonObject;
  return p?.id === "openai_compatible" && p.baseUrl === "https://api.openai.com/v1" &&
    /^gpt-(?:5\.5|5\.6-sol|6(?:\.[12])?-sol|6(?:\.[23])?-astra)(?:-\d{4}-\d\d-\d\d)?$/.test(String(p.model));
}

const string = { type: "string" };
const integer = { type: "integer" };
// Profiles are negotiated by the client, never inferred from a model name.
export function fixedModel(profile: { astraHigh?: unknown; solHigh?: unknown; autoRoute?: unknown } | null | undefined) {
  if (profile?.astraHigh) return "gpt-6.3-astra";
  if (profile?.solHigh || profile?.autoRoute) return "gpt-6.2-sol";
}

const choices = (...values: string[]) => ({ type: "string", enum: values });
const list = (items: JsonObject) => ({ type: "array", items });
const oneOf = (...anyOf: JsonObject[]) => ({ anyOf });
const object = (properties: JsonObject) => ({ type: "object", additionalProperties: false, properties, required: Object.keys(properties) });

// Structured Outputs requires a root object, all fields required and no
// additional properties. The envelope is internal. No nullable patch fields.
export function replySchema(state: Situation, lead: boolean, lookup=false) {
  const names = state.allowed.map(m => m.title);
  const movements = list(choices(...names));
  const note = { slot: choices(...slots.filter(s=>state.conversational || s!=="activity")), summary: string };
  const outlook = state.followUp ? {outlook:oneOf({type:"null"},object({
    summary:string,condition:string,reviewOn:string,earliest:string,latest:string
  }))} : {};
  const advice = object({
    ...outlook,
    kind: choices("advice"), text: string,
    ...(names.length ? { movements } : {}),
    ...(state.noNote ? {} : { note: oneOf({type:"null"}, object(note), object({...note, reviewOn:string})) })
  });
  const answers: JsonObject[] = state.conversational ? [] : [advice, object({kind:choices("out_of_scope")})];
  if (lookup) answers.push(object({
    kind:choices("lookup"),
    history:{...list(object({entity:choices(...sources),from:string,to:string,view:choices("first","latest","trend"),filter:string})),maxItems:4},
    literature:{...list(object({terms:{...list(choices(...concepts)),minItems:1,maxItems:3},design:choices(...studyTypes),since:integer})),maxItems:2}
  }));
  const actions:JsonObject[] = state.conversational ? [] : answers;
  const common = { reason: choices(...reasons), ...(lead && !state.conversational && { lead: string }) };
  if (state.offerSchedule) {
    const rest = object({ date: string, trainingType: choices("rest"), minutes: integer, intensity: integer });
    const exercise = object({ date: string, trainingType: choices(...activities.filter(a=>a!=="rest")), minutes: integer, intensity: integer, movements });
    actions.push(object({kind: choices("schedule"), ...common, ...(state.conversational ? {} : outlook), days: {...list(names.length ? oneOf(rest, exercise) : rest), ...(state.conversational && {minItems:1,maxItems:14})}}));
  }
  if (!state.conversational && (state.mode === "choose" || state.mode === "initiative" && !state.offerRoutine)) answers.push(object({kind:choices("choose_routine")}));
  if (state.mode === "goals" || state.offerRoutine) {
    const rows = [object({source:integer})];
    if (state.mode === "goals") {
      const target = oneOf({type:"number"},string);
      rows.push(object({source:integer,target}),object({metric:string,target,unit:string}));
    } else {
      const retained = {source:integer}, timed = {...retained,seconds:integer};
      rows.push(object(timed));
      for (const row of [retained, timed, ...(names.length ? [{name:choices(...names),seconds:integer}] : [])]) {
        if ("name" in row) rows.push(object(row));
        rows.push(object({...row,reps:integer}),object({...row,reps:integer,sets:integer}));
      }
    }
    actions.push(object({kind: choices("proposal"),...common,items:list(oneOf(...rows)), omit:list(integer)}));
  }
  if (state.conversational) {
    const {kind, text, ...attachments}=advice.properties;
    answers.unshift(object({kind:choices("answer"),text,
      ...(actions.length && {action:oneOf({type:"null"},...actions)}), ...attachments}));
  }
  return { name: "shenk_coach", strict: true, schema:object({ reply:oneOf(...answers) }) };
}

export function outputRules(state: Situation, lead: boolean, strict: boolean) {
  const rules = [
    strict ? "只输出符合所给 JSON Schema 的对象，答复放在 reply 内。没有示范用空数组，没有要点用 null。"
      : '只返回一个 JSON 对象。通常用 {"kind":"advice","text":"直接对本人说的话"}，不用的字段省略，不加代码块。',
    'text 为 600 字内纯文本。缺决定性信息就在话里问，离题或越权仅返回 {"kind":"out_of_scope"}。',
    !state.noNote && '仅本轮新说或更正了可长期使用的事实时，advice 可附 note 如 {"slot":"rhythm","summary":"周六上午有空"}。slot 为 goal 生活目标（48字内）、milestone 单次进展，或 access 场地、rhythm 固定时间、preference 偏好（这三类可附复看日期 reviewOn，保留同类仍有效的信息）。最多90字，不抄原话，不记伤病或猜测。用户另行确认。',
    state.allowed.some(m=>m.id==="seated_breath") && "坐姿或 seat_recovery 只用目录中坐姿开头的动作。同名无坐姿前缀的示范是站姿。没有匹配示范就口述，不挂不符的动作。",
    state.allowed.length > 0 && !state.listen && "提到具体示范时在 advice 加 movements，1到6个不同的目录原名。只关联建议做的动作。",
    state.mode === "choose" && '需要改动作时只回 {"kind":"choose_routine"} 让用户先选方案。',
  ];
  if (state.mode === "initiative") rules.push(
    "用户只说情况也足够。你自己判断是听一听、给今天的做法、补问一件事，还是给一份可选草案。别让用户决定该不该排课。情绪倾诉、单纯问知识、过去的事及情况不足时用 advice，不硬塞调整。临时情况只处理相关那天。长期变动可预览一段安排，草案只改必要的部分，用户确认前不生效。",
    state.offerRoutine ? "只对选中的方案提调整，别改变目标或凭空删动作。" : "若要改特定训练方案的步骤，用 choose_routine 让本人选中方案。"
  );
  if (state.offerSchedule) rules.push(
    (state.mode === "initiative" ? "已有安排不再合适或给具体安排更有帮助时可提预览，" : "明确要求排课，") + '给 {"kind":"schedule","reason":"request","days":[{"date":"YYYY-MM-DD","trainingType":"strength","minutes":10,"intensity":2,"movements":["目录原名"]}]}。只列变动日期，今天起28天内、最多14天，避开 locked。训练强度1到5、1到180分钟。非休息日必须有 movements，rest 为0分钟强度1且禁用 movements。trainingType 仅 ' + activities.join("、") + "。"
  );
  if (state.mode === "goals" || state.offerRoutine) rules.push(
    '给 {"kind":"proposal","reason":"request","items":[{"source":1}],"omit":[]}。items 是完整顺序。每个原序号从1开始，必须在 source 或 omit 恰好出现一次。保留原项只写 source。不能全部清空。' + (state.mode==="initiative" ? "本人选中的训练若有不合适的动作，可在新版本中一对一替换，只将被替换项放进 omit，说清理由。" : "只把明确要求移除或替换的序号放到 omit。"),
    state.mode === "goals" ? '只调目标。改值用 {"source":1,"target":3}，新增用 {"metric":"每周步行","target":3,"unit":"次"}。'
      : '只调已选步骤，不改分类用途。改时长加 seconds，双侧为单侧。改次数加 reps 和可选的 sets，不动计时。新增用 {"name":"目录原名","seconds":30}。'
  );
  if (state.offerSchedule || state.offerRoutine || state.mode === "goals") rules.push(
    "reason 仅 " + reasons.join("、") + "。日期用 YYYY-MM-DD。超出范围或条件不明确则用 advice。" +
    (lead ? "草案加 lead，120字内用一句话点出你为什么这样安排，别复述清单。" : "")
  );
  return rules.filter(Boolean).join("\n");
}
