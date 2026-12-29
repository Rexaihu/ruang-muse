// Continuous local-time palette: text backdrop, open sky, horizon, night tint, warmth.
const skyKeys = [
  [0,"#101B39","#1C3561","#6378A0",1,0],
  [4.5,"#19234A","#39366C","#D98B98",.88,.2],
  [5,"#DBC3DB","#BC8AB0","#FFB477",.42,.6],
  [6,"#FFF0DC","#FFB59B","#FFE5A0",.12,1],
  [8,"#FFF3E0","#97CBFF","#FFF1C2",0,.3],
  [12,"#E1F1FF","#65B6F8","#D3F6FF",0,0],
  [15,"#EAF3FF","#8AC2FB","#FFF2CB",0,.1],
  [16.5,"#FFEBD9","#FFAD92","#FFD47B",.06,.6],
  [17.6,"#FFDEDA","#E5818F","#FFB756",.18,1],
  [18,"#A289AE","#975883","#F59469",.55,.64],
  [19,"#1D2146","#353672","#906599",.94,.1],
  [21,"#101B39","#1C3561","#6378A0",1,0],
  [24,"#101B39","#1C3561","#6378A0",1,0]
];
function skyColors(t){
  const i=skyKeys.findIndex(k=>k[0]>t), a=skyKeys[i-1], b=skyKeys[i];
  const u=(t-a[0])/(b[0]-a[0]);
  return a.map((v,j)=>typeof v==="string"?mixRGB(rgbOf(v),rgbOf(b[j]),u):v+(b[j]-v)*u);
}
const landscape=new Image();
const terrainLayer=document.createElement("canvas");
const reducedSky=matchMedia("(prefers-reduced-motion: reduce)");
let skyTimer, skyFrame, skyNode, skyVisible=true, skyForeground=true;
function canDrawSky(){
  return skyNode?.isConnected && !document.hidden && skyForeground && skyVisible;
}
function drawSky(canvas,t,look){
  const hero=canvas.parentElement,w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w || !h) return;
  const [,base,sky,horizon,night,warm]=skyColors(t);
  const shade=luminance(base);
  hero.style.color=shade<.18?"#FFFFFF":shade<.35?"#050610":"#171B32";
  const scale=Math.min(2,devicePixelRatio||1);
  if(canvas.width!==Math.round(w*scale)) canvas.width=Math.round(w*scale);
  if(canvas.height!==Math.round(h*scale)) canvas.height=Math.round(h*scale);
  const ctx=canvas.getContext("2d");
  ctx.setTransform(scale,0,0,scale,0,0);
  const row=hero.querySelector(".row");
  const room=Math.max(60,h-row.offsetTop-row.offsetHeight-4);
  const land=Math.min(w*.235,room*.72), bottom=h-land;
  const grad=ctx.createLinearGradient(0,0,0,h);
  grad.addColorStop(0,hexOf(base));
  grad.addColorStop(Math.max(0,1-room*1.45/h),hexOf(base));
  grad.addColorStop(1-room*.72/h,hexOf(sky));
  grad.addColorStop(1-land*.24/h,hexOf(horizon));
  ctx.fillStyle=grad;ctx.fillRect(0,0,w,h);
  function glow(x,y,r,center,end){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,center);g.addColorStop(1,end);
    ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  function dot(x,y,r,color){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
  }
  const stars=Math.max(0,(night-.45)/.55);
  if(stars){
    ctx.globalAlpha=stars;
    for(let i=0;i<112;i++){
      const x=(i*71.37%101)/101*w,y=((i*i*3.817)%103)/103*h;
      if(y>h-room || x>w*.84) dot(x,y,.35+(i%5)*.12,"#ffffffaa");
    }
    if(look.scene===2){
      ctx.save();
      ctx.globalAlpha=stars*.65;
      for(let j=0;j<2;j++){
        for(let i=0;i<w;i+=2){
          const y=h-room*(.64+.18*Math.sin(i/w*7+j)+.28*i/w-.24*j);
          const len=room*(.3+.11*Math.sin(i*.06)+.1*Math.cos(i*.14));
          const g=ctx.createLinearGradient(0,y-len,0,y+5);
          g.addColorStop(0,"#3de7ff00");g.addColorStop(.86,"#37ffc6a0");g.addColorStop(1,"#36ffb100");
          ctx.fillStyle=g;ctx.fillRect(i,y-len,2,len+5);
        }
      }
      ctx.restore();
    }
    ctx.globalAlpha=1;
  }
  // Fixed landscape, independent celestial arc. The horizon occludes the rising disk.
  const moon=t<5 || t>=18;
  const u=moon?((t+6)%24)/11:(t-5)/13;
  const x=w*(.10+.80*u);
  const r=Math.min(14,room*.079);
  // Ease behind the local ridge for the first/last half hour.
  const left=[.46,.42,.48,.57,.58][look.scene];
  const right=[.78,.92,.82,1,.96][look.scene];
  const rise=Math.min(1,u*26,(1-u)*26);
  const edge=land*(left+(right-left)*u)*rise;
  const y=h-edge-(room-r*1.35-edge)*Math.sin(Math.PI*u);
  const halo=moon?"#CBE9FF":"#FFE48C";
  glow(x,y,r*5,halo+"a8",halo+"00");
  if(!moon){
    ctx.save();
    ctx.translate(x,y);
    for(let i=0;i<16;i++){
      ctx.rotate(Math.PI/8);
      const length=r*(i%2?2.1:3.6);
      const ray=ctx.createLinearGradient(0,0,length,0);
      ray.addColorStop(0,"#fffdebb0");ray.addColorStop(1,"#ffffe800");
      ctx.fillStyle=ray;ctx.beginPath();ctx.moveTo(0,-1.5);
      ctx.lineTo(length,0);ctx.lineTo(0,1.5);ctx.fill();
    }
    ctx.restore();
    glow(x,y,r*1.6,"#ffffffff","#ffffff00");
  }
  dot(x,y,r,moon?"#F1F6FF":"#FFFEEA");
  if(moon){
    dot(x-r*.32,y-r*.27,r*.29,"#b9c9de88");
    dot(x+r*.3,y+r*.22,r*.37,"#c1d2e780");
  }
  if(landscape.naturalWidth){
    const [, ,srcY,srcH]=scenes[look.scene];
    // Tint only the cutout. The upper edge fades where foreground foliage exits the frame.
    const layer=terrainLayer;
    if(layer.width!==canvas.width)layer.width=canvas.width;
    if(layer.height!==Math.ceil(land*scale))layer.height=Math.ceil(land*scale);
    const c=layer.getContext("2d"),lw=layer.width,lh=layer.height;
    c.globalCompositeOperation="source-over";c.clearRect(0,0,lw,lh);
    c.drawImage(landscape,0,srcY,landscape.width,srcH,0,0,lw,lh);
    c.globalCompositeOperation="source-atop";
    c.fillStyle="rgba(255,139,74,"+warm*.26+")";c.fillRect(0,0,lw,lh);
    c.fillStyle="rgba(7,21,54,"+night*.71+")";c.fillRect(0,0,lw,lh);
    c.globalCompositeOperation="destination-in";
    const mask=c.createLinearGradient(0,0,0,lh);
    mask.addColorStop(0,"transparent");mask.addColorStop(.13,"black");
    c.fillStyle=mask;c.fillRect(0,0,lw,lh);
    ctx.drawImage(layer,0,bottom,w,land);
    canvas.dataset.scene=String(look.scene);
    if(look.scene!==4 && x<w*(look.scene===3 ? .69 : .83) && x>w*.12 && rise>.5){
      ctx.save();
      ctx.globalAlpha=moon ? .44 : .7;
      for(let i=0;i<18;i++){
        const width=(.18+(i*7%17)/17)*r*(1+i*.052);
        ctx.fillStyle=i%3===0?"#fff":halo;
        ctx.fillRect(x-width/2+Math.sin(i*11)*2,h-land*(.14-i*.0078),width,.7);
      }
      ctx.restore();
    }
    if(look.scene===2 && night>.5){
      for(const [a,b] of [[.67,.23],[.74,.25],[.78,.24],[.85,.30],[.96,.31]]) glow(w*a,h-land*b,2.4,"#ffdb76","#ffaf4000");
    }
  }
  if(!moon && warm && rise>.5){
    glow(x,y,r*3,"rgba(255,204,107,"+warm*.28+")","#ffbc4900");
    if(rise===1)dot(x,y,r*.80,"#ffffed");
  }
}
function skyEffects(hero,look,t){
  const fx=hero.querySelector(".skyFx")||document.createElement("div");
  fx.className="skyFx";
  fx.setAttribute("aria-hidden","true");
  if(!fx.parentElement)hero.append(fx);
  const night=t<5 || t>=18.5;
  const mode=reducedSky.matches?"eco":look.motion;
  const key=[look.scene,mode,night,t>=4.5 && t<9].join("-");
  if(fx.dataset.key===key)return;
  fx.dataset.key=key;
  fx.replaceChildren();
  function effect(name,count){
    for(let i=0;i<count;i++){
      const el=document.createElement("i");
      el.className=name;
      el.style.setProperty("--i",i);
      fx.append(el);
    }
  }
  if(mode==="eco")return;
  if(night)effect("spark",8);
  if(mode!=="full")return;
  effect("cloud",2);
  if(look.scene!==4)effect("ripple",3);
  if(look.scene===1)effect("petal",7);
  if(look.scene===2 && night)effect("curtain",1);
  if(look.scene===3)effect("frond",1);
  if(look.scene===4 || (look.scene===0 && t>=4.5 && t<9)) effect("fog",2);
}
function paintSky(now=new Date()){
  const canvas=$("#sky");
  if(!canvas)return;
  const hero=canvas.parentElement,look=currentLook();
  const minutes=page==="appearance"?sampleMinute:look.minute??(now.getHours()*60+now.getMinutes());
  const t=minutes/60;
  const period=t<5||t>=18?"malam":t<10?"pagi":t<15?"siang":"sore";
  hero.dataset.period=period;
  const greeting={malam:"Good evening",pagi:"Good morning",siang:"Good afternoon",sore:"Good afternoon"}[period];
  hero.querySelector("h1").textContent=greeting+(state.name?", "+state.name.split(" ")[0]:"")+"!";
  hero.querySelector("time").textContent=now.toLocaleDateString("en-US",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
  const prev=Number(canvas.dataset.hour);
  canvas.dataset.hour=t;
  skyEffects(hero,look,t);
  cancelAnimationFrame(skyFrame);
  if(page==="home" && look.motion!=="eco" && !reducedSky.matches && t>prev && t-prev<=.1 && canDrawSky()){
    const start=performance.now();
    let last=0;
    const step=stamp=>{
      if(!canDrawSky() || canvas!==skyNode)return;
      const u=Math.min(1,(stamp-start)/1800);
      if(stamp-last>=50 || u===1){drawSky(canvas,prev+(t-prev)*u,look);last=stamp;}
      if(u<1)skyFrame=requestAnimationFrame(step);
    };
    skyFrame=requestAnimationFrame(step);
  }else drawSky(canvas,t,look);
}
function syncSky(){
  clearTimeout(skyTimer);cancelAnimationFrame(skyFrame);
  if(!skyNode)return;
  const active=canDrawSky();
  skyNode.parentElement.classList.toggle("skyPaused",!active);
  if(!active)return;
  paintSky();
  if(page==="home")skyTimer=setTimeout(syncSky,300000-Date.now()%300000+20);
}
const skyIntersection=new IntersectionObserver(entries=>{
  for(const item of entries)if(item.target===skyNode && skyVisible!==item.isIntersecting){
    skyVisible=item.isIntersecting;syncSky();
  }
});
const skySize=new ResizeObserver(()=>{if(canDrawSky())paintSky();});
function startSky(){
  skyIntersection.disconnect();skySize.disconnect();
  skyNode=$("#sky");skyVisible=true;
  if(skyNode){skyIntersection.observe(skyNode);skySize.observe(skyNode);}
  syncSky();
}
window.skyActive=active=>{skyForeground=active;syncSky();};
document.addEventListener("visibilitychange",syncSky);
reducedSky.addEventListener("change",syncSky);
landscape.onload=syncSky;
landscape.src="assets/landscapes.webp";
