/* ============================================================
   ระบบจัดการข้อมูลนักเรียน — Front-end logic
   ไฟล์: script.js
   ============================================================ */

/* ---------- ตั้งค่า ---------- */
const CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyWQXeKPSk-6_FQaF4e4n_q9_hoG2iCjeyurZhDNnqYtriYPDYElj2UWUuOKgodaWmRqA/exec', 
  POLL_MS: 60000,       // ตรวจข้อมูลใหม่อัตโนมัติทุก 60 วินาที (เฉพาะตอนแท็บมองเห็น)
  FORCE_ON_LOAD: true,  // เปิดหน้าใหม่ (F5) -> ดึงข้อมูลสดจากชีตเสมอ ไม่พึ่งแคชเก่า
  STALE_MS: 120000      // กลับมาที่แท็บแล้วผ่านไปเกิน 2 นาที -> ดึงใหม่
};

/* ตัวเลือกใน dropdown (แก้ได้ที่นี่ ควรตรงกับ dropdown ในชีต) */
const OPTIONS = {
  title:    ['เด็กชาย','เด็กหญิง','นาย','นางสาว'],
  delay:    ['กล้ามเนื้อมัดใหญ่','กล้ามเนื้อมัดเล็กและสติปัญญา','การรับรู้แล้วการเข้าใจภาษา','การช่วยเหลือตนเอง และการเข้าสังคม','การวินิจฉัยจากบุคคลกรทางการแพทย์ (ถ้ามี)'],
  pickup:   ['คนรถ','บิดา-มารดา','ปู่','ย่า','ตา','ยาย','ลุง','ป้า','น้า','อา','พี่เลี้ยง'],
  guardian: ['บิดา','มารดา','ปู่','ย่า','ตา','ยาย','ลุง','ป้า','น้า','อา'],
  income:   ['ไม่เกิน 5,000-10,000','10,001-20,000','20,001-30,000','30,001-40,000','40,001-50,000','มากกว่า 50,000']
};

const LABELS = {
  id:'เลขประจำตัว', cls:'ชั้นเรียน', title:'คำนำหน้า', first:'ชื่อ', last:'นามสกุล',
  delay:'พัฒนาการช้าด้าน', pickup:'ผู้มารับ-ส่ง', guardian:'ผู้ปกครอง/ผู้ดูแล', income:'รายได้ ผปค.'
};
const FIELDS  = ['id','cls','title','first','last','delay','pickup','guardian','income'];
const EDITABLE = ['delay','pickup','guardian','income'];
const XLSX_URL  = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
const CACHE_KEY = 'sm_list4';
const TIMEOUT_MS = 30000;
const PALETTE = ['#1E6FB8','#F0B429','#2E9E6B','#B93838','#7A5AF8','#0E9BA8','#D97706','#6B7F92'];

/* ---------- state ---------- */
let serverList = [];      // ข้อมูลล่าสุดที่ยืนยันจากเซิร์ฟเวอร์ (ใช้ cache ลง sessionStorage)
let students   = [];      // ข้อมูลที่แสดงบนหน้าจอ (serverList + ค่าที่บันทึกค้างไว้)
let byId       = new Map();
let filtered   = [];
let curV       = '';      // version token ที่เซิร์ฟเวอร์ให้
let currentView = '';
let page       = 1;
let pageSize   = 15;
let viewingId  = null;
let fx         = null;
let lastSync   = 0;       // เวลาที่ซิงก์ล่าสุด
let firstLoad  = true;
const CHARTS   = {};

/* saves run in the background (optimistic UI) */
const pending  = new Map();
const baseline = new Map();
const chains   = new Map();
let inflight = 0;
let hadFail  = false;

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const demoMode = !CONFIG.API_URL;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const splitMulti = v => String(v || '').split(/\s*,\s*/).map(x => x.trim()).filter(Boolean);

/* ---------- session helpers ---------- */
function getPass(){ try { return sessionStorage.getItem('sm_pass') || ''; } catch(e){ return ''; } }
function setPass(v){ try { v ? sessionStorage.setItem('sm_pass', v) : sessionStorage.removeItem('sm_pass'); } catch(e){} }
function clearCache(){ try { sessionStorage.removeItem(CACHE_KEY); } catch(e){} curV = ''; }
function persist(){
  if (demoMode || !serverList.length) return;
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({
      v: curV, t: Date.now(), list: serverList.map(stripPrivate)
    }));
  } catch(e){}
}
const stripPrivate = s => {
  const o = {}; FIELDS.forEach(k => { o[k] = s[k] == null ? '' : String(s[k]); }); return o;
};

/* ---------- demo data ---------- */
let demoData = null;
function makeDemo(){
  const boys = ['กิตติ','ธนา','พีรพัฒน์','ภูมิ','ณัฐ','อธิป'];
  const girls = ['ขวัญ','ชลดา','พิมพ์','ใบบัว','มะลิ','อรอุมา'];
  const lasts = ['สุขใจ','ใจดี','รักเรียน','แสงทอง','มั่นคง','บุญมา','เรืองศรี','พึ่งตน'];
  const classes = ['ตอ./1','ตอ./2','อ.1/1','อ.1/2'];
  const kPat = [0,0,1,1,2,0,3,1,4,5,2,1,0,3,2];
  const rows = [];
  for (let i = 0; i < 46; i++){
    const boy = i % 2 === 0;
    const k = kPat[i % kPat.length];
    const start = i % OPTIONS.delay.length;
    const picks = [];
    for (let j = 0; j < k; j++) picks.push(OPTIONS.delay[(start + j) % OPTIONS.delay.length]);
    rows.push({
      id: String(29500 + i * 3 + 1), cls: classes[i % classes.length],
      title: boy ? 'เด็กชาย' : 'เด็กหญิง',
      first: (boy ? boys : girls)[i % 6], last: lasts[(i * 3) % lasts.length],
      delay: picks.join(', '),
      pickup: i % 9 === 0 ? '' : OPTIONS.pickup[i % OPTIONS.pickup.length],
      guardian: i % 11 === 0 ? '' : OPTIONS.guardian[i % OPTIONS.guardian.length],
      income: i % 7 === 0 ? '' : OPTIONS.income[i % OPTIONS.income.length]
    });
  }
  return rows;
}

/* ---------- API (Google Apps Script) ---------- */
async function post(action, payload){
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);

  /* cache-buster: กันเบราว์เซอร์/โปรกซีแคชคำตอบของ URL เดิม
     ใส่เป็น query string เท่านั้น (ไม่กระทบ CORS) */
  const url = CONFIG.API_URL + (CONFIG.API_URL.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now();

  try {
    const res = await fetch(url, {
      method: 'POST',

      /*  ⚠️ สำคัญสุด
          ต้องเป็น Content-Type ที่อยู่ใน CORS-safelisted list เท่านั้น
          (text/plain + charset=utf-8) — ห้ามใส่ application/json
          และห้ามใส่ header อื่นที่ไม่ใช่ safelisted (เช่น Cache-Control)
          มิฉะนั้นเบราว์เซอร์จะยิง preflight OPTIONS มาก่อน
          แล้ว Apps Script จะไม่ตอบ Access-Control-Allow-Origin -> CORS error
          วิธีกันแคชที่ถูกต้องคือใช้ ?_=<timestamp> ด้านบน ไม่ต้องใช้ header */
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },

      body: JSON.stringify({ action, passcode: getPass(), ...payload }),
      signal: ctl.signal
    });
    if (!res.ok) throw new Error('network');
    return await res.json();
  } catch (e){
    throw new Error(e.name === 'AbortError' ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
}

async function api(action, payload = {}){
  if (demoMode){
    await sleep(350);
    if (!demoData) demoData = makeDemo();
    if (action === 'list') return { ok:true, v:'demo', students: demoData.map(s => ({...s})) };
    if (action === 'update'){
      const i = demoData.findIndex(s => s.id === payload.student.id);
      if (i < 0) throw new Error('not_found');
      demoData[i] = {...payload.student};
      return { ok:true };
    }
  }
  let data;
  for (let n = 0; ; n++){
    try { data = await post(action, payload); break; }
    catch (e){
      if (n >= 1 || (action !== 'list' && e.message !== 'network')) throw e;
      await sleep(600);
    }
  }
  if (!data.ok) throw new Error(data.error || 'error');
  return data;
}

/* ---------- views ---------- */
function showView(name){
  currentView = name;
  ['login','dash','list','edit'].forEach(v => $(v + 'View').hidden = v !== name);
  const logged = name !== 'login';
  $('navs').hidden = !logged;
  $('refreshBtn').hidden = !logged;
  $('pdfBtn').hidden    = name !== 'dash' || !students.length;
  $('exportBtn').hidden = name !== 'list' || !students.length;
  $('navDash').classList.toggle('active', name === 'dash');
  $('navList').classList.toggle('active', name === 'list' || name === 'edit');
  window.scrollTo(0, 0);
}

let toastTimer;
function toast(msg, type = '', ms = 3200){
  const t = $('toast');
  t.textContent = msg; t.className = 'toast ' + type; t.hidden = false;
  clearTimeout(toastTimer);
  if (ms > 0) toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function setSyncInfo(){
  const el = $('syncInfo');
  if (!el) return;
  if (!lastSync){ el.hidden = true; return; }
  const t = new Date(lastSync).toLocaleTimeString('th-TH', { hour:'2-digit', minute:'2-digit', second:'2-digit' });
  el.hidden = false;
  el.textContent = 'ซิงก์ ' + t;
  el.classList.remove('warn');
}

/* ---------- data ---------- */
function prep(s){
  Object.defineProperty(s, '_q', { value: `${s.id} ${s.first} ${s.last}`.toLowerCase(), writable: true, configurable: true });
  return s;
}

const SERVER_TO_FIELD = { id:'id', cls:'cls', title:'title', first:'first', last:'last', delay:'delay', pickup:'pickup', guardian:'guardian', income:'income' };

/* แปลงแถว (array) ของเซิร์ฟเวอร์ -> object ตามชื่อฟิลด์มาตรฐาน */
function toObjects(keys, rows){
  const map = (keys || FIELDS).map(k => SERVER_TO_FIELD[k] || k);
  return rows.map(r => {
    const o = {};
    map.forEach((f, i) => { o[f] = r[i] == null ? '' : String(r[i]); });
    return o;
  });
}

/* รวมค่าที่บันทึกค้างไว้ (ยังไม่ได้ยืนยันจากเซิร์ฟเวอร์) ทับข้อมูลจริง */
function rebuildStudents(){
  students = serverList.map(s => pending.get(s.id) || s);
  byId = new Map(students.map(s => [s.id, s]));
}

function setStudents(list){
  serverList = list.map(prep);
  rebuildStudents();
  buildClassFilter();
  runFilter(true);
  return true;
}

function hydrateFromCache(){
  if (demoMode || !getPass()) return false;
  try {
    const raw = sessionStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.list) || !obj.list.length) return false;
    curV = typeof obj.v === 'string' ? obj.v : '';
    serverList = obj.list.map(prep);
    rebuildStudents();
    buildClassFilter();
    runFilter(true);
    return true;
  } catch(e){ return false; }
}

/* ============================================================
   โหลดข้อมูล — แก้ปัญหา "รีเฟรชแล้วข้อมูลไม่เปลี่ยน"
   opts.force = true  -> บังคับอ่านชีตใหม่จากเซิร์ฟเวอร์ (ปุ่มรีเฟรช)
   opts.blind = true  -> ไม่ส่ง version เดิมไป เพื่อขอข้อมูลชุดปัจจุบัน
   ============================================================ */
async function loadData(opts){
  opts = opts || {};
  const force = !!opts.force;
  const blind = !!opts.blind;
  const warm  = students.length > 0;

  $('loadBanner').hidden = true;
  if (!warm){
    $('loading').hidden = false; $('dashLoading').hidden = false;
    $('tbl').hidden = true; $('empty').hidden = true; $('foot').hidden = true;
  }
  if (force) $('refreshBtn').disabled = true;

  try {
    const payload = force ? { v:'', force:true }
                 : blind ? { v:'' }
                 : { v: curV };

    const r = await api('list', payload);
    let changed = false;

    if (!r.same){
      const rows = r.rows ? toObjects(r.keys, r.rows)
                : r.students ? r.students.map(prep) : null;
      if (rows) changed = setStudents(rows);
    } else if (!students.length){
      /* เซิร์ฟเวอร์บอกว่า "เหมือนเดิม" แต่เรายังไม่มีข้อมูล -> ขอแบบบังคับอีกครั้ง */
      const r2 = await api('list', { v:'', force:true });
      const rows2 = r2.rows ? toObjects(r2.keys, r2.rows) : (r2.students || []).map(prep);
      if (rows2) changed = setStudents(rows2);
      curV = r2.v || curV;
    }

    curV = r.v || curV;
    lastSync = Date.now();
    persist();
    setSyncInfo();

    if (!warm) route();
    else if (changed && currentView === 'list') renderList();
    else if (changed && currentView === 'dash') renderDash();
    else if (changed && currentView === 'edit'){ /* อยู่หน้าแก้ไข ปล่อยให้ผู้ใช้ทำงานต่อ */ }

    if (force) toast(changed ? 'อัปเดตข้อมูลแล้ว' : 'ข้อมูลไม่มีการเปลี่ยนแปลง', changed ? 'ok' : '', 1800);
    return changed;
  } catch (e){
    if (e.message === 'unauthorized'){
      setPass(''); clearCache();
      serverList = []; students = []; byId = new Map(); filtered = []; fx = null;
      $('loginErr').textContent = 'รหัสผ่านไม่ถูกต้อง';
      showView('login');
      return false;
    }
    if (warm){
      toast('อัปเดตข้อมูลล่าสุดไม่สำเร็จ กำลังแสดงข้อมูลที่โหลดไว้ก่อนหน้า', 'err');
      return false;
    }
    $('loading').hidden = true; $('dashLoading').hidden = true;
    $('loadBannerMsg').textContent = 'โหลดข้อมูลไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตหรือ URL ของ Apps Script แล้วลองใหม่อีกครั้ง';
    $('loadBanner').hidden = false;
    showView('list');
    return false;
  } finally {
    $('refreshBtn').disabled = false;
  }
}

function buildClassFilter(){
  const classes = [...new Set(students.map(s => s.cls).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'th', { numeric:true }));
  const html = '<option value="">ทุกชั้นเรียน</option>' + classes.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
  ['clsFilter','dashCls'].forEach(id => {
    const el = $(id), cur = el.value;
    el.innerHTML = html;
    el.value = classes.includes(cur) ? cur : '';
  });
}

/* ============================================================
   DASHBOARD
   ============================================================ */
function dashRows(){
  const cls = $('dashCls').value;
  return cls ? students.filter(s => s.cls === cls) : students;
}

function countBy(rows, key, order, sort){
  const m = new Map();
  (order || []).forEach(o => m.set(o, 0));
  let blank = 0;
  rows.forEach(s => {
    const v = String(s[key] || '').trim();
    if (!v){ blank++; return; }
    m.set(v, (m.get(v) || 0) + 1);
  });
  let items = [...m].map(([label, value]) => ({ label, value, filter:{ field:key, value:label } }));
  if (sort) items.sort((a, b) => b.value - a.value);
  if (blank) items.push({ label:'ไม่ระบุ', value:blank, tone:'muted', filter:{ field:key, empty:true } });
  return items;
}

function countDelayItems(rows){
  const m = new Map();
  OPTIONS.delay.forEach(o => m.set(o, 0));
  rows.forEach(s => splitMulti(s.delay).forEach(v => m.set(v, (m.get(v) || 0) + 1)));
  return [...m].map(([label, value]) => ({ label, value, filter:{ type:'delayItem', value:label } }));
}

function countDelayBuckets(rows){
  const defs = [
    { label:'ไม่มีพัฒนาการช้า', min:0, max:0,    tone:'ok' },
    { label:'ช้า 1 ด้าน',        min:1, max:1 },
    { label:'ช้า 2 ด้าน',        min:2, max:2 },
    { label:'ช้า 3 ด้าน',        min:3, max:3 },
    { label:'ช้า 4 ด้าน',        min:4, max:4 },
    { label:'ช้ามากกว่า 4 ด้าน', min:5, max:null, tone:'warn' }
  ];
  return defs.map(d => ({
    label: d.label,
    tone: d.tone,
    value: rows.filter(s => {
      const n = splitMulti(s.delay).length;
      return n >= d.min && (d.max == null || n <= d.max);
    }).length,
    filter: { type:'delayCount', min:d.min, max:d.max }
  }));
}

function drawBars(elId, items, cat, opts){
  opts = opts || {};
  CHARTS[elId] = items.map(i => ({ ...i, flabel: cat + ': ' + i.label }));
  const el = $(elId);
  const max = Math.max(1, ...items.map(i => i.value));
  const base = opts.base != null ? opts.base : (items.reduce((a, b) => a + b.value, 0) || 1);
  el.innerHTML = items.map((it, i) => `
    <button class="bar-row" type="button" data-chart="${elId}" data-i="${i}" ${it.value ? '' : 'data-zero="1"'}>
      <span class="bar-label">${esc(it.label)}</span>
      <span class="bar-track"><span class="bar-fill ${it.tone || ''}" style="width:${it.value ? Math.max(2, it.value / max * 100) : 0}%"></span></span>
      <span class="bar-val">${it.value}<small> · ${base ? Math.round(it.value / base * 100) : 0}%</small></span>
    </button>`).join('');
}

function drawDonut(elId, items, cat){
  CHARTS[elId] = items.map(i => ({ ...i, flabel: cat + ': ' + i.label }));
  const el = $(elId);
  const tot = items.reduce((a, b) => a + b.value, 0);
  const R = 62, C = 2 * Math.PI * R;
  let off = 0, segs = '';
  items.forEach((it, i) => {
    if (!it.value) return;
    const len = tot ? it.value / tot * C : 0;
    segs += `<circle class="seg" data-chart="${elId}" data-i="${i}" cx="80" cy="80" r="${R}" fill="none"
      stroke="${PALETTE[i % PALETTE.length]}" stroke-width="28"
      stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"
      transform="rotate(-90 80 80)"><title>${esc(it.label)}: ${it.value}</title></circle>`;
    off += len;
  });
  if (!tot) segs = `<circle cx="80" cy="80" r="${R}" fill="none" stroke="#E3ECF4" stroke-width="28"></circle>`;

  el.innerHTML = `
    <div class="donut-wrap">
      <div class="donut" style="width:160px;height:160px">
        <svg viewBox="0 0 160 160" width="160" height="160">${segs}</svg>
        <div class="mid"><b>${tot}</b><span>คน</span></div>
      </div>
      <div class="legend">
        ${items.map((it, i) => `
          <button class="lg" type="button" data-chart="${elId}" data-i="${i}" ${it.value ? '' : 'data-zero="1"'}>
            <span class="dot" style="background:${PALETTE[i % PALETTE.length]}"></span>
            <span class="nm">${esc(it.label)}</span>
            <span class="vl">${it.value}<small> · ${tot ? Math.round(it.value / tot * 100) : 0}%</small></span>
          </button>`).join('')}
      </div>
    </div>`;
}

function renderDash(){
  $('dashLoading').hidden = true;
  const rows = dashRows();
  const cls = $('dashCls').value;
  const n = rows.length;

  const boys  = rows.filter(s => s.title === 'เด็กชาย' || s.title === 'นาย').length;
  const girls = rows.filter(s => s.title === 'เด็กหญิง' || s.title === 'นางสาว').length;
  const withDelay = rows.filter(s => splitMulti(s.delay).length > 0).length;
  const incomplete = rows.filter(s => ['pickup','guardian','income'].some(k => !String(s[k] || '').trim())).length;

  const stats = [
    { label:'นักเรียนทั้งหมด', value:n, filter:null },
    { label:'เด็กชาย',          value:boys,  filter:{ field:'title', value:'เด็กชาย' } },
    { label:'เด็กหญิง',         value:girls, filter:{ field:'title', value:'เด็กหญิง' } },
    { label:'มีพัฒนาการช้า',    value:withDelay,  filter:{ type:'delayCount', min:1, max:null } },
    { label:'ข้อมูลไม่ครบ',     value:incomplete, filter:{ type:'incomplete' } }
  ];
  CHARTS.stats = stats.map(s => ({ ...s, flabel: s.label }));
  $('stats').innerHTML = stats.map((s, i) =>
    `<button class="stat ${s.filter ? '' : 'flat'}" type="button" ${s.filter ? `data-chart="stats" data-i="${i}"` : ''}>
       <b>${s.value}</b><span>${esc(s.label)}</span>
     </button>`).join('');

  $('dashSub').textContent = (cls ? `ชั้นเรียน ${cls} · ` : 'ทุกชั้นเรียน · ') + `${n} คน · คลิกที่กราฟเพื่อดูรายชื่อในตาราง`;
  $('printSub').textContent = (cls ? `ชั้นเรียน ${cls}` : 'ทุกชั้นเรียน') + ` · นักเรียน ${n} คน · พิมพ์เมื่อ ${new Date().toLocaleString('th-TH')}`;

  drawDonut('chGender', countBy(rows, 'title', OPTIONS.title, false), 'คำนำหน้า');
  drawBars('chDelayCount', countDelayBuckets(rows), 'พัฒนาการช้า', { base:n });
  drawBars('chDelayItem',  countDelayItems(rows),   'พัฒนาการช้าด้าน', { base:n });
  drawBars('chPickup',   countBy(rows, 'pickup',   OPTIONS.pickup,   true), 'ผู้มารับ-ส่ง');
  drawBars('chGuardian', countBy(rows, 'guardian', OPTIONS.guardian, true), 'ผู้ปกครอง/ผู้ดูแล');
  drawBars('chIncome',   countBy(rows, 'income',   OPTIONS.income,   false), 'รายได้ ผปค.');

  $('pdfBtn').hidden = currentView !== 'dash' || !students.length;
}

/* คลิกกราฟ -> ไปหน้าตารางพร้อมตัวกรอง */
function goFilter(f, label){
  fx = f ? { ...f, label } : null;
  $('q').value = '';
  $('clsFilter').value = $('dashCls').value || '';
  page = 1;
  if (location.hash === '#/list') route();
  else location.hash = '#/list';
}

$('dashView').addEventListener('click', e => {
  const b = e.target.closest('[data-chart][data-i]');
  if (!b || b.dataset.zero) return;
  const items = CHARTS[b.dataset.chart];
  const it = items && items[+b.dataset.i];
  if (!it || !it.value || !it.filter) return;
  goFilter(it.filter, it.flabel || it.label);
});
$('dashCls').addEventListener('change', renderDash);

/* ---------- list ---------- */
function matchFx(s){
  if (!fx) return true;
  if (fx.type === 'delayCount'){
    const n = splitMulti(s.delay).length;
    return n >= fx.min && (fx.max == null || n <= fx.max);
  }
  if (fx.type === 'delayItem')  return splitMulti(s.delay).includes(fx.value);
  if (fx.type === 'incomplete') return ['pickup','guardian','income'].some(k => !String(s[k] || '').trim());
  if (fx.empty) return !String(s[fx.field] || '').trim();
  return String(s[fx.field] || '').trim() === fx.value;
}

function updateFxBar(){
  $('fxBar').hidden = !fx;
  if (fx) $('fxLabel').textContent = fx.label || 'ตัวกรอง';
}

function runFilter(keepPage){
  const q = $('q').value.trim().toLowerCase();
  const cls = $('clsFilter').value;
  filtered = students.filter(s => (!cls || s.cls === cls) && (!q || s._q.includes(q)) && matchFx(s));
  if (!keepPage) page = 1;
}
function applyFilter(keepPage){ runFilter(keepPage); updateFxBar(); renderList(); }

const ICON_VIEW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/></svg>';

const plain = v => v ? esc(v) : '<span class="nil">—</span>';
const delayCell = v => {
  const items = splitMulti(v);
  return items.length ? items.map(x => `<span class="tag">${esc(x)}</span>`).join('') : '<span class="nil">—</span>';
};

function rowHtml(s){
  const id = esc(s.id);
  return `<tr>
      <td class="id nw" data-label="เลขประจำตัว">${id}</td>
      <td class="nw" data-label="ชั้นเรียน"><span class="chip">${esc(s.cls) || '—'}</span></td>
      <td class="nw" data-label="คำนำหน้า">${esc(s.title)}</td>
      <td class="nw" data-label="ชื่อ">${esc(s.first)}</td>
      <td class="nw" data-label="นามสกุล">${esc(s.last)}</td>
      <td class="delay" data-label="พัฒนาการช้าด้าน">${delayCell(s.delay)}</td>
      <td data-label="ผู้มารับ-ส่ง">${plain(s.pickup)}</td>
      <td data-label="ผู้ปกครอง/ผู้ดูแล">${plain(s.guardian)}</td>
      <td data-label="รายได้ ผปค.">${plain(s.income)}</td>
      <td class="act">
        <button class="btn btn-view" data-act="view" data-id="${id}" type="button" title="ดูข้อมูล" aria-label="ดูข้อมูล">${ICON_VIEW}<span class="lbl">ดู</span></button>
        <button class="btn btn-edit" data-act="edit" data-id="${id}" type="button" title="แก้ไขข้อมูล" aria-label="แก้ไขข้อมูล">${ICON_EDIT}<span class="lbl">แก้ไข</span></button>
      </td>
    </tr>`;
}

function renderList(){
  $('loading').hidden = true;
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (page > pages) page = pages;

  $('empty').hidden = total !== 0;
  $('tbl').hidden = total === 0;
  $('foot').hidden = total === 0;
  $('exportBtn').hidden = currentView !== 'list' || !students.length;
  if (!total){ $('tbody').innerHTML = ''; return; }

  const start = (page - 1) * pageSize;
  const rows = filtered.slice(start, start + pageSize);
  $('tbody').innerHTML = rows.map(rowHtml).join('');
  const isFiltered = total !== students.length;
  $('count').textContent = `แสดง ${start + 1}–${start + rows.length} จาก ${total} คน` + (isFiltered ? ` (กรองจากทั้งหมด ${students.length} คน)` : '');
  renderPager(pages);
}

function renderPager(pages){
  let html = `<button type="button" data-p="${page - 1}" ${page === 1 ? 'disabled' : ''} aria-label="หน้าก่อนหน้า">‹</button>`;
  const from = Math.max(1, Math.min(page - 2, pages - 4));
  const to = Math.min(pages, from + 4);
  if (from > 1) html += `<button class="num" type="button" data-p="1">1</button>${from > 2 ? '<span class="num">…</span>' : ''}`;
  for (let p = from; p <= to; p++){
    html += `<button class="num" type="button" data-p="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`;
  }
  if (to < pages) html += `${to < pages - 1 ? '<span class="num">…</span>' : ''}<button class="num" type="button" data-p="${pages}">${pages}</button>`;
  html += `<span class="where">หน้า ${page} / ${pages}</span>`;
  html += `<button type="button" data-p="${page + 1}" ${page === pages ? 'disabled' : ''} aria-label="หน้าถัดไป">›</button>`;
  $('pager').innerHTML = html;
}

/* ---------- view modal ---------- */
function openView(id){
  const s = byId.get(id);
  if (!s) return;
  viewingId = id;
  $('dlgWho').textContent = `${s.title} ${s.first} ${s.last}`.trim();
  $('dlgSub').textContent = `เลขประจำตัว ${s.id} · ชั้น ${s.cls || '—'}`;
  $('dlgInfo').innerHTML = FIELDS.map(k =>
    `<dt>${LABELS[k]}</dt><dd>${s[k] ? (k === 'delay' ? splitMulti(s[k]).map(esc).join('<br>') : esc(s[k])) : '<span class="nil">ยังไม่ระบุ</span>'}</dd>`).join('');
  $('viewDlg').showModal();
}

/* ---------- edit ---------- */
function fillSelect(el, list, current, blankLabel){
  const opts = [...list];
  if (current && !opts.includes(current)) opts.push(current);
  el.innerHTML = (blankLabel ? `<option value="">${blankLabel}</option>` : '') +
    opts.map(o => `<option value="${esc(o)}">${esc(o)}</option>`).join('');
  el.value = current || '';
}

function fillChecks(el, list, currentStr){
  const cur = splitMulti(currentStr);
  const opts = [...list];
  cur.forEach(c => { if (!opts.includes(c)) opts.push(c); });
  el.innerHTML = opts.map(o =>
    `<label class="check"><input type="checkbox" value="${esc(o)}" ${cur.includes(o) ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('');
}

function renderEdit(id){
  const s = byId.get(id);
  if (!s){ toast('ไม่พบนักเรียนรหัสนี้', 'err'); location.hash = '#/list'; return; }
  $('editSub').textContent = `${s.title} ${s.first} ${s.last}`.trim();
  $('f_id').value = s.id;
  $('f_cls').value = s.cls;
  $('f_first').value = s.first;
  $('f_last').value = s.last;
  $('f_title').value = s.title;
  fillChecks($('f_delay'), OPTIONS.delay, s.delay);
  fillSelect($('f_pickup'), OPTIONS.pickup, s.pickup, '— เลือก —');
  fillSelect($('f_guardian'), OPTIONS.guardian, s.guardian, '— เลือก —');
  fillSelect($('f_income'), OPTIONS.income, s.income, '— เลือก —');
  ['pickup','guardian','income'].forEach(k => $('e_' + k).textContent = '');
  $('saveBtn').disabled = false; $('saveBtn').textContent = 'บันทึกข้อมูล';
}

/* อัปเดตเฉพาะหน้าจอ (ยังไม่ยืนยันจากเซิร์ฟเวอร์) — ไม่แตะ serverList */
function applyLocal(s){
  const i = students.findIndex(x => x.id === s.id);
  if (i >= 0) students[i] = s; else students.push(s);
  byId.set(s.id, s);
  runFilter(true);
}

function saveEdit(ev){
  ev.preventDefault();
  const required = { pickup:'กรุณาเลือกผู้มารับ-ส่ง', guardian:'กรุณาเลือกผู้ปกครอง/ผู้ดูแล', income:'กรุณาเลือกรายได้ ผปค.' };
  let ok = true;
  Object.keys(required).forEach(k => {
    const empty = !$('f_' + k).value;
    $('e_' + k).textContent = empty ? required[k] : '';
    if (empty) ok = false;
  });
  if (!ok){ toast('กรุณากรอกข้อมูลที่จำเป็นให้ครบ', 'err'); return; }

  const orig = byId.get($('f_id').value);
  if (!orig){ toast('ไม่พบนักเรียนรหัสนี้', 'err'); return; }
  const s = prep({
    ...orig,
    delay: [...document.querySelectorAll('#f_delay input:checked')].map(i => i.value).join(', '),
    pickup: $('f_pickup').value, guardian: $('f_guardian').value, income: $('f_income').value
  });

  if (!EDITABLE.some(k => s[k] !== orig[k])){
    toast('ไม่มีการเปลี่ยนแปลงข้อมูล');
    location.hash = '#/list';
    return;
  }

  if (!baseline.has(s.id)) baseline.set(s.id, orig);
  pending.set(s.id, s);
  applyLocal(s);
  location.hash = '#/list';
  queueSave(s);
}

function queueSave(s){
  inflight++;
  toast('กำลังบันทึกข้อมูล…' + (inflight > 1 ? ` (${inflight})` : ''), '', 0);

  const run = (chains.get(s.id) || Promise.resolve()).then(() => api('update', { student: s }));
  chains.set(s.id, run.catch(() => {}));

  run.then(() => {
    baseline.set(s.id, s);
    if (pending.get(s.id) === s){
      pending.delete(s.id); baseline.delete(s.id); chains.delete(s.id);
      /* ยืนยันแล้ว -> อัปเดต serverList ด้วย */
      const i = serverList.findIndex(x => x.id === s.id);
      if (i >= 0) serverList[i] = s;
      persist();
    }
    finishSave(null);
  }).catch(e => {
    if (pending.get(s.id) === s){
      const back = baseline.get(s.id);
      pending.delete(s.id); baseline.delete(s.id); chains.delete(s.id);
      if (back){
        const i = students.findIndex(x => x.id === s.id);
        if (i >= 0) students[i] = back;
        byId.set(s.id, back);
        runFilter(true);
        if (currentView === 'list') renderList();
        if (currentView === 'dash') renderDash();
      }
    }
    finishSave(e);
  });
}

function finishSave(err){
  inflight--;
  if (err) hadFail = err.message === 'unauthorized' ? 'auth' : (hadFail || 'fail');
  if (inflight > 0){ toast(`กำลังบันทึกข้อมูล… (${inflight})`, '', 0); return; }
  if (hadFail){
    toast(hadFail === 'auth'
      ? 'รหัสผ่านหมดอายุ กรุณาเข้าสู่ระบบใหม่ (ข้อมูลที่บันทึกไม่สำเร็จถูกคืนค่าเดิม)'
      : 'บันทึกไม่สำเร็จ ข้อมูลถูกคืนค่าเดิม กรุณาแก้ไขใหม่อีกครั้ง', 'err', 6000);
    hadFail = false;
  } else {
    toast('บันทึกข้อมูลเรียบร้อยแล้ว', 'ok');
    if (currentView === 'dash') renderDash();
  }
}

/* ---------- export Excel ---------- */
let xlsxPromise = null;
function loadXLSX(){
  if (window.XLSX) return Promise.resolve();
  if (!xlsxPromise){
    xlsxPromise = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = XLSX_URL;
      el.onload = resolve;
      el.onerror = () => { xlsxPromise = null; el.remove(); reject(new Error('xlsx')); };
      document.head.appendChild(el);
    });
  }
  return xlsxPromise;
}

function activeFilterText(){
  const bits = [];
  if ($('clsFilter').value) bits.push('ชั้นเรียน: ' + $('clsFilter').value);
  if ($('q').value.trim())  bits.push('ค้นหา: ' + $('q').value.trim());
  if (fx && fx.label)       bits.push(fx.label);
  return bits.join(' | ');
}

async function exportExcel(){
  const btn = $('exportBtn');
  btn.disabled = true;
  try { await loadXLSX(); }
  catch(e){
    btn.disabled = false;
    toast('โหลดตัวส่งออก Excel ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 'err');
    return;
  }
  const info = activeFilterText();
  const rows = filtered;
  const aoa = [];
  aoa.push(['รายชื่อนักเรียน', info ? 'ตัวกรอง: ' + info : 'ข้อมูลทั้งหมด', 'จำนวน ' + rows.length + ' คน']);
  aoa.push([]);
  aoa.push(FIELDS.map(k => LABELS[k]));
  rows.forEach(s => aoa.push(FIELDS.map(k => s[k])));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [14, 12, 12, 18, 20, 36, 14, 18, 20].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'นักเรียน');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `students_${info ? 'filtered_' : 'all_'}${stamp}.xlsx`);
  toast(`ส่งออก ${rows.length} รายการ` + (info ? ' (ตามตัวกรอง)' : ' (ทั้งหมด)'), 'ok');
  btn.disabled = false;
}

/* ---------- export PDF ---------- */
function exportPDF(){
  if (currentView !== 'dash') return;
  renderDash();
  document.body.classList.add('printing');
  setTimeout(() => window.print(), 60);
}
window.addEventListener('afterprint', () => document.body.classList.remove('printing'));

/* ---------- routing ---------- */
function route(){
  if (!students.length && !demoMode && !$('loginView').hidden) return;
  if ($('viewDlg').open) $('viewDlg').close();

  const m = location.hash.match(/^#\/edit\/(.+)$/);
  if (m){ renderEdit(decodeURIComponent(m[1])); showView('edit'); return; }

  if (location.hash === '#/list'){ showView('list'); applyFilter(true); return; }

  showView('dash'); renderDash();
}

/* ============================================================
   ซิงก์อัตโนมัติ — ข้อมูลที่แก้ในชีตจะขึ้นบนเว็บเอง
   ============================================================ */
let pollTimer = null;

function startPolling(){
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    if (currentView === 'edit') return;          // อยู่หน้าแก้ไข ปล่อยให้ผู้ใช้ทำงานสงบ
    if (document.querySelector('dialog[open]')) return;
    const changed = await loadData({});
    if (changed){
      toast('พบข้อมูลอัปเดตใหม่จากฐานข้อมูล', 'ok', 4000);
    }
  }, CONFIG.POLL_MS);
}

function maybeRefreshOnFocus(){
  if (!lastSync) return;
  if (Date.now() - lastSync <= CONFIG.STALE_MS) return;
  loadData({ force: true });
}

/* ---------- events ---------- */
let qTimer;
$('q').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => applyFilter(), 150); });
$('clsFilter').addEventListener('change', () => applyFilter());
$('pageSize').addEventListener('change', e => { pageSize = +e.target.value; page = 1; renderList(); });
$('clearBtn').addEventListener('click', () => { $('q').value = ''; $('clsFilter').value = ''; fx = null; applyFilter(); });
$('fxClear').addEventListener('click', () => { fx = null; applyFilter(); });
$('retryBtn').addEventListener('click', () => loadData({ force:true }));
$('refreshBtn').addEventListener('click', () => loadData({ force:true }));
$('navDash').addEventListener('click', () => { location.hash = '#/dash'; });
$('navList').addEventListener('click', () => { location.hash = '#/list'; });
$('pager').addEventListener('click', e => {
  const b = e.target.closest('button[data-p]');
  if (!b || b.disabled) return;
  page = +b.dataset.p; renderList();
  $('tbl').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('tbody').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  if (b.dataset.act === 'view') openView(b.dataset.id);
  else location.hash = '#/edit/' + encodeURIComponent(b.dataset.id);
});
$('dlgX').addEventListener('click', () => $('viewDlg').close());
$('dlgClose').addEventListener('click', () => $('viewDlg').close());
$('dlgEdit').addEventListener('click', () => { location.hash = '#/edit/' + encodeURIComponent(viewingId); });
$('viewDlg').addEventListener('click', e => { if (e.target === $('viewDlg')) $('viewDlg').close(); });
$('editForm').addEventListener('submit', saveEdit);
$('exportBtn').addEventListener('click', exportExcel);
$('pdfBtn').addEventListener('click', exportPDF);
['pointerenter','focus'].forEach(ev =>
  $('exportBtn').addEventListener(ev, () => loadXLSX().catch(() => {}), { once:true }));
$('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  clearCache();
  setPass($('passInput').value);
  $('passInput').value = '';
  $('loginErr').textContent = '';
  if (location.hash !== '#/dash') location.hash = '#/dash';
  showView('dash');
  loadData({ force:true });
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', e => {
  if (pending.size){ e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') maybeRefreshOnFocus();
});
window.addEventListener('focus', maybeRefreshOnFocus);
window.addEventListener('online', () => loadData({ force:true }));

/* ---------- start ---------- */
$('demoTag').hidden = !demoMode;
startPolling();
if (!demoMode && !getPass()){
  showView('login');
} else {
  /* วาดจากแคชก่อน (เร็ว) แล้วค่อยดึงข้อมูลสดจากเซิร์ฟเวอร์ทับทันที */
  hydrateFromCache();
  showView('dash');
  loadData({ blind: true, force: CONFIG.FORCE_ON_LOAD });
}
