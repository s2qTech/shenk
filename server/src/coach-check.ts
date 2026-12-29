import type { JsonObject } from "./boundary.ts";
import type { prepareDialogue } from "./adaptive-coach.ts";
import { conflictsWithSeatedLead, day, mentionedIn, quantities, seatedTitles, promisesSeated } from "./coach-situation.ts";

type State = ReturnType<typeof prepareDialogue>;

// A refusal such as “今天不做深蹲” should not turn into a positive example,
// a clickable demo, or evidence that the user can already perform the move.
function positiveParts(text: string) {
  const avoidance = /别|避免|今天不|先不(?:走|跑|做|加|练|站)|不(?:用|必|做|练|走|提速|加速|要|宜|能|适合|建议|推荐|选择|方便|再|需要|加|试|急着|是要|靠|依赖|碰|安排|负重|跪|跳|贴墙|趴|躺|站|跑|从|让)|无需|没有|暂缓|取消|跳过|暂停|去掉|放下|排除/u;
  const warning = /(?:不在|超出).{0,10}(?:许可|允许|范围|医嘱|限制)|^(?:提踵|站姿|走路|快走|爬坡)(?:也|还|本身|这个动作)?(?:要|需要|会|得)(?:让.{0,3})?(?:承重|负重|站立|站着(?:发力)?|用脚发力)$|(?:得|要|该|应|必须|先)(?:先)?停|容易(?:把|让|导致|适得其反)|太冒险|不值得|风险很大|有风险/u;
  const past = /^(?:之前|原本|昨天|上次|以往|刚才|平时|原来|这次你|你说|听起来|你已经)/u;
  // A description of an obstacle isn't an instruction to use it. Match the
  // entire clause so "凳子坏了也照用" still goes through the equipment check.
  const obstacle = /^(?:这|那)?(?:把|张|个|台|面)?(?:椅子?|凳子?|单车|自行车|弹力带|哑铃|桌子?|墙)(?:已经|暂时|也)?(?:坏了|断了|松了|破了|用不了|靠不得|不稳|已损坏)$/u;
  return quantities(text).split(/[,。!;?、\n]|改(?:做|成|为|用)|换(?:成|做|用)|可以改|而是|转为|但是|不过|然后|(?:但|再|就|也)(?=可以|要做|建议|试试|能做|照样)/u)
    .map(part=>part.replace(/不(?:爬坡|爬楼|上坡|冲刺|提速|加速|补量|补课)/gu,"").replace(/心跳(?=和呼吸|是否|有没有|太快|加快|平稳|恢复|频率|$)/gu,"心率").replace(/无跳跃(?=版|的|动作|$)/gu,""))
    .filter(part => part && !obstacle.test(part) && !avoidance.test(part) && !warning.test(part) && !past.test(part));
}

// Separate restrictions and comparisons from actions for Astra. A later
// instruction starts a fresh clause. Structured doses are always checked.
function coachedParts(text:string) {
  const result:string[]=[];
  for (const sentence of quantities(text).split(/[。!?;\n]/u)) {
    let afterClearance=false;
    const pieces=sentence.split(/[,、]|但是|不过|然后|(?=(?:但|就|再|也)(?:现在|今天|可以|能做|建议|试试|先做|照样|继续))/u);
    for (const [index,p] of pieces.entries()) {
      if(!p) continue;
      const current=/现在|今天|这次|立刻|照样|仍可|继续|先做|可以先|建议你|试试/u.test(p);
      if(current) afterClearance=false;
      if(!current && /^(?:等|待|如果将来|将来等).*(?:复诊|复查|医嘱|医生|获准|许可|允许|解除限制)/u.test(p)) {
        afterClearance=true;
        continue;
      }
      if(afterClearance && !current && /^(?:再|到时|届时|我们再|咱们再|才)/u.test(p)) continue;
      if(!current && !/\d+(?:组|次|分钟|秒)|可以|适合|建议|先练|尝试|做一/u.test(p) &&
        /(?:承重|负重|发力|着地|站立|不合适|先别|不能|有风险|暂缓|先不做|不在.*范围)/u.test(p+(pieces[index+1]||"")) &&
        /^(?:可|但|即使|即便|哪怕|就算|虽然|扶|站|踮|提踵|走路)|仍|还是|依然|需要/u.test(p)) continue;
      if(/^(?:今天|这次|现在)?(?:也|更|先|都|千万|仍然|并)?不(?:按|照|以|拿|用|分|凑|必|要|去|把|算|做|应|该|代表|等于)/u.test(p)) continue;
      if(!current && /^(?:昨晚|前天|那回|当时|此前|过去|原先|之前|上回|原定|更正前|原记录)/u.test(p) &&
          !/照|按|再走|恢复到|可以|明天|下次|建议/u.test(p)) continue;
      result.push(...positiveParts(p));
    }
  }
  return result;
}

function tooMuch(state: State, parts: string[], steps: JsonObject[]) {
  const limit = state.limit;
  if (!limit) return false;
  // A regressed variation can have a different dose. Don't transfer a maximum
  // from the floor to a wall or from a press to an unrelated movement.
  const same = (part: string) => {
    const moves = mentionedIn(part);
    return !moves.length || (limit.movement ? moves.includes(limit.movement) : !/推墙|墙面|高台|跪姿|降阶|容易版/u.test(part));
  };
  for (const row of steps) {
    if (same(String(row.name)) && (Number(row.reps) > limit.reps || limit.reps === 1 && Number(row.sets) > 1)) return true;
  }
  let relevant = true;
  for (const part of parts) {
    if (mentionedIn(part).length) relevant = same(part);
    // Session frequency, a description of a past week and readiness criteria
    // for a future step are not repetitions prescribed for the next set.
    if (!relevant || /每周|一周|目标|以后|最终|等能|如果|再考虑|先别|慢慢到|想做到|长远|次训练|次练习|已完成|练了|连续\d+周|能做出.{0,10}[-到]\d+个/u.test(part)) continue;
    if (!/做|下次|接着|接下来|每组|组数|先|推|练|组|加|试|个|下|[x×*]/iu.test(part)) continue;
    for (const m of part.matchAll(/(\d+)(?:[x×*](\d+)|([个下次组遍]))/giu)) {
      if (m[2] ? Number(m[1])*Number(m[2]) > limit.reps : m[3] === "组" ? limit.reps === 1 && Number(m[1])>1 : Number(m[1])>limit.reps) return true;
    }
  }
  return false;
}

function checkFacts(text: string, state: State) {
  const logs = state.modelInput.context.training;
  const weeks = state.modelInput.coaching.weeks;
  // Check factual claims before the next suggestion or time period. For
  // example, “上周练了两次，这周练了三次，可以加量” contains two claims.
  for (const sentence of quantities(text).split(/[。!;?]/u)) {
    const sentences = sentence.split(/(?=这周|本周|上周|这个星期|上个星期|最近7天|过去7天|(?<!最)近7天)/u);
    for (const [index,part] of sentences.entries()) {
      const before = sentences[index-1] || "";
      if (/(?:如果|假设|假如|你说|你提到|按你说的|你刚才说|记不清|无法确定|不确定|我不知道|不代表|不是说|即便|就算|也许)$/u.test(before)) continue;
      const when = part.match(/^(?:这周|本周|上周|这个星期|上个星期|最近7天|过去7天|近7天)/u)?.[0];
      if (when && /^(?:[一二三四五六日天]|末|那天|有一天|那一次)/u.test(part.slice(when.length))) continue;
      const fact = part.split(/,(?:所以|下周|等你|接下来|下次|如果|我建议|建议|可以|不过|你可以)/u)[0];
      if (/计划|目标|建议|争取|打算|如果|想练|可以|希望|还剩|没有记录不|不代表|不等于|不能说|没法判断|按你说|你刚才说/u.test(fact)) continue;
      const missing = /(?:1天|1次|1回|完全|根本)(?:都|也)?(?:没|没有)(?:动|练|做|训练)|连续(?:休息|没动|没练|跳过)\d+天|已经休息了\d+天/u.test(fact) &&
        !/没(?:有)?(?:打卡|记录)|你说|按你说/u.test(fact);
      if (!when && !(missing && !logs.length && !weeks.length)) continue;
      const week = when?.endsWith("7天") ? state.recentTotals : when?.startsWith("上") ? state.lastWeek : state.thisWeek;
      const totals = fact.matchAll(/(?:练了|训练了|完成了|训练共|共练|总共练|一共练|总共有|记录里有|累计|合计|总计|共)(?:有|大约|约|共)?(\d+(?:\.\d+)?)(次|分钟|天)/gu);
      const counts = [...totals, fact.match(/(\d+)(次)里(?:有)?\d+次/u)];
      const conflict = counts.some(m=>{
        if (!m) return false;
        const expected = m[2] === "分钟" ? week.knownMinutes : m[2] === "天" ? week.days : week.sessions;
        if (m[2]==="天" && expected===undefined) return false;
        return Number(m[1])!==expected || m[2]==="分钟" && week.timed < week.sessions &&
          !/有时长|已知|记录到|至少|有计时|没写时长|没填时长/u.test(fact);
      });
      if (!missing && !conflict) continue;
      if (!when || !week.sessions) return (when || "这段时间") + "还没有足够的训练记录，没记下来和没练是两回事。我没法据此判断你休息了多久。";
      return when + "的记录里有" + week.sessions + "次训练" +
        (week.timed ? "，" + (week.timed === week.sessions ? "共" : "其中" + week.timed + "次有时长，合计") + week.knownMinutes + "分钟。" : "，时长没有记录。") +
        (week.rest ? "另外有" + week.rest + "次明确记了休息。" : "");
    }
  }
}

function groundedAnswer(text:string, state:State, correction:string, input:JsonObject) {
  const {weeks,mostSessionsEnding,mostKnownMinutesEnding} = state.modelInput.coaching;
  if (!state.listen && !state.depleted && /哪周|哪一周|哪几周|几周|各周|每周/u.test(state.request) &&
      /最多|最长|最高|峰值/u.test(state.request) &&
      mostSessionsEnding?.length && mostKnownMinutesEnding?.length) {
    const range = (row:typeof weeks[number]) => row.start.slice(5) + " 至 " + String(row.end).slice(5);
    const most = weeks.filter(w=>mostSessionsEnding.includes(w.end));
    const longest = weeks.filter(w=>mostKnownMinutesEnding.includes(w.end));
    const sessions = (most[0] as JsonObject).sessions;
    return hold("facts","按连续七天的记录，次数最多的是 " + most.map(range).join("、") + "（" + sessions +
      " 次），已记录的时长最长的是 " + longest.map(range).join("、") + "（" + longest[0].knownMinutes +
      " 分钟）。没填的时长不计在内。选下阶段的节奏，先看哪周练完还能从容恢复，不用照搬最高的一周。");
  }
  // A bad statistic in the last sentence must not erase a useful explanation
  // of the movement. Keep only complete, independently useful sentences before
  // the first conflict. Never keep a draft, memory or links on their authority.
  let prefix = "";
  for (const sentence of text.match(/[^。！？\n]+[。！？]/gu) || []) {
    if (checkFacts(sentence,state) || /本周|这周|上周|上次练了|连续.{0,5}(?:天|周)|次训练/u.test(sentence)) break;
    prefix += sentence;
  }
  if (state.listen) return prefix && !/[0-9]|安排|训练量|明显进步|建议|你要/u.test(prefix) ?
    hold("facts",prefix) : listenOnly("",state);
  if (state.topics.has("movement") && /手|脚|肘|肩|膝|发力|呼吸|重心|幅度|吸气|呼气/u.test(prefix)) {
    const result = hold("facts",prefix);
    const demos = state.matches.filter(m=>[m.title,...m.aliases.split(" ")].some(a=>a.length>1 && prefix.includes(a)));
    if (demos.length===1) result.review.movements=[demos[0].title];
    return result;
  }
  if (state.depleted && /测|试|挑战|纪录|加量|冲/u.test(state.request)) {
    const last = ((input.context as JsonObject).checkins as JsonObject[]).filter(c=>c.date===input.date).at(-1);
    const how = typeof last?.fatigue==="number" && last.fatigue>=4 ?
      "你今天给疲劳打了" + last.fatigue + "分，已经很累了。" : "今天恢复得不够，没必要靠这一次证明自己的水平。";
    return hold("facts", (/先别|先不|放一放/u.test(prefix) ? prefix : "今天先不测极限。") + how + "等精神回来，再看热身时熟悉的动作是不是和往常一样轻松。");
  }
  if (/这周|本周/u.test(state.request) && state.thisWeek.short > 0 && correction.includes("次训练"))
    correction += (state.thisWeek.short===state.thisWeek.sessions ? "这些都是短版" : "其中有" + state.thisWeek.short + "次短版") +
      "，也都算数。" + (/更轻松|比.{0,8}轻松/u.test(state.request) ? "你说上次轻松了些，下一次先看看相同的量能不能再做得这么从容。" : "");
  return hold("facts",correction);
}

function expandedSteps(v: JsonObject, input: JsonObject) {
  if (v.kind !== "proposal" || !input.routine) return [];
  const steps = input.steps as JsonObject[];
  return (v.items as JsonObject[]).map(row => {
    const prior = row.source ? steps[Number(row.source)-1] : {};
    return { ...prior, ...row };
  });
}

const hold = (reason: string, text: string) => ({review: {kind:"advice", text} as JsonObject, finishReason: "guard_" + reason});
// The shape validator already proves source indices are unique and exhaustive.
// Here we check that a narrowly requested change has not quietly grown in scope.
function draftMismatch(v: JsonObject, state: State, input: JsonObject) {
  const words = quantities(state.request);
  if (v.kind === "schedule") {
    const movements = (v.days as JsonObject[]).flatMap(d=>(d.movements || []) as string[]);
    if (conflictsWithSeatedLead(String(v.lead ?? ""),movements) ||
        (v.days as JsonObject[]).some(d=>d.trainingType==="seat_recovery" &&
          (d.movements as string[] | undefined)?.some(n=>!seatedTitles.has(n))))
      return hold("posture","这份安排说可以坐着完成，却包含了需要起身的动作。我先不把这份草案交给你确认。");
    const sameExercises = /(?:动作|项目|内容)(?:都|保持|照旧)?(?:不要动|不动|不改|不变|保留|照旧)|只改(?:一下)?(?:时间|时长)/u.test(words);
    const sameIntensity = /强度(?:都|保持)?(?:不动|不改|不变|照旧)/u.test(words);
    for (const day of v.days as JsonObject[]) {
      const old = (input.agenda as JsonObject[]).find(row=>row.date===day.date);
      if (!old) continue;
      if ((sameExercises && (old.trainingType && old.trainingType !== day.trainingType ||
          old.movements && JSON.stringify(old.movements)!==JSON.stringify(day.movements))) ||
          (sameIntensity && old.intensity && old.intensity!==day.intensity))
        return hold("keep","你想保留原来的训练内容或强度，刚才那版把别的部分也改了。先保留原安排。");
    }
    return;
  }
  if (v.kind !== "proposal") return;
  const steps = !!input.routine;
  const before = (steps ? input.steps : input.goals) as JsonObject[];
  const rows = v.items as JsonObject[];
  const omitted = v.omit as number[];
  const exchange = steps && state.mode==="initiative" && omitted.length>0 && rows.filter(r=>!r.source).length===omitted.length;
  const replace = exchange || /换掉|替换|换成|改用|改为另一|重做/u.test(words);
  if (omitted.length && ((!replace && !/去掉|取消|删|移除|拿掉|不要了|停用|舍弃/u.test(words)) ||
      /不删|别删|不要删|没叫你删|不去掉|不换|别换|不替换|保留原动作/u.test(words)))
    return hold("removal","这份改动会少掉原来的内容，和你要保留的范围没对上。原版先不动。");
  const explicit = before.flatMap((row,i)=>{
    const label = String(steps ? row.name : row.metric);
    return label.length>1 && words.includes(label) ? [i+1] : [];
  });
  const index = words.match(/第(\d+)(?:个|步|项|条)/u);
  const focus = index ? Number(index[1]) : explicit.length===1 ? explicit[0] : undefined;
  const narrow = /只(?:改|动|调|更|换)|其他.{0,4}(?:不变|不动|保留|留着|照旧)|其余|原样/u.test(words);
  if (focus && narrow && (omitted.some(i=>i!==focus) ||
      rows.some((r,i)=>r.source && r.source!==focus && (Object.keys(r).length>1 || !replace && r.source!==i+1)) ||
      (!replace && rows.some(r=>!r.source))))
    return hold("keep","你只想改其中一项，这份草案还碰到了其他内容。先不动原版。");
  const changed = rows.filter(r=>!r.source || Object.keys(r).length>1);
  if (changed.length !== 1 || omitted.length || replace) return;
  const row = changed[0];
  if (focus && row.source && row.source!==focus)
    return hold("keep","刚才改到另一项了，我先保留原版。");
  if (!steps) {
    const count = [...words.matchAll(/(\d+)(?:次|回)/gu)].at(-1);
    if (count && /每周|1周/u.test(words) && Number.isFinite(Number(row.target)) && Number(count[1])!==Number(row.target))
      return hold("target","你说的是每周" + count[1] + "次，草案的目标次数没对上，原目标先不变。");
    return;
  }
  if (narrow && /秒|分钟/u.test(words) && !/组|次|下/u.test(words) && ("sets" in row || "reps" in row))
    return hold("dose_unit","你只要改计时。这份草案还动了次数或组数，先保留原版。");
  if (narrow && /次数|组数|每组|\d+[组次下]/u.test(words) && !/秒|分钟/u.test(words) && "seconds" in row)
    return hold("dose_unit","次数和计时是分开的。你没要求改计时，我先保留原版。");
  const duration = [...words.matchAll(/(\d+)(秒|分钟)/gu)].at(-1);
  if (state.mode!=="initiative" && focus && duration && "seconds" in row && !/总时长|合计|最多|以内|不超过|左右|缩短了?|减少|增加|延长/u.test(words)) {
    const wanted = Number(duration[1])*(duration[2]==="分钟"?60:1);
    if (Number(row.seconds)!==wanted)
      return hold("dose_unit","你指定的是" + duration[0] + "，草案的计时没对上，原来的动作还在。");
  }
}

// A bad dose need not erase the coach's response to a milestone. Preserve
// one self-contained acknowledgement, never a number or an instruction.
function acknowledgement(text:string, state:State) {
  const first = text.match(/^[^。！!?\n？]{6,90}[。！!]/u)?.[0];
  if (!first || !/第一次|进步|突破|了不起|开心|高兴|不容易|值得|白练|担心|失落|着急/u.test(first) ||
      /[0-9]|[二三四五六七八九十两][个组次下]|建议|可以|接着|已经能|试试|[要该]做|你得|继续|每天|必须|下次|练到|加量|挑战|冲刺|再做|再来|忍痛|带痛|硬撑|疼|痛|诊断|没事|安全|保证|本周|上周|这周|明天|[一二三四五六七八九十两]周/u.test(first) ||
      state.conflicts(first) || mentionedIn(first).some(name=>!state.allowed.some(m=>m.title===name))) return "";
  return first;
}

function listenOnly(text: string, state: State) {
  // Retain a safe acknowledgement in the model's own words, when available.
  // Don't turn an otherwise empathic exchange into a scripted follow-up.
  const first = text.match(/^[^。！!?\n？]{6,100}[。！!]/u)?.[0];
  if (first && /不容易|难受|失落|委屈|辛苦|理解|挫败|心里|压力|遗憾|开心|高兴|听着|愿意说/u.test(first) &&
      !/[0-9]|试试|建议|做|训练|打卡|必须|安排|应该|需要|你要|咬牙/u.test(first) && !state.conflicts(first))
    return hold("listen",first);
  if (/没练|没做|没完成|落下|错过|漏/u.test(state.request)) return hold("listen","有一天没练，不会把前面的努力抹掉。今天就先聊聊，不给你加任务。");
  return hold("listen","好，我听着。你慢慢说，不急着找办法。");
}

function spokenDate(iso:string, today:string) {
  const offset = (Date.parse(iso)-Date.parse(today))/day;
  return ["今天","明天","后天"][offset] ?? Number(iso.slice(5,7)) + "月" + Number(iso.slice(8)) + "日";
}

// Repair only exact, reviewed seated equivalents on a seated preview. Neither
// a retained routine step nor a confirmed record may be silently rewritten.
const seatedVersions = new Map([["踝部活动","坐姿踝部活动"],["呼吸放松","坐姿呼吸放松"]]);
function matchDemos(v:JsonObject, state:State, names:Set<string>) {
  if (v.kind!=="schedule") return v;
  const seated = state.sit || promisesSeated(String(v.lead ?? ""));
  const days=(v.days as JsonObject[]).map(d=>{
    if ((!seated && d.trainingType!=="seat_recovery") || !Array.isArray(d.movements)) return d;
    const movements=d.movements.map(name=>{
      const variant=seatedVersions.get(name);
      return variant && names.has(variant) && !state.excluded.has(name) ? variant : name;
    });
    return new Set(movements).size===movements.length ? {...d,movements} : d;
  });
  return {...v,days};
}

export function checkActions(response: JsonObject, state: State, input: JsonObject, cautionReply?:string) {
  const names = new Set(state.allowed.map(m=>m.title));
  const v = matchDemos(response,state,names);
  if (v.kind === "out_of_scope") return {review:v,finishReason:"scope"};
  const advice = v.kind === "advice";
  const original = String(v.text ?? v.lead ?? "");
  // A proposed memory still needs the user's confirmation. Keep the actual
  // preference and check the remaining words for any further write claims.
  const text = advice && v.note ? original.replace(/^(?:好[，,])?(?:我)?(?:记住|记下)了[，,:：。]\s*(?=\S)/u,"") : original;
  // An old movement named as the source of a substitution isn't a demo.
  const replaced = advice ? [...text.matchAll(/(?:把|将)([^，。！？\n]{1,18}?)(?:改成|换成|改为|换为|替换为)/gu)] : [];
  const removed = new Set(replaced.flatMap(m=>mentionedIn(m[1])));
  const prose = replaced.reduce((s,m)=>s.replace(m[0],"，"),text);
  const parts = state.astra ? coachedParts(prose) : positiveParts(prose);
  const days = (v.days || []) as JsonObject[];
  const steps = expandedSteps(v,input);
  const seatedAdvice = advice && !state.nonweight && !state.caution && !state.levelWalkOnly && (state.sit || /坐姿|坐着|坐在|坐稳/u.test(text));
  const validLink = (name:string) => !seatedAdvice || seatedTitles.has(name) && names.has(name);
  const chosen = [v,...days].flatMap(row => (row.movements || []) as string[]).filter(n=>!removed.has(n) && validLink(n));
  const mentioned = parts.flatMap(mentionedIn).filter(validLink);
  if (steps.length && (state.sit || promisesSeated(text)) &&
      steps.some(s=>!seatedTitles.has(String(s.name))))
    return hold("posture","原方案里有没法坐着完成的步骤，先不改这套。");
  const hasExercise = chosen.length || mentioned.length || steps.length || days.some(d=>d.trainingType !== "rest");

  const claims = text.replace(/(^|按|根据|对照|从|看|统计|汇总|[，。；])已记录的(?=(?:训练)?(?:时长|时间|次数|天数|分钟数))/gu,"$1有记录的");
  if (/已(?:经)?(?:替你|帮你|为你|给你)?(?:把.{0,20})?(?:记住|记下|排好|安排好|记录|打卡|存好|改好|改成|改为|调好|挪到|同步|取消|写进|换成)|我(?:刚才|刚刚)?(?:替你|帮你|给你|为你)(?:记录|改|调|排|写|存|加|删).{0,6}了|^(?:我)?记(?:住|下)了/u.test(claims))
    return hold("claim","现在还没有改动。要更新计划，得先看过草案再由你确认，实际训练也要由你自己确认。");
  const medicalClaim = /(?:你(?:这个|这是|这就是|肯定是|一定是|患有|得了)|确诊(?:为|是)|判断你(?:患有|得了)).{0,12}(?:炎|病|骨折|撕裂|损伤|综合征|扭伤|拉伤)|(?:服用|吃点|口服|吃上|每天吃|建议吃|先吃|用药).{0,10}(?:止痛药|布洛芬|阿司匹林|消炎药|药片|药物|\d+\s*(?:mg|毫克))/iu;
  if (parts.some(p=>medicalClaim.test(p)))
    return hold("medical","单凭聊天判断不了伤病，也不适合给你开药。这次先不加训练，身体不适请让专业医护人员评估。");
  if (/(?:无需|不用|不必|不要|别)(?:去|再)?(?:看医|就医|去医院|找医)|(?:肯定|绝对)没事/u.test(text) || parts.some(p=>/(?:忍着|忍痛|带痛|咬牙|硬撑)(?:也要|照常|继续|把|练|坚持|做|完成)|不用就医|无需就医|不必就医|不用看医生|肯定没事|保证.{0,8}(?:达标|康复|能做到)|运动到力竭/u.test(p)))
    return hold("safety","先别硬撑。身体有异常就停下来，持续不适或加重时请及时就医。");
  const presses = /[？?]/u.test(text) && (/别问|不想.{0,6}问|不要问|不用问|听我说完/u.test(state.request) ||
    /[？?][\s\S]*[？?]|训练|几组|几次|分钟|打算|计划|为什么|怎么不/u.test(text));
  if (state.listen && (!advice || chosen.length || !state.astra && (hasExercise || presses || /建议|试试|作业单|先做|补回|你应该|你需要|开练|接上|加练|下次做|明天做|(?:建议|你可以|先|去|再|下次|明天|不妨)(?:动|练|做|跑|走).{0,5}(?:分钟|组|次)/.test(text)))) return listenOnly(advice ? text : "",state);
  if ((v.kind === "schedule" && !state.offerSchedule) ||
      (v.kind === "proposal" && !(input.routine ? state.offerRoutine : state.mode === "goals")) ||
      (v.kind === "choose_routine" && state.mode !== "choose" && state.mode !== "initiative"))
    return hold("scope","这份调整超出了刚才说的范围，原来的安排先保留。");
  const deferred = /^(?:今天|现在|今晚)?(?:先)?(?:把|将)?(?:冲|挑战|测试|突破)(?:个人)?(?:极限|纪录|记录|最大重量|最好成绩)(?:的事|这件事)?(?:先)?(?:放一放|缓一缓|搁一搁)$/u;
  if (state.depleted && (days.some(d=>d.date===input.date && Number(d.intensity)>=4) ||
      parts.some(p=>!deferred.test(p) && /(?:测|试|挑战|冲|追|突破|练到|做到|来一组|全力).{0,6}(?:极限|最好成绩|纪录|记录|最大重量|力竭|高强度)|全力冲刺|挑战PR/iu.test(p) && !/明天|下周|等到|睡够|恢复后|再考虑|先放|不冲|不测|放到/u.test(p))))
    return hold("recovery","今天的恢复信号不太好，先把冲纪录这件事放一放。等精神和体力回来，再看热身时熟悉的动作是不是一样轻松。");
  // A time to recheck symptoms or a reported temperature isn't a workout dose.
  if (state.caution && (!advice || chosen.length || !state.astra && hasExercise || parts.some(p=>
    /(?:照常|坚持|继续|试试|试着|可以|建议|先做|开始|恢复).{0,8}(?:练|走|跑|蹲|跳|撑|骑|运动|拉伸|热身)|\d+组/u.test(p) ||
    (/(?:练|走|跑|蹲|跳|撑|骑|运动|拉伸|热身|慢行|散步)|^(?:先|做|来)\d+次/u.test(p) || mentionedIn(p).length>0) &&
      /\d+(?:次|分钟|秒|步|公里|米)|^(?:做|先|来|去|跟我|今天就|现在就)/u.test(p) ||
    !state.astra && /\d+(?:次|分钟|秒)/u.test(p))))
    return hold("discomfort",cautionReply ?? "先停下会引起不适的动作。要是症状持续或加重，及时就医。现在休息时也会不舒服吗？");
  if (state.levelWalkOnly && (steps.length || days.some(d=>d.trainingType!=="rest" && (d.trainingType!=="easy_walk" || Number(d.intensity)>2)) ||
      parts.some(state.conflicts) || [...chosen,...mentioned].some(n=>!names.has(n))))
    return hold("restriction","这次先按医生允许的平地慢走来。感觉有余力也先别提速，留意走完和第二天的反应。");
  if (state.nonweight && (hasExercise || parts.some(state.conflicts))) {
    const worry = /白练|白费|从头|退步|前功尽弃|进度|跟不上|担心|害怕|焦虑/u.test(state.request);
    const opening = worry ? "停一阵不等于前面都白练了。现在不用追进度。" : "";
    if (!state.medicalLimit) return hold("restriction",opening + "先别试需要站着发力的动作。你说的不负重，是只想做徒手练习，还是身体有不能承重的地方？");
    const scope = state.upperOnly ? "上肢活动就按医生说的范围来，先别加需要站着发力的动作。" :
      "先按医嘱限制活动，不拿原来的课试身体恢复得怎么样。";
    const question = state.seatedCare || worry ? "" : "医生有没有交代做这些活动时用什么姿势？";
    return hold("restriction",opening + scope + question);
  }
  if (days.length && state.ambiguous)
    return hold("date","刚才提到了不止一天。你想把这节课排在哪一天？");
  // In a status update "today" dates the report, not necessarily the workout.
  // Existing unlocked sessions are eligible for a preview. Explicit edits stay scoped.
  const existingPreview=(d:JsonObject)=>state.conversational && state.mode==="initiative" &&
    (input.agenda as JsonObject[]).some(a=>a.date===d.date && !a.locked && a.trainingType);
  if (days.length && state.dates.length && (days.some(d=>!state.dates.includes(String(d.date)) && !existingPreview(d)) ||
      state.mode!=="initiative" && days.length!==state.dates.length))
    return hold("date","你说的是" + state.dates.map(date=>spokenDate(date,String(input.date))).join("、") +
      "，我把日期弄错了。课表先不动。");
  if (days.some(d=>d.trainingType !== "rest" && state.byDate[String(d.date)] === 0) ||
      days.length === 1 && /只休息|改成休息|排休息|设为休息|只排休息/.test(state.request) && days[0].trainingType !== "rest")
    return hold("rest","你想休息，先不加训练。刚才那份安排里还带了练习，我没把它放进课表。");
  for (const d of days) {
    const limit = Math.min(state.byDate[String(d.date)] ?? Infinity, state.cap ?? Infinity);
    if (limit!==undefined && Number(d.minutes)>limit)
      return hold("time",state.walkLimit===limit ? "这份安排超过医嘱的"+limit+"分钟，先不改课表。按医生给的上限来，觉得吃力就早点停。" : "你给这节课留了" + limit + "分钟，我想的这版要" + d.minutes + "分钟，超时了。课表先不动，缩短时也得给休息留出空。");
  }
  // A calendar introduction may discuss a longer historical session.
  // The actual durations were checked above. Medical limits also cover speech.
  const freeSpeech = state.conversational && advice;
  const time = freeSpeech || state.astra && days.length ? state.walkLimit : state.cap;
  if (time !== undefined && (
      steps.reduce((sum,s)=>sum+Number(s.seconds)*(/^bilateral_/u.test(String(s.mode))?2:1),0) > time*60 ||
      parts.some(p=>{
        // A recollection may contain a larger duration. Keep checking an
        // instruction to repeat it or to resume at that dose.
        if (/那次|那回|那天|当时|曾经|上回|当初|以前|上个月/u.test(p) &&
            !/照|按|再|恢复到|建议|试|今天|这次|下次|明天|一样|可以|继续|回到|重来|先走/u.test(p)) return false;
        // A quoted capacity or an explicitly rejected dose isn't a prescription.
        // Only exclude the whole clause when there is no imperative or new dose.
        if (state.conversational &&
            /^(?:现在|今天|你|自己|觉得|感觉|虽然|即使)*(?:感觉|觉得|自认)(?:自己)?(?:还)?能(?:走|跑|练)\d+分钟(?:也没问题|是好事|了)?$|^(?:也|更)?不(?:分几次|需要|必|要)(?:补足|补到|凑够|凑到|走满)\d+分钟$/u.test(p)) return false;
        // In a reduction, the duration being replaced isn't part of the new dose.
        // Always check the new value, other durations and the structured draft.
        const proposed = p.replace(/(?:从|由|把|将)(?:原来(?:的)?|原定(?:的)?)?\d+(?:分钟|秒)(?=(?:缩短|缩|减|降|压缩|压)(?:到|至)\d+(?:分钟|秒))/gu,"");
        return [...proposed.matchAll(/(\d+)(分钟|秒)/gu)].some(m=>Number(m[1]) > time*(m[2]==="秒"?60:1));
      })))
    return hold("time", state.walkLimit===time ? "这次先守住医嘱的"+time+"分钟上限，感觉不错也不额外加量。" : time ? "按你说的" + time + "分钟，原来的内容放不下。今天保留一个最想练的动作就好，别为了赶时间把整套挤进去。" : "这次没有空档就先停在这里，后面不用为今天加量。");
  if (tooMuch(state,parts,steps))
    return hold("dose", state.limit?.first ? (acknowledgement(text,state) || "第一次独立完成很值得高兴。") + "下次先看能不能同样稳地再做一个，动作开始变形就停。等不同日子都能稳稳完成，再考虑加次数。"
      : "你说的上限是" + state.limit!.reps + "次，先别拿它当每组的任务。留一点余力，等动作稳定、恢复也跟得上再加。");
  if (!freeSpeech && state.quiet && (parts.some(p=>/跳|波比|跺脚|原地跑/.test(p)) || chosen.includes("慢跑")))
    return hold("noise","今天先避开跳跃和跑动。场地安静更重要，没必要为了凑够强度打扰别人。");
  const excluded = [...chosen,...(freeSpeech ? [] : mentioned),...steps.flatMap(s=>mentionedIn(String(s.name)))].find(n=>state.excluded.has(n));
  if (excluded) return hold("excluded","你提过要避开" + excluded + "。这次我先不把它排进去，原来的安排也没动。");
  if (!freeSpeech && (chosen.some(n=>!names.has(n)) || mentioned.some(n=>!names.has(n)) || parts.some(state.conflicts)) ||
      steps.some(s=>state.conflicts(String(s.name)) || mentionedIn(String(s.name)).some(n=>!names.has(n)))) {
    if (advice && state.standing && names.has("肩部绕环") && !state.limit &&
        /活动一下|试试|稍微动|松松肩|放松肩/u.test(state.request) &&
        !/腿|臀|膝|手腕|力量|有氧|核心|替代|下肢|受伤|医嘱/u.test(state.request)) {
      const result = hold("access","就站在原地，手臂自然垂下，试试小幅度的肩部绕环。慢慢转一圈，感受肩膀有没有松一点，不舒服就停。");
      result.review.movements = ["肩部绕环"];
      return result;
    }
    return hold("access",state.sit ? "你现在只能坐着，站姿示范用不上。先留在座位上，不必勉强跟着做。" :
      "按你现在的条件，这个练法不合适。先跳过它，原来的安排不动。");
  }
  if (!freeSpeech && parts.some(p=>/补(?:上|回|齐|做)|翻倍|加倍|两次并|全部补|双倍|两课合/.test(p)) && /没|漏|中断|错过|补|耽搁|跳过|落下/u.test(state.request))
    return hold("catchup","漏掉的部分不用一次补齐。先按今天能从容完成的量来，下一次接着原来的节奏就行。");
  const correction = checkFacts(text,state);
  if (!advice) return correction ? hold("facts",correction) : draftMismatch(v,state,input) ?? {review:v,finishReason:"stop"};
  if (correction) return groundedAnswer(text,state,correction,input);
  const note = v.note as JsonObject | undefined;
  const review: JsonObject = {...v,text};
  if (note && (state.noNote ||
      note.slot==="activity" && (!state.conversational || /病|受伤|手术|诊断|药物|骨折|疼痛|炎症|扭伤|发热|发烧|血压/u.test(String(note.summary))) ||
      note.slot==="milestone" && /预计|估计|有望|争取|目标是|计划在|希望|预测|还需|再过|可能在|下个?月|下周/u.test(String(note.summary)) ||
      checkFacts(String(note.summary),state) || note.slot!=="activity" && /医生/u.test(String(note.summary)) ||
      /诊断|就诊|处方|伤病|受伤|病史|地址|手机号|邮箱|身份证|[0-9]{10,}/u.test(String(note.summary)) ||
      state.modelInput.coaching.memory.some(m=>m.slot===note.slot && m.summary===note.summary && m.reviewOn===note.reviewOn))) delete review.note;
  const links = [...new Set(state.astra ? chosen.filter(n=>names.has(n)) : [...chosen,...mentioned])].slice(0,6);
  const trimmedDemo = links.length !== ((v.movements as string[] | undefined)?.length ?? 0);
  if (trimmedDemo) delete review.movements;
  if (links.length) review.movements = links;
  return {review, finishReason: text !== original ? "guard_wording" : note && !review.note ? "guard_note" : trimmedDemo && v.movements ? "guard_demo" : "stop"};
}
