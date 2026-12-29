// Collections never carry profile keys, attachments or delivery targets.
const collectionMax = 100;
const searchTerms = { stock:"", skills:"" };
let selectedFolder = "", importPreview = null;
const folded = s => s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();

// One canonical folder for display, search and filtering. Preserve original
// folder values in exports, including older entries with a blank folder.
const folderName = item => item.folder || "General";

function collectionTools(kind) {
  const skills = kind === "skills";
  return `<div class="collection-tools">
  <input type="search" id="librarySearch" aria-label="Search collection" value="${escapeText(searchTerms[kind])}" placeholder="Search title or content…">
  <div class="row">
  ${btn("importCollection","FolderOpen",skills?"Restore Skills":"Import JSON","border",kind)}
  ${btn("exportCollection","FileText",skills?"Back Up Skills":"Export JSON","border",kind)}
  </div></div>`;
}
function filterCollection(){
  if (!$("#librarySearch")) return;
  const q = folded(searchTerms[page]);
  let count = 0;
  document.querySelectorAll("[data-entry]").forEach(el=>{
    const item = state[page][Number(el.dataset.entry)];
    el.hidden = !folded(item.name+" "+item.text+" "+(page==="stock" ? folderName(item) : "")).includes(q) ||
      (page==="stock" && !!selectedFolder && selectedFolder!==folderName(item));
    if (!el.hidden) count++;
  });
  $("#libraryCount").textContent = count+" results";
}
document.addEventListener("input", e=>{
  if(e.target.id==="librarySearch"){
    searchTerms[page]=e.target.value;
    filterCollection();
  }
});
document.addEventListener("change", e=>{
  if(e.target.id==="stockFolder"){
    selectedFolder=e.target.value;
    filterCollection();
  }
});
function stockPage(){
  const folders = [...new Set(state.stock.map(folderName))].sort();
  if (!folders.includes(selectedFolder)) selectedFolder="";
  return title("Content Stock","Save prompts on this device. Export the collection separately from your profile backup.",btn("newStock","Plus","Add content","primary"))+
    collectionTools("stock")+
    `<label>Folder<select id="stockFolder"><option value="">All folders</option>${folders.map(f=>`<option value="${escapeText(f)}" ${f===selectedFolder?"selected":""}>${escapeText(f)}</option>`).join("")}</select></label>
    <small id="libraryCount"></small><div class="panels">${state.stock.map((s,i)=>
      `<article class="skill" data-entry="${i}"><small>${escapeText(folderName(s))}</small>
      <h3>${escapeText(s.name)}</h3><p>${escapeText(s.text)}</p>
      <div class="row">${tool("editStock","Pencil","Edit content",i)}${tool("removeStock","Trash2","Delete content",i,"danger")}${btn("useStock","Send","Broadcast","soft",i)}</div></article>`).join("")}</div>`+
    (state.stock.length?"":empty("No content yet. Add your first prompt."));
}
function editStock(i){
  const s=state.stock[i]||{name:"",text:"",folder:selectedFolder};
  showDialog(i<0?"Add content":"Edit content",`<form id="stockForm" data-index="${i}">
    <label>Title<input name="name" required maxlength="50" value="${escapeText(s.name)}"></label>
    <label>Folder<input name="folder" maxlength="40" placeholder="General" value="${escapeText(s.folder)}"></label>
    <label>Prompt<textarea name="text" required maxlength="12000">${escapeText(s.text)}</textarea></label>
    <small class="error"></small><button class="primary">Save</button></form>`);
}
function duplicateEntry(items,item,except=-1){
  // Search folding must not rewrite or merge meaningful case/indentation.
  return items.some((s,i) => i !== except && s.name === item.name &&
    s.text === item.text && folderName(s) === folderName(item));
}
function commitCollection(kind,next){
  const previous=state[kind];
  state[kind]=next;
  if(!save()){state[kind]=previous; return false;}
  searchTerms[kind]="";
  if(kind==="stock") selectedFolder="";
  if(dialog.open) dialog.close();
  render();
  return true;
}
function normalizedEntry(s,kind){
  const skill=kind==="skills";
  if(!isRecord(s)||typeof s.name!=="string"||typeof s.text!=="string"||
    (!skill && typeof s.folder!=="string")) throw Error();
  const name=s.name.trim(),text=s.text,folder=skill?"":s.folder.trim();
  if(!name||!text.trim()||name.length>50||text.length>(skill?35000:12000)||
    folder.length>40||hasForbiddenNameChars(name+folder)||text.includes("\0")) throw Error();
  return skill?{name,text,from:0,links:[],revision:1}:{name,text,folder};
}
function saveStock(form,data){
  const i=Number(form.dataset.index), next=state.stock.slice();
  try {
    const item=normalizedEntry(Object.fromEntries(data),"stock");
    if(duplicateEntry(next,item,i)) return form.querySelector(".error").textContent="This prompt already exists.";
    if(i<0) next.push(item); else next[i]=item;
    if(next.length>collectionMax) throw Error();
    commitCollection("stock",next);
  } catch { form.querySelector(".error").textContent="Check the title, folder, and content. Up to 100 items."; }
}
function previewCollection(kind,raw){
  if(dialog.open || page!==kind) return notice("Reopen the collection and try the import again.");
  importPreview=null;
  try {
    const data=JSON.parse(raw);
    if(!["skills","stock"].includes(kind)||data.kind!==kind||data.schema!=="ruang-muse-1"||
       !Array.isArray(data.items)||data.items.length>collectionMax) throw Error();
    const next=state[kind].slice(), added=[];
    for(const row of data.items){
      const s=normalizedEntry(row,kind);
      if(!duplicateEntry(next,s)){next.push(s);added.push(s);}
    }
    if(next.length>collectionMax) throw Error();
    if(!added.length) return notice("All identical entries are already saved.");
    importPreview={kind,next,original:state[kind]};
    showDialog("Review import",`<p>${added.length} new · ${data.items.length-added.length} identical entries skipped. Differences in case and spacing are preserved.</p>
      <div class="review">${added.map(s=>`<details><summary>${escapeText(s.name)}</summary><div dir="auto">${escapeText(s.text)}</div></details>`).join("")}</div>
      ${btn("commitImport","","Add","primary")}`);
  } catch { notice("The collection format is invalid or it contains more than 100 items. Nothing was changed."); }
}
function libraryAction(act,id){
  const i=Number(id);
  switch(act){
    case "newStock": editStock(-1); break;
    case "editStock": editStock(i); break;
    case "removeStock": confirmAction("Delete content?",escapeText(state.stock[i].name),"dropStock","Delete",i); break;
    case "dropStock": commitCollection("stock",state.stock.filter((_,j)=>j!==i)); break;
    case "useStock":
      if(!state.accounts.length){notice("Add an account first."); break;}
      if(draft.text||draft.files.length||reading||draft.failedOnly||draft.recipients.length){
        confirmAction("Replace Broadcast draft?","The previous message, attachments, and recipients will be cleared.","fillDraft","Replace draft",i); break;
      }
      // fall through
    case "fillDraft":
      cancelFileSelection();
      draft={text:state.stock[i].text,files:[],token:"",recipients:[]};
      go("broadcast"); break;
    case "importCollection": native({mode:"collection",kind:id}); break;
    case "commitImport":
      if(importPreview?.kind===page && state[page]===importPreview.original)
        commitCollection(page,importPreview.next);
      else notice("The collection changed. Try the import again.");
      importPreview=null; break;
    case "exportCollection":
      if(!state[id].length) notice("The collection is empty.");
      else showDialog("Export collection",`<p>The JSON file contains titles and instructions without encryption. Accounts and Skill links are not included. Store it somewhere private.</p>${btn("writeCollection","","Choose location","primary",id)}`);
      break;
    case "writeCollection":{
      const items=state[id].map(({name,text,folder})=>({name,text,folder}));
      native({mode:"collection",kind:id,body:JSON.stringify({schema:"ruang-muse-1",kind:id,items})});
      break;
    }
    default: return false;
  }
  return true;
}
dialog.addEventListener("close", () => {
  if (!dialog.open && importPreview) {
    importPreview = null;
    if (dialog.querySelector("[data-act=commitImport]")) dialog.replaceChildren();
  }
});
