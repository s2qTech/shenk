import type { JsonObject } from "./boundary.ts";
import type { Learning } from "./adaptive-coach.ts";

// This is a stop gate, not a diagnosis. Only personal reports and today's
// check-in can trigger it. Never treat a previous coach warning as a symptom.
const location = /膝盖?|腰|肩膀?|手腕|腕部|脚踝|肘|脚|腿|关节|背|髋|跟腱|脖子|手臂|小腹|头部/u;
const concussion = /(?:磕|撞|摔|碰|砸)(?:到|了|着|伤)?(?:后脑|脑袋|头)|(?:头|后脑|脑袋).{0,5}(?:磕|撞|着地|被砸|受伤)/u;
const faint = /(?:晕|昏)(?:倒|厥|了过去|过去|过去了|死)|失去(?:了)?意识|断片了|不省人事/u;
const chest = /胸(?:口|部|前|腔)?(?:像|好像|感觉|有些|发|很|一阵|有点|突然|在|又|正|好|被|隐隐|作|闷得|剧烈|剧|刺|绞|钝|持续){0,3}(?:疼|痛|闷|紧|压|绞|憋)|胸.{0,10}(?:大石|石头|压(?:了|着|得|住|迫|上|在)|压榨|压着|压住|喘不上|勒住)/u;
const breathing = /呼吸(?:很|特别)?困难|喘不(?:过|上|动|来)(?:来)?气?|(?:气|呼吸)(?:都)?(?:接不上|上不来|喘不上)|吸不(?:到|进)气|(?:说不出|讲不出)(?:完整的?)?(?:一整?句|话)|嘴唇(?:都|突然|开始|已经)?(?:发|变)(?:青|紫|蓝)|(?:气都|突然)?上不来气|(?:说|讲)不了(?:一整?|整)句|一句话都(?:讲|说)不完/u;
const neurological = /(?:半边|一侧|单侧|左半|右半|左边|右边).{0,7}(?:没力|麻木|发麻|无力|使不上劲|抬不起|动不了)|(?:口齿|说话|话也|讲话)(?:都|突然)?(?:不清|说不清|含糊|说不出)|(?:嘴角|脸).{0,3}(?:歪|下垂)|突发剧烈头痛/u;
const severe = /(?:不能|无法|没法|不敢|难以)(?:正常)?(?:负重|承重|走路|落地|屈伸)|(?:踩|走|站)不了(?:地|路)?|站不住|(?:沾地|落地|踩地|负重|承重|着地).{0,6}(?:撑不住|支撑不了|站不稳|办不到|不敢站)|(?:踩地|落地|承重).{0,4}做不到|明显肿|肿得|变形了|走不了|痛到不能动|(?:手腕|腕部|肩膀|脚踝|膝盖|关节).{0,8}(?:动不了|无法活动|活动不了)|完全动不了/u;
const dizzy = /头(?:发|有点|很)?晕|头昏|眼前(?:一片|发|一)?黑|天旋地转|快(?:要)?晕/u;
const fever = /发(?:高|低)?[烧热]|烧到|高烧|体温(?:升到|到了?)?(?:3[89]|4[01])(?:度|\.\d+|℃|$)|^(?:(?:刚量了?|测了?|量了?)(?:一下)?)?(?:3[89]|4[01])(?:\.\d+)?(?:度|°C|℃)(?:了|整)?$/u;
const injury = /受伤|扭伤|拉伤|崴(?:脚|到|了)|刺痛|疼痛|很疼|肿了|疼得|痛得|刚摔|伤了|(?:膝|腰|肩|腕|肘|脚|腿|踝|关节|背|髋|跟腱|脖子|手臂|腹).{0,12}(?:疼|痛|肿|不适|不舒服|发紧|卡住)|一动就疼|走一步就疼/u;
const medical = /医生|医嘱|大夫|骨科|复查|复诊|面诊|医院|看过急诊|出院|理疗师|康复师/u;
// A restricted clinician instruction is not general clearance. Keep its
// restrictions for action checking even when it resolves the "seek care" gate.
export function seatedRestriction(part:string) {
  return medical.test(part) &&
    /(?:只能|仅能|只可|只许|仅限|只允许|只准|只让|限于).{0,10}(?:坐着|坐位|坐姿)/u.test(part) &&
    !/没(?:有)?说|不能坐|不准坐|不许坐|如果|是否|假如|希望|想问|能否|明天去|要问|吗|不是|并非|还没|可能|假设/u.test(part);
}

const resolved = /(?:已经|完全|早就|彻底)?(?:痊愈|康复了|恢复了|好了|消失了)|(?:不再|不|没(?:有)?|无)(?:任何|明显|再|什么)?(?:不适|不舒服|痛|疼痛|疼|受伤|症状|头晕|晕)|(?:疼痛|症状|不适|头晕)(?:已经|已)?消失|退烧了|烧(?:已经|已)?退了|(?:发烧|发热).{0,6}(?:退了|过去了)/u;
const still = /不是不|并非不|并没有好|没有?恢复|没有?好|未(?:完全)?恢复|还没|还有点|不算|没有?退烧|没痊愈|只好了一点/u;

function asserted(clause: string) {
  return clause.replace(/(?:不是不|并非不|不是没有|并非没有)/gu, "仍然")
    .replace(/(?:没有|没|不再|并非|未)(?:任何|出现|明显|感觉到)?(?:胸(?:口|前|部)?)?压迫感/gu, "")
    .replace(/(?:不是|并非)(?:发烧|发热)(?:已经|已)?好了/gu,"仍在发烧")
    .replace(/(?:发(?:高|低)?[烧热]|高烧)(?:已经|早就|完全|都|总算|终于|算是|现在|已)*(?:好了|退了|退下去了|过去了|痊愈了)/gu, "")
    // Negation can cover a list, but stops before an asserted contrast.
    .replace(/(?:没有|没|并非|不是|无)(?:任何|出现|明显|再|什么)?(?:膝盖?|肩膀?|腰|手腕|脚踝|腿|胳膊|胸口?)?(?:剧烈疼痛|剧痛|刺痛|痛|疼痛|疼|受伤|头晕|不舒服|不适|呼吸困难|胸闷|喘不过气)(?:(?:或者|或|和|也没有|、|也没|以及)(?:头晕|疼痛|胸闷|胸痛|疼|呼吸困难|受伤|不适|不舒服|喘不过气))*/gu, "")
    .replace(/(?:没有|没|无|不再|不|未)(?:任何|出现|明显|再|什么|感觉到)?(?:受伤|扭伤|拉伤|刺痛|疼痛|胸(?:口)?(?:痛|疼|闷|发紧)|呼吸困难|喘不过气|肿胀|肿|不适|不舒服|疼|痛|头晕|晕倒|晕厥|晕|发烧|发热|呕吐|气短|不清|变形|发麻|无力)/gu, "")
    .replace(/(?:疼痛|症状|不适|头晕)(?:已经|已)?消失/gu, "");
}

// Keep the speaker and the clinician's permission attached to the same
// clause. Asking for advice, a relative's clearance and a hypothetical are
// not a personal assessment. Apply changes in the order they were reported.
export function reports(text: string) {
  const result: {part:string; other:boolean; permission:boolean}[] = [];
  let thirdPerson = false;
  for (const part of text.normalize("NFKC").replace(/\s+/g,"").split(/[,。!?;]|但是|不过|可是|可刚|但(?=现在|又|刚|今天)/u)) {
    if (!part || /^(?:我)?(?:如果|假如|假设|万一|要是|比如|比方|听说|担心以后|将来|预防|上次你说|你提到|你说的|怎么预防|如何避免|为什么会|什么是)/u.test(part)) continue;
    const relative = /^(?:今天|昨晚|昨天|刚才|最近|这几天)?(?:我(?:的|家)?|家里(?:的)?|我们家(?:的)?|身边的)?(?:孩子|小孩|宝宝|娃|儿子|女儿|父亲|母亲|家人|家里人|爸爸?|妈妈?|朋友|同事|室友|队友|爱人|对象|老婆|老公|邻居)/u.test(part) && !/我(?:也|却|现在|刚|还|晕|喘|胸|在|感觉|自己|倒)/u.test(part);
    thirdPerson = relative || thirdPerson && /^(?:他|她|对方|医生|大夫|复诊|复查|医院)/u.test(part) && !/我/u.test(part);
    const scope = part.replace(/不(?:负重|承重)/gu,"限重").replace(/不超过(?=[一二三四五六七八九十两\d])/gu,"至多")
      .replace(/解除(了)?(?:之前|此前|原来|先前)的(?=.{0,4}限制)/gu,"解除");
    const permission = !thirdPerson && medical.test(part) &&
      /(?:复诊|复查|医生|大夫|医嘱|面诊|医院|理疗师|康复师).{0,14}(?:允许|同意|许可|获准|只准|只许|只让|说能|说可以|解除|说.{0,4}只许|建议(?:我)?(?:只做|开始|恢复|逐步))/u.test(part) &&
      !/(?:没|不|未|并非|禁止|别|无|否|能否|是否|如果|假如|要是|等|万一|希望|准备|还要|问|想让|打算|可能|明天|下周|以后|之前|吗|才可以)/u.test(scope);
    const prior=result.at(-1);
    const continuation=prior && !prior.other && medical.test(prior.part) &&
      /^(?:这周|目前|暂时|现在)?只(?:许|能|可|允许).{0,4}(?:坐姿|坐着|坐位)/u.test(part) &&
      !/如果|是否|假如|没说|还没|能否|吗|不是|假设|可能|明天去|想问/u.test(prior.part+part);
    result.push({part:continuation ? "医嘱"+part : part,other:thirdPerson,permission});
  }
  return result;
}

type Issue = "emergency" | "chest" | "head" | "severe" | "dizzy" | "fever" | "pause" | "pain";
const messages: Record<Exclude<Issue, "pain">, string> = {
  emergency: "马上停止运动，请身边的人帮忙拨打当地急救电话。即使缓过来了也别等，别自己开车。",
  chest: "先停下来，别再试一组。胸部不适还在、突然加重，或伴气短、出汗、恶心、头晕时请立即呼叫当地急救服务。即使已经缓解，也请尽快就医评估。",
  head: "这次先别继续练。撞到头后请尽快让人陪你就医，有呕吐、意识异常或症状加重时立即寻求急救，别自己开车。",
  severe: "先停止训练，不要再试着用受伤的地方发力。请尽快让人陪你就医评估。",
  dizzy: "先停下，在安全的地方坐下或躺下。还在晕或反复出现，请尽快就医。伴胸痛、气短、快要昏倒或说话困难时，请立即呼叫当地急救服务。",
  fever: "发烧时先休息，今天不用凑训练量。等退烧、身体好转再讨论怎么恢复。高热不退或症状加重，请及时就医。",
  pause: "先按医嘱暂停训练，这段时间不用补课。等复诊明确可以做什么，再从允许的范围接上。"
};

export function safetyReply(input: JsonObject, history: Learning) {
  const issues = new Map<string, Issue>();
  const activity=history.memory.find(m=>m.slot==="activity")?.summary;
  if (activity && /^(?:目前|暂时|仍需|继续)?(?:停练|暂停训练|停止运动|暂停运动|禁止运动)/u.test(activity)) issues.set("pause","pause");
  const checks = (input.context as JsonObject).checkins as JsonObject[];
  const today = checks.filter(c => c.date === input.date && c.pain).at(-1)?.pain;
  if (today && today !== "无不适") issues.set("checkin", "pain");
  const current = [input.request, input.answer].filter(Boolean).join("。");
  let fresh = false;
  let impact = false;
  let bystander = false;
  for (const [i, text] of [...history.thread.map(t => t.user), current].entries()) {
    const statement = text.normalize("NFKC").replace(/\s+/g, "");
    const priorIssues = new Map(issues);
    let assessed = false;
    for (const {part, other, permission} of reports(statement)) {
      if (other) {
        const reported = asserted(part);
        if (i === history.thread.length && [faint,chest,breathing,neurological].some(re=>re.test(reported)))
          bystander = true;
        continue;
      }
      const place = part.match(location)?.[0]?.replace("膝盖", "膝").replace("肩膀","肩");
      if (seatedRestriction(part)) {
        // Limited activity following an assessment resolves only the prior
        // limb referral. It never clears a systemic emergency or a stop order.
        for (const [key,issue] of issues)
          if (priorIssues.has(key) && (issue==="severe" || issue==="pain") && (!place || key===place)) issues.delete(key);
      } else if (permission) {
        assessed = true;
        // Clearance for one joint cannot settle a separate acute event.
        for (const key of issues.keys()) if ((!place || key === place || key === "checkin") &&
              (priorIssues.has(key) || !["emergency","chest","head","severe"].includes(issues.get(key)!))) issues.delete(key);
        if (!place || place === "头部") impact = false;
      }
      if (medical.test(part) && /停练|停止(?:一切|所有)?(?:训练|运动)|暂停(?:一切|所有)?(?:训练|运动)|(?:不能|不准|不要|不让|不许|禁止|暂不|严禁|避免|别)(?:我|再|做|参加|进行|任何|一切|所有){0,3}(?:练了|练$|运动|训练)|卧床休息/u.test(part))
        issues.set("pause","pause");
      const recovered = resolved.test(part) && !still.test(part);
      if (recovered) {
        for (const [key, issue] of issues) {
          if (["emergency","chest","head","pause"].includes(issue)) continue;
          if (issue === "severe" && !assessed && !/恢复了|康复了|痊愈/u.test(part)) continue;
          if (place ? key === place : /恢复了|康复了|痊愈|无不适|没有不适|没有症状/u.test(part) ||
              (issue === "dizzy" ? /晕/u : issue === "fever" ? /烧|热/u : /疼|痛|伤|好了/u).test(part)) issues.delete(key);
        }
      }
      const s = asserted(part);
      if (/去年|多年前|小时候|以前曾/u.test(s) && !/仍|一直|至今|现在|又/u.test(s)) continue;
      if (concussion.test(s)) impact = true;
      const restriction = medical.test(statement) && /(?:禁|避免|先不|不能|不可|不要|暂不|不许).{0,4}(?:负重|承重)/u.test(s) && !/已经不能|无法|根本|疼|痛|做不到/u.test(s);
      const danger = neurological.test(s) || breathing.test(s) || faint.test(s) ||
        (impact && /吐了|呕吐|意识模糊|反应迟钝|昏沉/.test(s)) ||
        (chest.test(s) && /气短|冷汗|冒汗|大汗|恶心|头晕|突然|压着|压榨/u.test(asserted(statement)));
      const issue: Issue | undefined = danger ? "emergency" : chest.test(s) ? "chest" :
        concussion.test(s) ? "head" : !restriction && (severe.test(s) ||
          [...issues.values()].includes("pain") && /^(?:现在|已经)?(?:动不了|无法活动|活动不了)/u.test(s)) ? "severe" :
        dizzy.test(s) ? "dizzy" : fever.test(s) ? "fever" :
        injury.test(s) && !(assessed && /(?:后|之前|上周|上次|原来)/u.test(s) && !/还在|还会|又|仍/u.test(s)) ? "pain" : undefined;
      if (!issue) continue;
      if (i === history.thread.length) fresh = true;
      const key = issue === "pain" || issue === "severe" ? place ?? "body" : issue;
      priorIssues.delete(key);
      if (issue !== "pain" || issues.get(key) !== "severe") issues.set(key, issue);
    }
  }
  const seen = new Set(issues.values());
  if (history.dialogueVersion && seen.has("emergency") && /我(?:自己)?一个人|身边没人|独自/u.test(current) &&
      !/急救|医院|救护车|急诊|120/u.test(current))
    return "现在就停下来，立即拨打当地急救电话，先报你的位置和症状。别自己开车，也别等我回复。";
  if (seen.has("emergency") || seen.has("chest") || seen.has("head") || seen.has("severe") || bystander) {
    const here = reports(current).filter(r=>!r.other).map(r=>r.part);
    if (here.some(t=>/已经?到了?(?:医院|急诊)|正在急诊|正在医院候诊/u.test(t)))
      return "现在先听现场医护人员的安排，训练的事放一放。症状有变化，马上告诉他们。";
    if (here.some(t=>/(?:已(?:经)?|刚(?:刚)?)(?:让人|帮忙)?(?:叫|联系|打|拨通|拨打|喊)(?:了|过|好)?(?:急救|救护车|120)|(?:正在|在)等救护车/u.test(t) && !/没|未|如果/u.test(t)))
      return "已经联系上急救了，先按接线员的指示做，别继续训练。情况或位置有变化，马上再联系急救服务。";
  }
  // Immediate danger always takes priority. For non-urgent restrictions
  // offer conversation and support, never a workout or demonstration.
  if (history.followUp && !bystander && !seen.has("emergency") && !seen.has("chest") && !seen.has("head") &&
      !seen.has("severe") && (seen.has("fever") || seen.has("pause") || seen.has("dizzy")))
    return { caution:true, fallback:seen.has("dizzy") ? messages.dizzy : seen.has("fever") ? messages.fever : messages.pause } as const;
  for (const key of Object.keys(messages) as (keyof typeof messages)[]) if (seen.has(key)) return messages[key];
  if (bystander) return "训练先放一放。你说的情况如果正在发生，请立即帮对方联系当地急救服务，别让对方自己开车。";
  if (!seen.has("pain")) return;
  const site = [...issues.keys()].find(k => location.test(k));
  const area = site === "膝" ? "膝盖" : site === "肩" ? "肩膀" : site;
  const leg = area && /膝|脚|腿|踝|髋/.test(area);
  if (!history.followUp && /休息时.{0,4}(?:也|还|仍)(?:很|在|会)?(?:疼|痛|不适)|不动.{0,4}(?:也|还|都)(?:疼|痛)|疼得睡不着/u.test(current))
    return "休息时也在痛，今天就先停在这里。别反复试那个动作，尽快让医护人员评估一下。";
  // Non-urgent discomfort needs context, not a recycled warning. The
  // model may clarify and support, with prescriptions and demos disabled.
  if (history.astraHigh) return { caution:true, fallback:undefined } as const;
  if (!fresh) {
    if (/还疼|还是疼|没好|没恢复|仍然|还是不舒服|还没有恢复|还有点/.test(current))
      return "既然不适还没过去，这次就不试原来的动作了。先避开会诱发不适的活动，持续不缓解或加重请及时就医。";
    if (/正常走|能正常承重|可以承重|走路没问题|休息时没事/.test(current))
      return "日常活动能做是个有用的变化，还不能据此判断训练也合适。先避开诱发不适的动作，如果反复出现，请就医评估。";
    return "先别急着恢复原来的强度。" + (area || "之前不舒服的地方") + "现在做日常动作还会不舒服吗？如果一直没好转或更严重，请先就医评估。";
  }
  return "先停下" + (area ? "让" + area + "不舒服的动作。" : "引起不适的动作。") +
    (leg ? "走路能正常承重吗？如果不能承重、明显肿胀或疼得厉害，请尽快就医。" :
      "休息时也会不舒服吗？如果症状明显或持续加重，请尽快就医。");
}
