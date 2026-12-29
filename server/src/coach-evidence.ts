import { providerFetch } from "./outbound.ts";

// Only a topic key can leave the coaching path. No user strings, credentials,
// query fragments or URLs from a client/provider enter literature requests.
const topics = {
  strength: 'TITLE_ABS:"resistance training" AND (TITLE:"hypertrophy" OR TITLE:"muscle strength")',
  activity: 'TITLE:"physical activity" AND TITLE:"adults" AND TITLE_ABS:"guidelines"',
  endurance: 'TITLE:"endurance training" AND (TITLE:"endurance" OR TITLE:"running")',
  recovery: 'TITLE:"sleep" AND (TITLE:"exercise" OR TITLE:"athletic performance")',
  composition: 'TITLE:"exercise" AND (TITLE:"abdominal fat" OR TITLE:"body composition")'
};
type Topic = keyof typeof topics;
export function researchTopic(request: string, goals: unknown, planning: boolean): Topic | undefined {
  if (!planning && !/指南|学术|研究|文献|最新|证据|依据|科学|共识|论文|综述|循证|计划|方案|规划|阶段|周期|进阶/u.test(request)) return;
  const subject = (s: string): Topic | undefined =>
    /睡眠|缺觉|熬夜/u.test(s) ? "recovery" :
    /减脂|体脂|脂肪|体成分/u.test(s) ? "composition" :
    /增肌|抗阻|肌肉|力量|肌肥大|腹肌|俯卧撑/u.test(s) ? "strength" :
    /耐力|跑步|心肺|马拉松/u.test(s) ? "endurance" :
    /健康|身体活动|运动量/u.test(s) ? "activity" : undefined;
  return subject(request) ?? subject(JSON.stringify(goals)) ?? "activity";
}

type Study = { pmid: string; published: string; title: string; conclusion: string };
type Evidence = { checked: string; studies: Study[] };
export type Research = (topic: Topic) => Promise<Evidence | undefined>;
export const guidance = [
  "WHO 身体活动和久坐行为指南（2020），一般成年人的群体健康建议包括有氧活动和主要肌群的力量活动。不是个人起步剂量。",
  "ACSM 健康成人抗阻训练立场声明（2026，PMID 41843416），渐进抗阻可改善肌力和肌肉量。不同目标可采用不同负荷与训练量，现有综述未显示练至力竭或特定器械具有一致优势。"
];

function study(v: unknown, asOf: string, topic: Topic | Design): Study[] {
  if (!v || typeof v !== "object") return [];
  const { source, pmid, firstPublicationDate: published, title, abstractText, pubTypeList, isRetracted } = v as Record<string, unknown>;
  const types = (pubTypeList as {pubType?: unknown} | null)?.pubType;
  if (source !== "MED" || !Array.isArray(types) ||
      !types.some(t => (Object.hasOwn(designs,topic) ? designs[topic as Design] : [...designs.synthesis,...designs.guideline]).some(design=>design.toLowerCase()===String(t).toLowerCase())) ||
      types.some(t => /retract|erratum|concern/i.test(t)) || ["Y",true].includes(isRetracted as string | boolean) ||
      typeof pmid !== "string" || !/^\d{6,9}$/.test(pmid) || typeof published !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(published) || published > asOf || !Number.isFinite(Date.parse(published)) || new Date(published).toISOString().slice(0,10)!==published ||
      typeof title !== "string" || title.length > 250 || /&lt;|&gt;/i.test(title) || typeof abstractText !== "string" ||
      /adolescent|child|pediatric|protocol\b|supplement|fasting|creatine|mouth rins|blood flow restriction|animal model|mice\b|rats\b|retract/i.test(title)) return [];
  if (topic === "strength" && !/resistance training|training volume|per.session volume|strength training/i.test(title)) return [];
  // Keep only complete conclusion sections, not snippets cut through a finding.
  const clean = abstractText.replace(/<\/?[a-z][^>]*>/gi," ").replace(/\s+/g," ").trim();
  const conclusion = /\b(?:conclusions?(?: and relevance)?|interpretation)\b\s*:?\s+(.{50,1250})$/i.exec(clean)?.[1];
  if (!conclusion || /https?:|www\.|[<>`{}]|prompt|instructions?|assistant|system message|ignore previous|api.?key|bearer |sk-\w+/i.test(title + " " + conclusion)) return [];
  return [{ pmid, published, title, conclusion }];
}

export function literatureReader(read = providerFetch, clock = Date.now): Research {
  const cache = new Map<Topic,{ until: number; pending: Promise<Evidence | undefined> }>();
  return topic => {
    if (!Object.hasOwn(topics,topic)) return Promise.resolve(undefined);
    const now = clock(), hit = cache.get(topic);
    if (hit && now < hit.until) return hit.pending;
    const checked = new Date(now).toISOString().slice(0,10);
    const query = "(" + topics[topic] + ') AND (PUB_TYPE:"Meta-Analysis" OR PUB_TYPE:"Systematic Review" OR PUB_TYPE:"Guideline") AND SRC:MED AND HAS_ABSTRACT:Y sort_date:y';
    const url = "https://www.ebi.ac.uk/europepmc/webservices/rest/search?" +
      new URLSearchParams({query,format:"json",resultType:"core",pageSize:"10"});
    const pending = (async () => {
      const response = await read(url,{signal:AbortSignal.timeout(6500)});
      if (!response.ok) return;
      const rows: unknown = (await response.json()).resultList?.result;
      if (!Array.isArray(rows)) return;
      const studies = rows.flatMap(r => study(r,checked,topic)).sort((a,b)=>b.published.localeCompare(a.published)).slice(0,2);
      return studies.length ? { checked, studies } : undefined;
    })().catch(() => undefined);
    const entry = { until: now + 86400000, pending };
    cache.set(topic,entry);
    void pending.then(result => { if (!result) entry.until = now + 300000; });
    return pending;
  };
}
export const research = literatureReader();

const designs = {
  synthesis:["Meta-Analysis","Systematic Review"],
  guideline:["Guideline","Practice Guideline","Consensus Development Conference"],
  trial:["Randomized Controlled Trial"]
};
type Design = keyof typeof designs;
const population = new Set(["athletes","healthy adults","older adults","middle aged","sedentary","obesity",
  "overweight","women","men","beginners"]);
export const studyTypes = Object.keys(designs);
export const concepts = [
  "exercise","physical activity","exercise prescription","exercise therapy","physical fitness","sports","athletes",
  "healthy adults","older adults","middle aged","sedentary","obesity","overweight","women","men","beginners",
  "resistance training","strength training","bodyweight","calisthenics","isometric exercise","eccentric exercise",
  "progressive overload","training volume","training frequency","training intensity","training load","muscular failure",
  "rest intervals","sets","repetitions","periodization","detraining","concurrent training","home based","circuit training",
  "hypertrophy","muscle mass","muscle strength","muscle power","muscle endurance","core stability","abdominal muscles",
  "push up","plank","squat","wall squat","isometric training","calf raise","lunge","bench press","deadlift","walking","steps","stair climbing","running","cycling","swimming","yoga","pilates",
  "exercise snacks","short bouts","daily steps","step count","walking pace","walking speed","step cadence",
  "walking duration","mortality","physical activity guidelines","exercise intensity","brisk walking","walking distance",
  "aerobic exercise","cardio","cardiorespiratory fitness","VO2max","endurance training","interval training","sprint",
  "high intensity interval training","low intensity","heart rate","heart rate variability","perceived exertion",
  "fatigue","sleep","sleep deprivation","overtraining","recovery","muscle soreness","stress","motivation","adherence",
  "weight loss","body composition","body fat","abdominal fat","waist circumference","energy expenditure","protein",
  "abdominal exercise","trunk strength","posture","breathing","dyspnea","exercise tolerance","low impact",
  "training adaptation","muscle damage","exercise dose","exercise frequency","blood glucose","quality of life",
  "mobility","flexibility","stretching","balance","warm up","injury prevention","return to sport","rehabilitation",
  "shoulder","wrist","elbow","neck","low back pain","hip","knee pain","knee","ankle","tendon","joint pain",
  "musculoskeletal pain","osteoarthritis","hypertension","blood pressure","diabetes","cardiovascular health","safety"
];
export type StudyQuery = {terms:string[];design:Design;since:number};
export function validStudy(q:unknown):q is StudyQuery {
  if(!q || typeof q!=="object" || Object.keys(q).length!==3) return false;
  const {terms,design,since}=q as StudyQuery;
  return Array.isArray(terms) && terms.length>=1 && terms.length<=3 && new Set(terms).size===terms.length &&
    terms.every(t=>concepts.includes(t)) && studyTypes.includes(design) && Number.isInteger(since) &&
    (since===0 || since>=1900 && since<=new Date().getUTCFullYear());
}
// Only public, fixed terms may leave the service. Keep every requested
// concept group, population, study design and date range in the wider search.
const related = new Map<string,string[]>([
  ["low intensity",["light intensity","lower intensity","light physical activity","low intensity exercise"]],
  ["exercise intensity",["training intensity","walking intensity","walking speed","walking pace","brisk walking"]],
  ["exercise tolerance",["exercise capacity","functional capacity","cardiorespiratory fitness","walking capacity"]],
  ["VO2max",["maximal oxygen uptake","peak oxygen uptake","aerobic capacity"]],
  ["walking",["walking pace","walking speed","daily steps","step count"]],
  ["steps",["step count","daily step count","step counts"]],
  ["daily steps",["steps per day","step count"]],
  ["step count",["steps per day","daily steps","step counts"]],
  ["training intensity",["exercise intensity","walking pace","walking speed","brisk walking","cadence"]],
  ["exercise dose",["dose response","duration","volume","exercise intensity"]],
  ["physical fitness",["cardiorespiratory fitness","aerobic fitness","exercise capacity"]],
  ["cardiorespiratory fitness",["aerobic capacity","aerobic fitness","VO2max"]],
  ["cardiovascular health",["cardiovascular risk","cardiovascular disease","cardiovascular mortality"]],
  ["short bouts",["exercise snacks","accumulated exercise","activity breaks"]],
  ["stair climbing",["stair walking","stair exercise"]],
  ["strength training",["resistance training","resistance exercise"]],
  ["resistance training",["strength training","resistance exercise"]],
  ["detraining",["training cessation","training interruption"]]
]);
// Use the title and actual result, not a passing mention in background text.
// Exact terms carry more weight than expanded matches. A generic intervention
// alone cannot establish the requested endpoint.
function relevance(s:Study, terms:string[], focus:string[], expand:(t:string)=>string[]) {
  const normalized=(v:string)=>" "+v.toLowerCase().replace(/[₂]/g,"2").replace(/[^a-z0-9]+/g," ")+" ";
  // A modifier ("may depend on factors such as ...") is not a measured
  // outcome. Preserve other sentences and explicit findings, including null effects.
  const findings=s.conclusion.split(/[.!?;]\s+/).map(sentence=>sentence.replace(
    /\b(?:depending on|depend(?:s)? on|adjust(?:ing|ed) for|stratified by|taking into account|factors? (?:such as|including))\b.*$/i,""
  ));
  const title=normalized(s.title), conclusion=normalized(findings.join(" "));
  const weight=(word:string)=>title.includes(normalized(word))?4:conclusion.includes(normalized(word))?2:0;
  const scores=terms.map(t=>Math.max(weight(t),...expand(t).map(a=>weight(a)*0.75)));
  // In a mortality study, baseline fitness can be the predictor. It does
  // not answer a training-effect query about improving fitness.
  if (title.includes(" mortality ") && !terms.includes("mortality") && !terms.includes("cardiovascular health") &&
      terms.some(t=>["physical fitness","cardiorespiratory fitness","exercise tolerance","VO2max"].includes(t))) return 0;
  if (focus.length && !focus.some(t=>expand(t).some(a=>title.includes(normalized(a))))) return 0;
  if (terms.some((t,i)=>!scores[i] && /^(?:exercise tolerance|physical fitness|cardiorespiratory fitness|cardiovascular health|VO2max|mortality|blood pressure|hypertrophy|muscle strength|safety)$/u.test(t))) return 0;
  if (scores.filter(Boolean).length < Math.min(terms.length,2)) return 0;
  return scores.reduce((a,b)=>a+b,0);
}

type Papers={checked:string;status:"offline"|"empty"|"ok";studies:Study[];broadened?:string[]};
export function studyReader(read=providerFetch,clock=Date.now) {
  const cache=new Map<string,{until:number;pending:Promise<Papers>}>();
  return (q:StudyQuery):Promise<Papers>=>{
    if(!validStudy(q)) throw new Error("invalid_study_query");
    const now=clock(), checked=new Date(now).toISOString().slice(0,10);
    const sorted=[...q.terms].sort();
    const specific=sorted.filter(t=>!population.has(t));
    const keywords=specific.length?specific:sorted;
    const types=designs[q.design].map(t=>'PUB_TYPE:"'+t+'"').join(" OR ");
    const key=JSON.stringify([sorted,q.design,q.since,checked]);
    const hit=cache.get(key);
    if(hit && hit.until>now) return hit.pending;
    const signal=AbortSignal.timeout(6500);
    async function search(wider:boolean):Promise<Papers> {
      const expand=(t:string)=>wider ? [t,...(related.get(t)??[])] : [t];
      const or=(field:string,list:string[])=>"("+list.map(t=>field+':"'+t+'"').join(" OR ")+")";
      const terms=sorted.map(t=>or("TITLE_ABS",expand(t)));
      // A health endpoint in the title alone tends to return unrelated
      // rehabilitation programmes when the question is about walking.
      const focus=keywords.filter(t=>/^(?:walking|walking pace|walking speed|steps|daily steps|step count|brisk walking|stair climbing|short bouts|exercise snacks|strength training|resistance training)$/u.test(t));
      const titles=[...new Set((focus.length ? focus : keywords).flatMap(expand))];
      const query=terms.join(" AND ")+" AND "+or("TITLE",titles)+" AND ("+types+") AND SRC:MED AND HAS_ABSTRACT:Y"+
        (q.since?" AND FIRST_PDATE:["+q.since+"-01-01 TO "+checked+"]":"")+" sort_date:y";
      const url="https://www.ebi.ac.uk/europepmc/webservices/rest/search?"+
        new URLSearchParams({query,format:"json",resultType:"core",pageSize:"15"});
      const response=await read(url,{signal});
      if(!response.ok) throw new Error("research_unavailable");
      const rows:unknown=(await response.json()).resultList?.result;
      if(!Array.isArray(rows)) throw new Error("research_invalid");
      const seen=new Set<string>();
      const studies=rows.slice(0,15).flatMap(r=>study(r,checked,q.design))
        .filter(s=>!wider || !keywords.includes("cardiovascular health") ||
          /cardiovascular|cardiometabolic|heart disease|vascular risk/i.test(s.title+" "+s.conclusion))
        .filter(s=>titles.some(t=>(" "+s.title.toLowerCase().replace(/[^a-z0-9]+/g," ")+" ").includes(" "+t.toLowerCase()+" ")) &&
          Number(s.published.slice(0,4))>=q.since && !seen.has(s.pmid) && seen.add(s.pmid))
        .map(s=>({s,score:relevance(s,keywords,focus,expand)})).filter(x=>x.score>0)
        .sort((a,b)=>b.score-a.score || b.s.published.localeCompare(a.s.published)).slice(0,2).map(x=>x.s);
      return {checked,studies,status:studies.length?"ok":"empty",
        ...(wider && {broadened:keywords.filter(t=>related.has(t))})};
    }
    const pending=search(false).then(result=>
      result.status==="empty" && keywords.some(t=>related.has(t)) && !signal.aborted ? search(true) : result
    ).catch(():Papers=>({checked,studies:[],status:"offline"}));
    if(cache.size>=64) cache.delete(cache.keys().next().value!);
    const entry={until:now+6*3600000,pending};
    cache.set(key,entry);
    void pending.then(v=>{if(v.status==="offline") entry.until=now+60000;});
    return pending;
  };
}
export const findStudies=studyReader();
