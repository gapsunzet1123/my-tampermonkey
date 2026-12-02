// ==UserScript==
// @name         UGU-AT Attendance Excel Importer & Exporter (Cloverpro & Techsoft)
// @namespace    https://ugu-at-uatesb.pages.dev/
// @version      1.2.0
// @updateURL    https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/Attendance.js
// @downloadURL  ‪https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/Attendance.js
// @description  Import & Export styled Excel (.xlsx/.xls/.csv) attendance files (Cloverpro & Techsoft) for UGU-AT Attendance — works for all users regardless of native export permission.
// @author       Antigravity
// @match        https://ugu-at-uatesb.pages.dev/*
// @require      https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js
// @require      https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const SCRIPT_ID = 'ugu-att-excel-importer';
  const BTN_ID = 'ugu-att-import-btn';
  const EXPORT_BTN_ID = 'ugu-att-export-btn';
  const MODAL_ID = 'ugu-att-import-modal';
  const EXPORT_MODAL_ID = 'ugu-att-export-modal';
  const STYLE_ID = 'ugu-att-import-style';
  const FILE_INPUT_ID = 'ugu-att-import-file';

  const THAI_MONTHS = {
    'มกราคม': 1, 'ม.ค.': 1, 'january': 1, 'jan': 1,
    'กุมภาพันธ์': 2, 'ก.พ.': 2, 'february': 2, 'feb': 2,
    'มีนาคม': 3, 'มี.ค.': 3, 'march': 3, 'mar': 3,
    'เมษายน': 4, 'เม.ย.': 4, 'april': 4, 'apr': 4,
    'พฤษภาคม': 5, 'พ.ค.': 5, 'may': 5,
    'มิถุนายน': 6, 'มิ.ย.': 6, 'june': 6, 'jun': 6,
    'กรกฎาคม': 7, 'ก.ค.': 7, 'july': 7, 'jul': 7,
    'สิงหาคม': 8, 'ส.ค.': 8, 'august': 8, 'aug': 8,
    'กันยายน': 9, 'ก.ย.': 9, 'september': 9, 'sep': 9, 'sept': 9,
    'ตุลาคม': 10, 'ต.ค.': 10, 'october': 10, 'oct': 10,
    'พฤศจิกายน': 11, 'พ.ย.': 11, 'november': 11, 'nov': 11,
    'ธันวาคม': 12, 'ธ.ค.': 12, 'december': 12, 'dec': 12,
  };

  const VALID_LEAVE_TYPES = [
    '',
    'On plan Leave',
    'Unplan Leave',
    'Sick Leave',
    'Persional Leave',
    'Other Leave',
    'Absence',
  ];

  // =========================================================================
  // 1. Parsing & Normalization Helpers (exported on window for testing if needed)
  // =========================================================================

  function pad2(n) {
    return String(Math.floor(Math.abs(Number(n) || 0))).padStart(2, '0');
  }

  function cleanStr(val) {
    if (val === null || val === undefined) return '';
    return String(val).replace(/\r\n/g, '\n').trim();
  }

  function applyDashOption(val, stripSingleDash) {
    const s = cleanStr(val);
    if (!s) return '';
    if (stripSingleDash && (s === '-' || s === '—' || s === '–')) return '';
    return s;
  }

  function normalizeName(s) {
    return cleanStr(s).toLowerCase().replace(/\s+/g, ' ');
  }

  function normalizeCode(s) {
    return cleanStr(s).toUpperCase().replace(/\s+/g, '');
  }

  function parseNumber(val) {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;
    const s = cleanStr(val).replace(/,/g, '');
    if (!s || s === '-' || s === '—') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  function formatHours(num) {
    if (num === null || num === undefined || !Number.isFinite(num)) return '';
    const rounded = Math.round(num * 1000000) / 1000000;
    return String(rounded);
  }

  /**
   * Parse Excel date serial or string (YYYY-MM-DD, DD/MM/YYYY, YYYY/MM/DD, BE/CE) -> 'YYYY-MM-DD'
   */
  function parseExcelDate(val) {
    if (val === null || val === undefined || val === '') return '';

    if (typeof val === 'number' && Number.isFinite(val)) {
      // Excel serial dates typically > 20000 (1954+) and < 100000 (2173)
      if (val >= 20000 && val < 100000) {
        const ms = Date.UTC(1899, 11, 30) + Math.floor(val) * 86400000;
        const d = new Date(ms);
        if (!Number.isNaN(d.getTime())) {
          return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
        }
      }
      return '';
    }

    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return `${val.getFullYear()}-${pad2(val.getMonth() + 1)}-${pad2(val.getDate())}`;
    }

    const s = cleanStr(val);
    if (!s || s === '-' || s === '—') return '';

    // YYYY-MM-DD or YYYY/MM/DD
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
    if (m) {
      let y = Number(m[1]);
      if (y > 2400) y -= 543;
      const mo = Number(m[2]);
      const da = Number(m[3]);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        return `${y}-${pad2(mo)}-${pad2(da)}`;
      }
    }

    // DD/MM/YYYY or DD-MM-YYYY
    m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s.*)?$/);
    if (m) {
      const da = Number(m[1]);
      const mo = Number(m[2]);
      let y = Number(m[3]);
      if (y < 100) y += 2000;
      if (y > 2400) y -= 543;
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
        return `${y}-${pad2(mo)}-${pad2(da)}`;
      }
    }

    return '';
  }

  /**
   * Parse Excel time (day fraction 0..1, 'HH:mm:ss', 'HH:mm', 'HH.mm') -> 'HH:mm'
   */
  function parseExcelTime(val) {
    if (val === null || val === undefined || val === '') return '';

    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val < 0) return '';
      // Excel time fraction (e.g. 0.333333 -> 08:00, or datetime serial with fractional part)
      let frac = val;
      if (frac >= 1) {
        // Only treat fractional part if it's clearly an Excel datetime serial (> 20000)
        if (frac >= 20000) {
          frac = frac - Math.floor(frac);
        } else {
          return '';
        }
      }
      const totalMinutes = Math.round(frac * 1440);
      if (totalMinutes < 0 || totalMinutes >= 1440) {
        return totalMinutes === 1440 ? '00:00' : '';
      }
      const hh = Math.floor(totalMinutes / 60);
      const mm = totalMinutes % 60;
      return `${pad2(hh)}:${pad2(mm)}`;
    }

    const s = cleanStr(val);
    if (!s || s === '-' || s === '—') return '';

    // HH:mm:ss, HH:mm, HH.mm, H:mm, H.mm
    const m = s.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?$/);
    if (m) {
      const hh = Number(m[1]);
      const mm = Number(m[2]);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        return `${pad2(hh)}:${pad2(mm)}`;
      }
    }
    return '';
  }

  /**
   * Parse Thai/English month + year label (e.g. 'พฤศจิกายน 2569', 'November 26') -> 'YYYY-MM'
   */
  function parseMonthLabel(text) {
    const s = cleanStr(text);
    if (!s) return '';

    const iso = s.match(/(20\d{2})[-/](\d{1,2})/);
    if (iso) {
      const mo = Number(iso[2]);
      if (mo >= 1 && mo <= 12) return `${iso[1]}-${pad2(mo)}`;
    }

    const lower = s.toLowerCase();
    let foundMonth = 0;
    for (const [key, num] of Object.entries(THAI_MONTHS)) {
      if (lower.includes(key)) {
        foundMonth = num;
        break;
      }
    }
    if (!foundMonth) return '';

    const yearMatch = s.match(/(\d{4})/) || s.match(/\b(\d{2})\b/);
    if (!yearMatch) return '';
    let y = Number(yearMatch[1]);
    if (y < 100) y += 2000;
    if (y > 2400) y -= 543;
    if (y >= 2000 && y <= 2100) {
      return `${y}-${pad2(foundMonth)}`;
    }
    return '';
  }

  function normalizeLeaveType(raw) {
    const s = cleanStr(raw);
    if (!s || s === '-' || s === '—') return '';
    const lower = s.toLowerCase().replace(/\s+/g, ' ');

    if (lower.includes('on plan') || lower.includes('onplan') || lower.includes('พักร้อน') || lower.includes('annual')) {
      return 'On plan Leave';
    }
    if (lower.includes('unplan') || lower.includes('ไม่วางแผน') || lower.includes('ฉุกเฉิน')) {
      return 'Unplan Leave';
    }
    if (lower.includes('sick') || lower.includes('ป่วย')) {
      return 'Sick Leave';
    }
    if (lower.includes('persional') || lower.includes('personal') || lower.includes('ลากิจ') || lower.includes('errand')) {
      return 'Persional Leave';
    }
    if (lower.includes('absence') || lower.includes('ขาดงาน')) {
      return 'Absence';
    }
    if (lower.includes('other') || lower.includes('อื่นๆ') || lower.includes('อื่น ๆ')) {
      return 'Other Leave';
    }

    // Exact check
    const exact = VALID_LEAVE_TYPES.find((v) => v.toLowerCase() === lower);
    return exact || '';
  }

  function normalizeWorkLocation(raw) {
    const s = cleanStr(raw).toLowerCase();
    if (!s || s === '-' || s === '—') return '';
    if (s === 'office' || s.includes('office') || s.includes('ออฟฟิศ') || s.includes('สำนักงาน')) return 'office';
    if (s === 'wfh' || s.includes('wfh') || s.includes('work from home') || s.includes('บ้าน')) return 'wfh';
    return '';
  }

  /**
   * Parse Cloverpro column H (leaveTime) which exporter formats as:
   *   "4 ชม. · เช้า" or "8 ชม." or plain "ครึ่งวัน" / "09:00-13:00"
   */
  function parseCloverproLeaveTimeCell(raw) {
    const s = cleanStr(raw);
    if (!s || s === '-' || s === '—') return { leaveHours: null, leaveTime: '' };
    const m = s.match(/^(\d+(?:\.\d+)?)\s*ชม\.?(?:\s*[·•|-]\s*(.*))?$/);
    if (m) {
      return {
        leaveHours: parseNumber(m[1]),
        leaveTime: cleanStr(m[2] || ''),
      };
    }
    return { leaveHours: null, leaveTime: s };
  }

  /**
   * Parse Techsoft column H (leaveRemark) which exporter formats as:
   *   "<LeaveLabel> (<hours> ชม.)[ เช้า| บ่าย| <leaveTime>]\n[วันลายืนยันจากเมนูจองลา]\n<remark>"
   */
  function parseTechsoftRemarkCell(raw) {
    const s = cleanStr(raw);
    if (!s) return { leaveType: '', leaveHours: null, leaveTime: '', remark: '' };

    const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
    let leaveType = '';
    let leaveHours = null;
    let leaveTime = '';
    const remarkLines = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line === 'วันลายืนยันจากเมนูจองลา' || line === 'Sync วันลา') continue;

      if (!leaveType) {
        const m = line.match(/^(.+?)\s*\(\s*(\d+(?:\.\d+)?)\s*ชม\.?\s*\)(?:\s+(.*))?$/);
        if (m) {
          const detected = normalizeLeaveType(m[1]);
          if (detected) {
            leaveType = detected;
            leaveHours = parseNumber(m[2]);
            leaveTime = cleanStr(m[3] || '');
            continue;
          }
        }
      }
      remarkLines.push(line);
    }

    return {
      leaveType,
      leaveHours,
      leaveTime,
      remark: remarkLines.join('\n'),
    };
  }

  function stripNextDayMarker(text) {
    const s = cleanStr(text);
    if (!s) return { text: '', nextDay: false };
    const hasMarker = /OT\s*ข้ามวัน/i.test(s);
    if (!hasMarker) return { text: s, nextDay: false };
    const cleaned = s
      .split('\n')
      .map((l) => l.replace(/OT\s*ข้ามวัน/gi, '').trim())
      .filter(Boolean)
      .join('\n');
    return { text: cleaned, nextDay: true };
  }

  function timeToMinutes(hhmm) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  }

  function isWeekendDate(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const [y, m, d] = dateStr.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return dow === 0 || dow === 6;
  }

  // =========================================================================
  // 2. Workbook Parsers (Work Location, Summary, Cloverpro, Techsoft, CSV)
  // =========================================================================

  function getXLSX() {
    if (typeof XLSX !== 'undefined') return XLSX;
    if (typeof window !== 'undefined' && window.XLSX) return window.XLSX;
    return null;
  }

  function sheetToRows(sheet) {
    const xlsx = getXLSX();
    return xlsx.utils.sheet_to_json(sheet, {
      header: 1,
      raw: true,
      defval: '',
      blankrows: true,
    });
  }

  function parseWorkLocationRows(rows) {
    const byEmp = {}; // empCode -> { date -> { workLocation, remark } }
    const byDate = {}; // date -> { workLocation, remark }
    const empCodes = new Set();

    let headerIdx = -1;
    let colDate = 0, colCode = 1, colLoc = 2, colRemark = 3;

    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] || [];
      const joined = row.map((c) => cleanStr(c).toLowerCase());
      const dIdx = joined.findIndex((c) => c === 'date');
      const lIdx = joined.findIndex((c) => c.includes('work location') || c === 'worklocation');
      if (dIdx >= 0 && lIdx >= 0) {
        headerIdx = r;
        colDate = dIdx;
        colLoc = lIdx;
        const cIdx = joined.findIndex((c) => c.includes('employee'));
        if (cIdx >= 0) colCode = cIdx;
        const rIdx = joined.findIndex((c) => c.includes('remark'));
        if (rIdx >= 0) colRemark = rIdx;
        break;
      }
    }

    if (headerIdx < 0) return { byEmp, byDate, count: 0, empCodes: [] };

    let count = 0;
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const date = parseExcelDate(row[colDate]);
      if (!date) continue;
      const code = normalizeCode(row[colCode]);
      const loc = normalizeWorkLocation(row[colLoc]);
      const remark = cleanStr(row[colRemark]);
      if (code) empCodes.add(code);
      if (loc) count++;
      if (code) {
        if (!byEmp[code]) byEmp[code] = {};
        byEmp[code][date] = { workLocation: loc, remark };
      }
      if (!byDate[date] || loc) {
        byDate[date] = { workLocation: loc, remark };
      }
    }

    return { byEmp, byDate, count, empCodes: Array.from(empCodes) };
  }

  function parseCloverproSummaryRows(rows) {
    const map = {}; // normalizedName -> summary object
    const list = [];

    // Find row starting with "No." or "1" after header
    let startRow = 3;
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const row = rows[r] || [];
      const c0 = cleanStr(row[0]).toLowerCase();
      const c2 = cleanStr(row[2]).toLowerCase();
      if (c0 === 'no.' && c2 === 'name') {
        startRow = r + 2; // Skip sub-header row (1.5, 1, 3, ...)
        break;
      }
    }

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r] || [];
      const idx = parseNumber(row[0]);
      const fullName = cleanStr(row[2]) || cleanStr(row[24]);
      if (!fullName) continue;
      if (idx === null && /back to|swipecard|work day/i.test(cleanStr(row[0]))) break;

      const entry = {
        team: cleanStr(row[1]),
        fullName,
        ot15: parseNumber(row[5]) || 0,
        ot1: parseNumber(row[6]) || 0,
        ot3: parseNumber(row[7]) || 0,
        late1: parseNumber(row[9]),
        late2: parseNumber(row[10]),
        late3: parseNumber(row[11]),
        forgotScan: parseNumber(row[12]),
      };
      map[normalizeName(fullName)] = entry;
      list.push(entry);
    }

    return { map, list };
  }

  function parseCloverproEmployeeRows(rows, sheetName, summaryData, workLocationData) {
    let swipeCard = '';
    let fullName = '';
    let dataStartRow = -1;

    // Scan top rows for SwipeCard & header
    for (let r = 0; r < Math.min(rows.length, 20); r++) {
      const row = rows[r] || [];
      const c0 = cleanStr(row[0]).toLowerCase();
      const c1 = cleanStr(row[1]).toLowerCase();
      const c2 = cleanStr(row[2]).toLowerCase();

      if (c0 === 'swipecard' || c0 === 'swipe card') {
        swipeCard = cleanStr(row[1]);
        fullName = cleanStr(row[2]) || fullName;
      }

      // Main header row: Work Day | Date | Day | In | Out
      if ((c0.includes('work day') || c1 === 'date') && c2 === 'day') {
        // Sub-header row ("Remark | Type | Time ...") is usually r + 1
        const nextRow = rows[r + 1] || [];
        const nextC5 = cleanStr(nextRow[5]).toLowerCase();
        dataStartRow = nextC5.includes('remark') ? r + 2 : r + 1;
        break;
      }
    }

    if (dataStartRow < 0) return null;

    const daysByDate = {};
    let detectedMonth = '';

    for (let r = dataStartRow; r < rows.length; r++) {
      const row = rows[r] || [];
      const c0 = cleanStr(row[0]).toLowerCase();
      if (c0.startsWith('total') || c0 === 'date' && cleanStr(row[1]).toLowerCase().includes('employee')) {
        break;
      }

      const date = parseExcelDate(row[1]);
      if (!date) continue;
      if (!detectedMonth) detectedMonth = date.slice(0, 7);

      const workDayRaw = cleanStr(row[0]);
      const workDay = workDayRaw !== '' && workDayRaw !== '-' && workDayRaw !== '—' && workDayRaw !== '0';

      const from = parseExcelTime(row[3]);
      const to = parseExcelTime(row[4]);

      const remarkParsed = stripNextDayMarker(row[5]);
      let remark = remarkParsed.text;
      let otNextDay = remarkParsed.nextDay;

      let leaveType = normalizeLeaveType(row[6]);
      const leaveTimeParsed = parseCloverproLeaveTimeCell(row[7]);
      let leaveTime = leaveTimeParsed.leaveTime;
      let leaveHours = leaveTimeParsed.leaveHours;

      // Fallback / exact leave hours from columns U..X (fractions of 8h day)
      const colU = parseNumber(row[20]); // On plan
      const colV = parseNumber(row[21]); // Unplan
      const colW = parseNumber(row[22]); // Sick
      const colX = parseNumber(row[23]); // Personal
      const leaveCols = [
        { type: 'On plan Leave', frac: colU },
        { type: 'Unplan Leave', frac: colV },
        { type: 'Sick Leave', frac: colW },
        { type: 'Persional Leave', frac: colX },
      ].filter((item) => item.frac !== null && item.frac > 0);

      if (leaveCols.length > 0) {
        if (!leaveType) leaveType = leaveCols[0].type;
        if (leaveHours === null || leaveHours <= 0) {
          const matched = leaveCols.find((item) => item.type === leaveType) || leaveCols[0];
          leaveHours = Math.round(matched.frac * 8 * 1000) / 1000;
        }
      }

      const hours = parseNumber(row[8]);
      const project = cleanStr(row[9]);
      const activity = cleanStr(row[10]);

      const otEstimateFrom = parseExcelTime(row[11]);
      const otEstimateTo = parseExcelTime(row[12]);
      const otVerifyBy = cleanStr(row[13]);
      const otVerifyDate = parseExcelDate(row[14]);
      const otActualFrom = parseExcelTime(row[15]);
      const otActualTo = parseExcelTime(row[16]);
      const otApproveBy = cleanStr(row[17]);
      const otApproveDate = parseExcelDate(row[18]);
      const otHours = parseNumber(row[19]);

      // Infer nextDay if actualTo <= actualFrom and both present
      if (!otNextDay && otActualFrom && otActualTo) {
        const mFrom = timeToMinutes(otActualFrom);
        const mTo = timeToMinutes(otActualTo);
        if (mFrom !== null && mTo !== null && mTo <= mFrom) {
          otNextDay = true;
        }
      }

      daysByDate[date] = {
        date,
        workDay,
        from,
        to,
        hours,
        remark,
        project,
        activity,
        leaveType,
        leaveTime,
        leaveHours,
        workLocation: '',
        ot: {
          estimateFrom: otEstimateFrom,
          estimateTo: otEstimateTo,
          verifyBy: otVerifyBy,
          verifyDate: otVerifyDate,
          actualFrom: otActualFrom,
          actualTo: otActualTo,
          approveBy: otApproveBy,
          approveDate: otApproveDate,
          hours: otHours,
          nextDay: otNextDay,
          project: '',
          activity: '',
        },
      };
    }

    if (Object.keys(daysByDate).length === 0) return null;

    // Match summary data
    const summaryEntry =
      (fullName && summaryData.map[normalizeName(fullName)]) ||
      summaryData.map[normalizeName(sheetName)] ||
      (summaryData.list.length === 1 ? summaryData.list[0] : null);

    // Match employeeCode & WorkLocation
    let employeeCode = '';
    if (workLocationData && workLocationData.empCodes.length === 1) {
      employeeCode = workLocationData.empCodes[0];
    } else if (workLocationData && swipeCard) {
      // Often employeeCode ends with the same digits as swipeCard (e.g. O4301003 <-> 54301003)
      const tail = swipeCard.slice(-6);
      const found = workLocationData.empCodes.find((c) => tail && c.endsWith(tail));
      if (found) employeeCode = found;
    }

    if (workLocationData) {
      const locSource =
        (employeeCode && workLocationData.byEmp[employeeCode]) ||
        (workLocationData.empCodes.length === 1 ? workLocationData.byDate : null);
      if (locSource) {
        for (const [dt, dayObj] of Object.entries(daysByDate)) {
          if (locSource[dt] && locSource[dt].workLocation) {
            dayObj.workLocation = locSource[dt].workLocation;
          }
        }
      }
    }

    // Default weekday OT rate hint from Summary sheet
    let defaultOtRate = '1.5';
    if (summaryEntry) {
      if (summaryEntry.ot15 === 0 && summaryEntry.ot3 > 0 && summaryEntry.ot1 === 0) {
        defaultOtRate = '3';
      } else if (summaryEntry.ot15 === 0 && summaryEntry.ot1 > 0 && summaryEntry.ot3 === 0) {
        defaultOtRate = '1';
      }
    }

    return {
      vendor: 'cloverpro',
      sheetName,
      employeeCode,
      fullName: fullName || (summaryEntry ? summaryEntry.fullName : '') || sheetName,
      swipeCard,
      position: '',
      month: detectedMonth,
      summary: summaryEntry
        ? {
            late1: summaryEntry.late1,
            late2: summaryEntry.late2,
            late3: summaryEntry.late3,
            forgotScan: summaryEntry.forgotScan,
          }
        : null,
      defaultOtRate,
      daysByDate,
    };
  }

  function parseTechsoftSheets(tsRows, otRows, tsSheetName, workLocationData) {
    // Header cells: B3=month label, B4=fullName, B5=position, B6=employeeCode
    const monthLabel = cleanStr((tsRows[2] || [])[1]);
    const fullName = cleanStr((tsRows[3] || [])[1]);
    const position = cleanStr((tsRows[4] || [])[1]);
    const employeeCode = normalizeCode((tsRows[5] || [])[1]);

    // Find start row (normally row index 9 = Excel row 10)
    let tsStart = 9;
    for (let r = 5; r < Math.min(tsRows.length, 15); r++) {
      if (parseExcelDate((tsRows[r] || [])[0])) {
        tsStart = r;
        break;
      }
    }

    const daysByDate = {};
    let detectedMonth = parseMonthLabel(monthLabel) || parseMonthLabel(tsSheetName);

    for (let r = tsStart; r < tsRows.length; r++) {
      const row = tsRows[r] || [];
      const date = parseExcelDate(row[0]);
      if (!date) {
        // Stop once we hit footer after collecting dates
        if (Object.keys(daysByDate).length > 0 && /total|รวม|annual|sick/i.test(cleanStr(row[0]) + cleanStr(row[2]) + cleanStr(row[3]))) {
          break;
        }
        continue;
      }
      if (!detectedMonth) detectedMonth = date.slice(0, 7);

      const from = parseExcelTime(row[2]);
      const to = parseExcelTime(row[3]);
      let project = cleanStr(row[4]);
      const activity = cleanStr(row[5]);
      const hours = parseNumber(row[6]);

      const hParsed = parseTechsoftRemarkCell(row[7]);
      let leaveType = hParsed.leaveType;
      let leaveHours = hParsed.leaveHours;
      let leaveTime = hParsed.leaveTime;
      let remark = hParsed.remark;

      if (!leaveType && project.toLowerCase() === 'absence') {
        leaveType = 'Absence';
        project = '';
      } else if (leaveType === 'Absence' && project.toLowerCase() === 'absence') {
        project = '';
      }

      daysByDate[date] = {
        date,
        workDay: Boolean(from || to || (hours !== null && hours > 0)),
        from,
        to,
        hours,
        remark,
        project,
        activity,
        leaveType,
        leaveTime,
        leaveHours,
        workLocation: '',
        ot: {
          estimateFrom: '',
          estimateTo: '',
          verifyBy: '',
          verifyDate: '',
          actualFrom: '',
          actualTo: '',
          approveBy: '',
          approveDate: '',
          hours: null,
          nextDay: false,
          project: '',
          activity: '',
        },
      };
    }

    // Parse Est.OT sheet if present
    if (otRows && otRows.length > 0) {
      let otStart = 9;
      for (let r = 5; r < Math.min(otRows.length, 15); r++) {
        if (parseExcelDate((otRows[r] || [])[0])) {
          otStart = r;
          break;
        }
      }

      for (let r = otStart; r < otRows.length; r++) {
        const row = otRows[r] || [];
        const date = parseExcelDate(row[0]);
        if (!date) continue;

        if (!daysByDate[date]) {
          daysByDate[date] = {
            date,
            workDay: false,
            from: '',
            to: '',
            hours: null,
            remark: '',
            project: '',
            activity: '',
            leaveType: '',
            leaveTime: '',
            leaveHours: null,
            workLocation: '',
            ot: {},
          };
        }

        const actParsed = stripNextDayMarker(row[11]);
        const actualFrom = parseExcelTime(row[6]);
        const actualTo = parseExcelTime(row[7]);
        let nextDay = actParsed.nextDay;
        if (!nextDay && actualFrom && actualTo) {
          const mF = timeToMinutes(actualFrom);
          const mT = timeToMinutes(actualTo);
          if (mF !== null && mT !== null && mT <= mF) nextDay = true;
        }

        daysByDate[date].ot = {
          estimateFrom: parseExcelTime(row[2]),
          estimateTo: parseExcelTime(row[3]),
          verifyBy: cleanStr(row[4]),
          verifyDate: parseExcelDate(row[5]),
          actualFrom,
          actualTo,
          approveBy: cleanStr(row[8]),
          approveDate: parseExcelDate(row[9]),
          project: cleanStr(row[10]),
          activity: actParsed.text,
          hours: parseNumber(row[12]),
          nextDay,
        };
      }
    }

    if (Object.keys(daysByDate).length === 0) return null;

    // Merge Work Location
    if (workLocationData) {
      const locSource =
        (employeeCode && workLocationData.byEmp[employeeCode]) ||
        (workLocationData.empCodes.length === 1 ? workLocationData.byDate : null);
      if (locSource) {
        for (const [dt, dayObj] of Object.entries(daysByDate)) {
          if (locSource[dt] && locSource[dt].workLocation) {
            dayObj.workLocation = locSource[dt].workLocation;
          }
        }
      }
    }

    return {
      vendor: 'techsoft',
      sheetName: tsSheetName,
      employeeCode,
      fullName,
      swipeCard: '',
      position,
      month: detectedMonth,
      summary: null,
      defaultOtRate: '1.5',
      daysByDate,
    };
  }

  /**
   * Handle single-sheet concatenated CSV (e.g. Summary + SwipeCard + Work Location in 1 sheet)
   */
  function parseCombinedSingleSheet(rows, sheetName) {
    let summaryStart = -1;
    let empStart = -1;
    let locStart = -1;

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const c0 = cleanStr(row[0]).toLowerCase();
      const c1 = cleanStr(row[1]).toLowerCase();
      const c2 = cleanStr(row[2]).toLowerCase();
      if (summaryStart < 0 && c0 === 'no.' && c2 === 'name') summaryStart = r;
      if (empStart < 0 && (c0 === 'swipecard' || c0 === 'back to' || (c0.includes('work day') && c1 === 'date'))) {
        empStart = r;
      }
      if (locStart < 0 && c0 === 'date' && c1.includes('employee') && c2.includes('work location')) {
        locStart = r;
      }
    }

    if (empStart < 0) return null;

    const summaryRows = summaryStart >= 0 ? rows.slice(summaryStart, empStart) : [];
    const empRows = rows.slice(empStart, locStart >= 0 ? locStart : rows.length);
    const locRows = locStart >= 0 ? rows.slice(locStart) : [];

    const summaryData = summaryRows.length ? parseCloverproSummaryRows(summaryRows) : { map: {}, list: [] };
    const workLocationData = locRows.length ? parseWorkLocationRows(locRows) : { byEmp: {}, byDate: {}, count: 0, empCodes: [] };
    const parsed = parseCloverproEmployeeRows(empRows, sheetName, summaryData, workLocationData);
    return parsed ? { entries: [parsed], workLocationCount: workLocationData.count } : null;
  }

  function parseWorkbook(wb) {
    const names = wb.SheetNames || [];
    const sheetRowsMap = {};
    for (const name of names) {
      sheetRowsMap[name] = sheetToRows(wb.Sheets[name]);
    }

    // 0. If single-sheet file (e.g. combined CSV containing Summary + SwipeCard + Work Location), split sections first
    if (names.length === 1) {
      const combined = parseCombinedSingleSheet(sheetRowsMap[names[0]], names[0]);
      if (combined) {
        return {
          vendor: 'cloverpro',
          entries: combined.entries,
          workLocationCount: combined.workLocationCount,
        };
      }
    }

    // 1. Parse Work Location sheet if any
    let workLocationData = { byEmp: {}, byDate: {}, count: 0, empCodes: [] };
    let workLocationSheetName = '';
    for (const name of names) {
      if (/^work\s*location$/i.test(name.trim())) {
        workLocationData = parseWorkLocationRows(sheetRowsMap[name]);
        workLocationSheetName = name;
        break;
      }
    }
    if (!workLocationSheetName) {
      for (const name of names) {
        const firstRow = (sheetRowsMap[name][0] || []).map((c) => cleanStr(c).toLowerCase());
        if (firstRow.includes('date') && firstRow.some((c) => c.includes('work location'))) {
          workLocationData = parseWorkLocationRows(sheetRowsMap[name]);
          workLocationSheetName = name;
          break;
        }
      }
    }

    // 2. Check for Techsoft workbook
    const tsSheetName = names.find((n) => /^time\s*sheet/i.test(n.trim()));
    const otSheetName = names.find((n) => /^est\.?\s*ot/i.test(n.trim()));
    if (tsSheetName) {
      const tsParsed = parseTechsoftSheets(
        sheetRowsMap[tsSheetName],
        otSheetName ? sheetRowsMap[otSheetName] : null,
        tsSheetName,
        workLocationData
      );
      if (tsParsed) {
        return {
          vendor: 'techsoft',
          entries: [tsParsed],
          workLocationCount: workLocationData.count,
        };
      }
    }

    // 3. Check for Cloverpro workbook (Summary + 1..N employee sheets)
    let summarySheetName = '';
    let summaryData = { map: {}, list: [] };
    for (const name of names) {
      if (name === workLocationSheetName) continue;
      if (/summary/i.test(name)) {
        summarySheetName = name;
        summaryData = parseCloverproSummaryRows(sheetRowsMap[name]);
        break;
      }
      const r0 = sheetRowsMap[name][0] || [];
      const r1 = sheetRowsMap[name][1] || [];
      if (
        (cleanStr(r0[0]).toLowerCase() === 'no.' && cleanStr(r0[2]).toLowerCase() === 'name') ||
        (cleanStr(r1[0]).toLowerCase() === 'no.' && cleanStr(r1[2]).toLowerCase() === 'name')
      ) {
        // Make sure it's not a combined single-sheet CSV
        const hasSwipe = sheetRowsMap[name].some((r) => cleanStr((r || [])[0]).toLowerCase() === 'swipecard');
        if (!hasSwipe) {
          summarySheetName = name;
          summaryData = parseCloverproSummaryRows(sheetRowsMap[name]);
          break;
        }
      }
    }

    const entries = [];
    for (const name of names) {
      if (name === workLocationSheetName || name === summarySheetName) continue;
      const rows = sheetRowsMap[name];
      const parsed = parseCloverproEmployeeRows(rows, name, summaryData, workLocationData);
      if (parsed) {
        entries.push(parsed);
      }
    }

    if (entries.length > 0) {
      return {
        vendor: 'cloverpro',
        entries,
        workLocationCount: workLocationData.count,
      };
    }

    // 4. Fallback: Combined single-sheet CSV or unlabeled Techsoft sheet
    if (names.length === 1) {
      const combined = parseCombinedSingleSheet(sheetRowsMap[names[0]], names[0]);
      if (combined) {
        return {
          vendor: 'cloverpro',
          entries: combined.entries,
          workLocationCount: combined.workLocationCount,
        };
      }
      // Try Techsoft fallback on single sheet
      const tsFallback = parseTechsoftSheets(sheetRowsMap[names[0]], null, names[0], workLocationData);
      if (tsFallback) {
        return {
          vendor: 'techsoft',
          entries: [tsFallback],
          workLocationCount: workLocationData.count,
        };
      }
    }

    throw new Error('ไม่พบโครงสร้างตาราง Attendance (Cloverpro หรือ Techsoft) ในไฟล์นี้');
  }

  // =========================================================================
  // 3. Merge Parsed Entry into UATESB Attendance Record + Validate
  // =========================================================================

  function dayHasExistingData(day) {
    if (!day) return false;
    const ot = day.ot || {};
    return Boolean(
      day.from ||
      day.to ||
      (day.hours !== '' && day.hours !== undefined && day.hours !== null && Number(day.hours) > 0) ||
      day.project ||
      day.activity ||
      day.remark ||
      day.leaveType ||
      day.leaveTime ||
      day.workLocation ||
      ot.estimateFrom ||
      ot.estimateTo ||
      ot.actualFrom ||
      ot.actualTo ||
      (ot.hours !== '' && ot.hours !== undefined && ot.hours !== null && Number(ot.hours) > 0) ||
      ot.verifyBy ||
      ot.approveBy
    );
  }

  function parsedDayHasData(pDay, stripDash) {
    if (!pDay) return false;
    const ot = pDay.ot || {};
    const remark = applyDashOption(pDay.remark, stripDash);
    const project = applyDashOption(pDay.project, stripDash);
    const activity = applyDashOption(pDay.activity, stripDash);
    const otVerifyBy = applyDashOption(ot.verifyBy, stripDash);
    const otApproveBy = applyDashOption(ot.approveBy, stripDash);
    const otProject = applyDashOption(ot.project, stripDash);
    const otActivity = applyDashOption(ot.activity, stripDash);

    return Boolean(
      pDay.workDay ||
      pDay.from ||
      pDay.to ||
      (pDay.hours !== null && pDay.hours > 0) ||
      remark ||
      project ||
      activity ||
      pDay.leaveType ||
      pDay.workLocation ||
      ot.estimateFrom ||
      ot.estimateTo ||
      ot.actualFrom ||
      ot.actualTo ||
      (ot.hours !== null && ot.hours > 0) ||
      otVerifyBy ||
      otApproveBy ||
      otProject ||
      otActivity
    );
  }

  function computeExpectedAutoWorkHours(from, to, breakStart, breakEnd) {
    const f = timeToMinutes(from);
    const t = timeToMinutes(to);
    if (f === null || t === null || t <= f) return 0;
    let rest = 0;
    const bs = timeToMinutes(breakStart);
    const be = timeToMinutes(breakEnd);
    if (bs !== null && be !== null && be > bs) {
      const overlap = Math.max(0, Math.min(t, be) - Math.max(f, bs));
      rest = overlap / 60;
    }
    return Math.round(Math.max(0, (t - f) / 60 - rest) * 1000000) / 1000000;
  }

  function computeExpectedAutoOtHours(from, to, breakMinutes, nextDay) {
    const f = timeToMinutes(from);
    const t = timeToMinutes(to);
    if (f === null || t === null) return 0;
    let diff = t - f;
    if (nextDay || diff <= 0) diff += 1440;
    const brk = Number(breakMinutes || 0);
    return Math.round(Math.max(0, (diff - brk) / 60) * 1000000) / 1000000;
  }

  function buildMergedRecord(baseRecord, parsedEntry, options) {
    const rules = window.UATAttendanceRules;
    const draft = JSON.parse(JSON.stringify(baseRecord));
    const stripDash = Boolean(options.stripDash);
    const overwriteExisting = Boolean(options.overwriteExisting);
    const updateHeader = Boolean(options.updateHeader);

    // Header & Summary updates
    if (updateHeader) {
      if (parsedEntry.fullName) draft.fullName = parsedEntry.fullName;
      if (parsedEntry.vendor === 'cloverpro' || draft.vendor === 'cloverpro') {
        if (parsedEntry.swipeCard) draft.swipeCard = parsedEntry.swipeCard;
        if (parsedEntry.summary) {
          if (parsedEntry.summary.late1 !== null) draft.late1 = String(parsedEntry.summary.late1);
          if (parsedEntry.summary.late2 !== null) draft.late2 = String(parsedEntry.summary.late2);
          if (parsedEntry.summary.late3 !== null) draft.late3 = String(parsedEntry.summary.late3);
          if (parsedEntry.summary.forgotScan !== null) draft.forgotScan = String(parsedEntry.summary.forgotScan);
        }
      }
      if (parsedEntry.vendor === 'techsoft' || draft.vendor === 'techsoft') {
        if (parsedEntry.position) draft.position = parsedEntry.position;
      }
    }

    const rowStatuses = [];
    const importedDates = [];

    for (let i = 0; i < draft.days.length; i++) {
      const existingDay = draft.days[i];
      const date = existingDay.date;
      const pDay = parsedEntry.daysByDate[date];
      const hadExisting = dayHasExistingData(existingDay);

      if (!pDay) {
        rowStatuses.push({ date, action: 'unchanged', reason: 'ไม่มีแถวนี้ในไฟล์' });
        continue;
      }

      const incomingHasData = parsedDayHasData(pDay, stripDash);

      if (!overwriteExisting && hadExisting) {
        rowStatuses.push({ date, action: 'skip', reason: 'มีข้อมูลเดิมอยู่แล้ว' });
        continue;
      }

      // Build clean day preserving holiday/break defaults
      const breakStart = existingDay.breakStart !== undefined ? existingDay.breakStart : '12:30';
      const breakEnd = existingDay.breakEnd !== undefined ? existingDay.breakEnd : '13:30';
      const holiday = Boolean((existingDay.ot && existingDay.ot.holiday) || isWeekendDate(date));

      if (!incomingHasData) {
        // Clear day cleanly (full replace according to Excel)
        draft.days[i] = {
          date,
          from: '',
          to: '',
          workCalc: 'auto',
          hours: '',
          breakStart,
          breakEnd,
          workLocation: '',
          workDay: false,
          project: '',
          activity: '',
          remark: '',
          leaveType: '',
          leaveTime: '',
          leaveHours: '',
          ot: {
            estimateFrom: '',
            estimateTo: '',
            actualFrom: '',
            actualTo: '',
            verifyBy: '',
            verifyDate: '',
            approveBy: '',
            approveDate: '',
            calculation: 'auto',
            hours: '',
            breakMinutes: '0',
            nextDay: false,
            rate: holiday ? '1' : (existingDay.ot?.rate || parsedEntry.defaultOtRate || '1.5'),
            holiday,
            project: '',
            activity: '',
          },
        };
        rowStatuses.push({
          date,
          action: hadExisting ? 'clear' : 'empty',
          reason: hadExisting ? 'ล้างข้อมูลตามไฟล์' : 'ว่าง',
        });
        continue;
      }

      // Populate fields from Excel
      const from = pDay.from || '';
      const to = pDay.to || '';
      const remark = applyDashOption(pDay.remark, stripDash);
      const project = applyDashOption(pDay.project, stripDash);
      const activity = applyDashOption(pDay.activity, stripDash);

      let workCalc = 'auto';
      let hoursStr = '';
      if (from && to) {
        const autoH = computeExpectedAutoWorkHours(from, to, breakStart, breakEnd);
        if (pDay.hours !== null && Math.abs(pDay.hours - autoH) > 0.01) {
          workCalc = 'manual';
          hoursStr = formatHours(pDay.hours);
        } else {
          workCalc = 'auto';
          hoursStr = formatHours(autoH);
        }
      } else if (pDay.hours !== null && pDay.hours > 0) {
        workCalc = 'manual';
        hoursStr = formatHours(pDay.hours);
      }

      // Leave fields
      let leaveType = pDay.leaveType || '';
      let leaveTime = applyDashOption(pDay.leaveTime, stripDash);
      let leaveHoursStr = '';
      if (leaveType) {
        let lh = pDay.leaveHours;
        if (lh === null || lh <= 0) {
          if (/ครึ่งวัน|เช้า|บ่าย/i.test(leaveTime)) {
            lh = 4;
          } else {
            const worked = parseNumber(hoursStr) || 0;
            lh = Math.max(0, 8 - worked) || 8;
          }
        }
        // Enforce validator constraint: hours + leaveHours <= 8
        const worked = parseNumber(hoursStr) || 0;
        if (worked + lh > 8 && lh > 0) {
          lh = Math.max(0.5, Math.round((8 - worked) * 100) / 100);
        }
        leaveHoursStr = formatHours(Math.min(8, Math.max(0.5, lh)));
      } else {
        leaveTime = '';
      }

      // OT fields
      const pOt = pDay.ot || {};
      const estFrom = pOt.estimateFrom || '';
      const estTo = pOt.estimateTo || '';
      const actFrom = pOt.actualFrom || '';
      const actTo = pOt.actualTo || '';
      const verifyBy = applyDashOption(pOt.verifyBy, stripDash);
      const verifyDate = pOt.verifyDate || '';
      const approveBy = applyDashOption(pOt.approveBy, stripDash);
      const approveDate = pOt.approveDate || '';
      const otProject = applyDashOption(pOt.project, stripDash);
      const otActivity = applyDashOption(pOt.activity, stripDash);
      const nextDay = Boolean(pOt.nextDay);

      let otCalc = 'auto';
      let otHoursStr = '';
      let otBreakMinutes = '0';

      if (actFrom && actTo) {
        if (holiday) {
          otCalc = 'auto';
          // Let validator compute holiday break/hours
          if (actFrom <= '09:00' && (nextDay || actTo >= '18:00')) {
            otBreakMinutes = '60';
          }
          const autoOtH = computeExpectedAutoOtHours(actFrom, actTo, otBreakMinutes, nextDay);
          otHoursStr = formatHours(autoOtH);
        } else {
          const autoOtH = computeExpectedAutoOtHours(actFrom, actTo, 0, nextDay);
          if (pOt.hours !== null && Math.abs(pOt.hours - autoOtH) > 0.01) {
            otCalc = 'manual';
            otHoursStr = formatHours(pOt.hours);
          } else {
            otCalc = 'auto';
            otHoursStr = formatHours(autoOtH);
          }
        }
      } else if (pOt.hours !== null && pOt.hours > 0) {
        otCalc = 'manual';
        otHoursStr = formatHours(pOt.hours);
      }

      const otRate = holiday ? '1' : (existingDay.ot?.rate || parsedEntry.defaultOtRate || '1.5');

      draft.days[i] = {
        date,
        from,
        to,
        workCalc,
        hours: hoursStr,
        breakStart,
        breakEnd,
        workLocation: pDay.workLocation || '',
        workDay: Boolean(pDay.workDay),
        project,
        activity,
        remark,
        leaveType,
        leaveTime,
        leaveHours: leaveHoursStr,
        ot: {
          estimateFrom: estFrom,
          estimateTo: estTo,
          actualFrom: actFrom,
          actualTo: actTo,
          verifyBy,
          verifyDate,
          approveBy,
          approveDate,
          calculation: otCalc,
          hours: otHoursStr,
          breakMinutes: otBreakMinutes,
          nextDay,
          rate: otRate,
          holiday,
          project: otProject,
          activity: otActivity,
        },
      };

      importedDates.push(date);
      rowStatuses.push({
        date,
        action: hadExisting ? 'overwrite' : 'import',
        reason: hadExisting ? 'เขียนทับ' : 'นำเข้าใหม่',
      });
    }

    // Validate through the app's own UATAttendanceRules.validate()
    let validated = draft;
    let validationError = '';
    if (rules && typeof rules.validate === 'function') {
      try {
        validated = rules.validate(draft);
      } catch (err) {
        validationError = err && err.message ? err.message : String(err);
      }
    }

    return {
      draft: validated,
      rawDraft: draft,
      rowStatuses,
      importedDates,
      validationError,
    };
  }

  // =========================================================================
  // 3.5 Client-Side Excel Exporter (Cloverpro & Techsoft via SheetJS)
  // =========================================================================

  const THAI_MONTH_NAMES_FULL = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  ];
  const ENG_MONTH_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const DOW_TITLE = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DOW_UPPER = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

  function dateToExcelSerial(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
  }

  function timeToExcelFraction(hhmm) {
    const mins = timeToMinutes(hhmm);
    if (mins === null) return null;
    return mins / 1440;
  }

  function formatDateDMY(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return cleanStr(dateStr);
    const [y, m, d] = dateStr.split('-');
    return `${d}/${m}/${y}`;
  }

  function formatThaiMonthBE(monthStr) {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return cleanStr(monthStr);
    const [y, m] = monthStr.split('-').map(Number);
    const name = THAI_MONTH_NAMES_FULL[m - 1] || '';
    return name ? `${name} ${y + 543}` : monthStr;
  }

  function formatShortMonthYY(monthStr) {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return cleanStr(monthStr);
    const [y, m] = monthStr.split('-').map(Number);
    const mon = ENG_MONTH_SHORT[m - 1] || pad2(m);
    return `${mon} ${String(y).slice(-2)}`;
  }

  function formatTimeDot(hhmm) {
    const s = cleanStr(hhmm);
    if (!s) return '';
    return /^\d{2}:\d{2}$/.test(s) ? s.replace(':', '.') : s;
  }

  function sanitizeSheetName(raw, usedSet) {
    let base = cleanStr(raw).replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sheet';
    if (base.length > 31) base = base.slice(0, 31).trim();
    let candidate = base;
    let n = 2;
    while (usedSet.has(candidate.toLowerCase())) {
      const suffix = ` (${n})`;
      candidate = `${base.slice(0, 31 - suffix.length).trim()}${suffix}`;
      n++;
    }
    usedSet.add(candidate.toLowerCase());
    return candidate;
  }

  function getDayOfWeekIndex(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 0;
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  }

  function round6(n) {
    return Math.round((Number(n) || 0) * 1000000) / 1000000;
  }

  function computeRecordExportMetrics(record) {
    const days = Array.isArray(record && record.days) ? record.days : [];
    let workDays = 0;
    let totalWorkHours = 0;
    let workingDays8h = 0;
    let ot15 = 0;
    let ot1 = 0;
    let ot3 = 0;
    let onPlanDays = 0;
    let unplanDays = 0;
    let sickDays = 0;
    let personalDays = 0;
    let otherLeaveDays = 0;
    let absenceDays = 0;
    let workLocationCount = 0;
    let filledDays = 0;

    for (const day of days) {
      if (dayHasExistingData(day)) filledDays++;
      if (day.workDay) workDays++;
      const wh = parseNumber(day.hours) || 0;
      totalWorkHours += wh;
      if (wh >= 8) workingDays8h++;
      if (day.workLocation) workLocationCount++;

      const ot = day.ot || {};
      const oh = parseNumber(ot.hours) || 0;
      if (oh > 0) {
        const rate = String(ot.rate || (ot.holiday ? '1' : '1.5'));
        if (ot.holiday || rate === '1') {
          ot1 += Math.min(8, oh);
          if (oh > 8) ot3 += oh - 8;
        } else if (rate === '3') {
          ot3 += oh;
        } else {
          ot15 += oh;
        }
      }

      const lt = normalizeLeaveType(day.leaveType);
      const lh = parseNumber(day.leaveHours) || 0;
      const lDays = lh > 0 ? lh / 8 : (lt ? 1 : 0);
      if (lt === 'On plan Leave') onPlanDays += lDays;
      else if (lt === 'Unplan Leave') unplanDays += lDays;
      else if (lt === 'Sick Leave') sickDays += lDays;
      else if (lt === 'Persional Leave') personalDays += lDays;
      else if (lt === 'Other Leave') otherLeaveDays += lDays;
      else if (lt === 'Absence') absenceDays += lDays;
    }

    const totalLeaveDays = round6(onPlanDays + unplanDays + sickDays + personalDays + otherLeaveDays + absenceDays);
    return {
      workDays,
      totalWorkHours: round6(totalWorkHours),
      workingDays8h,
      ot15: round6(ot15),
      ot1: round6(ot1),
      ot3: round6(ot3),
      otTotal: round6(ot15 + ot1 + ot3),
      onPlanDays: round6(onPlanDays),
      unplanDays: round6(unplanDays),
      annualLeaveDays: round6(onPlanDays + unplanDays),
      sickDays: round6(sickDays),
      personalDays: round6(personalDays),
      otherLeaveDays: round6(otherLeaveDays),
      absenceDays: round6(absenceDays),
      totalLeaveDays,
      totalLeaveHours: round6(totalLeaveDays * 8),
      workLocationCount,
      filledDays,
      hasData: filledDays > 0,
    };
  }

  function makeDateCell(dateStr) {
    const serial = dateToExcelSerial(dateStr);
    if (serial === null) return '';
    return { t: 'n', v: serial, z: 'dd/mm/yyyy' };
  }

  function makeTimeCell(hhmm) {
    const frac = timeToExcelFraction(hhmm);
    if (frac === null) return '';
    return { t: 'n', v: frac, z: 'hh:mm' };
  }

  function makeFormulaCell(formula, value, numFmt) {
    const cell = { t: 'n', f: formula, v: round6(value) };
    if (numFmt) cell.z = numFmt;
    return cell;
  }

  function buildWorkLocationSheet(xlsx, records) {
    const aoa = [['Date', 'Employee Code', 'Work Location', 'Remark', 'Source']];
    for (const rec of records) {
      const code = cleanStr(rec.employeeCode);
      const days = Array.isArray(rec.days) ? rec.days : [];
      for (const day of days) {
        aoa.push([
          formatDateDMY(day.date),
          code,
          day.workLocation ? String(day.workLocation).toUpperCase() : '',
          cleanStr(day.remark),
          'UGU-AT Attendance · controlled workLocation',
        ]);
      }
    }
    const ws = xlsx.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 13 },
      { wch: 16 },
      { wch: 15 },
      { wch: 32 },
      { wch: 38 },
    ];
    return ws;
  }

  function buildCloverproEmployeeSheet(xlsx, record, month) {
    const days = Array.isArray(record.days) ? record.days : [];
    const aoa = [
      ['Back to Summary', '', formatThaiMonthBE(month)],
      ['SwipeCard', cleanStr(record.swipeCard), cleanStr(record.fullName)],
      [],
      [
        'Work Day', 'Date', 'Day', 'In', 'Out',
        'Leave / Remark', 'Leave', 'Leave', 'Hours', 'Project', 'Activity',
        'Est. OT From', 'Est. OT To', 'Verify By', 'Verify Date',
        'Actual OT From', 'Actual OT To', 'Approve By', 'Approve Date', 'OT Hours',
        'On plan', 'Unplan', 'Sick', 'Personal',
      ],
      [
        '', '', '', '', '',
        'Remark', 'Type', 'Time', '', '', '',
        '', '', '', '',
        '', '', '', '', '',
        '', '', '', '',
      ],
    ];

    let workDayCounter = 0;
    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      const ot = d.ot || {};
      const dow = DOW_TITLE[getDayOfWeekIndex(d.date)];
      const wdVal = d.workDay ? ++workDayCounter : '';

      let remark = cleanStr(d.remark);
      if (ot.nextDay && !/OT\s*ข้ามวัน/i.test(remark)) {
        remark = remark ? `${remark}\nOT ข้ามวัน` : 'OT ข้ามวัน';
      }

      const lt = normalizeLeaveType(d.leaveType);
      const lh = parseNumber(d.leaveHours);
      const lTime = cleanStr(d.leaveTime);
      let leaveTimeDisplay = '';
      if (lh !== null && lh > 0) {
        leaveTimeDisplay = `${formatHours(lh)} ชม.${lTime ? ` · ${lTime}` : ''}`;
      } else if (lTime) {
        leaveTimeDisplay = lTime;
      }

      const wh = parseNumber(d.hours);
      const oh = parseNumber(ot.hours);
      const leaveFrac = lh !== null && lh > 0 ? round6(lh / 8) : (lt ? 1 : '');

      aoa.push([
        wdVal,
        makeDateCell(d.date),
        dow,
        makeTimeCell(d.from),
        makeTimeCell(d.to),
        remark,
        lt,
        leaveTimeDisplay,
        wh !== null && wh > 0 ? round6(wh) : '',
        cleanStr(d.project),
        cleanStr(d.activity),
        makeTimeCell(ot.estimateFrom),
        makeTimeCell(ot.estimateTo),
        cleanStr(ot.verifyBy),
        makeDateCell(ot.verifyDate),
        makeTimeCell(ot.actualFrom),
        makeTimeCell(ot.actualTo),
        cleanStr(ot.approveBy),
        makeDateCell(ot.approveDate),
        oh !== null && oh > 0 ? round6(oh) : '',
        lt === 'On plan Leave' ? leaveFrac : '',
        lt === 'Unplan Leave' ? leaveFrac : '',
        lt === 'Sick Leave' ? leaveFrac : '',
        lt === 'Persional Leave' ? leaveFrac : '',
      ]);
    }

    // Pad to row 36 so Total row is always row 37 (matching Cloverpro template)
    while (aoa.length < 36) {
      aoa.push(new Array(24).fill(''));
    }

    const metrics = computeRecordExportMetrics(record);
    const totalRow = new Array(24).fill('');
    totalRow[0] = 'Total';
    totalRow[8] = makeFormulaCell('SUM(I6:I36)', metrics.totalWorkHours, '0.00');
    totalRow[19] = makeFormulaCell('SUM(T6:T36)', metrics.otTotal, '0.00');
    totalRow[20] = makeFormulaCell('SUM(U6:U36)', metrics.onPlanDays, '0.00');
    totalRow[21] = makeFormulaCell('SUM(V6:V36)', metrics.unplanDays, '0.00');
    totalRow[22] = makeFormulaCell('SUM(W6:W36)', metrics.sickDays, '0.00');
    totalRow[23] = makeFormulaCell('SUM(X6:X36)', metrics.personalDays, '0.00');
    aoa.push(totalRow);

    const ws = xlsx.utils.aoa_to_sheet(aoa);
    ws['!cols'] = [
      { wch: 10 }, { wch: 12 }, { wch: 6 }, { wch: 8 }, { wch: 8 },
      { wch: 24 }, { wch: 16 }, { wch: 16 }, { wch: 8 }, { wch: 18 }, { wch: 24 },
      { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 12 },
      { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 12 }, { wch: 10 },
      { wch: 9 }, { wch: 9 }, { wch: 9 }, { wch: 9 },
    ];
    return ws;
  }

  function buildCloverproWorkbook(xlsx, records, month, options) {
    const wb = xlsx.utils.book_new();
    const usedNames = new Set(['summary by cloverpro', 'work location']);

    const summaryAoa = [
      ['Summary by CloverPro', '', formatThaiMonthBE(month)],
      [
        'No.', 'Team', 'Name', 'Work Day', 'Work Hours',
        'OT', 'OT', 'OT', 'Total OT',
        'Late 1', 'Late 2', 'Late 3', 'Forgot Scan',
        'Total Leave (Days)', 'Total Leave (Hrs)',
        'On plan Leave', 'Unplan Leave', 'Total Annual Leave', 'Sick Leave', 'Personal Leave',
        'Work Days', 'Expected Hrs', 'Work Hr Ratio', 'Work Day Ratio', 'Name',
      ],
      [
        '', '', '', '', '',
        '1.5', '1', '3', 'Total',
        '<=15m', '16-30m', '>30m', 'Times',
        '', '', '', '', '', '', '', '', '', '', '', '',
      ],
    ];

    const empSheets = [];
    records.forEach((rec, idx) => {
      const sheetName = sanitizeSheetName(rec.sheetName || rec.fullName || rec.employeeCode || `Emp_${idx + 1}`, usedNames);
      const metrics = computeRecordExportMetrics(rec);
      const excelRow = 4 + idx;
      const escapedSheet = sheetName.replace(/'/g, "''");
      const late1 = parseNumber(rec.late1) || 0;
      const late2 = parseNumber(rec.late2) || 0;
      const late3 = parseNumber(rec.late3) || 0;
      const forgotScan = parseNumber(rec.forgotScan) || 0;
      const expectedHrs = metrics.workDays * 8;
      const hrRatio = expectedHrs > 0 ? metrics.totalWorkHours / expectedHrs : 0;
      const dayRatio = metrics.workDays > 0 ? 1 : 0;

      summaryAoa.push([
        idx + 1,
        cleanStr(rec.organizationTeam || rec.team || ''),
        cleanStr(rec.fullName || rec.employeeCode),
        metrics.workDays,
        makeFormulaCell(`'${escapedSheet}'!I37`, metrics.totalWorkHours, '0.00'),
        metrics.ot15,
        metrics.ot1,
        metrics.ot3,
        makeFormulaCell(`SUM(F${excelRow}:H${excelRow})`, metrics.otTotal, '0.00'),
        late1,
        late2,
        late3,
        forgotScan,
        makeFormulaCell(`SUM(R${excelRow}:T${excelRow})`, metrics.totalLeaveDays, '0.00'),
        makeFormulaCell(`N${excelRow}*8`, metrics.totalLeaveHours, '0.00'),
        makeFormulaCell(`'${escapedSheet}'!U37`, metrics.onPlanDays, '0.00'),
        makeFormulaCell(`'${escapedSheet}'!V37`, metrics.unplanDays, '0.00'),
        makeFormulaCell(`P${excelRow}+Q${excelRow}`, metrics.annualLeaveDays, '0.00'),
        makeFormulaCell(`'${escapedSheet}'!W37`, metrics.sickDays, '0.00'),
        makeFormulaCell(`'${escapedSheet}'!X37`, metrics.personalDays, '0.00'),
        makeFormulaCell(`D${excelRow}`, metrics.workDays),
        makeFormulaCell(`U${excelRow}*8`, expectedHrs),
        makeFormulaCell(`IF(V${excelRow}>0,E${excelRow}/V${excelRow},0)`, hrRatio, '0.00%'),
        makeFormulaCell(`IF(U${excelRow}>0,D${excelRow}/U${excelRow},0)`, dayRatio, '0.00%'),
        cleanStr(rec.fullName || rec.employeeCode),
      ]);

      empSheets.push({ name: sheetName, ws: buildCloverproEmployeeSheet(xlsx, rec, month) });
    });

    const summaryWs = xlsx.utils.aoa_to_sheet(summaryAoa);
    summaryWs['!cols'] = [
      { wch: 6 }, { wch: 14 }, { wch: 24 }, { wch: 10 }, { wch: 12 },
      { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 10 },
      { wch: 8 }, { wch: 8 }, { wch: 8 }, { wch: 11 },
      { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 12 },
      { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 24 },
    ];
    xlsx.utils.book_append_sheet(wb, summaryWs, 'Summary by CloverPro');

    for (const item of empSheets) {
      xlsx.utils.book_append_sheet(wb, item.ws, item.name);
    }

    if (options && options.includeWorkLocation !== false) {
      xlsx.utils.book_append_sheet(wb, buildWorkLocationSheet(xlsx, records), 'Work Location');
    }

    return wb;
  }

  function buildTechsoftWorkbook(xlsx, record, month, options) {
    const wb = xlsx.utils.book_new();
    const days = Array.isArray(record.days) ? record.days : [];
    const metrics = computeRecordExportMetrics(record);
    const shortMon = formatShortMonthYY(month);
    const thaiMon = formatThaiMonthBE(month);
    const fullName = cleanStr(record.fullName || record.employeeCode);
    const position = cleanStr(record.position);
    const empCode = cleanStr(record.employeeCode);

    // 1. Time Sheet
    const tsAoa = [
      ['TIME SHEET'],
      [],
      ['Month', thaiMon],
      ['Name', fullName],
      ['Position', position],
      ['Employee Code', empCode],
      [],
      [],
      ['Date', 'Day', 'From', 'To', 'Project', 'Activity', 'Hours', 'Remark'],
    ];

    for (const d of days) {
      const dow = DOW_UPPER[getDayOfWeekIndex(d.date)];
      const lt = normalizeLeaveType(d.leaveType);
      const lh = parseNumber(d.leaveHours);
      const lTime = cleanStr(d.leaveTime);
      const project = lt === 'Absence' ? 'Absence' : cleanStr(d.project);
      const wh = parseNumber(d.hours);

      const remarkParts = [];
      if (lt) {
        const hrsVal = lh !== null && lh > 0 ? formatHours(lh) : '8';
        remarkParts.push(`${lt} (${hrsVal} ชม.)${lTime ? ` ${lTime}` : ''}`);
      }
      if (cleanStr(d.remark)) remarkParts.push(cleanStr(d.remark));

      tsAoa.push([
        makeDateCell(d.date),
        dow,
        formatTimeDot(d.from),
        formatTimeDot(d.to),
        project,
        cleanStr(d.activity),
        wh !== null && wh > 0 ? round6(wh) : '',
        remarkParts.join('\n'),
      ]);
    }

    const lastDayRow = 9 + days.length;
    tsAoa.push([
      'Total', '', '', '', '', '',
      makeFormulaCell(`SUM(G10:G${lastDayRow})`, metrics.totalWorkHours, '0.00'),
      '',
    ]);
    tsAoa.push(['', '', 'Working Days (8h)', metrics.workingDays8h]);
    tsAoa.push(['', '', 'Annual Leave', metrics.annualLeaveDays]);
    tsAoa.push(['', '', 'Sick Leave', metrics.sickDays]);
    tsAoa.push(['', '', 'Absence', metrics.absenceDays]);
    tsAoa.push([]);
    tsAoa.push([]);
    tsAoa.push([]);
    tsAoa.push([`_______${fullName}_________________`]);

    const tsWs = xlsx.utils.aoa_to_sheet(tsAoa);
    tsWs['!cols'] = [
      { wch: 13 }, { wch: 7 }, { wch: 9 }, { wch: 9 },
      { wch: 22 }, { wch: 30 }, { wch: 9 }, { wch: 30 },
    ];
    const usedNames = new Set(['work location']);
    const tsSheetName = sanitizeSheetName(`Time Sheet ${shortMon}`, usedNames);
    xlsx.utils.book_append_sheet(wb, tsWs, tsSheetName);

    // 2. Est.OT Sheet
    const otAoa = [
      ['ESTIMATE & ACTUAL OT'],
      [],
      ['Month', thaiMon],
      ['Name', fullName],
      ['Position', position],
      ['Employee Code', empCode],
      [],
      [],
      [
        'Date', 'Day', 'Est. From', 'Est. To', 'Verify by', 'Verify Date',
        'Actual From', 'Actual To', 'Approve by', 'Approve Date',
        'Project', 'Activity', 'OT Hours',
      ],
    ];

    for (const d of days) {
      const dow = DOW_UPPER[getDayOfWeekIndex(d.date)];
      const ot = d.ot || {};
      const oh = parseNumber(ot.hours);
      let otAct = cleanStr(ot.activity);
      if (ot.nextDay && !/OT\s*ข้ามวัน/i.test(otAct)) {
        otAct = otAct ? `${otAct}\nOTข้ามวัน` : 'OTข้ามวัน';
      }

      otAoa.push([
        makeDateCell(d.date),
        dow,
        formatTimeDot(ot.estimateFrom),
        formatTimeDot(ot.estimateTo),
        cleanStr(ot.verifyBy),
        formatDateDMY(ot.verifyDate),
        formatTimeDot(ot.actualFrom),
        formatTimeDot(ot.actualTo),
        cleanStr(ot.approveBy),
        formatDateDMY(ot.approveDate),
        cleanStr(ot.project),
        otAct,
        oh !== null && oh > 0 ? round6(oh) : '',
      ]);
    }

    otAoa.push([
      'Total', '', '', '', '', '', '', '', '', '', '', '',
      makeFormulaCell(`SUM(M10:M${lastDayRow})`, metrics.otTotal, '0.00'),
    ]);
    otAoa.push(['', '', '', 'Total OT', makeFormulaCell(`M${lastDayRow + 1}`, metrics.otTotal, '0.00')]);

    const otWs = xlsx.utils.aoa_to_sheet(otAoa);
    otWs['!cols'] = [
      { wch: 13 }, { wch: 7 }, { wch: 10 }, { wch: 10 }, { wch: 14 }, { wch: 13 },
      { wch: 11 }, { wch: 11 }, { wch: 14 }, { wch: 13 },
      { wch: 20 }, { wch: 28 }, { wch: 10 },
    ];
    const otSheetName = sanitizeSheetName(`Est.OT ${shortMon}`, usedNames);
    xlsx.utils.book_append_sheet(wb, otWs, otSheetName);

    // 3. Work Location Sheet
    if (options && options.includeWorkLocation !== false) {
      xlsx.utils.book_append_sheet(wb, buildWorkLocationSheet(xlsx, [record]), 'Work Location');
    }

    return wb;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  // =========================================================================
  // 3.6 Styled ExcelJS Builders (Matches System Template Layout & Styling)
  // =========================================================================

  function getExcelJS() {
    if (typeof ExcelJS !== 'undefined') return ExcelJS;
    if (typeof window !== 'undefined' && window.ExcelJS) return window.ExcelJS;
    return null;
  }

  function makeUtcDateObj(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }

  const EX_FONT_BASE = { name: 'Tahoma', size: 10, color: { argb: 'FF1E293B' } };
  const EX_FONT_BOLD = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF1E293B' } };
  const EX_FONT_HEADER = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  const EX_FONT_SUBHDR = { name: 'Tahoma', size: 9, bold: true, color: { argb: 'FF1F4E78' } };
  const EX_FONT_LINK = { name: 'Tahoma', size: 10, bold: true, underline: true, color: { argb: 'FF1D4ED8' } };
  const EX_FONT_RED = { name: 'Tahoma', size: 10, color: { argb: 'FFC00000' } };

  const EX_BORDER_THIN = {
    top: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  };
  const EX_BORDER_TOTAL = {
    top: { style: 'thin', color: { argb: 'FF1F4E78' } },
    bottom: { style: 'double', color: { argb: 'FF1F4E78' } },
    left: { style: 'thin', color: { argb: 'FFBFBFBF' } },
    right: { style: 'thin', color: { argb: 'FFBFBFBF' } },
  };

  const EX_FILL_NAVY = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  const EX_FILL_EST_OT = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F5597' } };
  const EX_FILL_ACT_OT = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF375623' } };
  const EX_FILL_LEAVE_HDR = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7F6000' } };
  const EX_FILL_SUBHDR = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  const EX_FILL_WEEKEND = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDEDED' } };
  const EX_FILL_LEAVE_ROW = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
  const EX_FILL_TOTAL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
  const EX_FILL_META = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };

  function styleRange(ws, r1, c1, r2, c2, style) {
    for (let r = r1; r <= r2; r++) {
      const row = ws.getRow(r);
      for (let c = c1; c <= c2; c++) {
        const cell = row.getCell(c);
        if (style.font) cell.font = style.font;
        if (style.fill) cell.fill = style.fill;
        if (style.border) cell.border = style.border;
        if (style.alignment) cell.alignment = style.alignment;
        if (style.numFmt) cell.numFmt = style.numFmt;
      }
    }
  }

  function addExcelJSWorkLocationSheet(wb, records) {
    const ws = wb.addWorksheet('Work Location', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    ws.columns = [
      { key: 'date', width: 14 },
      { key: 'code', width: 16 },
      { key: 'loc', width: 16 },
      { key: 'remark', width: 34 },
      { key: 'source', width: 42 },
    ];

    const hdr = ws.getRow(1);
    hdr.values = ['Date', 'Employee Code', 'Work Location', 'Remark', 'Source'];
    hdr.height = 24;
    styleRange(ws, 1, 1, 1, 5, {
      font: EX_FONT_HEADER,
      fill: EX_FILL_NAVY,
      border: EX_BORDER_THIN,
      alignment: { horizontal: 'center', vertical: 'middle' },
    });

    let rIdx = 2;
    for (const rec of records) {
      const code = cleanStr(rec.employeeCode);
      const days = Array.isArray(rec.days) ? rec.days : [];
      for (const day of days) {
        const row = ws.getRow(rIdx);
        row.values = [
          formatDateDMY(day.date),
          code,
          day.workLocation ? String(day.workLocation).toUpperCase() : '',
          cleanStr(day.remark),
          'UGU-AT Attendance · controlled workLocation',
        ];
        row.height = 19;
        const weekend = isWeekendDate(day.date);
        styleRange(ws, rIdx, 1, rIdx, 5, {
          font: EX_FONT_BASE,
          fill: weekend ? EX_FILL_WEEKEND : undefined,
          border: EX_BORDER_THIN,
          alignment: { vertical: 'middle' },
        });
        row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(2).alignment = { horizontal: 'center', vertical: 'middle' };
        row.getCell(3).alignment = { horizontal: 'center', vertical: 'middle' };
        rIdx++;
      }
    }

    return ws;
  }

  function buildCloverproExcelJSWorkbook(ExcelJSLib, records, month, options) {
    const wb = new ExcelJSLib.Workbook();
    wb.creator = 'UGU-AT Attendance Exporter';
    wb.created = new Date();
    wb.calcProperties.fullCalcOnLoad = true;

    const usedNames = new Set(['summary by cloverpro', 'work location']);

    // 1. Summary by CloverPro
    const sumWs = wb.addWorksheet('Summary by CloverPro', {
      views: [{ state: 'frozen', ySplit: 3 }],
    });

    const sumWidths = [
      6, 12, 24, 12, 12,
      8, 8, 8, 10,
      14, 14, 15, 13,
      13, 13, 13, 13, 13, 12, 13,
      13, 14, 12, 12, 24, 18,
    ];
    sumWs.columns = sumWidths.map((w) => ({ width: w }));

    // Row 1: Title
    sumWs.getCell('A1').value = `Summary by CloverPro — ${formatThaiMonthBE(month)}`;
    sumWs.mergeCells('A1:Z1');
    sumWs.getRow(1).height = 24;
    sumWs.getCell('A1').font = { name: 'Tahoma', size: 12, bold: true, color: { argb: 'FF1F4E78' } };
    sumWs.getCell('A1').alignment = { horizontal: 'left', vertical: 'middle' };

    // Row 2 & 3: Headers matching system Cloverpro template
    const sumRow2 = sumWs.getRow(2);
    sumRow2.values = [
      'No.', 'Team', 'Name', 'WorkDays\n(Month)', 'WorkHours',
      'OT', '', '', 'OT \n(HRs)',
      'Late (Times)\n09:00-09:15', 'Late (Times)\n09:15-09:30', 'Late (Times)\n09:30-09:45\nor more', 'ForgotScan\n(Times)',
      'Total Leave\n(Days)', 'Total Leave\n(Hours)',
      'Leave on Plan', 'Leave unplan', 'Annual Leave', 'Sick Leave', 'Personal Leave',
      'Total WorkDay', 'Total Working Hour', 'Result Hour', 'Result Day', 'Name', 'Note',
    ];
    sumRow2.height = 36;

    const sumRow3 = sumWs.getRow(3);
    sumRow3.values = [
      '', '', '', '', '',
      '1.5', '1', '3', '',
      '', '', '', '',
      '', '',
      'Holiday Leave', 'Holiday Leave', 'Errand Leave', 'Sick Leave', 'Errand Leave',
      '', '', '', '', '', 'Forget Check in - out',
    ];
    sumRow3.height = 22;

    // Merge vertical headers in Summary (rows 2-3) except F:H (OT sub-rates), P:T (leave subtitles), Z
    const verticalMergeCols = ['A', 'B', 'C', 'D', 'E', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'U', 'V', 'W', 'X', 'Y'];
    for (const col of verticalMergeCols) {
      sumWs.mergeCells(`${col}2:${col}3`);
    }
    sumWs.mergeCells('F2:H2');

    styleRange(sumWs, 2, 1, 2, 26, {
      font: EX_FONT_HEADER,
      fill: EX_FILL_NAVY,
      border: EX_BORDER_THIN,
      alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    });
    styleRange(sumWs, 3, 1, 3, 26, {
      font: EX_FONT_SUBHDR,
      fill: EX_FILL_SUBHDR,
      border: EX_BORDER_THIN,
      alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    });
    // Keep vertically merged headers styled with Navy
    for (const col of verticalMergeCols) {
      const cell = sumWs.getCell(`${col}2`);
      cell.font = EX_FONT_HEADER;
      cell.fill = EX_FILL_NAVY;
    }

    // 2. Per-employee sheets + populate Summary rows
    records.forEach((rec, idx) => {
      const sheetName = sanitizeSheetName(rec.sheetName || rec.fullName || rec.employeeCode || `Emp_${idx + 1}`, usedNames);
      const escapedSheet = sheetName.replace(/'/g, "''");
      const metrics = computeRecordExportMetrics(rec);
      const r = 4 + idx;
      const fullName = cleanStr(rec.fullName || rec.employeeCode);
      const late1 = parseNumber(rec.late1) || 0;
      const late2 = parseNumber(rec.late2) || 0;
      const late3 = parseNumber(rec.late3) || 0;
      const forgotScan = parseNumber(rec.forgotScan) || 0;
      const expectedHrs = metrics.workDays * 8;
      const hrRatio = expectedHrs > 0 ? metrics.totalWorkHours / expectedHrs : 0;
      const dayRatio = metrics.workDays > 0 ? 1 : 0;

      const sRow = sumWs.getRow(r);
      sRow.height = 22;
      sRow.getCell(1).value = idx + 1;
      sRow.getCell(2).value = cleanStr(rec.organizationTeam || rec.team || '');
      sRow.getCell(3).value = { text: fullName, hyperlink: `#'${escapedSheet}'!A1` };
      sRow.getCell(4).value = metrics.workDays;
      sRow.getCell(5).value = { formula: `'${escapedSheet}'!I37`, result: metrics.totalWorkHours };
      sRow.getCell(6).value = metrics.ot15;
      sRow.getCell(7).value = metrics.ot1;
      sRow.getCell(8).value = metrics.ot3;
      sRow.getCell(9).value = { formula: `SUM(F${r}:H${r})`, result: metrics.otTotal };
      sRow.getCell(10).value = late1;
      sRow.getCell(11).value = late2;
      sRow.getCell(12).value = late3;
      sRow.getCell(13).value = forgotScan;
      sRow.getCell(14).value = { formula: `SUM(R${r}:T${r})`, result: metrics.totalLeaveDays };
      sRow.getCell(15).value = { formula: `N${r}*8`, result: metrics.totalLeaveHours };
      sRow.getCell(16).value = { formula: `'${escapedSheet}'!U37`, result: metrics.onPlanDays };
      sRow.getCell(17).value = { formula: `'${escapedSheet}'!V37`, result: metrics.unplanDays };
      sRow.getCell(18).value = { formula: `P${r}+Q${r}`, result: metrics.annualLeaveDays };
      sRow.getCell(19).value = { formula: `'${escapedSheet}'!W37`, result: metrics.sickDays };
      sRow.getCell(20).value = { formula: `'${escapedSheet}'!X37`, result: metrics.personalDays };
      sRow.getCell(21).value = { formula: `D${r}`, result: metrics.workDays };
      sRow.getCell(22).value = { formula: `U${r}*8`, result: expectedHrs };
      sRow.getCell(23).value = { formula: `IF(V${r}>0,E${r}/V${r},0)`, result: hrRatio };
      sRow.getCell(24).value = { formula: `IF(U${r}>0,D${r}/U${r},0)`, result: dayRatio };
      sRow.getCell(25).value = fullName;
      sRow.getCell(26).value = '';

      styleRange(sumWs, r, 1, r, 26, {
        font: EX_FONT_BASE,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle' },
      });
      sRow.getCell(3).font = EX_FONT_LINK;
      sRow.getCell(3).alignment = { horizontal: 'left', vertical: 'middle' };
      sRow.getCell(25).alignment = { horizontal: 'left', vertical: 'middle' };
      sRow.getCell(5).numFmt = '0.##';
      sRow.getCell(9).numFmt = '0.##';
      sRow.getCell(23).numFmt = '0.00%';
      sRow.getCell(24).numFmt = '0.00%';

      // Build employee detail worksheet
      const ws = wb.addWorksheet(sheetName, {
        views: [{ state: 'frozen', ySplit: 5 }],
      });

      const empWidths = [
        10, 12, 6, 8, 8,
        24, 16, 16, 8, 20, 26,
        9, 9, 14, 12,
        9, 9, 14, 12, 10,
        9, 9, 9, 9,
      ];
      ws.columns = empWidths.map((w) => ({ width: w }));

      // Row 1: BACK TO link + Month
      ws.getRow(1).height = 22;
      ws.getCell('A1').value = { text: 'BACK TO ', hyperlink: `#'Summary by CloverPro'!A1` };
      ws.getCell('A1').font = EX_FONT_LINK;
      ws.getCell('C1').value = formatThaiMonthBE(month);
      ws.getCell('C1').font = EX_FONT_BOLD;

      // Row 2: SwipeCard & Full Name
      ws.getRow(2).height = 22;
      ws.getCell('A2').value = 'SwipeCard';
      ws.getCell('B2').value = cleanStr(rec.swipeCard);
      ws.getCell('C2').value = fullName;
      styleRange(ws, 2, 1, 2, 5, {
        font: EX_FONT_BOLD,
        fill: EX_FILL_META,
        border: EX_BORDER_THIN,
        alignment: { vertical: 'middle' },
      });
      ws.getCell('A2').alignment = { horizontal: 'center', vertical: 'middle' };

      // Row 3: Leave category headers in U3:X3
      ws.getRow(3).height = 20;
      ws.getCell('U3').value = 'On plan';
      ws.getCell('V3').value = 'Unplan';
      ws.getCell('W3').value = 'Sick';
      ws.getCell('X3').value = 'Personal';
      styleRange(ws, 3, 21, 3, 24, {
        font: EX_FONT_HEADER,
        fill: EX_FILL_LEAVE_HDR,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle' },
      });

      // Row 4 & 5: Merged headers matching Cloverpro system template
      ws.getRow(4).height = 22;
      ws.getRow(5).height = 22;

      ws.getCell('A4').value = 'Work Day';
      ws.getCell('B4').value = 'Date';
      ws.getCell('C4').value = 'Day';
      ws.getCell('D4').value = 'In';
      ws.getCell('E4').value = 'Out';
      ws.getCell('F4').value = 'Leave / Remark';
      ws.getCell('I4').value = 'Hour';
      ws.getCell('J4').value = 'Work Detail';
      ws.getCell('L4').value = 'Time Estimate OT';
      ws.getCell('P4').value = 'Actual OT';
      ws.getCell('T4').value = 'Working\nhour';

      ws.getCell('F5').value = 'Remark';
      ws.getCell('G5').value = 'Type';
      ws.getCell('H5').value = 'Time';
      ws.getCell('J5').value = 'Project Name';
      ws.getCell('K5').value = 'Activity';
      ws.getCell('L5').value = 'From';
      ws.getCell('M5').value = 'To';
      ws.getCell('N5').value = 'Verify by';
      ws.getCell('O5').value = 'Verify Date';
      ws.getCell('P5').value = 'From';
      ws.getCell('Q5').value = 'To';
      ws.getCell('R5').value = 'Approve by';
      ws.getCell('S5').value = 'Approve Date';
      ws.getCell('U4').value = 'On plan';
      ws.getCell('V4').value = 'Unplan';
      ws.getCell('W4').value = 'Sick';
      ws.getCell('X4').value = 'Personal';

      ['A', 'B', 'C', 'D', 'E', 'I', 'T', 'U', 'V', 'W', 'X'].forEach((col) => {
        ws.mergeCells(`${col}4:${col}5`);
      });
      ws.mergeCells('F4:H4');
      ws.mergeCells('J4:K4');
      ws.mergeCells('L4:O4');
      ws.mergeCells('P4:S4');

      styleRange(ws, 4, 1, 4, 24, {
        font: EX_FONT_HEADER,
        fill: EX_FILL_NAVY,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
      });
      styleRange(ws, 5, 1, 5, 24, {
        font: EX_FONT_SUBHDR,
        fill: EX_FILL_SUBHDR,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
      });
      // Re-apply main header colors on merged group cells
      ['A4', 'B4', 'C4', 'D4', 'E4', 'I4', 'T4'].forEach((addr) => {
        ws.getCell(addr).font = EX_FONT_HEADER;
        ws.getCell(addr).fill = EX_FILL_NAVY;
      });
      ws.getCell('L4').fill = EX_FILL_EST_OT;
      ws.getCell('P4').fill = EX_FILL_ACT_OT;
      ['U4', 'V4', 'W4', 'X4'].forEach((addr) => {
        ws.getCell(addr).font = EX_FONT_HEADER;
        ws.getCell(addr).fill = EX_FILL_LEAVE_HDR;
      });

      // Rows 6..36: Daily rows
      const days = Array.isArray(rec.days) ? rec.days : [];
      let wdCounter = 0;

      for (let i = 0; i < 31; i++) {
        const rowNum = 6 + i;
        const row = ws.getRow(rowNum);
        row.height = 20;

        if (i >= days.length) {
          styleRange(ws, rowNum, 1, rowNum, 24, {
            font: EX_FONT_BASE,
            border: EX_BORDER_THIN,
            alignment: { horizontal: 'center', vertical: 'middle' },
          });
          row.getCell(21).value = 0;
          row.getCell(22).value = 0;
          row.getCell(23).value = 0;
          row.getCell(24).value = 0;
          continue;
        }

        const d = days[i];
        const ot = d.ot || {};
        const dow = DOW_TITLE[getDayOfWeekIndex(d.date)];
        const weekend = isWeekendDate(d.date);
        const wdVal = d.workDay ? ++wdCounter : '';

        let remark = cleanStr(d.remark);
        if (ot.nextDay && !/OT\s*ข้ามวัน/i.test(remark)) {
          remark = remark ? `${remark}\nOT ข้ามวัน` : 'OT ข้ามวัน';
        }

        const lt = normalizeLeaveType(d.leaveType);
        const lh = parseNumber(d.leaveHours);
        const lTime = cleanStr(d.leaveTime);
        let leaveTimeDisplay = '';
        if (lh !== null && lh > 0) {
          leaveTimeDisplay = `${formatHours(lh)} ชม.${lTime ? ` · ${lTime}` : ''}`;
        } else if (lTime) {
          leaveTimeDisplay = lTime;
        }

        const wh = parseNumber(d.hours);
        const oh = parseNumber(ot.hours);
        const leaveFrac = lh !== null && lh > 0 ? round6(lh / 8) : (lt ? 1 : 0);

        row.getCell(1).value = wdVal;
        const dtObj = makeUtcDateObj(d.date);
        row.getCell(2).value = dtObj || d.date;
        row.getCell(3).value = dow;
        row.getCell(4).value = timeToExcelFraction(d.from);
        row.getCell(5).value = timeToExcelFraction(d.to);
        row.getCell(6).value = remark;
        row.getCell(7).value = lt;
        row.getCell(8).value = leaveTimeDisplay;
        row.getCell(9).value = wh !== null && wh > 0 ? round6(wh) : null;
        row.getCell(10).value = cleanStr(d.project);
        row.getCell(11).value = cleanStr(d.activity);
        row.getCell(12).value = timeToExcelFraction(ot.estimateFrom);
        row.getCell(13).value = timeToExcelFraction(ot.estimateTo);
        row.getCell(14).value = cleanStr(ot.verifyBy);
        row.getCell(15).value = makeUtcDateObj(ot.verifyDate) || cleanStr(ot.verifyDate) || null;
        row.getCell(16).value = timeToExcelFraction(ot.actualFrom);
        row.getCell(17).value = timeToExcelFraction(ot.actualTo);
        row.getCell(18).value = cleanStr(ot.approveBy);
        row.getCell(19).value = makeUtcDateObj(ot.approveDate) || cleanStr(ot.approveDate) || null;
        row.getCell(20).value = oh !== null && oh > 0 ? round6(oh) : null;
        row.getCell(21).value = lt === 'On plan Leave' ? leaveFrac : 0;
        row.getCell(22).value = lt === 'Unplan Leave' ? leaveFrac : 0;
        row.getCell(23).value = lt === 'Sick Leave' ? leaveFrac : 0;
        row.getCell(24).value = lt === 'Persional Leave' ? leaveFrac : 0;

        const rowFill = lt ? EX_FILL_LEAVE_ROW : (weekend ? EX_FILL_WEEKEND : undefined);
        styleRange(ws, rowNum, 1, rowNum, 24, {
          font: EX_FONT_BASE,
          fill: rowFill,
          border: EX_BORDER_THIN,
          alignment: { horizontal: 'center', vertical: 'middle' },
        });

        row.getCell(2).numFmt = 'dd/mm/yyyy';
        [4, 5, 12, 13, 16, 17].forEach((c) => { row.getCell(c).numFmt = 'hh:mm'; });
        [15, 19].forEach((c) => { row.getCell(c).numFmt = 'dd/mm/yyyy'; });
        [6, 10, 11].forEach((c) => {
          row.getCell(c).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        });
      }

      // Row 37: Total Hour.
      const totRow = ws.getRow(37);
      totRow.height = 24;
      totRow.getCell(1).value = 'Total  Hour.';
      totRow.getCell(9).value = { formula: 'SUM(I6:I36)', result: metrics.totalWorkHours };
      totRow.getCell(20).value = { formula: 'SUM(T6:T36)', result: metrics.otTotal };
      totRow.getCell(21).value = { formula: 'SUM(U6:U36)', result: metrics.onPlanDays };
      totRow.getCell(22).value = { formula: 'SUM(V6:V36)', result: metrics.unplanDays };
      totRow.getCell(23).value = { formula: 'SUM(W6:W36)', result: metrics.sickDays };
      totRow.getCell(24).value = { formula: 'SUM(X6:X36)', result: metrics.personalDays };
      styleRange(ws, 37, 1, 37, 24, {
        font: EX_FONT_BOLD,
        fill: EX_FILL_TOTAL,
        border: EX_BORDER_TOTAL,
        alignment: { horizontal: 'center', vertical: 'middle' },
      });
      totRow.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' };
      totRow.getCell(9).numFmt = '0.00';
      totRow.getCell(20).numFmt = '0.00';

      // Row 39: คิดฐาน10 (matches system template footer)
      ws.getRow(39).height = 20;
      ws.getCell('I39').value = 'คิดฐาน10';
      ws.getCell('I39').font = EX_FONT_BOLD;
      ws.getCell('J39').value = 0;
      ws.getCell('J39').font = EX_FONT_BASE;
    });

    // 3. Work Location sheet (all days)
    if (options && options.includeWorkLocation !== false) {
      addExcelJSWorkLocationSheet(wb, records);
    }

    return wb;
  }

  function buildTechsoftExcelJSWorkbook(ExcelJSLib, record, month, options) {
    const wb = new ExcelJSLib.Workbook();
    wb.creator = 'UGU-AT Attendance Exporter';
    wb.created = new Date();
    wb.calcProperties.fullCalcOnLoad = true;

    const days = Array.isArray(record.days) ? record.days : [];
    const metrics = computeRecordExportMetrics(record);
    const shortMon = formatShortMonthYY(month);
    const thaiMon = formatThaiMonthBE(month);
    const fullName = cleanStr(record.fullName || record.employeeCode);
    const position = cleanStr(record.position);
    const empCode = cleanStr(record.employeeCode);
    const usedNames = new Set(['work location']);

    // 1. Time Sheet
    const tsWs = wb.addWorksheet(sanitizeSheetName(`Time Sheet ${shortMon}`, usedNames), {
      views: [{ state: 'frozen', ySplit: 9 }],
    });
    tsWs.columns = [
      { width: 13 }, { width: 7 }, { width: 9 }, { width: 9 },
      { width: 22 }, { width: 32 }, { width: 9 }, { width: 32 },
    ];

    tsWs.mergeCells('A1:H1');
    tsWs.getCell('A1').value = 'TIME SHEET';
    tsWs.getRow(1).height = 28;
    tsWs.getCell('A1').font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    tsWs.getCell('A1').fill = EX_FILL_NAVY;
    tsWs.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    const metaRows = [
      [3, 'Month', thaiMon],
      [4, 'Name', fullName],
      [5, 'Position', position],
      [6, 'Employee Code', empCode],
    ];
    for (const [rNum, label, val] of metaRows) {
      tsWs.getRow(rNum).height = 20;
      tsWs.getCell(`A${rNum}`).value = label;
      tsWs.getCell(`B${rNum}`).value = val;
      tsWs.mergeCells(`B${rNum}:D${rNum}`);
      tsWs.getCell(`A${rNum}`).font = EX_FONT_BOLD;
      tsWs.getCell(`A${rNum}`).fill = EX_FILL_META;
      tsWs.getCell(`B${rNum}`).font = EX_FONT_BASE;
      styleRange(tsWs, rNum, 1, rNum, 4, { border: EX_BORDER_THIN, alignment: { vertical: 'middle' } });
    }

    const tsHdr = tsWs.getRow(9);
    tsHdr.height = 24;
    tsHdr.values = ['Date', 'Day', 'From', 'To', 'Project', 'Activity', 'Hours', 'Remark'];
    styleRange(tsWs, 9, 1, 9, 8, {
      font: EX_FONT_HEADER,
      fill: EX_FILL_NAVY,
      border: EX_BORDER_THIN,
      alignment: { horizontal: 'center', vertical: 'middle' },
    });

    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      const rNum = 10 + i;
      const row = tsWs.getRow(rNum);
      row.height = 20;

      const dow = DOW_UPPER[getDayOfWeekIndex(d.date)];
      const weekend = isWeekendDate(d.date);
      const lt = normalizeLeaveType(d.leaveType);
      const lh = parseNumber(d.leaveHours);
      const lTime = cleanStr(d.leaveTime);
      const project = lt === 'Absence' ? 'Absence' : cleanStr(d.project);
      const wh = parseNumber(d.hours);

      const remarkParts = [];
      if (lt) {
        const hrsVal = lh !== null && lh > 0 ? formatHours(lh) : '8';
        remarkParts.push(`${lt} (${hrsVal} ชม.)${lTime ? ` ${lTime}` : ''}`);
      }
      if (cleanStr(d.remark)) remarkParts.push(cleanStr(d.remark));

      row.getCell(1).value = makeUtcDateObj(d.date) || d.date;
      row.getCell(2).value = dow;
      row.getCell(3).value = formatTimeDot(d.from);
      row.getCell(4).value = formatTimeDot(d.to);
      row.getCell(5).value = project;
      row.getCell(6).value = cleanStr(d.activity);
      row.getCell(7).value = wh !== null && wh > 0 ? round6(wh) : null;
      row.getCell(8).value = remarkParts.join('\n');

      const fill = lt ? EX_FILL_LEAVE_ROW : (weekend ? EX_FILL_WEEKEND : undefined);
      styleRange(tsWs, rNum, 1, rNum, 8, {
        font: EX_FONT_BASE,
        fill,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle' },
      });
      row.getCell(1).numFmt = 'dd/mm/yyyy';
      row.getCell(5).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      row.getCell(6).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      row.getCell(8).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      if (lt) row.getCell(8).font = EX_FONT_RED;
    }

    const lastDayRow = 9 + days.length;
    const totRowNum = lastDayRow + 1;
    const totRow = tsWs.getRow(totRowNum);
    totRow.height = 24;
    totRow.getCell(1).value = 'Total';
    totRow.getCell(7).value = { formula: `SUM(G10:G${lastDayRow})`, result: metrics.totalWorkHours };
    styleRange(tsWs, totRowNum, 1, totRowNum, 8, {
      font: EX_FONT_BOLD,
      fill: EX_FILL_TOTAL,
      border: EX_BORDER_TOTAL,
      alignment: { horizontal: 'center', vertical: 'middle' },
    });
    totRow.getCell(7).numFmt = '0.00';

    const summaryLines = [
      ['Working Days (8h)', metrics.workingDays8h],
      ['Annual Leave', metrics.annualLeaveDays],
      ['Sick Leave', metrics.sickDays],
      ['Absence', metrics.absenceDays],
    ];
    summaryLines.forEach(([label, val], idx) => {
      const rNum = totRowNum + 1 + idx;
      tsWs.getRow(rNum).height = 20;
      tsWs.getCell(`C${rNum}`).value = label;
      tsWs.getCell(`D${rNum}`).value = val;
      tsWs.getCell(`C${rNum}`).font = EX_FONT_BOLD;
      tsWs.getCell(`D${rNum}`).font = EX_FONT_BASE;
      tsWs.getCell(`D${rNum}`).alignment = { horizontal: 'center', vertical: 'middle' };
    });

    const sigRow = totRowNum + 9;
    tsWs.getCell(`A${sigRow}`).value = `_______${fullName}_________________`;
    tsWs.getCell(`A${sigRow}`).font = EX_FONT_BASE;

    // 2. Est.OT Sheet
    const otWs = wb.addWorksheet(sanitizeSheetName(`Est.OT ${shortMon}`, usedNames), {
      views: [{ state: 'frozen', ySplit: 9 }],
    });
    otWs.columns = [
      { width: 13 }, { width: 7 }, { width: 10 }, { width: 10 }, { width: 14 }, { width: 13 },
      { width: 11 }, { width: 11 }, { width: 14 }, { width: 13 },
      { width: 20 }, { width: 28 }, { width: 10 },
    ];

    otWs.mergeCells('A1:M1');
    otWs.getCell('A1').value = 'ESTIMATE & ACTUAL OT';
    otWs.getRow(1).height = 28;
    otWs.getCell('A1').font = { name: 'Tahoma', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
    otWs.getCell('A1').fill = EX_FILL_NAVY;
    otWs.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };

    for (const [rNum, label, val] of metaRows) {
      otWs.getRow(rNum).height = 20;
      otWs.getCell(`A${rNum}`).value = label;
      otWs.getCell(`B${rNum}`).value = val;
      otWs.mergeCells(`B${rNum}:D${rNum}`);
      otWs.getCell(`A${rNum}`).font = EX_FONT_BOLD;
      otWs.getCell(`A${rNum}`).fill = EX_FILL_META;
      otWs.getCell(`B${rNum}`).font = EX_FONT_BASE;
      styleRange(otWs, rNum, 1, rNum, 4, { border: EX_BORDER_THIN, alignment: { vertical: 'middle' } });
    }

    const otHdr = otWs.getRow(9);
    otHdr.height = 24;
    otHdr.values = [
      'Date', 'Day', 'Est. From', 'Est. To', 'Verify by', 'Verify Date',
      'Actual From', 'Actual To', 'Approve by', 'Approve Date',
      'Project', 'Activity', 'OT Hours',
    ];
    styleRange(otWs, 9, 1, 9, 13, {
      font: EX_FONT_HEADER,
      fill: EX_FILL_NAVY,
      border: EX_BORDER_THIN,
      alignment: { horizontal: 'center', vertical: 'middle', wrapText: true },
    });

    for (let i = 0; i < days.length; i++) {
      const d = days[i];
      const rNum = 10 + i;
      const row = otWs.getRow(rNum);
      row.height = 20;

      const dow = DOW_UPPER[getDayOfWeekIndex(d.date)];
      const weekend = isWeekendDate(d.date);
      const ot = d.ot || {};
      const oh = parseNumber(ot.hours);
      let otAct = cleanStr(ot.activity);
      if (ot.nextDay && !/OT\s*ข้ามวัน/i.test(otAct)) {
        otAct = otAct ? `${otAct}\nOTข้ามวัน` : 'OTข้ามวัน';
      }

      row.getCell(1).value = makeUtcDateObj(d.date) || d.date;
      row.getCell(2).value = dow;
      row.getCell(3).value = formatTimeDot(ot.estimateFrom);
      row.getCell(4).value = formatTimeDot(ot.estimateTo);
      row.getCell(5).value = cleanStr(ot.verifyBy);
      row.getCell(6).value = formatDateDMY(ot.verifyDate);
      row.getCell(7).value = formatTimeDot(ot.actualFrom);
      row.getCell(8).value = formatTimeDot(ot.actualTo);
      row.getCell(9).value = cleanStr(ot.approveBy);
      row.getCell(10).value = formatDateDMY(ot.approveDate);
      row.getCell(11).value = cleanStr(ot.project);
      row.getCell(12).value = otAct;
      row.getCell(13).value = oh !== null && oh > 0 ? round6(oh) : null;

      styleRange(otWs, rNum, 1, rNum, 13, {
        font: EX_FONT_BASE,
        fill: weekend ? EX_FILL_WEEKEND : undefined,
        border: EX_BORDER_THIN,
        alignment: { horizontal: 'center', vertical: 'middle' },
      });
      row.getCell(1).numFmt = 'dd/mm/yyyy';
      row.getCell(11).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
      row.getCell(12).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    }

    const otTotRow = otWs.getRow(totRowNum);
    otTotRow.height = 24;
    otTotRow.getCell(1).value = 'Total';
    otTotRow.getCell(13).value = { formula: `SUM(M10:M${lastDayRow})`, result: metrics.otTotal };
    styleRange(otWs, totRowNum, 1, totRowNum, 13, {
      font: EX_FONT_BOLD,
      fill: EX_FILL_TOTAL,
      border: EX_BORDER_TOTAL,
      alignment: { horizontal: 'center', vertical: 'middle' },
    });
    otTotRow.getCell(13).numFmt = '0.00';

    // 3. Work Location Sheet (all days)
    if (options && options.includeWorkLocation !== false) {
      addExcelJSWorkLocationSheet(wb, [record]);
    }

    return wb;
  }

  function workbookToBlob(xlsx, wb) {
    const out = xlsx.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  async function buildWorkbookArrayBuffer({ vendor, month, records, includeWorkLocation }) {
    const opts = { includeWorkLocation: includeWorkLocation !== false };
    const ExcelJSLib = getExcelJS();
    if (ExcelJSLib) {
      const wb =
        vendor === 'cloverpro'
          ? buildCloverproExcelJSWorkbook(ExcelJSLib, records, month, opts)
          : buildTechsoftExcelJSWorkbook(ExcelJSLib, records[0], month, opts);
      return await wb.xlsx.writeBuffer();
    }

    const xlsx = getXLSX();
    if (!xlsx) {
      throw new Error('ไม่สามารถโหลดไลบรารี ExcelJS / SheetJS ได้');
    }
    const wb =
      vendor === 'cloverpro'
        ? buildCloverproWorkbook(xlsx, records, month, opts)
        : buildTechsoftWorkbook(xlsx, records[0], month, opts);
    return xlsx.write(wb, { bookType: 'xlsx', type: 'array' });
  }

  async function exportAttendanceRecords({ vendor, month, records, includeWorkLocation }) {
    if (!records || !records.length) {
      throw new Error('ไม่มีข้อมูลพนักงานสำหรับ Export');
    }

    const safeMonth = cleanStr(month) || getActiveMonth();
    const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

    if (vendor === 'cloverpro') {
      const buf = await buildWorkbookArrayBuffer({ vendor, month: safeMonth, records, includeWorkLocation });
      const filename =
        records.length === 1
          ? `Cloverpro_${safeMonth}_${cleanStr(records[0].employeeCode || 'attendance')}.xlsx`
          : `Cloverpro_Attendance_${safeMonth}.xlsx`;
      downloadBlob(new Blob([buf], { type: xlsxMime }), filename);
      return { filename, count: records.length };
    }

    // Techsoft single
    if (records.length === 1) {
      const rec = records[0];
      const buf = await buildWorkbookArrayBuffer({ vendor, month: safeMonth, records: [rec], includeWorkLocation });
      const filename = `Techsoft_${safeMonth}_${cleanStr(rec.employeeCode || 'attendance')}.xlsx`;
      downloadBlob(new Blob([buf], { type: xlsxMime }), filename);
      return { filename, count: 1 };
    }

    // Multiple Techsoft records: package into ZIP if JSZip is loaded on the page
    const JSZipLib = typeof window !== 'undefined' ? window.JSZip : null;
    if (JSZipLib) {
      const zip = new JSZipLib();
      const folder = zip.folder('Techsoft');
      for (const rec of records) {
        const buf = await buildWorkbookArrayBuffer({ vendor, month: safeMonth, records: [rec], includeWorkLocation });
        const fname = `Techsoft_${safeMonth}_${cleanStr(rec.employeeCode || rec.fullName || 'attendance')}.xlsx`;
        folder.file(fname, buf);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const filename = `Techsoft_Attendance_${safeMonth}.zip`;
      downloadBlob(zipBlob, filename);
      return { filename, count: records.length };
    }

    // Fallback: download individual .xlsx files
    for (const rec of records) {
      const buf = await buildWorkbookArrayBuffer({ vendor, month: safeMonth, records: [rec], includeWorkLocation });
      const filename = `Techsoft_${safeMonth}_${cleanStr(rec.employeeCode || 'attendance')}.xlsx`;
      downloadBlob(new Blob([buf], { type: xlsxMime }), filename);
    }
    return { filename: `${records.length} ไฟล์ (.xlsx)`, count: records.length };
  }

  // =========================================================================
  // 4. API Layer
  // =========================================================================

  async function apiGetAttendance(month) {
    const res = await fetch(`/api/attendance?month=${encodeURIComponent(month)}`, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`โหลดข้อมูล Attendance ไม่สำเร็จ (HTTP ${res.status})`);
    }
    return res.json();
  }

  async function apiPostAttendance({ employeeCode, base, data, savedDate }) {
    const body = { employeeCode, base, data };
    if (savedDate) body.savedDate = savedDate;

    const res = await fetch('/api/attendance', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });

    let payload = null;
    try {
      payload = await res.json();
    } catch (_) {
      payload = null;
    }

    if (!res.ok) {
      const msg = (payload && (payload.error || payload.message)) || `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.payload = payload;
      throw err;
    }
    return payload;
  }

  function createBlankAttendanceRecord({ employeeCode, memberId, vendor, month, fullName, position, swipeCard, organizationTeam }) {
    const safeMonth = /^\d{4}-\d{2}$/.test(cleanStr(month)) ? cleanStr(month) : getActiveMonth();
    const [y, mo] = safeMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const days = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${y}-${pad2(mo)}-${pad2(d)}`;
      const weekend = isWeekendDate(date);
      days.push({
        date,
        from: '',
        to: '',
        workCalc: 'auto',
        hours: '',
        breakStart: '12:30',
        breakEnd: '13:30',
        workLocation: '',
        workDay: false,
        project: '',
        activity: '',
        remark: '',
        leaveType: '',
        leaveTime: '',
        leaveHours: '',
        ot: {
          estimateFrom: '',
          estimateTo: '',
          actualFrom: '',
          actualTo: '',
          verifyBy: '',
          verifyDate: '',
          approveBy: '',
          approveDate: '',
          calculation: 'auto',
          hours: '',
          breakMinutes: '0',
          nextDay: false,
          rate: weekend ? '1' : '1.5',
          holiday: weekend,
          project: '',
          activity: '',
        },
      });
    }
    return {
      employeeCode: cleanStr(employeeCode),
      memberId: cleanStr(memberId),
      vendor: cleanStr(vendor) || getActiveVendor() || 'cloverpro',
      month: safeMonth,
      fullName: cleanStr(fullName) || cleanStr(employeeCode),
      position: cleanStr(position),
      swipeCard: cleanStr(swipeCard),
      organizationTeam: cleanStr(organizationTeam),
      late1: '0',
      late2: '0',
      late3: '0',
      forgotScan: '0',
      revision: 'seed',
      days,
    };
  }

  function findRecordForEmployee(apiData, employeeCode, month) {
    const records = apiData.records || [];
    const existing = records.find((r) => normalizeCode(r.employeeCode) === normalizeCode(employeeCode));
    if (existing) return existing;

    const member = (apiData.members || []).find(
      (m) => normalizeCode(m.employeeCode || m.code || m.id) === normalizeCode(employeeCode)
    );
    const opts = {
      employeeCode,
      memberId: member?.id || member?.memberId || '',
      vendor: member?.vendor || getActiveVendor(),
      month,
      fullName: member?.fullName || member?.displayName || member?.name || '',
      position: member?.position || '',
      swipeCard: member?.swipeCard || '',
      organizationTeam: member?.organizationTeam || member?.team || '',
    };
    if (window.UATAttendanceRules && typeof window.UATAttendanceRules.blank === 'function') {
      try {
        return window.UATAttendanceRules.blank(opts);
      } catch (_) {
        // Fallback to local blank record builder if site's blank() signature differs
      }
    }
    return createBlankAttendanceRecord(opts);
  }

  // =========================================================================
  // 5. DOM Helpers & Page State
  // =========================================================================

  function getActiveMonth() {
    const el = document.querySelector('#att-month');
    if (el && el.value) {
      const val = cleanStr(el.value);
      if (/^\d{4}-\d{2}$/.test(val)) return val;
      const parsed = parseMonthLabel(val);
      if (parsed) return parsed;
    }
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
  }

  function getActivePersonCode() {
    const el = document.querySelector('#att-person');
    return el ? el.value : '';
  }

  function getActiveVendor() {
    const activeTab = document.querySelector('[data-att-vendor][aria-selected="true"]');
    return activeTab ? activeTab.getAttribute('data-att-vendor') : 'cloverpro';
  }

  function getPagePersonOptions() {
    const sel = document.querySelector('#att-person');
    if (!sel) return [];
    return Array.from(sel.options).map((o) => ({
      code: o.value,
      label: o.textContent.trim(),
    }));
  }

  function refreshPageAfterImport(targetMonth, targetPersonCode, targetVendor) {
    const activeVendor = getActiveVendor();
    if (targetVendor && targetVendor !== activeVendor) {
      const tab = document.querySelector(`[data-att-vendor="${targetVendor}"]`);
      if (tab) tab.click();
    }

    const monthEl = document.querySelector('#att-month');
    let triggered = false;
    if (monthEl && targetMonth && monthEl.value !== targetMonth) {
      monthEl.value = targetMonth;
      monthEl.dispatchEvent(new Event('change', { bubbles: true }));
      triggered = true;
    }

    const personEl = document.querySelector('#att-person');
    if (personEl && targetPersonCode && personEl.value !== targetPersonCode) {
      const hasOpt = Array.from(personEl.options).some((o) => o.value === targetPersonCode);
      if (hasOpt) {
        personEl.value = targetPersonCode;
        personEl.dispatchEvent(new Event('change', { bubbles: true }));
        triggered = true;
      }
    }

    if (!triggered) {
      const reloadBtn = document.querySelector('#att-reload');
      if (reloadBtn) reloadBtn.click();
    } else {
      // Ensure reload after month/person change settles
      setTimeout(() => {
        const personEl2 = document.querySelector('#att-person');
        if (personEl2 && targetPersonCode && personEl2.value !== targetPersonCode) {
          const hasOpt = Array.from(personEl2.options).some((o) => o.value === targetPersonCode);
          if (hasOpt) {
            personEl2.value = targetPersonCode;
            personEl2.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }, 600);
    }
  }

  // =========================================================================
  // 6. Preview Modal UI
  // =========================================================================

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${BTN_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #0f766e;
        color: #ffffff;
        border: 1px solid #0d9488;
        font-weight: 600;
        cursor: pointer;
        transition: filter 0.15s ease, transform 0.1s ease;
      }
      #${BTN_ID}:hover { filter: brightness(1.08); }
      #${BTN_ID}:active { transform: translateY(1px); }

      #${EXPORT_BTN_ID} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #1d4ed8;
        color: #ffffff;
        border: 1px solid #2563eb;
        font-weight: 600;
        cursor: pointer;
        transition: filter 0.15s ease, transform 0.1s ease;
      }
      #${EXPORT_BTN_ID}:hover { filter: brightness(1.08); }
      #${EXPORT_BTN_ID}:active { transform: translateY(1px); }

      #${MODAL_ID},
      #${EXPORT_MODAL_ID} {
        position: fixed;
        inset: 0;
        z-index: 99999;
        background: rgba(15, 23, 42, 0.58);
        backdrop-filter: blur(3px);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        font-family: inherit;
      }
      #${MODAL_ID} *,
      #${EXPORT_MODAL_ID} * { box-sizing: border-box; }
      .ugu-imp-dialog {
        background: var(--surface, #ffffff);
        color: var(--text, #0f172a);
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 14px;
        width: min(1160px, 96vw);
        max-height: 92vh;
        display: flex;
        flex-direction: column;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
        overflow: hidden;
      }
      .ugu-imp-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 20px;
        border-bottom: 1px solid var(--border, #e2e8f0);
        gap: 12px;
      }
      .ugu-imp-title {
        font-size: 16px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .ugu-imp-badge {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }
      .ugu-imp-badge-cloverpro { background: #dbeafe; color: #1d4ed8; }
      .ugu-imp-badge-techsoft { background: #ede9fe; color: #6d28d9; }
      .ugu-imp-badge-month { background: #dcfce7; color: #15803d; }

      .ugu-imp-close {
        background: transparent;
        border: 1px solid var(--border, #cbd5e1);
        color: inherit;
        border-radius: 8px;
        width: 32px;
        height: 32px;
        font-size: 18px;
        cursor: pointer;
        line-height: 1;
      }
      .ugu-imp-close:hover { background: rgba(148, 163, 184, 0.16); }

      .ugu-imp-body {
        padding: 16px 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .ugu-imp-banner {
        padding: 10px 14px;
        border-radius: 10px;
        font-size: 13px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .ugu-imp-banner-warn {
        background: #fef3c7;
        color: #92400e;
        border: 1px solid #f59e0b;
      }
      .ugu-imp-banner-err {
        background: #fee2e2;
        color: #991b1b;
        border: 1px solid #ef4444;
      }
      .ugu-imp-banner-ok {
        background: #dcfce7;
        color: #166534;
        border: 1px solid #22c55e;
      }

      .ugu-imp-controls {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 10px;
        padding: 12px;
        border-radius: 10px;
        background: rgba(148, 163, 184, 0.08);
        border: 1px solid var(--border, #e2e8f0);
      }
      .ugu-imp-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
      }
      .ugu-imp-field label { font-weight: 600; opacity: 0.85; }
      .ugu-imp-field select,
      .ugu-imp-field input[type="month"] {
        padding: 6px 10px;
        border-radius: 8px;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--surface, #ffffff);
        color: inherit;
        font-size: 13px;
      }
      .ugu-imp-month-pair {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 88px;
        gap: 6px;
        width: 100%;
      }
      .ugu-imp-month-pair select {
        min-width: 0;
        width: 100%;
      }
      #${MODAL_ID} .ugu-imp-hidden,
      #${EXPORT_MODAL_ID} .ugu-imp-hidden,
      #${MODAL_ID} .ugu-imp-options label.ugu-imp-hidden,
      #${EXPORT_MODAL_ID} .ugu-imp-options label.ugu-imp-hidden,
      .ugu-imp-hidden {
        display: none !important;
      }

      .ugu-imp-options {
        display: flex;
        flex-wrap: wrap;
        gap: 14px;
        font-size: 13px;
        align-items: center;
      }
      #${MODAL_ID} .ugu-imp-options label,
      #${EXPORT_MODAL_ID} .ugu-imp-options label {
        display: inline-flex !important;
        flex-direction: row !important;
        align-items: center !important;
        gap: 8px !important;
        width: auto !important;
        margin: 0 !important;
        padding: 0 !important;
        white-space: nowrap !important;
        font-weight: 500;
        cursor: pointer;
        user-select: none;
      }
      #${MODAL_ID} .ugu-imp-options input[type="checkbox"],
      #${EXPORT_MODAL_ID} .ugu-imp-options input[type="checkbox"] {
        width: 16px !important;
        min-width: 16px !important;
        max-width: 16px !important;
        height: 16px !important;
        min-height: 16px !important;
        margin: 0 !important;
        padding: 0 !important;
        flex: 0 0 auto !important;
      }

      .ugu-imp-stats {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 8px;
      }
      .ugu-imp-stat {
        padding: 10px 12px;
        border-radius: 10px;
        border: 1px solid var(--border, #e2e8f0);
        background: rgba(148, 163, 184, 0.05);
      }
      .ugu-imp-stat-label { font-size: 11px; opacity: 0.72; }
      .ugu-imp-stat-val { font-size: 17px; font-weight: 700; margin-top: 2px; }

      .ugu-imp-table-wrap {
        border: 1px solid var(--border, #e2e8f0);
        border-radius: 10px;
        overflow: auto;
        max-height: 360px;
      }
      .ugu-imp-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
        white-space: nowrap;
      }
      .ugu-imp-table th {
        position: sticky;
        top: 0;
        background: var(--surface, #f8fafc);
        border-bottom: 1px solid var(--border, #cbd5e1);
        padding: 8px 10px;
        text-align: left;
        font-weight: 700;
        z-index: 1;
      }
      .ugu-imp-table td {
        padding: 6px 10px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.2);
        vertical-align: top;
      }
      .ugu-imp-table td.wrap {
        white-space: normal;
        max-width: 220px;
        word-break: break-word;
      }
      .ugu-imp-row-import { background: rgba(16, 185, 129, 0.06); }
      .ugu-imp-row-overwrite { background: rgba(59, 130, 246, 0.07); }
      .ugu-imp-row-clear { background: rgba(239, 68, 68, 0.06); }
      .ugu-imp-row-skip { opacity: 0.55; }
      .ugu-imp-row-empty { opacity: 0.45; }

      .ugu-imp-pill {
        display: inline-block;
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }
      .ugu-imp-pill-import { background: #dcfce7; color: #166534; }
      .ugu-imp-pill-overwrite { background: #dbeafe; color: #1e40af; }
      .ugu-imp-pill-clear { background: #fee2e2; color: #991b1b; }
      .ugu-imp-pill-skip { background: #e2e8f0; color: #475569; }
      .ugu-imp-pill-empty { background: #f1f5f9; color: #64748b; }

      .ugu-imp-progress-wrap {
        display: none;
        flex-direction: column;
        gap: 6px;
        padding: 10px 14px;
        border-radius: 10px;
        border: 1px solid var(--border, #cbd5e1);
        background: rgba(14, 165, 233, 0.08);
      }
      .ugu-imp-progress-wrap.active { display: flex; }
      .ugu-imp-progress-bar {
        width: 100%;
        height: 10px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.25);
        overflow: hidden;
      }
      .ugu-imp-progress-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #0d9488, #0284c7);
        transition: width 0.2s ease;
      }

      .ugu-imp-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        padding: 12px 20px;
        border-top: 1px solid var(--border, #e2e8f0);
      }
      .ugu-imp-btn {
        padding: 8px 16px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        border: 1px solid var(--border, #cbd5e1);
        background: var(--surface, #ffffff);
        color: inherit;
      }
      .ugu-imp-btn-primary {
        background: #0f766e;
        color: #ffffff;
        border-color: #0d9488;
      }
      .ugu-imp-btn-primary:hover { filter: brightness(1.08); }
      .ugu-imp-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    `;
    document.head.appendChild(style);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildMonthYearSelectHtml(prefix) {
    return `
      <div class="ugu-imp-month-pair">
        <select id="${prefix}-month-sel" aria-label="เดือน"></select>
        <select id="${prefix}-year-sel" aria-label="ปี"></select>
      </div>
    `;
  }

  function initMonthYearSelects(container, prefix, initialMonth, onChange) {
    const elMonth = container.querySelector(`#${prefix}-month-sel`);
    const elYear = container.querySelector(`#${prefix}-year-sel`);
    const nowYear = new Date().getFullYear();

    elMonth.innerHTML = '';
    THAI_MONTH_NAMES_FULL.forEach((name, idx) => {
      const opt = document.createElement('option');
      opt.value = pad2(idx + 1);
      opt.textContent = `${pad2(idx + 1)} · ${name}`;
      elMonth.appendChild(opt);
    });

    function ensureYearOption(y) {
      const yStr = String(y);
      if (!Array.from(elYear.options).some((o) => o.value === yStr)) {
        const opt = document.createElement('option');
        opt.value = yStr;
        opt.textContent = yStr;
        elYear.appendChild(opt);
      }
    }

    elYear.innerHTML = '';
    for (let y = nowYear - 3; y <= nowYear + 2; y++) {
      ensureYearOption(y);
    }

    function setValue(ym) {
      const m = /^\d{4}-\d{2}$/.test(cleanStr(ym)) ? cleanStr(ym) : getActiveMonth();
      const [yStr, moStr] = m.split('-');
      ensureYearOption(Number(yStr));
      elYear.value = yStr;
      elMonth.value = moStr;
    }

    function getValue() {
      return `${elYear.value}-${elMonth.value}`;
    }

    setValue(initialMonth);
    const handle = () => onChange(getValue());
    elMonth.addEventListener('change', handle);
    elYear.addEventListener('change', handle);

    return { setValue, getValue, elMonth, elYear };
  }

  function closeModal() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.remove();
  }

  function matchEntryToMember(entry, members, activePersonCode) {
    if (!members || !members.length) return activePersonCode;

    // 1. Match by employeeCode
    if (entry.employeeCode) {
      const m = members.find((x) => normalizeCode(x.employeeCode) === normalizeCode(entry.employeeCode));
      if (m) return m.employeeCode;
    }
    // 2. Match by swipeCard
    if (entry.swipeCard) {
      const m = members.find((x) => cleanStr(x.swipeCard) === cleanStr(entry.swipeCard));
      if (m) return m.employeeCode;
    }
    // 3. Match by fullName
    if (entry.fullName) {
      const target = normalizeName(entry.fullName);
      const m = members.find(
        (x) =>
          normalizeName(x.fullName) === target ||
          normalizeName(x.name) === target ||
          target.includes(normalizeName(x.name || '___'))
      );
      if (m) return m.employeeCode;
    }
    return activePersonCode || members[0].employeeCode;
  }

  async function openPreviewModal(fileName, parsedResult) {
    closeModal();
    injectStyles();

    const activeMonth = getActiveMonth();
    const activePersonCode = getActivePersonCode();

    // Pick initial entry that best matches the active person on screen
    let selectedEntryIdx = 0;
    const pagePersons = getPagePersonOptions();
    const activePersonOpt = pagePersons.find((p) => p.code === activePersonCode);
    if (parsedResult.entries.length > 1 && activePersonOpt) {
      const idx = parsedResult.entries.findIndex(
        (e) =>
          (e.employeeCode && normalizeCode(e.employeeCode) === normalizeCode(activePersonCode)) ||
          (e.fullName && normalizeName(activePersonOpt.label).includes(normalizeName(e.fullName).split(' ')[0]))
      );
      if (idx >= 0) selectedEntryIdx = idx;
    }

    let state = {
      entryIdx: selectedEntryIdx,
      targetMonth: parsedResult.entries[selectedEntryIdx].month || activeMonth,
      targetEmployeeCode: activePersonCode,
      overwriteExisting: true,
      stripDash: true,
      updateHeader: true,
      stampSavedDate: true,
      apiCache: {}, // month -> apiData
      busy: false,
      lastMerge: null,
    };

    const overlay = document.createElement('div');
    overlay.id = MODAL_ID;
    overlay.innerHTML = `
      <div class="ugu-imp-dialog" role="dialog" aria-modal="true">
        <div class="ugu-imp-header">
          <div class="ugu-imp-title">
            <span>📥 Import Excel Attendance</span>
            <span class="ugu-imp-badge ugu-imp-badge-${parsedResult.vendor}">${parsedResult.vendor}</span>
            <span style="font-size:12px;font-weight:500;opacity:0.75;">${escapeHtml(fileName)}</span>
          </div>
          <button type="button" class="ugu-imp-close" title="ปิด">&times;</button>
        </div>
        <div class="ugu-imp-body">
          <div id="ugu-imp-alerts"></div>
          <div class="ugu-imp-controls">
            <div class="ugu-imp-field">
              <label>ชีต / พนักงานในไฟล์ Excel</label>
              <select id="ugu-imp-entry-sel"></select>
            </div>
            <div class="ugu-imp-field">
              <label>เดือนปลายทางที่จะบันทึก</label>
              ${buildMonthYearSelectHtml('ugu-imp')}
            </div>
            <div class="ugu-imp-field">
              <label>พนักงานปลายทางในระบบ</label>
              <select id="ugu-imp-person-sel"></select>
            </div>
          </div>
          <div class="ugu-imp-options">
            <label><input type="checkbox" id="ugu-imp-opt-overwrite" checked> เขียนทับทั้งหมดตามไฟล์ (ถ้าเอาออกจะข้ามวันที่มีข้อมูลเดิม)</label>
            <label><input type="checkbox" id="ugu-imp-opt-dash" checked> แปลง "-" เดี่ยวเป็นช่องว่าง</label>
            <label><input type="checkbox" id="ugu-imp-opt-header" checked> อัปเดตหัวฟอร์ม (ชื่อเต็ม / SwipeCard / ตำแหน่ง / Summary)</label>
            <label><input type="checkbox" id="ugu-imp-opt-stamp" checked> อัปเดตป้าย "✓ บันทึกแล้ว" รายวัน</label>
          </div>
          <div class="ugu-imp-stats" id="ugu-imp-stats"></div>
          <div class="ugu-imp-table-wrap">
            <table class="ugu-imp-table">
              <thead>
                <tr>
                  <th>วันที่</th>
                  <th>วัน</th>
                  <th>WD</th>
                  <th>In – Out</th>
                  <th>ชม.</th>
                  <th>ลา (Type / ชม.)</th>
                  <th>OT (Est / Actual / ชม.)</th>
                  <th>Remark / Project / Activity</th>
                  <th>Loc</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody id="ugu-imp-tbody"></tbody>
            </table>
          </div>
          <div class="ugu-imp-progress-wrap" id="ugu-imp-progress">
            <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:600;">
              <span id="ugu-imp-progress-text">กำลังเตรียมข้อมูล...</span>
              <span id="ugu-imp-progress-pct">0%</span>
            </div>
            <div class="ugu-imp-progress-bar">
              <div class="ugu-imp-progress-fill" id="ugu-imp-progress-fill"></div>
            </div>
          </div>
        </div>
        <div class="ugu-imp-footer">
          <button type="button" class="ugu-imp-btn" id="ugu-imp-cancel">ยกเลิก</button>
          <button type="button" class="ugu-imp-btn ugu-imp-btn-primary" id="ugu-imp-confirm">ยืนยัน Import ข้อมูล</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const elAlerts = overlay.querySelector('#ugu-imp-alerts');
    const elEntrySel = overlay.querySelector('#ugu-imp-entry-sel');
    const elPersonSel = overlay.querySelector('#ugu-imp-person-sel');
    const elOptOverwrite = overlay.querySelector('#ugu-imp-opt-overwrite');
    const elOptDash = overlay.querySelector('#ugu-imp-opt-dash');
    const elOptHeader = overlay.querySelector('#ugu-imp-opt-header');
    const elOptStamp = overlay.querySelector('#ugu-imp-opt-stamp');
    const elStats = overlay.querySelector('#ugu-imp-stats');
    const elTbody = overlay.querySelector('#ugu-imp-tbody');
    const elProgress = overlay.querySelector('#ugu-imp-progress');
    const elProgressText = overlay.querySelector('#ugu-imp-progress-text');
    const elProgressPct = overlay.querySelector('#ugu-imp-progress-pct');
    const elProgressFill = overlay.querySelector('#ugu-imp-progress-fill');
    const elCancel = overlay.querySelector('#ugu-imp-cancel');
    const elConfirm = overlay.querySelector('#ugu-imp-confirm');
    const elClose = overlay.querySelector('.ugu-imp-close');

    // Populate entry selector
    parsedResult.entries.forEach((entry, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      const extra = [entry.swipeCard && `Swipe:${entry.swipeCard}`, entry.employeeCode && `Code:${entry.employeeCode}`, entry.month]
        .filter(Boolean)
        .join(' · ');
      opt.textContent = `${entry.fullName || entry.sheetName}${extra ? ` (${extra})` : ''}`;
      if (i === state.entryIdx) opt.selected = true;
      elEntrySel.appendChild(opt);
    });

    const impMonthCtrl = initMonthYearSelects(overlay, 'ugu-imp', state.targetMonth, (ym) => {
      state.targetMonth = ym || activeMonth;
      renderPreview(false);
    });

    async function ensureApiMonth(month) {
      if (!state.apiCache[month]) {
        state.apiCache[month] = await apiGetAttendance(month);
      }
      return state.apiCache[month];
    }

    async function renderPreview(autoMatchPerson = false) {
      const entry = parsedResult.entries[state.entryIdx];
      elConfirm.disabled = true;
      elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-ok">กำลังโหลดข้อมูลเดือน ${escapeHtml(state.targetMonth)} จากระบบเพื่อเทียบความถูกต้อง...</div>`;

      try {
        const apiData = await ensureApiMonth(state.targetMonth);
        const members = (apiData.members || []).map((m) => ({
          employeeCode: m.employeeCode || m.code || '',
          fullName: m.fullName || m.displayName || m.name || '',
          name: m.name || m.displayName || '',
          swipeCard: m.swipeCard || '',
          vendor: m.vendor || '',
        })).filter((m) => m.employeeCode);

        // Populate person selector from API members (or fallback to DOM options)
        const prevPerson = state.targetEmployeeCode;
        elPersonSel.innerHTML = '';
        const optionsList = members.length
          ? members
          : pagePersons.map((p) => ({ employeeCode: p.code, fullName: p.label, name: p.label, swipeCard: '', vendor: '' }));

        if (autoMatchPerson || !optionsList.some((m) => m.employeeCode === prevPerson)) {
          state.targetEmployeeCode = matchEntryToMember(entry, optionsList, activePersonCode);
        }

        optionsList.forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.employeeCode;
          opt.textContent = `${m.fullName || m.name} (${m.employeeCode})${m.vendor ? ` [${m.vendor}]` : ''}`;
          if (m.employeeCode === state.targetEmployeeCode) opt.selected = true;
          elPersonSel.appendChild(opt);
        });

        const baseRecord = findRecordForEmployee(apiData, state.targetEmployeeCode, state.targetMonth);
        const merged = buildMergedRecord(baseRecord, entry, {
          overwriteExisting: state.overwriteExisting,
          stripDash: state.stripDash,
          updateHeader: state.updateHeader,
        });
        state.lastMerge = { merged, baseRecord, apiData, entry };

        // Alerts / Mismatch warnings
        const alerts = [];
        if (entry.month && entry.month !== activeMonth) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-warn">
              <span>⚠️ เดือนในไฟล์ Excel คือ <b>${escapeHtml(entry.month)}</b> (หน้าเว็บกำลังเปิดเดือน <b>${escapeHtml(activeMonth)}</b>) — ระบบเลือกปลายทางเป็น <b>${escapeHtml(state.targetMonth)}</b> และจะสลับหน้าให้อัตโนมัติหลัง Import</span>
            </div>`
          );
        }
        if (entry.month && entry.month !== state.targetMonth) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-warn">
              <span>⚠️ เดือนปลายทาง (<b>${escapeHtml(state.targetMonth)}</b>) ไม่ตรงกับเดือนในไฟล์ Excel (<b>${escapeHtml(entry.month)}</b>) — แถวที่วันที่ไม่ตรงเดือนจะไม่ถูกนำเข้า</span>
            </div>`
          );
        }
        if (
          entry.fullName &&
          baseRecord.fullName &&
          normalizeName(entry.fullName) !== normalizeName(baseRecord.fullName)
        ) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-warn">
              <span>⚠️ ชื่อในไฟล์ Excel (<b>${escapeHtml(entry.fullName)}</b>) ต่างจากชื่อพนักงานที่เลือกในระบบ (<b>${escapeHtml(baseRecord.fullName)}</b>) — โปรดตรวจสอบช่อง "พนักงานปลายทางในระบบ" ให้ถูกต้องก่อนกดยืนยัน</span>
            </div>`
          );
        }
        if (merged.validationError) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-err">
              <span>❌ ข้อมูลไม่ผ่านการตรวจสอบของระบบ (UATAttendanceRules.validate): <b>${escapeHtml(merged.validationError)}</b></span>
            </div>`
          );
        }

        elAlerts.innerHTML = alerts.join('');

        // Summary stats
        const counts = { import: 0, overwrite: 0, clear: 0, skip: 0 };
        merged.rowStatuses.forEach((s) => {
          if (counts[s.action] !== undefined) counts[s.action]++;
        });

        let totalWorkHours = 0;
        let totalOtHours = 0;
        let totalLeaveHours = 0;
        let workLocDays = 0;
        let activeWorkDays = 0;

        merged.draft.days.forEach((d) => {
          const wh = parseNumber(d.hours) || 0;
          const oh = parseNumber(d.ot && d.ot.hours) || 0;
          const lh = parseNumber(d.leaveHours) || 0;
          if (wh > 0) activeWorkDays++;
          totalWorkHours += wh;
          totalOtHours += oh;
          totalLeaveHours += lh;
          if (d.workLocation) workLocDays++;
        });

        elStats.innerHTML = `
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">แถวที่จะนำเข้า / เขียนทับ</div><div class="ugu-imp-stat-val">${counts.import + counts.overwrite} วัน</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">ล้างค่า / ข้าม</div><div class="ugu-imp-stat-val">${counts.clear} / ${counts.skip} วัน</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">ชั่วโมงทำงานรวม</div><div class="ugu-imp-stat-val">${totalWorkHours.toFixed(2)} ชม. (${activeWorkDays} วัน)</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">OT รวม</div><div class="ugu-imp-stat-val">${totalOtHours.toFixed(2)} ชม.</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">วันลารวม / WorkLoc</div><div class="ugu-imp-stat-val">${(totalLeaveHours / 8).toFixed(2)} วัน / ${workLocDays} วัน</div></div>
        `;

        // Table preview
        const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
        const rowsHtml = merged.draft.days.map((d, idx) => {
          const st = merged.rowStatuses[idx] || { action: 'empty', reason: 'ว่าง' };
          const [y, m, da] = d.date.split('-').map(Number);
          const dow = dayNames[new Date(Date.UTC(y, m - 1, da)).getUTCDay()];
          const inOut = d.from || d.to ? `${d.from || '—'}–${d.to || '—'}` : '—';
          const hrs = d.hours ? `${d.hours}${d.workCalc === 'manual' ? ' (M)' : ''}` : '—';
          const leaveTxt = d.leaveType
            ? `${d.leaveType}${d.leaveHours ? ` (${d.leaveHours}h)` : ''}${d.leaveTime ? ` · ${d.leaveTime}` : ''}`
            : '—';

          const ot = d.ot || {};
          const otParts = [];
          if (ot.estimateFrom || ot.estimateTo) otParts.push(`Est ${ot.estimateFrom}–${ot.estimateTo}`);
          if (ot.actualFrom || ot.actualTo) otParts.push(`Act ${ot.actualFrom}–${ot.actualTo}`);
          if (ot.hours) otParts.push(`${ot.hours}h${ot.nextDay ? ' (+1d)' : ''}`);
          const otTxt = otParts.length ? otParts.join(' | ') : '—';

          const noteParts = [
            d.remark && `R: ${d.remark}`,
            d.project && `P: ${d.project}`,
            d.activity && `A: ${d.activity}`,
          ].filter(Boolean);
          const noteTxt = noteParts.length ? noteParts.join(' / ') : '—';

          const locTxt = d.workLocation ? d.workLocation.toUpperCase() : '—';
          const pillCls = `ugu-imp-pill ugu-imp-pill-${st.action === 'unchanged' ? 'empty' : st.action}`;
          const rowCls = `ugu-imp-row-${st.action === 'unchanged' ? 'empty' : st.action}`;

          return `
            <tr class="${rowCls}">
              <td><b>${escapeHtml(d.date)}</b></td>
              <td>${dow}</td>
              <td>${d.workDay ? '✓' : '—'}</td>
              <td>${escapeHtml(inOut)}</td>
              <td>${escapeHtml(hrs)}</td>
              <td class="wrap">${escapeHtml(leaveTxt)}</td>
              <td class="wrap">${escapeHtml(otTxt)}</td>
              <td class="wrap">${escapeHtml(noteTxt)}</td>
              <td>${escapeHtml(locTxt)}</td>
              <td><span class="${pillCls}">${escapeHtml(st.reason)}</span></td>
            </tr>
          `;
        });
        elTbody.innerHTML = rowsHtml.join('');

        elConfirm.disabled = Boolean(merged.validationError) || state.busy;
      } catch (err) {
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-err">❌ เกิดข้อผิดพลาด: ${escapeHtml(err.message || err)}</div>`;
        elConfirm.disabled = true;
      }
    }

    // Event bindings
    elClose.addEventListener('click', () => { if (!state.busy) closeModal(); });
    elCancel.addEventListener('click', () => { if (!state.busy) closeModal(); });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && !state.busy) closeModal();
    });

    elEntrySel.addEventListener('change', () => {
      state.entryIdx = Number(elEntrySel.value) || 0;
      const e = parsedResult.entries[state.entryIdx];
      if (e && e.month) {
        state.targetMonth = e.month;
        impMonthCtrl.setValue(state.targetMonth);
      }
      renderPreview(true);
    });
    elPersonSel.addEventListener('change', () => {
      state.targetEmployeeCode = elPersonSel.value;
      renderPreview(false);
    });
    elOptOverwrite.addEventListener('change', () => {
      state.overwriteExisting = elOptOverwrite.checked;
      renderPreview(false);
    });
    elOptDash.addEventListener('change', () => {
      state.stripDash = elOptDash.checked;
      renderPreview(false);
    });
    elOptHeader.addEventListener('change', () => {
      state.updateHeader = elOptHeader.checked;
      renderPreview(false);
    });
    elOptStamp.addEventListener('change', () => {
      state.stampSavedDate = elOptStamp.checked;
    });

    function setProgress(pct, text) {
      elProgress.classList.add('active');
      elProgressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
      elProgressPct.textContent = `${Math.round(pct)}%`;
      elProgressText.textContent = text;
    }

    function sleep(ms) {
      return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function postAttendanceWithRetry({ employeeCode, getBase, setBase, data, savedDate, targetMonth, onRetry }) {
      const maxAttempts = 5;
      const retryableStatuses = new Set([429, 500, 502, 503, 504]);

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const resp = await apiPostAttendance({
            employeeCode,
            base: getBase(),
            data,
            savedDate,
          });
          if (resp && resp.record && resp.record.revision) {
            setBase(resp.record.revision);
          }
          return resp;
        } catch (postErr) {
          const status = postErr && postErr.status;
          const isLast = attempt >= maxAttempts;

          if (status === 409 && !isLast) {
            const retryApi = await apiGetAttendance(targetMonth);
            const retryRec = findRecordForEmployee(retryApi, employeeCode, targetMonth);
            if (retryRec && retryRec.revision) setBase(retryRec.revision);
            await sleep(250);
            continue;
          }

          if ((retryableStatuses.has(status) || !status) && !isLast) {
            const delayMs = Math.min(4000, 600 * Math.pow(2, attempt - 1));
            if (onRetry) onRetry(attempt, maxAttempts - 1, status || 'Network', delayMs);
            await sleep(delayMs);
            // Refresh revision before retry in case previous request actually succeeded before 503
            try {
              const checkApi = await apiGetAttendance(targetMonth);
              const checkRec = findRecordForEmployee(checkApi, employeeCode, targetMonth);
              if (checkRec && checkRec.revision) setBase(checkRec.revision);
            } catch (_) {
              // keep existing base
            }
            continue;
          }

          throw postErr;
        }
      }
    }

    elConfirm.addEventListener('click', async () => {
      if (state.busy || !state.lastMerge) return;
      state.busy = true;
      elConfirm.disabled = true;
      elCancel.disabled = true;
      elClose.disabled = true;

      try {
        const entry = parsedResult.entries[state.entryIdx];
        const targetMonth = state.targetMonth;
        const employeeCode = state.targetEmployeeCode;

        setProgress(5, 'กำลังดึง Revision ล่าสุดจากเซิร์ฟเวอร์...');
        const freshApi = await apiGetAttendance(targetMonth);
        const freshRecord = findRecordForEmployee(freshApi, employeeCode, targetMonth);

        const merged = buildMergedRecord(freshRecord, entry, {
          overwriteExisting: state.overwriteExisting,
          stripDash: state.stripDash,
          updateHeader: state.updateHeader,
        });
        if (merged.validationError) {
          throw new Error(`ข้อมูลไม่ผ่านการตรวจสอบ: ${merged.validationError}`);
        }

        let currentBase = freshRecord.revision || 'seed';
        const dataToSave = merged.draft;
        const getBase = () => currentBase;
        const setBase = (rev) => { currentBase = rev; };

        // Step 1: Full record save (ensures cleared/empty rows + header + summary are all synced)
        setProgress(15, 'กำลังบันทึกข้อมูลทั้งเดือนลงระบบ...');
        await postAttendanceWithRetry({
          employeeCode,
          getBase,
          setBase,
          data: dataToSave,
          targetMonth,
          onRetry: (attempt, total, code, ms) => {
            setProgress(15, `เซิร์ฟเวอร์ตอบกลับ HTTP ${code} กำลังลองบันทึกใหม่ (${attempt}/${total}) ใน ${(ms / 1000).toFixed(1)} วิ...`);
          },
        });

        // Step 2: Stamp savedDate for each imported day with pacing + auto-retry on 503/429
        const datesToStamp = state.stampSavedDate ? merged.importedDates : [];
        for (let i = 0; i < datesToStamp.length; i++) {
          const dt = datesToStamp[i];
          const pct = 20 + ((i + 1) / datesToStamp.length) * 78;
          setProgress(pct, `กำลังประทับตรา "บันทึกแล้ว" วันที่ ${dt} (${i + 1}/${datesToStamp.length})...`);

          if (i > 0) await sleep(250);

          await postAttendanceWithRetry({
            employeeCode,
            getBase,
            setBase,
            data: dataToSave,
            savedDate: dt,
            targetMonth,
            onRetry: (attempt, total, code, ms) => {
              setProgress(pct, `HTTP ${code} วันที่ ${dt} — ลองใหม่อัตโนมัติ (${attempt}/${total}) ใน ${(ms / 1000).toFixed(1)} วิ...`);
            },
          });
        }

        setProgress(100, `✅ Import สำเร็จเรียบร้อย (${merged.importedDates.length} วันที่มีข้อมูล)! กำลังรีเฟรชหน้าเว็บ...`);
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-ok"><span>✅ บันทึกข้อมูลเดือน <b>${escapeHtml(targetMonth)}</b> สำเร็จแล้ว!</span></div>`;

        setTimeout(() => {
          state.busy = false;
          closeModal();
          refreshPageAfterImport(targetMonth, employeeCode, freshRecord.vendor);
        }, 700);
      } catch (err) {
        state.busy = false;
        elConfirm.disabled = false;
        elCancel.disabled = false;
        elClose.disabled = false;
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-err"><span>❌ บันทึกไม่สำเร็จ: ${escapeHtml(err.message || err)}</span></div>`;
      }
    });

    await renderPreview(true);
  }

  // =========================================================================
  // 6.5 Export Modal UI (Always Available Regardless of Site Export Permission)
  // =========================================================================

  function closeExportModal() {
    const el = document.getElementById(EXPORT_MODAL_ID);
    if (el) el.remove();
  }

  function resolveMemberList(apiData, pagePersons) {
    const rawMembers = Array.isArray(apiData && apiData.members) ? apiData.members : [];
    const mapped = rawMembers
      .map((m) => ({
        id: m.id || m.memberId || '',
        employeeCode: cleanStr(m.employeeCode || m.code || ''),
        fullName: cleanStr(m.fullName || m.displayName || m.name || ''),
        organizationTeam: cleanStr(m.organizationTeam || m.team || ''),
        swipeCard: cleanStr(m.swipeCard || ''),
        position: cleanStr(m.position || ''),
        vendor: cleanStr(m.vendor || ''),
        isSelf: Boolean(m.isSelf),
      }))
      .filter((m) => m.employeeCode);

    if (mapped.length > 0) return mapped;

    const fromRecords = (Array.isArray(apiData && apiData.records) ? apiData.records : [])
      .map((r) => ({
        id: r.memberId || '',
        employeeCode: cleanStr(r.employeeCode || ''),
        fullName: cleanStr(r.fullName || r.employeeCode || ''),
        organizationTeam: cleanStr(r.organizationTeam || ''),
        swipeCard: cleanStr(r.swipeCard || ''),
        position: cleanStr(r.position || ''),
        vendor: cleanStr(r.vendor || ''),
        isSelf: false,
      }))
      .filter((m) => m.employeeCode);

    if (fromRecords.length > 0) return fromRecords;

    return (pagePersons || [])
      .filter((p) => p.code)
      .map((p) => ({
        id: '',
        employeeCode: cleanStr(p.code),
        fullName: cleanStr(p.label),
        organizationTeam: '',
        swipeCard: '',
        position: '',
        vendor: '',
        isSelf: false,
      }));
  }

  function getOrBuildRecordForExport(apiData, member, month, vendor) {
    const records = Array.isArray(apiData && apiData.records) ? apiData.records : [];
    const code = normalizeCode(member.employeeCode);
    const existing =
      records.find((r) => normalizeCode(r.employeeCode) === code && (!vendor || r.vendor === vendor)) ||
      records.find((r) => normalizeCode(r.employeeCode) === code);

    if (existing) {
      const cloned = JSON.parse(JSON.stringify(existing));
      if (!cloned.fullName && member.fullName) cloned.fullName = member.fullName;
      if (!cloned.organizationTeam && member.organizationTeam) cloned.organizationTeam = member.organizationTeam;
      if (!cloned.swipeCard && member.swipeCard) cloned.swipeCard = member.swipeCard;
      if (!cloned.position && member.position) cloned.position = member.position;
      return { record: cloned, isSaved: true };
    }

    // Build blank record safely (avoid throwing if site's UATAttendanceRules.blank signature differs)
    const blankOpts = {
      employeeCode: member.employeeCode,
      memberId: member.id || '',
      vendor: vendor || member.vendor || getActiveVendor(),
      month,
      fullName: member.fullName || '',
      position: member.position || '',
      swipeCard: member.swipeCard || '',
      organizationTeam: member.organizationTeam || '',
    };
    if (window.UATAttendanceRules && typeof window.UATAttendanceRules.blank === 'function') {
      try {
        const blank = window.UATAttendanceRules.blank(blankOpts);
        if (blank && Array.isArray(blank.days)) {
          if (member.organizationTeam && !blank.organizationTeam) blank.organizationTeam = member.organizationTeam;
          return { record: blank, isSaved: false };
        }
      } catch (_) {
        // Fallback to local blank record builder
      }
    }
    return {
      record: createBlankAttendanceRecord(blankOpts),
      isSaved: false,
    };
  }

  async function openExportModal() {
    closeExportModal();
    injectStyles();

    const activeMonth = getActiveMonth();
    const activePersonCode = getActivePersonCode();
    const activeVendor = getActiveVendor() || 'cloverpro';
    const pagePersons = getPagePersonOptions();

    const state = {
      month: activeMonth,
      vendor: activeVendor,
      scope: 'single', // 'single' | 'all'
      employeeCode: activePersonCode,
      includeWorkLocation: true,
      onlySavedInAll: true,
      apiCache: {},
      busy: false,
      lastTargets: [],
    };

    const overlay = document.createElement('div');
    overlay.id = EXPORT_MODAL_ID;
    overlay.innerHTML = `
      <div class="ugu-imp-dialog" role="dialog" aria-modal="true">
        <div class="ugu-imp-header">
          <div class="ugu-imp-title">
            <span>📤 Export Excel Attendance</span>
            <span class="ugu-imp-badge ugu-imp-badge-${escapeHtml(state.vendor)}" id="ugu-exp-vendor-badge">${escapeHtml(state.vendor)}</span>
            <span style="font-size:12px;font-weight:500;opacity:0.75;">Client-side (.xlsx) · ใช้ได้ทุกคนโดยไม่ติดสิทธิ์ Export</span>
          </div>
          <button type="button" class="ugu-imp-close" title="ปิด">&times;</button>
        </div>
        <div class="ugu-imp-body">
          <div id="ugu-exp-alerts"></div>
          <div class="ugu-imp-controls">
            <div class="ugu-imp-field">
              <label>รูปแบบไฟล์ (Vendor)</label>
              <select id="ugu-exp-vendor-sel">
                <option value="cloverpro">Cloverpro (.xlsx)</option>
                <option value="techsoft">Techsoft (.xlsx / .zip)</option>
              </select>
            </div>
            <div class="ugu-imp-field">
              <label>เดือนที่ต้องการ Export</label>
              ${buildMonthYearSelectHtml('ugu-exp')}
            </div>
            <div class="ugu-imp-field">
              <label>ขอบเขตการ Export</label>
              <select id="ugu-exp-scope-sel">
                <option value="single">รายคน (พนักงานที่เลือก)</option>
                <option value="all">ทุกคนที่เห็นในเดือนนี้</option>
              </select>
            </div>
            <div class="ugu-imp-field" id="ugu-exp-person-wrap">
              <label>พนักงาน</label>
              <select id="ugu-exp-person-sel"></select>
            </div>
          </div>
          <div class="ugu-imp-options">
            <label><input type="checkbox" id="ugu-exp-opt-loc" checked> รวมชีต Work Location</label>
            <label id="ugu-exp-opt-saved-wrap" class="ugu-imp-hidden"><input type="checkbox" id="ugu-exp-opt-saved" checked> เฉพาะคนที่มีข้อมูลบันทึกแล้ว</label>
          </div>
          <div class="ugu-imp-stats" id="ugu-exp-stats"></div>
          <div class="ugu-imp-table-wrap">
            <table class="ugu-imp-table">
              <thead id="ugu-exp-thead"></thead>
              <tbody id="ugu-exp-tbody"></tbody>
            </table>
          </div>
        </div>
        <div class="ugu-imp-footer">
          <button type="button" class="ugu-imp-btn" id="ugu-exp-cancel">ปิด</button>
          <button type="button" class="ugu-imp-btn ugu-imp-btn-primary" id="ugu-exp-download" style="background:#1d4ed8;border-color:#2563eb;">📤 ดาวน์โหลด Excel</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const elBadge = overlay.querySelector('#ugu-exp-vendor-badge');
    const elAlerts = overlay.querySelector('#ugu-exp-alerts');
    const elVendorSel = overlay.querySelector('#ugu-exp-vendor-sel');
    const elScopeSel = overlay.querySelector('#ugu-exp-scope-sel');
    const elPersonWrap = overlay.querySelector('#ugu-exp-person-wrap');
    const elPersonSel = overlay.querySelector('#ugu-exp-person-sel');
    const elOptLoc = overlay.querySelector('#ugu-exp-opt-loc');
    const elOptSavedWrap = overlay.querySelector('#ugu-exp-opt-saved-wrap');
    const elOptSaved = overlay.querySelector('#ugu-exp-opt-saved');
    const elStats = overlay.querySelector('#ugu-exp-stats');
    const elThead = overlay.querySelector('#ugu-exp-thead');
    const elTbody = overlay.querySelector('#ugu-exp-tbody');
    const elCancel = overlay.querySelector('#ugu-exp-cancel');
    const elDownload = overlay.querySelector('#ugu-exp-download');
    const elClose = overlay.querySelector('.ugu-imp-close');

    elVendorSel.value = state.vendor;
    initMonthYearSelects(overlay, 'ugu-exp', state.month, (ym) => {
      state.month = ym || activeMonth;
      renderExportPreview();
    });

    async function ensureApiMonth(month) {
      if (!state.apiCache[month]) {
        state.apiCache[month] = await apiGetAttendance(month);
      }
      return state.apiCache[month];
    }

    async function renderExportPreview() {
      elDownload.disabled = true;
      elBadge.textContent = state.vendor;
      elBadge.className = `ugu-imp-badge ugu-imp-badge-${state.vendor}`;
      elPersonWrap.classList.toggle('ugu-imp-hidden', state.scope !== 'single');
      elOptSavedWrap.classList.toggle('ugu-imp-hidden', state.scope !== 'all');
      elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-ok"><span>กำลังโหลดข้อมูลเดือน <b>${escapeHtml(state.month)}</b> จากระบบ...</span></div>`;

      try {
        const apiData = await ensureApiMonth(state.month);
        const members = resolveMemberList(apiData, pagePersons);

        if (!members.length) {
          state.lastTargets = [];
          elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-err">❌ ไม่พบรายชื่อพนักงานในสิทธิ์การเข้าถึงของคุณสำหรับเดือน ${escapeHtml(state.month)}</div>`;
          elStats.innerHTML = '';
          elThead.innerHTML = '';
          elTbody.innerHTML = '';
          return;
        }

        // Disable 'all' option if only 1 member is accessible
        const allOpt = elScopeSel.querySelector('option[value="all"]');
        if (allOpt) {
          allOpt.disabled = members.length <= 1;
          allOpt.textContent = `ทุกคนที่เห็นในเดือนนี้ (${members.length} คน)`;
          if (members.length <= 1 && state.scope === 'all') {
            state.scope = 'single';
            elScopeSel.value = 'single';
            elPersonWrap.classList.remove('ugu-imp-hidden');
            elOptSavedWrap.classList.add('ugu-imp-hidden');
          }
        }

        if (!members.some((m) => m.employeeCode === state.employeeCode)) {
          const selfMember = members.find((m) => m.isSelf);
          state.employeeCode = (selfMember || members[0]).employeeCode;
        }

        elPersonSel.innerHTML = '';
        members.forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.employeeCode;
          opt.textContent = `${m.fullName || m.employeeCode} (${m.employeeCode})${m.isSelf ? ' · ตัวเอง' : ''}`;
          if (m.employeeCode === state.employeeCode) opt.selected = true;
          elPersonSel.appendChild(opt);
        });

        let targets = [];
        if (state.scope === 'single') {
          const m = members.find((x) => x.employeeCode === state.employeeCode) || members[0];
          targets = [getOrBuildRecordForExport(apiData, m, state.month, state.vendor)];
        } else {
          const built = members.map((m) => getOrBuildRecordForExport(apiData, m, state.month, state.vendor));
          targets = state.onlySavedInAll ? built.filter((item) => item.isSaved) : built;
        }

        state.lastTargets = targets;
        const alerts = [];

        if (!targets.length) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-warn"><span>⚠️ ยังไม่มีข้อมูลที่บันทึกไว้ในเดือน <b>${escapeHtml(state.month)}</b> (ลองเอาเครื่องหมาย "เฉพาะคนที่มีข้อมูลบันทึกแล้ว" ออกเพื่อ Export เทมเพลตเปล่า)</span></div>`
          );
          elAlerts.innerHTML = alerts.join('');
          elStats.innerHTML = '';
          elThead.innerHTML = '';
          elTbody.innerHTML = '';
          return;
        }

        const unsavedCount = targets.filter((t) => !t.isSaved).length;
        if (unsavedCount > 0) {
          alerts.push(
            `<div class="ugu-imp-banner ugu-imp-banner-warn"><span>⚠️ ${
              state.scope === 'single'
                ? `ยังไม่มีข้อมูลที่บันทึกไว้ในระบบสำหรับเดือน <b>${escapeHtml(state.month)}</b> — หากกดดาวน์โหลดจะได้ไฟล์เทมเพลตเปล่า`
                : `มีพนักงาน ${unsavedCount} คนที่ยังไม่มีข้อมูลบันทึกไว้ในเดือนนี้ (จะได้แถวว่างตามเทมเพลต)`
            }</span></div>`
          );
        }
        elAlerts.innerHTML = alerts.join('');

        // Compute aggregate stats
        let sumWorkDays = 0;
        let sumWorkHrs = 0;
        let sumOtHrs = 0;
        let sumLeaveDays = 0;
        let sumWorkLoc = 0;
        const perTargetMetrics = targets.map((t) => {
          const m = computeRecordExportMetrics(t.record);
          sumWorkDays += m.workDays;
          sumWorkHrs += m.totalWorkHours;
          sumOtHrs += m.otTotal;
          sumLeaveDays += m.totalLeaveDays;
          sumWorkLoc += m.workLocationCount;
          return { ...t, metrics: m };
        });

        elStats.innerHTML = `
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">จำนวนพนักงานที่จะ Export</div><div class="ugu-imp-stat-val">${targets.length} คน</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">วันทำงานรวม (Work Day)</div><div class="ugu-imp-stat-val">${sumWorkDays} วัน</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">ชั่วโมงทำงานรวม</div><div class="ugu-imp-stat-val">${sumWorkHrs.toFixed(2)} ชม.</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">OT รวม</div><div class="ugu-imp-stat-val">${sumOtHrs.toFixed(2)} ชม.</div></div>
          <div class="ugu-imp-stat"><div class="ugu-imp-stat-label">วันลารวม / WorkLoc</div><div class="ugu-imp-stat-val">${sumLeaveDays.toFixed(2)} วัน / ${sumWorkLoc} วัน</div></div>
        `;

        if (state.scope === 'single') {
          const rec = targets[0].record;
          elThead.innerHTML = `
            <tr>
              <th>วันที่</th>
              <th>วัน</th>
              <th>WD</th>
              <th>In – Out</th>
              <th>ชม.</th>
              <th>ลา (Type / ชม.)</th>
              <th>OT (Est / Actual / ชม.)</th>
              <th>Remark / Project / Activity</th>
              <th>Loc</th>
            </tr>
          `;
          elTbody.innerHTML = (rec.days || [])
            .map((d) => {
              const dow = DOW_UPPER[getDayOfWeekIndex(d.date)];
              const hasData = dayHasExistingData(d);
              const inOut = d.from || d.to ? `${d.from || '—'}–${d.to || '—'}` : '—';
              const hrs = d.hours ? String(d.hours) : '—';
              const leaveTxt = d.leaveType
                ? `${d.leaveType}${d.leaveHours ? ` (${d.leaveHours}h)` : ''}${d.leaveTime ? ` · ${d.leaveTime}` : ''}`
                : '—';
              const ot = d.ot || {};
              const otParts = [];
              if (ot.estimateFrom || ot.estimateTo) otParts.push(`Est ${ot.estimateFrom}–${ot.estimateTo}`);
              if (ot.actualFrom || ot.actualTo) otParts.push(`Act ${ot.actualFrom}–${ot.actualTo}`);
              if (ot.hours) otParts.push(`${ot.hours}h${ot.nextDay ? ' (+1d)' : ''}`);
              const otTxt = otParts.length ? otParts.join(' | ') : '—';
              const noteParts = [
                d.remark && `R: ${d.remark}`,
                d.project && `P: ${d.project}`,
                d.activity && `A: ${d.activity}`,
              ].filter(Boolean);
              const noteTxt = noteParts.length ? noteParts.join(' / ') : '—';
              const locTxt = d.workLocation ? String(d.workLocation).toUpperCase() : '—';

              return `
                <tr class="${hasData ? 'ugu-imp-row-import' : 'ugu-imp-row-empty'}">
                  <td><b>${escapeHtml(d.date)}</b></td>
                  <td>${dow}</td>
                  <td>${d.workDay ? '✓' : '—'}</td>
                  <td>${escapeHtml(inOut)}</td>
                  <td>${escapeHtml(hrs)}</td>
                  <td class="wrap">${escapeHtml(leaveTxt)}</td>
                  <td class="wrap">${escapeHtml(otTxt)}</td>
                  <td class="wrap">${escapeHtml(noteTxt)}</td>
                  <td>${escapeHtml(locTxt)}</td>
                </tr>
              `;
            })
            .join('');
        } else {
          elThead.innerHTML = `
            <tr>
              <th>รหัสพนักงาน</th>
              <th>ชื่อ-นามสกุล</th>
              <th>สถานะข้อมูล</th>
              <th>Work Day</th>
              <th>ชม.ทำงาน</th>
              <th>OT รวม</th>
              <th>วันลา</th>
              <th>WorkLoc</th>
            </tr>
          `;
          elTbody.innerHTML = perTargetMetrics
            .map((item) => {
              const r = item.record;
              const m = item.metrics;
              return `
                <tr class="${item.isSaved ? 'ugu-imp-row-import' : 'ugu-imp-row-empty'}">
                  <td><b>${escapeHtml(r.employeeCode)}</b></td>
                  <td>${escapeHtml(r.fullName || r.employeeCode)}</td>
                  <td><span class="ugu-imp-pill ${item.isSaved ? 'ugu-imp-pill-import' : 'ugu-imp-pill-empty'}">${item.isSaved ? 'มีข้อมูลแล้ว' : 'ยังไม่บันทึก'}</span></td>
                  <td>${m.workDays} วัน</td>
                  <td>${m.totalWorkHours.toFixed(2)} ชม.</td>
                  <td>${m.otTotal.toFixed(2)} ชม.</td>
                  <td>${m.totalLeaveDays.toFixed(2)} วัน</td>
                  <td>${m.workLocationCount} วัน</td>
                </tr>
              `;
            })
            .join('');
        }

        const extLabel = state.vendor === 'techsoft' && targets.length > 1 && window.JSZip ? '.zip' : '.xlsx';
        elDownload.textContent = `📤 ดาวน์โหลด ${state.vendor === 'cloverpro' ? 'Cloverpro' : 'Techsoft'} (${extLabel})`;
        elDownload.disabled = state.busy;
      } catch (err) {
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-err">❌ โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(err.message || err)}</div>`;
        elDownload.disabled = true;
      }
    }

    elClose.addEventListener('click', () => { if (!state.busy) closeExportModal(); });
    elCancel.addEventListener('click', () => { if (!state.busy) closeExportModal(); });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay && !state.busy) closeExportModal();
    });

    elVendorSel.addEventListener('change', () => {
      state.vendor = elVendorSel.value;
      renderExportPreview();
    });
    elScopeSel.addEventListener('change', () => {
      state.scope = elScopeSel.value;
      renderExportPreview();
    });
    elPersonSel.addEventListener('change', () => {
      state.employeeCode = elPersonSel.value;
      renderExportPreview();
    });
    elOptLoc.addEventListener('change', () => {
      state.includeWorkLocation = elOptLoc.checked;
    });
    elOptSaved.addEventListener('change', () => {
      state.onlySavedInAll = elOptSaved.checked;
      renderExportPreview();
    });

    elDownload.addEventListener('click', async () => {
      if (state.busy || !state.lastTargets.length) return;
      state.busy = true;
      elDownload.disabled = true;
      elCancel.disabled = true;
      elClose.disabled = true;

      try {
        const result = await exportAttendanceRecords({
          vendor: state.vendor,
          month: state.month,
          records: state.lastTargets.map((t) => t.record),
          includeWorkLocation: state.includeWorkLocation,
        });
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-ok"><span>✅ ดาวน์โหลดไฟล์ <b>${escapeHtml(result.filename)}</b> เรียบร้อยแล้ว (${result.count} คน)</span></div>`;
      } catch (err) {
        elAlerts.innerHTML = `<div class="ugu-imp-banner ugu-imp-banner-err"><span>❌ Export ไม่สำเร็จ: ${escapeHtml(err.message || err)}</span></div>`;
      } finally {
        state.busy = false;
        elDownload.disabled = false;
        elCancel.disabled = false;
        elClose.disabled = false;
      }
    });

    await renderExportPreview();
  }

  // =========================================================================
  // 7. File Upload Trigger & Button Injection (Import + Export)
  // =========================================================================

  function ensureFileInput() {
    let input = document.getElementById(FILE_INPUT_ID);
    if (input) return input;
    input = document.createElement('input');
    input.type = 'file';
    input.id = FILE_INPUT_ID;
    input.accept = '.xlsx,.xls,.csv';
    input.style.display = 'none';
    document.body.appendChild(input);

    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      input.value = '';
      if (!file) return;

      const xlsx = getXLSX();
      if (!xlsx) {
        alert('ไม่สามารถโหลดไลบรารี SheetJS (XLSX) ได้ โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตหรือ @require ใน Tampermonkey');
        return;
      }

      try {
        const buf = await file.arrayBuffer();
        const wb = xlsx.read(buf, { type: 'array', cellDates: false, cellNF: true, raw: true });
        const parsed = parseWorkbook(wb);
        await openPreviewModal(file.name, parsed);
      } catch (err) {
        alert(`อ่านไฟล์ Excel ไม่สำเร็จ:\n${err && err.message ? err.message : err}`);
      }
    });

    return input;
  }

  function findOrCreateActionContainer() {
    let actions =
      document.querySelector('.attendance-editor .section-heading .heading-actions') ||
      document.querySelector('#att-export-one')?.parentElement;

    if (!actions) {
      const heading = document.querySelector('.attendance-editor .section-heading');
      if (heading) {
        actions = document.createElement('div');
        actions.className = 'heading-actions';
        heading.appendChild(actions);
      }
    }
    return actions;
  }

  function injectActionButtons() {
    if (!location.hash.includes('attendance') && !document.querySelector('#att-content')) return;

    const actions = findOrCreateActionContainer();
    if (!actions) return;

    injectStyles();
    const nativeExportBtn = document.getElementById('att-export-one');

    // 1. Inject Import button
    if (!document.getElementById(BTN_ID)) {
      const fileInput = ensureFileInput();
      const importBtn = document.createElement('button');
      importBtn.type = 'button';
      importBtn.id = BTN_ID;
      importBtn.className = 'button';
      importBtn.textContent = '📥 Import (.xlsx)';
      importBtn.title = 'นำเข้าไฟล์ Excel (Cloverpro / Techsoft) ลงในแบบฟอร์ม Attendance';
      importBtn.addEventListener('click', () => {
        fileInput.value = '';
        fileInput.click();
      });

      if (nativeExportBtn && nativeExportBtn.parentElement === actions) {
        actions.insertBefore(importBtn, nativeExportBtn);
      } else {
        actions.appendChild(importBtn);
      }
    }

    // 2. Inject Export button (always visible even when user has no native export permission)
    if (!document.getElementById(EXPORT_BTN_ID)) {
      const exportBtn = document.createElement('button');
      exportBtn.type = 'button';
      exportBtn.id = EXPORT_BTN_ID;
      exportBtn.className = 'button';
      exportBtn.textContent = '📤 Export (.xlsx)';
      exportBtn.title = 'ส่งออกไฟล์ Excel (Cloverpro / Techsoft) โดยตรงจากเบราว์เซอร์ (ใช้ได้ทุกคนแม้ไม่มีสิทธิ์ Export ของระบบ)';
      exportBtn.addEventListener('click', () => {
        openExportModal();
      });

      if (nativeExportBtn && nativeExportBtn.parentElement === actions) {
        actions.insertBefore(exportBtn, nativeExportBtn);
      } else {
        actions.appendChild(exportBtn);
      }
    }
  }

  // Expose parser & exporter helpers on window for diagnostics/testing
  if (typeof window !== 'undefined') {
    window.__UGU_ATT_IMPORTER__ = {
      parseExcelDate,
      parseExcelTime,
      parseMonthLabel,
      normalizeLeaveType,
      normalizeWorkLocation,
      parseCloverproLeaveTimeCell,
      parseTechsoftRemarkCell,
      parseWorkbook,
      buildMergedRecord,
      computeRecordExportMetrics,
      buildCloverproWorkbook,
      buildTechsoftWorkbook,
      exportAttendanceRecords,
      openExportModal,
    };
  }

  // Observe SPA DOM changes
  const observer = new MutationObserver(() => {
    injectActionButtons();
  });

  function init() {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      injectActionButtons();
    }
    window.addEventListener('hashchange', () => setTimeout(injectActionButtons, 150));
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
