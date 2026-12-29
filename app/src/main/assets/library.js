// Collections never carry profile keys, attachments or delivery targets.
const collectionMax = 100;
const searchTerms = { stock:"", skills:"" };
let selectedFolder = "", importPreview = null;
const folded = s => s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();

// One canonical folder for display, search and filtering. Preserve original
// folder values in exports, including older entries with a blank folder.
const folderName = item => item.folder || "Umum";

function collectionTools(kind) {
  const skills = kind === "skills";
  return `<div class="collection-tools">
  <input type="search" id="librarySearch" aria-label="Cari koleksi" value="${escapeText(searchTerms[kind])}" placeholder="Cari judul atau isi…">
  <div class="row">
  ${btn("importCollection","FolderOpen",skills?"Pulihkan Skill":"Impor JSON","border",kind)}
  ${btn("exportCollection","FileText",skills?"Backup Skill":"Ekspor JSON","border",kind)}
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
  $("#libraryCount").textContent = count+" hasil";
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
  return title("Stok Konten","Simpan prompt di perangkat. Ekspor koleksi secara terpisah dari backup profil.",btn("newStock","Plus","Tambah konten","primary"))+
    collectionTools("stock")+
    `<label>Folder<select id="stockFolder"><option value="">Semua folder</option>${folders.map(f=>`<option value="${escapeText(f)}" ${f===selectedFolder?"selected":""}>${escapeText(f)}</option>`).join("")}</select></label>
    <small id="libraryCount"></small><div class="panels">${state.stock.map((s,i)=>
      `<article class="skill" data-entry="${i}"><small>${escapeText(folderName(s))}</small>
      <h3>${escapeText(s.name)}</h3><p>${escapeText(s.text)}</p>
      <div class="row">${tool("editStock","Pencil","Edit konten",i)}${tool("removeStock","Trash2","Hapus konten",i,"danger")}${btn("useStock","Send","Broadcast","soft",i)}</div></article>`).join("")}</div>`+
    (state.stock.length?"":empty("Belum ada konten. Tambahkan prompt pertama kamu."));
}
function editStock(i){
  const s=state.stock[i]||{name:"",text:"",folder:selectedFolder};
  showDialog(i<0?"Tambah konten":"Edit konten",`<form id="stockForm" data-index="${i}">
    <label>Judul<input name="name" required maxlength="50" value="${escapeText(s.name)}"></label>
    <label>Folder<input name="folder" maxlength="40" placeholder="Umum" value="${escapeText(s.folder)}"></label>
    <label>Prompt<textarea name="text" required maxlength="12000">${escapeText(s.text)}</textarea></label>
    <small class="error"></small><button class="primary">Simpan</button></form>`);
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
    if(duplicateEntry(next,item,i)) return form.querySelector(".error").textContent="Prompt ini sudah ada.";
    if(i<0) next.push(item); else next[i]=item;
    if(next.length>collectionMax) throw Error();
    commitCollection("stock",next);
  } catch { form.querySelector(".error").textContent="Periksa judul, folder dan isi. Maksimal 100 konten."; }
}
function previewCollection(kind,raw){
  if(dialog.open || page!==kind) return notice("Buka kembali koleksi dan ulangi impor.");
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
    if(!added.length) return notice("Semua entri identik sudah tersimpan.");
    importPreview={kind,next,original:state[kind]};
    showDialog("Tinjau impor",`<p>${added.length} baru · ${data.items.length-added.length} entri identik dilewati. Perbedaan huruf dan spasi dipertahankan.</p>
      <div class="review">${added.map(s=>`<details><summary>${escapeText(s.name)}</summary><div dir="auto">${escapeText(s.text)}</div></details>`).join("")}</div>
      ${btn("commitImport","","Tambahkan","primary")}`);
  } catch { notice("Format koleksi salah atau jumlah melebihi 100. Tidak ada perubahan."); }
}
function libraryAction(act,id){
  const i=Number(id);
  switch(act){
    case "newStock": editStock(-1); break;
    case "editStock": editStock(i); break;
    case "removeStock": confirmAction("Hapus konten?",escapeText(state.stock[i].name),"dropStock","Hapus",i); break;
    case "dropStock": commitCollection("stock",state.stock.filter((_,j)=>j!==i)); break;
    case "useStock":
      if(!state.accounts.length){notice("Tambahkan akun dahulu."); break;}
      if(draft.text||draft.files.length||reading||draft.failedOnly||draft.recipients.length){
        confirmAction("Ganti draf Broadcast?","Pesan, lampiran dan tujuan sebelumnya akan dilepas.","fillDraft","Ganti draf",i); break;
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
      else notice("Koleksi berubah. Ulangi impor.");
      importPreview=null; break;
    case "exportCollection":
      if(!state[id].length) notice("Koleksi kosong.");
      else showDialog("Ekspor koleksi",`<p>Berkas JSON berisi judul dan instruksi tanpa enkripsi. Akun dan tautan Skill tidak disertakan. Simpan di lokasi pribadi.</p>${btn("writeCollection","","Pilih lokasi","primary",id)}`);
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
