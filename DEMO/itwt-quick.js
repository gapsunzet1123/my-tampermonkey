// ==UserScript==
// @name         IT Work Time - Quick OT / ลา
// @namespace    itwt-quick
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/banggundo-pro-suite.js
// @downloadURL  ‪https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/banggundo-pro-suite.js
// @description  ปุ่มลัดลง OT (หลายวันพร้อมกัน) และลา ในหน้า IT Work Time
// @match        http://itworktime.dev.com/*
// @exclude      http://itworktime.dev.com/Auth/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';
    if (window.top !== window.self || document.getElementById('itwtq-btn')) return;

    // ---------------------------------------------------------------- config
    const LEAVE_TYPES = [
        { id: 1, name: 'ลาพักร้อน (Annual)' },
        { id: 3, name: 'ลากิจ (Business)' },
        { id: 2, name: 'ลาป่วย (Sick)' },
    ];
    // ตรงกับตัวเลือกบนหน้าเว็บ (ชั่วโมง | ช่วงเวลา)
    const SLOTS = [
        [2, '09:00', '11:00'], [4, '09:00', '13:00'], [6, '09:00', '16:00'],
        [2, '11:00', '13:00'], [4, '11:00', '16:00'], [6, '11:00', '18:00'],
        [2, '14:00', '16:00'], [4, '14:00', '18:00'], [2, '16:00', '18:00'],
    ];
    const OT_DEFAULT_START = '18:30';
    const OT_DURATIONS = [1, 1.5, 2, 2.5, 3, 4]; // ชั่วโมง นับจากเวลาเริ่ม
    const STORE = 'itwtq-settings';

    // ---------------------------------------------------------------- helpers
    const $ = (sel, root = document) => root.querySelector(sel);
    const pad = n => String(n).padStart(2, '0');
    const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
    const dow = d => ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][d.getDay()];
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
    const save = patch => localStorage.setItem(STORE, JSON.stringify(Object.assign(load(), patch)));

    function token() {
        return $('input[name="__RequestVerificationToken"]')?.value || '';
    }

    let employeeIdCache = null;
    async function getEmployeeId() {
        if (employeeIdCache) return employeeIdCache;
        let v = $('#employeeId')?.value;
        if (!v) {
            const html = await (await fetch('/OT', { credentials: 'include' })).text();
            v = new DOMParser().parseFromString(html, 'text/html').querySelector('#employeeId')?.value;
        }
        if (!v) throw new Error('หา EmployeeId ไม่เจอ (session หมดอายุ? ลอง refresh / login ใหม่)');
        return (employeeIdCache = Number(v));
    }

    let holidaysCache = null;
    async function getHolidays() {
        if (holidaysCache) return holidaysCache;
        const list = await (await fetch('/Master/GetHolidays', { credentials: 'include' })).json();
        holidaysCache = new Map();
        for (const h of list) {
            if (!h.isActive) continue;
            let [y, m, d] = h.holidayDate.slice(0, 10).split('-').map(Number);
            if (y > 2400) y -= 543; // พ.ศ. -> ค.ศ.
            holidaysCache.set(`${y}-${pad(m)}-${pad(d)}`, h.holidayName);
        }
        return holidaysCache;
    }

    async function postJson(url, payload) {
        const res = await fetch(url, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'RequestVerificationToken': token() },
            body: JSON.stringify(payload),
        });
        const text = await res.text();
        try { return JSON.parse(text); } catch { return { success: false, message: `HTTP ${res.status}: ${text.slice(0, 200)}` }; }
    }

    function otHours(start, end) {
        const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
        let diff = toMin(end) - toMin(start);
        if (diff <= 0) diff += 24 * 60; // ข้ามคืน
        return Math.round((diff / 60) * 2) / 2;
    }

    function addHours(t, h) {
        const [hh, mm] = t.split(':').map(Number);
        const m = (hh * 60 + mm + Math.round(h * 60)) % (24 * 60);
        return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
    }

    // ---------------------------------------------------------------- UI
    const css = `
    #itwtq-btn{position:fixed;right:20px;bottom:20px;z-index:2147483000;background:#2563eb;color:#fff;border:0;border-radius:999px;
      padding:12px 18px;font:600 14px/1 system-ui,'Segoe UI',Tahoma,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.25);cursor:pointer}
    #itwtq-btn:hover{background:#1d4ed8}
    #itwtq{position:fixed;right:20px;bottom:72px;z-index:2147483000;width:380px;max-height:calc(100vh - 100px);overflow:auto;
      background:#fff;color:#111827;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.3);font:14px/1.45 system-ui,'Segoe UI',Tahoma,sans-serif;display:none}
    #itwtq.open{display:block}
    #itwtq *{box-sizing:border-box}
    #itwtq .hd{display:flex;border-bottom:1px solid #e5e7eb}
    #itwtq .tab{flex:1;padding:12px;border:0;background:none;font:inherit;font-weight:600;color:#6b7280;cursor:pointer;border-bottom:2px solid transparent}
    #itwtq .tab.on{color:#2563eb;border-bottom-color:#2563eb}
    #itwtq .bd{padding:14px 16px 16px}
    #itwtq .pane{display:none}#itwtq .pane.on{display:block}
    #itwtq label{display:block;font-size:12px;font-weight:600;color:#374151;margin:10px 0 4px}
    #itwtq input,#itwtq select,#itwtq textarea{width:100%;padding:7px 9px;border:1px solid #d1d5db;border-radius:8px;font:inherit;color:#111827;background:#fff}
    #itwtq textarea{min-height:56px;resize:vertical}
    #itwtq .row{display:flex;gap:8px}#itwtq .row>*{flex:1}
    #itwtq .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
    #itwtq .chip{border:1px solid #d1d5db;background:#f9fafb;border-radius:999px;padding:3px 10px;font-size:12px;cursor:pointer}
    #itwtq .chip:hover{background:#eef2ff;border-color:#a5b4fc}
    #itwtq .chip .x{margin-left:6px;color:#9ca3af}
    #itwtq .seg{display:flex;border:1px solid #d1d5db;border-radius:8px;overflow:hidden}
    #itwtq .seg button{flex:1;border:0;background:#fff;padding:7px;font:inherit;cursor:pointer}
    #itwtq .seg button.on{background:#2563eb;color:#fff}
    #itwtq .info{margin-top:10px;padding:8px 10px;background:#f3f4f6;border-radius:8px;font-size:13px}
    #itwtq .go{margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:#2563eb;color:#fff;font:inherit;font-weight:600;cursor:pointer}
    #itwtq .go.confirm{background:#dc2626}
    #itwtq .go:disabled{opacity:.5;cursor:default}
    #itwtq .log{margin-top:10px;font-size:12px;white-space:pre-wrap}
    #itwtq .ok{color:#15803d}#itwtq .err{color:#b91c1c}#itwtq .muted{color:#6b7280}
    #itwtq table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
    #itwtq td,#itwtq th{padding:3px 4px;border-bottom:1px solid #eee;text-align:left}
    `;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

    const btn = document.createElement('button');
    btn.id = 'itwtq-btn'; btn.type = 'button'; btn.textContent = '⚡ OT / ลา';
    document.body.appendChild(btn);

    const today = ymd(new Date());
    const slotOpts = SLOTS.map(([h, a, b], i) => `<option value="${i}">${a} - ${b} (${h} ชม.)</option>`).join('');
    const typeOpts = LEAVE_TYPES.map(t => `<option value="${t.id}">${t.name}</option>`).join('');

    const panel = document.createElement('div');
    panel.id = 'itwtq';
    panel.innerHTML = `
      <div class="hd">
        <button type="button" class="tab on" data-t="ot">ลง OT</button>
        <button type="button" class="tab" data-t="lv">ลา</button>
        <button type="button" class="tab" data-t="bal">ยอดคงเหลือ</button>
      </div>
      <div class="bd">
        <div class="pane on" data-p="ot">
          <label>วันที่ (เพิ่มได้หลายวัน)</label>
          <div class="row"><input type="date" id="itwtq-otd" value="${today}"><button type="button" class="chip" id="itwtq-otadd" style="flex:0 0 auto">+ เพิ่มวัน</button></div>
          <div class="chips" id="itwtq-otdates"></div>
          <div class="row">
            <div><label>เริ่ม</label><input type="time" id="itwtq-ots" value="${OT_DEFAULT_START}"></div>
            <div><label>สิ้นสุด</label><input type="time" id="itwtq-ote" value="${addHours(OT_DEFAULT_START, 2)}"></div>
          </div>
          <div class="chips">${OT_DURATIONS.map(h => `<span class="chip" data-h="${h}">${h} ชม.</span>`).join('')}</div>
          <label>เหตุผล</label>
          <textarea id="itwtq-otr" placeholder="เช่น Deploy UAT"></textarea>
          <div class="info" id="itwtq-otinfo"></div>
          <button type="button" class="go" id="itwtq-otgo">ส่ง OT</button>
          <div class="log" id="itwtq-otlog"></div>
        </div>

        <div class="pane" data-p="lv">
          <label>ประเภทการลา</label>
          <select id="itwtq-lvt">${typeOpts}</select>
          <label>รูปแบบ</label>
          <div class="seg"><button type="button" class="on" data-m="F">เต็มวัน</button><button type="button" data-m="H">รายชั่วโมง</button></div>
          <div class="row">
            <div><label id="itwtq-lvfl">ตั้งแต่วันที่</label><input type="date" id="itwtq-lvf" value="${today}"></div>
            <div id="itwtq-lvtowrap"><label>ถึงวันที่</label><input type="date" id="itwtq-lvto" value="${today}"></div>
          </div>
          <div id="itwtq-slotwrap" style="display:none"><label>ช่วงเวลา</label><select id="itwtq-slot">${slotOpts}</select></div>
          <label>เหตุผล</label>
          <textarea id="itwtq-lvr"></textarea>
          <div class="info" id="itwtq-lvinfo"></div>
          <button type="button" class="go" id="itwtq-lvgo">ส่งใบลา</button>
          <div class="log" id="itwtq-lvlog"></div>
        </div>

        <div class="pane" data-p="bal"><div id="itwtq-bal" class="muted">กำลังโหลด...</div></div>
      </div>`;
    document.body.appendChild(panel);

    btn.addEventListener('click', () => panel.classList.toggle('open'));

    panel.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
        panel.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
        panel.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.dataset.p === t.dataset.t));
        if (t.dataset.t === 'bal') loadBalance();
        if (t.dataset.t === 'lv') updateLeaveInfo();
    }));

    // two-step confirm on a button: first click arms, second click runs
    function armable(button, label, run) {
        let armed = false, timer;
        const reset = () => { armed = false; button.classList.remove('confirm'); button.textContent = label; };
        button.addEventListener('click', async () => {
            if (!armed) {
                const ok = await run(false);
                if (!ok) return;
                armed = true; button.classList.add('confirm'); button.textContent = 'กดอีกครั้งเพื่อยืนยันส่ง';
                clearTimeout(timer); timer = setTimeout(reset, 6000);
                return;
            }
            clearTimeout(timer); reset();
            button.disabled = true;
            try { await run(true); } finally { button.disabled = false; }
        });
    }

    // ---------------------------------------------------------------- OT
    const s = load();
    const otDates = new Set();
    if (s.otStart) $('#itwtq-ots').value = s.otStart;
    if (s.otEnd) $('#itwtq-ote').value = s.otEnd;
    if (s.otReason) $('#itwtq-otr').value = s.otReason;

    function renderOtDates() {
        const box = $('#itwtq-otdates');
        const list = [...otDates].sort();
        box.innerHTML = list.map(d => `<span class="chip" data-d="${d}">${dow(parseYmd(d))} ${d}<span class="x">✕</span></span>`).join('');
        box.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => { otDates.delete(c.dataset.d); renderOtDates(); }));
        updateOtInfo();
    }
    function currentOtDates() {
        if (otDates.size) return [...otDates].sort();
        const d = $('#itwtq-otd').value;
        return d ? [d] : [];
    }
    function updateOtInfo() {
        const a = $('#itwtq-ots').value, b = $('#itwtq-ote').value, dates = currentOtDates();
        const h = a && b ? otHours(a, b) : 0;
        const warn = [];
        if (dates.some(d => d < ymd(new Date()))) warn.push('มีวันที่ย้อนหลัง (หน้าเว็บปกติไม่ให้เลือก)');
        const weekday = dates.some(d => { const w = parseYmd(d).getDay(); return w !== 0 && w !== 6 && !holidaysCache?.has(d); });
        if (weekday && a >= '09:00' && a < '18:30') warn.push('วันทำงาน หน้าเว็บกำหนดให้เริ่ม OT ตั้งแต่ 18:30');
        $('#itwtq-otinfo').innerHTML = `${dates.length} วัน × ${h} ชม. = <b>${dates.length * h} ชม.</b>` +
            (b <= a && a && b ? ' <span class="muted">(ข้ามคืน)</span>' : '') +
            warn.map(w => `<div class="err">⚠ ${w}</div>`).join('');
    }
    getHolidays().then(updateOtInfo).catch(() => {});
    $('#itwtq-otadd').addEventListener('click', () => { const d = $('#itwtq-otd').value; if (d) { otDates.add(d); renderOtDates(); } });
    ['#itwtq-ots', '#itwtq-ote', '#itwtq-otd'].forEach(id => $(id).addEventListener('input', updateOtInfo));
    panel.querySelectorAll('[data-h]').forEach(c => c.addEventListener('click', () => {
        $('#itwtq-ote').value = addHours($('#itwtq-ots').value || OT_DEFAULT_START, Number(c.dataset.h)); updateOtInfo();
    }));
    updateOtInfo();

    armable($('#itwtq-otgo'), 'ส่ง OT', async (go) => {
        const log = $('#itwtq-otlog');
        const start = $('#itwtq-ots').value, end = $('#itwtq-ote').value, reason = $('#itwtq-otr').value.trim();
        const dates = currentOtDates();
        if (!dates.length || !start || !end) { log.innerHTML = '<span class="err">กรอกวันที่และเวลาให้ครบ</span>'; return false; }
        if (!reason) { log.innerHTML = '<span class="err">กรุณาใส่เหตุผล</span>'; return false; }
        const hours = otHours(start, end);
        if (!go) { log.innerHTML = `<span class="muted">จะส่ง OT ${start}-${end} (${hours} ชม.) วันที่:\n${dates.join('\n')}</span>`; return true; }

        save({ otStart: start, otEnd: end, otReason: reason });
        log.textContent = '';
        let empId;
        try { empId = await getEmployeeId(); } catch (e) { log.innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
        let okCount = 0;
        for (const d of dates) {
            const payload = { EmployeeId: empId, OtDate: d, StartTime: start, EndTime: end, OTHours: hours, Reason: reason };
            try {
                const r = await postJson('/OT/Submit', payload);
                if (r.success) okCount++;
                log.innerHTML += `<div class="${r.success ? 'ok' : 'err'}">${r.success ? '✔' : '✘'} ${d} — ${esc(r.message)}</div>`;
            } catch (e) {
                log.innerHTML += `<div class="err">✘ ${d} — ${esc(e.message)}</div>`;
            }
        }
        if (okCount) { otDates.clear(); renderOtDates(); }
    });

    // ---------------------------------------------------------------- Leave
    let leaveMode = 'F';
    if (s.leaveType) $('#itwtq-lvt').value = s.leaveType;
    panel.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
        leaveMode = b.dataset.m;
        panel.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
        $('#itwtq-lvtowrap').style.display = leaveMode === 'F' ? '' : 'none';
        $('#itwtq-slotwrap').style.display = leaveMode === 'H' ? '' : 'none';
        $('#itwtq-lvfl').textContent = leaveMode === 'F' ? 'ตั้งแต่วันที่' : 'วันที่';
        updateLeaveInfo();
    }));
    $('#itwtq-lvf').addEventListener('change', () => {
        if ($('#itwtq-lvto').value < $('#itwtq-lvf').value) $('#itwtq-lvto').value = $('#itwtq-lvf').value;
        updateLeaveInfo();
    });
    ['#itwtq-lvto', '#itwtq-slot'].forEach(id => $(id).addEventListener('change', updateLeaveInfo));

    async function countWorkDays(from, to) {
        const hol = await getHolidays();
        let n = 0; const skipped = [];
        for (let d = parseYmd(from); d <= parseYmd(to); d.setDate(d.getDate() + 1)) {
            const k = ymd(d), wd = d.getDay();
            if (wd === 0 || wd === 6) continue;
            if (hol.has(k)) { skipped.push(`${k} ${hol.get(k)}`); continue; }
            n++;
        }
        return { n, skipped };
    }

    async function buildLeave() {
        const typeId = Number($('#itwtq-lvt').value), from = $('#itwtq-lvf').value, reason = $('#itwtq-lvr').value.trim();
        if (!from) throw new Error('เลือกวันที่ก่อน');
        if (leaveMode === 'H') {
            const [h, a, b] = SLOTS[Number($('#itwtq-slot').value)];
            // หน้าเว็บส่งเวลาแบบ wall-clock ต่อท้ายด้วย Z — ทำตามเว็บ
            return {
                summary: `${from} ${a}-${b} (${h} ชม.)`,
                payload: { LeaveTypeId: typeId, LeavePeriod: 'H', startDateTime: `${from}T${a}:00.000Z`, EndDateTime: `${from}T${b}:00.000Z`, LeaveHours: String(h), Reason: reason },
            };
        }
        const to = $('#itwtq-lvto').value || from;
        if (to < from) throw new Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่ม');
        const { n, skipped } = await countWorkDays(from, to);
        if (!n) throw new Error('ช่วงที่เลือกไม่มีวันทำงาน (เสาร์-อาทิตย์/วันหยุด)');
        return {
            summary: `${from} ถึง ${to} = ${n} วันทำงาน` + (skipped.length ? `\nข้ามวันหยุด: ${skipped.join(', ')}` : ''),
            payload: { LeaveTypeId: typeId, LeavePeriod: 'F', startDateTime: `${from}T00:00:00.000Z`, EndDateTime: `${to}T00:00:00.000Z`, LeaveHours: n * 8, Reason: reason },
        };
    }

    async function updateLeaveInfo() {
        const info = $('#itwtq-lvinfo');
        try { info.innerHTML = esc((await buildLeave()).summary).replace(/\n/g, '<br>'); }
        catch (e) { info.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    }

    armable($('#itwtq-lvgo'), 'ส่งใบลา', async (go) => {
        const log = $('#itwtq-lvlog');
        let b;
        try { b = await buildLeave(); } catch (e) { log.innerHTML = `<span class="err">${esc(e.message)}</span>`; return false; }
        if (!b.payload.Reason) { log.innerHTML = '<span class="err">กรุณาใส่เหตุผล</span>'; return false; }
        const typeName = $('#itwtq-lvt').selectedOptions[0].text;
        if (!go) { log.innerHTML = `<span class="muted">จะส่ง ${esc(typeName)}: ${esc(b.summary)}</span>`; return true; }
        save({ leaveType: String(b.payload.LeaveTypeId) });
        try {
            const r = await postJson('/Leave/Submit', b.payload);
            log.innerHTML = `<span class="${r.success ? 'ok' : 'err'}">${r.success ? '✔' : '✘'} ${esc(r.message)}</span>`;
        } catch (e) { log.innerHTML = `<span class="err">✘ ${esc(e.message)}</span>`; }
    });

    // ---------------------------------------------------------------- Balance
    async function loadBalance() {
        const box = $('#itwtq-bal');
        box.innerHTML = '<span class="muted">กำลังโหลด...</span>';
        try {
            const id = await getEmployeeId();
            let data = await (await fetch(`/Leave/GetLeaveBalancesRaw/${id}`, { credentials: 'include', headers: { Accept: 'application/json' } })).json();
            if (Array.isArray(data) && data[0]?.data) data = data[0].data; else if (data?.data) data = data.data;
            if (!Array.isArray(data) || !data.length) { box.textContent = 'ไม่มีข้อมูล'; return; }
            const cols = Object.keys(data[0]).filter(k => !/id$/i.test(k) || k === 'leaveTypeId').slice(0, 6);
            box.innerHTML = `<table><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>` +
                data.map(r => `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('') + '</table>';
        } catch (e) { box.innerHTML = `<span class="err">${esc(e.message)}</span>`; }
    }
})();
