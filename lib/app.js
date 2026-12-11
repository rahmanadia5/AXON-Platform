// @ts-nocheck
// Aplikasi Axon Platform (kasir + stok). Ditulis vanilla JS, dipasang dari app/page.tsx.
// Data lewat `localDb` (lib/local-db.js) yang sekarang nyimpen di HP/laptop ini.
// Nanti tinggal ganti localDb dengan adapter server (Supabase) tanpa ubah layar.
import { localDb } from "./local-db";
let mounted=false;
export function mount(){
if(mounted)return;mounted=true;

/* ===== util ===== */
const $=(s,el=document)=>el.querySelector(s);
const rp=n=>"Rp"+Math.round(n||0).toLocaleString("id-ID");
const todayStr=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);
const jam=t=>new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
function h(tag,attrs={},...kids){const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs||{})){if(v==null||v===false)continue;if(k==="class")e.className=v;else if(k.startsWith("on"))e.addEventListener(k.slice(2),v);else if(k==="text")e.textContent=v;else e.setAttribute(k,v===true?"":v)}for(const c of kids.flat()){if(c==null||c===false)continue;e.append(c instanceof Node?c:document.createTextNode(String(c)))}return e}
const ICO={pin:'<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',box:'<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',chart:'<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'};
function ico(n){const sp=h("span",{class:"ico","aria-hidden":"true"});sp.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+ICO[n]+'</svg>';return sp}
function backBtn(onclick,label){const b=h("button",{class:"backbtn",type:"button","aria-label":label||"Kembali",title:"Kembali",onclick});b.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';return b}
const ls={get(k,d){try{const v=localStorage.getItem("axon:"+k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem("axon:"+k,JSON.stringify(v))}catch(e){}}};
async function sha(s){const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("")}
function toast(t){const e=h("div",{class:"toast",role:"status",text:t});document.body.append(e);setTimeout(()=>e.remove(),2200)}

/* ===== state ===== */
const S={
  view:"kasir", db:null, online:false,
  cfg:ls.get("cfg",null), users:ls.get("users",null),
  me:ls.get("me",null), shift:ls.get("shift",null), summary:ls.get("summary",null),
  cart:[], buyerType:null, customer:null, discount:0, cartOpen:false,
  sales:{}, members:ls.get("members",[]), outbox:ls.get("outbox",[]),
  sheet:null, pin:"", loginUser:null, loginErr:"", loading:true
};
const APP_NAME=()=>S.cfg?.appName||"Axon Platform";

/* ===== outbox: semua tulisan lewat sini, biar tetap jalan pas offline ===== */
function queue(op,path,data){S.outbox.push({op,path,data,id:uid()});ls.set("outbox",S.outbox);flush()}
let flushing=false;
async function flush(){
  if(flushing||!S.db||!S.outbox.length)return;flushing=true;
  try{
    while(S.outbox.length){
      const o=S.outbox[0];const ref=S.db.doc(o.path);
      if(o.op==="set")await ref.set(o.data);
      else if(o.op==="upsert"){const s=await ref.get();if(s.exists)await ref.update(o.data.update);else await ref.set(o.data.create)}
      else await ref.update(o.data);
      S.outbox.shift();ls.set("outbox",S.outbox);
    }
    S.online=true;
  }catch(e){S.online=false;setTimeout(()=>{flushing=false;flush()},5000);renderSync();return}
  flushing=false;renderSync();
}
window.addEventListener("online",flush);

/* ===== harga ===== */
function lokasi(){return S.cfg?.lokasi?.find(l=>l.id===S.shift?.lokasiId)}
function isInhouse(){return lokasi()?.tipe==="inhouse"}
function price(m){
  const l=lokasi();const H=m.harga||{};
  if(!l)return H.inhouse??H.default??0;
  if(l.tipe==="inhouse"){const t=S.buyerType||"umum";return H[t]??H.inhouse??H.default??0}
  return H[l.id]??H.gerobak??H.inhouse??H.default??0;
}
function menuOff(m){const l=S.shift?.lokasiId;if(m.nonaktif?.[l]===true)return true;if(m.tanpaStok)return false;if(m.paksaAktif?.[l]&&typeof bikinDiTempat==="function"&&bikinDiTempat(l))return false;return typeof autoHabis==="function"&&autoHabis(m,l)}

/* ===== render root ===== */
const root=$("#root");if(!root)return;
function render(){
  root.replaceChildren();
  if(S.loading&&!S.cfg){root.append(h("div",{class:"center pad"},h("div",{class:"panel",style:"align-items:center;text-align:center"},h("span",{class:"logo big"}),h("p",{class:"muted",text:"Memuat data toko…"}))));return}
  if(!S.cfg||!S.users){root.append(setupScreen());return}
  if(!S.me){root.append(loginScreen());return}
  if(S.me.role==="gudang"||S.me.role==="owner"||S.view==="stok"){root.append(stokScreen());if(S.sheet)root.append(S.sheet());return}
  if(S.summary){root.append(summaryScreen());return}
  if(S.view==="penjualanku"){root.append(penjualankuScreen());if(S.sheet)root.append(S.sheet());return}
  if(!S.shift&&S.view!=="buka"){root.append(homeScreen());if(S.sheet)root.append(S.sheet());return}
  if(!S.shift){root.append(shiftScreen());if(S.sheet)root.append(S.sheet());return}
  root.append(kasirScreen());
  if(S.sheet)root.append(S.sheet());
}

function setupScreen(){
  return h("div",{class:"center pad"},h("div",{class:"panel"},
    h("span",{class:"logo big"}),
    h("h1",{},APP_NAME(),h("small",{text:"Data toko belum ada"})),
    h("p",{class:"muted",text:S.db?"Menu, lokasi, dan akun karyawan belum diisi. Owner perlu mengisi data awal terlebih dahulu.":"Belum bisa terhubung ke server. Periksa koneksi internet, lalu buka kembali halaman ini."})
  ));
}

/* ===== login ===== */
function loginScreen(){
  const users=(S.users.list||[]).filter(u=>u.aktif!==false);
  const dots=h("div",{class:"pinrow","aria-label":"PIN"},[0,1,2,3].map(i=>h("i",{class:i<S.pin.length?"on":""})));
  const press=async k=>{
    if(!S.loginUser){S.loginErr="Pilih nama Anda terlebih dahulu";render();return}
    if(k==="del")S.pin=S.pin.slice(0,-1);else if(S.pin.length<4)S.pin+=k;
    S.loginErr="";
    if(S.pin.length===4){
      const u=S.loginUser;const hash=await sha(u.username+":"+S.pin);
      if(hash===u.pinHash){S.me={id:u.id,nama:u.nama,role:u.role,username:u.username,at:Date.now()};ls.set("me",S.me);S.pin="";S.loginUser=null;render();return}
      S.loginErr="PIN salah, silakan coba lagi";S.pin="";
    }
    render();
  };
  const head=h("div",{style:"display:flex;gap:14px;align-items:center"},h("span",{class:"logo big"}),h("h1",{},APP_NAME(),h("small",{text:"Masuk akun"})));
  const u=S.loginUser;
  if(!u)return h("div",{class:"center pad"},h("div",{class:"panel"},head,
    h("div",{class:"field"},h("label",{text:"Siapa yang bertugas? Pilih akun Anda."}),
      ...["owner","gudang","barista","kasir",...new Set(users.map(u=>u.role))].filter((r,i,a)=>a.indexOf(r)===i).map(r=>{const g=users.filter(u=>u.role===r);if(!g.length)return null;
        return h("div",{class:"ugroup"},h("div",{class:"ugh",text:ROLE[r]||r}),
          h("div",{class:"userlist"},g.map(u=>h("button",{type:"button",onclick:()=>{S.loginUser=u;S.pin="";S.loginErr="";render()}},u.nama,h("span",{text:"@"+u.username})))))}).filter(Boolean))));
  const ini=u.nama.split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  return h("div",{class:"center pad"},h("div",{class:"panel pinpanel"},
    h("div",{class:"pinback"},backBtn(()=>{S.loginUser=null;S.pin="";S.loginErr="";render()},"Ganti akun"),h("span",{class:"small muted",text:"Ganti akun"})),
    h("div",{class:"pinwho"},h("div",{class:"pavatar",text:ini}),h("b",{text:u.nama}),h("span",{class:"small muted",text:(ROLE[u.role]||u.role)+" · @"+u.username})),
    h("div",{class:"field",style:"align-items:center"},h("label",{text:"Masukkan PIN 4 angka"}),dots),
    h("p",{class:"err",role:"alert",style:"text-align:center",text:S.loginErr}),
    h("div",{class:"keypad"},["1","2","3","4","5","6","7","8","9","","0","del"].map(k=>k===""?h("span"):h("button",{type:"button",onclick:()=>press(k),"aria-label":k==="del"?"Hapus":k},k==="del"?"⌫":k)))
  ));
}

/* ===== buka shift ===== */
function shiftScreen(){
  const myLok=S.cfg.lokasi.filter(l=>isBarista()?l.tipe==="inhouse":S.me.role==="kasir"?l.tipe!=="inhouse":true);
  const st=S.sf||(S.sf={lok:myLok[0]?.id,sesi:(new Date().getHours()*60+new Date().getMinutes())<13*60+25?"pagi":"sore",kas:""});
  const lokChips=h("div",{class:"chips"});const sesiChips=h("div",{class:"chips"});
  const paint=()=>{lokChips.replaceChildren(...myLok.map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(st.lok===l.id),onclick:()=>{st.lok=l.id;paint();paintBawa()}},l.nama)));
    sesiChips.replaceChildren(...(S.cfg.sesi||[{id:"pagi",nama:"Pagi",jam:""},{id:"sore",nama:"Sore",jam:""}]).map(x=>h("button",{type:"button",class:"chip","aria-pressed":String(st.sesi===x.id),onclick:()=>{st.sesi=x.id;paint()}},x.nama+(x.jam?" "+x.jam:""))))};
  paint();
  const kas=h("input",{id:"kasawal",inputmode:"numeric",placeholder:"Contoh: 100000",value:st.kas});kas.addEventListener("input",()=>st.kas=kas.value);
  st.bawa=st.bawa||{};st.lain=st.lain||"";
  const bawaBox=h("div",{class:"field"});
  const paintBawa=()=>{if(bikinDiTempat(st.lok)){bawaBox.replaceChildren();return}
    const all=K.ready?computeStock():{};const g=all.gudang||{},c=all[st.lok]||{};
    const lain=h("textarea",{id:"bawalain",rows:"2",placeholder:"Contoh: es batu 2 kantong, gelas 50, tisu 1 pack"});lain.value=st.lain;lain.addEventListener("input",()=>st.lain=lain.value);
    bawaBox.replaceChildren(h("label",{text:"Hari ini membawa apa saja?"}),
      h("span",{class:"small muted",text:"Isi jumlah cup dan snack yang Anda bawa dari gudang. Kosongkan yang tidak dibawa. Stok gudang otomatis berkurang dan dipindahkan ke gerobak."}),
      ...(()=>{const lokTipe=(S.cfg.lokasi.find(l=>l.id===st.lok)||{}).tipe||"gerobak";const list=produkList().filter(m=>!m.jual||m.jual.includes(lokTipe));
        const row=m=>{const u=satuanProduk(m);const i=h("input",{inputmode:"numeric",id:"b_"+m.id,placeholder:u,value:st.bawa[m.id]||""});i.addEventListener("input",()=>st.bawa[m.id]=i.value);
          return icard(prodThumb(m,"md"),[h("b",{text:m.nama}),h("div",{class:"small muted",text:"Gudang "+Math.round(g[pk(m.id)]||0)+" · sudah di gerobak "+Math.round(c[pk(m.id)]||0)})],i)};
        const minum=list.filter(m=>!m.stokJadi),snack=list.filter(m=>m.stokJadi);
        return [h("div",{class:"list"},...minum.map(row)),snack.length?h("label",{text:"Snack (pcs)"}):null,snack.length?h("div",{class:"list"},...snack.map(row)):null].filter(Boolean)})(),
      h("label",{for:"bawalain",text:"Barang lain (opsional)"}),lain)};
  paintBawa();
  const open=()=>{
    const noKas=bikinDiTempat(st.lok);
    if(!noKas&&(!kas.value.trim()||isNaN(parseInt(kas.value.replace(/\D/g,""))))){kas.classList.add("bad");kas.focus();toast("Isi uang kembalian (kas awal) terlebih dahulu. Jika tidak membawa, isi 0");return}
    const kasAwal=noKas?0:(parseInt(kas.value.replace(/\D/g,""))||0);
    const id=todayStr()+"_"+st.lok+"_"+st.sesi;
    const bawa={};if(!bikinDiTempat(st.lok))Object.entries(st.bawa||{}).forEach(([mid,v])=>{const q=parseInt(v);if(q>0)bawa[mid]=q});
    const lain=(st.lain||"").trim();
    {const g=computeStock().gudang||{};const lebih=Object.entries(bawa).filter(([mid,q])=>q>Math.max(0,Math.round(g[pk(mid)]||0)));
      if(lebih.length){toast("Stok gudang tidak cukup: "+lebih.map(([mid])=>produkById(mid)?.nama+" (sisa "+Math.max(0,Math.round(g[pk(mid)]||0))+")").join(", "));return}}
    const kerjaId=uid();
    S.shift={id,lokasiId:st.lok,sesi:st.sesi,tanggal:todayStr(),kasAwal,dibuka:Date.now(),kerjaId};
    {const kj={id:kerjaId,userId:S.me.id,nama:S.me.nama,role:S.me.role,lokasiId:st.lok,sesi:st.sesi,shiftId:id,tanggal:todayStr(),mulai:Date.now(),selesai:null};queue("set","kerja/"+kerjaId,kj);K.kerja[kerjaId]=kj}
    Object.entries(bawa).forEach(([mid,q])=>{const ref=uid();writeMutasi("gudang",pk(mid),-q,"kirim_keluar",{ref,ke:st.lok,bawaShift:id});writeMutasi(st.lok,pk(mid),q,"kirim_masuk",{ref,dari:"gudang",bawaShift:id})});
    const bw={[S.me.id]:{nama:S.me.nama,masuk:Date.now(),bawa,lain}};
    ls.set("shift",S.shift);
    queue("upsert","shifts/"+id,{
      create:{id,lokasiId:st.lok,sesi:st.sesi,tanggal:todayStr(),status:"buka",dibuka:Date.now(),kasir:bw,kasAwal},
      update:{kasir:bw,status:"buka",ditutup:null}
    });
    S.sf=null;S.view="kasir";S.buyerType=null;S.customer=null;S.cart=[];subscribeShift();render();toast(Object.keys(bawa).length?"Shift dibuka dan bawaan sudah dicatat. Selamat bekerja!":"Shift dibuka. Selamat bekerja!");
  };
  return h("div",{class:"center pad"},h("div",{class:"panel"},
    h("div",{style:"display:flex;align-items:center;gap:10px"},backBtn(()=>{S.view="kasir";render()}),
      h("h1",{style:"margin:0"},"Mulai shift",h("small",{text:bikinDiTempat(st.lok)?"Pilih lokasi dan shift":"Isi lokasi, bawaan, dan kas awal"}))),
    h("div",{class:"field"},h("label",{text:"Lokasi hari ini"}),lokChips),
    h("div",{class:"field"},h("label",{text:"Shift"}),sesiChips),
    bawaBox,
    bikinDiTempat(st.lok)?null:h("div",{class:"field"},h("label",{for:"kasawal",text:"Uang kembalian / kas awal (wajib)"}),kas,h("span",{class:"small muted",text:"Jika rekan Anda sudah membuka shift yang sama di lokasi ini, Anda otomatis bergabung. Kas awal cukup diisi oleh satu orang."})),
    h("button",{class:"btn",type:"button",onclick:open},"Buka shift")
  ));
}
const ROLE={owner:"Super Admin",gudang:"Gudang",barista:"Barista inhouse",kasir:"Riders"};
function avatarBtn(){const ini=(S.me?.nama||"?").split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  return h("button",{class:"avatar",type:"button","aria-label":"Profil & keluar akun",title:"Profil",onclick:()=>openSheet(profileSheet)},ini)}
function profileSheet(){
  const l=S.shift?lokNama(S.shift.lokasiId):null;
  const ini=(S.me?.nama||"?").split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  return h("div",{class:"sheet-bg",onclick:e=>{if(e.target===e.currentTarget)closeSheet_()}},
    h("div",{class:"confirm profmodal",role:"dialog","aria-label":"Profil"},
      h("button",{type:"button",class:"pclose","aria-label":"Tutup",onclick:closeSheet_},"✕"),
      h("div",{class:"pavatar",text:ini}),
      h("h2",{text:S.me.nama}),h("span",{class:"tag",text:ROLE[S.me.role]||S.me.role}),
      l?h("p",{class:"small muted",text:"Shift: "+l+" · "+(sesiInfo(S.shift.sesi)?.nama||S.shift.sesi)}):null,
      S.shift?h("p",{class:"small muted",text:"Keluar akun tidak menutup shift. Shift tetap terbuka, rekan Anda dapat melanjutkan, atau Anda dapat masuk kembali untuk melanjutkan atau menutup shift."}):null,
      h("button",{class:"btn",type:"button",onclick:()=>{if(S.shift&&isLapangan()){openSheet(confirmKeluar);return}logout();toast("Anda sudah keluar")}},"Keluar akun")));
}
/* ===== ringkasan habis tutup shift + penjualanku ===== */
function salesSummary(list){
  const ok=list.filter(s=>!s.void);const items={};const pay={};let omzet=0,mn=0,mk=0;
  ok.forEach(s=>{omzet+=s.total||0;pay[s.bayar]=(pay[s.bayar]||0)+(s.bayar==="poin"?(s.nilaiPoin||0):(s.total||0));
    s.items.forEach(i=>{const x=items[i.nama]||(items[i.nama]={qty:0,rp:0});x.qty+=i.qty;x.rp+=i.harga*i.qty;if(i.makanan??isMakanan(i.menuId))mk+=i.qty;else mn+=i.qty})});
  return{trx:ok.length,omzet,items:Object.entries(items).sort((a,b)=>b[1].qty-a[1].qty),pay,mn,mk,persona:ok.reduce((a,s)=>{if(s.persona)a[s.persona]=(a[s.persona]||0)+1;return a},{})};
}
const PAYC={tunai:"var(--brand)",qris:"var(--peach)",kasbon:"var(--lav)",poin:"var(--muted)"};
function itemRows(items,opt={}){
  const max=Math.max(1,...items.map(([,x])=>x.qty));const N=opt.top||5;
  const row=([n,x],i)=>{const m=(S.cfg?.menu||[]).find(z=>z.nama===n)||{nama:n,kategori:""};
    return h("div",{class:"irow"},
      h("span",{class:"rank r"+(i<3?i+1:0),text:String(i+1)}),
      prodThumb(m,"xs"),
      h("div",{class:"imain"},h("b",{class:"iname",text:n}),h("div",{class:"ibar"},h("i",{style:"width:"+Math.max(4,Math.round(x.qty/max*100))+"%"}))),
      h("div",{class:"iright"},h("b",{class:"iqty",text:x.qty+(m.id&&isMakanan(m.id)?" pcs":" cup")}),opt.noRp?null:h("span",{class:"isub",text:rp(x.rp)})))};
  const box=h("div",{class:"irows"},items.slice(0,N).map(row));
  if(items.length>N){const more=h("button",{type:"button",class:"linkbtn"},"Lihat semua ("+items.length+" menu)");
    more.addEventListener("click",()=>{more.remove();items.slice(N).forEach((it,j)=>box.append(row(it,N+j)))});box.append(more)}
  return box;
}
function heroCard(label,omzet,stats){
  return h("div",{class:"hero"},h("span",{class:"hl",text:label}),h("b",{class:"hv",text:rp(omzet)}),
    h("div",{class:"hstats"},stats.map(([v,k])=>h("div",{},h("b",{text:String(v)}),h("span",{text:k})))));
}
function secHead(t,sub){return h("div",{class:"shead"},h("b",{text:t}),sub?h("span",{class:"small muted",text:sub}):null)}
function payCard(pay){
  const e=Object.entries(pay).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);const tot=e.reduce((a,[,v])=>a+v,0)||1;
  return h("div",{class:"dcard"},secHead("Pembayaran"),
    h("div",{class:"stack"},e.map(([k,v])=>h("i",{style:"width:"+(v/tot*100)+"%;background:"+(PAYC[k]||"var(--line)"),title:(BAYAR[k]||k)}))),
    h("div",{class:"legend"},e.map(([k,v])=>h("div",{class:"lg"},h("span",{class:"dot2",style:"background:"+(PAYC[k]||"var(--line)")}),h("span",{class:"lgn",text:BAYAR[k]||k}),
      h("span",{class:"small muted",text:Math.round(v/tot*100)+"%"}),h("b",{text:rp(v)})))));
}
function personaCard(ps){
  const e=Object.entries(ps).sort((a,b)=>b[1]-a[1]);const max=Math.max(1,...e.map(([,v])=>v));
  return h("div",{class:"dcard"},secHead("Pembeli","jumlah transaksi per persona"),h("div",{class:"prow-list"},e.map(([k,v])=>h("div",{class:"prow"},h("span",{class:"pn",text:k}),
    h("div",{class:"ibar"},h("i",{style:"width:"+Math.max(4,Math.round(v/max*100))+"%"})),h("b",{class:"pv",text:String(v)})))));
}
function targetCard(sm,l){
  const bar=(v,t)=>h("div",{class:"ibar big"},h("i",{style:"width:"+Math.min(100,t?v/t*100:0)+"%"+(t&&v>=t?";background:var(--ok)":"")}));
  const row=(k,v,t)=>h("div",{class:"trow"},h("div",{class:"itop"},h("span",{text:k}),h("b",{text:v+" / "+t+(t&&v>=t?" ✓":"")})),bar(v,t));
  return h("div",{class:"dcard"},secHead("Target harian"),row("Minuman",sm.mn,l.targetMinuman),row("Makanan",sm.mk,l.targetMakanan||0));
}
function summaryBlock(sm,l,label){
  return [
    heroCard(label||"Omzet",sm.omzet,[[sm.trx,"transaksi"],[sm.mn,"minuman"],[sm.mk,"makanan"]]),
    l?.targetMinuman?targetCard(sm,l):null,
    h("div",{class:"dcard"},secHead("Produk terjual",sm.items.length?sm.items.length+" menu":""),sm.items.length?itemRows(sm.items):h("p",{class:"muted small",text:"Belum ada penjualan."})),
    Object.keys(sm.pay).length?payCard(sm.pay):null,
    Object.keys(sm.persona).length?personaCard(sm.persona):null].filter(Boolean);
}
/* ===== log kerja (jam mulai & selesai) + kalender ===== */
function kerjaAll(){return kerjaAllRaw().filter(k=>!k.hapus)}
function kerjaAllRaw(){
  const list=Object.values(pendingOf("kerja",K.kerja));
  const have=new Set(list.map(k=>k.shiftId+"|"+k.userId));
  Object.values(pendingOf("shifts",K.shifts)).forEach(sh=>Object.entries(sh.kasir||{}).forEach(([uid_,k])=>{if(have.has(sh.id+"|"+uid_)||!k.masuk)return;
    const sel=sh.ditutup&&sh.ditutup>k.masuk?sh.ditutup:null;
    list.push({id:"lama_"+sh.id+"_"+uid_,userId:uid_,nama:k.nama,lokasiId:sh.lokasiId,sesi:sh.sesi,shiftId:sh.id,tanggal:dayStr(k.masuk),mulai:k.masuk,selesai:sh.status==="tutup"?sel:null,lama:true})}));
  return list.sort((a,b)=>a.mulai-b.mulai);
}
const jmk=t=>t?new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"–";
function durTxt(a,b){if(!a||!b)return"";const m=Math.max(0,Math.round((b-a)/60000));return m>=60?Math.floor(m/60)+" jam"+(m%60?" "+m%60+" mnt":""):m+" mnt"}
const LOKC=["var(--brand)","#e0894a","#2f8f6b","#c0467a","#3a7bd5"];
function lokColor(id){const i=(S.cfg.lokasi||[]).findIndex(l=>l.id===id);return LOKC[(i<0?0:i)%LOKC.length]}
const CAL={m:null,sel:null,user:""};
function kalenderKerja(opt={}){
  const now=new Date();if(!CAL.m)CAL.m=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0");
  let [Y,M]=CAL.m.split("-").map(Number);
  const all=kerjaAll().filter(k=>opt.semua?(!CAL.user||k.userId===CAL.user):k.userId===S.me.id);
  const byDay={};all.forEach(k=>{const d=dayStr(k.mulai);(byDay[d]||(byDay[d]=[])).push(k)});
  const first=new Date(Y,M-1,1);const start=(first.getDay()+6)%7;const days=new Date(Y,M,0).getDate();
  const shift=d=>{const x=new Date(Y,M-1+d,1);CAL.m=x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0");CAL.sel=null;render()};
  const today=todayStr();
  const cells=[];for(let i=0;i<start;i++)cells.push(h("div",{class:"cday empty"}));
  for(let d=1;d<=days;d++){const k=Y+"-"+String(M).padStart(2,"0")+"-"+String(d).padStart(2,"0");const ev=byDay[k]||[];
    cells.push(h("button",{type:"button",class:"cday"+(k===today?" today":"")+(CAL.sel===k?" sel":"")+(ev.length?" has":""),onclick:()=>{CAL.sel=CAL.sel===k?null:k;render()}},
      h("span",{class:"cnum",text:String(d)}),
      h("div",{class:"cev"},ev.slice(0,3).map(e=>h("span",{class:"cbar",style:"background:"+lokColor(e.lokasiId),title:(e.nama||"")+" "+jmk(e.mulai)+"–"+(e.selesai?jmk(e.selesai):"…"),text:jmk(e.mulai)})),ev.length>3?h("span",{class:"cmore",text:"+"+(ev.length-3)}):null)))}
  const monthTot=all.filter(k=>dayStr(k.mulai).startsWith(CAL.m));
  const totMin=monthTot.reduce((a,k)=>a+(k.selesai?Math.max(0,k.selesai-k.mulai):0),0)/60000;
  const sel=CAL.sel?(byDay[CAL.sel]||[]):null;
  const users=opt.semua?[...new Map(kerjaAll().map(k=>[k.userId,k.nama])).entries()]:[];
  return h("div",{class:"dcard cal"},
    h("div",{class:"calhead"},h("button",{type:"button",class:"iconbtn","aria-label":"Bulan sebelumnya",onclick:()=>shift(-1)},"‹"),
      h("b",{text:first.toLocaleDateString("id-ID",{month:"long",year:"numeric"})}),
      h("button",{type:"button",class:"iconbtn","aria-label":"Bulan berikutnya",onclick:()=>shift(1)},"›")),
    opt.semua?h("div",{class:"chips"},h("button",{type:"button",class:"chip","aria-pressed":String(!CAL.user),onclick:()=>{CAL.user="";render()}},"Semua staf"),
      users.map(([id,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(CAL.user===id),onclick:()=>{CAL.user=id;render()}},n))):null,
    h("div",{class:"small muted",text:monthTot.length+" shift bulan ini"+(totMin>=1?" · total "+durTxt(1,1+totMin*60000):"")}),
    h("div",{class:"cgrid"},["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(d=>h("span",{class:"cdow",text:d})),cells),
    h("div",{class:"clegend"},(S.cfg.lokasi||[]).map(l=>h("span",{},h("i",{style:"background:"+lokColor(l.id)}),lokPendek(l.id)))),
    sel?h("div",{class:"csel"},h("b",{text:new Date(CAL.sel+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long"})}),
      sel.length?h("div",{class:"list"},sel.map(k=>h("div",{class:"item kitem",style:"border-left:4px solid "+lokColor(k.lokasiId)},
        h("div",{class:"itop"},h("b",{text:(opt.semua?(k.nama||"")+" · ":"")+lokPendek(k.lokasiId)+" · "+(sesiInfo(k.sesi)?.nama||k.sesi||"")}),h("span",{class:"small muted",text:k.selesai?durTxt(k.mulai,k.selesai):"masih buka"})),
        h("div",{class:"r"},h("div",{class:"small",text:"Mulai "+jmk(k.mulai)+" · Selesai "+(k.selesai?jmk(k.selesai):"belum")+(k.diubahOleh?" · diubah "+k.diubahOleh:"")}),
          opt.semua&&isOwner()?h("button",{class:"btn ghost small",type:"button",onclick:()=>openSheet(()=>kerjaSheet(k))},"Ubah"):null)))):h("p",{class:"muted small",text:"Tidak ada shift di hari ini."})):
      h("p",{class:"small muted",text:"Ketuk tanggal untuk melihat jam mulai dan selesai."}));
}
function tabJadwal(body){
  const today=kerjaAll().filter(k=>dayStr(k.mulai)===todayStr());
  body.append(h("p",{class:"small muted",text:"Jam mulai dan selesai tercatat otomatis saat riders atau barista menekan Mulai shift dan Shift selesai."}),
    h("div",{class:"dcard"},secHead("Hari ini",today.length+" shift"),today.length?h("div",{class:"list"},today.map(k=>h("div",{class:"item kitem",style:"border-left:4px solid "+lokColor(k.lokasiId)},
      h("div",{class:"itop"},h("b",{text:(k.nama||"")+" · "+lokPendek(k.lokasiId)}),h("span",{class:"tag "+(k.selesai?"":"ok"),text:k.selesai?"Selesai":"Sedang shift"})),
      h("div",{class:"r"},h("div",{class:"small",text:(sesiInfo(k.sesi)?.nama||k.sesi||"")+" · Mulai "+jmk(k.mulai)+" · Selesai "+(k.selesai?jmk(k.selesai)+" ("+durTxt(k.mulai,k.selesai)+")":"belum")}),
        isOwner()?h("button",{class:"btn ghost small",type:"button",onclick:()=>openSheet(()=>kerjaSheet(k))},"Ubah"):null)))):h("p",{class:"muted small",text:"Belum ada yang mulai shift hari ini."})),
    isOwner()?h("div",{class:"actions"},h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>kerjaSheet(null))},"+ Tambah jam kerja")):null,
    kalenderKerja({semua:true}),
    isOwner()?sesiCard():null);
}
function sesiCard(){
  const list=(S.cfg.sesi||[]).map(x=>{const m=String(x.jam||"").match(/(\d{1,2})[.:](\d{2})\D+(\d{1,2})[.:](\d{2})/);return{...x,a:m?m[1].padStart(2,"0")+":"+m[2]:"",b:m?m[3].padStart(2,"0")+":"+m[4]:""}});
  const ti=(x,k)=>{const i=h("input",{type:"time",value:x[k],"aria-label":x.nama+(k==="a"?" mulai":" selesai")});i.addEventListener("input",()=>x[k]=i.value);return i};
  return h("div",{class:"dcard"},secHead("Jam sesi","dipakai untuk pengingat Shift selesai"),
    h("div",{class:"list"},list.map(x=>h("div",{class:"item"},h("b",{text:x.nama}),h("div",{class:"rrow"},h("div",{class:"field"},h("label",{text:"Mulai"}),ti(x,"a")),h("div",{class:"field"},h("label",{text:"Selesai"}),ti(x,"b")))))),
    h("button",{class:"btn ghost",type:"button",onclick:()=>{if(list.some(x=>!x.a||!x.b)){toast("Isi jam mulai dan selesai semua sesi");return}
      const sesi=list.map(({a,b,...x})=>({...x,jam:a.replace(":",".")+"–"+b.replace(":",".")}));
      S.cfg={...S.cfg,sesi};ls.set("cfg",S.cfg);queue("update","config/app",{sesi});
      queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"sesi_ubah",ket:sesi.map(x=>x.nama+" "+x.jam).join(", ")});render();toast("Jam sesi disimpan")}},"Simpan jam sesi"));
}
function kerjaSheet(k){
  const staff=(S.users.list||[]).filter(u=>u.aktif!==false&&u.role!=="owner");
  const tm=t=>t?new Date(t).toTimeString().slice(0,5):"";
  const st={userId:k?.userId||staff[0]?.id||"",lokasiId:k?.lokasiId||S.cfg.lokasi[0]?.id,sesi:k?.sesi||(S.cfg.sesi||[])[0]?.id||"",tgl:k?dayStr(k.mulai):todayStr(),a:k?tm(k.mulai):"",b:k?tm(k.selesai):""};
  const lokFor=uid_=>{const r=(S.users.list||[]).find(u=>u.id===uid_)?.role;const l=S.cfg.lokasi.find(l=>r==="barista"?l.tipe==="inhouse":l.tipe!=="inhouse");return l?.id||S.cfg.lokasi[0]?.id};
  if(!k)st.lokasiId=lokFor(st.userId);
  const painters={};
  const chips=(opts,key,on)=>{const w=h("div",{class:"chips"});const p=()=>w.replaceChildren(...opts.map(([v,t])=>h("button",{type:"button",class:"chip","aria-pressed":String(st[key]===v),onclick:()=>{st[key]=v;p();on&&on(v)}},t)));painters[key]=p;p();return w};
  const inp=(type,key,id)=>{const i=h("input",{type,id,value:st[key]});i.addEventListener("input",()=>st[key]=i.value);return i};
  const at=(d,t)=>{const [H,M]=t.split(":").map(Number);const x=new Date(d+"T00:00:00");x.setHours(H,M,0,0);return x.getTime()};
  const audit=(aksi,ket)=>queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi,target:(S.users.list||[]).find(u=>u.id===st.userId)?.nama||k?.nama||"",ket});
  const save=()=>{if(!st.userId){toast("Pilih staf");return}if(!st.tgl||!st.a){toast("Isi tanggal dan jam mulai");return}
    const mulai=at(st.tgl,st.a);let selesai=st.b?at(st.tgl,st.b):null;if(selesai!=null&&selesai<=mulai)selesai+=86400000;
    const u=(S.users.list||[]).find(x=>x.id===st.userId);
    const id=k&&!k.lama?k.id:uid();
    const doc={...(k&&!k.lama?k:{}),id,userId:st.userId,nama:u?.nama||k?.nama||"",role:u?.role||k?.role,lokasiId:st.lokasiId,sesi:st.sesi,shiftId:k?.shiftId||null,tanggal:st.tgl,mulai,selesai,diubahOleh:S.me.nama,diubahAt:Date.now()};
    delete doc.lama;queue("set","kerja/"+id,doc);K.kerja[id]=doc;
    audit(k?"kerja_ubah":"kerja_baru",st.tgl+" "+st.a+"–"+(st.b||"belum selesai"));closeSheet_();toast("Jam kerja disimpan")};
  const del=()=>{const id=k.lama?uid():k.id;const doc={...(k.lama?{}:k),id,userId:k.userId,nama:k.nama,shiftId:k.shiftId||null,mulai:k.mulai,hapus:true,diubahOleh:S.me.nama,diubahAt:Date.now()};delete doc.lama;
    queue("set","kerja/"+id,doc);K.kerja[id]=doc;audit("kerja_hapus",dayStr(k.mulai)+" "+jmk(k.mulai));closeSheet_();toast("Jam kerja dihapus")};
  return sheetWrap(k?"Ubah jam kerja":"Tambah jam kerja",
    k?h("p",{class:"small muted",text:(k.nama||"")+" · tercatat "+jmk(k.mulai)+"–"+(k.selesai?jmk(k.selesai):"belum selesai")}):
      h("div",{class:"field"},h("label",{text:"Staf"}),chips(staff.map(u=>[u.id,u.nama]),"userId",v=>{st.lokasiId=lokFor(v);painters.lokasiId&&painters.lokasiId()})),
    h("div",{class:"field"},h("label",{text:"Lokasi"}),chips(S.cfg.lokasi.map(l=>[l.id,lokPendek(l.id)]),"lokasiId")),
    (S.cfg.sesi||[]).length?h("div",{class:"field"},h("label",{text:"Sesi"}),chips(S.cfg.sesi.map(x=>[x.id,x.nama]),"sesi")):null,
    h("div",{class:"field"},h("label",{for:"kj_t",text:"Tanggal"}),inp("date","tgl","kj_t")),
    h("div",{class:"rrow"},h("div",{class:"field"},h("label",{for:"kj_a",text:"Jam mulai"}),inp("time","a","kj_a")),h("div",{class:"field"},h("label",{for:"kj_b",text:"Jam selesai"}),inp("time","b","kj_b"))),
    h("p",{class:"small muted",text:"Kosongkan jam selesai kalau shift belum selesai. Perubahan tercatat di Riwayat."}),
    h("button",{class:"btn",type:"button",onclick:save},"Simpan"),
    k?h("button",{class:"btn danger",type:"button",onclick:del},"Hapus jam kerja ini"):null);
}
function trxHariIni(sales,shiftList){
  const jm=t=>new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
  const ok=sales.filter(x=>!x.void).sort((a,b)=>a.waktu-b.waktu);
  const cup=ok.reduce((a,x)=>a+x.items.reduce((y,i)=>y+i.qty,0),0),om=ok.reduce((a,x)=>a+(x.total||0),0);
  const out=[];
  kerjaAll().filter(k=>k.userId===S.me.id&&dayStr(k.mulai)===todayStr()).forEach(k=>{
    out.push(h("div",{class:"shiftband"},h("b",{text:lokPendek(k.lokasiId)+" · "+(sesiInfo(k.sesi)?.nama||k.sesi||"")}),
      h("span",{text:"Mulai "+jmk(k.mulai)+" sampai "+(k.selesai?jmk(k.selesai)+" ("+durTxt(k.mulai,k.selesai)+")":"sekarang (masih buka)")})))});
  out.push(h("div",{class:"hero mini"},h("span",{class:"hl",text:"Penjualan hari ini"}),h("b",{class:"hv",text:rp(om)}),
    h("div",{class:"hstats"},h("div",{},h("b",{text:String(ok.length)}),h("span",{text:"transaksi"})),h("div",{},h("b",{text:String(cup)}),h("span",{text:"cup/item"})),
      h("div",{},h("b",{text:ok.length?jm(ok[0].waktu)+"–"+jm(ok[ok.length-1].waktu):"–"}),h("span",{text:"jam jualan"})))));
  out.push(ok.length?h("div",{class:"dcard"},secHead("Daftar transaksi",ok.length+" transaksi"),h("div",{class:"trxlist"},ok.map(x=>h("div",{class:"trx"},
    h("span",{class:"tjam",text:x.jamNanti?"--:--":jm(x.waktu)}),
    h("div",{class:"tmain"},h("b",{text:x.items.map(i=>i.qty+"× "+i.nama).join(", ")}),h("span",{class:"small muted",text:[x.titik||(x.titikNanti?"Lokasi belum diisi":null),x.persona,BAYAR[x.bayar]||x.bayar].filter(Boolean).join(" · ")})),
    h("b",{class:"tamt",text:rp(x.total||0)})))))
    :h("p",{class:"muted",text:"Belum ada penjualan hari ini."}));
  return out;
}
function tabJualHari(body){
  const today=todayStr();
  const mine=salesAll().filter(x=>x.kasirId===S.me.id&&dayStr(x.waktu)===today);
  const sh=Object.values(pendingOf("shifts",K.shifts)).filter(x=>x.tanggal===today&&(x.kasir?.[S.me.id]||mine.some(y=>y.shiftId===x.id)));
  if(S.shift&&!sh.some(x=>x.id===S.shift.id))sh.push({...S.shift,kasir:{[S.me.id]:{masuk:S.shift.dibuka}}});
  body.append(...trxHariIni(mine,sh.sort((a,b)=>(a.dibuka||0)-(b.dibuka||0))));
}
function ruteCard(sales,mulai,selesai,title){
  const ok=sales.filter(x=>!x.void&&x.lokasiTipe!=="inhouse").sort((a,b)=>a.waktu-b.waktu);
  const stops=[];ok.forEach(x=>{const t=x.titik||"Lokasi belum diisi";const last=stops[stops.length-1];
    const cup=x.items.reduce((a,i)=>a+i.qty,0);
    if(last&&last.nama===t){last.akhir=x.waktu;last.trx++;last.cup+=cup;last.rp+=x.total||0;if(!last.geo&&x.titikGeo)last.geo=x.titikGeo}
    else stops.push({nama:t,mulai:x.waktu,akhir:x.waktu,trx:1,cup,rp:x.total||0,geo:x.titikGeo||null,kosong:!x.titik})});
  const jm=t=>t?new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"–";
  const dur=(a,b)=>{if(!a||!b)return"";const m=Math.round((b-a)/60000);if(m<1)return"";return m>=60?Math.floor(m/60)+" jam "+(m%60?m%60+" menit":""):m+" menit"};
  const lengkap=stops.every(x=>!x.kosong);
  const pts=stops.filter(x=>!x.kosong).map(x=>x.geo?x.geo.lat+","+x.geo.lng:x.nama);
  const uniq=pts.filter((x,i)=>i===0||x!==pts[i-1]);
  const maps=uniq.length?"https://www.google.com/maps/dir/?api=1&travelmode=driving"+(uniq.length>1?"&origin="+encodeURIComponent(uniq[0]):"")+"&destination="+encodeURIComponent(uniq[uniq.length-1])+(uniq.length>2?"&waypoints="+encodeURIComponent(uniq.slice(1,-1).join("|")):""):null;
  const node=(cls,t,main,sub)=>h("div",{class:"rnode "+cls},h("span",{class:"rdot"}),h("span",{class:"rtime",text:t}),h("div",{class:"rbody"},h("b",{text:main}),sub?h("span",{class:"small muted",text:sub}):null));
  return h("div",{class:"dcard"},secHead(title||"Rute perjalanan",mulai&&selesai&&dur(mulai,selesai)?"Total "+dur(mulai,selesai):""),
    !ok.length?h("p",{class:"muted small",text:"Belum ada penjualan di shift ini."}):null,
    h("div",{class:"rute"},
      node("start",jm(mulai),"Berangkat","Mulai shift"),
      ...stops.map((x,i)=>node(x.kosong?"warn":"",jm(x.mulai),(i+1)+". "+x.nama,(dur(x.mulai,x.akhir)?jm(x.mulai)+"–"+jm(x.akhir)+" ("+dur(x.mulai,x.akhir)+")":"Jam "+jm(x.mulai))+" · "+x.trx+" transaksi · "+x.cup+" cup · "+rp(x.rp))),
      selesai?node("end",jm(selesai),"Pulang","Selesai shift"):node("now","…","Masih berjualan",null)),
    !lengkap?h("p",{class:"small",style:"color:var(--bad);font-weight:600",text:"Ada lokasi penjualan yang belum diisi, jadi rutenya belum lengkap."}):null,
    maps&&lengkap?h("a",{class:"btn ghost small",href:maps,target:"_blank",rel:"noopener"},ico("pin"),"Lihat rute di Google Maps"):null);
}
function summaryScreen(){
  const R=S.summary;const sh=R.shift;const l=S.cfg.lokasi.find(x=>x.id===sh.lokasiId);
  const sm=salesSummary(salesAll().filter(s=>s.shiftId===sh.id));
  const day=salesSummary(salesAll().filter(s=>s.lokasiId===sh.lokasiId&&s.tanggal===sh.tanggal));
  const rejN=Object.values(R.reject||{}).reduce((a,r)=>a+r.qty,0);
  const done=()=>{S.summary=null;ls.set("summary",null);render()};
  const selCol=R.selisih<0?"--bad":R.selisih>0?"--warn":"--ok";
  const setor=h("div",{class:"dcard"},secHead("Setoran"),
    h("div",{class:"setor"},h("div",{},h("span",{class:"small muted",text:"Uang fisik"}),h("b",{text:rp(R.fisik)})),
      h("div",{},h("span",{class:"small muted",text:"Selisih"}),h("b",{style:"color:var("+selCol+")",text:R.selisih===0?"Pas ✓":(R.selisih>0?"+":"−")+rp(Math.abs(R.selisih))})),
      rejN?h("div",{},h("span",{class:"small muted",text:"Reject"}),h("b",{text:rejN+" item"})):null));
  const bl=summaryBlock(sm,null,"Omzet shift ini");
  const multi=day.trx!==sm.trx;
  return h("div",{class:"center pad"},h("div",{class:"panel wide sumwrap"},
    h("h1",{},"Shift selesai",h("small",{text:(l?.nama||sh.lokasiId)+" · "+(sesiInfo(sh.sesi)?.nama||sh.sesi)+" · "+new Date(sh.dibuka).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})+"–"+new Date(R.ditutup).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})})),
    bl[0],setor,l?.tipe!=="inhouse"?ruteCard(salesAll().filter(s=>s.shiftId===sh.id&&s.kasirId===S.me.id&&s.waktu>=(sh.dibuka||0)-60000),sh.dibuka,R.ditutup):null,!multi&&l?.targetMinuman?targetCard(day,l):null,...bl.slice(1),
    multi?h("h3",{class:"sec",text:"Total "+(l?.nama||"lokasi ini")+" hari ini (semua shift)"}):null,
    ...(multi?summaryBlock(day,l,"Omzet hari ini"):[]),
    h("div",{class:"row2"},h("button",{class:"btn ghost",type:"button",onclick:()=>{S.summary=null;ls.set("summary",null);S.view="penjualanku";render()}},ico("chart"),"Penjualan saya"),h("button",{class:"btn",type:"button",onclick:done},"Selesai"))));
}
function homeScreen(){
  subscribeStok();
  const since=new Date();since.setHours(0,0,0,0);since.setDate(since.getDate()-6);
  const mine=salesAll().filter(s=>s.kasirId===S.me.id&&!s.void&&s.waktu>=since.getTime());
  const sm=salesSummary(mine);
  const days=[...Array(7)].map((_,i)=>{const d=new Date(since);d.setDate(d.getDate()+i);const k=dayStr(d.getTime());
    const ls_=mine.filter(s=>dayStr(s.waktu)===k);return{k,d,cup:ls_.reduce((a,s)=>a+s.items.reduce((y,i)=>y+i.qty,0),0),rp:ls_.reduce((a,s)=>a+(s.total||0),0)}});
  const max=Math.max(1,...days.map(x=>x.cup));
  const best=days.reduce((a,x)=>x.cup>a.cup?x:a,days[0]);
  const today=days[6];
  const open=Object.values(pendingOf("shifts",K.shifts)).filter(x=>x.status==="buka"&&x.tanggal===todayStr());
  const jam=new Date().getHours();const salam=jam<11?"Selamat pagi":jam<15?"Selamat siang":jam<18?"Selamat sore":"Selamat malam";
  return h("div",{class:"center pad"},h("div",{class:"panel wide"},
    h("div",{style:"display:flex;justify-content:space-between;align-items:center;gap:10px"},h("h1",{style:"margin:0"},"Halo, "+S.me.nama,h("small",{text:salam+"! Berikut penjualan Anda seminggu terakhir"})),avatarBtn()),
    heroCard("Omzet 7 hari terakhir",sm.omzet,[[sm.mn+sm.mk,"cup/item"],[sm.trx,"transaksi"],[today.cup,"hari ini"]]),
    h("div",{class:"dcard"},h("div",{class:"r"},h("b",{text:"7 hari terakhir"}),h("span",{class:"small muted",text:best.cup?"Paling ramai: "+best.d.toLocaleDateString("id-ID",{weekday:"long"}):""})),
      h("div",{class:"wchart"},...days.map(x=>h("div",{class:"wcol",title:x.cup+" item · "+rp(x.rp)},h("span",{class:"wv",text:x.cup?String(x.cup):""}),
        h("div",{class:"wbar"},h("i",{style:"height:"+Math.round(x.cup/max*100)+"%"})),h("span",{class:"wd",text:x.d.toLocaleDateString("id-ID",{weekday:"short"}).slice(0,3)}))))),
    sm.items.length?h("div",{class:"dcard"},secHead("Produk terlaris Anda","7 hari terakhir"),itemRows(sm.items,{noRp:true})):
      h("p",{class:"muted small",text:"Belum ada penjualan minggu ini. Silakan mulai shift."}),
    open.length?h("p",{class:"small muted",text:"Sedang buka: "+open.map(x=>lokPendek(x.lokasiId)+" ("+Object.values(x.kasir||{}).map(k=>k.nama).join(", ")+")").join(" · ")}):null,
    h("button",{class:"btn big",type:"button",onclick:()=>{S.view="buka";render()}},"Mulai shift"),
    h("div",{class:"row2"},h("button",{class:"btn ghost",type:"button",onclick:()=>{S.view="penjualanku";render()}},ico("chart"),"Penjualan saya"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>{S.view="stok";render()}},"Lihat stok"))));
}
function penjualankuScreen(){
  const days=S.pkDays||7;const since=new Date();since.setHours(0,0,0,0);since.setDate(since.getDate()-(days-1));
  const mine=salesAll().filter(s=>s.kasirId===S.me.id&&s.waktu>=since.getTime());
  const byDay={};mine.forEach(s=>{const d=dayStr(s.waktu);(byDay[d]||(byDay[d]=[])).push(s)});
  const tot=salesSummary(mine);
  const app=h("div",{class:"app"});
  const top=h("header",{class:"topbar"},h("div",{class:"in pad"},
    backBtn(()=>{S.view="kasir";render()}),h("span",{class:"logo"}),
    h("div",{class:"who"},h("b",{text:"Penjualan saya"}),h("span",{text:S.me.nama+" · "+ROLE[S.me.role]})),h("span",{class:"sp"}),avatarBtn()));
  const body=h("div",{class:"menu pad stok"});
  body.append(h("div",{class:"chips"},[[1,"Hari ini"],[7,"7 hari"],[30,"30 hari"]].map(([n,t])=>h("button",{type:"button",class:"chip","aria-pressed":String(days===n),onclick:()=>{S.pkDays=n;render()}},t))));
  body.append(...summaryBlock(tot,null,days===1?"Omzet hari ini":"Omzet "+days+" hari terakhir"));
  if(days===1){const tdy=todayStr();const sh=Object.values(pendingOf("shifts",K.shifts)).filter(x=>x.tanggal===tdy&&x.kasir?.[S.me.id]);
    if(S.shift&&!sh.some(x=>x.id===S.shift.id))sh.push({...S.shift,kasir:{[S.me.id]:{masuk:S.shift.dibuka}}});
    body.append(...trxHariIni(mine.filter(x=>dayStr(x.waktu)===tdy),sh).filter(e=>!e.classList.contains("hero")))}
  body.append(h("h3",{class:"sec",text:"Kalender shift"}),kalenderKerja());
  body.append(h("h3",{class:"sec",text:"Per hari"}));
  const keys=Object.keys(byDay).sort().reverse();
  if(!keys.length)body.append(h("p",{class:"muted",text:"Belum ada penjualan di rentang ini."}));
  const dmax=Math.max(1,...keys.map(d=>salesSummary(byDay[d]).omzet));
  keys.forEach(d=>{const sm=salesSummary(byDay[d]);const loks=[...new Set(byDay[d].map(s=>lokPendek(s.lokasiId)))].join(", ");
    const det=h("details",{class:"dcard day"},h("summary",{},
      h("div",{class:"itop"},h("b",{text:new Date(d+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"short"})}),h("b",{text:rp(sm.omzet)})),
      h("div",{class:"ibar"},h("i",{style:"width:"+Math.max(3,Math.round(sm.omzet/dmax*100))+"%"})),
      h("div",{class:"small muted",text:loks+" · "+(sm.mn+sm.mk)+" cup/item · "+sm.trx+" transaksi · ketuk untuk detail"})),
      itemRows(sm.items,{top:99}),
      ...kerjaAll().filter(k=>k.userId===S.me.id&&dayStr(k.mulai)===d&&!bikinDiTempat(k.lokasiId)).map((k,i,arr)=>{const nx=arr[i+1];
        return ruteCard(byDay[d].filter(x=>x.shiftId===k.shiftId&&x.waktu>=k.mulai-60000&&(!nx||x.waktu<nx.mulai)),k.mulai,k.selesai,"Rute "+lokPendek(k.lokasiId)+" · "+(sesiInfo(k.sesi)?.nama||k.sesi||""))}));
    body.append(det)});
  app.append(top,body);return app;
}
function logout(){S.view="kasir";S.summary=null;ls.set("summary",null);S.sheet=null;S.me=null;ls.set("me",null);S.shift=null;ls.set("shift",null);S.cart=[];render()}

/* ===== data shift (live) ===== */
let unsubSales=null,unsubMembers=null;
function subscribeShift(){
  if(!S.db||!S.shift)return;
  unsubSales&&unsubSales();
  unsubSales=S.db.collection("sales").where("shiftId","==",S.shift.id).onSnapshot(snap=>{
    const m={};snap.docs.forEach(d=>m[d.id]=d.data());S.sales=m;S.online=!snap.metadata.fromCache;refreshLive();
  },()=>{});
}
function subscribeMembers(){
  if(!S.db||unsubMembers)return;
  unsubMembers=S.db.collection("members").onSnapshot(snap=>{S.members=snap.docs.map(d=>({id:d.id,...d.data()}));ls.set("members",S.members);if(S.sheet||K.tab==="member")render()},()=>{});
}
function allSales(){
  const m={...S.sales};
  S.outbox.forEach(o=>{if(o.path.startsWith("sales/")){const id=o.path.slice(6);if(o.op==="set")m[id]=o.data;else if(m[id])m[id]={...m[id],...o.data}}});
  return Object.values(m).filter(s=>s.shiftId===S.shift?.id).sort((a,b)=>b.waktu-a.waktu);
}
function shiftTotals(){
  const t={omzet:0,tunai:0,qris:0,transfer:0,kasbon:0,poin:0,cup:0,trx:0,mine:0};
  allSales().forEach(s=>{if(s.void)return;t.omzet+=s.total;t[s.bayar]=(t[s.bayar]||0)+(s.bayar==="poin"?(s.nilaiPoin||0):s.total);t.trx++;s.items.forEach(i=>t.cup+=i.qty);if(s.kasirId===S.me?.id)t.mine+=s.total});
  return t;
}

/* ===== kasir ===== */
let liveEls={};
const PAY=[["tunai","Tunai"],["qris","QRIS"],["kasbon","Kasbon"],["poin","Tukar poin"]];
function tipeList(){return S.cfg.tipePembeli||[{id:"staff",nama:"Staff",kasbon:true},{id:"tutor",nama:"Tutor",kasbon:true},{id:"tg",nama:"TG"},{id:"ausbildung",nama:"Ausbildung"},{id:"online",nama:"Online"},{id:"umum",nama:"Umum"}]}
function tipeNama(id){return tipeList().find(t=>t.id===id)?.nama||(id==="student"?"Student (belum dipilah)":id)}
function sesiInfo(id){return(S.cfg.sesi||[]).find(s=>s.id===id)}
function menuForLokasi(){const tipe=lokasi()?.tipe||"gerobak";return S.cfg.menu.filter(m=>!m.sembunyi&&(!m.jual||m.jual.includes(tipe)))}
function poinCart(){return S.cart.filter(c=>!isMakanan(c.menuId)).reduce((a,c)=>a+(c.qty||0),0)}
function isMakanan(menuId){const m=S.cfg.menu.find(x=>x.id===menuId);return m?.jenis==="makanan"}
function kasirScreen(){
  const l=lokasi();
  const app=h("div",{class:"app"});
  const sync=h("span",{class:"sync"});liveEls.sync=sync;
  const tMin=h("i");const tMak=h("i");const lMin=h("span");const lMak=h("span");Object.assign(liveEls,{tMin,tMak,lMin,lMak});
  const ses=sesiInfo(S.shift.sesi);
  const top=h("header",{class:"topbar"},
    h("div",{class:"in pad"},
      h("span",{class:"logo"}),
      h("div",{class:"who"},h("b",{text:l?.nama||"?"}),h("span",{text:S.me.nama+" · "+(ses?ses.nama+" "+ses.jam:"shift "+S.shift.sesi)})),
      h("span",{class:"sp"}),sync,h("div",{class:"tbtns"},
      h("button",{class:"iconbtn",type:"button",onclick:()=>openSheet(historySheet)},"Riwayat"),
      h("button",{class:"iconbtn",type:"button",onclick:()=>{S.view="penjualanku";render()}},"Penjualan"),
      h("button",{class:"iconbtn",type:"button",onclick:()=>{S.view="stok";K.tab="stok";render()}},"Stok"),
      h("button",{class:"iconbtn",type:"button","aria-label":"Lapor masalah",onclick:()=>openSheet(bugSheet)},"Lapor")),
      avatarBtn()
    ),
    l?.targetMinuman?h("div",{class:"target pad"},h("span",{text:"Hari ini"}),
      h("span",{class:"tl",text:"Minuman"}),h("div",{class:"tbar"},tMin),lMin,
      h("span",{class:"tl",text:"Makanan"}),h("div",{class:"tbar"},tMak),lMak):null
  );
  const menu=h("div",{class:"menu pad"});
  {const al=shiftAlert();if(al)menu.append(al)}
  if(isInhouse()){
    const cur=S.buyerType||"umum";
    menu.append(h("div",{class:"buyer"},
      h("span",{class:"small muted",style:"font-weight:700",text:"Pembeli"}),
      h("div",{class:"chips"},tipeList().map(t=>h("button",{type:"button",class:"chip","aria-pressed":String(cur===t.id),onclick:()=>{S.buyerType=t.id;if(S.customer&&S.customer.tipe!==t.id)S.customer=null;repriceCart();render()}},t.nama)),
        h("button",{type:"button",class:"chip"+(S.customer?"":" need"),onclick:()=>openSheet(memberSheet)},S.customer?(""+S.customer.nama+(S.custPoin!=null?" · "+S.custPoin+" poin":"")):"+ Nama pembeli (wajib)"))
    ));
  }else{
    menu.append(h("div",{class:"buyer"},h("div",{class:"chips"},
      h("button",{type:"button",class:"chip",onclick:()=>openSheet(titikSheet)},ico("pin"),(S.shift.titik?S.shift.titik+" · ubah":"Isi lokasi jualan")),
      h("button",{type:"button",class:"chip rschip",onclick:()=>{RS.items={};RS.titik=null;openSheet(restockSheet)}},ico("box"),"Minta restock"),(()=>{const n=Object.values(pendingOf("restock",K.restock)).filter(r=>S.shift&&r.lokasiId===S.shift.lokasiId&&r.items&&r.status!=="diterima"&&dayStr(r.waktu)===todayStr()).length;return n?h("button",{type:"button",class:"chip",onclick:()=>{const el=document.querySelector(".rssec");if(el)el.scrollIntoView({behavior:"smooth",block:"start"})}},ico("clock"),n+" restock belum datang"):null})())));
  }
  const grid=h("div",{class:"grid"});const list=menuForLokasi();
  const cats=[...new Set(list.map(m=>m.kategori||"Menu"))];
  const st=K.ready?(computeStock()[S.shift.lokasiId]||{}):null;
  cats.forEach(c=>{grid.append(h("div",{class:"cat",text:c}));
    list.filter(m=>(m.kategori||"Menu")===c).sort((a,b)=>(a.urut??0)-(b.urut??0)).forEach(m=>{
      const off=menuOff(m);const q=S.cart.filter(x=>x.menuId===m.id).reduce((a,x)=>a+x.qty,0);
      grid.append(h("button",{type:"button",class:"tile"+(off?" off":""),onclick:()=>{if(off){openSheet(()=>offSheet(m));return}addItem(m)}},
        q?h("span",{class:"qty",text:q}):null,h("b",{text:m.nama}),
        h("span",{class:"pr",text:off?"Habis":rp(price(m))}),!off&&st&&!m.tanpaStok&&!isInhouse()?h("span",{class:"sisa",text:"sisa "+Math.max(0,Math.round(st[pk(m.id)]||0))}):null));
    });
  });
  menu.append(grid);
  if(!isInhouse()){const rl=restockList(S.shift.lokasiId,true);
    menu.append(h("div",{class:"rssec"},h("div",{class:"r"},h("h3",{class:"sec",text:"Restock hari ini"}),h("button",{type:"button",class:"btn small rsbtn",onclick:()=>{RS.items={};RS.titik=null;openSheet(restockSheet)}},ico("box"),"Minta restock")),
      rl.length?h("p",{class:"small muted",text:"Centang jika barang sudah sampai. Stok gerobak bertambah saat dicentang."}):null,
      rl.length?h("div",{class:"list"},rl):h("p",{class:"muted small",text:"Belum ada permintaan restock hari ini."})))}
  const cart=h("aside",{class:"cart"+(S.cartOpen?" open":""),"aria-label":"Pesanan"});
  const t=cartTotals();
  const payOk={tunai:true,qris:true,transfer:true,kasbon:canKasbon(),poin:canPoin()};
  const payWhy={kasbon:"Kasbon hanya untuk Staff/Tutor inhouse yang sudah dipilih namanya",poin:"Tukar poin: pilih member inhouse yang poinnya cukup, isi 1 minuman saja"};
  cart.append(
    h("div",{class:"head pad"},h("h2",{text:"Pesanan"+(S.cart.length?" ("+t.qty+")":"")}),
      h("div",{style:"display:flex;gap:6px"},S.cart.length?h("button",{class:"iconbtn",type:"button",onclick:()=>{S.cart=[];S.discount=0;render()}},"Kosongin"):null,
        h("button",{class:"iconbtn cart-close",type:"button",onclick:()=>{S.cartOpen=false;render()}},"Tutup"))),
    h("div",{class:"lines pad"},S.cart.length?S.cart.map((it,i)=>cartLine(it,i)):h("div",{class:"empty",text:"Ketuk menu untuk menambah pesanan."})),
    h("div",{class:"foot pad"},
      h("div",{class:"sum"},h("span",{class:"muted",text:"Subtotal"}),h("span",{text:rp(t.sub)})),
      h("div",{class:"sum"},h("button",{type:"button",class:"iconbtn",onclick:()=>openSheet(discountSheet),disabled:!S.cart.length},S.discount?("Diskon "+S.discount+"%"):"+ Diskon"),h("span",{text:t.disc?"−"+rp(t.disc):""})),
      h("div",{class:"sum total"},h("span",{text:"Total"}),h("span",{text:rp(t.total)})),
      jamPicker(),
      !isInhouse()?lokPicker():null,
      !isInhouse()?h("div",{class:"persona"+(S.needPersona?" need":"")},h("span",{class:"small muted",style:"font-weight:700",text:"Persona pembeli"}),
        h("div",{class:"chips"},personaList().map(p=>h("button",{type:"button",class:"chip","aria-pressed":String(S.persona===p),onclick:()=>{S.persona=S.persona===p?null:p;S.needPersona=false;render()}},p)))):null,
      S.customer&&isInhouse()?h("div",{class:"small muted",text:"+"+poinCart()+" poin untuk "+S.customer.nama+" (1 poin per cup)"}):null,
      h("div",{class:"pay"},PAY.filter(([k])=>isInhouse()||(k!=="kasbon"&&k!=="poin")).map(([k,n])=>
        h("button",{class:"btn"+(k==="kasbon"||k==="poin"?" peach":""),type:"button",disabled:!S.cart.length||!payOk[k],title:payOk[k]?"":payWhy[k]||"",onclick:()=>checkout(k)},n))),
      h("button",{class:"btn ghost tutupbtn desk",type:"button",onclick:()=>openSheet(confirmTutup)},"Shift selesai")
    )
  );
  const bar=h("div",{class:"cartbar pad"},h("button",{class:"btn",type:"button",onclick:()=>{S.cartOpen=true;render()}},h("span",{text:S.cart.length?t.qty+" item":"Keranjang kosong"}),h("span",{text:rp(t.total)})),
    h("button",{class:"btn ghost tutupbtn",type:"button",onclick:()=>openSheet(confirmTutup)},"Shift selesai"));
  app.append(top,h("div",{class:"main"},menu,cart),bar);
  setTimeout(refreshLive);
  return app;
}
function cartLine(it,i){
  const quick=S.cfg.catatanCepat||["Less sugar","Less ice","Hot"];
  const mk=isMakanan(it.menuId);
  return h("div",{class:"line"},
    h("div",{class:"r1"},h("span",{text:it.nama}),h("span",{text:rp(it.harga*it.qty)})),
    h("div",{class:"r2"},
      mk?h("span"):h("div",{class:"notes"},quick.map(n=>h("button",{type:"button","aria-pressed":String(it.catatan.includes(n)),onclick:()=>{const k=it.catatan.indexOf(n);k>=0?it.catatan.splice(k,1):it.catatan.push(n);render()}},n))),
      h("div",{class:"step"},h("button",{type:"button","aria-label":"Kurangi",onclick:()=>{it.qty--;if(it.qty<=0)S.cart.splice(i,1);render()}},"−"),h("span",{text:it.qty}),h("button",{type:"button","aria-label":"Tambah",onclick:()=>{it.qty++;render()}},"+")))
  );
}
function addItem(m){
  const ex=S.cart.find(x=>x.menuId===m.id&&x.catatan.length===0);
  if(ex)ex.qty++;else S.cart.push({menuId:m.id,nama:m.nama,harga:price(m),qty:1,catatan:[],kategori:m.kategori||""});
  render();
}
function repriceCart(){S.cart.forEach(it=>{const m=S.cfg.menu.find(x=>x.id===it.menuId);if(m)it.harga=price(m)})}
function cartTotals(){const sub=S.cart.reduce((a,x)=>a+x.harga*x.qty,0);const disc=Math.round(sub*S.discount/100);
  const cups=S.cart.filter(x=>!isMakanan(x.menuId)).reduce((a,x)=>a+x.qty,0);
  return{sub,disc,total:sub-disc,qty:S.cart.reduce((a,x)=>a+x.qty,0),cups}}
function canKasbon(){return isInhouse()&&S.customer&&tipeList().find(t=>t.id===S.customer.tipe)?.kasbon}
function canPoin(){const need=S.cfg.poin?.tukar||10;return isInhouse()&&S.customer&&(S.custPoin||0)>=need&&S.cart.length===1&&S.cart[0].qty===1&&!isMakanan(S.cart[0].menuId)}

function lokPicker(){
  const wrap=h("div",{class:"persona"+(S.needLok?" need":"")},h("span",{class:"small muted",style:"font-weight:700",text:"Lokasi jualan"}));
  const t=S.shift.titik;
  const chips=h("div",{class:"chips"},
    t?h("button",{type:"button",class:"chip","aria-pressed":String(S.lokMode==="now"),onclick:()=>{S.lokMode="now";S.needLok=false;render()}},""+t):null,
    h("button",{type:"button",class:"chip",onclick:()=>{S.lokPick=true;openSheet(titikSheet)}},t?"Ganti lokasi":"Pilih lokasi"),
    h("button",{type:"button",class:"chip","aria-pressed":String(S.lokMode==="nanti"),onclick:()=>{S.lokMode="nanti";S.needLok=false;render()}},"Isi nanti"));
  wrap.append(chips);
  if(S.lokMode==="nanti")wrap.append(h("span",{class:"small muted",text:"Lokasi wajib diisi saat tutup shift."}));
  return wrap;
}
function jamPicker(){
  const wrap=h("div",{class:"persona"+(S.needJam?" need":"")},h("span",{class:"small muted",style:"font-weight:700",text:"Jam transaksi"}));
  const set=m=>{S.jamMode=m;S.needJam=false;render()};
  const chips=h("div",{class:"chips"},[["now","Jam saat ini"],["custom","Custom jam"],["nanti","Isi nanti"]].map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(S.jamMode===k),onclick:()=>set(k)},n)));
  wrap.append(chips);
  if(S.jamMode==="custom"){const i=h("input",{type:"time",id:"jamc",class:"jamc",value:S.jam||""});i.addEventListener("input",()=>{S.jam=i.value});wrap.append(i)}
  if(S.jamMode==="nanti")wrap.append(h("span",{class:"small muted",text:"Jam wajib diisi saat tutup shift."}));
  return wrap;
}
function checkout(bayar){
  const miss=[];
  if(!S.jamMode||(S.jamMode==="custom"&&!S.jam))miss.push(S.jamMode==="custom"?"isi jam custom":"jam transaksi");
  const lokOk=isInhouse()||S.lokMode==="nanti"||(S.lokMode==="now"&&S.shift.titik);
  if(!lokOk)miss.push("lokasi");
  if(!isInhouse()&&!S.persona)miss.push("persona");
  if(miss.length){S.needJam=!S.jamMode||(S.jamMode==="custom"&&!S.jam);S.needLok=!lokOk;S.needPersona=!isInhouse()&&!S.persona;S.cartOpen=true;render();toast("Pilih "+(miss.length>1?miss.slice(0,-1).join(", ")+" dan "+miss.at(-1):miss[0])+" terlebih dahulu");return}
  if(isInhouse()&&!S.customer){toast("Isi nama pembeli terlebih dahulu");S.cartOpen=false;openSheet(memberSheet);return}
  const t=cartTotals();const id=S.shift.id+"_"+uid();const l=lokasi();
  const poinPakai=bayar==="poin"?(S.cfg.poin?.tukar||10):0;
  const sale={id,shiftId:S.shift.id,lokasiId:S.shift.lokasiId,lokasiTipe:l?.tipe||"gerobak",tanggal:S.shift.tanggal,sesi:S.shift.sesi,
    titik:l?.tipe==="gerobak"&&S.lokMode!=="nanti"?(S.shift.titik||null):null,titikGeo:l?.tipe==="gerobak"&&S.lokMode!=="nanti"?(S.shift.titikGeo||null):null,titikNanti:l?.tipe==="gerobak"&&S.lokMode==="nanti",
    kasirId:S.me.id,kasirNama:S.me.nama,waktu:S.jamMode==="custom"?jamToTime(S.jam):Date.now(),jamManual:S.jamMode==="custom",jamNanti:S.jamMode==="nanti",dicatat:Date.now(),
    persona:!isInhouse()?(S.persona||null):(tipeNama(S.buyerType||"umum")),
    items:S.cart.map(x=>({menuId:x.menuId,nama:x.nama,harga:x.harga,qty:x.qty,catatan:x.catatan,makanan:isMakanan(x.menuId)})),
    subtotal:t.sub,diskonPersen:S.discount,diskon:t.disc,total:bayar==="poin"?0:t.total,nilaiPoin:bayar==="poin"?t.total:0,bayar,
    tipePembeli:isInhouse()?(S.buyerType||"umum"):"umum",
    pelangganId:S.customer?.id||null,pelangganNama:S.customer?.nama||null,
    poin:S.customer&&isInhouse()&&bayar!=="poin"?poinCart():0,
    poinDipakai:poinPakai,
    stamp:0,
    void:null};
  queue("set","sales/"+id,sale);S.sales[id]=sale;
  S.cart=[];S.discount=0;S.customer=null;S.custPoin=null;S.persona=null;S.jamMode=null;S.lokMode=null;S.needLok=false;S.needJam=false;S.needPersona=false;S.cartOpen=false;render();
  toast((PAY.find(p=>p[0]===bayar)?.[1]||bayar)+" "+rp(bayar==="poin"?t.total:t.total)+" tersimpan otomatis");
}
function personaList(){return S.cfg.persona||["Karyawan","Ibu pasar","Jamaah","Ojol","Anak sekolah","Satpam/Polisi","OB","Lainnya"]}
function jamToTime(j){if(!j)return Date.now();const[hh,mm]=j.split(":").map(Number);const d=new Date(S.shift.tanggal+"T00:00:00");d.setHours(hh,mm,0,0);return d.getTime()}
function titikSheet(){
  const inp=h("input",{id:"titik",placeholder:"Contoh: Masjid Pangpol 9",value:S.shift.titik||""});
  const recent=[...new Set([...salesAll().filter(s=>s.titik).sort((a,b)=>b.waktu-a.waktu).map(s=>s.titik),...(S.cfg.titikContoh||[])])].slice(0,12);
  const set=(v,geo)=>{v=v.trim();if(!v){toast("Isi nama lokasinya");return}S.shift.titik=v;S.shift.titikGeo=geo||null;ls.set("shift",S.shift);
    queue("update","shifts/"+S.shift.id,{titik:v,titikLog:{[Date.now()]:geo?{nama:v,lat:geo.lat,lng:geo.lng}:v}});
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"pindah_titik",target:v,lokasiId:S.shift.lokasiId,geo:geo||null});
    if(S.lokPick){S.lokMode="now";S.needLok=false;S.lokPick=false}closeSheet_();toast("Lokasi: "+v)};
  const gpsBtn=h("button",{class:"btn ghost",type:"button"},"Gunakan lokasi saya sekarang (GPS)");
  gpsBtn.addEventListener("click",()=>{
    if(!navigator.geolocation){toast("Perangkat ini tidak mendukung GPS");return}
    gpsBtn.disabled=true;gpsBtn.textContent="Mencari lokasi…";
    navigator.geolocation.getCurrentPosition(async pos=>{
      const geo={lat:+pos.coords.latitude.toFixed(5),lng:+pos.coords.longitude.toFixed(5)};let nama="";
      try{const r=await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&lat="+geo.lat+"&lon="+geo.lng,{headers:{"Accept-Language":"id"}});const j=await r.json();
        const a=j.address||{};nama=[a.amenity||a.building||a.shop||a.road,a.suburb||a.village||a.neighbourhood].filter(Boolean).join(", ")}catch(e){}
      inp.value=nama||("GPS "+geo.lat+", "+geo.lng);inp.dataset.lat=geo.lat;inp.dataset.lng=geo.lng;
      gpsBtn.disabled=false;gpsBtn.textContent="Lokasi ditemukan. Periksa namanya, lalu simpan";inp.focus()},
      ()=>{gpsBtn.disabled=false;gpsBtn.textContent="Gunakan lokasi saya sekarang (GPS)";toast("GPS tidak dapat diakses. Izinkan akses lokasi di browser atau ketik secara manual")},{enableHighAccuracy:true,timeout:15000});
  });
  return sheetWrap("Pindah / isi lokasi jualan",
    h("p",{class:"small muted",text:"Pindah tempat? Ubah di sini kapan saja. Transaksi berikutnya mencatat lokasi baru, sehingga terlihat lokasi mana yang paling laku."}),
    gpsBtn,
    h("div",{class:"chips"},recent.map(r=>h("button",{type:"button",class:"chip","aria-pressed":String(S.shift.titik===r),onclick:()=>set(r)},r))),
    h("div",{class:"field"},h("label",{for:"titik",text:"Atau ketik lokasi baru"}),inp),
    h("button",{class:"btn",type:"button",onclick:()=>set(inp.value,inp.dataset.lat?{lat:+inp.dataset.lat,lng:+inp.dataset.lng}:null)},"Simpan lokasi"));
}

function refreshLive(){
  const l=lokasi();
  if(liveEls.tMin&&l?.targetMinuman){
    let mn=0,mk=0;salesAll().forEach(s=>{if(s.void||s.lokasiId!==l.id||s.tanggal!==S.shift.tanggal)return;s.items.forEach(i=>{if(i.makanan??isMakanan(i.menuId))mk+=i.qty;else mn+=i.qty})});
    liveEls.tMin.style.width=Math.min(100,mn/l.targetMinuman*100)+"%";liveEls.lMin.textContent=mn+"/"+l.targetMinuman;
    liveEls.tMak.style.width=Math.min(100,mk/(l.targetMakanan||1)*100)+"%";liveEls.lMak.textContent=mk+"/"+(l.targetMakanan||0);
  }
  renderSync();
}
function renderSync(){
  const e=liveEls.sync;if(!e||!e.isConnected)return;
  const n=S.outbox.length;
  e.className="sync"+(n?" off":"");
  e.hidden=!!(!n&&S.db);e.textContent=n?(n+" belum tersinkron"):(S.db?"":"Offline");
}

/* ===== sheets ===== */
function openSheet(fn){S.sheet=fn;render()}
function closeSheet_(){S.sheet=null;render()}
function sheetWrap(title,...kids){
  return h("div",{class:"sheet-bg",onclick:e=>{if(e.target===e.currentTarget)closeSheet_()}},
    h("div",{class:"sheet pad",role:"dialog","aria-label":title},
      h("div",{style:"display:flex;justify-content:space-between;align-items:center;gap:8px"},h("h2",{text:title}),h("button",{class:"iconbtn",type:"button",onclick:closeSheet_},"Tutup")),
      ...kids));
}
function discountSheet(){
  const max=S.cfg.diskonMax??20;const opts=[0,5,10,15,20,25,30,50].filter(x=>x<=max);
  return sheetWrap("Diskon manual",
    h("p",{class:"muted small",text:"Maksimal "+max+"% (diatur owner)."}),
    h("div",{class:"chips"},opts.map(p=>h("button",{type:"button",class:"chip","aria-pressed":String(S.discount===p),onclick:()=>{S.discount=p;closeSheet_()}},p?p+"%":"Tanpa diskon"))));
}
function offSheet(m){
  if(!isInhouse()&&!m.tanpaStok&&m.nonaktif?.[S.shift.lokasiId]!==true)
    return sheetWrap(m.nama+" habis di gerobak",
      h("p",{class:"muted",text:"Stok "+m.nama+" di gerobak sudah habis. Silakan minta restock ke gudang. Setelah restock datang, menu ini otomatis aktif kembali."}),
      h("button",{class:"btn",type:"button",onclick:()=>{RS.items={[m.id]:5};RS.titik=null;openSheet(restockSheet)}},"Minta restock"));
  return sheetWrap(m.nama+" sedang habis",
    h("p",{class:"muted",text:"Menurut catatan, bahan menu ini habis di lokasi ini (atau ditandai habis). Jika bahannya ternyata masih ada, aktifkan kembali dan laporkan hitungan stok agar catatannya sesuai."}),
    h("button",{class:"btn",type:"button",onclick:()=>{setMenuOff(m,false);closeSheet_()}},"Aktifkan kembali"));
}
function setMenuOff(m,off){
  m.nonaktif={...(m.nonaktif||{}),[S.shift.lokasiId]:off};m.paksaAktif={...(m.paksaAktif||{}),[S.shift.lokasiId]:!off};ls.set("cfg",S.cfg);
  queue("update","config/app",{menu:S.cfg.menu});
  queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:off?"menu_nonaktif":"menu_aktif",menuId:m.id,lokasiId:S.shift.lokasiId});
}
function memberSheet(){
  subscribeMembers();
  const inh=isInhouse();const tipe=inh?(S.buyerType||"umum"):"gerobak";
  const q=h("input",{id:"cari",placeholder:"Cari atau ketik nama baru",autocomplete:"off"});
  const list=h("div",{class:"list"});
  const paint=()=>{
    const v=q.value.trim().toLowerCase();
    const found=S.members.filter(m=>m.tipe===tipe&&(!v||m.nama.toLowerCase().includes(v)||String(m.kode||"").toLowerCase().includes(v)||String(m.kelas||"").toLowerCase().includes(v))).slice(0,30);
    list.replaceChildren(...found.map(m=>h("button",{type:"button",class:"item",style:"text-align:left;background:var(--surface)",onclick:()=>{S.customer=m;S.custPoin=null;loadPoin(m);closeSheet_()}},
      h("div",{class:"r"},h("b",{text:m.nama}),h("span",{class:"tag",text:m.kelas||tipeNama(m.tipe)})))),
      v&&!found.some(m=>m.nama.toLowerCase()===v)?(inh&&tipe!=="umum"?h("button",{type:"button",class:"btn ghost",onclick:()=>openSheet(()=>memberBaruSheet({nama:q.value.trim(),tipe,pilih:true}))},"+ Daftarkan \""+q.value.trim()+"\" sebagai member baru"):
        h("button",{type:"button",class:"btn ghost",onclick:()=>{
        const nm=q.value.trim();const id="m_"+uid();const mem={id,nama:nm,tipe,dibuat:Date.now(),dibuatOleh:S.me.id};
        queue("set","members/"+id,mem);queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"member_baru",target:nm,lokasiId:S.shift?.lokasiId});(S.members.some(x=>x.id===mem.id)||S.members.push(mem));S.customer=mem;S.custPoin=0;closeSheet_();toast(nm+" ditambahkan");
      }},"+ Tambah \""+q.value.trim()+"\" sebagai "+(inh?tipeNama(tipe):tipe))):null,
      !found.length&&!v?h("p",{class:"muted small",text:"Belum ada nama "+tipe+". Ketik nama untuk menambahkan."}):null);
  };
  q.addEventListener("input",paint);paint();setTimeout(()=>q.focus(),50);
  const info=S.customer?customerInfo(S.customer):null;
  return sheetWrap(inh?"Pilih pembeli ("+tipe+")":"Stamp pelanggan",
    inh?h("p",{class:"muted small",text:"Poin dihitung otomatis: +1 poin untuk setiap cup minuman. "+(S.cfg.poin?.tukar||10)+" poin = 1 minuman gratis."}):h("p",{class:"muted small",text:"Beli "+(S.cfg.stamp?.target||10)+" gelas, gratis 1. Cukup pakai nama."}),
    info,
    S.customer?h("button",{class:"btn ghost",type:"button",onclick:()=>{S.customer=null;closeSheet_()}},"Lepas "+S.customer.nama):null,
    q,list);
}
function loadPoin(c){
  if(!S.db)return;S.db.collection("sales").where("pelangganId","==",c.id).get().then(snap=>{let p=0;snap.docs.forEach(d=>{const x=d.data();if(x.void)return;p+=(x.poin||0)-(x.poinDipakai||0)});
    if(S.customer?.id===c.id){S.custPoin=p-(c.poinDitukar||0);render()}}).catch(()=>{});
}
function customerInfo(c){
  const box=h("div",{class:"item"},h("div",{class:"r"},h("b",{text:c.nama}),h("span",{class:"muted small",text:"Menghitung…"})));
  if(S.db){S.db.collection("sales").where("pelangganId","==",c.id).get().then(snap=>{
    let poin=0,stamp=0,kas=0;snap.docs.forEach(d=>{const s=d.data();if(s.void)return;poin+=(s.poin||0)-(s.poinDipakai||0);stamp+=s.stamp||0;if(s.bayar==="kasbon"&&!s.lunas)kas+=s.total});
    poin-=c.poinDitukar||0;stamp-=c.stampDitukar||0;
    const t=S.cfg.stamp?.target||10;
    box.lastChild.lastChild.textContent=isInhouse()?(poin+" poin"+(kas?" · kasbon "+rp(kas):"")):((stamp%t)+"/"+t+" stamp"+(stamp>=t?" · bisa gratis 1!":""));
  }).catch(()=>{box.lastChild.lastChild.textContent="Tidak dapat memeriksa sekarang"})}
  return box;
}
function historySheet(){
  const sales=allSales();const t=shiftTotals();
  return sheetWrap("Riwayat shift ini",
    h("div",{class:"kv"},h("span",{class:"muted",text:"Omzet"}),h("b",{text:rp(t.omzet)}),
      h("span",{class:"muted",text:"Transaksi / gelas"}),h("span",{text:t.trx+" / "+t.cup}),
      h("span",{class:"muted",text:"Penjualan saya"}),h("span",{text:rp(t.mine)})),
    h("div",{class:"list"},sales.length?sales.map(s=>h("div",{class:"item"+(s.void?" void":"")},
      h("div",{class:"r"},h("b",{text:jam(s.waktu)+" · "+s.items.map(i=>i.qty+"× "+i.nama).join(", ")}),h("span",{class:"amt",text:rp(s.total)})),
      h("div",{class:"r small"},h("span",{class:"muted",text:s.kasirNama+" · "+s.bayar.toUpperCase()+(s.pelangganNama?" · "+s.pelangganNama:"")+(s.diskon?" · diskon "+s.diskonPersen+"%":"")}),
        s.void?h("span",{class:"tag bad",text:"Void: "+s.void.alasan}):(s.kasirId===S.me.id?h("button",{class:"iconbtn",type:"button",onclick:()=>openSheet(()=>voidSheet(s))},"Void"):null))
    )):h("p",{class:"muted",text:"Belum ada transaksi."})));
}
function voidSheet(s){
  const reasons=["Salah input","Pelanggan batal","Salah menu","Lainnya"];let pick=null;
  const chips=h("div",{class:"chips"});const other=h("input",{id:"alasan",placeholder:"Tulis alasannya",class:""});
  const paint=()=>chips.replaceChildren(...reasons.map(r=>h("button",{type:"button",class:"chip","aria-pressed":String(pick===r),onclick:()=>{pick=r;paint()}},r)));paint();
  return sheetWrap("Void transaksi "+jam(s.waktu),
    h("p",{class:"muted",text:rp(s.total)+" · "+s.items.map(i=>i.qty+"× "+i.nama).join(", ")+". Void tercatat di log dan dapat dilihat owner."}),
    chips,h("div",{class:"field"},other),
    h("button",{class:"btn danger",type:"button",onclick:()=>{
      const alasan=pick==="Lainnya"||!pick?other.value.trim():pick+(other.value.trim()?" – "+other.value.trim():"");
      if(!alasan){toast("Isi alasannya terlebih dahulu");return}
      const v={alasan,oleh:S.me.id,olehNama:S.me.nama,waktu:Date.now()};
      queue("update","sales/"+s.id,{void:v});
      queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"void",saleId:s.id,total:s.total,alasan});
      if(S.sales[s.id])S.sales[s.id]={...S.sales[s.id],void:v};
      openSheet(historySheet);toast("Transaksi di-void");
    }},"Void transaksi ini"));
}
function shiftLewat(){if(!S.shift)return null;
  if(S.shift.tanggal&&S.shift.tanggal!==todayStr())return"Shift ini dibuka pada "+new Date(S.shift.tanggal+"T00:00:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"short"})+" dan belum diselesaikan.";
  const jam=sesiInfo(S.shift.sesi)?.jam||"";const m=jam.match(/[–-]\s*(\d{1,2})[.:](\d{2})/);if(!m)return null;
  const end=new Date();end.setHours(+m[1],+m[2],0,0);
  return Date.now()>end.getTime()?"Jam shift "+(sesiInfo(S.shift.sesi)?.nama||"")+" sudah berakhir pukul "+m[1].padStart(2,"0")+"."+m[2]+".":null}
function shiftAlert(){const w=shiftLewat();if(!w)return null;
  return h("div",{class:"shalert",role:"alert"},h("div",{},h("b",{text:"Jangan lupa tekan Shift selesai"}),h("span",{text:w+" Penjualan sudah tersimpan otomatis, tinggal selesaikan shift dan hitung setoran."})),
    h("button",{class:"btn small",type:"button",onclick:()=>openSheet(confirmTutup)},"Shift selesai"))}
if(typeof window!=="undefined")setInterval(()=>{try{if(S.shift&&!S.sheet&&shiftLewat()&&!document.querySelector(".shalert")&&!document.activeElement?.matches?.("input,textarea"))render()}catch(e){}},60000);
function confirmKeluar(){
  return h("div",{class:"sheet-bg",onclick:e=>{if(e.target===e.currentTarget)closeSheet_()}},
    h("div",{class:"confirm",role:"alertdialog","aria-label":"Shift masih terbuka"},
      h("h2",{text:"Shift masih terbuka"}),
      h("p",{class:"muted",text:"Sebelum pulang, mohon tekan Shift selesai supaya setoran dan sisa stok tercatat. Keluar akun tidak menutup shift."}),
      h("button",{class:"btn",type:"button",onclick:()=>openSheet(confirmTutup)},"Shift selesai sekarang"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>{logout();toast("Anda sudah keluar. Shift masih terbuka")}},"Tetap keluar")));
}
function confirmTutup(){
  const t=shiftTotals();
  return h("div",{class:"sheet-bg",onclick:e=>{if(e.target===e.currentTarget)closeSheet_()}},
    h("div",{class:"confirm",role:"alertdialog","aria-label":"Selesaikan shift?"},
      h("h2",{text:"Selesaikan shift sekarang?"}),
      h("p",{class:"muted",text:lokNama(S.shift.lokasiId)+" · "+t.trx+" transaksi · "+rp(t.omzet)+". Setelah ini Anda akan menghitung uang, reject, dan sisa cup."}),
      h("div",{class:"row2"},h("button",{class:"btn ghost",type:"button",onclick:closeSheet_},"Batal"),h("button",{class:"btn danger",type:"button",onclick:()=>openSheet(closeSheet)},"Ya, shift selesai"))));
}
const REJ={};
function rejectAlasan(){return S.cfg.alasanReject||["Tumpah","Salah pembuatan","Rasa tidak sesuai","Komplain pembeli","Cup/tutup rusak","Lainnya"]}
function closeSheet(){
  const t=shiftTotals();const kasAwal=S.shift.kasAwal||0;const expect=kasAwal+t.tunai;
  const fisik=h("input",{id:"fisik",inputmode:"numeric",placeholder:"Total uang di laci"});
  const out=h("div",{class:"kv"});
  const lok=S.shift.lokasiId;const st=computeStock()[lok]||{};
  const soldQ={};allSales().forEach(sl=>{if(sl.void)return;sl.items.forEach(i=>soldQ[i.menuId]=(soldQ[i.menuId]||0)+i.qty)});
  const prods=bikinDiTempat(lok)?[]:produkList().filter(m=>(st[pk(m.id)]||0)>0||soldQ[m.id]);
  const cupBox=h("div",{class:"tblwrap"});
  const paintCup=()=>{const tb=h("table",{class:"tbl cuptbl"},h("thead",{},h("tr",{},h("th",{text:"Produk"}),h("th",{class:"num",text:"Bawa"}),h("th",{class:"num",text:"Terjual"}),h("th",{class:"num",text:"Reject"}),h("th",{class:"num",text:"Kembali ke gudang"}))),
    h("tbody",{},...prods.map(m=>{const rj=RJ[m.id]?.qty||0;const left=Math.max(0,Math.round(st[pk(m.id)]||0)-rj);const so=soldQ[m.id]||0;
      return h("tr",{},h("td",{text:m.nama}),h("td",{class:"num",text:String(left+so+rj)}),h("td",{class:"num",text:String(so)}),h("td",{class:"num"+(rj?" neg":""),text:String(rj)}),h("td",{class:"num"},h("b",{text:String(left)})))})));
    cupBox.replaceChildren(tb)};
  const RJ=REJ[S.shift.id]||(REJ[S.shift.id]={});
  const JN=(REJ["jam_"+S.shift.id]||(REJ["jam_"+S.shift.id]={}));
  const nanti=allSales().filter(sl=>sl.jamNanti&&!sl.void);
  const jamBox=nanti.length?h("div",{class:"field need"},h("label",{text:"Jam yang belum diisi ("+nanti.length+")"}),
    h("p",{class:"small muted",style:"margin:0",text:"Jam transaksi ini dipilih \"Isi nanti\". Isi jamnya sebelum menutup shift."}),
    h("div",{class:"list"},nanti.map(sl=>{const i=h("input",{type:"time",id:"jn_"+sl.id,value:JN[sl.id]||""});i.addEventListener("input",()=>JN[sl.id]=i.value);
      return h("div",{class:"item qrow"},h("div",{},h("b",{text:sl.items.map(x=>x.qty+"× "+x.nama).join(", ")}),h("div",{class:"small muted",text:rp(sl.total)+" · "+(BAYAR[sl.bayar]||sl.bayar)+(sl.persona?" · "+sl.persona:"")})),i)}))):null;
  const TN=(REJ["titik_"+S.shift.id]||(REJ["titik_"+S.shift.id]={}));
  const tNanti=allSales().filter(sl=>sl.titikNanti&&!sl.void);
  const recentT=[...new Set([...salesAll().filter(x=>x.titik).sort((a,b)=>b.waktu-a.waktu).map(x=>x.titik),...(S.shift.titik?[S.shift.titik]:[]),...(S.cfg.titikContoh||[])])].slice(0,15);
  const titikBox=tNanti.length?h("div",{class:"field need"},h("label",{text:"Lokasi yang belum diisi ("+tNanti.length+")"}),
    h("p",{class:"small muted",style:"margin:0",text:"Lokasi transaksi ini dipilih \"Isi nanti\". Isi lokasinya sebelum menutup shift."}),
    h("datalist",{id:"titikdl"},recentT.map(t=>h("option",{value:t}))),
    h("div",{class:"list"},tNanti.map(sl=>{const i=h("input",{id:"tn_"+sl.id,list:"titikdl",placeholder:"Nama lokasi",value:TN[sl.id]||""});i.addEventListener("input",()=>TN[sl.id]=i.value);
      return h("div",{class:"item"},h("div",{},h("b",{text:sl.items.map(x=>x.qty+"× "+x.nama).join(", ")}),h("div",{class:"small muted",text:(sl.jamNanti?"jam belum diisi":new Date(sl.waktu).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}))+" · "+rp(sl.total)+(sl.persona?" · "+sl.persona:"")})),
        recentT.length?h("div",{class:"chips",style:"margin:6px 0"},recentT.slice(0,5).map(t=>h("button",{type:"button",class:"chip",onclick:()=>{i.value=t;TN[sl.id]=t}},t))):null,i)}))):null;
  const rejBox=h("div",{class:"list"});
  const paintRej=()=>rejBox.replaceChildren(...prods.map(m=>{const r=RJ[m.id]||(RJ[m.id]={qty:0,alasan:"",lain:""});
    const body=h("div",{class:"rjbody"});
    const paintR=()=>{body.replaceChildren(
      h("div",{class:"step"},h("button",{type:"button","aria-label":"Kurangi",onclick:()=>{r.qty=Math.max(0,r.qty-1);paintR()}},"−"),h("span",{text:r.qty}),h("button",{type:"button","aria-label":"Tambah",onclick:()=>{r.qty++;paintR()}},"+")),
      r.qty?h("div",{class:"chips"},rejectAlasan().map(a=>h("button",{type:"button",class:"chip","aria-pressed":String(r.alasan===a),onclick:()=>{r.alasan=a;paintR()}},a))):null,
      r.qty&&r.alasan==="Lainnya"?(()=>{const i=h("input",{placeholder:"Tulis alasannya",value:r.lain});i.addEventListener("input",()=>r.lain=i.value);return i})():null);paintCup()};
    paintR();const _p=paintR;
    return h("div",{class:"item rjcard"},h("div",{class:"prow"},prodThumb(m,"md"),h("div",{},h("b",{text:m.nama}),h("div",{class:"small muted",text:"Di gerobak: "+Math.round(st[pk(m.id)]||0)}))),body)}));
  paintRej();
  const paint=()=>{const f=parseInt(fisik.value.replace(/\D/g,""));const d=isNaN(f)?null:f-expect;
    out.replaceChildren(...[h("span",{class:"muted",text:"Harusnya ada"}),h("b",{text:rp(expect)}),
      h("span",{class:"muted",text:"Uang fisik"}),h("span",{text:isNaN(f)?"–":rp(f)}),
      h("span",{class:"muted",text:"Selisih"}),h("span",{class:"big",style:d==null?"":"color:var("+(d<0?"--bad":d>0?"--warn":"--ok")+")",text:d==null?"–":(d===0?"Pas ✓":(d>0?"+":"−")+rp(Math.abs(d)))}),
      t.poin?h("span",{class:"muted",text:"Tukar poin (gratis)"}):null,t.poin?h("span",{text:rp(t.poin)}):null].filter(Boolean))};
  fisik.addEventListener("input",paint);paint();
  const sold={};allSales().forEach(sl=>{if(sl.void)return;sl.items.forEach(i=>{const x=sold[i.nama]||(sold[i.nama]={qty:0,rp:0});x.qty+=i.qty;x.rp+=i.harga*i.qty})});
  const soldRows=Object.entries(sold).sort((a,b)=>b[1].qty-a[1].qty);
  const disc=allSales().filter(sl=>!sl.void).reduce((a,sl)=>a+(sl.diskon||0),0);
  const ring=h("div",{class:"ringkas"},
    h("h3",{class:"sec",text:"Produk terjual shift ini"}),
    soldRows.length?h("div",{class:"kv"},...soldRows.flatMap(([n,x])=>[h("span",{text:x.qty+"× "+n}),h("span",{text:rp(x.rp)})]),
      disc?h("span",{class:"muted",text:"Diskon"}):null,disc?h("span",{text:"−"+rp(disc)}):null,
      h("b",{text:"Pendapatan ("+t.cup+" item)"}),h("b",{text:rp(t.omzet)})):h("p",{class:"muted small",text:"Belum ada penjualan."}),
    h("h3",{class:"sec",text:"Uang yang seharusnya ada"}),
    h("div",{class:"kv"},
      bikinDiTempat(S.shift.lokasiId)&&!kasAwal?null:h("span",{class:"muted",text:"Kembalian (kas awal)"}),bikinDiTempat(S.shift.lokasiId)&&!kasAwal?null:h("span",{text:rp(kasAwal)}),
      h("span",{class:"muted",text:"+ Penjualan tunai"}),h("span",{text:rp(t.tunai)}),
      h("b",{text:"Uang di laci seharusnya"}),h("b",{text:rp(expect)}),
      h("span",{class:"muted",text:"QRIS"}),h("span",{text:rp(t.qris)}),
      t.transfer?h("span",{class:"muted",text:"Transfer"}):null,t.transfer?h("span",{text:rp(t.transfer)}):null,
      t.kasbon?h("span",{class:"muted",text:"Kasbon (belum dibayar)"}):null,t.kasbon?h("span",{text:rp(t.kasbon)}):null,
      h("span",{class:"muted",text:"Setoran ke owner (tanpa kembalian)"}),h("b",{text:rp(t.tunai+t.qris+t.transfer)})));
  return sheetWrap("Shift selesai & setoran",ring,
    jamBox,titikBox,
    h("h3",{class:"sec",text:"Hitung uang fisik"}),
    h("p",{class:"muted small",text:"Hitung uang fisik di laci. Jika kurang, otomatis ditandai untuk diperiksa owner."}),
    h("div",{class:"field"},h("label",{for:"fisik",text:"Uang fisik"}),fisik),out,
    !prods.length?null:h("div",{class:"field"},h("label",{text:"Produk reject"}),
      h("p",{class:"small muted",style:"margin:0",text:"Ada yang tumpah, salah buat, atau rusak? Tambahkan jumlahnya, lalu pilih alasannya."}),rejBox),
    !prods.length?null:h("div",{class:"field"},h("label",{text:"Sisa cup otomatis kembali ke gudang"}),
      h("p",{class:"small muted",style:"margin:0",text:"Gak perlu ngitung. Sisa = bawa − kejual − reject, langsung masuk lagi ke stok gudang."}),cupBox),
    h("button",{class:"btn",type:"button",onclick:()=>{
      const f=parseInt(fisik.value.replace(/\D/g,""));if(isNaN(f)){toast("Isi uang fisik terlebih dahulu");return}
      const kosong=nanti.filter(sl=>!JN[sl.id]);if(kosong.length){toast("Isi terlebih dahulu jam "+kosong.length+" transaksi yang belum ada jamnya");return}
      const tk=tNanti.filter(sl=>!(TN[sl.id]||"").trim());if(tk.length){toast("Isi terlebih dahulu lokasi "+tk.length+" transaksi yang belum ada lokasinya");document.getElementById("tn_"+tk[0].id)?.focus();return}
      tNanti.forEach(sl=>{const v=TN[sl.id].trim();queue("update","sales/"+sl.id,{titik:v,titikNanti:false});S.sales[sl.id]={...(S.sales[sl.id]||sl),titik:v,titikNanti:false}});
      nanti.forEach(sl=>{const w=jamToTime(JN[sl.id]);queue("update","sales/"+sl.id,{waktu:w,jamNanti:false,jamManual:true});S.sales[sl.id]={...(S.sales[sl.id]||sl),waktu:w,jamNanti:false,jamManual:true}});
      const bad=Object.entries(RJ).find(([,r])=>r.qty>0&&(!r.alasan||(r.alasan==="Lainnya"&&!r.lain.trim())));
      if(bad){toast("Pilih alasan reject untuk "+(produkById(bad[0])?.nama||"produk"));return}
      const d=f-expect;const sisa={};const rejek={};
      Object.entries(RJ).forEach(([mid,r])=>{if(!r.qty)return;const al=r.alasan==="Lainnya"?r.lain.trim():r.alasan;rejek[mid]={qty:r.qty,alasan:al};
        writeMutasi(lok,pk(mid),-r.qty,"reject",{alasan:al,saatTutupShift:S.shift.id})});
      const stNow=computeStock()[lok]||{};
      if(!bikinDiTempat(lok))produkList().forEach(m=>{const q=Math.round(stNow[pk(m.id)]||0);if(q<=0)return;sisa[m.id]=q;
        const ref=uid();writeMutasi(lok,pk(m.id),-q,"balik_keluar",{ref,ke:"gudang",saatTutupShift:S.shift.id});writeMutasi("gudang",pk(m.id),q,"balik_masuk",{ref,dari:lok,saatTutupShift:S.shift.id})});
      queue("update","shifts/"+S.shift.id,{status:"tutup",ditutup:Date.now(),ditutupOleh:S.me.id,
        setoran:{kasAwal,tunai:t.tunai,qris:t.qris,kasbon:t.kasbon,omzet:t.omzet,harusnya:expect,fisik:f,selisih:d,perluCek:d<0},
        sisaCup:sisa,reject:rejek,dibalikin:true});delete REJ[S.shift.id];
      {const now=Date.now();Object.values(pendingOf("kerja",K.kerja)).filter(k=>k.shiftId===S.shift.id&&!k.selesai).forEach(k=>{queue("update","kerja/"+k.id,{selesai:now,ditutupOleh:S.me.nama});K.kerja[k.id]={...k,selesai:now}})}
      S.summary={shift:{...S.shift},ditutup:Date.now(),fisik:f,selisih:d,kasAwal,reject:rejek,sisa};ls.set("summary",S.summary);
      S.shift=null;ls.set("shift",null);S.sheet=null;unsubSales&&unsubSales();S.sales={};render();
      toast(d<0?"Shift ditutup. Selisih "+rp(d)+" ditandai untuk owner":"Shift ditutup. Terima kasih!");
    }},"Simpan & selesaikan shift"));
}
function bugSheet(){
  const ta=h("textarea",{id:"bug",rows:"4",placeholder:"Ceritakan apa yang aneh atau error"});
  return sheetWrap("Lapor masalah",
    h("p",{class:"muted small",text:"Laporan masuk ke dashboard owner."}),
    h("div",{class:"field"},ta),
    h("button",{class:"btn",type:"button",onclick:()=>{const v=ta.value.trim();if(!v){toast("Tulis masalahnya terlebih dahulu");return}
      const id=uid();queue("set","bugs/"+id,{id,teks:v,waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,lokasiId:S.shift?.lokasiId||null,layar:innerWidth+"x"+innerHeight,ua:navigator.userAgent.slice(0,160),status:"baru"});
      closeSheet_();toast("Terima kasih, laporan terkirim")}},"Kirim laporan"));
}

/* ===== STOK & GUDANG =====
   Model stok:
   - Bahan baku cuma ada di gudang. Opname bahan juga cuma di gudang.
   - Gudang "produksi" cup produk: bahan kepotong sesuai resep, stok produk di gudang nambah.
   - Gerobak & inhouse megang stok PRODUK (cup siap jual). Jualan motong stok produk di lokasi itu.
   - Tutup shift: hitung sisa cup, bisa dibalikin ke gudang.
   Kunci stok produk pakai awalan "p:" (mis. "p:kopsu") biar gak bentrok sama id bahan. */
const K={bahan:ls.get("bahan",null),mutasi:{},allSales:{},audit:{},shifts:{},rf:{jenis:"semua",user:"",lok:""},beli:{},restock:{},foto:{},inv:{},alat:{},kerja:{},subscribed:false,tab:"stok",lok:null,ready:false};
const GUDANG={id:"gudang",nama:"Gudang pusat",tipe:"gudang"};
const pk=id=>"p:"+id;
const isOwner=()=>S.me?.role==="owner";
const isGudang=()=>S.me?.role==="gudang";
const canSeeMoney=()=>isOwner()||isGudang();
const isBarista=()=>S.me?.role==="barista";
const isLapangan=()=>S.me?.role==="kasir"||S.me?.role==="barista";
function allLok(){return[GUDANG,...(S.cfg?.lokasi||[])]}
/* Inhouse bikin minuman di tempat: pegang stok BAHAN, jualan motong bahan sesuai resep.
   Gerobak pegang stok CUP jadi dari gudang. */
function bikinDiTempat(lokId){return(S.cfg?.lokasi||[]).find(l=>l.id===lokId)?.tipe==="inhouse"}
function lokCup(){return allLok().filter(l=>!bikinDiTempat(l.id))}
function lokBahan(){return allLok().filter(l=>l.id==="gudang"||bikinDiTempat(l.id))}
function lokNama(id){return allLok().find(l=>l.id===id)?.nama||id}
function lokPendek(id){const n=lokNama(id);return id==="gudang"?"Gudang":n.replace(/\s*\(contoh\)/,"")}
function bahanAll(){return K.bahan?.list||[]}
function bahanList(){return bahanAll().filter(b=>!b.tanpaStok)}
function bahanById(id){return bahanAll().find(b=>b.id===id)}
function menuAll(){return(S.cfg?.menu||[]).filter(m=>!m.sembunyi).slice().sort((a,b)=>(a.urut??0)-(b.urut??0))}
function produkList(){return(S.cfg?.menu||[]).filter(m=>!m.sembunyi&&!m.tanpaStok).slice().sort((a,b)=>(a.urut??0)-(b.urut??0))}
function produkById(id){return(S.cfg?.menu||[]).find(m=>m.id===id)}
function namaItem(key){return key.startsWith("p:")?(produkById(key.slice(2))?.nama||key):(bahanById(key)?.nama||key)}
function fmtQty(q,b){if(!b)return String(q);const k=b.kemasan;const s=(Math.round(q*10)/10).toLocaleString("id-ID")+" "+b.satuan;
  return k&&Math.abs(q)>=k.isi?s+" (≈"+(Math.round(q/k.isi*10)/10).toLocaleString("id-ID")+" "+k.nama+")":s}
function satuanProduk(m){return m?.stokJadi?"pcs":"cup"}
function fmtItem(key,q){return key.startsWith("p:")?(Math.round(q).toLocaleString("id-ID")+" "+satuanProduk(produkById(key.slice(2)))):fmtQty(q,bahanById(key))}

function subscribeStok(){
  if(K.subscribed||!S.db)return;K.subscribed=true;
  const mark=()=>{K.ready=true;if(!S.sheet)render();else refreshLive()};
  S.db.doc("config/bahan").onSnapshot(s=>{if(s.exists){K.bahan=s.data();ls.set("bahan",K.bahan)}mark()},()=>{});
  const col=(name,key)=>S.db.collection(name).onSnapshot(s=>{const m={};s.docs.forEach(d=>m[d.id]=d.data());K[key]=m;mark()},()=>{});
  col("mutasi","mutasi");col("sales","allSales");col("audit","audit");col("shifts","shifts");col("pembelian","beli");col("restock","restock");col("foto","foto");col("inventaris","inv");col("kerja","kerja");col("alat","alat");
}
function pendingOf(prefix,base){const m={...base};S.outbox.forEach(o=>{if(!o.path.startsWith(prefix+"/"))return;const id=o.path.slice(prefix.length+1);
  if(o.op==="set")m[id]=o.data;else if(o.op==="update"&&m[id])m[id]={...m[id],...o.data}});return m}
function mutasiAll(){return Object.values(pendingOf("mutasi",K.mutasi))}
function salesAll(){return Object.values(pendingOf("sales",{...K.allSales,...S.sales}))}

function computeStock(){
  const st={};const add=(l,b,q)=>{(st[l]||(st[l]={}))[b]=((st[l]||{})[b]||0)+q};
  mutasiAll().forEach(m=>add(m.lokasiId,m.bahanId,m.qty));
  const menuMap=Object.fromEntries((S.cfg?.menu||[]).map(m=>[m.id,m]));
  salesAll().forEach(s=>{if(s.void)return;const diTempat=bikinDiTempat(s.lokasiId);s.items.forEach(it=>{const m=menuMap[it.menuId];if(!m||m.tanpaStok&&!diTempat)return;
    if(diTempat)(m.resep||[]).forEach(r=>{if(!bahanById(r.bahanId)?.tanpaStok)add(s.lokasiId,r.bahanId,-r.qty*it.qty)});
    else add(s.lokasiId,pk(it.menuId),-it.qty)})});
  return st;
}
function usagePerDay(days=7){
  const since=Date.now()-days*864e5;const u={};
  mutasiAll().forEach(m=>{if(m.waktu<since)return;if((m.jenis==="produksi"||m.jenis==="waste")&&m.qty<0)u[m.bahanId]=(u[m.bahanId]||0)-m.qty});
  const mm=Object.fromEntries((S.cfg?.menu||[]).map(m=>[m.id,m]));
  salesAll().forEach(s=>{if(s.void||s.waktu<since)return;const dt=bikinDiTempat(s.lokasiId);s.items.forEach(it=>{u[pk(it.menuId)]=(u[pk(it.menuId)]||0)+it.qty;
    if(dt)(mm[it.menuId]?.resep||[]).forEach(r=>u[r.bahanId]=(u[r.bahanId]||0)+r.qty*it.qty)})});
  Object.keys(u).forEach(k=>u[k]/=days);return u;
}
function hargaSatuan(bahanId){
  const ms=mutasiAll().filter(m=>m.bahanId===bahanId&&m.jenis==="masuk"&&m.hargaSatuan).sort((a,b)=>b.waktu-a.waktu);
  return ms[0]?.hargaSatuan??bahanById(bahanId)?.harga??null;
}
function hppBahan(m){let t=0,ok=!!(m.resep||[]).length;(m.resep||[]).forEach(r=>{const x=hargaSatuan(r.bahanId);if(x==null)ok=false;else t+=x*r.qty});return ok?t:null}
function hpp(m){const b=hppBahan(m);return b==null?null:Math.round(b*(1+(S.cfg?.wastePersen||0)/100))}
function autoHabis(m,lok){if(!K.ready)return false;const st=computeStock()[lok]||{};
  if(bikinDiTempat(lok))return(m.resep||[]).some(r=>!bahanById(r.bahanId)?.tanpaStok&&(st[r.bahanId]||0)<r.qty);
  return(st[pk(m.id)]||0)<1}
function expiringSoon(days=7){const lim=Date.now()+days*864e5;return mutasiAll().filter(m=>m.jenis==="masuk"&&m.exp&&new Date(m.exp).getTime()<=lim).sort((a,b)=>a.exp.localeCompare(b.exp))}
function writeMutasi(lokasiId,bahanId,qty,jenis,extra={}){
  const id=uid();queue("set","mutasi/"+id,{id,waktu:Date.now(),lokasiId,bahanId,qty,jenis,oleh:S.me.id,olehNama:S.me.nama,...extra});
}
const num=v=>{const n=parseFloat(String(v).replace(",","."));return isNaN(n)?null:n};

/* ===== gambar produk ===== */
function fotoOf(m){return pendingOf("foto",K.foto)[m.id]?.dataUrl||null}
function prodThumb(m,size=""){
  const f=fotoOf(m);
  if(f)return h("img",{class:"thumb "+size,src:f,alt:m.nama});
  const ini=m.nama.split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();
  const tone=/non/i.test(m.kategori)?"t2":/snack|makan/i.test(m.kategori)?"t3":"t1";
  return h("div",{class:"thumb ph "+tone+" "+size,"aria-hidden":"true"},h("span",{text:ini}));
}
function phThumb(nama,tone,size){const ini=String(nama||"?").replace(/[^\p{L}\p{N}\s]/gu," ").trim().split(/\s+/).filter(w=>!/^\d/.test(w)).map(w=>w[0]).join("").slice(0,2).toUpperCase()||"?";
  return h("div",{class:"thumb ph "+tone+" "+size,"aria-hidden":"true"},h("span",{text:ini}))}
function bahanThumb(b,size="md"){if(!b)return phThumb("?","t2",size);const f=fotoOf(b);if(f)return h("img",{class:"thumb "+size,src:f,alt:b.nama});
  return phThumb(b.nama,isAlatBahan(b)?"t3":/kopi|susu|teh|coklat|matcha/i.test(b.kategori||b.nama)?"t1":"t2",size)}
function nameThumb(n,size="md"){return phThumb(n,"t3",size)}
function beliThumb(i,size="md"){return i.bahanId?bahanThumb(bahanById(i.bahanId)||{id:i.bahanId,nama:beliLabel(i)},size):nameThumb(beliLabel(i),size)}
function icard(thumb,kids,input,cls=""){return h("div",{class:"icard"+(cls||"")},thumb,h("div",{class:"icbody"},...kids),input||null)}
function pickFoto(m){
  const inp=h("input",{type:"file",accept:"image/*"});
  inp.addEventListener("change",()=>{const file=inp.files?.[0];if(!file)return;const img=new Image();const url=URL.createObjectURL(file);
    img.onload=()=>{const s=480;const c=document.createElement("canvas");const r=Math.min(1,s/Math.max(img.width,img.height));c.width=Math.round(img.width*r);c.height=Math.round(img.height*r);
      c.getContext("2d").drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
      const dataUrl=c.toDataURL("image/jpeg",0.82);queue("set","foto/"+m.id,{dataUrl,diubah:Date.now(),oleh:S.me.nama});K.foto[m.id]={dataUrl};render();toast("Foto "+m.nama+" disimpan")};
    img.onerror=()=>toast("File itu bukan gambar");img.src=url});
  inp.click();
}

/* ===== layar stok ===== */
function stokScreen(){
  subscribeStok();
  const kasirOnly=isLapangan();
  if(kasirOnly){K.lok=S.shift?.lokasiId||K.lok||(isBarista()?S.cfg.lokasi.find(l=>l.tipe==="inhouse")?.id:S.cfg.lokasi[0]?.id);K.tab=(isBarista()?BTABS.map(x=>x[0]):["stok"]).includes(K.tab)?K.tab:(isBarista()?"gstok":"stok")}
  else if(!K.tabInit){K.tab="dash";K.tabInit=true}
  const tabs=kasirOnly?(isBarista()?BTABS:[["stok","Stok gudang"]]):
    isOwner()?[["dash","Dashboard"],["stok","Stok"],["produk","Produk & HPP"],["beli","Pembelian"],["restock","Restock"],["member","Poin member"],["jadwal","Jadwal kerja"],["riwayat","Riwayat"],["akun","Akun & karyawan"]]:
    [["dash","Dashboard"],["stok","Stok"],["beli","Pembelian"],["restock","Restock"],["member","Poin member"],["riwayat","Riwayat"]];
  if(!tabs.some(([k])=>k===K.tab))K.tab=tabs[0][0];
  const app=h("div",{class:"app"});
  const sync=h("span",{class:"sync"});liveEls.sync=sync;
  const back=kasirOnly?backBtn(()=>{S.view="kasir";S.sheet=null;render()},"Kembali ke halaman awal"):null;
  const top=h("header",{class:"topbar"},
    h("div",{class:"in pad nowrap"},back,h("span",{class:"logo"}),
      h("div",{class:"who"},h("b",{text:kasirOnly?(isBarista()?"Stok & inventaris":"Stok gudang"):isOwner()?"Super Admin":"Gudang"}),h("span",{text:S.me.nama+" · "+ROLE[S.me.role]})),
      h("span",{class:"sp"}),sync,
      h("button",{class:"iconbtn",type:"button",onclick:()=>openSheet(bugSheet)},"Lapor"),
      avatarBtn()),
    tabs.length<2?null:h("nav",{class:"pad tabs"},tabs.map(([k,n])=>h("button",{type:"button",class:"tab","aria-pressed":String(K.tab===k),onclick:()=>{K.tab=k;render()}},n,
      k==="beli"&&Object.values(K.beli).some(p=>p.status==="diajukan")&&isOwner()?h("span",{class:"dot"}):null,
      k==="restock"&&!kasirOnly&&Object.values(K.restock).some(r=>r.status==="baru")?h("span",{class:"dot"}):null)))
  );
  const body=h("div",{class:"menu pad stok"});
  if(!K.ready&&!bahanList().length)body.append(h("p",{class:"muted",text:"Memuat data stok…"}));
  else ({jadwal:tabJadwal,member:tabMember,jualhari:tabJualHari,gstok:tabGStok,gprod:tabGProd,bwaste:tabBWaste,inv:tabInv,req:tabReq,dash:tabDash,stok:tabStok,produk:tabProduk,beli:tabBeli,restock:tabRestock,riwayat:tabRiwayat,akun:tabAkun}[K.tab]||tabStok)(body,kasirOnly);
  app.append(top,body);setTimeout(renderSync);return app;
}

function produkStokCards(st,loks,opts={}){
  const use=usagePerDay();
  return h("div",{class:"pgrid"},produkList().map(m=>{
    const key=pk(m.id);
    return h("button",{type:"button",class:"pcard",onclick:()=>openSheet(()=>produkSheet(m))},
      prodThumb(m),
      h("div",{class:"pbody"},h("b",{text:m.nama}),
        h("div",{class:"pstock"},loks.map(l=>{const q=st[l.id]?.[key]||0;const u=(use[key]||0)/Math.max(1,(S.cfg.lokasi||[]).length);
          return h("span",{class:"pill"+(q<=0?" neg":q<Math.max(5,u)?" low":"")},h("small",{text:lokPendek(l.id)}),h("b",{text:Math.round(q)}))}))));
  }));
}
function bahanTable(st,loks,withUse){
  const use=usagePerDay();const canFoto=isOwner()||isGudang();
  const qn=(q,b)=>(Math.round(q*10)/10).toLocaleString("id-ID")+" "+b.satuan;
  return h("div",{class:"list"},bahanList().map(b=>{const tot=loks.reduce((a,l)=>a+(st[l.id]?.[b.id]||0),0);const u=use[b.id]||0;const days=u>0?tot/u:null;
    const low=loks.some(l=>l.id==="gudang"&&(st.gudang?.[b.id]||0)<(b.minGudang||0));
    const th=bahanThumb(b);
    return icard(canFoto?h("button",{type:"button",class:"thumbbtn",title:fotoOf(b)?"Ganti foto":"Tambah foto",onclick:()=>pickFoto({id:b.id,nama:b.nama})},th):th,
      [h("b",{text:b.nama}),
       h("div",{class:"pstock"},loks.map(l=>{const q=st[l.id]?.[b.id]||0;const min=l.id==="gudang"?(b.minGudang||0):0;
         return h("span",{class:"pill"+(q<=0?" neg":q<min?" low":"")},h("small",{text:lokPendek(l.id)}),h("b",{text:qn(q,b)}))})),
       withUse&&days!=null?h("div",{class:"small "+(days<3?"neg":days<7?"low":"muted"),text:"Cukup ±"+Math.floor(days)+" hari"}):null,
       b.kemasan?h("div",{class:"small muted",text:"1 "+b.kemasan.nama}):null].filter(Boolean),null,low?" needbuy":"")}));
}
function tabStok(body,kasirOnly){
  const st=computeStock();
  if(kasirOnly){
    const l=allLok().find(x=>x.id===K.lok);
    if(bikinDiTempat(K.lok)){
      body.append(h("div",{class:"actions"},
        h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>opnameSheet(K.lok))},"Hitung bahan"),
        h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>wasteSheet(K.lok))},"Catat waste")),
        h("h3",{class:"sec",text:"Bahan di "+lokPendek(K.lok)}),bahanTable(st,[l],false));
      return;
    }
    const gud=allLok().find(x=>x.id==="gudang");
    body.append(h("p",{class:"small muted",text:"Stok cup di gudang untuk semua gerobak (Putih & Orange). Yang dibawa satu gerobak mengurangi stok untuk gerobak lain."+(S.shift?" Sisa stok gerobak Anda terlihat di setiap kartu menu di halaman penjualan.":"")}),
      h("h3",{class:"sec",text:"Stok gudang gerobak"}),produkStokCards(st,[gud]));
    return;
  }
  const exp=expiringSoon();const low=bahanList().filter(b=>(st.gudang?.[b.id]||0)<(b.minGudang||0));
  if(exp.length||low.length)body.append(h("div",{class:"alerts"},
    low.map(b=>h("div",{class:"alert warn"},h("b",{text:b.nama+" di gudang menipis"}),h("span",{text:"Sisa "+fmtQty(st.gudang?.[b.id]||0,b)+", minimal "+fmtQty(b.minGudang,b)}))),
    exp.slice(0,5).map(m=>{const b=bahanById(m.bahanId);const past=new Date(m.exp)<new Date();return h("div",{class:"alert "+(past?"bad":"warn")},h("b",{text:(b?.nama||m.bahanId)+(past?" sudah kadaluarsa":" hampir kadaluarsa")}),h("span",{text:"Batch masuk "+new Date(m.waktu).toLocaleDateString("id-ID")+" · exp "+new Date(m.exp).toLocaleDateString("id-ID")}))})));
  body.append(h("div",{class:"sechead"},h("h3",{class:"sec",text:"Cup siap jual (gerobak)"}),h("span",{class:"small muted",text:"Ketuk produk untuk detail"})),
    h("div",{class:"actions"},
      h("button",{class:"btn",type:"button",onclick:()=>openSheet(produksiSheet)},"Produksi cup"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>kirimSheet(false))},"Kirim cup ke gerobak"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>kirimSheet(true))},"Kembalikan sisa ke gudang"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>hitungCupSheet(null))},"Hitung sisa cup")),
    produkStokCards(st,lokCup()));
  body.append(h("div",{class:"sechead"},h("h3",{class:"sec",text:"Bahan baku"}),h("span",{class:"small muted",text:"Gudang + inhouse (dibuat di tempat)"})),
    h("div",{class:"actions"},
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>kirimBahanSheet(false))},"Kirim bahan ke inhouse"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>kirimBahanSheet(true))},"Kembalikan bahan ke gudang"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>opnameSheet(null))},"Stock opname bahan"),
      h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>wasteSheet(null))},"Catat waste")),
    bahanTable(st,lokBahan(),true),
    h("p",{class:"small muted",text:"Bahan gudang berkurang saat produksi cup. Bahan inhouse berkurang setiap ada penjualan inhouse, sesuai resep. \"Cukup untuk\" dihitung dari rata-rata pemakaian 7 hari terakhir."}));
}

/* ===== produksi: bahan → cup ===== */
function produksiSheet(){
  const st=computeStock().gudang||{};const vals={};
  const warn=h("div",{class:"small",style:"color:var(--bad);font-weight:600"});
  const check=()=>{const need={};Object.entries(vals).forEach(([id,v])=>{const n=parseInt(v)||0;(produkById(id)?.resep||[]).forEach(r=>{if(!bahanById(r.bahanId)?.tanpaStok)need[r.bahanId]=(need[r.bahanId]||0)+r.qty*n})});
    const short=Object.entries(need).filter(([b,q])=>q>(st[b]||0)).map(([b,q])=>bahanById(b)?.nama+" kurang "+fmtQty(q-(st[b]||0),bahanById(b)));
    warn.textContent=short.length?"Bahan tidak cukup: "+short.join(", "):"";return short};
  return sheetWrap("Produksi cup di gudang",
    h("p",{class:"small muted",text:"Isi jumlah cup yang dibuat. Bahan baku di gudang otomatis berkurang sesuai resep. Snack beli jadi: isi jumlah pcs yang masuk gudang."}),
    h("div",{class:"list"},produkList().map(m=>{const i=h("input",{inputmode:"numeric",id:"pd_"+m.id,placeholder:satuanProduk(m)});i.addEventListener("input",()=>{vals[m.id]=i.value;check()});
      return icard(prodThumb(m,"md"),[h("b",{text:m.nama}),h("div",{class:"small muted",text:"Di gudang: "+Math.round(st[pk(m.id)]||0)+" "+satuanProduk(m)})],i)})),
    warn,
    h("button",{class:"btn",type:"button",onclick:()=>{
      const items=Object.entries(vals).map(([id,v])=>[id,parseInt(v)||0]).filter(([,n])=>n>0);
      if(!items.length){toast("Isi minimal satu produk");return}
      check();
      items.forEach(([id,n])=>{const m=produkById(id);const ref=uid();
        (m.resep||[]).forEach(r=>{if(!bahanById(r.bahanId)?.tanpaStok)writeMutasi("gudang",r.bahanId,-r.qty*n,"produksi",{ref,produkId:id,cup:n})});
        writeMutasi("gudang",pk(id),n,"produksi",{ref,produkId:id,cup:n,hpp:hpp(m)})});
      closeSheet_();toast(items.reduce((a,[,n])=>a+n,0)+" cup diproduksi")}},"Simpan produksi"));
}

/* ===== kirim / balik cup ===== */
function cupRows(lokId,vals,placeholder){
  const st=computeStock()[lokId]||{};
  return produkList().map(m=>{const q=st[pk(m.id)]||0;const i=h("input",{inputmode:"numeric",id:"k_"+m.id,placeholder:placeholder?placeholder(q):"cup"});i.addEventListener("input",()=>vals[m.id]=i.value);
    return icard(prodThumb(m,"md"),[h("b",{text:m.nama}),h("div",{class:"small muted",text:"Ada: "+Math.round(q)+" "+satuanProduk(m)})],i)});
}
function kirimSheet(balik=false,fixedLok=null){
  const targets=S.cfg.lokasi.filter(l=>!bikinDiTempat(l.id));let to=fixedLok||targets[0]?.id;let vals={};
  const chips=h("div",{class:"chips"});const area=h("div",{class:"list"});
  const paint=()=>{chips.replaceChildren(...(fixedLok?[]:targets.map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(to===l.id),onclick:()=>{to=l.id;paint()}},lokPendek(l.id)))));
    vals={};area.replaceChildren(...cupRows(balik?to:"gudang",vals,balik?(q=>q?"sisa "+Math.round(q):"cup"):null))};
  paint();
  return sheetWrap(balik?"Kembalikan sisa cup ke gudang":"Kirim cup ke lokasi",
    fixedLok?null:h("div",{class:"field"},h("label",{text:balik?"Dari lokasi":"Ke lokasi"}),chips),
    h("p",{class:"small muted",text:balik?"Isi jumlah cup tidak laku yang dikembalikan.":"Isi jumlah cup yang dikirim. Kosongkan yang tidak dikirim."}),area,
    h("button",{class:"btn",type:"button",onclick:()=>{
      let n=0;Object.entries(vals).forEach(([id,v])=>{const q=parseInt(v);if(!q||q<=0)return;n+=q;const ref=uid();
        writeMutasi(balik?to:"gudang",pk(id),-q,balik?"balik_keluar":"kirim_keluar",{ref,ke:balik?"gudang":to});
        writeMutasi(balik?"gudang":to,pk(id),q,balik?"balik_masuk":"kirim_masuk",{ref,dari:balik?to:"gudang"})});
      if(!n){toast("Isi minimal satu produk");return}closeSheet_();toast(n+" cup "+(balik?"dikembalikan ke gudang":"dikirim ke "+lokPendek(to)))}},balik?"Simpan pengembalian":"Kirim"));
}
function hitungCupSheet(fixedLok){
  let lok=fixedLok||S.cfg.lokasi[0]?.id;let vals={};
  const chips=h("div",{class:"chips"});const area=h("div",{class:"list"});
  const paint=()=>{chips.replaceChildren(...(fixedLok?[]:lokCup().map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(lok===l.id),onclick:()=>{lok=l.id;paint()}},lokPendek(l.id)))));
    vals={};area.replaceChildren(...cupRows(lok,vals,q=>"Catatan: "+Math.round(q)))};
  paint();
  return sheetWrap("Hitung sisa cup",fixedLok?null:h("div",{class:"field"},h("label",{text:"Lokasi"}),chips),
    h("p",{class:"small muted",text:"Isi jumlah cup yang benar-benar ada. Selisih disimpan sebagai penyesuaian."}),area,
    h("button",{class:"btn",type:"button",onclick:()=>{const st=computeStock()[lok]||{};let n=0,dif=[];
      Object.entries(vals).forEach(([id,v])=>{if(v==="")return;const q=parseInt(v);if(isNaN(q))return;n++;const sys=st[pk(id)]||0;
        if(q!==sys){writeMutasi(lok,pk(id),q-sys,"opname",{fisik:q,sistem:sys});dif.push(produkById(id)?.nama)}});
      if(!n){toast("Isi minimal satu produk");return}closeSheet_();toast(dif.length?"Tersimpan. Ada selisih: "+dif.join(", "):"Tersimpan. Semua cocok ✓")}},"Simpan hitungan"));
}
function opnameSheet(fixedLok){
  let lok=fixedLok||"gudang";let vals={};
  const chips=h("div",{class:"chips"});const area=h("div",{class:"list"});
  const paint=()=>{const st=computeStock()[lok]||{};chips.replaceChildren(...(fixedLok?[]:lokBahan().map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(lok===l.id),onclick:()=>{lok=l.id;paint()}},lokPendek(l.id)))));
    vals={};area.replaceChildren(...bahanList().map(b=>{const i=h("input",{inputmode:"decimal",id:"q_"+b.id,placeholder:"Fisik ("+b.satuan+")"});i.addEventListener("input",()=>vals[b.id]=i.value);
      return icard(bahanThumb(b),[h("b",{text:b.nama}),h("div",{class:"small muted",text:"Catatan: "+fmtQty(st[b.id]||0,b)})],i)}))};
  paint();
  return sheetWrap(fixedLok?"Hitung bahan di "+lokPendek(fixedLok):"Stock opname bahan",fixedLok?null:h("div",{class:"field"},h("label",{text:"Lokasi"}),chips),
    h("p",{class:"small muted",text:"Isi jumlah fisik bahan. Selisih dengan catatan disimpan sebagai penyesuaian."}),area,
    h("button",{class:"btn",type:"button",onclick:()=>{const st=computeStock()[lok]||{};let n=0,dif=[];
      Object.entries(vals).forEach(([b,v])=>{const q=num(v);if(q==null)return;n++;const d=q-(st[b]||0);if(Math.abs(d)>1e-9){writeMutasi(lok,b,d,"opname",{fisik:q,sistem:st[b]||0});dif.push(bahanById(b)?.nama)}});
      if(!n){toast("Isi minimal satu bahan");return}
      if(lok==="gudang")queue("set","config/opname",{terakhir:Date.now(),oleh:S.me.nama});
      closeSheet_();toast(dif.length?"Tersimpan. Ada selisih: "+dif.join(", "):"Tersimpan. Semua cocok ✓")}},"Simpan hitungan"));
}
function kirimBahanSheet(balik){
  const targets=(S.cfg.lokasi||[]).filter(l=>bikinDiTempat(l.id));let to=targets[0]?.id;let vals={};
  const chips=h("div",{class:"chips"});const area=h("div",{class:"list"});
  const paint=()=>{const st=computeStock()[balik?to:"gudang"]||{};
    chips.replaceChildren(...(targets.length>1?targets.map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(to===l.id),onclick:()=>{to=l.id;paint()}},lokPendek(l.id))):[]));
    vals={};area.replaceChildren(...bahanList().map(b=>{const i=h("input",{inputmode:"decimal",id:"kb_"+b.id,placeholder:b.satuan});i.addEventListener("input",()=>vals[b.id]=i.value);
      return icard(bahanThumb(b),[h("b",{text:b.nama}),h("div",{class:"small muted",text:"Ada: "+fmtQty(st[b.id]||0,b)})],i)}))};
  paint();
  if(!to)return sheetWrap("Kirim bahan",h("p",{class:"muted",text:"Belum ada lokasi inhouse."}));
  return sheetWrap(balik?"Kembalikan bahan ke gudang":"Kirim bahan ke "+lokPendek(to),chips,
    h("p",{class:"small muted",text:"Isi jumlah dalam satuan pakai (gram/ml/pcs). Kosongkan yang tidak dikirim."}),area,
    h("button",{class:"btn",type:"button",onclick:()=>{let n=0;
      Object.entries(vals).forEach(([b,v])=>{const q=num(v);if(!q||q<=0)return;n++;const ref=uid();
        writeMutasi(balik?to:"gudang",b,-q,balik?"balik_keluar":"kirim_keluar",{ref,ke:balik?"gudang":to});
        writeMutasi(balik?"gudang":to,b,q,balik?"balik_masuk":"kirim_masuk",{ref,dari:balik?to:"gudang"})});
      if(!n){toast("Isi minimal satu bahan");return}closeSheet_();toast(n+" bahan "+(balik?"dikembalikan ke gudang":"dikirim ke "+lokPendek(to)))}},balik?"Simpan pengembalian":"Kirim"));
}
function wasteSheet(fixedLok){
  let lok=fixedLok||"gudang";let jenis=lok==="gudang"||bikinDiTempat(lok)?"bahan":"produk";let item=null;let alasan="Basi / rusak";
  const box=h("div",{class:"list"});const qty=h("input",{id:"wq",inputmode:"decimal"});const note=h("input",{id:"wn",placeholder:"Catatan (opsional)"});
  const paint=()=>{
    const items=jenis==="bahan"?bahanList().map(b=>[b.id,b.nama]):produkList().map(m=>[pk(m.id),m.nama]);
    if(!items.some(([k])=>k===item))item=items[0]?.[0];
    qty.placeholder=jenis==="bahan"?"Jumlah ("+(bahanById(item)?.satuan||"")+")":"Jumlah cup";
    box.replaceChildren(
      fixedLok?null:h("div",{class:"field"},h("label",{text:"Lokasi"}),h("div",{class:"chips"},allLok().map(l=>h("button",{type:"button",class:"chip","aria-pressed":String(lok===l.id),onclick:()=>{lok=l.id;jenis=bikinDiTempat(lok)?"bahan":lok==="gudang"?jenis:"produk";paint()}},lokPendek(l.id))))),
      lok==="gudang"?h("div",{class:"field"},h("label",{text:"Yang terbuang"}),h("div",{class:"chips"},[["bahan","Bahan baku"],["produk","Cup jadi"]].map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(jenis===k),onclick:()=>{jenis=k;paint()}},n)))):null,
      h("div",{class:"field"},h("label",{text:jenis==="bahan"?"Bahan":"Produk"}),h("div",{class:"chips"},items.map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(item===k),onclick:()=>{item=k;paint()}},n)))),
      h("div",{class:"field"},h("label",{text:"Alasan"}),h("div",{class:"chips"},["Basi / rusak","Kadaluarsa","Tumpah","Salah pembuatan"].map(a=>h("button",{type:"button",class:"chip","aria-pressed":String(alasan===a),onclick:()=>{alasan=a;paint()}},a)))))};
  paint();
  return sheetWrap("Catat waste",box,h("div",{class:"field"},h("label",{for:"wq",text:"Jumlah terbuang"}),qty),note,
    h("button",{class:"btn",type:"button",onclick:()=>{const q=num(qty.value);if(!q||q<=0){toast("Isi jumlahnya terlebih dahulu");return}
      const nilai=item.startsWith("p:")?hpp(produkById(item.slice(2))):hargaSatuan(item);
      writeMutasi(lok,item,-q,"waste",{alasan,catatan:note.value.trim(),nilai:nilai!=null?Math.round(nilai*q):null});
      closeSheet_();toast("Waste tercatat"+(nilai!=null&&canSeeMoney()?" (rugi "+rp(nilai*q)+")":""))}},"Simpan"));
}

/* ===== produk & HPP (kartu bergambar) ===== */
function tabProduk(body){
  if(!isOwner()){body.append(h("p",{class:"muted",text:"Hanya Super Admin."}));return}
  body.append(h("p",{class:"small muted",text:"HPP dihitung otomatis dari harga beli bahan terakhir. Ketuk produk untuk mengubah takaran resep (HPP ikut terhitung ulang), harga, dan foto."}));
  if(isOwner())body.append(h("button",{class:"btn",type:"button",style:"margin-bottom:12px",onclick:()=>openEditor(null)},"+ Produk / resep baru"));
  const hidden=isOwner()?(S.cfg?.menu||[]).filter(m=>m.sembunyi&&m.jenis!=="promo"):[];
  const items=[...menuAll().filter(m=>m.jenis!=="promo"),...hidden.map(m=>({...m,kategori:"Disembunyiin"}))];const kats=[...new Set(items.map(m=>m.kategori||"Lainnya"))];
  if(!K.pkat||(K.pkat!=="Semua"&&!kats.includes(K.pkat)))K.pkat=kats[0]||"Semua";
  body.append(h("div",{class:"chips katchips"},...[...kats,"Semua"].map(k=>h("button",{type:"button",class:"chip","aria-pressed":String(K.pkat===k),onclick:()=>{K.pkat=k;render()}},
    k+" ",h("span",{class:"muted",text:String(k==="Semua"?items.length:items.filter(m=>(m.kategori||"Lainnya")===k).length)})))));
  body.append(h("div",{class:"hgrid"},items.filter(m=>K.pkat==="Semua"||(m.kategori||"Lainnya")===K.pkat).map(m=>{const c=hpp(m);const p=m.harga?.inhouse??m.harga?.default??0;const mg=c!=null&&p?Math.round((p-c)/p*100):null;
    return h("button",{type:"button",class:"hcard",onclick:()=>openSheet(()=>produkSheet(S.cfg.menu.find(x=>x.id===m.id)||m))},
      prodThumb(m,"lg"),
      h("div",{class:"hbody"},h("span",{class:"small muted",text:m.kategori||""}),h("b",{class:"hname",text:m.nama}),
        h("div",{class:"hnums"},
          h("div",{},h("small",{text:"HPP"}),h("b",{text:c==null?"–":rp(c)})),
          isOwner()?h("div",{},h("small",{text:"Jual"}),h("b",{text:rp(p)})):null,
          isOwner()&&mg!=null?h("span",{class:"mchip"+(mg<40?" low":""),text:"Margin "+mg+"%"}):null)))})));
}
function resepInline(m){
  const q={};(m.resep||[]).forEach((r,i)=>q[i]=String(r.qty));
  const tot=h("div",{class:"bignum"});const saveBtn=h("button",{class:"btn",type:"button",disabled:true},"Simpan takaran");
  const cur=()=>({...m,resep:(m.resep||[]).map((r,i)=>({...r,qty:num(q[i])??0}))});
  const costEls=[];
  const paint=()=>{const c=cur();c.resep.forEach((r,i)=>{const x=hargaSatuan(r.bahanId);if(costEls[i])costEls[i].textContent=x==null?"–":rp(x*r.qty)});
    const v=hpp(c);const p=m.harga?.inhouse??m.harga?.default??0;
    tot.replaceChildren(h("small",{text:"HPP per cup (otomatis)"}),h("b",{text:v==null?"–":rp(v)}),v!=null&&p?h("span",{class:"small muted",text:" untung inhouse "+rp(p-v)+" ("+Math.round((p-v)/p*100)+"%)"}):null);
    saveBtn.disabled=!(m.resep||[]).some((r,i)=>num(q[i])!==r.qty)};
  const rows=(m.resep||[]).map((r,i)=>{const b=bahanById(r.bahanId);const ce=h("span",{class:"small muted"});costEls[i]=ce;
    return h("div",{class:"rsi"},h("div",{class:"rsn"},h("b",{text:b?.nama||r.bahanId}),ce),uInput({value:q[i],id:"rq_"+i,"aria-label":"Takaran "+(b?.nama||"")},b?.satuan||"",v=>{q[i]=v;paint()}))});
  saveBtn.onclick=()=>{if((m.resep||[]).some((r,i)=>!(num(q[i])>0))){toast("Takaran harus lebih dari 0. Untuk menghapus bahan, pakai Ubah menu lengkap");return}
    const menu=S.cfg.menu.slice();const ix=menu.findIndex(x=>x.id===m.id);if(ix<0){toast("Produk tidak ditemukan");return}
    const item={...menu[ix],resep:cur().resep};menu[ix]=item;S.cfg={...S.cfg,menu};ls.set("cfg",S.cfg);queue("update","config/app",{menu});
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"resep_ubah",menuId:m.id,target:m.nama,ket:item.resep.map(r=>r.qty+" "+(bahanById(r.bahanId)?.satuan||"")+" "+(bahanById(r.bahanId)?.nama||r.bahanId)).join(", "),hpp:hpp(item)});
    toast("Takaran "+m.nama+" disimpan");openSheet(()=>produkSheet(item))};
  paint();
  return h("div",{class:"rsedit"},h("p",{class:"small muted",text:"Ubah takaran langsung di sini, HPP ikut terhitung ulang."}),...rows,tot,saveBtn);
}
function produkSheet(m){
  const st=computeStock();const c=hpp(m);
  const rt=h("table",{class:"tbl"});
  rt.append(h("thead",{},h("tr",{},h("th",{text:"Bahan"}),h("th",{class:"num",text:"Takaran"}),canSeeMoney()?h("th",{class:"num",text:"Biaya"}):null)));
  const rb=h("tbody");(m.resep||[]).forEach(r=>{const b=bahanById(r.bahanId);const x=hargaSatuan(r.bahanId);
    rb.append(h("tr",{},h("td",{text:b?.nama||r.bahanId}),h("td",{class:"num",text:r.qty+" "+(b?.satuan||"")}),canSeeMoney()?h("td",{class:"num",text:x==null?"–":rp(x*r.qty)}):null))});
  const cb=hppBahan(m);if(canSeeMoney()&&cb!=null){rb.append(h("tr",{class:"total"},h("td",{text:"Total bahan"}),h("td"),h("td",{class:"num",text:rp(cb)})),h("tr",{},h("td",{text:"Waste "+(S.cfg.wastePersen||0)+"%"}),h("td"),h("td",{class:"num",text:rp(c-cb)})),h("tr",{},h("td",{},h("b",{text:"HPP per cup"})),h("td"),h("td",{class:"num"},h("b",{text:rp(c)}))))}
  rt.append(rb);
  const harga=[["Inhouse",m.harga?.inhouse??m.harga?.default],["Gerobak",m.jual&&!m.jual.includes("gerobak")?null:(m.harga?.gerobak??m.harga?.inhouse)],...tipeList().filter(t=>m.harga?.[t.id]!=null).map(t=>["Inhouse "+t.nama,m.harga[t.id]])].filter(([,v])=>v!=null);
  return sheetWrap(m.nama,
    h("div",{class:"pdetail"},prodThumb(m,"xl"),
      h("div",{class:"pside"},h("span",{class:"tag",text:m.kategori||"Menu"}),
        canSeeMoney()?h("div",{class:"bignum"},h("small",{text:"HPP per cup"}),h("b",{text:c==null?"–":rp(c)})):null,
        h("button",{class:"btn ghost",type:"button",onclick:()=>pickFoto(m)},fotoOf(m)?"Ganti foto":"Tambah foto"),
        isOwner()?h("button",{class:"btn ghost",type:"button",onclick:()=>openEditor(m)},"Ubah menu lengkap"):null)),
    h("h3",{class:"sec",text:"Resep"}),isOwner()&&(m.resep||[]).length?resepInline(m):(m.resep||[]).length?h("div",{class:"tblwrap"},rt):h("p",{class:"muted",text:m.jenis==="makanan"?"Makanan: HPP belum dihitung dari resep.":isOwner()?"Resep belum ada. Tekan \"Ubah resep & harga\" untuk menambahkan.":"Resep belum ada."}),
    isOwner()?h("h3",{class:"sec",text:"Harga jual"}):null,
    isOwner()?h("div",{class:"kv"},harga.flatMap(([k,v])=>[h("span",{class:"muted",text:k}),h("span",{text:rp(v)+(c!=null?"  ·  untung "+rp(v-c):"")})])):null,
    m.tanpaStok?null:h("h3",{class:"sec",text:"Stok cup"}),
    m.tanpaStok?null:h("div",{class:"pstock"},lokCup().map(l=>{const q=st[l.id]?.[pk(m.id)]||0;return h("span",{class:"pill"+(q<=0?" neg":q<5?" low":"")},h("small",{text:lokPendek(l.id)}),h("b",{text:Math.round(q)}))})));
}

/* ===== owner: ubah resep / produk baru ===== */
function openEditor(m){
  const kosong={id:"",nama:"",kategori:"Coffee",jenis:"minuman",harga:{inhouse:"",gerobak:""},jual:["inhouse","gerobak"],resep:[]};
  const src=m||kosong;
  const st={baru:!m,nama:src.nama,kategori:src.kategori||"Coffee",jenis:src.jenis||"minuman",
    hIn:String(src.harga?.inhouse??src.harga?.default??""),hGr:String(src.harga?.gerobak??""),
    jual:new Set(src.jual||["inhouse","gerobak"]),tampil:!src.sembunyi,jadi:!!src.stokJadi,
    resep:(src.resep||[]).map(r=>({bahanId:r.bahanId,qty:String(r.qty)}))};
  openSheet(()=>resepEditor(m,st));
}
function resepEditor(m,st){
  const bahan=bahanAll().slice().sort((a,b)=>a.nama.localeCompare(b.nama));
  const kats=[...new Set((S.cfg.menu||[]).map(x=>x.kategori).filter(Boolean))];
  const hppBox=h("div",{class:"bignum"});
  const calc=()=>{const fake={resep:st.resep.filter(r=>r.bahanId&&num(r.qty)>0).map(r=>({bahanId:r.bahanId,qty:num(r.qty)}))};const c=hpp(fake);
    const p=parseInt(st.hIn)||0;hppBox.replaceChildren(h("small",{text:"HPP per cup (otomatis)"}),h("b",{text:c==null?"–":rp(c)}),
      c!=null&&p?h("span",{class:"small muted",text:" untung inhouse "+rp(p-c)+" ("+Math.round((p-c)/p*100)+"%)"}):null)};
  const inp=(val,on,attrs={})=>{const i=h("input",{value:val,...attrs});i.addEventListener("input",()=>{on(i.value);calc()});return i};
  const rows=h("div",{class:"list"});
  const paintRows=()=>{rows.replaceChildren(...st.resep.map((r,ix)=>{
    const sel=h("select",{"aria-label":"Bahan"},h("option",{value:"",text:"Pilih bahan…"}),...bahan.map(b=>h("option",{value:b.id,text:b.nama})));sel.value=r.bahanId||"";
    const sat=h("span",{class:"small muted",text:bahanById(r.bahanId)?.satuan||""});
    sel.addEventListener("change",()=>{r.bahanId=sel.value;sat.textContent=bahanById(sel.value)?.satuan||"";calc()});
    return h("div",{class:"rrowe"},sel,inp(r.qty,v=>r.qty=v,{inputmode:"decimal",placeholder:"Takaran","aria-label":"Takaran"}),sat,
      h("button",{type:"button",class:"iconbtn","aria-label":"Hapus bahan",onclick:()=>{st.resep.splice(ix,1);paintRows();calc()}},"✕"))}));};
  paintRows();calc();
  const katList=h("datalist",{id:"katlist"},...kats.map(k=>h("option",{value:k})));
  const chk=(label,on,checked)=>{const c=h("input",{type:"checkbox"});c.checked=checked;c.addEventListener("change",()=>on(c.checked));return h("label",{class:"chk"},c," "+label)};
  const jenisChips=h("div",{class:"chips"});const pj=()=>jenisChips.replaceChildren(...[["minuman","Minuman"],["makanan","Makanan"]].map(([v,t])=>h("button",{type:"button",class:"chip","aria-pressed":String(st.jenis===v),onclick:()=>{st.jenis=v;pj()}},t)));pj();
  const save=()=>{
    const nama=st.nama.trim();if(!nama){toast("Isi nama produknya");return}
    const resep=st.resep.filter(r=>r.bahanId&&num(r.qty)>0).map(r=>({bahanId:r.bahanId,qty:num(r.qty)}));
    if(st.resep.some(r=>!r.bahanId||!(num(r.qty)>0))&&!confirmBad()){return}
    const hIn=parseInt(String(st.hIn).replace(/\D/g,""))||0,hGr=parseInt(String(st.hGr).replace(/\D/g,""))||0;
    if(!hIn&&!hGr){toast("Isi harga jualnya");return}
    const jual=[...st.jual];if(!jual.length){toast("Pilih dijual di mana");return}
    const menu=S.cfg.menu.slice();let id=m?.id;
    if(!id){id=nama.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||uid();while(menu.some(x=>x.id===id))id+="-2"}
    const prev=m?menu.find(x=>x.id===id):null;
    const item={...(prev||{}),id,nama,kategori:st.kategori.trim()||"Lainnya",jenis:st.jenis,
      harga:{...(prev?.harga||{}),inhouse:hIn||hGr,...(hGr?{gerobak:hGr}:{})},jual,resep,stokJadi:st.jadi&&!resep.length,tanpaStok:!resep.length&&!st.jadi,sembunyi:!st.tampil,
      urut:prev?.urut??Math.max(0,...menu.map(x=>x.urut||0))+1};
    if(!hGr)delete item.harga.gerobak;delete item.harga.default;
    if(prev)menu[menu.indexOf(prev)]=item;else menu.push(item);
    S.cfg={...S.cfg,menu};ls.set("cfg",S.cfg);queue("update","config/app",{menu});
    const ket=resep.map(r=>r.qty+" "+(bahanById(r.bahanId)?.satuan||"")+" "+(bahanById(r.bahanId)?.nama||r.bahanId)).join(", ");
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:prev?"resep_ubah":"produk_baru",menuId:id,target:nama,ket:ket||"tanpa resep",hpp:hpp(item)});
    S.sheet=null;render();toast(prev?nama+" disimpan":nama+" ditambahin");
  };
  const confirmBad=()=>{toast("Ada baris bahan yang belum lengkap dan dilewati");return true};
  return sheetWrap(st.baru?"Produk baru":"Ubah "+(m?.nama||"produk"),
    h("div",{class:"field"},h("label",{text:"Nama produk"}),inp(st.nama,v=>st.nama=v,{placeholder:"Contoh: Kopi Susu Pandan"})),
    h("div",{class:"rrow"},h("div",{class:"field"},h("label",{text:"Kategori"}),inp(st.kategori,v=>st.kategori=v,{list:"katlist"}),katList),
      h("div",{class:"field"},h("label",{text:"Jenis"}),jenisChips)),
    h("h3",{class:"sec",text:"Resep per cup / porsi"}),rows,
    h("button",{class:"btn ghost",type:"button",onclick:()=>{st.resep.push({bahanId:"",qty:""});paintRows()}},"+ Tambah bahan"),
    hppBox,
    h("p",{class:"small muted",text:"HPP = total bahan + waste "+(S.cfg.wastePersen||0)+"%, memakai harga beli bahan terakhir. Tambahkan bahan baru melalui Pembelian."}),
    h("h3",{class:"sec",text:"Harga jual"}),
    h("div",{class:"rrow"},h("div",{class:"field"},h("label",{text:"Inhouse"}),inp(st.hIn,v=>st.hIn=v,{inputmode:"numeric",placeholder:"Rp"})),
      h("div",{class:"field"},h("label",{text:"Gerobak"}),inp(st.hGr,v=>st.hGr=v,{inputmode:"numeric",placeholder:"Sama dengan inhouse"}))),
    h("div",{class:"field"},h("label",{text:"Dijual di"}),h("div",{class:"chips"},
      chk("Inhouse",v=>v?st.jual.add("inhouse"):st.jual.delete("inhouse"),st.jual.has("inhouse")),
      chk("Gerobak",v=>v?st.jual.add("gerobak"):st.jual.delete("gerobak"),st.jual.has("gerobak")),
      chk("Tampil di kasir",v=>st.tampil=v,st.tampil),
      chk("Snack beli jadi (stok per pcs)",v=>st.jadi=v,st.jadi))),
    h("button",{class:"btn",type:"button",onclick:save},st.baru?"Tambah produk":"Simpan perubahan"));
}

/* ===== pembelian: ajukan → owner setuju → owner bayar → gudang terima ===== */
const STATUS={diajukan:["Menunggu persetujuan","peach"],disetujui:["Disetujui, belum dibayar",""],ditolak:["Ditolak","bad"],dibayar:["Dibayar, menunggu barang",""],diterima:["Diterima di gudang","ok"]};
function tabBeli(body){
  body.append(h("div",{class:"actions"},h("button",{class:"btn",type:"button",onclick:()=>openSheet(ajukanSheet)},"+ Ajukan pembelian")));
  const list=Object.values(pendingOf("pembelian",K.beli)).sort((a,b)=>b.waktu-a.waktu);
  if(!list.length){body.append(h("p",{class:"muted",text:"Belum ada pengajuan pembelian."}));return}
  body.append(h("div",{class:"list"},list.map(p=>{const[lbl,cls]=STATUS[p.status]||[p.status,""];
    return h("div",{class:"item"},
      h("div",{class:"r"},h("b",{text:p.items.map(beliLabel).join(", ")}),h("span",{class:"tag "+cls,text:lbl})),
      h("div",{class:"small muted",text:"Diajukan "+p.olehNama+(p.lokasiId?" ("+lokPendek(p.lokasiId)+")":"")+" · "+new Date(p.waktu).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"})+(p.catatan?" · "+p.catatan:"")+(p.supplier?" · "+p.supplier:"")+(p.total?" · "+rp(p.total):"")}),
      h("div",{class:"row-actions"},
        isOwner()&&p.status==="diajukan"?[h("button",{class:"btn",type:"button",onclick:()=>setBeli(p,{status:"disetujui",disetujuiOleh:S.me.nama,disetujuiAt:Date.now()})},"Setujui"),h("button",{class:"btn danger",type:"button",onclick:()=>setBeli(p,{status:"ditolak",ditolakOleh:S.me.nama,ditolakAt:Date.now()})},"Tolak")]:null,
        isOwner()&&p.status==="disetujui"?h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>bayarSheet(p))},"Tandai sudah dibayar"):null,
        (isOwner()||isGudang())&&p.status==="dibayar"?h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>terimaSheet(p))},"Terima barang"):null))})));
}
function beliKey(i){return i.bahanId||("alat_"+i.alat)}
function beliLabel(i){if(i.alat)return i.jumlah+" "+(i.satuan||"pcs")+" "+i.alat+" (alat)";const b=bahanById(i.bahanId);return i.jumlah+" "+(b?.kemasan?.nama||b?.satuan||"")+" "+(b?.nama||i.bahanId)}
function setBeli(p,upd){queue("update","pembelian/"+p.id,upd);K.beli[p.id]={...p,...upd};queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"pembelian_"+upd.status,pembelianId:p.id});render()}
function bahanPerluBeli(){
  const st=computeStock().gudang||{};
  const open=new Set(Object.values(pendingOf("pembelian",K.beli)).filter(p=>["diajukan","disetujui","dibayar"].includes(p.status)).flatMap(p=>(p.items||[]).map(i=>i.bahanId).filter(Boolean)));
  return bahanList().filter(b=>b.minGudang&&(st[b.id]||0)<b.minGudang&&!open.has(b.id));
}
function ajukanSheet(){
  const area=h("div",{class:"list"});const vals={};const st=computeStock().gudang||{};
  const low=new Set(bahanPerluBeli().map(b=>b.id));
  [...bahanList()].sort((a,b)=>low.has(b.id)-low.has(a.id)).forEach(b=>{const tot=st[b.id]||0;const isLow=low.has(b.id);
    const i=h("input",{inputmode:"numeric",id:"aj_"+b.id,placeholder:b.kemasan?.nama||b.satuan});
    i.addEventListener("input",()=>vals[b.id]=i.value);
    area.append(icard(bahanThumb(b),[h("b",{text:b.nama}),h("div",{class:"small "+(isLow?"neg":"muted"),text:"Gudang "+fmtQty(tot,b)+(isLow?" · di bawah batas minimal "+fmtQty(b.minGudang,b):"")})],i,(isLow?" needbuy":"")))});
  const note=h("input",{id:"ajn",placeholder:"Catatan untuk owner (opsional)"});
  return sheetWrap("Ajukan pembelian",h("p",{class:"small muted",text:"Isi jumlah dalam kemasan beli. Bahan yang stoknya di bawah batas minimal ada di paling atas."}),area,note,
    h("button",{class:"btn",type:"button",onclick:()=>{const items=Object.entries(vals).map(([b,v])=>({bahanId:b,jumlah:num(v)})).filter(x=>x.jumlah>0);
      if(!items.length){toast("Isi minimal satu bahan");return}const id=uid();
      const p={id,waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,items,catatan:note.value.trim(),status:"diajukan"};
      queue("set","pembelian/"+id,p);K.beli[id]=p;closeSheet_();toast("Pengajuan dikirim ke owner")}},"Kirim pengajuan"));
}
function bayarSheet(p){
  const sup=h("input",{id:"sup",placeholder:"Nama supplier / toko",list:"suplist"});
  const sups=[...new Set(Object.values(K.beli).map(x=>x.supplier).filter(Boolean))];
  const dl=h("datalist",{id:"suplist"},sups.map(s=>h("option",{value:s})));
  const prices={};
  const rows=p.items.map(i=>{const k=beliKey(i);const b=i.alat?null:bahanById(i.bahanId);const inp=h("input",{inputmode:"numeric",id:"pr_"+k.replace(/\W/g,"_"),placeholder:"Total harga"});inp.addEventListener("input",()=>prices[k]=inp.value);
    const last=i.alat?null:hargaSatuan(i.bahanId);
    return icard(beliThumb(i),[h("b",{text:beliLabel(i)}),h("div",{class:"small muted",text:last!=null&&b?.kemasan?"Terakhir ≈ "+rp(last*b.kemasan.isi)+"/"+b.kemasan.nama:"Belum ada harga sebelumnya"})],inp)});
  return sheetWrap("Tandai sudah dibayar",h("div",{class:"field"},h("label",{for:"sup",text:"Supplier"}),sup,dl),h("div",{class:"list"},rows),
    h("p",{class:"small muted",text:"Upload foto nota menyusul di tahap berikutnya."}),
    h("button",{class:"btn",type:"button",onclick:()=>{const items=p.items.map(i=>({...i,harga:num(String(prices[beliKey(i)]||"").replace(/\./g,""))||0}));
      if(items.some(i=>!i.harga)){toast("Isi harga setiap barang");return}
      setBeli(p,{status:"dibayar",items,supplier:sup.value.trim(),total:items.reduce((a,i)=>a+i.harga,0),dibayarOleh:S.me.nama,dibayarAt:Date.now()});closeSheet_()}},"Simpan"));
}
function terimaSheet(p){
  const exps={};
  const rows=p.items.map(i=>{if(i.alat)return icard(beliThumb(i),[h("b",{text:beliLabel(i)}),h("div",{class:"small muted",text:"Alat, tidak masuk stok bahan"})]);
    const e=h("input",{type:"date",id:"ex_"+i.bahanId});e.addEventListener("input",()=>exps[i.bahanId]=e.value);
    return icard(beliThumb(i),[h("b",{text:beliLabel(i)}),h("div",{class:"small muted",text:"Tanggal kadaluarsa (opsional)"})],e)});
  return sheetWrap("Terima barang di gudang",h("div",{class:"list"},rows),
    h("button",{class:"btn",type:"button",onclick:()=>{
      p.items.forEach(i=>{if(i.alat)return;const b=bahanById(i.bahanId);const qty=i.jumlah*(b?.kemasan?.isi||1);
        writeMutasi("gudang",i.bahanId,qty,"masuk",{pembelianId:p.id,supplier:p.supplier||"",hargaSatuan:i.harga?i.harga/qty:null,exp:exps[i.bahanId]||null})});
      setBeli(p,{status:"diterima",diterimaOleh:S.me.nama,diterimaAt:Date.now()});closeSheet_();toast("Stok gudang bertambah")}},"Barang sudah diterima"));
}


/* ===== barista inhouse: 5 tab ===== */
const BTABS=[["gstok","Stok gerobak"],["gprod","Restock gerobak"],["bwaste","Waste inhouse"],["inv","Inventaris"],["req","Request pembelian"],["member","Poin member"]];
function inhouseLok(){return K.lok&&bikinDiTempat(K.lok)?K.lok:(S.cfg.lokasi.find(l=>l.tipe==="inhouse")?.id)}
const jm=t=>new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
const tgl=t=>new Date(t).toLocaleDateString("id-ID",{weekday:"short",day:"numeric",month:"short"});
function tabGStok(body){
  const st=computeStock();const gud=allLok().find(x=>x.id==="gudang");
  body.append(h("p",{class:"small muted",text:"Stok produk siap jual untuk gerobak (Putih & Orange). Angka berkurang saat riders membawa produk, dan bertambah saat ada restock gerobak."}),
    produkStokCards(st,[gud]));
}
const BP={items:{}};
function tabGProd(body){
  const g=computeStock().gudang||{};
  const sumEl=h("b");const total=()=>Object.values(BP.items).reduce((a,b)=>a+b,0);
  const paintSum=()=>sumEl.textContent=total()?total()+" item akan ditambahkan":"Belum ada yang dipilih";
  const card=m=>{const u=satuanProduk(m);const qEl=h("span",{class:"rsq"});const wrap=h("div",{class:"rscard"});
    const paint=()=>{const q=BP.items[m.id]||0;qEl.textContent=q;wrap.classList.toggle("on",q>0);paintSum()};
    const set=d=>{BP.items[m.id]=Math.max(0,(BP.items[m.id]||0)+d);if(!BP.items[m.id])delete BP.items[m.id];paint()};
    wrap.append(h("button",{type:"button",class:"rsmain",onclick:()=>set(BP.items[m.id]?-BP.items[m.id]:10),"aria-label":"Pilih "+m.nama},prodThumb(m,"md"),
        h("div",{},h("b",{text:m.nama}),h("div",{class:"small muted",text:"Sisa di gerobak: "+Math.round(g[pk(m.id)]||0)+" "+u}))),
      h("div",{class:"step"},h("button",{type:"button","aria-label":"Kurangi",onclick:()=>set(-1)},"−"),qEl,h("button",{type:"button","aria-label":"Tambah",onclick:()=>set(1)},"+")));
    paint();return wrap};
  const simpan=()=>{const items=Object.entries(BP.items).filter(([,n])=>n>0);if(!items.length){toast("Pilih produk terlebih dahulu");return}
    const ref=uid();
    items.forEach(([id,n])=>{const m=produkById(id);
      if(!m.stokJadi)(m.resep||[]).forEach(r=>{if(!bahanById(r.bahanId)?.tanpaStok)writeMutasi("gudang",r.bahanId,-r.qty*n,"produksi",{ref,produkId:id,cup:n})});
      writeMutasi("gudang",pk(id),n,"produksi",{ref,produkId:id,cup:n,hpp:hpp(m),restockGerobak:true})});
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"restock_gerobak",target:items.map(([id,n])=>n+" "+produkById(id)?.nama).join(", ")});
    BP.items={};render();toast(items.reduce((a,[,n])=>a+n,0)+" item ditambahkan ke stok gerobak")};
  paintSum();
  const today=todayStr();
  const hist=mutasiAll().filter(m=>m.jenis==="produksi"&&String(m.bahanId).startsWith("p:")&&m.qty>0&&dayStr(m.waktu)===today).sort((a,b)=>b.waktu-a.waktu);
  const reqs=Object.values(pendingOf("restock",K.restock)).filter(r=>r.items&&r.status==="baru").sort((a,b)=>a.waktu-b.waktu);
  if(reqs.length)body.append(h("div",{class:"shead"},h("b",{text:"Request restock dari riders"}),h("span",{class:"small muted",text:reqs.length+" menunggu"})),
    h("div",{class:"list"},reqs.map(r=>reqCard(r,h("button",{class:"btn ghost small",type:"button",onclick:()=>{Object.entries(r.items).forEach(([mid,q])=>{const kurang=Math.max(0,q-Math.round(g[pk(mid)]||0));if(kurang)BP.items[mid]=(BP.items[mid]||0)+kurang});render();toast("Jumlah yang kurang sudah diisi di bawah")}},"Isi kekurangannya di bawah")))));
  body.append(h("p",{class:"small muted",text:"Catat minuman atau snack yang dibuat hari ini untuk gerobak. Ketuk produk untuk memilih (otomatis 10), atur jumlahnya dengan tombol − +. Stok gerobak langsung bertambah, dan bahan baku dipotong sesuai resep."}),
    h("div",{class:"rsgrid"},...produkList().filter(m=>!m.jual||m.jual.includes("gerobak")).map(card)),
    h("div",{class:"rsbar"},sumEl,h("button",{class:"btn",type:"button",onclick:simpan},"Simpan restock")),
    h("div",{class:"shead",style:"margin-top:8px"},h("b",{text:"Restock gerobak hari ini"}),h("span",{class:"small muted",text:hist.length?hist.reduce((a,m)=>a+m.qty,0)+" item":""})),
    hist.length?h("div",{class:"list"},hist.map(m=>h("div",{class:"item"},h("div",{class:"itop"},h("b",{text:m.qty+" "+namaItem(m.bahanId)}),h("span",{class:"small muted",text:jm(m.waktu)+" · "+(m.olehNama||"")}))))):h("p",{class:"muted small",text:"Belum ada restock gerobak hari ini."}));
}
const BW={jenis:"produk",item:null,alasan:"Salah pembuatan"};
function tabBWaste(body){
  const lok=inhouseLok();
  const menu=menuAll().filter(m=>m.jenis!=="promo"&&(!m.jual||m.jual.includes("inhouse")));
  const items=BW.jenis==="produk"?menu.map(m=>[m.id,m.nama]):bahanList().map(b=>[b.id,b.nama]);
  if(!items.some(([k])=>k===BW.item))BW.item=null;
  const qty=h("input",{id:"bwq",inputmode:"decimal",placeholder:"0"});
  const qUnit=BW.jenis==="produk"?(produkById(BW.item)?.stokJadi?"pcs":"cup"):unitHitung(bahanById(BW.item)).nama||"satuan";
  const note=h("input",{id:"bwn",placeholder:"Catatan (opsional)"});
  const simpan=()=>{if(!BW.item){toast("Pilih "+(BW.jenis==="produk"?"menu":"bahan")+" terlebih dahulu");return}
    const q=num(qty.value);if(!q||q<=0){toast("Isi jumlahnya terlebih dahulu");qty.focus();return}
    const ref=uid();const ket={alasan:BW.alasan,catatan:note.value.trim(),ref,inhouse:true};
    if(BW.jenis==="produk"){const m=produkById(BW.item);
      if(m.stokJadi)writeMutasi(lok,pk(m.id),-q,"waste",{...ket,produkId:m.id,cup:q,nilai:hpp(m)!=null?Math.round(hpp(m)*q):null});
      else(m.resep||[]).forEach(r=>{if(!bahanById(r.bahanId)?.tanpaStok)writeMutasi(lok,r.bahanId,-r.qty*q,"waste",{...ket,produkId:m.id,cup:q,nilai:hargaSatuan(r.bahanId)!=null?Math.round(hargaSatuan(r.bahanId)*r.qty*q):null})});
      if(!(m.resep||[]).length&&!m.stokJadi)queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"waste_inhouse",target:q+" "+m.nama,ket:BW.alasan,lokasiId:lok});
    }else{const v=hargaSatuan(BW.item);const qb=q*unitHitung(bahanById(BW.item)).f;writeMutasi(lok,BW.item,-qb,"waste",{...ket,nilai:v!=null?Math.round(v*qb):null})}
    BW.item=null;render();toast("Waste tercatat")};
  const since=Date.now()-7*864e5;
  const groups={};mutasiAll().filter(m=>m.jenis==="waste"&&m.lokasiId===lok&&m.waktu>=since).forEach(m=>{const k=m.ref||m.id;(groups[k]||(groups[k]={...m,n:0})).n++});
  const hist=Object.values(groups).sort((a,b)=>b.waktu-a.waktu);
  body.append(h("p",{class:"small muted",text:"Catat minuman atau bahan inhouse yang terbuang, misalnya salah pembuatan, tumpah, atau basi. Untuk menu, bahan dipotong otomatis sesuai resep."}),
    h("div",{class:"dcard"},
      h("div",{class:"field"},h("label",{text:"Yang terbuang"}),h("div",{class:"chips"},[["produk","Menu / minuman"],["bahan","Bahan baku"]].map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(BW.jenis===k),onclick:()=>{BW.jenis=k;BW.item=null;render()}},n)))),
      h("div",{class:"field"},h("label",{text:BW.jenis==="produk"?"Menu":"Bahan"}),h("div",{class:"chips"},items.map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(BW.item===k),onclick:()=>{BW.item=k;render()}},n)))),
      h("div",{class:"field"},h("label",{text:"Alasan"}),h("div",{class:"chips"},["Salah pembuatan","Tumpah","Komplain pembeli","Basi / rusak","Kadaluarsa"].map(a=>h("button",{type:"button",class:"chip","aria-pressed":String(BW.alasan===a),onclick:()=>{BW.alasan=a;render()}},a)))),
      h("div",{class:"field"},h("label",{for:"bwq",text:"Jumlah"}),h("div",{class:"uin"},qty,h("span",{class:"uu",text:qUnit}))),note,
      h("button",{class:"btn",type:"button",onclick:simpan},"Simpan waste")),
    h("div",{class:"shead",style:"margin-top:8px"},h("b",{text:"Waste 7 hari terakhir"})),
    hist.length?h("div",{class:"list"},hist.map(m=>h("div",{class:"item"},h("div",{class:"itop"},h("b",{text:m.produkId?(m.cup+" "+(produkById(m.produkId)?.nama||"")):fmtHitung(-m.qty,bahanById(m.bahanId))+" "+(bahanById(m.bahanId)?.nama||"")}),h("span",{class:"small muted",text:tgl(m.waktu)+" "+jm(m.waktu)})),
      h("div",{class:"small muted",text:(m.alasan||"")+(m.catatan?" · "+m.catatan:"")+" · "+(m.olehNama||"")})))):h("p",{class:"muted small",text:"Belum ada waste minggu ini."}));
}
function isAlatBahan(b){return /kemasan|alat|perlengkapan/i.test(b?.kategori||"")}
function unitHitung(b){if(!b)return{nama:"",f:1};const sat=b.satuan;
  if(/air|es/i.test(b.kategori||"")&&sat==="ml")return{nama:"liter",f:1000};
  return{nama:sat==="cc"?"ml":sat==="pc"?"pcs":sat,f:1}}
function unitBeli(b){const k=b?.kemasan;return k?{nama:k.nama.split(" ")[0],isi:k.isi,ket:k.nama}:{nama:unitHitung(b).nama,isi:unitHitung(b).f,ket:""}}
function uInput(attrs,unit,onv){const i=h("input",{inputmode:"decimal",placeholder:"0",...attrs});i.addEventListener("input",()=>onv(i.value));return h("div",{class:"uin"},i,h("span",{class:"uu",text:unit}))}
function fmtHitung(q,b){const u=unitHitung(b);return (Math.round(q/u.f*10)/10).toLocaleString("id-ID")+" "+u.nama}
function bahanStok(){return bahanList().filter(b=>!b.tanpaStok)}
function weekKey(t){const d=new Date(t);d.setHours(0,0,0,0);const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);return dayStr(d.getTime())}
const IV={bahan:{},alat:{},baru:""};
function tabInv(body){
  const lok=inhouseLok();const st=computeStock()[lok]||{};
  const list=Object.values(pendingOf("inventaris",K.inv)).filter(x=>x.lokasiId===lok).sort((a,b)=>b.waktu-a.waktu);
  const wk=weekKey(Date.now());const done=list.find(x=>x.minggu===wk);
  const dow=new Date().getDay();const akhir=dow===5||dow===6||dow===0;
  const alatNames=[...new Set([...Object.values(pendingOf("alat",K.alat)).filter(a=>a.aktif!==false).map(a=>a.nama),...Object.keys(IV.alat)])];
  const lastAlat=list[0]?.alat||{};
  body.append(h("div",{class:"alert "+(done?"ok":akhir?"warn":"")},
    h("b",{text:done?"Inventaris minggu ini sudah diisi":"Inventaris minggu ini belum diisi"}),
    h("span",{text:done?"Diisi "+done.olehNama+" · "+tgl(done.waktu)+" "+jm(done.waktu):"Diisi setiap akhir minggu (Jumat sampai Minggu). Hitung semua bahan baku dan alat di inhouse."})));
  const ivRow=b=>icard(bahanThumb(b),[h("b",{text:b.nama}),h("div",{class:"small muted",text:"Catatan sistem: "+fmtHitung(st[b.id]||0,b)})],
    uInput({id:"iv_"+b.id,value:IV.bahan[b.id]??""},unitHitung(b).nama,v=>IV.bahan[b.id]=v));
  const bRows=bahanStok().filter(b=>!isAlatBahan(b)).map(ivRow);const kRows=bahanStok().filter(isAlatBahan).map(ivRow);
  const aRows=alatNames.map(n=>icard(nameThumb(n),[h("b",{text:n}),h("div",{class:"small muted",text:lastAlat[n]!=null?"Minggu lalu: "+lastAlat[n]+" pcs":"Belum pernah dihitung"})],
    uInput({value:IV.alat[n]??"",inputmode:"numeric"},"pcs",v=>IV.alat[n]=v)));
  const baru=h("input",{id:"ivalat",placeholder:"Nama alat, contoh: Shaker",value:IV.baru});baru.addEventListener("input",()=>IV.baru=baru.value);
  const tambah=()=>{const n=IV.baru.trim();if(!n){toast("Isi nama alat terlebih dahulu");return}if(alatNames.some(x=>x.toLowerCase()===n.toLowerCase())){toast("Alat itu sudah ada");return}
    const id=uid();const a={id,nama:n,dibuat:Date.now(),oleh:S.me.nama};queue("set","alat/"+id,a);K.alat[id]=a;IV.alat[n]="";IV.baru="";render()};
  const simpan=()=>{const bIsi=Object.entries(IV.bahan).filter(([,v])=>num(v)!=null);const aIsi=Object.entries(IV.alat).filter(([,v])=>v!==""&&!isNaN(parseInt(v)));
    if(!bIsi.length&&!aIsi.length){toast("Isi minimal satu bahan atau alat");return}
    const bahan={};let dif=0;
    bIsi.forEach(([b,v])=>{const q=num(v)*unitHitung(bahanById(b)).f;const sys=st[b]||0;bahan[b]={fisik:q,sistem:sys};if(Math.abs(q-sys)>1e-9){writeMutasi(lok,b,q-sys,"opname",{fisik:q,sistem:sys,inventaris:true});dif++}});
    const alat=Object.fromEntries(aIsi.map(([n,v])=>[n,parseInt(v)]));
    const id=uid();const r={id,waktu:Date.now(),minggu:wk,lokasiId:lok,bahan,alat,oleh:S.me.id,olehNama:S.me.nama,selisih:dif};
    queue("set","inventaris/"+id,r);K.inv[id]=r;
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"inventaris",target:bIsi.length+" bahan, "+aIsi.length+" alat",lokasiId:lok});
    IV.bahan={};IV.alat={};render();toast(dif?"Inventaris tersimpan. Ada "+dif+" bahan yang selisih":"Inventaris tersimpan. Semua cocok")};
  body.append(
    h("div",{class:"dcard"},secHead("Bahan baku",lokPendek(lok)),h("div",{class:"list"},bRows)),
    h("div",{class:"dcard"},secHead("Alat & perlengkapan","cup, sedotan, dll."),
      h("div",{class:"list"},kRows,aRows),
      !aRows.length?h("p",{class:"muted small",text:"Peralatan lain (misalnya shaker, jigger) bisa ditambahkan di bawah."}):null,
      h("div",{class:"addrow"},baru,h("button",{class:"btn ghost small",type:"button",onclick:tambah},"Tambah alat"))),
    h("button",{class:"btn big",type:"button",onclick:simpan},"Simpan inventaris"),
    h("div",{class:"shead",style:"margin-top:8px"},h("b",{text:"Riwayat inventaris"})),
    list.length?h("div",{class:"list"},list.slice(0,8).map(x=>h("div",{class:"item"},h("div",{class:"itop"},h("b",{text:"Minggu "+new Date(x.minggu+"T00:00:00").toLocaleDateString("id-ID",{day:"numeric",month:"short"})}),h("span",{class:"small muted",text:tgl(x.waktu)})),
      h("div",{class:"small muted",text:Object.keys(x.bahan||{}).length+" bahan & perlengkapan · "+Object.keys(x.alat||{}).length+" alat · "+(x.selisih?x.selisih+" selisih":"tanpa selisih")+" · "+x.olehNama}))))
      :h("p",{class:"muted small",text:"Belum ada inventaris."}));
}
const RQ={bahan:{},alat:[],catatan:""};
function tabReq(body){
  const lok=inhouseLok();const st=computeStock()[lok]||{};
  const rqRow=b=>{const u=unitBeli(b);return icard(bahanThumb(b),[h("b",{text:b.nama}),h("div",{class:"small muted",text:(u.ket?"1 "+u.nama+" = "+u.ket.replace(/^\S+\s/,"")+" · ":"")+"Di inhouse: "+fmtHitung(st[b.id]||0,b)})],
    uInput({value:RQ.bahan[b.id]??"",inputmode:"numeric"},u.nama,v=>RQ.bahan[b.id]=v))};
  const bRows=bahanStok().filter(b=>!isAlatBahan(b)).map(rqRow);const kRows=bahanStok().filter(isAlatBahan).map(rqRow);
  const aRows=RQ.alat.map((a,ix)=>{const n=h("input",{placeholder:"Nama alat",value:a.nama});n.addEventListener("input",()=>a.nama=n.value);
    const q=uInput({value:a.jumlah,inputmode:"numeric"},"pcs",v=>a.jumlah=v);q.classList.add("qin");
    return h("div",{class:"addrow"},n,q,h("button",{type:"button",class:"iconbtn","aria-label":"Hapus",onclick:()=>{RQ.alat.splice(ix,1);render()}},"✕"))});
  const note=h("input",{id:"rqn",placeholder:"Catatan untuk Super Admin (opsional)",value:RQ.catatan});note.addEventListener("input",()=>RQ.catatan=note.value);
  const kirim=()=>{const items=[...Object.entries(RQ.bahan).map(([b,v])=>({bahanId:b,jumlah:num(v)})).filter(x=>x.jumlah>0),
      ...RQ.alat.filter(a=>a.nama.trim()&&parseInt(a.jumlah)>0).map(a=>({alat:a.nama.trim(),jumlah:parseInt(a.jumlah)}))];
    if(RQ.alat.some(a=>a.nama.trim()&&!(parseInt(a.jumlah)>0))){toast("Isi jumlah untuk setiap alat");return}
    if(!items.length){toast("Isi minimal satu bahan atau alat");return}
    const id=uid();const p={id,waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,items,catatan:RQ.catatan.trim(),status:"diajukan",lokasiId:lok};
    queue("set","pembelian/"+id,p);K.beli[id]=p;RQ.bahan={};RQ.alat=[];RQ.catatan="";render();toast("Request pembelian dikirim ke Super Admin")};
  const mine=Object.values(pendingOf("pembelian",K.beli)).filter(p=>p.oleh===S.me.id||p.lokasiId===lok).sort((a,b)=>b.waktu-a.waktu);
  body.append(h("p",{class:"small muted",text:"Ajukan pembelian bahan baku atau alat untuk inhouse. Isi jumlah bahan dalam kemasan beli. Permintaan dikirim ke Super Admin untuk disetujui."}),
    h("div",{class:"dcard"},secHead("Bahan baku"),h("div",{class:"list"},bRows)),
    h("div",{class:"dcard"},secHead("Alat & perlengkapan","cup, sedotan, dll."),h("div",{class:"list"},kRows),
      aRows.length?h("div",{class:"list"},aRows):null,
      h("button",{class:"btn ghost small",type:"button",onclick:()=>{RQ.alat.push({nama:"",jumlah:""});render()}},"+ Tambah alat lain")),
    note,h("button",{class:"btn big",type:"button",onclick:kirim},"Kirim request"),
    h("div",{class:"shead",style:"margin-top:8px"},h("b",{text:"Request saya"})),
    mine.length?h("div",{class:"list"},mine.slice(0,15).map(p=>{const[lbl,cls]=STATUS[p.status]||[p.status,""];
      return h("div",{class:"item"},h("div",{class:"itop"},h("b",{text:p.items.map(beliLabel).join(", ")}),h("span",{class:"tag "+cls,text:lbl})),h("div",{class:"small muted",text:tgl(p.waktu)+" "+jm(p.waktu)+(p.catatan?" · "+p.catatan:"")}))}))
      :h("p",{class:"muted small",text:"Belum ada request."}));
}

/* ===== restock lokasi → gudang ===== */
const RS={items:{},lok:null,jam:""};
function restockForm(body,kasirOnly,fixedLok){
  const targets=lokCup().filter(l=>l.id!=="gudang");
  if(fixedLok)RS.lok=fixedLok;else if(!RS.lok||!targets.some(l=>l.id===RS.lok))RS.lok=kasirOnly?K.lok:targets[0]?.id;
  const g=computeStock().gudang||{};const c=computeStock()[RS.lok]||{};
  const lokSel=h("select",{id:"rslok"},...targets.map(l=>h("option",{value:l.id,text:lokPendek(l.id)})));lokSel.value=RS.lok;lokSel.addEventListener("change",()=>{RS.lok=lokSel.value;render()});
  const jam=h("input",{id:"rsjam",type:"time",value:RS.jam});jam.addEventListener("input",()=>RS.jam=jam.value);
  if(fixedLok&&RS.titik==null)RS.titik=S.shift?.titik||"";
  const recentT=fixedLok?[...new Set([...(S.shift?.titik?[S.shift.titik]:[]),...salesAll().filter(x=>x.titik).sort((a,b)=>b.waktu-a.waktu).map(x=>x.titik),...(S.cfg.titikContoh||[])])].slice(0,6):[];
  const titikIn=h("input",{id:"rstitik",placeholder:"Contoh: Jalan Panglima Polim",value:RS.titik||""});titikIn.addEventListener("input",()=>RS.titik=titikIn.value);
  const titikChips=h("div",{class:"chips"},recentT.map(t=>h("button",{type:"button",class:"chip",onclick:()=>{RS.titik=t;titikIn.value=t}},t)));
  const total=()=>Object.values(RS.items).reduce((a,b)=>a+b,0);
  const sumEl=h("b");const paintSum=()=>sumEl.textContent=total()?total()+" item dipilih":"Belum ada yang dipilih";
  const card=m=>{const u=satuanProduk(m);const qEl=h("span",{class:"rsq"});const wrap=h("div",{class:"rscard"});
    const paint=()=>{const q=RS.items[m.id]||0;qEl.textContent=q;wrap.classList.toggle("on",q>0);paintSum()};
    const set=d=>{RS.items[m.id]=Math.max(0,(RS.items[m.id]||0)+d);if(!RS.items[m.id])delete RS.items[m.id];paint()};
    wrap.append(h("button",{type:"button",class:"rsmain",onclick:()=>set(RS.items[m.id]?0:5),"aria-label":"Pilih "+m.nama},prodThumb(m,"md"),
        h("div",{},h("b",{text:m.nama}),h("div",{class:"small muted",text:"Gudang "+Math.round(g[pk(m.id)]||0)+" · gerobak "+Math.round(c[pk(m.id)]||0)+" "+u}))),
      h("div",{class:"step"},h("button",{type:"button","aria-label":"Kurangi",onclick:()=>set(-1)},"−"),qEl,h("button",{type:"button","aria-label":"Tambah",onclick:()=>set(1)},"+")));
    paint();return wrap};
  const kirim=()=>{const items=Object.fromEntries(Object.entries(RS.items).filter(([,q])=>q>0));if(!Object.keys(items).length){toast("Pilih produk terlebih dahulu");return}
    const noT=fixedLok&&!(RS.titik||"").trim(),noJ=!RS.jam;
    [[titikIn,noT],[jam,noJ]].forEach(([el,bad])=>{const f=el.closest(".field");if(f){f.classList.toggle("need",!!bad);f.querySelector(".errmsg")?.remove();if(bad)f.append(h("span",{class:"errmsg",text:"Wajib diisi"}))}});
    if(noT||noJ){toast((noT&&noJ?"Lokasi dan jam":noT?"Lokasi":"Jam")+" wajib diisi sebelum minta restock");(noT?titikIn:jam).focus();return}
    const id=uid();const teks=Object.entries(items).map(([mid,q])=>q+" "+(produkById(mid)?.nama||mid)).join(", ");
    const r={id,waktu:Date.now(),lokasiId:RS.lok,jam:RS.jam,tanggal:todayStr(),items,teks,oleh:S.me.id,olehNama:S.me.nama,status:kasirOnly?"baru":"dikirim",titik:fixedLok?RS.titik.trim():null};
    if(!kasirOnly){kirimRestock(r);r.dikirimOleh=S.me.nama;r.dikirimAt=Date.now()}
    queue("set","restock/"+id,r);K.restock[id]=r;
    queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:kasirOnly?"restock_minta":"restock_kirim",target:teks,ket:"ke "+lokPendek(RS.lok)+(r.titik?" ("+r.titik+")":"")+" jam "+RS.jam,lokasiId:RS.lok});
    RS.items={};RS.jam="";RS.titik=null;if(fixedLok){S.sheet=null;S.flashRestock=id}render();if(S.flashRestock)setTimeout(()=>{const el=document.getElementById("rq_"+S.flashRestock);S.flashRestock=null;if(el){el.scrollIntoView({behavior:"smooth",block:"center"});el.classList.add("flash")}},60);toast(kasirOnly?"Permintaan restock dikirim ke gudang":"Restock dikirim ke "+lokPendek(r.lokasiId))};
  paintSum();
  body.append(h("div",{class:"rsform"},
    fixedLok?null:h("h3",{class:"sec",text:kasirOnly?"Minta restock":"Restock ke gerobak"}),
    h("p",{class:"small muted",text:"Ketuk kartu produk untuk memilih (otomatis 5), atur jumlahnya dengan tombol − +."}),
    h("div",{class:"rsgrid"},...produkList().filter(m=>!m.jual||m.jual.includes("gerobak")).map(card)),
    fixedLok?h("div",{class:"field rsdest"},h("label",{for:"rstitik",text:"Dikirim ke (lokasi Anda saat ini)"}),titikIn,titikChips):null,
    h("div",{class:"rrow"},fixedLok?null:h("div",{class:"field"},h("label",{for:"rslok",text:"Dikirim ke"}),lokSel),h("div",{class:"field"},h("label",{for:"rsjam",text:kasirOnly?"Butuh jam berapa":"Jam kirim"}),jam)),
    h("div",{class:"rsbar"},sumEl,h("button",{class:"btn",type:"button",onclick:kirim},kasirOnly?"Kirim permintaan":"Kirim sekarang"))));
}
function kirimRestock(r){if(r.gudangKeluar)return;const kel={...(r.keluarItem||{})};Object.entries(r.items||{}).forEach(([mid,q])=>{if(kel[mid])return;writeMutasi("gudang",pk(mid),-q,"kirim_keluar",{ke:r.lokasiId,restockId:r.id});kel[mid]=true});r.gudangKeluar=true;r.keluarItem=kel}
function terimaRestockItem(r,mid){
  const q=(r.items||{})[mid];if(!q||(r.diterimaItem||{})[mid])return;
  const dit={...(r.diterimaItem||{}),[mid]:Date.now()};const kel={...(r.keluarItem||{})};
  if(!r.gudangKeluar&&!kel[mid]){writeMutasi("gudang",pk(mid),-q,"kirim_keluar",{ke:r.lokasiId,restockId:r.id});kel[mid]=true}
  writeMutasi(r.lokasiId,pk(mid),q,"kirim_masuk",{dari:"gudang",restockId:r.id});
  const semua=Object.keys(r.items).every(k=>dit[k]);
  const upd={diterimaItem:dit,keluarItem:kel,status:semua?"diterima":"sebagian"};
  if(semua){upd.diterimaOleh=S.me.nama;upd.diterimaAt=Date.now();upd.gudangKeluar=true}
  queue("update","restock/"+r.id,upd);K.restock[r.id]={...r,...upd};
  queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"restock_terima",target:q+" "+namaItem(pk(mid)),lokasiId:r.lokasiId});
}
function terimaRestock(r){Object.keys(r.items||{}).forEach(mid=>terimaRestockItem(K.restock[r.id]||r,mid))}
function restockSheet(){const box=h("div");restockForm(box,true,S.shift.lokasiId);return sheetWrap("Minta restock ke gudang",box)}
const RSTAT={baru:["Diminta","peach"],dikirim:["Dikirim gudang",""],sebagian:["Sebagian datang","peach"],diterima:["Sudah datang","ok"]};
function restockList(lok,onlyToday){
  const list=Object.values(pendingOf("restock",K.restock)).filter(r=>r.lokasiId===lok&&r.items&&(!onlyToday||dayStr(r.waktu)===todayStr())).sort((a,b)=>b.waktu-a.waktu);
  const jm=t=>new Date(t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"});
  return list.map(r=>{const[lbl,cls]=RSTAT[r.status]||[r.status,""];const done=r.status==="diterima";const dit=r.diterimaItem||(done?Object.fromEntries(Object.keys(r.items).map(k=>[k,r.diterimaAt||1])):{});
    const n=Object.keys(r.items).length,nd=Object.keys(dit).length;
    return h("div",{class:"item rsitem"+(done?" done":""),id:"rq_"+r.id},
      h("div",{class:"r"},h("span",{class:"small muted",text:(r.titik?""+r.titik+" · ":"")+"Minta jam "+(r.jam||"-")+" · dibuat "+jm(r.waktu)}),h("span",{class:"tag "+cls,text:lbl+(n>1&&nd&&!done?" "+nd+"/"+n:"")})),
      h("div",{class:"rslines"},Object.entries(r.items).map(([mid,q])=>{const id="rt_"+r.id+"_"+mid;const ok=!!dit[mid];
        const cb=h("input",{type:"checkbox",id});cb.checked=ok;cb.disabled=ok;
        cb.addEventListener("change",()=>{if(!cb.checked)return;terimaRestockItem(K.restock[r.id]||r,mid);render();toast(q+" "+namaItem(pk(mid))+" sudah datang, stok gerobak bertambah")});
        return h("label",{class:"rscheck"+(ok?" ok":""),for:id},cb,h("span",{class:"rsname"},h("b",{text:q+" "+namaItem(pk(mid))})),ok&&dit[mid]>1?h("span",{class:"small muted",text:"datang "+jm(dit[mid])}):null)})));});
}
function restockHariIni(body){
  const lok=K.lok;const today=todayStr();
  const masuk=mutasiAll().filter(m=>m.lokasiId===lok&&m.qty>0&&(m.jenis==="kirim_masuk"||m.jenis==="masuk")&&dayStr(m.waktu)===today).sort((a,b)=>b.waktu-a.waktu);
  body.append(h("h3",{class:"sec",text:"Masuk ke "+lokPendek(lok)+" hari ini"}));
  body.append(masuk.length?h("div",{class:"list"},masuk.map(m=>h("div",{class:"item"},h("div",{class:"r"},h("b",{text:namaItem(m.bahanId)}),h("b",{text:"+"+fmtItem(m.bahanId,m.qty)})),
    h("div",{class:"small muted",text:new Date(m.waktu).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})+" · dari "+(m.dari?lokPendek(m.dari):"gudang")+" · "+(m.olehNama||"")})))):h("p",{class:"muted",text:"Belum ada kiriman hari ini."}));
  const ta=h("textarea",{id:"rs",rows:"3",placeholder:"Contoh: Susu UHT 2 karton, Houseblend 1 kg"});const jam=h("input",{id:"rsjam",type:"time"});
  body.append(h("h3",{class:"sec",text:"Minta bahan ke gudang"}),h("div",{class:"field"},h("label",{for:"rs",text:"Bahan apa yang hampir habis?"}),ta,h("label",{for:"rsjam",text:"Butuh jam berapa"}),jam,
    h("button",{class:"btn",type:"button",onclick:()=>{const v=ta.value.trim();if(!v){toast("Tulis bahannya terlebih dahulu");return}const id=uid();
      const r={id,waktu:Date.now(),lokasiId:lok,jam:jam.value||"",tanggal:today,teks:v,oleh:S.me.id,olehNama:S.me.nama,status:"baru"};queue("set","restock/"+id,r);K.restock[id]=r;render();toast("Permintaan dikirim ke gudang")}},"Kirim permintaan")));
  const mine=Object.values(pendingOf("restock",K.restock)).filter(r=>r.lokasiId===lok&&dayStr(r.waktu)===today);
  if(mine.length)body.append(h("div",{class:"list"},mine.map(r=>h("div",{class:"item"},h("div",{class:"r"},h("b",{text:r.teks}),h("span",{class:"tag "+(r.status==="baru"?"peach":"ok"),text:r.status==="baru"?"Diminta":"Sudah dikirim"}))))));
}
function kirimSesuai(r){kirimRestock(r);const upd={status:"dikirim",gudangKeluar:true,keluarItem:r.keluarItem,dikirimOleh:S.me.nama,dikirimAt:Date.now()};queue("update","restock/"+r.id,upd);K.restock[r.id]={...r,...upd};
  queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"restock_kirim",target:r.teks,ket:"ke "+lokPendek(r.lokasiId)+(r.titik?" ("+r.titik+")":""),lokasiId:r.lokasiId});render();toast("Dikirim ke "+(r.titik||lokPendek(r.lokasiId)))}
function reqCard(r,actions){const[lbl,cls]=RSTAT[r.status]||[r.status,""];const g=computeStock().gudang||{};const dit=r.diterimaItem||{};
  return h("div",{class:"item reqcard"+(r.status==="baru"?" baru":"")},
    h("div",{class:"itop"},h("b",{text:(r.olehNama||"")+" · "+lokPendek(r.lokasiId)}),h("span",{class:"tag "+cls,text:lbl})),
    h("div",{class:"small muted",text:[r.titik?"Ke "+r.titik:null,r.jam?"butuh jam "+r.jam:null,"diminta "+new Date(r.waktu).toLocaleString("id-ID",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})].filter(Boolean).join(" · ")}),
    r.items?h("div",{class:"reqlines"},Object.entries(r.items).map(([mid,q])=>{const m=produkById(mid);const ada=Math.round(g[pk(mid)]||0);
      return h("div",{class:"reqline"},m?prodThumb(m,"xs"):null,h("span",{class:"rqn",text:m?.nama||mid}),
        r.status==="baru"&&ada<q?h("span",{class:"small",style:"color:var(--bad);font-weight:700",text:"gudang "+ada}):dit[mid]?h("span",{class:"small",style:"color:var(--ok);font-weight:700",text:"sudah datang"}):null,
        h("b",{text:q+" "+satuanProduk(m)}))})):h("div",{text:r.teks}),
    actions?h("div",{class:"row-actions"},actions):null);
}
function tabRestock(body,kasirOnly){
  if(isBarista()){restockHariIni(body);return}
  if(kasirOnly){restockForm(body,kasirOnly);return}
  const perlu=bahanPerluBeli();
  if(perlu.length)body.append(h("div",{class:"shalert"},h("div",{},h("b",{text:"Saatnya request pembelian ("+perlu.length+" bahan)"}),
    h("span",{text:perlu.slice(0,5).map(b=>b.nama).join(", ")+(perlu.length>5?" dan "+(perlu.length-5)+" lainnya":"")+" sudah di bawah batas minimal gudang."})),
    h("button",{class:"btn",type:"button",onclick:()=>openSheet(ajukanSheet)},"Ajukan pembelian")));
  const all=Object.values(pendingOf("restock",K.restock)).sort((a,b)=>b.waktu-a.waktu);
  const baru=all.filter(r=>r.status==="baru");const jalan=all.filter(r=>r.status==="dikirim"||r.status==="sebagian");const done=all.filter(r=>r.status==="diterima"||(!r.items&&r.status!=="baru"));
  const aksi=r=>r.items?h("button",{class:"btn",type:"button",onclick:()=>{const g=computeStock().gudang||{};const kurang=Object.entries(r.items).filter(([mid,q])=>(g[pk(mid)]||0)<q);
      if(kurang.length){toast("Stok gudang kurang untuk "+kurang.map(([mid])=>produkById(mid)?.nama).join(", ")+". Restock gerobak dulu (dibuat barista), lalu kirim.");return}kirimSesuai(r)}},"Kirim sesuai permintaan"):
    h("button",{class:"btn",type:"button",onclick:()=>{queue("update","restock/"+r.id,{status:"dikirim",dikirimOleh:S.me.nama,dikirimAt:Date.now()});K.restock[r.id]={...r,status:"dikirim"};render()}},"Tandai selesai");
  body.append(h("div",{class:"shead"},h("b",{text:"Request restock dari riders"}),h("span",{class:"small muted",text:baru.length?baru.length+" menunggu dikirim":"Tidak ada yang menunggu"})),
    baru.length?h("div",{class:"list"},baru.map(r=>reqCard(r,aksi(r)))):h("p",{class:"muted small",text:"Belum ada request baru dari riders."}));
  if(jalan.length)body.append(h("div",{class:"shead",style:"margin-top:10px"},h("b",{text:"Sedang dikirim"}),h("span",{class:"small muted",text:"menunggu riders mencentang sudah datang"})),h("div",{class:"list"},jalan.map(r=>reqCard(r))));
  const man=h("details",{class:"dcard"},h("summary",{},h("b",{text:"Kirim restock tanpa request"}),h("span",{class:"small muted",text:" (ketuk untuk membuka)"})));restockForm(man,false);
  body.append(h("div",{style:"margin-top:10px"},man));
  body.append(h("div",{class:"shead",style:"margin-top:10px"},h("b",{text:"Riwayat restock"})),done.length?h("div",{class:"list"},done.slice(0,30).map(r=>reqCard(r))):h("p",{class:"muted small",text:"Belum ada restock yang selesai."}));
}

/* ===== akun karyawan & member (owner) ===== */
function saveUsers(list){const old=Object.fromEntries((S.users.list||[]).map(u=>[u.id,u]));list.forEach(u=>{const o=old[u.id];if(!o||JSON.stringify(o)!==JSON.stringify(u))queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:!o?"akun_baru":o.aktif!==false&&u.aktif===false?"akun_nonaktif":o.aktif===false&&u.aktif!==false?"akun_aktif":"akun_ubah",target:u.nama})});S.users={...S.users,list};ls.set("users",S.users);queue("set","config/users",S.users);render()}
function tabAkun(body){
  const users=S.users?.list||[];
  body.append(h("div",{class:"sechead"},h("h3",{class:"sec",text:"Akun karyawan"})),
    h("div",{class:"actions"},h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>akunSheet(null))},"+ Tambah karyawan")),
    h("div",{class:"list"},users.map(u=>h("div",{class:"item"+(u.aktif===false?" void":"")},
      h("div",{class:"r"},h("b",{text:u.nama+" (@"+u.username+")"}),h("span",{class:"tag"+(u.aktif===false?" bad":""),text:u.aktif===false?"Nonaktif":(ROLE[u.role]||u.role)})),
      u.pinSementara?h("div",{class:"small",style:"color:var(--warn);font-weight:600",text:"Masih pakai PIN sementara 1234"}):null,
      h("div",{class:"row-actions"},h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(()=>akunSheet(u))},"Ubah / ganti PIN"),
        u.id!==S.me.id?h("button",{class:"btn ghost",type:"button",onclick:()=>{saveUsers(users.map(x=>x.id===u.id?{...x,aktif:x.aktif===false,sesiSetelah:Date.now()}:x));toast(u.aktif===false?u.nama+" aktif kembali":u.nama+" dinonaktifkan, riwayatnya tetap ada")}},u.aktif===false?"Aktifkan kembali":"Nonaktifkan"):null)))));
  subscribeMembers();
  const counts={};S.members.forEach(m=>counts[m.tipe]=(counts[m.tipe]||0)+1);
  body.append(h("div",{class:"sechead"},h("h3",{class:"sec",text:"Member inhouse"}),h("span",{class:"small muted",text:Object.entries(counts).map(([k,v])=>tipeNama(k)+" "+v).join(" · ")||"Belum ada"})),
    h("div",{class:"actions"},h("button",{class:"btn",type:"button",onclick:()=>openSheet(imporMemberSheet)},"Impor dari Google Sheet / file")));
}
function akunSheet(u){
  const nama=h("input",{id:"an",value:u?.nama||"",placeholder:"Nama"});const un=h("input",{id:"au",value:u?.username||"",placeholder:"username (huruf kecil)",disabled:!!u});
  const pin=h("input",{id:"ap",inputmode:"numeric",maxlength:"4",placeholder:u?"Kosongkan jika tidak diganti":"4 angka"});let role=u?.role||"kasir";
  const roles=h("div",{class:"chips"});const pr=()=>roles.replaceChildren(...[["kasir","Riders"],["barista","Barista inhouse"],["gudang","Gudang"],["owner","Super Admin"]].map(([k,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(role===k),onclick:()=>{role=k;pr()}},n)));pr();
  return sheetWrap(u?"Ubah "+u.nama:"Tambah karyawan",h("div",{class:"field"},h("label",{for:"an",text:"Nama"}),nama),h("div",{class:"field"},h("label",{for:"au",text:"Username"}),un),
    h("div",{class:"field"},h("label",{for:"ap",text:"PIN"}),pin),h("div",{class:"field"},h("label",{text:"Peran"}),roles),
    h("button",{class:"btn",type:"button",onclick:async()=>{
      const n=nama.value.trim();const usr=(u?.username||un.value.trim().toLowerCase());const p=pin.value.trim();
      if(!n||!/^[a-z0-9._-]{3,20}$/.test(usr)){toast("Isi nama & username (min 3 huruf, tanpa spasi)");return}
      if((!u||p)&&!/^\d{4}$/.test(p)){toast("PIN harus 4 angka");return}
      const list=S.users?.list||[];if(!u&&list.some(x=>x.username===usr)){toast("Username sudah dipakai");return}
      const rec={...(u||{id:"u_"+uid(),aktif:true}),nama:n,username:usr,role};
      if(p){rec.pinHash=await sha(usr+":"+p);rec.pinSementara=false;rec.sesiSetelah=Date.now()}
      saveUsers(u?list.map(x=>x.id===u.id?rec:x):[...list,rec]);closeSheet_();toast("Akun "+n+" disimpan")}},"Simpan"));
}
function imporSheet(){
  const ta=h("textarea",{id:"imp",rows:"8",placeholder:"Tempel langsung dari tab Data Staff, Data Tutor, atau Data Student"});let tipe="auto";
  const chips=h("div",{class:"chips"});const pc=()=>chips.replaceChildren(...[["auto","Otomatis"],...tipeList().filter(t=>t.id!=="umum").map(t=>[t.id,t.nama])].map(([v,n])=>h("button",{type:"button",class:"chip","aria-pressed":String(tipe===v),onclick:()=>{tipe=v;pc()}},n)));pc();
  const KODE=/^[A-Z]{2,5}\d{3,}$/;
  const tipeDari=(kode,kelas)=>/tokutei|totukei|\btg\b/i.test(kelas||"")?"tg":/ausbildung/i.test(kelas||"")?"ausbildung":/^S[A-Z]{3}\d{4}$/.test(kode||"")?"staff":/^T[A-Z]{3}\d{4}$/.test(kode||"")?"tutor":null;
  return sheetWrap("Impor member",h("p",{class:"small muted",text:"Salin baris dari tab Data Staff, Data Tutor, atau Data Student (boleh sekalian kolom kelas/batch, nomor, nama, dan kode), lalu tempel di sini. Pilih Otomatis agar tipe ditentukan dari kelas (Tokutei Ginou = TG, Ausbildung) atau dari kode (S... = Staff, T... = Tutor)."}),
    h("div",{class:"field"},h("label",{text:"Tipe"}),chips),ta,
    h("button",{class:"btn",type:"button",onclick:()=>{
      const lines=ta.value.split(/\r?\n/).map(line=>line.split(/\t|;/).map(x=>x.trim()).filter(Boolean)).filter(c=>c.length);
      const adaKode=lines.some(c=>c.some(x=>KODE.test(x)));
      const exist=new Set(S.members.map(m=>(m.kode||m.tipe+"|"+m.nama).toLowerCase()));let n=0,skip=0;const per={};
      lines.forEach(cols=>{const kelas=cols.find(c=>/batch/i.test(c))||null;const kode=cols.find(c=>KODE.test(c))||null;
        const nm=cols.find(c=>c!==kelas&&c!==kode&&/[a-z]/i.test(c)&&!/^(nama|no|nomor|kode)\b/i.test(c)&&!/^rp\b/i.test(c));
        if(!nm||(adaKode&&!kode))return;
        const t=tipe==="auto"?tipeDari(kode,kelas):tipe;if(!t){skip++;return}
        const key=(kode||t+"|"+nm).toLowerCase();if(exist.has(key))return;exist.add(key);
        const id="m_"+uid();const mem={id,nama:nm,kode,tipe:t,...(kelas?{kelas}:{}),dibuat:Date.now(),dibuatOleh:S.me.id};queue("set","members/"+id,mem);(S.members.some(x=>x.id===mem.id)||S.members.push(mem));n++;per[t]=(per[t]||0)+1});
      if(n)queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"member_impor",jumlah:n,tipe:Object.entries(per).map(([k,v])=>tipeNama(k)+" "+v).join(", ")});
      closeSheet_();toast(n?n+" member ditambahkan ("+Object.entries(per).map(([k,v])=>tipeNama(k)+" "+v).join(", ")+")"+(skip?". "+skip+" baris dilewati karena tipenya tidak terbaca":""):skip?skip+" baris tipenya tidak terbaca. Pilih tipe secara manual.":"Tidak ada nama baru")}},"Impor"));
}

/* ===== dashboard hari ini (super admin & gudang) ===== */
function tabDash(body){
  const today=todayStr();const money=true;const owner=isOwner();
  const sales=salesAll().filter(s=>!s.void&&dayStr(s.waktu)===today);
  const shifts=Object.values(pendingOf("shifts",K.shifts)).filter(sh=>sh.tanggal===today);
  const sum=a=>a.reduce((x,s)=>x+(s.total||0),0);const cups=a=>a.reduce((x,s)=>x+s.items.reduce((y,i)=>y+i.qty,0),0);
  const omzet=sum(sales);
  const byPay={};sales.forEach(s=>byPay[s.bayar]=(byPay[s.bayar]||0)+(s.total||0));
  const hppTot=sales.reduce((x,s)=>x+s.items.reduce((y,i)=>{const c=hpp(produkById(i.menuId)||{});return y+(c||0)*i.qty},0),0);
  body.append(h("p",{class:"small muted",text:new Date().toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric"})+" · update otomatis"}));
  body.append(h("div",{class:"kpis"},
    h("div",{class:"kpi"},h("small",{text:"Omzet hari ini"}),h("b",{text:rp(omzet)})),
    h("div",{class:"kpi"},h("small",{text:"Item terjual"}),h("b",{text:String(cups(sales))})),
    h("div",{class:"kpi"},h("small",{text:"Transaksi"}),h("b",{text:String(sales.length)})),
    owner?h("div",{class:"kpi"},h("small",{text:"Laba kotor (est.)"}),h("b",{text:rp(omzet-hppTot)})):h("div",{class:"kpi"},h("small",{text:"Sedang berjualan"}),h("b",{text:String(shifts.filter(x=>x.status==="buka").length)}))));
  // siapa jualan
  body.append(h("h3",{class:"sec",text:"Siapa saja yang berjualan hari ini"}));
  const lokCards=S.cfg.lokasi.map(l=>{const ls_=sales.filter(s=>s.lokasiId===l.id);const sh=shifts.filter(x=>x.lokasiId===l.id).sort((a,b)=>(b.dibuka||0)-(a.dibuka||0));
    const open=sh.find(x=>x.status==="buka");const people=[...new Set(sh.flatMap(x=>Object.values(x.kasir||{}).map(k=>k.nama)))];
    const mn=ls_.reduce((x,s)=>x+s.items.filter(i=>!(i.makanan??isMakanan(i.menuId))).reduce((y,i)=>y+i.qty,0),0);
    const mk=ls_.reduce((x,s)=>x+s.items.filter(i=>(i.makanan??isMakanan(i.menuId))).reduce((y,i)=>y+i.qty,0),0);
    const last=ls_.sort((a,b)=>b.waktu-a.waktu)[0];
    const bar=(v,t)=>h("div",{class:"tbar"},h("i",{style:"width:"+Math.min(100,t?v/t*100:0)+"%"}));
    return h("div",{class:"dcard"+(open?" live":"")},
      h("div",{class:"r"},h("b",{text:l.nama}),h("span",{class:"tag "+(open?"ok":sh.length?"":"peach"),text:open?"Sedang buka":sh.length?"Sudah tutup":"Belum buka"})),
      h("div",{class:"small muted",text:people.length?people.join(", ")+(open?" · shift "+open.sesi:""):"Belum ada yang buka shift"}),
      l.tipe!=="inhouse"&&(open?.titik||last?.titik)?h("div",{class:"small",text:""+(open?.titik||last?.titik)}):null,
      h("div",{class:"dnums"},h("div",{},h("small",{text:"Omzet"}),h("b",{text:rp(sum(ls_))})),h("div",{},h("small",{text:"Transaksi"}),h("b",{text:String(ls_.length)})),
        h("div",{},h("small",{text:"Terakhir"}),h("b",{text:last?new Date(last.waktu).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"}):"–"}))),
      l.targetMinuman?h("div",{class:"dtarget"},h("span",{class:"small",text:"Minuman "+mn+"/"+l.targetMinuman}),bar(mn,l.targetMinuman),h("span",{class:"small",text:"Makanan "+mk+"/"+(l.targetMakanan||0)}),bar(mk,l.targetMakanan)):null)});
  body.append(h("div",{class:"dgrid"},lokCards));
  // produk terlaris + pembayaran
  const prod={};sales.forEach(s=>s.items.forEach(i=>{prod[i.nama]=(prod[i.nama]||0)+i.qty}));
  const top=Object.entries(prod).sort((a,b)=>b[1]-a[1]).slice(0,8);
  body.append(h("div",{class:"dgrid two"},
    h("div",{class:"dcard"},h("b",{text:"Paling laku hari ini"}),top.length?h("div",{class:"kv"},...top.flatMap(([n,q])=>[h("span",{text:n}),h("b",{text:q+"×"})])):h("p",{class:"muted small",text:"Belum ada penjualan."})),
    h("div",{class:"dcard"},h("b",{text:"Pembayaran"}),h("div",{class:"kv"},...Object.entries(BAYAR).filter(([k])=>byPay[k]).flatMap(([k,n])=>[h("span",{text:n}),h("b",{text:rp(byPay[k])})]),
      !Object.keys(byPay).length?h("span",{class:"muted small",text:"–"}):null))));
  // perlu perhatian
  const st=computeStock();const warn=[];
  const ajuan=Object.values(pendingOf("pembelian",K.beli)).filter(p=>p.status==="diajukan").length;
  if(owner&&ajuan)warn.push(["Pembelian menunggu persetujuan Anda: "+ajuan,()=>{K.tab="beli";render()}]);
  const rq=Object.values(pendingOf("restock",K.restock)).filter(r=>r.status==="baru");
  if(rq.length)warn.push(["Permintaan restock belum dikirim: "+rq.length,()=>{K.tab="restock";render()}]);
  const low=bahanList().filter(b=>(st.gudang?.[b.id]||0)<(b.minGudang||0));
  if(low.length)warn.push(["Bahan gudang menipis: "+low.slice(0,4).map(b=>b.nama).join(", ")+(low.length>4?" +"+(low.length-4):""),()=>{K.tab=owner?"stok":"restock";render()}]);
  const minus=shifts.filter(x=>x.setoran?.perluCek);
  minus.forEach(x=>warn.push(["Selisih kas "+lokPendek(x.lokasiId)+" "+x.sesi+": "+rp(x.setoran.selisih),()=>{K.tab="riwayat";K.rf.jenis="shift";render()}]));
  body.append(h("h3",{class:"sec",text:"Perlu perhatian"}),warn.length?h("div",{class:"list"},warn.map(([t,f])=>h("button",{type:"button",class:"item alertbtn",onclick:f},t," →"))):h("p",{class:"muted small",text:"Aman, tidak ada yang perlu diperiksa."}));
}
/* ===== poin member inhouse ===== */
function parseCSV(t){const out=[];let row=[],cur="",q=false;for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){cur+='"';i++}else q=false}else cur+=c}
    else if(c==='"')q=true;else if(c===","){row.push(cur);cur=""}else if(c==="\n"||c==="\r"){if(c==="\r"&&t[i+1]==="\n")i++;row.push(cur);out.push(row);row=[];cur=""}else cur+=c}
  if(cur||row.length){row.push(cur);out.push(row)}return out}
function tipeDariTeks(t,kode,kelas){const x=String(t||"").toLowerCase();
  if(/tokutei|totukei|\btg\b/.test(x)||/tokutei|totukei/i.test(kelas||""))return"tg";if(/ausbildung/.test(x)||/ausbildung/i.test(kelas||""))return"ausbildung";
  if(/staff/.test(x))return"staff";if(/tutor/.test(x))return"tutor";if(/online/.test(x))return"online";if(/umum|stranger|walk/.test(x))return"umum";
  if(/^S[A-Z]{3}\d{4}$/.test(kode||""))return"staff";if(/^T[A-Z]{3}\d{4}$/.test(kode||""))return"tutor";return null}
function simpanMemberImpor(list){
  const exist=new Set(S.members.map(m=>(m.kode||m.tipe+"|"+m.nama).toLowerCase()));let n=0;const per={};
  list.forEach(r=>{if(!r.nama||!r.tipe)return;if(r.kelas)r.kelas=r.kelas.replace(/totukei/i,"Tokutei");const key=(r.kode||r.tipe+"|"+r.nama).toLowerCase();if(exist.has(key))return;exist.add(key);
    const id="m_"+uid();const mem={id,nama:r.nama,tipe:r.tipe,...(r.kode?{kode:r.kode}:{}),...(r.kelas?{kelas:r.kelas}:{}),dibuat:Date.now(),dibuatOleh:S.me.id};
    queue("set","members/"+id,mem);(S.members.some(x=>x.id===mem.id)||S.members.push(mem));n++;per[r.tipe]=(per[r.tipe]||0)+1});
  if(n)queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"member_impor",jumlah:n,tipe:Object.entries(per).map(([k,v])=>tipeNama(k)+" "+v).join(", ")});
  return{n,per}}
function barisKeMember(rows,tipeSheet){const KODE=/^[A-Z]{2,5}\d{3,}$/;const out=[];
  const hdr=rows[0]?.map(x=>String(x).trim().toLowerCase())||[];const iT=hdr.indexOf("tipe"),iK=hdr.indexOf("kelas"),iN=hdr.indexOf("nama"),iC=hdr.indexOf("kode");
  if(iN>=0&&iT>=0){rows.slice(1).forEach(r=>{const kode=(r[iC]||"").trim().toUpperCase()||null;const kelas=(r[iK]||"").trim()||null;const nama=(r[iN]||"").trim();out.push({nama,kode,kelas,tipe:tipeDariTeks(r[iT],kode,kelas)})});return out}
  rows.forEach(r=>{const cols=r.map(x=>String(x||"").trim()).filter(Boolean);const kelas=cols.find(c=>/batch/i.test(c))||null;const kode=cols.find(c=>KODE.test(c))||null;if(!kode)return;
    const nama=cols.find(c=>c!==kelas&&c!==kode&&/[a-z]/i.test(c)&&!/^(nama|no|nomor|kode)\b/i.test(c)&&!/^rp\b/i.test(c));if(!nama)return;
    out.push({nama,kode,kelas,tipe:tipeDariTeks(tipeSheet,kode,kelas)})});return out}
function imporMemberSheet(){
  const link=h("input",{id:"gsl",placeholder:"Tempel link Google Sheet Laporan Sales",value:S.cfg.sheetMember||"",autocomplete:"off"});
  const file=h("input",{type:"file",id:"gsf",accept:".csv,text/csv"});const status=h("p",{class:"small muted"});
  const selesai=(r,dari)=>{closeSheet_();MB.tipe="";render();toast(r.n?r.n+" member masuk dari "+dari+" ("+Object.entries(r.per).map(([k,v])=>tipeNama(k)+" "+v).join(", ")+")":"Semua nama sudah ada, tidak ada member baru")};
  const dariSheet=async()=>{const m=link.value.match(/\/d\/([a-zA-Z0-9_-]{20,})/);if(!m){toast("Link Google Sheet belum benar");return}
    status.textContent="Mengambil data dari Google Sheet…";const list=[];
    try{for(const [tab,t] of [["Data Staff","staff"],["Data Tutor","tutor"],["Data Student",""]]){
        const r=await fetch("https://docs.google.com/spreadsheets/d/"+m[1]+"/gviz/tq?tqx=out:csv&headers=0&sheet="+encodeURIComponent(tab));if(!r.ok)throw new Error(tab);
        list.push(...barisKeMember(parseCSV(await r.text()),t))}}
    catch(e){status.textContent="";toast("Google Sheet tidak bisa dibaca. Pastikan akses link \"Siapa saja yang memiliki link\", atau pakai impor dari file.");return}
    const cfg={...S.cfg,sheetMember:link.value.trim()};S.cfg=cfg;ls.set("cfg",cfg);queue("update","config/app",{sheetMember:cfg.sheetMember});
    selesai(simpanMemberImpor(list),"Google Sheet")};
  const dariFile=()=>{const f=file.files?.[0];if(!f){toast("Pilih file CSV terlebih dahulu");return}
    const rd=new FileReader();rd.onload=()=>selesai(simpanMemberImpor(barisKeMember(parseCSV(String(rd.result)),"")),"file");rd.readAsText(f)};
  return sheetWrap("Impor member",
    h("h3",{class:"sec",text:"Dari Google Sheet"}),
    h("p",{class:"small muted",text:"Mengambil tab Data Staff, Data Tutor, dan Data Student sekaligus. Tipe ditentukan otomatis: Staff, Tutor, TG (Tokutei Ginou), Ausbildung. Nama yang sudah ada tidak digandakan."}),
    h("div",{class:"field"},h("label",{for:"gsl",text:"Link Google Sheet"}),link),status,
    h("button",{class:"btn",type:"button",onclick:dariSheet},"Impor dari Google Sheet"),
    h("h3",{class:"sec",text:"Atau dari file CSV"}),
    h("p",{class:"small muted",text:"Pakai file member-axon.csv yang sudah disiapkan, atau hasil unduhan tab Data Staff / Tutor / Student sebagai CSV."}),
    h("div",{class:"field"},file),
    h("button",{class:"btn ghost",type:"button",onclick:dariFile},"Impor dari file"),
    h("h3",{class:"sec",text:"Atau salin-tempel"}),
    h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(imporSheet)},"Tempel baris dari sheet"));
}
function memberBaruSheet(opt={}){
  subscribeMembers();
  const st={nama:opt.nama||"",tipe:opt.tipe&&opt.tipe!=="umum"?opt.tipe:"staff",kelas:"",kode:""};
  const kelasAda=[...new Set(S.members.map(m=>m.kelas).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"id",{numeric:true}));
  const inp=(key,attrs)=>{const i=h("input",{value:st[key],...attrs});i.addEventListener("input",()=>st[key]=i.value);return i};
  const kelasBox=h("div",{class:"field"},h("label",{for:"nmk",text:"Kelas / batch"}),inp("kelas",{id:"nmk",list:"nmkl",placeholder:"Contoh: Ausbildung Batch 102"}),h("datalist",{id:"nmkl"},...kelasAda.map(k=>h("option",{value:k}))));
  const tipeChips=h("div",{class:"chips"});
  const pt=()=>{tipeChips.replaceChildren(...tipeList().filter(t=>t.id!=="umum").map(t=>h("button",{type:"button",class:"chip","aria-pressed":String(st.tipe===t.id),onclick:()=>{st.tipe=t.id;pt()}},t.nama)));
    kelasBox.style.display=st.tipe==="tg"||st.tipe==="ausbildung"?"":"none"};pt();
  const save=()=>{const nama=st.nama.trim().replace(/\s+/g," ");if(!nama){toast("Isi nama member");return}
    const kode=st.kode.trim().toUpperCase()||null;const kelas=(st.tipe==="tg"||st.tipe==="ausbildung")&&st.kelas.trim()?st.kelas.trim():null;
    const dup=S.members.find(m=>(kode&&m.kode===kode)||(m.tipe===st.tipe&&m.nama.toLowerCase()===nama.toLowerCase()));
    if(dup){toast(nama+" sudah terdaftar sebagai "+tipeNama(dup.tipe));return}
    const id="m_"+uid();const mem={id,nama,tipe:st.tipe,...(kode?{kode}:{}),...(kelas?{kelas}:{}),dibuat:Date.now(),dibuatOleh:S.me.id};
    queue("set","members/"+id,mem);queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"member_baru",target:nama,ket:tipeNama(st.tipe)+(kelas?" · "+kelas:""),lokasiId:S.shift?.lokasiId});
    (S.members.some(x=>x.id===mem.id)||S.members.push(mem));if(opt.pilih){S.buyerType=st.tipe;S.customer=mem;S.custPoin=0}closeSheet_();toast(nama+" terdaftar sebagai member "+tipeNama(st.tipe))};
  return sheetWrap("Member baru",
    h("div",{class:"field"},h("label",{for:"nmn",text:"Nama"}),inp("nama",{id:"nmn",placeholder:"Nama lengkap",autocomplete:"off"})),
    h("div",{class:"field"},h("label",{text:"Tipe pembeli"}),tipeChips),kelasBox,
    h("div",{class:"field"},h("label",{for:"nmc",text:"Kode (opsional)"}),inp("kode",{id:"nmc",placeholder:"Contoh: DAR6401 atau SADL0001",autocomplete:"off"})),
    h("p",{class:"small muted",text:"Member baru langsung bisa dipilih di kasir inhouse dan mulai mengumpulkan poin: +1 poin per cup."}),
    h("button",{class:"btn",type:"button",onclick:save},"Simpan member"));
}
const MB={q:"",tipe:"",sub:"",kelas:"",sort:"poin",tukar:false};
const STUDENT=["tg","ausbildung","student"];
const mbTipeOk=m=>!MB.tipe||(MB.tipe==="student"?STUDENT.includes(m.tipe)&&(!MB.sub||m.tipe===MB.sub):m.tipe===MB.tipe);
function memberPoin(){
  const per={};salesAll().forEach(x=>{if(x.void||!x.pelangganId)return;const r=per[x.pelangganId]||(per[x.pelangganId]={poin:0,trx:0,last:0,kasbon:0});
    r.poin+=(x.poin||0)-(x.poinDipakai||0);r.trx++;r.last=Math.max(r.last,x.waktu||0);if(x.bayar==="kasbon"&&!x.lunas)r.kasbon+=x.total||0});
  return S.members.map(m=>{const r=per[m.id]||{poin:0,trx:0,last:0,kasbon:0};return{m,...r,poin:r.poin-(m.poinDitukar||0)}});
}
function tabMember(body){
  if(S.me?.role==="kasir"){body.append(h("p",{class:"muted",text:"Menu ini tidak tersedia untuk Riders."}));return}
  subscribeMembers();
  const need=S.cfg.poin?.tukar||10;const all=memberPoin();
  const counts={};all.forEach(x=>counts[x.m.tipe]=(counts[x.m.tipe]||0)+1);
  const listEl=h("div",{class:"list mlist"});const info=h("div",{class:"small muted"});
  let paint=()=>{const q=MB.q.trim().toLowerCase();
    let l=all.filter(x=>mbTipeOk(x.m)&&(!MB.kelas||x.m.kelas===MB.kelas)&&(!MB.tukar||x.poin>=need)&&(!q||x.m.nama.toLowerCase().includes(q)||String(x.m.kode||"").toLowerCase().includes(q)||String(x.m.kelas||"").toLowerCase().includes(q)));
    l.sort(MB.sort==="nama"?(a,b)=>a.m.nama.localeCompare(b.m.nama):MB.sort==="last"?(a,b)=>b.last-a.last:(a,b)=>b.poin-a.poin||a.m.nama.localeCompare(b.m.nama));
    info.textContent=l.length+" member"+(MB.tipe||MB.tukar||q?" sesuai filter":"")+" · "+need+" poin = 1 minuman gratis";
    listEl.replaceChildren(...(l.length?l.slice(0,200).map(x=>{const ini=x.m.nama.split(/\s+/).map(w=>w[0]).join("").slice(0,2).toUpperCase();const pct=Math.min(100,Math.round(Math.max(0,x.poin)%need/need*100));const bisa=Math.floor(Math.max(0,x.poin)/need);
      return h("div",{class:"mcard"+(bisa?" bisa":"")},h("div",{class:"mav",text:ini}),
        h("div",{class:"mbody"},h("div",{class:"r"},h("b",{text:x.m.nama}),h("span",{class:"tag",text:tipeNama(x.m.tipe)})),x.m.kelas||x.m.kode?h("span",{class:"small muted",text:[x.m.kelas,x.m.kode].filter(Boolean).join(" · ")}):null,
          h("div",{class:"mbar"},h("i",{style:"width:"+(bisa?100:pct)+"%"})),
          h("div",{class:"small muted",text:(bisa?"Bisa tukar "+bisa+" minuman gratis":"Kurang "+(need-Math.max(0,x.poin)%need)+" poin lagi")+" · "+x.trx+" transaksi"+(x.last?" · terakhir "+new Date(x.last).toLocaleDateString("id-ID",{day:"numeric",month:"short"}):"")+(x.kasbon?" · kasbon "+rp(x.kasbon):"")})),
        h("div",{class:"mpoin"},h("b",{text:String(x.poin)}),h("small",{text:"poin"})))}):[h("p",{class:"muted small",text:all.length?"Tidak ada member yang cocok.":"Belum ada member inhouse."})]))};
  const search=h("input",{type:"search",id:"msearch",placeholder:"Cari nama, kode, atau batch",value:MB.q,autocomplete:"off"});search.addEventListener("input",()=>{MB.q=search.value;paint()});
  const chipRow=(opts,key)=>{const w=h("div",{class:"chips"});const p=()=>w.replaceChildren(...opts.map(([v,t])=>h("button",{type:"button",class:"chip","aria-pressed":String(MB[key]===v),onclick:()=>{MB[key]=v;if(key==="tipe"||key==="sub"){if(key==="tipe")MB.sub="";MB.kelas="";render();return}p();paint()}},t)));p();return w};
  body.append(h("div",{class:"actions"},h("button",{class:"btn",type:"button",onclick:()=>openSheet(()=>memberBaruSheet())},"+ Member baru"),
    h("button",{class:"btn ghost",type:"button",onclick:()=>openSheet(imporMemberSheet)},"Impor dari Google Sheet / file")));
  if(!all.length||all.every(x=>x.m.tipe==="umum"))body.append(h("div",{class:"alert warn"},h("b",{text:"Data member Staff, Tutor, dan Student belum ada di HP ini"}),h("span",{text:"Tekan \"Impor dari Google Sheet / file\" untuk memasukkan semua nama dari sheet Laporan Sales sekaligus."})));
  body.append(h("div",{class:"dcard"},
    h("div",{class:"field"},h("label",{for:"msearch",text:"Cari member"}),search),
    h("div",{class:"field"},h("label",{text:"Tipe pembeli"}),chipRow([["","Semua "+all.length],["staff","Staff "+(counts.staff||0)],["tutor","Tutor "+(counts.tutor||0)],["student","Student "+STUDENT.reduce((a,t)=>a+(counts[t]||0),0)],["online","Online "+(counts.online||0)],["umum","Umum "+(counts.umum||0)]],"tipe")),
    MB.tipe==="student"?h("div",{class:"field"},h("label",{text:"Jenis student"}),chipRow([["","Semua student"],["tg","TG "+(counts.tg||0)],["ausbildung","Ausbildung "+(counts.ausbildung||0)]],"sub")):null,
    (()=>{const ks=[...new Set(all.filter(x=>x.m.kelas&&mbTipeOk(x.m)).map(x=>x.m.kelas))].sort((a,b)=>a.localeCompare(b,"id",{numeric:true}));if(!ks.includes(MB.kelas))MB.kelas="";
      if(!ks.length)return null;const sel=h("select",{id:"mkelas"},h("option",{value:"",text:"Semua kelas / batch"}),...ks.map(k=>h("option",{value:k,text:k})));sel.value=MB.kelas;sel.addEventListener("change",()=>{MB.kelas=sel.value;paint()});
      return h("div",{class:"field"},h("label",{for:"mkelas",text:"Kelas / batch"}),sel)})(),
    h("div",{class:"field"},h("label",{text:"Urutkan"}),chipRow([["poin","Poin terbanyak"],["last","Terakhir beli"],["nama","Nama A–Z"]],"sort")),
    h("label",{class:"chk"},(()=>{const c=h("input",{type:"checkbox"});c.checked=MB.tukar;c.addEventListener("change",()=>{MB.tukar=c.checked;paint()});return c})()," Hanya yang sudah bisa tukar minuman gratis")),
    info,listEl);
  // riwayat pembelian terakhir
  const mem=Object.fromEntries(S.members.map(m=>[m.id,m]));
  const hist=salesAll().filter(x=>x.pelangganId&&mem[x.pelangganId]).sort((a,b)=>b.waktu-a.waktu);
  const histEl=h("div",{class:"list"});const histInfo=h("span",{class:"small muted"});
  const paintHist=()=>{const q=MB.q.trim().toLowerCase();
    const l=hist.filter(x=>{const m=mem[x.pelangganId];return mbTipeOk(m)&&(!MB.kelas||m.kelas===MB.kelas)&&(!q||m.nama.toLowerCase().includes(q)||String(m.kode||"").toLowerCase().includes(q)||String(m.kelas||"").toLowerCase().includes(q))}).slice(0,40);
    histInfo.textContent=l.length?l.length+" transaksi terakhir":"";
    histEl.replaceChildren(...(l.length?l.map(x=>{const m=mem[x.pelangganId];const plus=(x.poin||0),min=(x.poinDipakai||0);
      return h("div",{class:"hrow"+(x.void?" void":"")},
        h("div",{class:"hmain"},h("div",{class:"r"},h("b",{text:m.nama}),h("span",{class:"small muted",text:new Date(x.waktu).toLocaleDateString("id-ID",{day:"numeric",month:"short"})+" "+new Date(x.waktu).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})})),
          h("div",{class:"small muted",text:x.items.map(i=>i.qty+"× "+i.nama).join(", ")+" · "+(x.bayar==="poin"?"tukar poin":rp(x.total))+(x.void?" · VOID":"")})),
        h("span",{class:"pchg"+(min?" minus":"")+(x.void?" off":""),text:min?"−"+min:"+"+plus}))}):[h("p",{class:"muted small",text:"Belum ada pembelian member yang cocok."})]))};
  const oldPaint=paint;paint=()=>{oldPaint();paintHist()};
  body.append(h("div",{class:"dcard",style:"margin-top:12px"},secHead("Riwayat pembelian terakhir","+1 poin per cup"),histInfo,histEl));
  if(isOwner()){const ti=h("input",{id:"ptukar",inputmode:"numeric",value:String(need),style:"max-width:100px"});
    body.append(h("div",{class:"dcard",style:"margin-top:12px"},secHead("Aturan poin"),h("p",{class:"small muted",text:"Setiap cup minuman yang dibeli member inhouse mendapat +1 poin. Makanan tidak dihitung."}),
      h("div",{class:"field"},h("label",{for:"ptukar",text:"Poin untuk 1 minuman gratis"}),h("div",{class:"r",style:"justify-content:flex-start;gap:8px"},ti,
        h("button",{class:"btn ghost",type:"button",onclick:()=>{const v=parseInt(ti.value);if(!(v>0)){toast("Isi angka lebih dari 0");return}
          const poin={...(S.cfg.poin||{}),tukar:v};S.cfg={...S.cfg,poin};ls.set("cfg",S.cfg);queue("update","config/app",{poin});
          queue("set","audit/"+uid(),{waktu:Date.now(),oleh:S.me.id,olehNama:S.me.nama,aksi:"poin_ubah",ket:v+" poin = 1 minuman gratis"});render();toast("Aturan poin disimpan")}},"Simpan")))));}
  paint();
}

/* ===== riwayat ===== */
const JENIS={awal:"Stok awal",masuk:"Barang masuk",produksi:"Produksi",kirim_keluar:"Kirim keluar",kirim_masuk:"Terima kiriman",balik_keluar:"Kembali ke gudang",balik_masuk:"Terima pengembalian",opname:"Penyesuaian hitungan",waste:"Waste",reject:"Reject"};
const dayStr=t=>{const d=new Date(t);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};
const AKSI={void:"Void penjualan",menu_nonaktif:"Nonaktifkan menu",menu_aktif:"Aktifkan menu",pembelian_diajukan:"Ajukan pembelian",pembelian_disetujui:"Setujui pembelian",pembelian_ditolak:"Tolak pembelian",pembelian_dibayar:"Bayar pembelian",pembelian_diterima:"Terima barang",
  akun_baru:"Tambah akun",akun_ubah:"Ubah akun",akun_nonaktif:"Nonaktifkan akun",akun_aktif:"Aktifkan akun",member_baru:"Tambah member",pindah_titik:"Pindah lokasi jualan",restock_minta:"Minta restock",restock_kirim:"Kirim restock",restock_terima:"Restock datang",restock_gerobak:"Restock gerobak (barista)",kerja_ubah:"Ubah jam kerja",poin_ubah:"Ubah aturan poin",kerja_baru:"Tambah jam kerja",kerja_hapus:"Hapus jam kerja",sesi_ubah:"Ubah jam sesi",waste_inhouse:"Waste inhouse",inventaris:"Inventaris mingguan",resep_ubah:"Ubah resep/harga",produk_baru:"Produk baru",member_impor:"Impor member"};
const BAYAR={tunai:"Tunai",qris:"QRIS",transfer:"Transfer",kasbon:"Kasbon",poin:"Tukar poin"};
function riwayatEvents(){
  const ev=[];const uName=id=>(S.users?.list||[]).find(u=>u.id===id)?.nama||id||"";
  salesAll().forEach(s=>ev.push({t:s.waktu,k:"jual",u:s.kasirId,un:s.kasirNama,lok:s.lokasiId,
    judul:(s.void?"VOID · ":"")+s.items.map(i=>i.qty+"× "+i.nama).join(", "),
    ket:[BAYAR[s.bayar]||s.bayar,s.lokasiTipe!=="inhouse"&&s.persona?""+s.persona:null,s.titikNanti?"lokasi belum diisi":null,s.jamNanti?"jam belum diisi":s.jamManual?"jam diisi manual":null,s.pelangganNama,s.diskon?"diskon "+rp(s.diskon):null,s.titik?""+s.titik:null,s.void?"alasan: "+(s.void.alasan||"-"):null].filter(Boolean).join(" · "),
    nilai:s.bayar==="poin"?"poin":rp(s.total),total:s.void?0:s.total,neg:!!s.void}));
  mutasiAll().forEach(m=>{if(m.jenis==="awal")return;ev.push({t:m.waktu,k:"stok",u:m.oleh,un:m.olehNama,lok:m.lokasiId,judul:(JENIS[m.jenis]||m.jenis)+" · "+namaItem(m.bahanId),
    ket:m.alasan||"",nilai:(m.qty>0?"+":"")+fmtItem(m.bahanId,m.qty),neg:m.qty<0})});
  Object.values(pendingOf("audit",K.audit)).forEach(a=>{const aksi=AKSI[a.aksi]||a.aksi;const menu=a.menuId?produkById(a.menuId)?.nama||(S.cfg?.menu||[]).find(m=>m.id===a.menuId)?.nama:null;
    ev.push({t:a.waktu,k:"ubah",u:a.oleh,un:a.olehNama,lok:a.lokasiId||"",judul:aksi+(a.target?" · "+a.target:menu?" · "+menu:""),
      ket:[a.ket||null,isOwner()&&a.hpp!=null&&(a.aksi==="resep_ubah"||a.aksi==="produk_baru")?"HPP "+rp(a.hpp):null,a.alasan?"alasan: "+a.alasan:null,a.jumlah?a.jumlah+" orang ("+a.tipe+")":null].filter(Boolean).join(" · "),nilai:a.total?rp(a.total):""})});
  Object.values(pendingOf("shifts",K.shifts)).forEach(sh=>{
    Object.entries(sh.kasir||{}).forEach(([id,k])=>ev.push({t:k.masuk,k:"shift",u:id,un:k.nama,lok:sh.lokasiId,judul:"Buka shift "+(sh.sesi||""),ket:[sh.kasAwal?"kas awal "+rp(sh.kasAwal):null,k.bawa&&Object.keys(k.bawa).length?"bawa: "+Object.entries(k.bawa).map(([m,q])=>q+" "+(produkById(m)?.nama||m)).join(", "):null,k.lain?"lainnya: "+k.lain:null].filter(Boolean).join(" · "),nilai:k.bawa&&Object.keys(k.bawa).length?Object.values(k.bawa).reduce((a,b)=>a+b,0)+" item":""}));
    if(sh.ditutup){const st=sh.setoran||{};ev.push({t:sh.ditutup,k:"shift",u:sh.ditutupOleh,un:uName(sh.ditutupOleh),lok:sh.lokasiId,judul:"Tutup shift "+(sh.sesi||""),
      ket:"omzet "+rp(st.omzet)+" · uang fisik "+rp(st.fisik)+(st.selisih?" · selisih "+rp(st.selisih):""),nilai:"",neg:st.selisih<0})}});
  return ev.filter(e=>e.t).sort((a,b)=>b.t-a.t);
}
function tabRiwayat(body){
  const f=K.rf;if(!f.dari){const d=new Date();d.setDate(d.getDate()-6);f.dari=dayStr(d);f.sampai=todayStr()}
  const owner=isOwner()||isGudang();
  let ev=riwayatEvents();if(!owner)ev=ev.filter(e=>e.k==="stok"||e.u===S.me.id);
  const users=[...new Map(ev.map(e=>[e.u,e.un||e.u])).entries()].filter(([id])=>id);
  const loks=[...new Set(ev.map(e=>e.lok).filter(Boolean))];
  const inp=(type,val,on)=>{const i=h("input",{type,value:val});i.addEventListener("change",()=>{on(i.value);render()});return i};
  const sel=(val,opts,on)=>{const x=h("select",{},...opts.map(([v,t])=>h("option",{value:v,text:t})));x.value=val;x.addEventListener("change",()=>{on(x.value);render()});return x};
  const preset=(label,days)=>h("button",{type:"button",class:"chip",onclick:()=>{const d=new Date();d.setDate(d.getDate()-days);f.dari=dayStr(d);f.sampai=todayStr();render()}},label);
  body.append(h("div",{class:"rfilter"},
    h("div",{class:"chips"},...[["semua","Semua"],["jual","Penjualan"],["stok","Stok"],["shift","Shift"],["ubah","Perubahan"]].map(([v,t])=>h("button",{type:"button",class:"chip","aria-pressed":String(f.jenis===v),onclick:()=>{f.jenis=v;render()}},t))),
    h("div",{class:"rrow"},h("div",{class:"field"},h("label",{text:"Dari"}),inp("date",f.dari,v=>f.dari=v)),h("div",{class:"field"},h("label",{text:"Sampai"}),inp("date",f.sampai,v=>f.sampai=v))),
    h("div",{class:"chips"},preset("Hari ini",0),preset("7 hari",6),preset("30 hari",29)),
    h("div",{class:"rrow"},
      owner?h("div",{class:"field"},h("label",{text:"User"}),sel(f.user,[["","Semua user"],...users],v=>f.user=v)):null,
      h("div",{class:"field"},h("label",{text:"Lokasi"}),sel(f.lok,[["","Semua lokasi"],...loks.map(l=>[l,lokPendek(l)])],v=>f.lok=v)))));
  const lo=f.dari||"0000",hi=f.sampai||"9999";
  const list=ev.filter(e=>{const d=dayStr(e.t);return d>=lo&&d<=hi&&(f.jenis==="semua"||e.k===f.jenis)&&(!f.user||e.u===f.user)&&(!f.lok||e.lok===f.lok)});
  const jual=list.filter(e=>e.k==="jual"&&!e.neg);
  const omzet=jual.reduce((a,e)=>a+(e.total||0),0);
  body.append(h("p",{class:"small muted",text:list.length+" catatan"+(jual.length?" · "+jual.length+" transaksi · omzet "+rp(omzet):"")}));
  if(!list.length){body.append(h("p",{class:"muted",text:"Tidak ada catatan di rentang ini."}));return}
  const KL={jual:"Jual",stok:"Stok",shift:"Shift",ubah:"Ubah"};
  const feed=h("div",{class:"feed"});let lastDay="";
  list.slice(0,500).forEach(e=>{const d=dayStr(e.t);if(d!==lastDay){lastDay=d;feed.append(h("h3",{class:"fday",text:new Date(e.t).toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long"})}))}
    feed.append(h("div",{class:"fitem"},
      h("div",{class:"ftime",text:new Date(e.t).toLocaleTimeString("id-ID",{hour:"2-digit",minute:"2-digit"})}),
      h("div",{class:"fbody"},h("div",{class:"ftitle"},h("span",{class:"ftag "+e.k,text:KL[e.k]}),e.judul),
        h("div",{class:"small muted",text:[e.un,e.lok?lokPendek(e.lok):null,e.ket].filter(Boolean).join(" · ")})),
      h("div",{class:"fval"+(e.neg?" neg":""),text:e.nilai||""})))});
  if(list.length>500)feed.append(h("p",{class:"small muted",text:"Menampilkan 500 terbaru. Persempit tanggal untuk melihat sisanya."}));
  body.append(feed);
}

/* ===== boot ===== */
render();
(async()=>{
  const timer=setTimeout(()=>{S.loading=false;render()},10000);
  try{
    S.db=localDb;
  }catch(e){S.db=null}
  if(!S.db){clearTimeout(timer);S.loading=false;render();return}
  let gotCfg=false,gotUsers=false;
  const done=()=>{if(gotCfg&&gotUsers){clearTimeout(timer);S.loading=false;render()}};
  S.db.doc("config/app").onSnapshot(s=>{if(s.exists){S.cfg=s.data();ls.set("cfg",S.cfg)}gotCfg=true;if(!S.sheet)render();done()},()=>{gotCfg=true;done()});
  S.db.doc("config/users").onSnapshot(s=>{if(s.exists){S.users=s.data();ls.set("users",S.users);
      if(S.me){const u=S.users.list?.find(x=>x.id===S.me.id);if(!u||u.aktif===false||(u.sesiSetelah&&u.sesiSetelah>S.me.at)){logout();toast("Akses Anda dicabut owner")}}}
    gotUsers=true;if(!S.sheet)render();done()},()=>{gotUsers=true;done()});
  subscribeShift();subscribeStok();flush();
})();

}
