// ==UserScript==
// @name         Worklist - Faster Remaining & Finish Columns
// @namespace    itservice-worklist-expectdate
// @version      8.3
// @updateURL    https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/Worklist.js
// @downloadURL  ‪https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/Worklist.js
// @description  Adds Expect Date, Detail Comment, Remaining Days (Business Days), and Shows Reminder Popup (Calendar Days)
// @match        https://digitalprocess.umayplus.com/Runtime/Runtime/Form/ITService.Home.WorkList/*
// @match        https://digitalprocess.umayplus.com/Runtime/Runtime/Form/ITRequest.Main.Menu.Form*
// @sandbox      raw
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';
  // Install in Tampermonkey instead of v3.2. Allow execution in frames.
  // Finish is invoked ONLY after a trusted user click and explicit confirmation.
  // Development verification must never submit a live task.
  if (window.__worklistV7) return;
  window.__worklistV7 = true;
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;'}[ch]));
  function safeUrl(value) {
    try {
      const u = new URL(value, location.href);
      return u.origin === location.origin && u.protocol === 'https:' ? u.href : null;
    } catch { return null; }
  }


  function injectStyles() {
    if (document.getElementById('expect-date-styles')) return;
    const style = document.createElement('style');
    style.id = 'expect-date-styles';
    style.textContent = `
      .WorkListItemTableHeader, .WorkListItemTable { min-width: 0 !important; width: 100% !important; table-layout: fixed !important; }

      /* กำหนดความกว้างคอลัมน์ใหม่ 2 คอลัมน์ */
      colgroup > col.expect-date-colgroup { width: 130px !important; } /* Expect Date */
      colgroup > col.remain-days-colgroup { width: 120px !important; } /* Remaining Days - ขยายเผื่อ Pill */

      th.expect-date-col, th.remain-days-col { text-align: center !important; border-left: 1px solid #d4d4d4 !important; }
      th.expect-date-col .worklist-grid-column-header-cell, th.remain-days-col .worklist-grid-column-header-cell { display: flex; justify-content: center; align-items: center; height: 100%; }

      td.expect-date-cell, td.remain-days-cell { text-align: center !important; vertical-align: middle !important; padding: 6px 8px !important; border-left: 1px solid #e0e0e0 !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; color: #333; }

      .detail-comment-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%; display: block; color: #0056b3; font-weight: 500; }

      .finish-detail-head, .finish-upload-head, .finish-action-head { padding: 8px !important; border-left: 1px solid #ddd; }
      .finish-action-cell button:disabled { opacity: .45; cursor: not-allowed; }
      /* ========================================================
         Modern Badge Styles (Pill shape) สำหรับตาราง
         ======================================================== */
      .badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 12px;
        border-radius: 20px; /* Pill shape */
        font-size: 11.5px;
        font-weight: 600;
        letter-spacing: 0.3px;
        min-width: 65px;
        box-shadow: 0 1px 2px rgba(0,0,0,0.05);
        border: 1px solid transparent;
      }
      .badge-overdue { background-color: #fee2e2; color: #b91c1c; border-color: #fca5a5; }
      .badge-today { background-color: #ffe4e6; color: #e11d48; border-color: #fda4af; }
      .badge-soon { background-color: #fef3c7; color: #b45309; border-color: #fcd34d; }
      .badge-normal { background-color: #dcfce7; color: #15803d; border-color: #86efac; }
      .badge-na { background-color: #f3f4f6; color: #6b7280; border-color: #d1d5db; box-shadow: none; }

      /* ========================================================
         Modern Reminder Modal Styles
         ======================================================== */
      #k2-reminder-overlay { position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(15, 23, 42, 0.4); backdrop-filter: blur(3px); z-index: 999999; display: flex; align-items: center; justify-content: center; opacity: 0; transition: opacity 0.3s ease; }
      #k2-reminder-modal {
        background: #ffffff;
        padding: 24px 28px;
        border-radius: 16px;
        box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
        max-width: 380px;
        width: 90%;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        text-align: center;
        transform: scale(0.95) translateY(-10px);
        transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
        border: 1px solid #f1f5f9;
      }
      #k2-reminder-overlay.show { opacity: 1; }
      #k2-reminder-overlay.show #k2-reminder-modal { transform: scale(1) translateY(0); }

      #k2-reminder-modal h3 { margin-top: 0; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px; font-size: 18px; font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 8px;}
      #k2-reminder-modal h3 span { font-size: 22px; }
      #k2-reminder-modal p { font-size: 14.5px; color: #475569; margin-bottom: 20px; line-height: 1.5; font-weight: 500;}

      #k2-reminder-list {
        text-align: left; background: #f8fafc; border: 1px solid #e2e8f0; padding: 12px; border-radius: 10px; max-height: 250px; overflow-y: auto; margin-bottom: 24px; list-style-type: none;
      }

      .modal-list-item { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-bottom: 1px dashed #cbd5e1; }
      .modal-list-item:last-child { border-bottom: none; }
      .modal-folio-text { font-weight: 600; color: #334155; font-size: 14px; }
      .modal-status-tag { font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 6px; letter-spacing: 0.3px; white-space: nowrap; }

      #k2-reminder-btn { background: #2563eb; color: #fff; border: none; padding: 10px 28px; border-radius: 8px; cursor: pointer; font-size: 15px; font-weight: 600; box-shadow: 0 4px 6px -1px rgba(37, 99, 235, 0.2); transition: all 0.2s; }
      #k2-reminder-btn:hover { background: #1d4ed8; transform: translateY(-1px); box-shadow: 0 6px 8px -1px rgba(37, 99, 235, 0.3); }
      #k2-reminder-btn:active { transform: translateY(0); box-shadow: none; }

      /* v7.1: presentation only; v7 task loading and submission logic unchanged. */
      .WorklistItemSectionDiv {
        --wl-ink: #21334d; --wl-muted: #66788f; --wl-line: #e5ebf3;
        font-family: "Leelawadee UI", "Segoe UI", Tahoma, sans-serif;
      }
      .WorkListGridHeader th {
        background: #f2f5fa !important; color: #50627a !important;
        border-bottom: 1px solid #dce4ef !important;
        border-left-color: #e5ebf3 !important;
        height: 48px !important; font-size: 11px !important;
        font-weight: 650 !important; letter-spacing: .35px;
      }
      tr.WorklistItemGridRow > td {
        background: #fff !important; border-bottom: 1px solid #e8edf5 !important;
        border-left-color: #edf1f7 !important; color: #21334d;
        transition: background-color .12s ease;
      }
      tr.WorklistItemGridRow:nth-child(even) > td { background: #fbfcfe !important; }
      tr.WorklistItemGridRow:hover > td { background: #f5f8ff !important; }
      tr.WorklistItemGridRow:focus-within > td { background: #f3f7ff !important; }
      tr.WorklistItemGridRow > td.finish-detail-cell,
      tr.WorklistItemGridRow > td.finish-upload-cell,
      tr.WorklistItemGridRow > td.finish-action-cell { padding: 13px 10px !important; }
      .WorklistItemSectionDiv .detail-comment-text {
        white-space: normal; display: -webkit-box; -webkit-line-clamp: 3;
        -webkit-box-orient: vertical; line-height: 1.6; color: #425a78; font-size: 12px;
      }
      .WorklistItemSectionDiv td.expect-date-cell {
        white-space: normal !important; line-height: 1.55; font-size: 12px;
        font-variant-numeric: tabular-nums; color: #35527a;
      }
      .WorklistItemSectionDiv .badge {
        padding: 6px 10px; font-size: 11px; min-width: 58px;
        border-radius: 8px; letter-spacing: 0; box-shadow: none;
      }
      .WorklistItemSectionDiv textarea.wl-detail-input {
        border: 1px solid #d5deeb !important; border-radius: 10px !important;
        background: #fff !important; color: #21334d !important;
        font: 13px/1.65 "Leelawadee UI", "Segoe UI", Tahoma, sans-serif !important;
        padding: 10px 12px !important; min-height: 88px !important;
        box-shadow: 0 1px 2px #182b4910; outline: none;
        transition: border-color .15s ease, box-shadow .15s ease;
      }
      .WorklistItemSectionDiv textarea.wl-detail-input::placeholder { color: #92a0b4; }
      .WorklistItemSectionDiv textarea.wl-detail-input:focus {
        border-color: #5183e6 !important; box-shadow: 0 0 0 3px #326ce818;
      }
      .WorklistItemSectionDiv textarea.wl-detail-input:disabled { background: #f1f4f8 !important; }
      .wl-ui-button {
        appearance: none; font: 600 12px/1.4 "Leelawadee UI", "Segoe UI", Tahoma, sans-serif !important;
        border: 1px solid #d5dfef !important; border-radius: 8px !important;
        padding: 8px 11px !important; background: #fff !important; color: #355681 !important;
        cursor: pointer; box-shadow: 0 1px 2px #182b4909; text-align: center;
        transition: background-color .15s ease, border-color .15s ease;
      }
      .wl-ui-button:hover:not(:disabled) { background: #edf4ff !important; border-color: #a4bfe8 !important; }
      .wl-ui-button:focus-visible { outline: 3px solid #93b4f2 !important; outline-offset: 2px; }
      .wl-ui-button:disabled {
        background: #f0f3f7 !important; color: #98a5b7 !important; border-color: #e1e7ef !important;
        cursor: not-allowed !important; opacity: 1 !important; box-shadow: none !important;
      }
      .wl-ui-button.wl-finish-button {
        background: #2864d8 !important; color: #fff !important; border-color: #2864d8 !important;
        box-shadow: 0 2px 4px #2864d828; margin-top: 6px; width: 100%;
      }
      .wl-ui-button.wl-finish-button:hover:not(:disabled) { background: #1e51b7 !important; border-color: #1e51b7 !important; }
      .wl-ui-button.wl-finish-button:disabled { background: #e8eef8 !important; color: #92a3bf !important; border-color: #dce5f3 !important; }
      .wl-prepare-button { width: 100%; }
      .wl-review-button { margin-top: 6px; font-size: 11px !important; }
      .wl-upload-button { white-space: nowrap; }
      .finish-action-cell small { font: 11px/1.6 "Leelawadee UI", "Segoe UI", Tahoma, sans-serif !important; color: #6c7e96; margin-top: 8px !important; }
      .wl-upload-dialog {
        top: 10vh !important; width: min(580px, calc(100vw - 64px)) !important;
        max-height: 76vh; overflow-y: auto; box-sizing: border-box;
        padding: 26px !important; border-radius: 18px !important; border: 1px solid #dfe7f3 !important;
        box-shadow: 0 20px 70px #14294b35, 0 0 0 100vmax #15253e88 !important;
        font: 13px/1.7 "Leelawadee UI", "Segoe UI", Tahoma, sans-serif !important;
      }
      .wl-upload-dialog h3 { margin: 0 0 8px; font-size: 19px; font-weight: 650; color: #203c64; }
      .wl-upload-dialog p { color: #6b7d94; margin: 10px 0 16px; }
      .wl-upload-dialog input[type="file"] {
        display: block; width: 100%; box-sizing: border-box; border: 1px dashed #adc2e2;
        border-radius: 12px; padding: 17px 12px; background: #f6f9ff; color: #627993;
        font: inherit;
      }
      .wl-upload-dialog input[type="file"]::file-selector-button {
        border: 0; border-radius: 7px; padding: 9px 13px; margin-right: 10px;
        background: #e4edff; color: #2b5ca4; font: 600 12px "Segoe UI", Tahoma, sans-serif; cursor: pointer;
      }
      .wl-attachment-row { align-items: center; padding: 12px 0 !important; }
      .wl-attachment-row span { overflow-wrap: anywhere; min-width: 0; color: #354e70; }
      .wl-attachment-row button { flex-shrink: 0; color: #b34b55 !important; background: #fff7f8 !important; border-color: #f2d9de !important; }
      .wl-upload-dialog > .wl-ui-button { width: 100%; padding: 11px !important; background: #2864d8 !important; border-color: #2864d8 !important; color: #fff !important; }
      .wl-upload-dialog > .wl-ui-button:hover { background: #1e51b7 !important; }
      @media (prefers-reduced-motion: reduce) {
        .wl-ui-button, tr.WorklistItemGridRow > td, textarea.wl-detail-input { transition: none !important; }
      }

      /* v7.2: hide Activity without removing nodes or changing task cell indexes. */
      .wl-hide-activity { display: none !important; width: 0 !important; min-width: 0 !important; padding: 0 !important; border: 0 !important; }
      col.wl-hide-activity { visibility: collapse !important; }
      .WorklistItemSectionDiv .WorkListItemTable,
      .WorklistItemSectionDiv .WorkListItemTableHeader,
      .WorkListGridHeader { min-width: 0 !important; width: 100% !important; max-width: 100% !important; table-layout: fixed !important; }
      .table-header-colgroup > col:not(.wl-hide-activity),
      .table-body-colgroup > col:not(.wl-hide-activity) { width: auto !important; min-width: 0 !important; }
      .table-header-colgroup > col.expect-date-colgroup,
      .table-body-colgroup > col.expect-date-colgroup { width: 11% !important; }
      .table-header-colgroup > col.remain-days-colgroup,
      .table-body-colgroup > col.remain-days-colgroup { width: 9% !important; }
      .table-header-colgroup > col.finish-detail-col,
      .table-body-colgroup > col.finish-detail-col { width: 23% !important; }
      .table-header-colgroup > col.finish-upload-col,
      .table-body-colgroup > col.finish-upload-col { width: 11% !important; }
      .table-header-colgroup > col.finish-action-col,
      .table-body-colgroup > col.finish-action-col { width: 13% !important; }
      tr.WorklistItemGridRow > td { min-width: 0 !important; overflow-wrap: anywhere; }
      .finish-action-cell { white-space: normal !important; }
      .finish-action-cell .wl-ui-button { display: block; box-sizing: border-box !important; max-width: 100% !important; min-width: 0 !important; white-space: normal !important; }
      .finish-action-cell .wl-ui-button[hidden] { display: none !important; }
      .finish-upload-cell .wl-ui-button { box-sizing: border-box; width: 100%; min-width: 0; white-space: normal !important; padding: 8px 5px !important; }
      .wl-detail-input { min-width: 0 !important; max-width: 100% !important; }
      tr.WorklistItemGridRow > td.finish-detail-cell,
      tr.WorklistItemGridRow > td.finish-upload-cell,
      tr.WorklistItemGridRow > td.finish-action-cell { padding: 10px 7px !important; }

      /* v7.3: one shared layout for headers and rows; legacy colgroup no longer
         distributes hidden checkbox/status columns into large blank gutters. */
      .table-header-colgroup, .table-body-colgroup { display: none !important; }
      .WorkListItemTable, .WorkListItemTableHeader,
      .WorklistItemSectionDiv table:has(> tbody > .wl-fit-row),
      .WorklistItemSectionDiv table:has(> thead > .wl-fit-row) {
        display: block !important; width: 100% !important; min-width: 0 !important;
        max-width: 100% !important; border-spacing: 0 !important; box-sizing: border-box !important;
      }
      .WorkListItemTable > tbody, .WorkListItemTableHeader > tbody,
      .WorkListGridHeader, .WorklistItemSectionDiv tbody:has(> .wl-fit-row) {
        display: block !important; width: 100% !important; min-width: 0 !important;
      }
      .wl-fit-row {
        display: grid !important;
        grid-template-columns: minmax(0,10fr) minmax(0,10fr) minmax(0,14fr) minmax(0,11fr) minmax(0,9fr) minmax(0,24fr) minmax(0,10fr) minmax(0,12fr) 28px !important;
        width: 100% !important; min-width: 0 !important; max-width: 100% !important;
        box-sizing: border-box !important; margin: 0 !important; padding: 0 !important;
      }
      .wl-fit-row > td, .wl-fit-row > th { display: none !important; }
      .wl-fit-row > [data-wl-column] {
        display: block !important; grid-row: 1 !important;
        width: auto !important; min-width: 0 !important; max-width: 100% !important;
        box-sizing: border-box !important; margin: 0 !important; padding: 12px 8px !important;
        white-space: normal !important; overflow-wrap: anywhere;
      }
      .wl-fit-row > [data-wl-column="folio"] { grid-column: 1 !important; }
      .wl-fit-row > [data-wl-column="start"] { grid-column: 2 !important; }
      .wl-fit-row > [data-wl-column="comment"] { grid-column: 3 !important; }
      .wl-fit-row > [data-wl-column="expect"] { grid-column: 4 !important; }
      .wl-fit-row > [data-wl-column="remaining"] { grid-column: 5 !important; }
      .wl-fit-row > [data-wl-column="detail"] { grid-column: 6 !important; }
      .wl-fit-row > [data-wl-column="upload"] { grid-column: 7 !important; }
      .wl-fit-row > [data-wl-column="finish"] { grid-column: 8 !important; }
      .wl-fit-row > [data-wl-column="menu"] { grid-column: 9 !important; padding: 0 !important; overflow: hidden; }
      .wl-fit-row > th[data-wl-column] { height: auto !important; min-height: 48px; align-content: center; }
      .wl-fit-row > td[data-wl-column="folio"], .wl-fit-row > td[data-wl-column="start"],
      .wl-fit-row > td[data-wl-column="comment"], .wl-fit-row > td[data-wl-column="expect"],
      .wl-fit-row > td[data-wl-column="remaining"] { align-content: center; }
      .wl-fit-row .worklist-grid-column-header-cell,
      .wl-fit-row .worklist-grid-column-header-cell-text { max-width: 100% !important; white-space: normal !important; text-overflow: clip !important; }
      .wl-fit-row .badge { box-sizing: border-box; min-width: 0; max-width: 100%; white-space: normal; }
      .wl-fit-row .wl-detail-input { width: 100% !important; }

      /* v7.4: release K2's fixed 32px row / fixed list viewport heights. */
      tr.WorklistItemGridRow.wl-fit-row {
        height: auto !important; min-height: 136px !important; max-height: none !important;
        grid-template-rows: minmax(136px, auto) !important;
        grid-auto-rows: auto !important; align-items: stretch !important;
        overflow: visible !important;
      }
      tr.WorklistItemGridRow.wl-fit-row > td[data-wl-column] {
        height: auto !important; min-height: 0 !important; max-height: none !important;
        align-self: stretch !important; overflow: visible !important;
      }
      tr.WorklistItemGridRow.wl-fit-row > td[data-wl-column="menu"] {
        display: flex !important; align-items: center !important; justify-content: center !important;
        overflow: hidden !important;
      }
      .wl-fit-row .wl-detail-input { height: 92px !important; min-height: 92px !important; max-height: none !important; }
      .WorklistItemSectionDiv .wl-auto-height,
      .WorklistItemSectionDiv.wl-auto-height {
        height: auto !important; min-height: 0 !important; max-height: none !important;
        overflow-y: visible !important; overflow-x: visible !important;
      }
      .WorkListItemTable > tbody:has(> .wl-fit-row) {
        height: auto !important; min-height: 0 !important; max-height: none !important;
        overflow: visible !important;
      }

      #wl-bulk-toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:12px; background:#f1f6ff; border-bottom:1px solid #dce6f5; font:12px/1.5 "Segoe UI",Tahoma,sans-serif; }
      #wl-bulk-count { color:#264b7c; margin-right:6px; }
      .wl-bulk-note { flex-basis:100%; color:#506887; }
      .wl-bulk-submit { background:#2864d8 !important; color:white !important; }
      .wl-task-choice { display:flex; gap:6px; align-items:center; margin:0 0 7px; font:12px/1.5 "Segoe UI",Tahoma,sans-serif; color:#466181; cursor:pointer; }
      .wl-task-choice input { accent-color:#2864d8; width:15px; height:15px; margin:0; }

      #wl-bulk-toolbar {
        position: fixed !important; left: 10px !important; right: 10px !important; bottom: 10px !important;
        top: auto !important; width: auto !important; height: auto !important;
        display: flex !important; visibility: visible !important; opacity: 1 !important;
        z-index: 100000 !important; box-sizing: border-box; border: 1px solid #cfddf2;
        border-radius: 12px; background: #f5f8ff !important; box-shadow: 0 5px 24px #203d632b;
        max-height: 40vh; overflow-y: auto;
      }
      /* v8.3: rows cleared after a confirmed Finish */
      tr.WorklistItemGridRow.wl-finished-row, tr.WorklistItemGridRow.wl-fit-row.wl-finished-row { display: none !important; }
      /* v8.2: Late reason */
      .wl-late-wrap { margin-top: 8px; }
      .wl-late-wrap[hidden] { display: none !important; }
      .wl-late-wrap label { display:block; font:600 11px/1.5 "Leelawadee UI","Segoe UI",Tahoma,sans-serif; color:#b91c1c; margin-bottom:4px; }
      .wl-late-select { width:100%; box-sizing:border-box; border:1px solid #f0b4b4; border-radius:8px; padding:6px 8px; font:12px "Leelawadee UI","Segoe UI",Tahoma,sans-serif; background:#fff; color:#21334d; }
      .wl-late-select:disabled { background:#f1f4f8; color:#92a0b4; }
      .wl-late-detail { width:100%; box-sizing:border-box; margin-top:6px; border:1px solid #d5deeb; border-radius:8px; padding:6px 8px; font:12px/1.5 "Leelawadee UI","Segoe UI",Tahoma,sans-serif; resize:vertical; min-height:48px; }
      .wl-late-detail[hidden] { display:none !important; }
      #wl-bulk-spacer { display: block !important; clear: both; width: 100%; pointer-events: none; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  let owner = window;
  try { while (owner.parent !== owner && owner.parent.location.origin === location.origin) owner = owner.parent; } catch {}
  const urlMap = owner.__worklistV7Links || (owner.__worklistV7Links = new Map());
  // Preserve browser editing defaults, but keep Worklist keyboard shortcuts out.
  for (const type of ['keydown','keypress','keyup']) window.addEventListener(type, event => {
    if (event.target?.matches?.('textarea.wl-detail-input, textarea.wl-late-detail')) event.stopImmediatePropagation();
  }, true);

  const waiters = [];

  function handleWorklistXml(text) {
    if (!text || text.indexOf('WorklistItem') === -1) return;
    try {
      const doc = new DOMParser().parseFromString(text, 'text/xml');
      const items = doc.getElementsByTagName('WorklistItem');
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const serial = item.getAttribute('SerialNumber');
        const dataEl = item.getElementsByTagName('Data')[0];
        const url = dataEl ? dataEl.textContent.trim() : '';
        if (serial && url) {
          urlMap.set(serial, url);

        }
      }
    } catch (e) { return; }

    for (let i = waiters.length - 1; i >= 0; i--) {
      const w = waiters[i];
      if (urlMap.has(w.serial)) {
        waiters.splice(i, 1);
        w.resolve(urlMap.get(w.serial));
      }
    }
  }

  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (...args) {
      return origFetch.apply(this, args).then((response) => {
        try {
          const url = typeof args[0] === 'string' ? args[0] : args[0] && args[0].url;
          if (url && url.indexOf('Worklist.sdk') !== -1) {
            response.clone().text().then(handleWorklistXml).catch(() => {});
          }
        } catch (e) {}
        return response;
      });
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__expectDateUrl = String(url);
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__expectDateUrl && this.__expectDateUrl.indexOf('Worklist.sdk') !== -1) {
      this.addEventListener('load', function () { try {handleWorklistXml(this.responseText);} catch {} }, {once:true});
    }
    return origSend.apply(this, arguments);
  };

  if (!/ITService\.Home\.WorkList/i.test(location.pathname)) return;
  const WAIT_TIMEOUT_MS = 3000;
  function getUrlForSerial(serial) {
    if (urlMap.has(serial)) return Promise.resolve(urlMap.get(serial));
    return new Promise((resolve) => {
      const w = { serial, resolve };
      waiters.push(w);
      setTimeout(() => {
        const idx = waiters.indexOf(w);
        if (idx !== -1) { waiters.splice(idx, 1); resolve(null); }
      }, WAIT_TIMEOUT_MS);
    });
  }

  const ROW_SELECTOR = 'tr.WorklistItemGridRow';

  function addColGroup(selector) {
    const colgroup = document.querySelector(selector);
    if (!colgroup || colgroup.querySelector('.expect-date-colgroup')) return;

    const colExpect = document.createElement('col');
    colExpect.className = 'worklist-grid-view-visible-column expect-date-colgroup';

    const colRemain = document.createElement('col');
    colRemain.className = 'worklist-grid-view-visible-column remain-days-colgroup';

    const children = colgroup.children;
    if (children.length > 1) {
      const lastChild = children[children.length - 1];
      colgroup.insertBefore(colExpect, lastChild);
      colgroup.insertBefore(colRemain, lastChild);
    } else {
      colgroup.appendChild(colExpect);
      colgroup.appendChild(colRemain);
    }
  }

  function addHeaderColumn() {
    try {
      addColGroup('.table-header-colgroup');
      addColGroup('.table-body-colgroup');

      const thead = document.querySelector('.WorkListGridHeader');
      if (!thead) return;

      const headerRow = thead.querySelector('tr');
      if (!headerRow) return;

      const workflowHeader = headerRow.querySelector('[data-key="ProcessName"] .worklist-grid-column-header-cell-text');
      if (workflowHeader && workflowHeader.textContent !== 'DETAIL COMMENT') {
        workflowHeader.textContent = 'DETAIL COMMENT';
      }

      if (headerRow.querySelector('.expect-date-col')) return;

      const thExpect = document.createElement('th');
      thExpect.className = 'worklist-grid-column-header expect-date-col';
      thExpect.innerHTML = '<div class="worklist-grid-column-header-cell"><span class="worklist-grid-column-header-cell-text" style="font-weight:bold;">EXPECT DATE</span></div>';

      const thRemain = document.createElement('th');
      thRemain.className = 'worklist-grid-column-header remain-days-col';
      thRemain.innerHTML = '<div class="worklist-grid-column-header-cell"><span class="worklist-grid-column-header-cell-text" style="font-weight:bold;">REMAINING</span></div>';

      const children = headerRow.children;
      if (children.length > 1) {
        const lastChild = children[children.length - 1];
        headerRow.insertBefore(thExpect, lastChild);
        headerRow.insertBefore(thRemain, lastChild);
      } else {
        headerRow.appendChild(thExpect);
        headerRow.appendChild(thRemain);
      }
    } catch (e) {}
  }

  function addCellToRow(rowEl) {
    if (rowEl.querySelector('.expect-date-cell')) return null;

    const tdExpect = document.createElement('td');
    tdExpect.className = 'expect-date-cell';
    tdExpect.innerHTML = '<div class="injected-expect-data" style="color: #888; font-size: 0.9em;">Loading...</div>';

    const tdRemain = document.createElement('td');
    tdRemain.className = 'remain-days-cell';
    tdRemain.innerHTML = '<div class="injected-remain-data">-</div>';

    const children = rowEl.children;
    if (children.length > 1) {
      const lastChild = children[children.length - 1];
      rowEl.insertBefore(tdExpect, lastChild);
      rowEl.insertBefore(tdRemain, lastChild);
    } else {
      rowEl.appendChild(tdExpect);
      rowEl.appendChild(tdRemain);
    }

    return { expectCell: tdExpect, remainCell: tdRemain };
  }

  const IFRAME_TIMEOUT_MS = 45000;
  const READ_MAX_ATTEMPTS = 3;
  const IFRAME_POLL_MS = 200;
  function fetchDataFromIframe(url, onUpdate = () => {}) {
    return new Promise(resolve => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('data-local-worklist-detail','1');
      iframe.style.cssText='position:fixed;left:-12000px;top:0;width:1100px;height:750px;border:0';
      iframe.title = 'Read worklist dates';
      let finished = false, timer, deadline;
      let last = '', stableSince = Date.now();
      const data = { expectDate: '', detailComment: '', complete: false };
      function finish() {
        if (finished) return;
        finished = true;
        clearTimeout(timer); clearTimeout(deadline);
        iframe.remove(); resolve(data);
      }
      function poll() {
        if (finished) return;
        let hasDate = false, hasComment = false;
        try {
          const doc = iframe.contentDocument;
          if (doc) {
            if (doc.querySelector('input[type="password"]')) {data.error='Session หมดอายุ';finish();return;}
            const dates = [...doc.querySelectorAll('span[name="Expect Date Data Label"]')];
            const comments = [...doc.querySelectorAll('[name="Detail Comment"], [name="Detail Comment Data Label"]')];
            hasDate = dates.length > 0; hasComment = comments.length > 0;
            data.expectDate = dates.map(e => e.textContent.trim()).find(Boolean) || data.expectDate;
            data.detailComment = comments.map(e => String(e.value ?? e.textContent ?? '').trim()).find(Boolean) || '';
            const signature = JSON.stringify([data.expectDate, data.detailComment]);
            if (signature !== last && (data.expectDate || data.detailComment)) {
              last = signature; stableSince = Date.now(); onUpdate({...data});
            }
          }
        } catch { data.error='ไม่สามารถเข้าถึงฟอร์ม';finish(); return; }
        // Empty comments are valid; don't hold up Remaining for them.
        if (data.expectDate && (data.detailComment || Date.now() - stableSince >= 800)) {
          data.complete = true; finish(); return;
        }
        timer = setTimeout(poll, IFRAME_POLL_MS);
      }
      const safe = url && safeUrl(url);
      if (!safe) { finish(); return; }
      deadline = setTimeout(() => {data.error='อ่านฟอร์มหมดเวลา';finish();}, IFRAME_TIMEOUT_MS); // independent of load
      iframe.src = safe;
      document.body.appendChild(iframe);
      poll();
    });
  }

  // รายการวันหยุดจากสคริปต์เดิม ยังไม่ได้ตรวจสอบ: ปรับให้ตรงปฏิทินองค์กร (YYYY-MM-DD)
  const THAI_BANK_HOLIDAYS = [
    '2026-01-01', '2026-03-03', '2026-04-06', '2026-04-13', '2026-04-14',
    '2026-04-15', '2026-05-01', '2026-05-04', '2026-05-31', '2026-06-03',
    '2026-07-28', '2026-08-12', '2026-10-13', '2026-10-23', '2026-12-05',
    '2026-12-10', '2026-12-31'
  ];

  // 1. คำนวณวันทั้งหมด (รวมเสาร์-อาทิตย์) -> ใช้สำหรับ Pop-up แจ้งเตือน
  function countAllDaysBetween(start, end) {
    let sign = 1;
    let from = start;
    let to = end;
    if (from.getTime() > to.getTime()) {
      sign = -1;
      const tmp = from; from = to; to = tmp;
    }

    const oneDay = 24 * 60 * 60 * 1000;
    const diffDays = Math.round(Math.abs((from - to) / oneDay));

    return sign * diffDays;
  }

  // 2. คำนวณเฉพาะ "วันทำการ" (ตัดเสาร์-อาทิตย์ และวันหยุดธนาคาร) -> ใช้สำหรับคอลัมน์ REMAINING ในตาราง
  function countBusinessDaysBetween(start, end) {
    let sign = 1;
    let from = new Date(start);
    let to = new Date(end);
    if (from.getTime() > to.getTime()) {
      sign = -1;
      from = new Date(end);
      to = new Date(start);
    }

    let count = 0;
    let cur = new Date(from);
    while (cur.getTime() < to.getTime()) {
      cur.setDate(cur.getDate() + 1);
      const dow = cur.getDay(); // 0 = อาทิตย์, 6 = เสาร์

      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      const dateString = `${y}-${m}-${d}`;

      const isWeekend = (dow === 0 || dow === 6);
      const isHoliday = THAI_BANK_HOLIDAYS.includes(dateString);

      if (!isWeekend && !isHoliday) {
        count++;
      }
    }
    return sign * count;
  }

  function getTotalDaysUntilDue(dateString) {
    if (!dateString) return null;
    try {
      const datePart = dateString.split(' ')[0];
      const parts = datePart.split('/');
      if (parts.length !== 3) return null;

      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      let year = parseInt(parts[2], 10);

      if (year > 2500) year -= 543;

      const expectDate = new Date(year, month, day);
      if (!Number.isFinite(expectDate.getTime()) || expectDate.getFullYear() !== year || expectDate.getMonth() !== month || expectDate.getDate() !== day) return null;
      expectDate.setHours(0, 0, 0, 0);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      return countAllDaysBetween(today, expectDate);
    } catch (e) { return null; }
  }

  function getBusinessDaysUntilDue(dateString) {
    if (!dateString) return null;
    try {
      const datePart = dateString.split(' ')[0];
      const parts = datePart.split('/');
      if (parts.length !== 3) return null;

      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      let year = parseInt(parts[2], 10);

      if (year > 2500) year -= 543;

      const expectDate = new Date(year, month, day);
      if (!Number.isFinite(expectDate.getTime()) || expectDate.getFullYear() !== year || expectDate.getMonth() !== month || expectDate.getDate() !== day) return null;
      expectDate.setHours(0, 0, 0, 0);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      return countBusinessDaysBetween(today, expectDate);
    } catch (e) { return null; }
  }

  function getThaiDayOfWeekWithColor(dateString) {
    if (!dateString) return { name: '', color: '#334155' };
    try {
      const datePart = dateString.split(' ')[0];
      const parts = datePart.split('/');
      if (parts.length !== 3) return { name: '', color: '#334155' };
      const day = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      let year = parseInt(parts[2], 10);
      if (year > 2500) year -= 543;
      const d = new Date(year, month, day);

      const dayData = [
        { name: 'อาทิตย์', color: '#ef4444' },    // สีแดง
        { name: 'จันทร์', color: '#eab308' },    // สีเหลือง
        { name: 'อังคาร', color: '#ec4899' },    // สีชมพู
        { name: 'พุธ', color: '#22c55e' },       // สีเขียว
        { name: 'พฤหัสบดี', color: '#f97316' },  // สีส้ม
        { name: 'ศุกร์', color: '#0ea5e9' },     // สีฟ้า
        { name: 'เสาร์', color: '#a855f7' }      // สีม่วง
      ];
      return dayData[d.getDay()];
    } catch (e) { return { name: '', color: '#334155' }; }
  }

  function showReminderModal(folioDataList) {
    if (document.getElementById('k2-reminder-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'k2-reminder-overlay';

    const modal = document.createElement('div');
    modal.id = 'k2-reminder-modal';

    const title = document.createElement('h3');
    title.innerHTML = '<span>🚨</span> รายการใกล้ครบกำหนด ';

    const desc = document.createElement('p');
    desc.textContent = 'โปรดตรวจสอบและรีบดำเนินการ (อย่าลืมกด Finish)';

    const list = document.createElement('ul');
    list.id = 'k2-reminder-list';

    folioDataList.sort((a, b) => a.diffDays - b.diffDays).forEach(data => {
      const li = document.createElement('li');
      li.className = 'modal-list-item';
      li.innerHTML = data.htmlText;
      list.appendChild(li);
    });

    const btn = document.createElement('button');
    btn.id = 'k2-reminder-btn';
    btn.textContent = 'รับทราบ';
    btn.onclick = () => {
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 300);
    };

    modal.appendChild(title);
    modal.appendChild(desc);
    modal.appendChild(list);
    modal.appendChild(btn);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    requestAnimationFrame(() => {
      overlay.classList.add('show');
    });
  }

  const queue = [];
  const pendingLinks = new Map();
  const inFlight = new Map();
  const states = new WeakMap();
  const dataCache = new Map();
  // v8.3: dates are also kept in sessionStorage (cleared when the tab closes) so a
  // reload shows Expect Date / Remaining instantly instead of re-opening every form.
  const DATE_CACHE_KEY = 'wl-dates:';
  const DATE_FRESH_MS = 30 * 60 * 1000;    // younger than this: no re-read at all
  const DATE_KEEP_MS = 12 * 60 * 60 * 1000; // older: shown at once, refreshed in background
  const READ_CONCURRENCY = 4;
  function cacheGet(serial) {
    const mem = dataCache.get(serial);
    if (mem) return mem;
    try {
      const v = JSON.parse(sessionStorage.getItem(DATE_CACHE_KEY + serial) || 'null');
      if (v && v.data?.expectDate && Date.now() - v.at < DATE_KEEP_MS) { dataCache.set(serial, v); return v; }
    } catch {}
    return null;
  }
  function cachePut(serial, data) {
    const v = {at: Date.now(), data: {expectDate: data.expectDate, detailComment: data.detailComment || ''}};
    dataCache.set(serial, v);
    try { sessionStorage.setItem(DATE_CACHE_KEY + serial, JSON.stringify(v)); } catch {}
  }
  function cacheDrop(serial) {
    dataCache.delete(serial);
    try { sessionStorage.removeItem(DATE_CACHE_KEY + serial); } catch {}
  }
  function maybeShowPopup() {
    if (!active && !queue.length && urgentFoliosMap.size && !hasShownPopup) {
      hasShownPopup = true; showReminderModal([...urgentFoliosMap.values()]);
    }
  }
  const urgentFoliosMap = new Map();
  let active = 0, hasShownPopup = false, cleanupTimer;
  // These semantic names must match the actual K2 controls. Ambiguous/missing
  // controls fail closed; no guessed IDs or guessed upload/API endpoints.
  const FINISH_CONFIG = {
    detailNames: ['Detail Finish', 'Detail Finish Text Area', 'Detail Finish TextArea', 'Detail Finish Text Box'],
    finishNames: ['Finish', 'Finish Button', 'Button Finish'],
    frameTimeout: 45000
  };
// Shared validation and the K2 attachment adapter. File contents stay in memory.
const WorklistAttachments = (() => {
 const MAX=5*1024*1024;
 const extensions='doc,docx,xls,xlsx,pdf,txt,ppt,pptx,msg,jpg,jpeg,png,ai,zip,bmp,rtf,gif,tif,odt,ods,odp,csv,oft'.split(',');
 const slots=['fdd02aff-e802-11ae-4d47-ee0d5c0ac14e','29c4a327-98ea-6d6e-f1c2-efdd8d01af44','5dc7b25c-e73c-48a7-1712-cd893d706ff7'].map(id=>'58aeee89-cc99-e1ed-31fb-e6d25b6abfde_'+id);
 function validate(files,encoded=false){
  if(!Array.isArray(files)||files.length>3)throw Error('แนบไฟล์ได้สูงสุด 3 ไฟล์');
  for(const f of files){
   if(!f||typeof f.name!=='string'||!f.name||f.name.length>255||/[\\/\x00-\x1f]/.test(f.name)||!extensions.includes(f.name.split('.').pop().toLowerCase()))throw Error('ชนิดหรือชื่อไฟล์ไม่รองรับ');
   if(!Number.isInteger(f.size)||f.size<=0||f.size>MAX)throw Error('แต่ละไฟล์ต้องมีข้อมูลและมีขนาดไม่เกิน 5 MB');
   if(encoded&&(typeof f.data!=='string'||f.data.length!==4*Math.ceil(f.size/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(f.data)))throw Error('ข้อมูลไฟล์แนบไม่ครบถ้วน');
  }
  return files;
 }
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 async function upload(doc,files,check,onProgress=()=>{}){
  validate(files,true);
  const targets=files.map((file,i)=>{
   const panel=doc.getElementById(slots[i]+'_FilePanel');
   if(!panel||!panel.getClientRects().length||panel.closest('.readonly,.read-only,.disabled')||panel.classList.contains('uploaded'))throw Error('ช่อง FILE '+(i+1)+' ไม่พร้อมหรือมีไฟล์เดิมอยู่ กรุณาจัดการในฟอร์มก่อน');
   return {file,panel,id:slots[i]};
  });
  for(const {file,panel,id} of targets){
   onProgress(targets.findIndex(t=>t.id===id)+1,targets.length);
   check();
   let input;const readyBy=Date.now()+10000;
   while(Date.now()<readyBy){
    input=doc.getElementById(id+'_file-inputId');
    if(!input){const frame=doc.getElementById(id+'_iframe');input=frame?.contentDocument?.getElementById(id+'_file-inputId');}
    if(input?.type==='file'&&!input.disabled)break;
    await pause(250);check();
   }
   if(input?.type!=='file'||input.disabled)throw Error('ไม่พบตัวรับไฟล์ของ FILE '+(targets.findIndex(t=>t.id===id)+1)+' กรุณาดูผล Finish');
   const win=input.ownerDocument.defaultView;
   const binary=atob(file.data);if(binary.length!==file.size)throw Error('ขนาดข้อมูลไฟล์แนบไม่ตรง');
   const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
   const transfer=new win.DataTransfer();transfer.items.add(new win.File([bytes],file.name,{type:'application/octet-stream'}));
   input.files=transfer.files;input.dispatchEvent(new win.Event('change',{bubbles:true}));
   const deadline=Date.now()+45000;let complete=false;
   while(Date.now()<deadline){
    check();
    const title=panel.getAttribute('title')||'';
    const progress=panel.querySelector('.file-progress-wrapper');
    const working=progress&&progress.getClientRects().length>0;
    if(panel.isConnected&&panel.classList.contains('uploaded')&&(title===file.name||title.startsWith(file.name+' /'))&&!working){complete=true;break;}
    await pause(250);
   }
   if(!complete)throw Error('ยังไม่ได้กด FINISH: ยืนยันการอัปโหลดไฟล์ไม่ได้ กรุณาดูผล Finish ก่อนส่งซ้ำ');
  }
 }
 return {validate,upload,accept:extensions.map(x=>'.'+x).join(',')};
})();

  const editors = new Map();
  let uploadPanel = null;
  const norm = s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const visible = el => !!el && !!el.getClientRects().length && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden';
  const DETAIL_ID = 'f34d2372-c843-3814-445c-ba120b6b6ca5_3f0dfcb2-817a-46f9-48fc-a7a3475b07ce_TextArea';
  const SEQ_ID = 'f34d2372-c843-3814-445c-ba120b6b6ca5_8ed5f006-b569-19cc-470d-db4efb9b9579';
  function findControls(doc) {
    const field = doc.getElementById(DETAIL_ID);
    const buttons = [...doc.querySelectorAll('[name="btn_Finish Button"]')].filter(visible);
    return {detail:visible(field) ? field : null, finish:buttons.length === 1 ? buttons[0] : null};
  }
  // v8.2: LATE REASON (only shown by K2 when the sub-job is overdue).
  const VIEW = 'f34d2372-c843-3814-445c-ba120b6b6ca5_';
  const LATE_ID = VIEW + '7ab1f9e3-2032-6aaa-994e-bb585c40bd7c';          // DropDown control
  const LATE_LABEL_ID = VIEW + '4d3cc5e2-4f2d-52c7-3c3f-e7dfe76bc3d0';    // "Late Reson Label"
  const LATE_ALERT_ID = VIEW + '7b041536-dc13-f966-a257-ca1c508521ea';    // alertLateReason
  const LATE_DETAIL_LABEL_ID = VIEW + '0e8d75c1-a569-35e6-30b9-04a9a87f6636'; // "Late Detail Label"
  const LATE_DETAIL_ALERT_ID = VIEW + 'd5a3e456-fbfc-0420-3865-0be69ee087e5'; // alertLateDetail
  const isOtherText = t => /^other$/i.test(String(t || '').trim());
  // K2 keeps the <select> empty; the items live in its own popup list
  // (#<id>_droplist ul.drop-menu li[data-index]). Option identity = display text.
  function lateControls(doc) {
    const select = doc.getElementById(LATE_ID + '_DropDown');
    const box = doc.getElementById(LATE_ID);
    const required = visible(doc.getElementById(LATE_LABEL_ID)) || visible(box);
    const items = [...doc.querySelectorAll('#' + CSS.escape(LATE_ID + '_droplist') + ' ul.drop-menu > li[data-index]')]
      .map(li => ({li, index:Number(li.dataset.index), text:(li.getAttribute('title') || li.textContent || '').trim()}))
      .filter(o => o.text);
    const options = items.map(o => ({value:o.text, text:o.text}));
    const shown = box?.querySelector('.input-control-wrapper span');
    const current = box && !box.classList.contains('watermark') ? (shown?.getAttribute('title') || shown?.textContent || '').trim() : '';
    return {select, box, required, options, items, current};
  }
  function findLateDetailInput(doc) {
    // The Late Detail box sits in the same layout row as "Late Detail Label".
    const label = doc.getElementById(LATE_DETAIL_LABEL_ID);
    if (!visible(label)) return null;
    const cell = label.closest('[layouttype="cell"]');
    const table = cell?.closest('.SourceCode-Forms-Controls-Web-Table');
    const row = cell?.getAttribute('row');
    if (!table || !row) return null;
    const inputs = [...table.querySelectorAll('[layouttype="cell"][row="' + row + '"]')]
      .filter(c => c.parentElement === table)
      .flatMap(c => [...c.querySelectorAll('textarea, input[type="text"]')])
      .filter(visible);
    return inputs.length === 1 ? inputs[0] : null;
  }
  function setNativeDropDown(doc, value) {
    const w = doc.defaultView;
    const lc = lateControls(doc);
    const item = lc.items.find(o => o.text === value);
    if (!item) throw Error('ไม่พบตัวเลือก Late reason "' + value + '" ในฟอร์ม — ยังไม่ได้กด Finish');
    if (lc.box?.closest('.disabled,.readonly') || lc.select?.disabled) throw Error('ช่อง Late reason ถูกปิดอยู่ — ยังไม่ได้กด Finish');
    // Same path as a user picking the item: click it in K2's list.
    (item.li.querySelector('a') || item.li).click();
    if (lateControls(doc).current === value) return;
    // Fallback: K2's own dropdown widget (jQuery UI "ui-dropdown").
    const $ = w.jQuery;
    if ($ && $(lc.select).data('ui-dropdown')) {
      try { $(lc.select).dropdown('SelectValueAtIndex', item.index); } catch {}
      try { $(lc.select).dropdown('_triggerChange'); } catch {}
      try { $(lc.select).dropdown('hidedropdown'); } catch {}
    }
  }
  function lateText(e) {
    return (e.lateOptions || []).find(o => o.value === e.lateValue)?.text || '';
  }
  function lateOk(e) {
    if (!e.lateRequired) return true;
    if (!e.lateValue) return false;
    return !isOtherText(lateText(e)) || !!e.lateDetail?.trim();
  }
  function drawLate(e) {
    const wrap = e.lateWrap; if (!wrap) return;
    wrap.hidden = !(e.lateRequired || e.overdue);
    if (wrap.hidden) return;
    const sel = e.lateSelect;
    const opts = e.lateOptions || [];
    const sig = JSON.stringify(opts);
    if (sel.dataset.sig !== sig) {
      sel.replaceChildren(new Option(opts.length ? '— เลือก Late reason —' : 'กดเตรียมฟอร์มเพื่อโหลดตัวเลือก', ''),
        ...opts.map(o => new Option(o.text, o.value)));
      sel.dataset.sig = sig;
    }
    sel.value = opts.some(o => o.value === e.lateValue) ? e.lateValue : '';
    sel.disabled = e.locked || !opts.length;
    e.lateDetailInput.hidden = !isOtherText(lateText(e));
    e.lateDetailInput.disabled = e.locked;
    if (e.lateDetailInput.value !== (e.lateDetail || '')) e.lateDetailInput.value = e.lateDetail || '';
  }
  async function applyLateReason(e, doc, check) {
    const lc = lateControls(doc);
    if (!lc.required) return;
    if (!e.lateValue) throw Error('ยังไม่ได้เลือก Late reason — ยังไม่ได้กด Finish');
    if (lc.current !== e.lateValue) setNativeDropDown(doc, e.lateValue);
    await new Promise(r => setTimeout(r, 750)); check();
    if (lateControls(doc).current !== e.lateValue) throw Error('ฟอร์มไม่รับ Late reason — ยังไม่ได้กด Finish (เลือกเองใน ดูผล / ฟอร์ม)');
    if (isOtherText(lateText(e))) {
      const input = findLateDetailInput(doc);
      if (!input || !nativeEnabled(input)) throw Error('ไม่พบช่อง Late detail — ยังไม่ได้กด Finish (กรอกเองใน ดูผล / ฟอร์ม)');
      setNativeText(input, e.lateDetail);
      await new Promise(r => setTimeout(r, 500)); check();
      if ((input.value ?? '') !== e.lateDetail) throw Error('ฟอร์มไม่รับ Late detail — ยังไม่ได้กด Finish');
    }
  }
  function taskMatches(e) {
    try {
      const actual = new URL(e.frame.contentWindow.location.href);
      const expected = new URL(e.url);
      const seq = e.frame.contentDocument.getElementById(SEQ_ID);
      return actual.origin === expected.origin && actual.pathname.toLowerCase() === expected.pathname.toLowerCase() &&
        ['SerialNo','reqID','SeqID'].every(key => actual.searchParams.get(key) === expected.searchParams.get(key)) &&
        visible(seq) && seq.textContent.trim() === expected.searchParams.get('SeqID');
    } catch {return false;}
  }
  function nativeEnabled(el) {
    return !!el && visible(el) && !el.disabled && !el.readOnly && !el.closest('.disabled,[aria-disabled="true"]');
  }
  function setNativeText(el, value) {
    const w = el.ownerDocument.defaultView;
    if (el.isContentEditable) el.textContent = value;
    else {
      const proto = el.tagName === 'TEXTAREA' ? w.HTMLTextAreaElement.prototype : w.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (!setter) throw new Error('ไม่สามารถกรอก DETAIL FINISH ในฟอร์มเดิม');
      setter.call(el, value);
    }
    el.dispatchEvent(new w.Event('input', {bubbles:true}));
    el.dispatchEvent(new w.Event('change', {bubbles:true}));
    el.dispatchEvent(new w.FocusEvent('blur', {bubbles:true}));
  }
  function refreshEditor(e) {
    try {
      if (!e.frame?.contentDocument || !e.loaded) return;
      const controls = findControls(e.frame.contentDocument);
      e.controls = controls;
      const ready = controls.detail && controls.finish && taskMatches(e);
      if (ready && !e.hydrated) {
        if (!e.dirty) e.text = controls.detail.value ?? controls.detail.textContent ?? '';
        e.hydrated = true;
        e.textarea.value = e.text;
      }
      if (ready) {
        const lc = lateControls(e.frame.contentDocument);
        e.lateRequired = lc.required;
        if (lc.options.length) e.lateOptions = lc.options;
        else if (lc.required && !e.lateLoadTried && lc.box) {
          // Some K2 dropdowns build their list on first open: open once, then close.
          e.lateLoadTried = true;
          try {
            lc.box.querySelector('a.input-control')?.click();
            const w = e.frame.contentWindow;
            setTimeout(() => { try { w.jQuery?.(lc.select).dropdown('hidedropdown'); } catch {} refreshEditor(e); }, 400);
          } catch {}
        }
        // Pick up a reason chosen directly in the native form (ดูผล / ฟอร์ม).
        if (lc.required && !e.lateTouched && lc.current) {
          e.lateValue = lc.current;
          if (isOtherText(lateText(e)) && !e.lateDetail) {
            const input = findLateDetailInput(e.frame.contentDocument);
            if (input?.value) e.lateDetail = input.value;
          }
        }
        drawLate(e);
      }
      const late = lateOk(e);
      e.finishButton.disabled = !ready || !nativeEnabled(controls.detail) || !nativeEnabled(controls.finish) || e.locked || !e.text.trim() || !late;
      if (!e.locked) e.status.textContent = !ready ? 'ไม่พบช่อง/ปุ่มที่ตรงกัน: ตรวจฟอร์มใน popup'
        : !late ? (e.lateRequired && !e.lateOptions?.length ? 'งานเลยกำหนด: โหลดตัวเลือก Late reason ไม่ได้ — เลือกเองใน ดูผล / ฟอร์ม'
          : !e.lateValue ? 'งานเลยกำหนด: เลือก Late reason ก่อน Finish' : 'กรอกรายละเอียดของ Other ก่อน Finish')
        : 'พร้อม — ไฟล์จะอัปโหลดเมื่อยืนยัน Finish';
    } catch {
      e.finishButton.disabled = true;
      e.status.textContent = 'อ่านฟอร์มไม่ได้ — ใช้ > Open Form';
    }
  }
  async function prepareEditor(e) {
    if (e.frame) {refreshEditor(e);return;}
    if (e.preparing) return e.preparing;
    e.preparing = (async () => {
      e.status.textContent = 'กำลังเปิดฟอร์มของงานนี้…';
      const url = await getUrlForSerial(e.serial);
      const safe = url && safeUrl(url);
      if (!safe) {e.status.textContent = 'ไม่พบ URL งาน กรุณา Refresh Worklist';return;}
      const expected = new URL(safe);
      if (!/\/Business\.Assignee2\.FORM\/?$/i.test(expected.pathname) || expected.searchParams.get('SerialNo') !== e.serial || !expected.searchParams.get('reqID') || !/^\d+$/.test(expected.searchParams.get('SeqID') || '')) {
        e.status.textContent = 'ลิงก์ไม่ตรงกับ Task / ไม่ใช่ฟอร์มที่รองรับ'; return;
      }
      e.url = safe;
      const frame = document.createElement('iframe');
      frame.setAttribute('data-local-worklist-detail','1');
      frame.title = 'แนบไฟล์ / ฟอร์มงาน ' + e.folio;
      // Render offscreen (not display:none) so K2 initializes native controls.
      frame.style.cssText = 'position:fixed;left:-12000px;top:0;width:1100px;height:750px;border:0';
      e.frame = frame;if(e.reviewButton)e.reviewButton.hidden=false;
      const timeout = setTimeout(() => {if (!e.loaded) e.status.textContent = 'โหลดฟอร์มเกินเวลา เปิด popup เพื่อตรวจสอบ';}, FINISH_CONFIG.frameTimeout);
      frame.addEventListener('load', () => {
        clearTimeout(timeout);e.loaded = true;refreshEditor(e);
        try {
          e.observer?.disconnect();
          let timer;
          setTimeout(()=>e.observer?.disconnect(), FINISH_CONFIG.frameTimeout);
          e.observer = new MutationObserver(() => {clearTimeout(timer);timer=setTimeout(() => refreshEditor(e),250);});
          if (frame.contentDocument?.body) e.observer.observe(frame.contentDocument.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','aria-disabled','class']});
          frame.contentDocument?.addEventListener('input', event => {
            if (event.isTrusted && event.target === e.controls?.detail) {
              e.text = event.target.value ?? event.target.textContent ?? '';
              e.textarea.value = e.text; e.dirty = true; refreshEditor(e);
            }
          });
        } catch {e.status.textContent = 'ไม่สามารถอ่านฟอร์ม กรุณาใช้ Open Form';}
      });
      frame.src = safe;document.body.appendChild(frame);
    })().finally(() => {e.preparing = null;});
    return e.preparing;
  }
  function showNativeResult(e) {
    if (!e.frame) return;
    const box = document.createElement('section');box.className='wl-result-box';box.dataset.serial=e.serial;
    box.style.cssText='position:fixed;inset:2%;z-index:999995;background:white;padding:12px;box-shadow:0 0 0 100vmax #0006';
    const label=document.createElement('p');label.textContent='ตรวจผลจากระบบ — '+e.folio+' (ยังไม่ยืนยันว่าปิดงานสำเร็จ)';
    const close=document.createElement('button');close.className='wl-ui-button';close.type='button';close.textContent='กลับตาราง';
    close.onclick=()=>{
      if(batchBusy||submitting){label.textContent='กำลังดำเนินการ กรุณารอคิวเสร็จก่อนกลับตาราง';return;}
      if (e.finishAttempted) {
        const otherDrafts=[...editors.values()].some(item => item !== e &&
          !item.finishAttempted && (item.dirty || item.files?.length));
        if (otherDrafts && !confirm('มีข้อความหรือไฟล์ที่ยังไม่ได้ส่งในงานอื่น การรีเฟรชจะล้างข้อมูลเหล่านั้น ต้องการกลับตารางและรีเฟรชหรือไม่?')) return;
        close.disabled=true;
        // Reload this Worklist document only; never reload the submitted task form.
        window.location.reload();
        return;
      }
      e.frame.style.cssText='position:fixed;left:-12000px;top:0;width:1100px;height:750px;border:0';
      box.remove();
    };
    box.append(label,close);document.body.appendChild(box);
    e.frame.style.cssText='position:fixed;left:3%;top:120px;width:94%;height:calc(95vh - 120px);z-index:999996;background:white;border:1px solid #ccc';
  }
  function showUploads(e) {
    if (uploadPanel) {uploadPanel.focus();return;}
    const panel=document.createElement('section');panel.className='wl-upload-dialog';uploadPanel=panel;
    panel.tabIndex=-1;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');
    panel.style.cssText='position:fixed;left:50%;top:15%;transform:translateX(-50%);width:min(560px,90vw);z-index:999995;background:white;border:1px solid #cbd5e1;border-radius:14px;padding:22px;box-shadow:0 0 0 100vmax #0007;font:14px sans-serif;color:#1e293b';
    const title=document.createElement('h3');title.textContent='แนบไฟล์ — '+e.folio;
    const note=document.createElement('p');note.textContent='เลือกได้สูงสุด 3 ไฟล์ · ไฟล์ละไม่เกิน 5 MB · เรียงลง FILE 1–3 ตามตัวอย่าง';
    const picker=document.createElement('input');picker.type='file';picker.multiple=true;picker.accept=WorklistAttachments.accept;picker.disabled=e.locked;
    const list=document.createElement('div');
    const error=document.createElement('p');error.style.color='#b91c1c';error.setAttribute('role','status');
    const reminder=document.createElement('p');reminder.textContent='ไฟล์ยังไม่ถูกอัปโหลดจนกว่าจะกด Finish และยืนยัน อย่ารีเฟรชหน้าหากยังไม่ได้ส่ง';
    const close=document.createElement('button');close.className='wl-ui-button';close.type='button';close.textContent='เก็บไฟล์ที่เลือก / กลับตาราง';
    function draw() {
      list.replaceChildren();
      e.files.forEach((file,index)=>{
        const row=document.createElement('div');row.className='wl-attachment-row';row.style.cssText='display:flex;justify-content:space-between;gap:8px;padding:10px 0;border-bottom:1px solid #e2e8f0';
        const name=document.createElement('span');name.textContent=`FILE ${index+1}: ${file.name} (${(file.size/1024/1024).toFixed(2)} MB)`;
        const remove=document.createElement('button');remove.className='wl-ui-button';remove.type='button';remove.textContent='ลบ';remove.disabled=e.locked;
        remove.onclick=()=>{if(e.locked)return;e.files.splice(index,1);draw();};row.append(name,remove);list.appendChild(row);
      });
      e.uploadButton.textContent='แนบไฟล์ ('+e.files.length+'/3)';
    }
    picker.onchange=()=>{
      try {
        if(e.locked)return;
        const files=[...e.files,...picker.files];WorklistAttachments.validate(files);
        e.files=files;error.textContent='';draw();
      } catch(err){error.textContent=err.message;} finally {picker.value='';}
    };
    close.onclick=()=>{panel.remove();uploadPanel=null;};
    panel.append(title,note,picker,list,error,reminder,close);document.body.appendChild(panel);draw();panel.focus();
  }
  function encodeFile(file) {
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onerror=()=>reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
      reader.onload=()=>resolve({name:file.name,size:file.size,data:String(reader.result).split(',')[1]});
      reader.readAsDataURL(file);
    });
  }
  // v8.3: after Finish, watch the native form and clear the row only on a clear success.
  const finishedSerials = new Set();
  const FINISH_ERR = /error|fail|exception|invalid|ไม่สำเร็จ|ผิดพลาด|ไม่สามารถ/i;
  const FINISH_BUSY = /loading|please wait|processing|กำลัง|รอสักครู่/i;
  const FINISH_OK = /success|สำเร็จ|เรียบร้อย|completed?|finished|บันทึก(ข้อมูล)?แล้ว/i;
  function k2Message(doc) {
    const nodes = [...doc.querySelectorAll('[role="dialog"],[role="alertdialog"],.popup,.ui-dialog,.message-box,.notification,.toast')]
      .filter(visible).filter(n => !n.closest('.drop-menu'));
    return nodes.map(n => (n.innerText || n.textContent || '').trim()).filter(Boolean).join(' | ').slice(0, 300);
  }
  async function watchFinishResult(e, doc, controls) {
    const until = Date.now() + 30000;
    let msgSince = 0, lastMsg = '', goneSince = 0;
    while (Date.now() < until) {
      await new Promise(r => setTimeout(r, 300));
      let cur;
      try { cur = e.frame?.contentDocument; } catch { return {state:'unknown', msg:'อ่านฟอร์มหลังกด Finish ไม่ได้'}; }
      if (!cur || cur.readyState === 'loading') continue;
      if (cur === doc) {
        const blocked = [LATE_ALERT_ID, LATE_DETAIL_ALERT_ID].map(id => doc.getElementById(id)).find(visible);
        if (blocked && taskMatches(e) && controls.finish.isConnected) return {state:'blocked', msg:blocked.textContent.trim()};
        const msg = k2Message(doc);
        if (msg && !FINISH_BUSY.test(msg)) {
          if (FINISH_ERR.test(msg)) return {state:'error', msg};
          if (FINISH_OK.test(msg)) return {state:'done', msg};
          if (msg !== lastMsg) { lastMsg = msg; msgSince = Date.now(); }
          else if (Date.now() - msgSince > 4000) return {state:'unknown', msg:'มีหน้าต่างจากระบบ: ' + msg};
        }
        // The task form was closed/replaced in place: button, field and SEQ all gone.
        if (!visible(controls.finish) && !visible(controls.detail) && !visible(doc.getElementById(SEQ_ID))) {
          if (!goneSince) goneSince = Date.now();
          else if (Date.now() - goneSince >= 1000) return {state:'done', msg:'ฟอร์มปิดหลัง Finish'};
        } else goneSince = 0;
      } else {
        // The iframe navigated away after Finish.
        if (cur.querySelector('input[type="password"]')) return {state:'unknown', msg:'Session หมดอายุ — ตรวจผลเอง'};
        const text = (cur.body?.innerText || '').trim();
        if (!text) continue;
        if (FINISH_ERR.test(text.slice(0, 1500)) && !FINISH_OK.test(text.slice(0, 1500))) return {state:'error', msg:text.slice(0, 150)};
        const again = findControls(cur);
        if (!again.finish && !again.detail) return {state:'done', msg:'ระบบเปลี่ยนหน้าหลัง Finish'};
        // Same form came back with Finish still available: keep waiting, then report unknown.
      }
    }
    return {state:'unknown', msg:'ยังยืนยันผลไม่ได้ภายใน 30 วินาที'};
  }
  function clearFinishedRow(e) {
    finishedSerials.add(e.serial);
    try { e.observer?.disconnect(); } catch {}
    document.querySelectorAll('.wl-result-box').forEach(b => { if (b.dataset.serial === e.serial) b.remove(); });
    try { e.frame?.remove(); } catch {}
    e.frame = null; e.selected = false;
    document.querySelectorAll(ROW_SELECTOR).forEach(r => { if (r.getAttribute('data-serial') === e.serial) r.classList.add('wl-finished-row'); });
    urgentFoliosMap.delete(e.serial); pendingLinks.delete(e.serial); cacheDrop(e.serial);
    editors.delete(e.serial);
    updateBulkCount();
  }
  let submitting = false;
  let batchBusy = false;
  let bulkNotice = null;
  async function finishFromRow(e,event,batchConfirmed=false) {
    if(!event.isTrusted || e.locked || submitting || (batchBusy && !batchConfirmed))return;
    refreshEditor(e);if(e.finishButton.disabled)return;
    if(!e.text.trim() || e.text.length>4000){e.status.textContent='กรอก Detail Finish 1–4,000 ตัวอักษร';return;}
    try {WorklistAttachments.validate(e.files);}catch(err){e.status.textContent=err.message;return;}
    if(!lateOk(e)){e.status.textContent='งานเลยกำหนด: เลือก Late reason ก่อน Finish';return;}
    if(e.lateDetail && e.lateDetail.length>4000){e.status.textContent='Late detail ยาวเกิน 4,000 ตัวอักษร';return;}
    const lateLine=e.lateRequired?'\nLate reason: '+(lateText(e)||e.lateValue)+(isOtherText(lateText(e))?' — '+e.lateDetail:''):'';
    if(!batchConfirmed && !confirm('Finish งาน '+e.folio+'?\nแนบ '+e.files.length+' ไฟล์ และส่ง DETAIL FINISH ของงานนี้'+lateLine+'\nกดยกเลิกหากยังไม่ถึงวันส่ง'))return;
    submitting=true;e.locked=true;e.finishButton.disabled=true;e.textarea.disabled=true;e.uploadButton.disabled=true;
    let clicked=false,validationBlocked=false,filesUploaded=false,done=false;
    try {
      const doc=e.frame.contentDocument;
      const controls=findControls(doc);
      const check=()=>{
        if(e.frame.contentDocument!==doc || !taskMatches(e) || !controls.detail?.isConnected || !controls.finish?.isConnected)throw Error('ฟอร์มหรือ Task เปลี่ยน — ยังไม่ได้กด Finish');
      };
      check();
      if(!nativeEnabled(controls.detail)||!nativeEnabled(controls.finish))throw Error('ฟอร์มยังไม่พร้อม');
      const files=await Promise.all(e.files.map(encodeFile));
      if(files.length)await WorklistAttachments.upload(doc,files,check,(i,n)=>{e.status.textContent=`กำลังอัปโหลด ${i}/${n}…`;});
      filesUploaded=files.length>0;
      check();setNativeText(controls.detail,e.text);
      await new Promise(resolve=>setTimeout(resolve,750));check();
      if(controls.detail.value!==e.text || !nativeEnabled(controls.finish))throw Error('ฟอร์มยังไม่รับข้อความหรือปุ่มไม่พร้อม — ยังไม่ได้กด Finish');
      await applyLateReason(e,doc,check);
      if(controls.detail.value!==e.text || !nativeEnabled(controls.finish))throw Error('ฟอร์มเปลี่ยนหลังเลือก Late reason — ยังไม่ได้กด Finish');
      clicked=true;e.finishAttempted=true;controls.finish.click(); // explicit trusted click + confirmation only
      e.status.textContent='ส่งคำสั่งแล้ว — กำลังรอผลจากระบบ…';
      const result=await watchFinishResult(e,doc,controls);
      if(result.state==='blocked'){
        // K2 validation rejected the click: nothing was submitted. Unlock to fix and retry.
        validationBlocked=true;e.finishAttempted=false;
        if(e.files.length){e.files=[];e.uploadButton.textContent='แนบไฟล์ (0/3)';}
        e.status.textContent='ระบบไม่รับ: '+(result.msg||'ข้อมูล Late reason ไม่ครบ')+' — แก้แล้วกด Finish อีกครั้ง'+(filesUploaded?' (ไฟล์อยู่ในฟอร์มแล้ว)':'');
      } else if(result.state==='done'){
        done=true;e.status.textContent='ปิดงานแล้ว';
      } else {
        e.status.textContent=(result.state==='error'?'ระบบแจ้ง: ':'')+result.msg+' — งานยังค้างอยู่ กด ดูผล / ฟอร์ม';
      }
    } catch(err) {
      e.status.textContent=clicked?'ส่งคำสั่งแล้ว แต่ยังยืนยันผลไม่ได้':err.message;
    } finally {
      submitting=false;
      // Keep locked even on a partial upload; review the native form before any retry.
      // Exception: K2 visibly rejected the click on validation, so nothing was submitted.
      if(validationBlocked){e.locked=false;e.textarea.disabled=false;e.uploadButton.disabled=false;const msg=e.status.textContent;drawLate(e);refreshEditor(e);e.status.textContent=msg;}
      e.reviewButton.hidden=false;
      if(e.selected && clicked && !validationBlocked){e.selected=false;if(e.selectBox)e.selectBox.checked=false;}
      if(done){clearFinishedRow(e);if(bulkNotice&&!batchConfirmed)bulkNotice.textContent='ปิดงาน '+e.folio+' แล้ว';}
      updateBulkCount();
    }
    return {clicked:clicked&&!validationBlocked, done, status:e.status.textContent};
  }
  function currentEditors() {
    return [...editors.values()].filter(e => e.textarea?.isConnected);
  }
  function updateBulkCount() {
    const label=document.getElementById('wl-bulk-count');
    if(label)label.textContent='เลือก '+currentEditors().filter(e=>e.selected&&!e.locked).length+' งาน';
  }
  function installBulkToolbar(body) {
    const existing=document.getElementById('wl-bulk-toolbar');
    if(existing){if(existing.parentElement!==document.body)document.body.appendChild(existing);return;}
    const bar=document.createElement('div');bar.id='wl-bulk-toolbar';
    const count=document.createElement('strong');count.id='wl-bulk-count';count.textContent='เลือก 0 งาน';
    const make=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='wl-ui-button';b.textContent=label;b.onclick=fn;return b;};
    const all=make('เลือกทั้งหมด',()=>{if(batchBusy||submitting)return;currentEditors().forEach(e=>{if(!e.locked){e.selected=true;e.selectBox.checked=true;}});updateBulkCount();});
    const clear=make('ล้างการเลือก',()=>{if(batchBusy||submitting)return;currentEditors().forEach(e=>{e.selected=false;e.selectBox.checked=false;});updateBulkCount();});
    bulkNotice=document.createElement('span');bulkNotice.className='wl-bulk-note';
    bulkNotice.textContent='กรอกข้อความ/แนบไฟล์ → เลือกงาน → เตรียมฟอร์ม → Finish';
    const prepare=make('เตรียมฟอร์มที่เลือก',async event=>{
      if(!event.isTrusted||batchBusy||submitting)return;
      const chosen=currentEditors().filter(e=>e.selected&&!e.locked);
      if(!chosen.length){bulkNotice.textContent='เลือกงานก่อน';return;}
      batchBusy=true;
      try {
        for(let i=0;i<chosen.length;i++){
          const e=chosen[i];bulkNotice.textContent=`เตรียม ${i+1}/${chosen.length}: ${e.folio}`;
          await prepareEditor(e);
          const deadline=Date.now()+FINISH_CONFIG.frameTimeout;
          let ready=false, since=0;
          while(Date.now()<deadline){
            refreshEditor(e);
            if(e.controls?.detail&&e.controls?.finish&&taskMatches(e)&&nativeEnabled(e.controls.detail)&&nativeEnabled(e.controls.finish)){
              if(!since)since=Date.now();
              if(Date.now()-since>=750){ready=true;break;}
            }else since=0;
            await new Promise(resolve=>setTimeout(resolve,250));
          }
          if(!ready)throw Error('ฟอร์มไม่พร้อม: '+e.folio+' — กดดูผล / ฟอร์ม');
        }
        bulkNotice.textContent='เตรียมครบ '+chosen.length+' งาน — ยังไม่ได้ส่ง Finish';
      }catch(err){bulkNotice.textContent=err.message;}finally{batchBusy=false;}
    });
    const submit=make('Finish งานที่เลือก',async event=>{
      if(!event.isTrusted||batchBusy||submitting)return;
      const chosen=currentEditors().filter(e=>e.selected&&!e.locked);
      if(!chosen.length){bulkNotice.textContent='เลือกงานก่อน';return;}
      for(const e of chosen){
        refreshEditor(e);
        if(!lateOk(e)){bulkNotice.textContent='งานเลยกำหนด เลือก Late reason ก่อน: '+e.folio;return;}
        if(!e.text.trim()||e.text.length>4000||e.finishButton.disabled){bulkNotice.textContent='กรอกข้อความและเตรียมฟอร์มให้พร้อม: '+e.folio;return;}
        try{WorklistAttachments.validate(e.files);}catch(err){bulkNotice.textContent=e.folio+': '+err.message;return;}
      }
      const names=chosen.map(e=>e.folio+' ('+e.files.length+' ไฟล์'+(e.lateRequired?', Late: '+(lateText(e)||e.lateValue):'')+')').join('\n');
      if(!confirm('ส่ง Finish '+chosen.length+' งานตามลำดับ?\n'+names+'\n\nงานที่ปิดสำเร็จจะหายจากตาราง งานที่ไม่สำเร็จจะค้างไว้และหยุดคิว'))return;
      batchBusy=true;submit.disabled=true;let sent=0;
      // Freeze this batch's drafts/files while awaiting uploads.
      chosen.forEach(e=>{e.textarea.disabled=true;e.uploadButton.disabled=true;e.selectBox.disabled=true;if(e.lateSelect)e.lateSelect.disabled=true;if(e.lateDetailInput)e.lateDetailInput.disabled=true;});
      try {
        for(const e of chosen){
          bulkNotice.textContent='กำลังส่ง '+(sent+1)+'/'+chosen.length+': '+e.folio;
          const result=await finishFromRow(e,event,true);
          if(!result?.clicked)throw Error('หยุดที่ '+e.folio+': '+(result?.status||'ฟอร์มไม่พร้อม'));
          if(!result.done)throw Error('หยุดคิว: '+e.folio+' ยังไม่ปิด — '+result.status);
          sent++;
        }
        bulkNotice.textContent='ปิดงานแล้ว '+sent+'/'+chosen.length+' งาน';
      }catch(err){bulkNotice.textContent=err.message+' · ปิดแล้ว '+sent+'/'+chosen.length;}
      finally{
        batchBusy=false;submit.disabled=false;
        chosen.forEach(e=>{if(!e.locked){e.textarea.disabled=false;e.uploadButton.disabled=false;e.selectBox.disabled=false;drawLate(e);}});
        updateBulkCount();
      }
    });
    submit.classList.add('wl-bulk-submit');
    const refresh=make('รีเฟรชรายการ',()=>{
      if(batchBusy||submitting)return;
      const drafts=currentEditors().some(e=>!e.finishAttempted&&(e.dirty||e.files?.length));
      if(drafts&&!confirm('มีข้อความหรือไฟล์ที่ยังไม่ได้ส่ง รีเฟรชแล้วข้อมูลจะหาย ต้องการรีเฟรชหรือไม่?'))return;
      window.location.reload();
    });
    bar.append(count,all,clear,prepare,submit,refresh,bulkNotice);
    // Keep the dock outside K2's clipping/re-rendered Worklist container.
    document.body.appendChild(bar);
    const spacer=document.createElement('div');spacer.id='wl-bulk-spacer';spacer.setAttribute('aria-hidden','true');
    document.body.appendChild(spacer);
    const fit=()=>{spacer.style.height=(bar.getBoundingClientRect().height+20)+'px';};
    fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(bar);
    window.addEventListener('resize',fit);
  }

  function layoutWorklistRow(row) {
    // Presentation only: preserve native cells, handlers and the reader's indexes.
    const cells = [...row.querySelectorAll('.WorklistItemGridCell')];
    for (const [index, role] of [[1,'folio'],[2,'start'],[3,'comment']]) {
      if (cells[index]) cells[index].dataset.wlColumn=role;
    }
    for (const [selector,role] of [
      ['.expect-date-cell','expect'],['.remain-days-cell','remaining'],
      ['.finish-detail-cell','detail'],['.finish-upload-cell','upload'],['.finish-action-cell','finish']
    ]) {
      const cell=row.querySelector(selector);if(cell)cell.dataset.wlColumn=role;
    }
    const last=row.lastElementChild;
    if(last && !last.classList.contains('finish-action-cell'))last.dataset.wlColumn='menu';
    row.classList.add('wl-fit-row');
  }
  function hideActivityColumn() {
    const header=document.querySelector('.WorkListGridHeader tr');
    if(!header)return;
    const definitions=[
      ['.expect-date-col','expect'],['.remain-days-col','remaining'],
      ['.finish-detail-head','detail'],['.finish-upload-head','upload'],['.finish-action-head','finish']
    ];
    for(const [selector,role] of definitions){const th=header.querySelector(selector);if(th)th.dataset.wlColumn=role;}
    for(const th of header.children){
      const key=th.getAttribute('data-key')||'';
      const title=th.textContent.trim().replace(/\s+/g,' ').toLowerCase();
      if(key==='Folio'||title==='folio')th.dataset.wlColumn='folio';
      if(/^(StartDate|TaskStartDate)$/.test(key)||title==='task start date')th.dataset.wlColumn='start';
      if(key==='ProcessName'||title==='detail comment'||title==='workflow name')th.dataset.wlColumn='comment';
    }
    header.classList.add('wl-fit-row');
    document.querySelectorAll(ROW_SELECTOR).forEach(layoutWorklistRow);
    // Only release height constraints along the Worklist body-table path.
    // Do not change page, dialog or task iframe dimensions.
    const section=document.querySelector('.WorklistItemSectionDiv');
    const firstRow=section?.querySelector(ROW_SELECTOR);
    if(section && firstRow){
      let node=firstRow.parentElement;
      while(node && section.contains(node)){
        node.classList.add('wl-auto-height');
        if(node===section)break;
        node=node.parentElement;
      }
    }
  }

  function addFinishHeaders() {
    const row = document.querySelector('.WorkListGridHeader tr');
    const specs=[['detail','DETAIL FINISH','260px'],['upload','แนบไฟล์','110px'],['action','Finish','150px']];
    for (const [key,label,width] of specs) {
      document.querySelectorAll('.table-header-colgroup,.table-body-colgroup').forEach(group => {
        if (!group.querySelector('.finish-'+key+'-col')) {
          const col=document.createElement('col');col.className='finish-'+key+'-col';col.style.width=width;
          group.insertBefore(col,group.lastElementChild);
        }
      });
      if (row && !row.querySelector('.finish-'+key+'-head')) {
        const th=document.createElement('th');th.className='worklist-grid-column-header finish-'+key+'-head';th.textContent=label;
        row.insertBefore(th,row.lastElementChild);
      }
    }
  }
  function addFinishCells(row, serial, folio) {
    let e=editors.get(serial);
    if (!e) {e={serial,folio,text:'',dirty:false,locked:false,files:[]};editors.set(serial,e);}
    row.querySelectorAll('.finish-detail-cell,.finish-upload-cell,.finish-action-cell').forEach(n => n.remove());
    const cells=['detail','upload','action'].map(key => {
      const td=document.createElement('td');td.className='finish-'+key+'-cell';td.style.cssText='padding:6px;vertical-align:top;border-left:1px solid #ddd';
      td.addEventListener('click',event=>event.stopPropagation());td.addEventListener('dblclick',event=>event.stopPropagation());
      row.insertBefore(td,row.lastElementChild);return td;
    });
    const choice=document.createElement('label');choice.className='wl-task-choice';
    const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=!!e.selected;checkbox.disabled=e.locked||batchBusy;
    checkbox.setAttribute('aria-label','เลือกงาน '+folio);checkbox.onchange=()=>{e.selected=checkbox.checked;updateBulkCount();};
    e.selectBox=checkbox;choice.append(checkbox,document.createTextNode('เลือกงานนี้'));cells[0].appendChild(choice);
    const input=document.createElement('textarea');input.placeholder='กรอก DETAIL FINISH';input.value=e.text;input.rows=3;input.maxLength=4000;input.disabled=e.locked;
    input.setAttribute('aria-label','DETAIL FINISH '+folio);input.style.cssText='width:100%;box-sizing:border-box;resize:vertical;min-height:65px';
    input.className='wl-detail-input';
    // Typing is local only; opening a form is an explicit read-only action.
    input.oninput=()=>{e.text=input.value;e.dirty=true;if(e.controls)refreshEditor(e);};
    e.textarea=input;cells[0].appendChild(input);
    // v8.2: Late reason (+ Late detail when "Other"), shown for overdue tasks.
    const lateWrap=document.createElement('div');lateWrap.className='wl-late-wrap';lateWrap.hidden=true;
    const lateLabel=document.createElement('label');lateLabel.textContent='* LATE REASON';
    const lateSelect=document.createElement('select');lateSelect.className='wl-late-select';
    lateSelect.setAttribute('aria-label','LATE REASON '+folio);
    lateSelect.onchange=()=>{e.lateValue=lateSelect.value;e.lateTouched=true;drawLate(e);if(e.controls)refreshEditor(e);};
    const lateDetail=document.createElement('textarea');lateDetail.className='wl-late-detail';lateDetail.rows=2;lateDetail.maxLength=4000;
    lateDetail.placeholder='กรอก LATE DETAIL (เมื่อเลือก Other)';lateDetail.setAttribute('aria-label','LATE DETAIL '+folio);lateDetail.hidden=true;
    lateDetail.oninput=()=>{e.lateDetail=lateDetail.value;e.lateTouched=true;if(e.controls)refreshEditor(e);};
    lateWrap.append(lateLabel,lateSelect,lateDetail);cells[0].appendChild(lateWrap);
    e.lateWrap=lateWrap;e.lateSelect=lateSelect;e.lateDetailInput=lateDetail;drawLate(e);
    const upload=document.createElement('button');upload.className='wl-ui-button wl-upload-button';upload.type='button';upload.textContent='แนบไฟล์ ('+e.files.length+'/3)';upload.disabled=e.locked;upload.onclick=()=>showUploads(e);e.uploadButton=upload;cells[1].appendChild(upload);
    const prepare=document.createElement('button');prepare.className='wl-ui-button wl-prepare-button';prepare.type='button';prepare.textContent='เตรียมฟอร์ม';
    prepare.onclick=()=>prepareEditor(e);cells[2].appendChild(prepare);
    const finish=document.createElement('button');finish.className='wl-ui-button wl-finish-button';finish.type='button';finish.textContent='Finish';finish.disabled=true;
    finish.style.cssText='padding:7px 16px';finish.onclick=event=>finishFromRow(e,event);e.finishButton=finish;
    const status=document.createElement('small');status.style.cssText='display:block;white-space:normal;margin-top:5px';
    status.textContent=e.locked?'ส่งคำสั่งแล้ว ตรวจผลใน popup':'กรอก/เลือกไฟล์ แล้วกดเตรียมฟอร์ม (ยังไม่ส่งงาน)';e.status=status;
    const review=document.createElement('button');review.className='wl-ui-button wl-review-button';review.type='button';review.textContent='ดูผล / ฟอร์ม';review.hidden=!e.frame;
    review.onclick=()=>showNativeResult(e);e.reviewButton=review;
    cells[2].append(finish,status,review);refreshEditor(e);
  }

  function render(job, data) {
    if (!job.row.isConnected || job.row.getAttribute('data-serial') !== job.serial) return;
    job.expectCell.innerHTML = '<div class="injected-expect-data">' + escapeHtml(data.expectDate || data.error || 'ไม่พบวันที่') + '</div>';
    if (job.workflowCell && data.detailComment) {
      job.workflowCell.title = data.detailComment || '';
      job.workflowCell.innerHTML = '<span class="detail-comment-text">' + escapeHtml(data.detailComment || '—') + '</span>';
    }
    const days = getBusinessDaysUntilDue(data.expectDate);
    const total = getTotalDaysUntilDue(data.expectDate);
    let cls = 'na', label = '—';
    if (Number.isFinite(days) && Number.isFinite(total)) {
      if (total < 0) { cls = 'overdue'; label = 'เลยกำหนด'; }
      else if (total === 0) { cls = 'today'; label = 'วันนี้'; }
      else { cls = days <= 2 ? 'soon' : 'normal'; label = days + ' วันทำการ'; }
    }
    job.remainCell.innerHTML = '<div class="injected-remain-data"><span class="badge badge-' + cls + '">' + label + '</span></div>';
    const ed = editors.get(job.serial);
    if (ed && Number.isFinite(total)) { ed.overdue = total < 0; drawLate(ed); }
    if (Number.isFinite(total) && total <= 2) {
      urgentFoliosMap.set(job.serial, {diffDays:total, htmlText:'<span class="modal-folio-text">' + escapeHtml(job.folioText) + '</span><span class="modal-status-tag">' + (total < 0 ? 'เลยกำหนด' : total === 0 ? 'วันนี้' : 'อีก ' + total + ' วัน') + '</span>'});
    } else urgentFoliosMap.delete(job.serial);
  }

  function enqueueRow(row) {
    const serial = row.getAttribute('data-serial');
    if (!serial) return;
    if (finishedSerials.has(serial)) { row.classList.add('wl-finished-row'); return; }
    if (states.get(row) === serial && row.querySelector('.expect-date-cell') && row.querySelector('.finish-detail-cell')) return;
    states.set(row, serial);
    row.querySelectorAll('.expect-date-cell,.remain-days-cell,.finish-detail-cell,.finish-upload-cell,.finish-action-cell').forEach(e => e.remove());
    const gridCells = row.querySelectorAll('.WorklistItemGridCell');
    const workflowCell = gridCells.length >= 4 ? gridCells[3] : null;
    const folioText = gridCells.length >= 2 ? gridCells[1].textContent.trim() : serial;
    const cells = addCellToRow(row);
    if (!cells) return;
    addFinishCells(row, serial, folioText);
    layoutWorklistRow(row);
    const job = {row, serial, folioText, workflowCell, ...cells};
    const cached = cacheGet(serial);
    if (cached) {
      render(job, cached.data); job.hasCached = true;
      if (Date.now() - cached.at < DATE_FRESH_MS) return; // fresh: no form read needed
    }
    queueRow(job);
  }

  function queueRow(job) {
    if (!urlMap.has(job.serial)) {
      pendingLinks.set(job.serial,job);
      if(!job.hasCached)job.expectCell.textContent='รอลิงก์งาน — กด Refresh ↻';
      return; // Never consume a worker while waiting for a missing URL.
    }
    queue.push(job);processQueue();
  }
  setInterval(() => {
    for(const [serial,job] of pendingLinks) {
      if(!job.row.isConnected){pendingLinks.delete(serial);continue;}
      if(urlMap.has(serial)){pendingLinks.delete(serial);queueRow(job);}
    }
  },500);
  async function readWithRetry(job,url) {
    let data={};
    for(let attempt=1;attempt<=READ_MAX_ATTEMPTS;attempt++){
      if(!job.row.isConnected)return data;
      if(!job.hasCached)job.expectCell.textContent='กำลังอ่านวันที่… ('+attempt+'/'+READ_MAX_ATTEMPTS+')';
      data=await fetchDataFromIframe(url,partial=>render(job,partial));
      if(data.expectDate || data.error==='Session หมดอายุ' || data.error==='ไม่สามารถเข้าถึงฟอร์ม')return data;
      if(attempt<READ_MAX_ATTEMPTS){
        const delay=attempt*5000;
        if(!job.hasCached)job.expectCell.textContent='อ่านไม่สำเร็จ — ลองใหม่ใน '+delay/1000+' วินาที';
        await new Promise(resolve=>setTimeout(resolve,delay));
      }
    }
    return {...data,error:'อ่านไม่สำเร็จครบ 3 ครั้ง — กดอ่านใหม่'};
  }
  async function runJob(job) {
    if (!job.row.isConnected) return;
    const cached=cacheGet(job.serial);
    if(cached && Date.now()-cached.at<DATE_FRESH_MS){render(job,cached.data);return;}
    const url=urlMap.get(job.serial);
    if(!url){queueRow(job);return;}
    let promise=inFlight.get(job.serial);
    if(!promise){
      promise=readWithRetry(job,url);
      inFlight.set(job.serial,promise);
      promise.finally(()=>inFlight.delete(job.serial));
    }
    const data=await promise;
    if(!data.expectDate && job.hasCached)return; // keep the cached date on a failed refresh
    render(job,data);
    if(data.expectDate)cachePut(job.serial,data);
    else if(job.row.isConnected){
      const retry=document.createElement('button');retry.type='button';retry.className='wl-ui-button';retry.textContent='อ่านใหม่';
      retry.onclick=event=>{event.stopPropagation();retry.disabled=true;queueRow(job);};
      job.expectCell.appendChild(retry);
    }
  }
  function processQueue() {
    while (active < READ_CONCURRENCY && queue.length) {
      const job = queue.shift(); active++;
      runJob(job).catch(() => { if (!job.hasCached) render(job, {}); }).finally(() => {
        active--; processQueue(); maybeShowPopup();
      });
    }
  }
  function scheduleCleanup() {
    clearTimeout(cleanupTimer);
    cleanupTimer = setTimeout(() => document.querySelectorAll(ROW_SELECTOR).forEach(enqueueRow), 150);
  }

  function init() {
    injectStyles();
    addHeaderColumn();
    addFinishHeaders();
    hideActivityColumn();

    const body = document.querySelector('.WorklistItemSectionDiv');
    if (!body) {
      setTimeout(init, 500);
      return;
    }

    try {
      installBulkToolbar(body);
      body.querySelectorAll(ROW_SELECTOR).forEach(enqueueRow);
      setTimeout(maybeShowPopup, 1500); // all rows may come from cache with no reads queued

      const observer = new MutationObserver(mutations => {
        // Ignore our own text, textarea, status and cell updates.
        const rows=new Set();
        for(const m of mutations){
          if(m.type==='attributes'){rows.add(m.target);continue;}
          for(const node of m.addedNodes){
            if(node.nodeType!==1)continue;
            if(node.matches(ROW_SELECTOR))rows.add(node);
            node.querySelectorAll(ROW_SELECTOR).forEach(row=>rows.add(row));
          }
        }
        if(rows.size){addHeaderColumn();addFinishHeaders();rows.forEach(enqueueRow);hideActivityColumn();}
      });
      observer.observe(body, {childList:true,subtree:true,attributes:true,attributeFilter:['data-serial']});
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
