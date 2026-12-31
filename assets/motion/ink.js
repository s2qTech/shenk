// Orthographic projection of the existing 3-D exercise rig. The pose and contact
// constraints still come from assets/motion/renderer.js. No app state is read.
(function(root){
  'use strict'
  const {sin,cos,min,max,hypot,abs,PI}=Math
  const TAU=PI*2
  const X=[1,0,0],Y=[0,1,0],Z=[0,0,1]
  const add=(a,b,s=1)=>[a[0]+b[0]*s,a[1]+b[1]*s,a[2]+b[2]*s]
  const sub=(a,b)=>add(a,b,-1)
  const mix=(a,b,t)=>add(a,sub(b,a),t)
  const len=v=>hypot(...v)
  const unit=a=>a.map(x=>x/(len(a)||1))
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
  const plane=(axis,ref)=>unit(add(ref,axis,-dot(ref,axis)))
  const clamp=(x,a=0,b=1)=>min(b,max(a,x))
  const INK='#070708', REAR='#3b3b3f', ACCENT='#ff4a1a', PAPER='#ffffff'
  const group=s=>new Set(s.split(' '))
  const legs=group('wallsit wallslide squat half chair sumo split splitdb')
  const prone=group('plank high kneeling inclinehold push kneepush benchpush counter widepush narrowpush shouldertap bird armreach legreach')
  const press=group('push kneepush widepush narrowpush wallpush counter benchpush')
  const supine=group('bridge floorpress deadbug')
  const connected=group('wallsit wallslide squat half chair wallpush high plank kneeling inclinehold calfwall')
  const trunk=group('hinge rdl row flyback')
  const standing=group('lateral press curl sumo armcircle chest')
  const step=group('knee march')
  const pose=(id,q)=>root.ShenkRenderer.poseAt(id,q)
  const shoulder=r=>mix(r.limbs[0].sh,r.limbs[1].sh,.5)
  function headOf(r) {
    const center=add(add(shoulder(r),r.head,28.1),r.look,groupArms.has(r.id)?-5.1:r.wall>0?6.85:2.7)
    if(r.wall<0)center[0]=max(r.wall+18.5,center[0])
    center[1]=max(center[1],13.9)
    return center
  }
  const footPoint=(l,d,h,z=0)=>add(add(add(l.a,[-cos(l.foot),-sin(l.foot),0],d),[-sin(l.foot),cos(l.foot),0],h),Z,z)
  function homeView(id){
    let yaw=0, elevation=0
    if(standing.has(id)) yaw=PI/2
    else if(id==='widepush'||id==='narrowpush') {yaw=.68;elevation=.18}
    else if(id==='shouldertap') {yaw=-.82;elevation=.19}
    else if(id==='floorpress') {yaw=-.56;elevation=.29}
    else if(groupArms.has(id)) {yaw=-.24;elevation=.29}
    else if(id==='legreach'||id==='deadbug') {yaw=.24;elevation=.12}
    else if(id==='row'||id==='rdl'||id==='splitdb'||id==='hinge') {yaw=.37;elevation=.09}
    if(id==='flyback'){yaw=-1.24;elevation=.32}
    if(id==='chest'){yaw=1.22;elevation=.34}
    if(id==='armcircle'){yaw=1.08;elevation=.39}
    if(id==='press'||id==='curl'){yaw=1.06;elevation=.08}
    return {yaw,elevation,focus:'full',alignment:false}
  }
  // All camera fits use the full cycle. Fitting a single frame would make a
  // stationary wall, bench or planted foot travel when a knee flexes.
  const envelopes=new Map()
  function envelope(id){
    if(envelopes.has(id))return envelopes.get(id)
    const samples=[]
    for(let i=0;i<32;i++){
      const r=pose(id,i/32)
      samples.push([headOf(r),14],[r.hip,12])
      for(const l of r.limbs){
        samples.push([l.k,8],[l.a,6],[l.sh,8],[l.e,7],[l.w,5],[footPoint(l,17,-5),4],
          [add(l.w,l.finger,l.weight?6:12),l.weight?14:5])
      }
      if(r.wall)samples.push([[r.wall,0,0],0])
      if(r.bench||r.seat){
        const [x,h,z]=r.bench||r.seat
        for(const sign of [-1,1])samples.push([[x+sign*20,h,z*.42],2],[[x+sign*20,0,-z*.42],2])
      }
    }
    envelopes.set(id,samples)
    return samples
  }
  function basis(yaw,elevation){
    // The same handedness as the marks on the Today screen. Forward is right.
    const horizontal=[-cos(yaw),0,-sin(yaw)]
    const depth=[-sin(yaw)*cos(elevation),sin(elevation),cos(yaw)*cos(elevation)]
    const down=cross(depth,horizontal)
    return {depth,project:v=>[dot(v,horizontal),dot(v,down),dot(v,depth)]}
  }
  function frame(id,B,w,h){
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
    for(const [point,radius] of envelope(id)){
      const [x,y]=B.project(point)
      left=min(left,x-radius);right=max(right,x+radius)
      top=min(top,y-radius);bottom=max(bottom,y+radius)
    }
    const span=max(right-left,bottom-top)
    const pad=span*.063
    const scale=min(w/(right-left+max(34,2*pad)),h/(bottom-top+2*pad))
    return {x:(left+right)*.5,y:(top+bottom)*.5,scale}
  }
  // A single ink contour is swept along a projected bone chain. Circular
  // tangents join changing radii and fillets soften elbows without moving
  // contact points. All strokes are recalculated on orbit and at each pose.
  function artist(ctx){
    function disk(x,y,r,col){
      ctx.fillStyle=col;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill()
    }
    function path(points,color,width=0){
      ctx.beginPath()
      points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y))
      if(width){
        ctx.strokeStyle=color;ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=width;ctx.stroke()
      }else{ctx.closePath();ctx.fillStyle=color;ctx.fill()}
    }
    function brush(color,points,inset=0){
      const pts=[]
      for(let i=0;i<points.length;i++){
        const [x,y,r,bend]=points[i]
        if(!bend||!i||i===points.length-1){pts.push([x,y,r+inset]);continue}
        const at=([u,v,t])=>{
          const k=min(.48,bend/max(.001,hypot(x-u,y-v)))
          return [x+(u-x)*k,y+(v-y)*k,r+(t-r)*k]
        }
        const a=at(points[i-1]),b=at(points[i+1])
        for(let j=0;j<=7;j++){
          const t=j/7,p=(1-t)**2,q=t*t
          pts.push([x+(a[0]-x)*p+(b[0]-x)*q,y+(a[1]-y)*p+(b[1]-y)*q,r+inset+(a[2]-r)*p+(b[2]-r)*q])
        }
      }
      ctx.fillStyle=color;ctx.beginPath()
      for(let i=1;i<pts.length;i++){
        const [x,y,r]=pts[i-1],[u,v,s]=pts[i]
        const a=u-x,b=v-y,d=hypot(a,b)
        if(d<=abs(r-s)+1e-5){
          const [cx,cy,cr]=r>s?pts[i-1]:pts[i]
          ctx.moveTo(cx+cr,cy);ctx.arc(cx,cy,cr,0,TAU)
          continue
        }
        const phi=Math.atan2(b,a),da=Math.acos((r-s)/d)
        ctx.moveTo(x+r*cos(phi-da),y+r*sin(phi-da))
        ctx.arc(u,v,s,phi-da,phi+da)
        ctx.arc(x,y,r,phi+da,phi-da+TAU)
        ctx.closePath()
      }
      ctx.fill()
    }
    return {path,disk,brush}
  }
  function handAxes(r,l){
    const f=unit(l.finger),floor=r.bench?.[1]||0
    const wall=r.wall<0&&abs(l.w[0]-r.wall-4)<.5
    const bearing=wall||(!l.weight&&abs(l.w[1]-floor-4.35)<.8&&f[1]<=.03)
    const normal=wall?X:Y
    const z=bearing?unit(cross(normal,f)):plane(f,abs(dot(f,l.side))>.95?(abs(f[0])>.95?Y:X):l.side)
    const back=unit(cross(f,z))
    const at=(t,side=0,h=0)=>{
      const v=add(add(add(l.w,f,t),z,side*l.s),back,h)
      if(!bearing)return v
      const pad=1+2.3*clamp((10-t)/10)
      return add(v,normal,(wall?r.wall:floor)+pad-dot(normal,v)+h)
    }
    return {at,bearing,f,z,wall}
  }
  function terrain(r,view,project,draw){
    const {path}=draw
    const line=(a,b,c,r)=>path([project(a),project(b)],c,r)
    const side=abs(sin(view.yaw)),flat=side<.015&&abs(view.elevation)<.03
    const bench=r.seat||r.bench
    if(r.wall){
      // The wall meets the ink back at its actual drawn thickness.
      const x=r.wall>0?r.wall-3:r.wall, h=x<0?184:164, gap=34
      if(!flat){
        const wall=[[x,0,-gap],[x,h,-gap],[x,h,gap],[x,0,gap]]
        path(wall.map(project),'#f2f2f3')
        line(wall[0],wall[1],'#dadadc',1.15)
        line(wall[2],wall[3],'#dadadc',1.15)
      }
      const edge=sin(view.yaw)*x>0?gap:-gap
      line([x,0,edge],[x,h,edge],flat?INK:'#858588',flat?3.1:1.8)
    }
    if(bench){
      const [x,y,depth]=bench
      const z=depth*.44,inner=y-3,half=20
      const at=(u,v,w)=>[x+u,v,w]
      for(const k of [-z,z]){
        if(flat&&k===-z)continue
        for(const b of [-15,15]){
          line(at(b,inner,k),at(b,1.75,k),k===-z?'#c8c8ca':'#87878b',3.7)
        }
      }
      if(!flat)path([at(-half,y,-z),at(half,y,-z),at(half,y,z),at(-half,y,z)].map(project),'#d8d8da')
      line(at(-half,y-2.2,z),at(half,y-2.2,z),'#66666a',4.4)
    }
    const feet=r.limbs.map(l=>l.a[0])
    const [lo,hi]=[min(...feet)-27,max(...feet)+15]
    const start=prone.has(r.id)&&!r.bench?r.limbs[0].w[0]-22:r.wall<0?r.wall:lo
    const finish=supine.has(r.id)?headOf(r)[0]+17:r.wall>0?r.wall-3:hi
    if(flat&&(r.wall||bench||prone.has(r.id)||supine.has(r.id))){
      line([min(start,bench?bench[0]-23:start),0,0],[max(finish,bench?bench[0]+23:finish),0,0],'#d6d6d9',1.18)
    }
  }

  function createRenderer(canvas){
    const ctx=canvas.getContext('2d')
    const drawing=artist(ctx)
    const {path,brush,disk}=drawing
    let fit,previous
    return function render(id,q,view=homeView(id)){
      const w=canvas.width,h=canvas.height,r=pose(id,q),focus=view.focus||'full'
      const B=basis(view.yaw,view.elevation)
      const {project:P,depth}=B
      const hand=focus==='hands',feet=focus==='feet',detail=hand||feet
      const {hip,up,front}=r
      const spine=shoulder(r)
      const [far,near]=dot(depth,r.across)>=0?r.limbs:r.limbs.slice().reverse()
      // The camera follows the same wrist or ankle through a full orbit.
      const active=r.limbs[hand&&groupArms.has(id)?0:1]
      const sig=[id,w,h,view.yaw,view.elevation].join(':')
      if(!detail&&sig!==previous){fit=frame(id,B,w,h);previous=sig}
      let camera=fit
      if(detail){
        const center=hand?add(active.w,active.finger,active.weight?4:6.75):footPoint(active,5,3)
        const [x,y]=P(center)
        camera={x,y,scale:hand?min(w/51,h/39):min(w/59,h/49)}
      }
      const {x,y,scale}=camera
      const pt=(p,radius,bend)=>{const [u,v]=P(p);return [u,v,radius,bend]}
      ctx.save()
      ctx.clearRect(0,0,w,h)
      ctx.setTransform(scale,0,0,scale,w/2-x*scale,h/2-y*scale)
      if(!detail)terrain(r,view,P,drawing)
      const lateral=abs(dot(depth,r.across))
      const frontView=1-lateral
      const profile=lateral>.999
      const symmetrical=!asym.has(id)
      const line=(p,t,col,width)=>path([P(p),P(t)],col,width)
      const single=profile&&connected.has(id)&&!detail
      let contour
      function leg(l,col){
        const {a,h,k}=l
        const chain=[pt(h,9.21,15.1),pt(mix(h,k,.56),8.48,12),pt(k,7.65,13.2),pt(mix(k,a,.41),6.13,10),pt(a,4.74)]
        if(single)contour=chain.reverse()
        else brush(col,feet?chain.slice(2):chain)
        // The sole stays at ground level in a squat and pivots at the toe
        // during a push. Leave the trainer tread and shoelaces out of view.
        const shoe=(d,y)=>footPoint(l,d,y)
        if(kneel.has(id)){
          // When kneeling the instep, rather than the sole, faces down.
          // Keep the line of the shin and let the toes trail it.
          brush(col,[pt(a,4.76),pt(shoe(8,2.5),3.58,4),pt(shoe(18,5.32),2.4)])
          if(feet){
            const [x,y]=P(a)
            disk(x,y,1.15,PAPER);disk(x,y,.73,ACCENT)
            if(a[1]<=8)line([a[0]-33,0,a[2]],[a[0]+38,0,a[2]],'#bdbdc2',.22)
          }
          return
        }
        const sole=[pt(shoe(-1.3,-4.68),4.51),pt(shoe(5,-5.55),3.64,3.5),pt(shoe(13.5,-6.68),2.47,3),pt(shoe(17.92,-7),2.14)]
        brush(col,[pt(a,4.74),pt(shoe(-.72,-4.68),4.5),pt(shoe(5,-5.44),3.68)])
        brush(col,sole)
        if(feet){
          const heel=shoe(-4.5,-9.13),toe=shoe(18.61,-9.13)
          const support=heel[1]<1.2?heel:toe
          const halfWidth=abs(heel[1]-toe[1])<5?11.25:3.25
          const c=halfWidth>5?mix(heel,toe,.5):support
          if(support[1]<3.2){
            line([c[0]-35,0,c[2]],[c[0]+35,0,c[2]],'#bdbdc2',.22)
            line([c[0]-halfWidth,0,c[2]],[c[0]+halfWidth,0,c[2]],ACCENT,.79)
          }
          const [x,y]=P(a)
          disk(x,y,1.15,PAPER);disk(x,y,.73,ACCENT)
        }
      }
      function weight(l,col,f){
        const grip=add(l.w,f,5.5)
        const bar=plane(f,sideWeight.has(id)?X:Z)
        line(add(grip,bar,-10),add(grip,bar,10),'#76767b',3.1)
        for(const sign of [-1,1]){
          const a=add(grip,bar,7.6*sign),b=add(grip,bar,11.8*sign)
          const [x,y]=P(mix(a,b,.5))
          if(abs(dot(bar,depth))>.86){
            disk(x,y,7.3,PAPER);disk(x,y,6.35,col);disk(x,y,1.43,ACCENT)
          }else{
            const major=unit(cross(bar,depth))
            const corners=[add(a,major,5.6),add(b,major,5.6),add(b,major,-5.6),add(a,major,-5.6)]
            path(corners.map(P),col)
            const end=corners.map(P);end.push(end[0]);path(end,col,2.63)
          }
        }
      }
      function palm(l,col,parts){
        const {at,bearing,f,wall}=parts
        if(l.weight){
          const center=add(l.w,f,4.55)
          brush(col,[pt(l.w,3.85),pt(center,5.1)])
          weight(l,col,f)
          if(hand)for(let digit=-1;digit<=1;digit++){
            const a=add(add(l.w,f,3),parts.z,2.1*digit)
            line(a,add(a,f,3.6),PAPER,.42)
          }
          return
        }
        if(!hand){
          const to=at(bearing?13:9)
          brush(col,[pt(l.w,4.91),pt(at(5),bearing?3.51:4.77,4),pt(to,bearing?1.93:4.54)])
          return
        }
        // Splayed fingertips on the support plane. The opposing thumb has
        // its own direction in 3-D, so the hand turns with the exercise.
        brush(col,[pt(l.w,3.35),pt(at(5),3.95,2.8),pt(at(7.18),3.37)])
        const surfaceNormal=wall?X:Y
        const flat=abs(dot(surfaceNormal,depth))<.23
        const mark=point=>{
          if(!flat&&bearing)disk(...P(point).slice(0,2),.54,ACCENT)
        }
        for(let j=0;j<4;j++){
          const side=(j-1.5)*2.22
          const length=[16.72,18.15,17.19,14.83][j],spread=[-1.63,-.37,.92,2.32][j]*(bearing?1.18:.55)
          const tip=at(length-.7,side+spread,bearing?0:-1.3)
          brush(col,[pt(at(6.1,side*.76),1.41),pt(at(9.7,side+spread*.22),1.08,1.15),pt(tip,j===3?.82:.9)])
          mark(tip)
        }
        const thumb=at(bearing?9.18:10.46,bearing?-9.14:-6.74)
        brush(col,[pt(at(2.7,-1.8),2.18),pt(at(5.68,-4.63),1.76,1.84),pt(at(6.97,-7.3),1.32,1.47),pt(thumb,1.06)])
        mark(thumb)
        const [u,v]=P(l.w)
        disk(u,v,1.02,PAPER);disk(u,v,.66,ACCENT)
        if(bearing&&flat){
          const h=wall?r.wall:r.bench?.[1]||0
          const contact=at(6)
          const base=wall?[h,contact[1],contact[2]]:[contact[0],h,contact[2]]
          line(add(base,f,-7.5),add(base,f,4.8),ACCENT,.73)
        }
      }
      function arm(l,col,frontLayer=false){
        const {sh,e,w}=l
        const parts=handAxes(r,l)
        const chain=[pt(sh,6.97),pt(mix(sh,e,.54),6.39,8.2),pt(e,5.85,14.5),pt(mix(e,w,.53),5.46,9.4),pt(w,hand?3.5:4.92)]
        if(hand){
          // In a contact close-up, stop at the forearm. Do not let the
          // projected upper arm or the wall cover the hand.
          brush(col,chain.slice(2))
          palm(l,col,parts)
          return
        }
        if(frontLayer&&(!profile||crossed.has(id))){
          // A slim negative-space cut on crossings, never a mechanical
          // joint circle or a faux bevel at the shoulder.
          brush(PAPER,[pt(mix(sh,e,.3),4.81),...chain.slice(1)],1.55)
        }
        if(single){
          // Follow a continuous contour from the planted ankle, through
          // the hips and shoulders, to the hand. Keep the base stationary.
          brush(col,[...contour,pt(add(mix(hip,sh,.47),front,-.61),9.32,17),pt(sh,8.03,15),...chain.slice(1)])
        }else brush(col,chain)
        palm(l,col,parts)
      }
      function torso(){
        const top=add(spine,up,-.76)
        const root=add(hip,front,-.36)
        const core=[pt(root,9.66+frontView*3.83),pt(add(mix(root,top,.38),front,-.44),9.28+frontView*2.47,16),
          pt(add(mix(root,top,.76),front,.77),9.12+frontView*4.41,13),pt(top,8.85+frontView*4.21)]
        brush(INK,core)
        // In profile, keep a single smooth pen stroke across both hips.
        if(!profile){
          brush(INK,[pt(far.sh,6.98),pt(top,9.21,15),pt(near.sh,6.98)])
          brush(INK,[pt(far.h,8.88),pt(root,9.6,9),pt(near.h,8.88)])
        }
      }
      if(detail){
        if(hand)arm(active,INK)
        else leg(active,INK)
        ctx.restore()
        return
      }
      const showBack=!symmetrical||!profile
      const color=lateral<.23&&symmetrical?INK:REAR
      if(showBack){
        leg(far,color)
        arm(far,color)
      }
      if(!single)torso()
      leg(near,INK)
      arm(near,INK,true)
      const [hx,hy]=P(headOf(r))
      disk(hx,hy,15.52,PAPER)
      disk(hx,hy,13.55,INK)
      if(view.alignment)align(drawing,P,r,near)
      else if(view.heat!==false&&view.focus==='full')accent(drawing,P,r,near,far,camera,w,h)
      ctx.restore()
    }
  }
  const groupArms=group('bird armreach')
  const sideWeight=group('rdl row splitdb lateral flyback')
  const asym=group('march knee deadbug bird armreach legreach split splitdb shouldertap')
  const crossed=group('march knee push benchpush kneepush counter widepush narrowpush hinge bridge split row rdl splitdb curl calf squat half chair')
  function align(draw,P,r,l){
    let joints
    if(legs.has(r.id)||trunk.has(r.id))joints=[l.sh,l.h,l.k,l.a]
    else if(press.has(r.id)||prone.has(r.id))joints=[l.sh,l.h,kneel.has(r.id)?l.k:l.a]
    else if(supine.has(r.id))joints=[l.sh,l.h,l.k]
    else if(step.has(r.id)||r.id.startsWith('calf'))joints=[l.h,l.k,l.a]
    else joints=[l.sh,l.e,l.w]
    const positions=joints.map(P)
    draw.path(positions,PAPER,1.04)
    for(const [x,y] of positions){draw.disk(x,y,2.34,PAPER);draw.disk(x,y,1.65,ACCENT)}
  }
  const kneel=group('kneepush kneeling bird armreach legreach')
  // Mirror the three short marks by the knee on Today. Use them only
  // for actions where the target is unambiguous throughout a full cycle.
  const markedCore=group('push high plank kneeling bird armreach legreach')
  function accent(draw,P,r,near,far,camera,width,height){
    const id=r.id
    let from,dx=0,dy=-1,offset=18
    if(legs.has(id)||id==='knee'){
      from=P(near.k)[0]>P(far.k)[0]?near.k:far.k;dx=1;dy=-.12;offset=15.6
    }else if(id==='wallpush'){
      from=near.e;dx=-.42;dy=1;offset=13.2
    }else if(markedCore.has(id)){
      from=mix(r.hip,shoulder(r),id==='push'?.82:.34)
    }else return
    const [x,y]=P(from),phi=Math.atan2(dy,dx)
    const room=([a,b])=>abs(a-camera.x)<width/(2*camera.scale)-3&&abs(b-camera.y)<height/(2*camera.scale)-3
    const point=(d,a)=>[x+cos(a)*d,y+sin(a)*d]
    const lines=[]
    for(let i=-1;i<=1;i++){
      const rad=phi+.46*i,dist=offset+(i?.6:0)
      const a=point(dist,rad),b=point(dist+(i?8.46:10.85),rad)
      if(!room(b))return
      lines.push([[...a,2.1],[...b,1.95]])
    }
    for(const line of lines)draw.brush(ACCENT,line)
  }

  function focusView(id,focus){
    if(focus==='full')return homeView(id)
    const wall=id==='wallpush'||id==='calfwall'
    const weights=!!pose(id,0).limbs[0].weight
    const [yaw,elevation]=focus==='feet'?[.28,.11]:wall?[-1.42,.61]:weights?[.44,.2]:prone.has(id)?[.72,1.06]:[.67,.86]
    return {focus,yaw,elevation,alignment:false,heat:false}
  }

  // These four catalog poses are intentionally invariant. A wall sit also
  // uses its held key pose in the timer, keeping entry and exit in the demo.
  const supports=group('plank high kneeling inclinehold')
  const hold=(id,compact=false)=>supports.has(id)||compact&&id==='wallsit'
  function startStudio(canvas,m,live,onFrame){
    const {id}=m, home=homeView(id), render=createRenderer(canvas)
    let view={...home},q=m.phase,playing=live&&!hold(id),visible=true,disposed=false
    let request=0,last=0,speed=1
    const period=id==='wallsit'?6000:step.has(id)?2520:4650
    // Scrubbing and orbiting must be visible immediately even in a paused
    // or throttled preview. Only continuous playback needs an animation loop.
    const redraw=()=>{if(!disposed){render(id,q,view);onFrame?.(q)}}
    const canRun=()=>playing&&!disposed&&visible&&!document.hidden
    const tick=now=>{
      request=0
      if(!canRun())return
      if(!last)last=now
      else if(now-last>=1000/60-1){
        q=(q+min(72,now-last)*speed/period)%1
        last=now;redraw()
      }
      if(canRun())request=requestAnimationFrame(tick)
    }
    const visibility=()=>{
      last=0
      if(!canRun()){cancelAnimationFrame(request);request=0}
      else if(!request)request=requestAnimationFrame(tick)
    }
    const play=value=>{
      const next=value&&!hold(id)
      if(next===playing)return
      playing=next;visibility()
    }
    document.addEventListener('visibilitychange',visibility)
    const observer=new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting
      visibility()
    })
    observer.observe(canvas)
    redraw();visibility()
    return {
      play,
      speed:v=>{speed=v},
      seek:t=>{play(false);q=clamp(t);redraw()},
      angle:(yaw,elevation)=>{view={...view,yaw,elevation,heat:false,alignment:yaw===0&&abs(elevation)<.08};redraw()},
      turn:(x,y)=>{view.alignment=false;view.heat=false;view.yaw-=x;view.elevation=clamp(view.elevation+y,-.16,1.39);redraw()},
      highlight:v=>{view.heat=v;redraw()},
      focus:what=>{view=focusView(id,what);redraw()},
      reset:()=>{view={...home};redraw()},
      dispose:()=>{disposed=true;observer.disconnect();document.removeEventListener('visibilitychange',visibility);cancelAnimationFrame(request)}
    }
  }
  root.ShenkInk=Object.freeze({createRenderer,startStudio,homeView,focusView,hold})
})(globalThis)
