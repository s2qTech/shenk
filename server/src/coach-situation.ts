import type { JsonObject } from "./boundary.ts";
import type { Learning } from "./adaptive-coach.ts";
import { reports, seatedRestriction } from "./coach-safety.ts";
import type { Section } from "./coach-skill.ts";
import catalog from "../../assets/motion/catalog.json" with { type: "json" };

const movementNames = catalog.flatMap(m => [m.title,...m.legacy || []].map(name => ({ name, title:m.title })))
  .sort((a,b) => b.name.length-a.name.length);

export function mentionedIn(part: string) {
  const result = new Set<string>();
  for (const { name, title } of movementNames) {
    if (!part.includes(name)) continue;
    result.add(title);
    part = part.replaceAll(name, "");
  }
  return [...result];
}

export const day = 86400000;
export function shift(today: string, n: number) {
  return new Date(Date.parse(today) + n * day).toISOString().slice(0, 10);
}

// Normalize quantities only in the vicinity of a unit. In particular, 周二 is
// not two sessions and 第一个 is not a request for an extra set.
export function quantities(text: string) {
  return text.normalize("NFKC").replace(/\s+/g, "").replace(/半个?小时/gu, "30分钟").replace(/一刻钟/gu, "15分钟")
    .replace(/[零一二三四五六七八九十两]+(?=分钟|小时|次|组|个|下|秒|遍|天|周|[x×*])/gu, n => {
      const digits = "零一二三四五六七八九";
      const parts = n.replaceAll("两", "二").split("十");
      if (parts.some(p => p.length > 1) || parts.length > 2) return n;
      return String(parts.length === 1 ? digits.indexOf(parts[0]) : (digits.indexOf(parts[0]) || 1) * 10 + digits.indexOf(parts[1]));
    });
}

function dateWords(text: string) {
  // Every week, three sessions ("每周三次") is a frequency, not Wednesday.
  return text.replace(/((?:每|这|本|上|下|一)?(?:周|星期|礼拜))([一二三四五六七])(?=次|天|回|组|节|堂|趟)/gu, "$1若干");
}

function intent(text: string, selected: boolean, listen: boolean, proactive: boolean) {
  const noEdit = /(?:先?别|不用|暂不|不想|不需要|不要|不打算|不能|禁止)(?:你|再|帮我|给我|去|真的|现在|直接|替我|做|动|调整|任何|往|实际){0,5}(?:改|调|排|设|动|写|安排|换|加课|变更|更新|日历|计划|目标|课表)|只(?:咨询|聊聊|想问|是问|要建议|做分析)|先听听|假(?:如|设)|若是|如果|要是.{0,20}(?:合适吗|可以吗|会怎样|行吗)/u;
  const edits = text.replace(/(?:别|不要|不)(?:改|动|调|排)(?:其他|别的|其余|计时|时长|强度|顺序|组数|次数)(?:日期|日子|动作)?/gu,"");
  if (listen || noEdit.test(edits) || /别动|不要动|保持原样|照旧就好|先不变|先不动|不要变|暂时不变|别排|只想知道|光聊聊/u.test(edits)) return "talk";
  // Offer a preview as one possible answer. A report is never authority to
  // mutate a goal, or select a routine on the user's behalf.
  const open = proactive ? "initiative" : "talk";
  text = edits;
  const goal = /(?:设定?|定|改|调|更新|新增|删除|添加|换|重订|重定|建|加|写|存).{0,8}(?:目标|指标)|(?:目标|指标).{0,5}(?:改|设|定为|调|换|加到|减到|提高到|降到|删)/u.test(text);
  const step = /(?:改|换|替|删|增|加|取消|调|缩短|延长|去掉|拿掉|移到|提前|放到|挪|多做|少做).{0,16}(?:环节|动作|流程|顺序|组次|次数|方案|第.{1,3}步|[组次秒])|(?:动作|步骤|流程|顺序|方案|热身|放松|这套|这组).{0,12}(?:改|替换|调|加|删|去掉|缩短|延长)|(?:把|将).{1,14}(?:换成|改为|替换成|放到|提前到|挪到)/u.test(text);
  const calendar = /日历|排(?:个|一下|一节|一堂|上|到|进|下|在|一周|两周|课|练|明|今|后|这|下周|周|训练|休息)|课表|改课|调课|改期|(?:明天|后天|今天|[周星期][一二三四五六日天]|明晚|今晚).{0,12}(?:安排|改成|换成|调到|改为|排|设为|调成|挪到|取消)|(?:调整|改|换|挪|取消|安排|加|定|设).{0,6}(?:今天|明天|后天|明晚|今晚|下周|这周|本周|周末|[周星期][一二三四五六日天]|那天|这天|当天|训练计划|[0-9]日|[0-9]号)/u;
  const directive = /(?:帮|替|给)(?:我|咱)|(?:^|[，。！。,])(?:请|就|直接|只|先|麻烦你)?(?:排|定|设|改|加|调|换|挪|写|订|约|取消|重新|安排)|排[到进]|放[到进]|写[到入进]|(?:改|调|挪|换|设|定)(?:成|为|到)|请.{0,10}(?:改|安排|排课|调整)|(?:把|将).{0,16}(?:排|改|调|挪|设|换|删|安排)/u;
  const inquiry = /(?:要不要|适不适合|是否|该.{0,8}(?:哪|啥|什么)|改哪|怎么|如何|可行吗|好不好|合适吗|有什么|怎么看|为什么|建议吗|能练吗|还是|怎么样)/u.test(text) &&
    !/(?:排[到进]|写[到入进]|请.{0,8}排|帮我排|帮我改|帮我调|替我改)/u.test(text);
  if (inquiry) return open;
  const schedule = calendar.test(dateWords(text)) && (directive.test(text) ||
    /(?:明天|后天|今晚|明晚|明早|今天|周[一二三四五六日天]).{0,6}(?:就|给我|请|先)?(?:排个|排一|排上|安排|改成|改为|改到|加一|放个)/u.test(text));
  // “我不确定目标是不是定高了” invites a review, not a new goal.
  const goalEdit = goal && (!proactive || directive.test(text) || /(?:目标|指标).{0,4}(?:改成|改为|设为|定为|调到|换成|加到|减到|提高到|降到)/u.test(text));
  if (goalEdit && schedule) return "talk";
  if (goalEdit) return selected ? "talk" : "goals";
  if (schedule) return "schedule";
  if (step && (!proactive || directive.test(text)) || (selected && directive.test(text) && /缩短|延长|组|第|改|换|调|删|次|秒|顺序|步骤|减|替/u.test(text)))
    return selected ? "routine" : "choose";
  return open;
}

function calendarDays(text: string, today: string, focus: unknown) {
  const result = new Set<string>();
  const relative: Record<string, number> = { 今天:0, 今日:0, 今晚:0, 今早:0, 明天:1, 明日:1, 明晚:1, 明早:1, 后天:2, 大后天:3 };
  const weekday = (new Date(today).getUTCDay() + 6) % 7;
  const relevant = text.replace(/(?:不用改|不改|别动|别改|不动|并非|不是)(?:的)?(?:今天|明天|后天|明晚|今晚|周[一二三四五六日天])/gu,"");
  for (const m of dateWords(relevant).matchAll(/今天|今日|今晚|今早|明天|明日|明晚|明早|大后天|后天|选中(?:的)?(?:日期|这天)|这天|当天|(?:上|本|这|下|下下)?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{4}-\d{2}-\d{2})|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?/gu)) {
    const tag = m[0];
    if (tag in relative) result.add(shift(today, relative[tag]));
    else if (tag.endsWith("天") && !/周|星期|礼拜/u.test(tag) || tag.endsWith("日期")) {
      if (focus) result.add(String(focus));
    } else if (/\d/u.test(tag)) {
      const [d, month, year] = tag.match(/\d+/gu)!.reverse();
      const date = (year || today.slice(0,4)) + "-" + month.padStart(2,"0") + "-" + d.padStart(2,"0");
      result.add(!year && date < today && today.slice(5,7) === "12" && month === "1" ? String(Number(today.slice(0,4))+1) + date.slice(4) : date);
    } else {
      const dow = "一二三四五六日".indexOf(tag.at(-1)!.replace("天","日"));
      const offset = tag.startsWith("下下") ? 14 : tag.startsWith("下") ? 7 : tag.startsWith("上") ? -7 :
        dow < weekday && !/^[本这]/u.test(tag) ? 7 : 0;
      result.add(shift(today, dow - weekday + offset));
    }
  }
  return [...result];
}

function minutes(text: string, explicit: boolean) {
  let limit: number | undefined;
  for (const part of quantities(text).split(/[,。!?;]|但是|不过/u)) {
    for (const m of part.matchAll(/(\d{1,3})(分钟|小时)/gu)) {
      const before = part.slice(0,m.index);
      if (/不是|原本|原来|本来|没练|昨天|已经|做完|做了|练了|睡了|休息了|之前|至少|不少于|说的是|走了|上次|过去|还差/u.test(before) ||
          /说错|太久|不对|太长|不够|做不到/u.test(part.slice(m.index!+m[0].length))) continue;
      if (explicit || /只有|还?剩|仅有|最多|上限|只能|就能|空档|腾出|挤出|抽空|就腾得出|短到|压到|至多|有空|能练|可以练|空出|有|别超过|不超过|控制在|按|就|给我|能挤出|改成|抽出/u.test(before) ||
          /以内|的时间|就走|来得及|的版本|赶车|就要/u.test(part)) {
        limit = Number(m[1]) * (m[2] === "小时" ? 60 : 1);
      }
    }
  }
  return limit;
}

// A follow-up can reuse a time or date the person actually supplied. It
// cannot turn a coach's own suggestion into the person's authorization.
function calendarRequest(current:string, previous:string | undefined, input:JsonObject) {
  const parse = (text:string) => calendarDays(text,String(input.date),input.focusDate);
  const parts = current.split(/[,。;!?、]/u).filter(Boolean);
  const active = parts.filter(p=>!parse(p).length ||
    !/(?:照旧|原样|不变|别动|不动|不用改|不要动|先不改|保持原|说错了|记错了)$/u.test(p));
  const edited = active.filter(p=>parse(p).length && /排|改|调|挪|安排|加一|休息|定为|分钟|小时|训练|这天/u.test(p));
  const relevant = edited.length ? active.filter(p=>!parse(p).length || edited.includes(p) ||
    !/开会|加班|出差|医院|夜班|陪|赶车|上课|考试|要忙|接人/u.test(p)) : active;
  const dates = parse(relevant.join("。"));
  const referencesPrevious = !!previous && /刚才|上面|这个|那个|照着|这么|这样|按你|排进去|排进日历|排上|安排上|放到日历|就按|照你|就照|^(?:那|还是|继续)/u.test(current);
  const priorDates = referencesPrevious ? parse(previous!) : [];
  const ambiguous = !dates.length && priorDates.length>1;
  if (!dates.length && priorDates.length===1) dates.push(priorDates[0]);
  const same = !priorDates.length || dates.length===1 && priorDates.length===1 && dates[0]===priorDates[0];
  const priorLimit = previous && referencesPrevious && same ? minutes(previous,false) : undefined;
  const byDate: Record<string,number> = {};
  for (const part of relevant) {
    const targets = parse(part);
    const sessionTime = minutes(part,true);
    const rest = /休息(?:日|一天|不练|$)/u.test(part) && !/组间|中间|练完|先休息|不休息/u.test(part);
    if (targets.length===1 && (rest || sessionTime !== undefined)) byDate[targets[0]]=rest?0:sessionTime!;
  }
  const splitTime = dates.length>1 && Object.keys(byDate).length>0;
  const cap = splitTime ? undefined : minutes(relevant.join("。"),true) ?? priorLimit;
  // “明天八分钟，算了，最多六分钟” has one final limit.
  if (dates.length===1 && cap!==undefined && byDate[dates[0]]!==0) byDate[dates[0]]=cap;
  return {dates,byDate,cap,ambiguous};
}

function ability(lines: string[]) {
  for (const raw of [...lines].reverse()) {
    const value = quantities(raw);
    if (/现在.{0,8}(?:能稳|稳定|轻松做|每组能)|已经可以连续/u.test(value)) return;
    if (/(?:想|争取|希望|目标|还没|做不到).{0,12}(?:第?1个|首次|第一次)/u.test(value) && !/终于|竟然|居然|成功了/u.test(value)) continue;
    const first = /(?:刚刚?|第1次|首次|终于|才|完整|独立|成功).{0,30}(?:做|完成|撑|起|拉|蹲|推|举|达成).{0,8}(?:第?1[个次下])|(?:完成|做出|推起|做到).{0,5}(?:第1[个下次]|1[个下次].{0,30}第1次)|(?:已完成|能做|独立完成)1个.{0,15}(?:俯卧撑|引体向上|深蹲|卷腹)/u.test(value);
    const maximum = value.match(/(?:最多|只能|极限(?:是)?|顶多|至多|就能)(?!.*(?:分钟|小时))[^,。]{0,15}?(\d{1,3})(?:个|下|次)/u);
    if (first || maximum) {
      const movement = catalog.find(m=>value.includes(m.title))?.title;
      return { reps: maximum ? Number(maximum[1]) : 1, first, movement };
    }
  }
}

// Treat access and posture separately. Mentioning a short time budget must not
// erase available equipment; a change of room must not lift a medical restriction.
const equipment = [
  ["墙面", /墙/], ["垫上", /垫|地面|地板/], ["固定高台", /高台|桌/], ["固定低台", /低台|台阶/],
  ["稳固椅子", /椅|凳/], ["哑铃", /哑铃/], ["弹力带", /弹力带|阻力带/], ["单车", /单车|自行车/]
] as const;
const seatedOnly = /(?:只能|只许|只方便|全程|必须|只能保持|不想离开座位)(?:保持|用|做)?(?:坐着|坐姿|坐位)|(?:飞机上|车上|座位上|工位上|座位很挤|轮椅上).{0,8}(?:坐|座位)|坐着.{0,6}(?:飞机|座位|座椅|不能站起)/u;
const ground = /(?:标准|窄距|宽距|跪姿)俯卧撑|直臂平板|登山步|地板卧推/u;
const knees = /跪|鸟狗|猫牛|婴儿式/u;
const seated = /坐姿|坐着|坐位/u;
const upright = /站姿|站立|站着|坐站|蹲|走路|慢走|轻松走|提踵|弓步|站起|站好|站稳|散步|踮脚|走一走|踏步|骑车|跳|跑步|慢跑|落地|提膝|压腿/u;
export const seatedTitles = new Set(catalog.filter(m=>m.id.startsWith("seated_")).map(m=>m.title));
export function promisesSeated(lead:string) {
  const promise = /(?<!并非|不是|不能|不宜)(?:全程|全部|全套|整节|只要|只需)(?:都)?(?:坐着|坐姿|坐在|坐位)|坐着(?:也|就|都)?(?:能|可以)(?:完成|做完)|(?:不用|无需|不必)站起/u;
  return promise.test(lead);
}
export function conflictsWithSeatedLead(lead:string, movements:string[]) {
  return promisesSeated(lead) && movements.some(name=>!seatedTitles.has(name));
}
const impact = /跳|慢跑|跑步|跺脚|高抬腿|波比/u;
const prone = /俯卧|趴下|支撑点肩|登山步|平板支撑/u;
const floor = /仰卧|躺下|平躺|躺在|侧卧|卧推|臀桥|死虫|双膝着地/u;

// Store only explicit exclusions, keyed by catalogue title. A failed standard
// rep should not remove an easier variation; an explicit ban on the whole
// movement family does. A room change never revokes professional advice.
function exclusions(lines: ReturnType<typeof reports>) {
  const excluded = new Map<string,boolean>();
  for (const {part:line,permission} of lines) {
    const clinical = /医生|医嘱|复诊|理疗师|复查|康复师/u.test(line);
    for (const part of line.split(/[,，。!！?？;；]|改做|换成|可以试|不过|但是/u)) {
      const avoid = /不(?:能|想|宜|可以|喜欢|再|许|准|允许|适合|方便|要|让|做|练|用)|禁(?:止|做)|避(?:免|开)|跳过|别(?:给我|让我|做|练|再|安排|排)|去掉|取消|不安排|做不了|不要|先不做/u.test(part);
      const allow = /(?:允许|同意|可以|能|恢复)(?:我|重新|开始|再|练|做|尝试|用|训练|加入)/u.test(part);
      if (!avoid && !allow) continue;
      const names = new Set(mentionedIn(part));
      const groups: [RegExp,RegExp][] = [
        [/(?<!墙面|靠墙|贴墙|墙壁|标准|跪姿|高台|低台|窄距|宽距|上斜)俯卧撑/u,/俯卧撑/u],
        [/(?<!徒手|宽距|高脚杯)深蹲/u,/深蹲/u],
        [/(?<!直臂|前臂|跪姿|上斜)平板支撑/u,/平板支撑/u],
        [/跑步|跑跳/u,/慢跑/u],
        [/手(?:掌|腕).{0,4}(?:撑地|支撑)|手撑地/u,/俯卧撑|直臂|登山步|跪姿|鸟狗|猫牛/u]
      ];
      if (!/做不了|还做不到|做不起来|目前还不能/u.test(part))
        for (const [phrase,titles] of groups) if (phrase.test(part))
          for (const m of catalog) if (titles.test(m.title)) names.add(m.title);
      for (const name of names) {
        if (avoid) excluded.set(name,clinical || !!excluded.get(name));
        else if (!excluded.get(name) || permission) excluded.delete(name);
      }
    }
  }
  return excluded;
}

function access(history: Learning, lines: string[]) {
  const home = history.memory.find(m => m.slot === "access")?.summary || "";
  const preference = history.memory.find(m => m.slot === "preference")?.summary || "";
  const reset = lines.findLastIndex(t => /回家了|到家了|回到家|换场地|换地方|回到健身房|在酒店|出差了|去健身房|在健身房/u.test(t));
  const local = reset < 0 || /回家|到家/u.test(lines[reset]);
  const blocked = new Set<string>();
  let sit = false, standing = false, noFloor = false, noKneel = false, noProne = false, quiet = false, nonweight = false;
  let walkLimit: number | undefined;
  let levelWalkOnly = false;
  // A confirmed activity summary describes permitted activity, never a diagnosis.
  // Keep it separate from general preferences and let a later explicit change supersede it.
  const activity = history.memory.find(m=>m.slot==="activity")?.summary;
  const personal = [home,preference,...lines].flatMap(reports).filter(r=>!r.other);
  if (activity) {
    // The confirmed summary may contrast a revoked limit with current guidance.
    const active = activity.replace(/(?:已|明确)解除(?:了)?[^。；]{0,40}?(?:的限制|的上限|运动限制|活动限制)/gu,"");
    nonweight = /(?:不|禁止|避免|不得)(?:负重|承重|着地|沾地)|(?:只|仅).{0,5}坐(?:姿|着|位)/u.test(active);
    levelWalkOnly = /平地.{0,6}(?:走|步行)|仅限慢走/u.test(active);
    if (levelWalkOnly) walkLimit = minutes(active,true);
  }
  const medicalLimit = !!activity || personal.some(r=>/医嘱|医生|复诊|复查|大夫|骨科|康复师|医院/u.test(r.part));
  let restrictedWalk = false;
  for (const {part:t,permission} of personal) {
    if (history.dialogueVersion && restrictedWalk && /^(?:每回|每次|单次|一次)?(?:最多|不超过|上限|至多)/u.test(t))
      walkLimit = minutes(t,true) ?? walkLimit;
    restrictedWalk = false;
    if (permission) {
      if (/解除.{0,4}(?:限时|时间限制|时长限制|运动限制)|恢复正常活动/u.test(t) ||
          history.dialogueVersion && /解除(?:了)?(?:(?:之前|此前|原来|先前)的)?(?:活动|训练|运动)?限制/u.test(t)) {
        walkLimit = undefined;
        levelWalkOnly = false;
        if (history.dialogueVersion && /解除(?:了)?(?:(?:之前|此前|原来|先前)的)?(?:活动|训练|运动)?限制|恢复正常活动/u.test(t)) nonweight=false;
      }
      if (/平地.{0,3}走|慢走|步行/u.test(t) && (/只|限|最多|不超过|从|起步/u.test(t) || history.dialogueVersion && /平地/u.test(t))) {
        restrictedWalk = levelWalkOnly = true;
        walkLimit = minutes(t,true) ?? walkLimit;
      }
    }
    if (permission && /(?:承重|负重|正常活动|解除限制|解除负重限制|平地.{0,3}走|慢走|步行)/u.test(t) &&
        !/(?:不|非|禁止|避免)(?:承重|负重)/u.test(t)) nonweight = false;
    // Opting for bodyweight work is distinct from being unable to bear weight.
    if (!medicalLimit && !/承重|不能|禁止|腿|受伤|术后/u.test(t) &&
        /不(?:想|用|加|要|做|练|喜欢)?负重|别负重|无需负重|不带负重/u.test(t)) {
      blocked.add("哑铃");
      continue;
    }
    if (seatedRestriction(t) || /(?:不(?:能|可|许|要)?|非|别|不得|禁止|避免|严禁|不让|不建议)(?:再|做|下肢|腿部|任何)?(?:负重|承重)|(?:医嘱|医生|复诊|复查|大夫|医院).{0,14}只(?:可以|能|允许|准|许|同意)(?:做|先做)?(?:坐姿|坐着|坐位|卧位)/u.test(t)) nonweight = true;
  }
  const permission = personal.findLast(r=>r.permission || seatedRestriction(r.part))?.part || "";
  const upperOnly = nonweight && /上肢|手臂|胳膊/u.test(permission || activity || "");
  const seatedCare = nonweight && seated.test(permission);
  const excluded = exclusions(personal);
  const changes = lines.slice(Math.max(0,reset));
  // “Avoid X at first” is not a permanent prohibition after a new milestone.
  // This never lifts an explicit ban or professional restriction.
  const started = [...changes,...history.memory.filter(m=>m.slot==="milestone").map(m=>m.summary)]
    .some(t=>/(?:推起|能做|完成|做到).{0,18}(?:俯卧撑|平板|撑起)|(?:趴下|地板上|俯卧撑).{0,10}(?:推起|做到了|完成)/u.test(t) && !/想要|目标|不能|还没|希望|想做/u.test(t));
  const known = started ? home.replace(/(?:当前|暂时|先)?(?:避免|先不|别从)趴地(?:起身)?(?=[^，。；,;]{0,10}起步)/gu,"") : home;
  for (const t of [preference,local ? known : "",...changes]) {
    if (history.dialogueVersion && reports(t).some(r=>r.permission && /解除|恢复正常活动|平地.{0,3}走|步行/u.test(r.part))) sit=false;
    else if (seatedOnly.test(t) || /坐着|坐姿/.test(t) && /座位|飞机|轮椅|高铁|办公椅/.test(t)) sit = true;
    else if (/能站|可以站|起身了|下车了|下飞机了|只能站|到家了/.test(t) && !/不能站/.test(t)) sit = false;
    for (const part of t.split(/[，。；,！;!?？]|但是|不过|现在|今天/u)) {
      if (!part) continue;
      const only = /(?:只有|仅有|只能用|就一面|只有个|除了|仅剩|就剩|就一把|就一张|就一个)(?:一|两|个|面|把|对|张|块|这|空|些|一堵|那|一根|一台|一副|一辆|小|瑜伽|稳固的|结实的|稳固){0,4}(?:墙|地板|地面|空地|垫|椅|凳|桌|哑铃|弹力带|单车|自行车|台阶)/u.test(part);
      const bare = /(?:无|不用|不使用|不要|别用)器[材械]|没(?:有)?(?:任何)?器[械材]|纯徒手|只做徒手|什么器材都没/u.test(part);
      for (const [gear, pattern] of equipment) {
        const first = part.search(pattern);
        if (first === -1) {
          if (only || (bare && gear !== "墙面" && gear !== "垫上")) blocked.add(gear);
          continue;
        }
        const prefix = part.slice(0, first);
        const suffix = part.slice(first);
        if (/(没有|没带|忘带|不(?:用|能|可|要|想|好|方便)|没法|无|找不到|不让|别|不靠|不贴)[^但有]{0,7}$/u.test(prefix) ||
            /^(?:.{1,4})(?:也|都|暂时)?(?:不能用|用不了|没有|没带|不稳|坏了|破了|断了|松了|不方便|没法用|不能靠|靠不得)/u.test(suffix)) blocked.add(gear);
        else if (/有|能用|可以用|带了|拿到|修好了|装好了|能靠|可以靠|就一面|可以贴|能贴|找到|可用/u.test(part)) blocked.delete(gear);
      }
      if (/只能站|全程站|只(?:能|可以)做站姿|只做站姿/u.test(part)) standing = true;
      if (/(?:不再|不用)只能站|(?:已经|也)?(?:可以|能)(?:坐|趴|躺|跪)|不用站/u.test(part) && !/不(?:能|可以)/u.test(part)) standing = false;
      if (/不着地|不躺|不做地面|没法躺|不能躺|不方便躺|地上太脏|不想躺|别躺|不能下地|没法下地/u.test(part)) noFloor = true;
      else if (/(?:可以|能)(?:在地上)?躺|可以做地面/u.test(part)) noFloor = false;
      if (/(?:不想|不要|别|没法|不能|不方便|不宜|不|避免|不让我|别让我).{0,6}跪/u.test(part)) noKneel = true;
      else if (/能跪|可以跪/u.test(part)) noKneel = false;
      if (/(?:不想|不要|别|没法|不能|不方便|不宜|不|避免)(?:再)?(?:趴|俯卧)/u.test(part)) noProne = true;
      else if (/能趴|可以趴/u.test(part)) noProne = false;
      if (/安静|一踩就响|孩子睡了|娃睡了|别吵|不吵|不能吵|怕吵|隔音差|不(?:能|想|要)?跳|无跳|低冲击|别跳|不能蹦/u.test(part)) quiet = true;
      else if (/可以跳|能跳|不用顾虑噪音/u.test(part)) quiet = false;
    }
  }
  // A generic title never establishes suitability for an injury or confirms
  // that a seated variation exists in the demonstration library.
  const allowed = catalog.filter(m => !excluded.has(m.title) && !blocked.has(m.equipment) && !nonweight &&
    (!seatedTitles.has(m.title) ? !sit : !!history.astraHigh) &&
    (!levelWalkOnly || m.id==="walk") &&
    !((standing || noFloor) && (m.equipment === "垫上" || ground.test(m.title))) &&
    !(standing && (m.equipment === "稳固椅子" || m.equipment === "单车")) &&
    !(noProne && prone.test(m.title) && !/墙面|高台|低台/u.test(m.title)) &&
    !(noKneel && knees.test(m.title)) && !(quiet && impact.test(m.title)));
  const restrictions = [
    excluded.size && "避开" + [...excluded.keys()].join("、"),
    ...blocked.size ? ["不用" + [...blocked].join("、")] : [],
    levelWalkOnly && "只在医嘱许可内平地慢走，不加速、不爬坡、不另加项目",
    walkLimit!==undefined && "医嘱每次上限" + walkLimit + "分钟",
    sit && (allowed.length ? "只能坐着，示范限坐姿版" : "只坐着活动，无匹配姿势的示范"), standing && "只站立", noFloor && "不做地面动作", noKneel && "不跪", noProne && "不趴",
    quiet && "安静无跳跃", nonweight && "遵守已明确的限重、部位和姿势，别加站姿，不重复询问已明确的事项"
  ].filter(Boolean);
  function conflicts(part: string) {
    if (levelWalkOnly && /快走|跑步|冲刺|爬坡|爬楼|提速|加速|负重走|上坡|慢跑|深蹲/u.test(part)) return true;
    if ((nonweight || sit) && upright.test(part)) return true;
    if (quiet && impact.test(part)) return true;
    if (standing && seated.test(part)) return true;
    if ((standing || noFloor) && (floor.test(part) || ground.test(part))) return true;
    if ((standing || noFloor || noKneel) && knees.test(part)) return true;
    if ((standing || noFloor || noProne) && prone.test(part) && !/墙面|推墙|贴墙|靠墙|高台|低台|上斜/u.test(part)) return true;
    return equipment.some(([gear, pattern]) => blocked.has(gear) && pattern.test(part));
  }
  return { allowed, excluded, restrictions, nonweight, sit, standing, quiet, upperOnly, seatedCare, medicalLimit, levelWalkOnly, walkLimit, conflicts };
}

export function situation(input: JsonObject, h: Learning, caution=false) {
  const request = [input.request, input.answer].filter(Boolean).join("。");
  const current = request.normalize("NFKC").replace(/\s+/g, "");
  const lines = [...h.thread.map(t => t.user), request];
  const listen = !/想聊.{0,10}(?:怎么|如何|练法|动作|计划|训练量)/u.test(current) && (/只想.{0,6}(?:说|聊|吐槽|有人听|让你听|倾诉|唠)|先别想办法|听我说说|(?:不想|别|不要|不用|先不|不需要).{0,6}(?:作业|给建议|听建议|给我建议|听计划|开课|布置|给方案|讲道理|说教|给我安排)|听我说完|听我吐槽/u.test(current));
  const mode = caution ? "talk" : intent(current, !!input.routine, listen, !!h.astraHigh);
  const offerSchedule = mode === "schedule" || mode === "initiative" && !input.routine;
  const offerRoutine = mode === "routine" || mode === "initiative" && !!input.routine;
  const lastTurn = h.thread.at(-1);
  const previous = lastTurn?.on && lastTurn.on!==input.date ? undefined : lastTurn?.user;
  const stepTarget = offerRoutine && (/(?:从|改成|改为|改到|调到|调成|设为).{0,6}(?:秒|分钟)/u.test(request) || /(?:动作|第.{1,3}[个步项]|每组|每侧|这个|单边|每个|时长).{0,14}(?:秒|分钟)/u.test(request)) && !/整套|合计|总时|一共|总共|全程/u.test(request);
  let {dates,byDate,cap,ambiguous} = mode === "schedule" ? calendarRequest(current,previous,input) : {
    dates:[] as string[], byDate:{} as Record<string,number>, ambiguous:false,
    cap:stepTarget ? undefined : minutes(request,mode==="routine") ??
      (previous && /^(?:那|还是|就|这个|这样|按刚才|继续|可以|怎么|改成|再|能不能)/u.test(request) ? minutes(previous,false) : undefined)
  };
  // An incidental past duration is not a time budget. Preserve explicit
  // limits. A durable change can affect more than today within the preview window.
  if (mode === "initiative" && offerSchedule) {
    const reported = calendarRequest(current,previous,input);
    const mentioned = reported.dates.filter(d=>d>=String(input.date));
    if (mentioned.length) {
      dates.push(...mentioned);
      if (mentioned.length>1) {
        Object.assign(byDate,reported.byDate);
        if (Object.keys(byDate).length) cap=undefined;
      }
    } else if (input.focusDate && input.focusDate!==input.date && String(input.focusDate)>=String(input.date)) {
      dates.push(String(input.focusDate));
    } else if (cap!==undefined || /现在|眼下|刚刚|临时|刚才/u.test(current)) dates.push(String(input.date));
    ambiguous = reported.ambiguous;
  }
  const cycle = !!h.cycle && !listen;
  if (cycle && mode==="initiative" && offerSchedule) {
    // Dates in an update describe the report. Only an explicit edit narrows
    // the proposal to those dates. Keep local availability local.
    if (dates.length===1 && cap!==undefined && !/每次|每堂|每天|每日|单次|以后|今后|接下来|一直/u.test(current)) {
      byDate[dates[0]]=cap;
      cap=undefined;
    }
    dates=[];
    ambiguous=false;
  }
  const milestone = h.milestones?.at(-1) ?? h.memory.find(m=>m.slot === "milestone" && (!m.reviewOn || m.reviewOn > String(input.date)));
  const limit = ability(lines) ?? (milestone && !lines.some(t=>/每组能|现在能|可以连续|稳定做|稳稳做/u.test(t))
    ? ability([milestone.summary]) : undefined);
  const lastState = ((input.context as JsonObject).checkins as JsonObject[]).filter(c=>c.date===input.date).at(-1);
  // A conservative product guard for maximal efforts today, not a diagnosis
  // or a forecast for later days. Missing energy/fatigue is not a low reading.
  const depleted = lastState?.fatigue === 5 || lastState?.energy === 1 ||
    lastState?.energy === 2 && lastState?.fatigue === 4 ||
    /(?:昨晚|昨夜|今天|刚才|这两天|我)(?:几乎|基本|累得|又|完全|一整夜|一夜)?(?:没睡|通宵|精疲力尽|累到虚脱|累得不行)|熬了(?:一整夜|通宵)/u.test(current);
  const gear = access(h, lines);
  if (gear.walkLimit!==undefined) {
    cap = Math.min(cap ?? Infinity,gear.walkLimit);
    for (const date of dates) byDate[date] = Math.min(byDate[date] ?? Infinity,gear.walkLimit);
  }
  if (caution) gear.allowed = [];
  const relevant = [request, ...h.thread.slice().reverse().flatMap(t => [t.user, t.coach]), ...h.memory.map(m => m.summary),
    JSON.stringify(input.steps), JSON.stringify(input.agenda)];
  const matches = relevant.flatMap(s => gear.allowed.filter(m => [m.title,...m.aliases.split(" ")].some(a => a.length > 1 && s.includes(a))));
  const topics = new Set<Section>();
  const recent = request + (request.length < 24 ? "。" + (previous || "") : "");
  if (mode !== "talk" && mode !== "initiative") topics.add("plan");
  if (listen || cap !== undefined || /累|没练|没做|没完成|中断|打断|赶|出差|换|怕|丧|担心|自责|焦虑|临时|漏|挤|没空|加班|补|只有|只能|来不及|不想|不是|错了/u.test(recent)) topics.add("adapt");
  if (depleted || gear.nonweight || /病|痛|疼|伤|睡|难受|恢复|医|疲劳|不舒服|不适|没力|发烧|生理期|发热|气喘/u.test(recent)) topics.add("recovery");
  if (limit || /计划|目标|进步|进阶|进一[级步]|升阶|升级|第一次|第一个|多久|阶段|达成|卡住|停滞|提高|想能|想做|突破|变化|上不去|下一步/u.test(recent)) topics.add("progress");
  if (/记录|数据|过去|变化|周|之前|上次|效果|时长|频率|回顾|复盘|总结|最多|几次|哪天|记得|记过|有空|这阵子|最近/u.test(recent)) topics.add("review");
  if (!listen && (mode === "routine" || matches.length && /手|脚|腰|姿|动作|替代|方向|发力|标准|后背|呼吸|怎么|哪里|哪儿|要领|容易|撑|蹲|练法|感觉/u.test(recent))) topics.add("movement");
  const temporary = /仅今天|就今天|临时|出差|这次|在酒店|这几天|这一晚|只限|仅这|暂时|一晚|这两天/u.test(request) && !/长期|以后|今后|固定|一直|每周|每次/u.test(request);
  const noNote = (!h.dialogueVersion && (caution || temporary || gear.nonweight)) || listen || /别记|别(?:帮我|把.{0,10})?记|不要记|不用记|不保存|不要保存|不要写入|不留|别存|不想.{0,6}记住/u.test(request);
  return { cycle, conversational:h.dialogueVersion===2, astra:!!h.astraHigh, followUp:!!h.followUp && !!h.goalSince && !listen, request, caution, mode, offerSchedule, offerRoutine, dates, byDate, cap, ambiguous, limit, depleted, listen, noNote, topics, matches: [...new Set(matches)].slice(0, 3), ...gear };
}

export type Situation = ReturnType<typeof situation>;
