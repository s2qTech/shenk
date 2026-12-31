import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import '../assets/motion/renderer.js'
import '../assets/motion/ink.js'
const source=path=>readFileSync(new URL(path,import.meta.url))
const moves=JSON.parse(source('../assets/motion/catalog.json'))
const poses=moves.filter(m=>m.animated)
const {ShenkInk:ink,ShenkRenderer:rig}=globalThis
const find=id=>poses.find(m=>m.id===id)

test('Web and the offline Android studio package the same ink projection',()=>{
  const html=source('../index.html').toString()
  assert.match(html,/motion\/renderer\.js[\s\S]+motion\/ink\.js/)
  const kit=source('../android-app/core/model-domain/build.gradle.kts').toString()
  for (const f of ['motion/ink.js','motion/renderer.js','motion/catalog.json','motion/art/*.png'])assert.ok(kit.includes(f))
  const view=source('../android-app/app/src/main/java/io/s2qtech/shenk/MovementStudio.kt').toString()
  assert.match(view,/ShenkInk\.startStudio/)
  assert.doesNotMatch(view,/ShenkRenderer\.startStudio/)
  for(const glyph of ['squat','march','stretch','wallpush','plank','walk'])assert.ok(source('../assets/motion/art/'+glyph+'.png').length>1000)
})
test('36 moving poses, 4 genuine static holds, 23 unmodified step guides',()=>{
  assert.equal(poses.length,40)
  assert.equal(moves.length-poses.length,23)
  assert.equal(poses.filter(m=>ink.hold(m.id)).length,4)
  for(const m of poses){
    const frames=Array.from({length:24},(_,i)=>JSON.stringify(rig.poseAt(m.id,i/24)))
    assert.equal(ink.hold(m.id),new Set(frames).size===1,m.id)
  }
  assert.equal(ink.hold('wallsit'),false)
  assert.equal(ink.hold('wallsit',true),true)
  assert.equal(ink.hold('wallslide',true),false)
})
function fixture(){
  let transform,arcs=[],lines=[],balance=0
  const check=(...numbers)=>assert.ok(numbers.every(Number.isFinite),'invalid geometry')
  const ctx={
    save(){balance++},restore(){balance--},clearRect(){arcs=[];lines=[]},
    setTransform(...matrix){check(...matrix);transform=matrix},
    beginPath(){},closePath(){},fill(){},stroke(){},
    arc(...args){check(...args);assert.ok(args[2]>0);arcs.push(args.slice(0,3))},
    lineTo(...args){check(...args);lines.push(args)},moveTo:check
  }
  return {
    canvas:{width:490,height:438,getContext:key=>{assert.equal(key,'2d');return ctx}},
    capture:()=>{assert.equal(balance,0);assert.ok(arcs.length>5);assert.ok(transform[0]>0);return {transform,arcs,lines}}
  }
}
test('Camera keeps a fixed scale and origin through each exercise and all five presets are finite',()=>{
  const {canvas,capture}=fixture()
  const draw=ink.createRenderer(canvas)
  for(const m of poses){
    draw(m.id,m.phase)
    const ref=capture()
    for(const phase of [0,.16,.5,.86,1]){
      draw(m.id,phase)
      const f=capture()
      assert.deepEqual(f.transform,ref.transform,m.id)
    }
    for(const view of [ink.focusView(m.id,'hands'),ink.focusView(m.id,'feet'),
       {yaw:Math.PI/2,elevation:.16},{yaw:0,elevation:0,alignment:true},{yaw:-2.35,elevation:1.27}]){
      draw(m.id,m.phase,view)
      assert.notDeepEqual(capture(),ref,m.id)
    }
  }
})
function playback(t){
  const work=new Map(),listeners=new Map()
  let id=0,observer,disconnected=false
  const install=(key,value)=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key]})
  }
  install('document',{hidden:false,addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)})
  install('IntersectionObserver',class{constructor(f){observer=f}observe(){}disconnect(){disconnected=true}})
  install('requestAnimationFrame',fn=>{work.set(++id,fn);return id})
  install('cancelAnimationFrame',n=>work.delete(n))
  return {
    tick(ms){const fns=[...work.values()];work.clear();fns.forEach(fn=>fn(ms))},
    visible:b=>observer([{isIntersecting:b}]),
    hidden:b=>{document.hidden=b;listeners.get('visibilitychange')()},
    pending:()=>work.size,
    verify(){assert.equal(work.size,0);assert.equal(listeners.size,0);assert.ok(disconnected)}
  }
}
test('Scrubbing pauses. Rotation, detail, angle and reset preserve that phase. Half-speed, backgrounding and disposal work',t=>{
  const driver=playback(t),{canvas,capture}=fixture()
  let q
  const s=ink.startStudio(canvas,find('squat'),false,v=>{q=v})
  driver.tick(100);assert.equal(q,find('squat').phase);assert.equal(driver.pending(),0)
  s.play(true);driver.tick(120);driver.tick(160)
  const delta=q-find('squat').phase
  assert.ok(delta>0)
  s.speed(.5);const old=q;driver.tick(200);assert.ok(Math.abs(q-old-delta*.5)<1e-9)
  s.seek(.47);driver.tick(230);const still=capture()
  s.turn(.5,.21);assert.notDeepEqual(capture(),still);driver.tick(260)
  s.focus('hands');driver.tick(290);assert.notDeepEqual(capture(),still)
  s.focus('full');s.angle(0,0);driver.tick(320);assert.notDeepEqual(capture(),still)
  s.reset();driver.tick(350);assert.deepEqual(capture(),still);assert.equal(q,.47);assert.equal(driver.pending(),0)
  s.play(true);driver.tick(380);driver.visible(false);driver.tick(420);assert.equal(driver.pending(),0)
  driver.visible(true);driver.tick(3180);assert.equal(q,.47)
  driver.hidden(true);driver.tick(3260);assert.equal(driver.pending(),0)
  driver.hidden(false);driver.tick(8000);assert.equal(q,.47)
  s.dispose();driver.verify()
})
test('Static holds need no animation frames between view changes',t=>{
  const driver=playback(t),{canvas,capture}=fixture()
  const s=ink.startStudio(canvas,find('plank'),true)
  driver.tick(100);const still=capture();assert.equal(driver.pending(),0)
  driver.hidden(true)
  s.turn(.62,.21);const rotated=capture();assert.notDeepEqual(rotated,still)
  s.angle(0,0);assert.notDeepEqual(capture(),rotated)
  driver.hidden(false);driver.tick(125);assert.notDeepEqual(capture(),still)
  assert.equal(driver.pending(),0);s.dispose();driver.verify()
})
