/**
 * PunProject · ทะเบียนโปรเจกต์ รพ.ร้องกวาง
 * v1.7.6 — ย้ายรายชื่ออีเมลที่เข้าระบบได้ไปเก็บใน Script Properties (ALLOWED_EMAILS) ไม่เก็บในโค้ดบน GitHub
 * v1.7.4 — รองรับประเภท Website (ถ้าคอลัมน์ Type มี dropdown จะเพิ่มตัวเลือกให้เอง)
 * v1.7.3 — เปลี่ยนชื่อหมวดทั้งหมวดในครั้งเดียว (apiRenameCat)
 * v1.7.1 — แก้ error ตอนเก็บเข้าคลังครั้งแรก (แท็บไม่มีคอลัมน์ว่างให้สร้าง Archive)
 * v1.7.0 — จำเครื่องที่ยืนยัน OTP แล้ว 30 วัน · ปลดล็อกด้วย PIN ได้ครั้งละ 4 ชั่วโมง · เพิ่ม "เก็บเข้าคลัง"
 * v1.6.0 — หน้าเว็บย้ายไป GitHub Pages · ไฟล์นี้เป็น API · เข้าสู่ระบบด้วย Gmail + OTP
 * วิธีใช้: เปิด Google Sheet PunProject > Extensions > Apps Script
 *          วางไฟล์นี้แทน Code.gs เดิม (ไฟล์ Index.html ใน Apps Script ไม่ใช้แล้ว ลบได้)
 *          Deploy > New deployment > Web app
 *          Execute as: Me · Who has access: Anyone
 *          แล้วนำ URL ที่ลงท้าย /exec ไปใส่ API_URL ใน index.html บน GitHub
 */
const SHEET_ID   = '';        // ว่าง = ใช้ Spreadsheet ที่ผูกกับ script นี้
const SHEET_NAME = 'Sheet1';  // ชื่อแท็บที่เก็บรายการ (ถ้าไม่พบจะใช้แท็บแรก)
const VERSION    = 'v1.7.6';
const APP_NAME   = 'PunProject';

// อีเมลที่เข้าระบบได้ (ข้อมูลมีรหัสผ่าน จึงให้เฉพาะอีเมลในรายการนี้)
// เก็บใน Project Settings > Script properties ชื่อ ALLOWED_EMAILS
// ใส่ได้หลายอีเมล คั่นด้วยจุลภาค · ถ้าไม่ได้ตั้งไว้ จะไม่มีใครเข้าระบบได้
function allowedEmails_() {
  const v = PropertiesService.getScriptProperties().getProperty('ALLOWED_EMAILS') || '';
  return v.split(/[,;\s]+/).map(norm_).filter(String);
}
const OTP_TTL_MIN   = 10;        // รหัส OTP ใช้ได้กี่นาที
const SESSION_HOURS = 4;         // ใส่ PIN แล้วใช้งานได้กี่ชั่วโมง (สูงสุด 6 ตามข้อจำกัดของ CacheService)
const DEVICE_DAYS   = 30;        // จำเครื่องที่ยืนยัน OTP แล้วกี่วัน (ครบแล้วต้องขอ OTP ใหม่)
const PIN_MAX_FAIL  = 5;         // ใส่ PIN ผิดเกินนี้ = ลืมเครื่อง ต้องขอ OTP ใหม่

/* ====================== API (เรียกจากหน้าเว็บบน GitHub Pages) ====================== */
const API = { apiPing, apiRequestOtp, apiVerifyOtp, apiSetPin, apiUnlock, apiLogout, apiRows, apiSave, apiArchive, apiRenameCat };

function doGet() {
  return json_({ ok: true, app: APP_NAME, version: VERSION });
}

function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const fn = API[req.fn];
    if (!fn) return json_({ ok: false, error: 'ไม่รู้จักคำสั่ง ' + req.fn });
    return json_(fn.apply(null, req.args || []));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function apiPing() { return { ok: true, version: VERSION }; }

function apiRequestOtp(email) {
  email = norm_(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  if (!allowed_(email)) { log_(email, 'login_denied'); throw new Error('อีเมลนี้ไม่มีสิทธิ์เข้าระบบ'); }
  const cache = CacheService.getScriptCache();
  if (cache.get('otp_wait_' + email)) throw new Error('เพิ่งส่งรหัสไปแล้ว กรุณารอ 1 นาทีแล้วลองใหม่');
  const code = String(Math.floor(100000 + Math.random() * 900000));
  cache.put('otp_' + email, JSON.stringify({ h: hash_(code + email), n: 0 }), OTP_TTL_MIN * 60);
  cache.put('otp_wait_' + email, '1', 60);
  MailApp.sendEmail({
    to: email, name: APP_NAME,
    subject: 'รหัสเข้าสู่ระบบ ' + APP_NAME + ': ' + code,
    htmlBody: '<div style="font-family:sans-serif;font-size:15px;color:#0f172a"><p>รหัสเข้าสู่ระบบ <b>' + APP_NAME + '</b></p>'
      + '<p style="font-size:30px;letter-spacing:6px;font-weight:700;color:#4f46e5">' + code + '</p>'
      + '<p style="color:#64748b">ใช้ได้ ' + OTP_TTL_MIN + ' นาที · หากไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร</p></div>',
  });
  log_(email, 'otp_sent');
  return { ok: true };
}

function apiVerifyOtp(email, code) {
  email = norm_(email);
  if (!allowed_(email)) throw new Error('อีเมลนี้ไม่มีสิทธิ์เข้าระบบ');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('otp_' + email);
  if (!raw) throw new Error('รหัสหมดอายุ กรุณาขอรหัสใหม่');
  const o = JSON.parse(raw);
  if (o.n >= 5) { cache.remove('otp_' + email); throw new Error('ใส่รหัสผิดเกิน 5 ครั้ง กรุณาขอรหัสใหม่'); }
  if (hash_(String(code).trim() + email) !== o.h) {
    o.n++; cache.put('otp_' + email, JSON.stringify(o), OTP_TTL_MIN * 60);
    log_(email, 'otp_fail');
    throw new Error('รหัสไม่ถูกต้อง (เหลือ ' + (5 - o.n) + ' ครั้ง)');
  }
  cache.remove('otp_' + email);
  cleanDevices_();
  const dev = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const exp = Date.now() + DEVICE_DAYS * 86400000;
  devPut_(dev, { e: email, x: exp, c: Date.now(), p: '', n: 0 });
  log_(email, 'device_add');
  return { ok: true, device: dev, email: email, devExp: exp, needPin: true };
}

/** ตั้ง PIN ให้เครื่องที่เพิ่งยืนยัน OTP (ทำได้ครั้งเดียว ภายใน 30 นาทีหลังยืนยัน) */
function apiSetPin(dev, pin) {
  const d = devGet_(dev);
  if (!d) throw new Error('DEVICE');
  if (d.p || Date.now() - d.c > 30 * 60000) throw new Error('DEVICE');
  pin = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(pin)) throw new Error('PIN ต้องเป็นตัวเลข 4–6 หลัก');
  d.p = hash_(pin + ':' + hash_(dev)); d.n = 0;
  devPut_(dev, d);
  log_(d.e, 'pin_set');
  return session_(d.e, dev, d);
}

/** ปลดล็อกด้วย PIN บนเครื่องที่จำไว้ → ได้ session 4 ชั่วโมง */
function apiUnlock(dev, pin) {
  const d = devGet_(dev);
  if (!d || !allowed_(d.e)) throw new Error('DEVICE');
  if (!d.p) throw new Error('NOPIN');
  if (hash_(String(pin || '').trim() + ':' + hash_(dev)) !== d.p) {
    d.n = (d.n || 0) + 1;
    log_(d.e, 'pin_fail');
    if (d.n >= PIN_MAX_FAIL) { devDel_(dev); throw new Error('DEVICE'); }
    devPut_(dev, d);
    throw new Error('PIN ไม่ถูกต้อง (เหลือ ' + (PIN_MAX_FAIL - d.n) + ' ครั้ง)');
  }
  if (d.n) { d.n = 0; devPut_(dev, d); }
  log_(d.e, 'unlock');
  return session_(d.e, dev, d);
}

function session_(email, dev, d) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const ttl = Math.min(SESSION_HOURS, 6) * 3600;
  CacheService.getScriptCache().put('s_' + hash_(token), JSON.stringify({ e: email, d: hash_(dev) }), ttl);
  return { ok: true, token: token, email: email, exp: Date.now() + ttl * 1000, devExp: d.x };
}

/* ---- เครื่องที่จำไว้ (เก็บใน ScriptProperties เพราะ Cache อยู่ได้ไม่เกิน 6 ชม.) ---- */
function devKey_(dev) { return 'dev_' + hash_(dev); }
function devGet_(dev) {
  if (!dev) return null;
  const raw = PropertiesService.getScriptProperties().getProperty(devKey_(dev));
  if (!raw) return null;
  const d = JSON.parse(raw);
  if (d.x < Date.now()) { devDel_(dev); return null; }
  return d;
}
function devPut_(dev, d) { PropertiesService.getScriptProperties().setProperty(devKey_(dev), JSON.stringify(d)); }
function devDel_(dev) { PropertiesService.getScriptProperties().deleteProperty(devKey_(dev)); }
function cleanDevices_() {
  const pr = PropertiesService.getScriptProperties(), all = pr.getProperties(), now = Date.now();
  Object.keys(all).forEach(k => {
    if (k.indexOf('dev_') !== 0) return;
    try { if (JSON.parse(all[k]).x < now) pr.deleteProperty(k); } catch (e) { pr.deleteProperty(k); }
  });
}
/** Run เองได้ถ้าต้องการให้ทุกเครื่องต้องขอ OTP ใหม่ (เช่น ทำมือถือหาย) */
function forgetAllDevices() {
  const pr = PropertiesService.getScriptProperties();
  Object.keys(pr.getProperties()).forEach(k => { if (k.indexOf('dev_') === 0) pr.deleteProperty(k); });
}

function apiLogout(token, dev, forget) {
  if (token) CacheService.getScriptCache().remove('s_' + hash_(token));
  if (forget && dev) { const d = devGet_(dev); devDel_(dev); if (d) log_(d.e, 'device_forget'); }
  return { ok: true };
}

function apiRows(token) { auth_(token); return { ok: true, rows: getRows_(), version: VERSION }; }

function apiSave(token, p) {
  const email = auth_(token);
  const rows = saveProject_(p);
  log_(email, p && p.row ? 'edit' : 'add', p && p.name);
  return { ok: true, rows: rows, version: VERSION };
}

/** เก็บเข้าคลัง / นำออกจากคลัง (on = true/false) */
function apiArchive(token, row, origName, on) {
  const email = auth_(token);
  const rows = saveProject_({ row: row, origName: origName, name: origName, arch: on ? 'Y' : '' });
  log_(email, on ? 'archive' : 'unarchive', origName);
  return { ok: true, rows: rows, version: VERSION };
}

/**
 * เปลี่ยนชื่อหมวดทั้งหมวด: เขียนชื่อใหม่ลงคอลัมน์ Category ของทุกแถวที่ส่งมา
 * items = [{row, name}] (หน้าเว็บส่งทุกโปรเจกต์ในหมวดนั้น รวมที่อยู่ในคลัง)
 */
function apiRenameCat(token, items, newName) {
  const email = auth_(token);
  newName = String(newName || '').replace(/\s+/g, ' ').trim();
  if (!newName) throw new Error('กรุณาใส่ชื่อหมวด');
  if (newName.length > 60) throw new Error('ชื่อหมวดยาวเกิน 60 ตัวอักษร');
  if (!Array.isArray(items) || !items.length) throw new Error('หมวดนี้ไม่มีโปรเจกต์');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  let missed = [];
  try {
    const sh = getSheet_();
    const lastCol = Math.max(sh.getLastColumn(), 1);
    const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(x => String(x).trim().toLowerCase());
    const find = (...k) => head.findIndex(c => k.some(x => c.startsWith(x)));
    const iName = find('project', 'ชื่อ');
    if (iName < 0) throw new Error('ไม่พบคอลัมน์ Project ในแถวหัวตาราง');
    let iCat = find('category', 'หมวด');
    if (iCat < 0) {
      iCat = head.length;
      ensureCols_(sh, iCat + 1);
      sh.getRange(1, iCat + 1, sh.getMaxRows(), 1).clearDataValidations();
      sh.getRange(1, iCat + 1).setValue('Category');
    }
    const last = sh.getLastRow();
    if (last < 2) throw new Error('ไม่มีข้อมูลใน Sheet');
    // ถ้าคอลัมน์มี dropdown และไม่มีชื่อใหม่ในรายการ → ล้าง dropdown (คอลัมน์ Category เป็นของระบบ)
    const v = fitList_(sh.getRange(2, iCat + 1), newName);
    if (v === null) sh.getRange(2, iCat + 1, sh.getMaxRows() - 1, 1).clearDataValidations();
    const name = v || newName;

    const norm = s => String(s || '').replace(/\s+/g, ' ').trim();
    const names = sh.getRange(1, iName + 1, last, 1).getDisplayValues().map(r => norm(r[0]));
    const catRng = sh.getRange(2, iCat + 1, last - 1, 1);
    const cats = catRng.getValues();
    let n = 0;
    items.forEach(it => {
      const want = norm(it && it.name);
      let row = Number(it && it.row) || 0;
      if (!(row >= 2 && row <= last && names[row - 1] === want)) {
        const hits = names.map((x, i) => x === want ? i + 1 : 0).filter(r => r >= 2);
        row = hits.length === 1 ? hits[0] : 0;
      }
      if (!row) { missed.push(want); return; }
      cats[row - 2][0] = name; n++;
    });
    catRng.setValues(cats);
    SpreadsheetApp.flush();
    log_(email, 'rename_cat', name + ' (' + n + ' แถว)');
    return { ok: true, rows: getRows_(), n: n, missed: missed, name: name, version: VERSION };
  } finally {
    lock.releaseLock();
  }
}

function auth_(token) {
  const raw = token && CacheService.getScriptCache().get('s_' + hash_(token));
  if (!raw) throw new Error('AUTH');
  let s; try { s = JSON.parse(raw); } catch (e) { throw new Error('AUTH'); }
  if (!allowed_(s.e) || !PropertiesService.getScriptProperties().getProperty('dev_' + s.d)) throw new Error('AUTH');
  return s.e;
}
function allowed_(email) { return allowedEmails_().indexOf(norm_(email)) >= 0; }
function hash_(s) { return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)); }
function norm_(e) { return String(e || '').trim().toLowerCase(); }
function log_(email, action, detail) {
  try {
    const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName('Log');
    if (!sh) { sh = ss.insertSheet('Log', ss.getNumSheets()); sh.appendRow(['time', 'email', 'action', 'detail']); }
    sh.appendRow([new Date(), email, action, String(detail || '').slice(0, 200)]);
  } catch (e) {}
}

/* ====================== Sheet (ฟังก์ชันเดิม — เรียกผ่าน API ที่ตรวจสิทธิ์แล้วเท่านั้น) ====================== */
/** ส่งข้อมูลทั้งแท็บ (รวมแถวหัวตาราง) ให้หน้าเว็บ */
function getSheet_() {
  const ss = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(SHEET_NAME) || ss.getSheets()[0];
}

function getRows_() {
  return getSheet_().getDataRange().getDisplayValues();
}

/**
 * เพิ่ม (p.row = 0) หรือแก้ไข (p.row = เลขแถว) โปรเจกต์
 * เขียนเฉพาะคอลัมน์ที่รู้จัก — คอลัมน์อื่น/สูตรในแถวเดิมไม่ถูกแตะ
 */
function saveProject_(p) {
  if (!p || !String(p.name || '').trim()) throw new Error('ต้องมีชื่อโปรเจกต์');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sh = getSheet_();
    const lastCol = Math.max(sh.getLastColumn(), 1);
    const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0].map(x => String(x).trim().toLowerCase());
    const find = (...k) => head.findIndex(c => k.some(x => c.startsWith(x)));

    let iCat = find('category', 'หมวด');
    if (iCat < 0 && p.cat) {               // สร้างคอลัมน์ Category ครั้งแรกที่มีการเลือกหมวด
      iCat = head.length;
      ensureCols_(sh, iCat + 1);
      sh.getRange(1, iCat + 1, sh.getMaxRows(), 1).clearDataValidations();
      sh.getRange(1, iCat + 1).setValue('Category');
    }
    let iArc = find('archive', 'คลัง');
    if (iArc < 0 && p.arch) {               // สร้างคอลัมน์ Archive ครั้งแรกที่มีการเก็บเข้าคลัง
      iArc = Math.max(sh.getLastColumn(), head.length, iCat + 1);
      ensureCols_(sh, iArc + 1);
      sh.getRange(1, iArc + 1, sh.getMaxRows(), 1).clearDataValidations();
      sh.getRange(1, iArc + 1).setValue('Archive');
    }
    const map = {
      no: find('no', 'ลำดับ'), name: find('project', 'ชื่อ'), sheet: find('sheet'),
      pw: find('password', 'รหัส'), rm: find('remark', 'หมายเหตุ'),
      wa: find('webapp', 'web app'), type: find('type', 'ประเภท'), cat: iCat, arch: iArc
    };
    if (map.name < 0) throw new Error('ไม่พบคอลัมน์ Project ในแถวหัวตาราง');

    let row = Number(p.row) || 0;
    if (row) {
      // หาแถวจริงจากชื่อเดิม (กันแก้ผิดแถวถ้ามีการแทรก/ลบแถวใน Sheet)
      const norm = v => String(v || '').replace(/\s+/g, ' ').trim();
      const want = norm(p.origName);
      const last = sh.getLastRow();
      if (norm(row <= last ? sh.getRange(row, map.name + 1).getDisplayValue() : '') !== want) {
        const names = sh.getRange(1, map.name + 1, last, 1).getDisplayValues().map(r => norm(r[0]));
        const hits = names.map((n, i) => n === want ? i + 1 : 0).filter(Boolean);
        if (hits.length !== 1)
          throw new Error(hits.length ? 'พบชื่อนี้ซ้ำหลายแถว กรุณาแก้ใน Sheet โดยตรง'
                                      : 'ไม่พบแถวเดิมใน Sheet กรุณากด "โหลดข้อมูลใหม่" แล้วลองอีกครั้ง');
        row = hits[0];
      }
    } else {
      row = sh.getLastRow() + 1;
    }
    Object.keys(map).forEach(k => {
      const col = map[k];
      if (col < 0 || p[k] === undefined) return;
      const cell = sh.getRange(row, col + 1);
      if (k === 'no') cell.setNumberFormat('@'); // กัน 13.10 กลายเป็น 13.1
      let v = fitList_(cell, String(p[k] || ''));
      if (v === null && k === 'type') {        // ประเภทใหม่ (เช่น Website) ที่ยังไม่มีใน dropdown: เพิ่มเข้า dropdown ให้
        const dv = cell.getDataValidation(), cv = dv.getCriteriaValues();
        const rule = dv.copy().requireValueInList((cv[0] || []).concat([String(p[k])]), cv[1] !== false).build();
        sh.getRange(2, col + 1, sh.getMaxRows() - 1, 1).setDataValidation(rule);
        v = String(p[k]);
      }
      if (v === null && (k === 'cat' || k === 'arch')) {        // คอลัมน์ Category เป็นของระบบ: ล้าง dropdown ที่ติดมา
        sh.getRange(2, col + 1, sh.getMaxRows() - 1, 1).clearDataValidations();
        v = String(p[k] || '');
      }
      if (v === null) throw new Error('ค่า "' + p[k] + '" ไม่อยู่ใน dropdown ของคอลัมน์ "' +
        sh.getRange(1, col + 1).getDisplayValue() + '" (แถว ' + row + ')');
      cell.setValue(v);
    });
    SpreadsheetApp.flush();
    return getRows_();
  } finally {
    lock.releaseLock();
  }
}

/** เพิ่มคอลัมน์ท้ายแท็บถ้ายังมีไม่ถึง n คอลัมน์ (กัน error: range outside the dimensions) */
function ensureCols_(sh, n) {
  const max = sh.getMaxColumns();
  if (n > max) sh.insertColumnsAfter(max, n - max);
}

/** ถ้าเซลล์มี dropdown ให้จับคู่ค่าแบบไม่สนตัวพิมพ์เล็ก/ใหญ่ (เช่น AppSheet → Appsheet); ไม่เข้าเงื่อนไข = null */
function fitList_(cell, v) {
  if (v === '') return v;
  const dv = cell.getDataValidation();
  if (!dv || dv.getCriteriaType() !== SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) return v;
  const list = (dv.getCriteriaValues()[0] || []).map(String);
  const hit = list.find(x => x.trim().toLowerCase() === v.trim().toLowerCase());
  return hit === undefined ? null : hit;
}

/** Run ครั้งเดียวเพื่ออนุญาตสิทธิ์ส่งอีเมล (OTP) */
function authorize() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'PunProject: ทดสอบสิทธิ์ส่งอีเมล', 'ส่งอีเมลได้แล้ว');
}

