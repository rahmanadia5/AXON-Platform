// @ts-nocheck
// Database lokal: semua data disimpan di browser (localStorage) HP/laptop ini.
// Bentuk API-nya sama dengan yang dipakai lib/app.js (doc / collection / where / onSnapshot),
// jadi nanti bisa diganti database server tanpa ngubah layar aplikasi.
import menuContoh from "../data/menu-contoh.json";
import akunContoh from "../data/akun-contoh.json";
import bahanContoh from "../data/bahan-contoh.json";
import stokAwal from "../data/stok-awal-contoh.json";

const KEY = "axon:db:v4"; // v2: stok gerobak = cup produk
let store = null;
const listeners = new Set();

function load() {
  if (store) return store;
  try { store = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { store = null; }
  if (!store) {
    store = { "config/app": menuContoh, "config/users": akunContoh, "config/bahan": bahanContoh };
    for (const [id, m] of Object.entries(stokAwal)) store["mutasi/" + id] = m;
    save();
  }
  migrate();
  return store;
}
// Migrasi kecil biar data yang udah ada di HP gak perlu di-reset.
function migrate() {
  const done = store["config/migrasi"] || {};
  let changed = false;
  if (!done.sembunyiTanpaResep && store["config/app"]?.menu) {
    const hide = new Set(menuContoh.menu.filter((m) => m.sembunyi).map((m) => m.id));
    store["config/app"].menu = store["config/app"].menu.map((m) => (hide.has(m.id) ? { ...m, sembunyi: true } : m));
    done.sembunyiTanpaResep = Date.now(); changed = true;
  }
  if (!done.cupContohKeGudang) {
    // Cup contoh dulu ditaruh langsung di gerobak. Sekarang gerobak mulai kosong, isinya dari "bawa" pas buka shift.
    for (const [k, v] of Object.entries(store)) {
      if (k.startsWith("mutasi/") && v?.contoh && v.jenis === "awal" && v.lokasiId !== "gudang" && String(v.bahanId).startsWith("p:")) v.lokasiId = "gudang";
    }
    done.cupContohKeGudang = Date.now(); changed = true;
  }
  if (!done.snackStokJadi && store["config/app"]?.menu) {
    // Snack (beli jadi) dihitung stoknya per pcs kayak cup: dibawa pas buka shift, sisa keliatan di kasir.
    const jadi = new Set(menuContoh.menu.filter((m) => m.stokJadi).map((m) => m.id));
    store["config/app"].menu = store["config/app"].menu.map((m) => (jadi.has(m.id) ? { ...m, tanpaStok: false, stokJadi: true } : m));
    done.snackStokJadi = Date.now(); changed = true;
  }
  if (!done.peranBaru && store["config/users"]?.list) {
    // Peran baru: Super Admin (owner), Gudang, Barista inhouse, Riders. Tambah akun yang belum ada, Riefky jadi barista.
    const list = store["config/users"].list;
    for (const u of akunContoh.list) {
      const cur = list.find((x) => x.username === u.username);
      if (!cur) list.push(u);
      else if (u.username === "riefky" && cur.role === "kasir") cur.role = "barista";
    }
    done.peranBaru = Date.now(); changed = true;
  }
  if (!done.namaInhouse && store["config/app"]?.lokasi) {
    // nadia: cukup "Inhouse", tanpa kata bimbel.
    store["config/app"].lokasi = store["config/app"].lokasi.map((l) => (l.tipe === "inhouse" && /bimbel/i.test(l.nama || "") ? { ...l, nama: "Inhouse" } : l));
    done.namaInhouse = Date.now(); changed = true;
  }
  if (!done.hapusNadia && store["config/users"]?.list) {
    // Akun nadia dihapus (resign). Hanya dihapus kalau masih ada Super Admin aktif lain, supaya tidak ada yang terkunci.
    const list = store["config/users"].list;
    const adaAdmin = list.some((u) => u.username !== "nadia" && u.role === "owner" && u.aktif !== false);
    if (adaAdmin) store["config/users"].list = list.filter((u) => u.username !== "nadia");
    done.hapusNadia = Date.now(); changed = true;
  }
  if (!done.tipeSheet && store["config/app"]) {
    // Tipe pembeli mengikuti sheet Laporan Sales: Staff, Tutor, TG, Ausbildung, Online, Umum (Stranger/Walk in).
    const lama = store["config/app"].tipePembeli || [];
    store["config/app"].tipePembeli = menuContoh.tipePembeli.map((t) => ({ ...t, ...(lama.find((x) => x.id === t.id) || {}), nama: t.nama }));
    for (const [k, v] of Object.entries(store)) {
      if (!k.startsWith("members/") || !v || v.tipe !== "student") continue;
      if (/tokutei|totukei|\btg\b/i.test(v.kelas || "")) v.tipe = "tg";
      else if (/ausbildung/i.test(v.kelas || "")) v.tipe = "ausbildung";
    }
    done.tipeSheet = Date.now(); changed = true;
  }
  if (!done.poinPerCup && store["config/app"]) {
    // nadia 2026-12-11: +1 poin per cup minuman, 10 poin = 1 minuman gratis.
    store["config/app"].poin = { ...(store["config/app"].poin || {}), perCup: 1, tukar: 10 };
    delete store["config/app"].poin.perRupiah;
    done.poinPerCup = Date.now(); changed = true;
  }
  if (changed) { store["config/migrasi"] = done; save(); }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); }
  catch (e) { console.error("Penyimpanan HP penuh atau diblokir", e); }
}
function emit() { listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } }); }
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => { if (e.key === KEY) { store = null; load(); emit(); } });
}

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const snap = (path, data) => ({ id: path.split("/").pop(), exists: data != null, data: () => clone(data) ?? undefined, metadata: { fromCache: false, hasPendingWrites: false } });
function merge(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k]) ? merge(out[k], v) : v;
  }
  return out;
}

function doc(path) {
  return {
    id: path.split("/").pop(), path,
    async get() { return snap(path, load()[path]); },
    async set(data) { load()[path] = clone(data); save(); emit(); },
    async update(data) {
      const cur = load()[path];
      if (cur == null) throw Object.assign(new Error("Dokumen belum ada: " + path), { code: "invalid_argument" });
      store[path] = merge(cur, clone(data)); save(); emit();
    },
    async delete() { delete load()[path]; save(); emit(); },
    onSnapshot(next) {
      let last;
      const fire = () => { const d = load()[path]; const j = JSON.stringify(d); if (j !== last) { last = j; next(snap(path, d)); } };
      listeners.add(fire); setTimeout(fire, 0);
      return () => listeners.delete(fire);
    },
    collection(sub) { return collection(path + "/" + sub); },
  };
}

function query(col, filters = [], order = null, lim = null) {
  const run = () => {
    const prefix = col + "/";
    let docs = Object.entries(load())
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
      .filter(([, v]) => filters.every(([f, op, val]) => {
        const x = v?.[f];
        switch (op) {
          case "==": return x === val; case "!=": return x !== val;
          case "<": return x < val; case "<=": return x <= val; case ">": return x > val; case ">=": return x >= val;
          case "in": return val.includes(x); case "not-in": return !val.includes(x);
          case "array-contains": return Array.isArray(x) && x.includes(val);
          default: return false;
        }
      }));
    if (order) docs.sort(([, a], [, b]) => ((a?.[order[0]] > b?.[order[0]] ? 1 : a?.[order[0]] < b?.[order[0]] ? -1 : 0) * (order[1] === "desc" ? -1 : 1)));
    else docs.sort(([a], [b]) => (a < b ? -1 : 1));
    if (lim) docs = docs.slice(0, lim);
    const list = docs.map(([k, v]) => snap(k, v));
    return { docs: list, size: list.length, empty: !list.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
  };
  return {
    where: (f, op, v) => query(col, [...filters, [f, op, v]], order, lim),
    orderBy: (f, dir = "asc") => query(col, filters, [f, dir], lim),
    limit: (n) => query(col, filters, order, n),
    async get() { return run(); },
    onSnapshot(next) {
      let last;
      const fire = () => { const r = run(); const j = JSON.stringify(r.docs.map((d) => [d.id, d.data()])); if (j !== last) { last = j; next(r); } };
      listeners.add(fire); setTimeout(fire, 0);
      return () => listeners.delete(fire);
    },
  };
}
function collection(col) {
  return { ...query(col), path: col, doc: (id) => doc(col + "/" + (id || Math.random().toString(36).slice(2))), async add(d) { const r = doc(col + "/" + Math.random().toString(36).slice(2)); await r.set(d); return r; } };
}

/** Hapus semua data di perangkat ini dan mulai lagi dari data contoh. */
export function resetLocalData() { try { localStorage.removeItem(KEY); } catch (e) {} store = null; load(); emit(); }
/** Ekspor semua data (buat backup / pindah ke server nanti). */
export function exportLocalData() { return clone(load()); }

export const localDb = { doc, collection };
