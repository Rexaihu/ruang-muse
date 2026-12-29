// Only these local scenes and six-digit sRGB values can enter the UI.
const scenes = [
  ["Alpine Lake", "#2563EB", 0, 248],
  ["Japanese Serenity", "#DB2777", 259, 240],
  ["Nordic Aurora", "#0D9488", 508, 241],
  ["Tropical Paradise", "#0891B2", 760, 239],
  ["Misty Forest", "#059669", 1012, 242],
];
const swatches = {
  "Muse Purple":"#7047EB", "Ocean Blue":"#2563EB", "Emerald Green":"#059669",
  "Cyan":"#0891B2", "Sunset Orange":"#EA580C", "Ruby Red":"#DC2626",
  "Sakura Pink":"#DB2777", "Golden Amber":"#D97706", "Midnight Black":"#18181B"
};
const validHex = s => typeof s === "string" && /^#[\da-f]{6}$/i.test(s);
function cleanLook(raw) {
  const v = raw || {};
  return {
    scene: Number.isInteger(v.scene) && scenes[v.scene] ? v.scene : 0,
    motion: ["eco","balanced","full"].includes(v.motion) ? v.motion : "balanced",
    color: validHex(v.color) ? v.color.toUpperCase() : swatches["Muse Purple"],
    match: v.match === true, system: v.system === true,
    minute: Number.isInteger(v.minute) && v.minute >= 0 && v.minute < 1440 ? v.minute : null,
  };
}
const rgbOf = hex => hex.slice(1).match(/../g).map(x=>parseInt(x,16));
const hexOf = rgb => "#" + rgb.map(x=>Math.round(x).toString(16).padStart(2,"0")).join("").toUpperCase();
const mixRGB = (a,b,t) => a.map((v,i)=>Math.round(v+(b[i]-v)*t));
function luminance(rgb) {
  return rgb.reduce((sum,v,i)=>{
    const c = v/255;
    return sum + [0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+.055)/1.055)**2.4);
  },0);
}
function accentPalette(color,dark) {
  const rgb=rgbOf(color), bg=rgbOf(dark?"#1D2030":"#FFFFFF");
  const soft=mixRGB(bg,rgb,dark ? .18 : .10), target=dark?[255,255,255]:[0,0,0];
  const base=luminance(soft)+.05;
  let ink=rgb;
  for(let i=1;i<=20;i++){
    const ratio=(luminance(ink)+.05)/base;
    if(dark?ratio>=4.5:ratio<=1/4.5) break;
    ink=mixRGB(rgb,target,i/20);
  }
  return {accent:color, soft:hexOf(soft), purple:hexOf(ink),
    "on-accent":luminance(rgb)>.179?"#000000":"#FFFFFF"};
}
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
const systemDark = () => Ruang.systemDark?.() ?? systemTheme.matches;
let lookDraft, draftDark, sampleMinute;
const currentLook = () => page==="appearance"?lookDraft:state.look;
function applyLook(){
  const pref=currentLook(), root=document.documentElement;
  if(state.look.system) state.dark=systemDark();
  const dark=page==="appearance"?(pref.system?systemDark():draftDark):state.dark;
  root.classList.toggle("dark",dark);
  const color=pref.match?scenes[pref.scene][1]:pref.color;
  const palette=accentPalette(color,dark);
  for (const [key,value] of Object.entries(palette)) root.style.setProperty("--"+key,value);
  $('meta[name="theme-color"]').content=color;
  Ruang.setDarkBars?.(dark);
  Ruang.setAccentInk?.(parseInt(accentPalette(color,false).purple.slice(1),16));
}
window.syncLook=()=>{
  applyLook();
  const b=$('header [data-act="theme"]');
  if(b) b.innerHTML=icon(document.documentElement.classList.contains("dark")?"Sun":"Moon",20);
};
systemTheme.addEventListener("change",()=>window.syncLook());
function beginLook(){
  lookDraft=cleanLook(state.look);
  draftDark=state.dark;
  const now=new Date();
  sampleMinute=lookDraft.minute ?? now.getHours()*60+now.getMinutes();
}
function toggleLook(){
  draftDark=!document.documentElement.classList.contains("dark");
  lookDraft.system=false;
  $("#displayMode").value=draftDark?"dark":"light";
  window.syncLook();
}
function appearance(){
  return `<section id="personal">
    <div class="hero">
      <canvas id="sky" aria-hidden="true"></canvas>
      <div class="date">${icon("CalendarDays",16)}<time></time></div><h1></h1>
      <p>Hero preview · <b id="hourLabel"></b></p>
      <div class="row"><button class="primary" id="applyLook">Apply</button>
        ${btn("go","","Cancel","white","settings")}</div>
    </div>
    <article>
      <label for="timeSlide">Time simulation <output id="timeLabel"></output></label>
      <input id="timeSlide" aria-label="Time simulation" type="range" min="0" max="1439">
      <label class="check"><input id="liveClock" type="checkbox"> Follow device time</label>
      <small id="timeHint"></small>
      <label for="scene">Hero theme</label>
      <select id="scene">${scenes.map(([name],i)=>`<option value="${i}">${name}</option>`).join("")}</select>
      <label for="motion">Animation</label>
      <select id="motion"><option value="eco">Eco</option><option value="balanced">Balanced</option><option value="full">Full</option></select>
      <small id="motionHint"></small>
    </article>
    <article>
      <label for="displayMode">App appearance</label>
      <select id="displayMode"><option value="light">Light</option><option value="dark">Dark</option><option value="system">Follow system</option></select>
      <label class="check"><input id="matchHero" type="checkbox"> Follow Hero color</label>
      <h3>Primary color</h3>
      <div class="swatches">${Object.entries(swatches).map(([name,value])=>`<button type="button" title="${name}" aria-label="${name}" data-color="${value}"></button>`).join("")}</div>
      <label for="hexColor">Custom color</label>
      <div class="colorPair"><input id="colorPicker" aria-label="Choose a color" type="color"><input id="hexColor" maxlength="7" placeholder="#7047EB" autocomplete="off" spellcheck="false"></div>
      <small role="alert" id="colorHint"></small>
      <div class="lookActions"><button id="resetLook" class="soft">Reset</button><button id="saveLook" class="primary">Apply</button></div>
    </article>
  </section>`;
}
function bindAppearance(){
  const v=lookDraft;
  $("#scene").value=v.scene;
  $("#motion").value=v.motion;
  $("#displayMode").value=v.system?"system":draftDark?"dark":"light";
  $("#timeSlide").value=sampleMinute;
  $("#liveClock").checked=v.minute===null;
  function refresh(){
    const label=[Math.floor(sampleMinute/60),sampleMinute%60].map(n=>String(n).padStart(2,"0")).join(":");
    $("#hourLabel").textContent=$("#timeLabel").textContent=label;
    $("#timeHint").textContent=v.minute===null?"Simulation is for preview only.":"The Hero will stay at this time.";
    $("#motionHint").textContent=matchMedia("(prefers-reduced-motion: reduce)").matches?
      "Reduced motion is on, following your device.":
      {eco:"Updates without animation.",balanced:"Smooth transitions and twinkling stars.",full:"Transitions, clouds, and theme-specific effects."}[v.motion];
    $("#matchHero").checked=v.match;
    const c=v.match?scenes[v.scene][1]:v.color;
    for(const b of document.querySelectorAll("[data-color]")){
      b.style.backgroundColor=b.dataset.color;
      b.setAttribute("aria-pressed",String(b.dataset.color===c));
      b.textContent=b.dataset.color===c?"✓":"";
      b.style.color=accentPalette(b.dataset.color,false)["on-accent"];
    }
    $("#colorPicker").value=c;
    if(document.activeElement!==$("#hexColor")) $("#hexColor").value=c;
    $("#colorHint").textContent=v.match?"Color follows "+scenes[v.scene][0]+".":"Choose a color or enter a HEX code.";
    $("#saveLook").disabled=$("#applyLook").disabled=false;
    window.syncLook();
    paintSky();
  }
  $("#timeSlide").oninput=e=>{
    sampleMinute=Number(e.target.value);
    if(v.minute!==null) v.minute=sampleMinute;
    refresh();
  };
  $("#liveClock").onchange=e=>{v.minute=e.target.checked?null:sampleMinute;refresh();};
  $("#scene").onchange=e=>{v.scene=Number(e.target.value);refresh();};
  $("#motion").onchange=e=>{v.motion=e.target.value;refresh();};
  $("#displayMode").onchange=e=>{
    v.system=e.target.value==="system";
    draftDark=e.target.value==="dark";
    refresh();
  };
  $("#matchHero").onchange=e=>{v.match=e.target.checked;refresh();};
  function custom(c){
    if(!c.startsWith("#")) c="#"+c;
    if(!validHex(c)){
      $("#colorHint").textContent="Use six HEX digits, for example #7047EB.";
      $("#saveLook").disabled=$("#applyLook").disabled=true;
      return;
    }
    v.match=false;v.color=c.toUpperCase();refresh();
  }
  for(const b of document.querySelectorAll("[data-color]")) b.onclick=()=>custom(b.dataset.color);
  $("#colorPicker").oninput=$("#hexColor").oninput=e=>custom(e.target.value);
  $("#resetLook").onclick=()=>{
    lookDraft=cleanLook();draftDark=false;
    render();window.scrollTo(0,0);
  };
  $("#saveLook").onclick=$("#applyLook").onclick=()=>{
    const old={look:state.look,dark:state.dark};
    state.look=cleanLook(v);state.dark=v.system?systemDark():draftDark;
    if(!save()){Object.assign(state,old);notice("Appearance was not saved.");return;}
    go("home");notice("Appearance applied");
  };
  refresh();
}
