"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const moves = require("../assets/motion/catalog.json");
const engine = require("node:fs").readFileSync(require.resolve("../assets/motion/renderer.js"), "utf8");
const { poseAt } = require("node:vm").runInNewContext(engine + "\nShenkRenderer");

test("timer reference frames and offline voice assets cover the exact local movement catalogue", () => {
  const fs = require("node:fs"), path = require("node:path");
  const root = path.join(__dirname, "../android-app/app/src/main/assets");
  const frames = path.join(root, "poses"), speech = path.join(root, "timer-voice");
  const lines = JSON.parse(fs.readFileSync(path.join(speech,"lines.json"),"utf8"));
  assert.deepEqual(fs.readdirSync(frames).sort(), moves.filter(m => m.animated).map(m => m.id+".webp").sort());
  for (const m of moves) {
    if (m.animated) assert.equal(fs.readFileSync(path.join(frames,m.id+".webp")).toString("ascii",8,12), "WEBP");
    for (const key of ["name_", "guide_", "next_"]) assert.ok(lines[key+m.id]?.trim(), key+m.id);
  }
  assert.deepEqual(fs.readdirSync(speech).sort(), ["lines.json", ...Object.keys(lines).map(k=>k+".mp3")].sort());
  for (const key of Object.keys(lines)) assert.ok(fs.statSync(path.join(speech,key+".mp3")).size>1024,key);
});
const sub = (a,b) => a.map((v,i) => v-b[i]);
const len = v => Math.hypot(...v);
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a];

test("catalogue has unambiguous local keys and complete guidance", () => {
  const ids = new Set(), titles = new Set();
  for (const m of moves) {
    assert.match(m.id, /^[a-z][a-z0-9_]{0,47}$/);
    assert(!ids.has(m.id));
    ids.add(m.id);
    for (const name of [m.title,...(m.legacy || [])]) {
      assert(!titles.has(name), name);
      titles.add(name);
    }
    assert.equal(m.cues.length, 3);
    assert.equal(m.points.length, 3);
    for (const text of [...m.cues,...m.points,m.hands,m.feet]) assert(text.length > 4, m.id);
  }
  assert.equal(ids.size, 63);
  for (const id of ["seated_ankle","seated_breath"]) {
    const m = moves.find(m=>m.id===id);
    assert.equal(m.equipment,"稳固椅子");
    assert.match(m.cues[0],/坐稳/);
    assert.doesNotMatch(m.cues.join(""),/站|起身/);
  }
  assert.equal(moves.filter(m=>m.animated).length, 40);
});

test("v2 keeps motion references optional on steps, days and adjusted snapshots", () => {
  const { $defs } = require("../contracts/v2/contract.schema.json");
  const refs = $defs.planAdjustment.properties.toSnapshot.properties;
  assert.equal($defs.routineStep.properties.movementId.$ref, "#/$defs/movementId");
  assert.equal($defs.dailyPlanItem.properties.movementIds.$ref, "#/$defs/movementIds");
  assert.equal(refs.movementIds.$ref, "#/$defs/movementIds");
  assert(!$defs.routineStep.required.includes("movementId"));
  assert(!$defs.dailyPlanItem.required.includes("movementIds"));
  assert(!("movementIds" in $defs.routineTemplate.properties));
  assert.equal($defs.movementIds.maxItems, 6);
});

test("101 samples per rig preserve segment lengths, ground contact and support anchors", () => {
  const errors={}
  for(const {id,animated} of moves){
   let dl=[0,0,0,0],min=[99,99,99,99]
   for(let i=0;i<=100;i++){
    const p=poseAt(id,i/100)
    assert(!JSON.stringify(p).includes('null'),id)
    for(const {h,k,a,sh,e,w,s} of p.limbs){
     const d=[len(sub(h,k))-44,len(sub(k,a))-43,len(sub(sh,e))-31,len(sub(e,w))-26]
     dl=dl.map((v,j)=>Math.max(Math.abs(d[j]),v))
     min=min.map((v,j)=>Math.min(v,[k[1]-5.32,a[1]-5.2,e[1]-4.4,w[1]-3.8][j]))
    }
   }
   if(Math.max(...dl)>1||Math.min(...min)<-1)errors[id]=(animated?'mov':'ref')+' '+dl.map(x=>x.toFixed(1)).join('/')+' min offset '+min.map(x=>x.toFixed(1)).join('/')
  }
  assert.deepEqual(errors,{})
  const near=(a,b,t=.001)=>assert(Math.abs(a-b)<t,[a,b])
  for(const m of moves){
   if(!m.animated)continue
   for(let f=0;f<=100;f++){
     const {wall,bench,limbs}=poseAt(m.id,f/100)
     for(const l of limbs){
       const {k,a,h,sh,e,w,finger}=l
       if(m.family==='推'||['kneeling','inclinehold','high','plank'].includes(m.id)){
         const end=['kneeling','kneepush'].includes(m.id)?k:a
         // Check the sagittal projection. The shoulder socket is naturally
         // lateral to the hip joint, so compare height and forward distance.
         const profile=v=>[v[0],v[1],0]
         near(len(cross(profile(sub(h,sh)),profile(sub(end,h))))/len(profile(sub(sh,end))),0)
         near(sh[2],19*l.s);near(h[2],9.6*l.s);near(end[2],9.6*l.s)
         if(m.id==='wallpush'){near(w[0]-wall,4);near(finger[1],1);near(a[1],9.2)}
         else {
           near(w[1]-(bench?.[1]||0),['plank','kneeling'].includes(m.id)?4.1:4.6)
           near(finger[0],-1)
           if(end===k)near(k[1],5.45)
           else{
             const {foot}=l
             near(a[1]-19.7*Math.sin(foot)-5.35*Math.cos(foot),0)
             near(a[0]-19.7*Math.cos(foot)+5.35*Math.sin(foot),68.2)
           }
           if(bench)assert(w[0]+22>bench[0]+18.3&&w[0]<bench[0]+22)
         }
         if(['plank','kneeling'].includes(m.id))near(e[0],sh[0])
         if(m.id==='push'||m.id==='kneepush'){
           assert(e[0]>sh[0])
           assert(Math.sign(e[2])===l.s)
         }
       }
       if(m.id==='wallsit'){
         near(a[1],9.2);near(wall-h[0],13.4)
         if(f>=28&&f<=72){near(h[1],53.6);near(k[0],a[0],1);near(k[1],h[1],2)}
       }
     }
   }
  }
});
