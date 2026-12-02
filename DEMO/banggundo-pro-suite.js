// ==UserScript==
// @name         BangGunDo Pro Navigator & Productivity Suite (with 5-Min Auto-Clear File Upload)
// @namespace    banggundo-pro-suite
// @version      3.3
// @updateURL    https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/banggundo-pro-suite.js
// @downloadURL  ‪https://raw.githubusercontent.com/gapsunzet1123/my-tampermonkey/refs/heads/main/DEMO/banggundo-pro-suite.js
// @description  ค้นหาหัวข้อทั้งหมด (8,800+), หัวข้อเข้าบ่อย, ปักหมุดโปรด, วันเวลาอัปเดตล่าสุด, เซฟประวัติย้อนหลัง, คัดลอกในคลิกเดียว, โหมดเต็มจอ, อัปโหลดไฟล์ไม่จำกัดขนาด พร้อมระบบลบไฟล์อัตโนมัติใน 5 นาที และปุ่มกากบาท [✕] ลบไฟล์ทันที
// @author       Antigravity
// @match        https://serene-shaw-aebabd.netlify.app/*
// @match        https://banggundo.net/*
// @match        https://*.banggundo.net/*
// @icon         https://serene-shaw-aebabd.netlify.app/static/favicon.ico
// @grant        GM_xmlhttpRequest
// @connect      firebasestorage.googleapis.com
// @run-at       document-idle
// ==/UserScript==

(function() {
    'use strict';

    // --- Configuration ---
    const DB_URL = "https://banggundo-b11fb.firebaseio.com/";
    const KEY_PINNED = "bgd_pinned_topics";
    const KEY_VISITS = "bgd_visit_counts";
    const KEY_HISTORY = "bgd_version_history";
    const KEY_CACHE = "bgd_all_topics_cache";
    const KEY_META_CACHE = "bgd_meta_cache";
    const CACHE_TTL_MS = 10 * 60 * 1000;

    // Firebase Storage Config (from BangGunDo V2 / banggundo.com)
    const STORAGE_CONFIG = {
        FILE_EXPIRY_MS: 5 * 60 * 1000,        // 5 นาที เคลียร์อัตโนมัติ
        STORAGE_BUCKET: 'banggundo-v2.firebasestorage.app',
        API_KEY: 'AIzaSyAtlbgItP9OVlyc8C18l981FdI-Kn7hiiU',
    };

    let allTopics = [];
    let currentTopic = "";
    let sortMode = "newest";
    let searchRequestId = 0;
    const knownAttachmentUrls = new Set();
    const deletedUrls = new Set();

    // --- Helper: Local Storage & Tracking ---
    function getPinned() {
        try { return JSON.parse(localStorage.getItem(KEY_PINNED) || '[]'); } catch (e) { return []; }
    }
    function isPinned(topic) {
        return getPinned().includes(topic);
    }
    function togglePin(topic) {
        if (!topic) return false;
        let pins = getPinned();
        const idx = pins.indexOf(topic);
        let status = false;
        if (idx >= 0) {
            pins.splice(idx, 1);
            status = false;
        } else {
            pins.unshift(topic);
            status = true;
        }
        localStorage.setItem(KEY_PINNED, JSON.stringify(pins));
        return status;
    }

    function getVisitCounts() {
        try { return JSON.parse(localStorage.getItem(KEY_VISITS) || '{}'); } catch (e) { return {}; }
    }
    function recordVisit(topic) {
        if (!topic || !topic.trim()) return;
        topic = topic.trim();
        const visits = getVisitCounts();
        visits[topic] = (visits[topic] || 0) + 1;
        localStorage.setItem(KEY_VISITS, JSON.stringify(visits));
    }

    function getMetaCache() {
        try { return JSON.parse(sessionStorage.getItem(KEY_META_CACHE) || '{}'); } catch (e) { return {}; }
    }
    function saveMetaCache(topic, dateStr, timeStr) {
        if (!topic) return;
        const cache = getMetaCache();
        cache[topic] = { date: dateStr || "", time: timeStr || "", ts: parseDateTime(dateStr, timeStr) };
        try { sessionStorage.setItem(KEY_META_CACHE, JSON.stringify(cache)); } catch (e) {}
    }

    function parseDateTime(dateStr, timeStr) {
        if (!dateStr) return 0;
        const p = dateStr.split('/');
        if (p.length !== 3) return 0;
        const day = parseInt(p[0], 10);
        const month = parseInt(p[1], 10) - 1;
        const year = parseInt(p[2], 10);
        let h = 0, m = 0;
        if (timeStr) {
            const tp = timeStr.split(':');
            if (tp.length >= 2) {
                h = parseInt(tp[0], 10);
                m = parseInt(tp[1], 10);
            }
        }
        return new Date(year, month, day, h, m).getTime();
    }

    function getHistory(topic) {
        try {
            const all = JSON.parse(localStorage.getItem(KEY_HISTORY) || '{}');
            return topic ? (all[topic] || []) : all;
        } catch (e) { return topic ? [] : {}; }
    }
    function saveSnapshot(topic, content) {
        if (!topic || !content || content.length < 5) return;
        try {
            const all = JSON.parse(localStorage.getItem(KEY_HISTORY) || '{}');
            if (!all[topic]) all[topic] = [];
            const list = all[topic];
            if (list.length > 0 && list[0].content === content) return;

            const now = new Date();
            const timeStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth()+1).padStart(2, '0')}/${now.getFullYear()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

            list.unshift({
                time: now.getTime(),
                timeStr: timeStr,
                length: content.length,
                content: content
            });
            if (list.length > 8) list.pop();
            all[topic] = list;
            localStorage.setItem(KEY_HISTORY, JSON.stringify(all));
        } catch (e) {
            console.warn("[BangGunDo Pro] LocalStorage full, skipping snapshot");
        }
    }

    // --- Format Helpers ---
    function formatBytes(bytes) {
        if (!bytes || bytes <= 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    function getFileIcon(filename) {
        const ext = (filename.split('.').pop() || '').toLowerCase();
        if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return '🖼️';
        if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return '📦';
        if (['pdf'].includes(ext)) return '📕';
        if (['doc', 'docx', 'odt'].includes(ext)) return '📄';
        if (['xls', 'xlsx', 'csv'].includes(ext)) return '📊';
        if (['ppt', 'pptx'].includes(ext)) return '📑';
        if (['js', 'ts', 'py', 'java', 'cs', 'cpp', 'html', 'css', 'json', 'sql', 'dart'].includes(ext)) return '💻';
        if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return '🎵';
        if (['mp4', 'mkv', 'avi', 'mov', 'webm'].includes(ext)) return '🎬';
        return '📎';
    }

    function escapeHtml(str) {
        return (str || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
    }

    function highlightMatch(text, query) {
        if (!query) return text;
        const idx = text.toLowerCase().indexOf(query.toLowerCase());
        if (idx === -1) return text;
        return text.substring(0, idx) +
            '<mark style="background:#fff8c5; padding:0 2px; font-weight:bold;">' +
            text.substring(idx, idx + query.length) + '</mark>' +
            text.substring(idx + query.length);
    }

    function formatTimeHM(date) {
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        return `${h}:${m}`;
    }

    // --- Toast Notification ---
    function showToast(msg, type = 'success') {
        let toast = document.getElementById('bgd-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'bgd-toast';
            document.body.appendChild(toast);
        }
        let typeClass = 'info';
        if (type === true || type === 'success') typeClass = 'success';
        else if (type === false || type === 'error') typeClass = 'error';
        else if (type === 'warn') typeClass = 'warn';

        toast.className = `bgd-toast show ${typeClass}`;
        toast.textContent = msg;
        clearTimeout(toast._timer);
        const duration = typeClass === 'error' ? 4500 : 2500;
        toast._timer = setTimeout(() => {
            toast.className = 'bgd-toast';
        }, duration);
    }

    // --- Unified React Input / Textarea Setter ---
    function setReactValue(element, val) {
        if (!element) return;
        element.focus();
        const lastVal = element.value;
        element.value = val;
        if (element._valueTracker) element._valueTracker.setValue(lastVal);

        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set ||
                             Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
        if (nativeSetter) {
            nativeSetter.call(element, val);
        } else {
            element.value = val;
        }

        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function getTextarea() {
        return document.getElementById('outlined-multiline-static') || document.querySelector('textarea');
    }

    function applyTopic(topic) {
        currentTopic = topic;
        const input = document.getElementById('outlined-name');
        setReactValue(input, topic);
        recordVisit(topic);
        updatePinButtonState();
        fetchSingleTopicMeta(topic);
        showToast(`📂 เปิดหัวข้อ: ${topic}`);
    }

    // --- Fetch Single Topic Meta (Date & Time) ---
    async function fetchSingleTopicMeta(topic) {
        if (!topic) return null;
        const metaBadge = document.getElementById('bgd-meta-badge');
        if (metaBadge) metaBadge.textContent = '🕒 กำลังตรวจวันเวลา...';

        try {
            const res = await fetch(`${DB_URL}masharecode-${encodeURIComponent(topic)}.json`);
            const data = await res.json();
            if (data && data.updateDate) {
                saveMetaCache(topic, data.updateDate, data.updateTime);
                upsertContentCacheEntry(topic, data);
                if (metaBadge) {
                    metaBadge.textContent = `🕒 แก้ไขล่าสุด: ${data.updateDate} ${data.updateTime || ''}`;
                    metaBadge.title = `วันที่และเวลาที่มีการบันทึกข้อมูลล่าสุดของหัวข้อ "${topic}"`;
                    metaBadge.style.display = 'inline-flex';
                }
                return { date: data.updateDate, time: data.updateTime || '', ts: parseDateTime(data.updateDate, data.updateTime) };
            } else {
                if (metaBadge) metaBadge.style.display = 'none';
            }
        } catch (e) {
            if (metaBadge) metaBadge.style.display = 'none';
        }
        return null;
    }

    async function fetchSingleTopicMetaSilently(topic) {
        try {
            const res = await fetch(`${DB_URL}masharecode-${encodeURIComponent(topic)}.json`);
            const data = await res.json();
            if (data && data.updateDate) {
                saveMetaCache(topic, data.updateDate, data.updateTime);
            }
        } catch (e) {}
    }

    // --- Fetch Topics from Firebase ---
    async function fetchTopics(forceRefresh = false) {
        if (!forceRefresh) {
            try {
                const cached = JSON.parse(sessionStorage.getItem(KEY_CACHE) || '{}');
                if (cached.timestamp && (Date.now() - cached.timestamp < CACHE_TTL_MS) && cached.topics) {
                    allTopics = cached.topics;
                    return allTopics;
                }
            } catch (e) {}
        }
        try {
            const res = await fetch(`${DB_URL}.json?shallow=true`);
            const data = await res.json();
            const prefix = "masharecode-";
            const topics = [];
            for (const key in data) {
                topics.push(key.startsWith(prefix) ? key.substring(prefix.length) : key);
            }
            topics.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
            allTopics = topics;
            sessionStorage.setItem(KEY_CACHE, JSON.stringify({
                timestamp: Date.now(),
                topics: allTopics
            }));
            return allTopics;
        } catch (err) {
            console.error("[BangGunDo Pro] Fetch error:", err);
            return allTopics;
        }
    }

    // --- Local IndexedDB Content Cache (Full-Text Log Search) ---
    const IDB_NAME = 'bgd_content_cache_db';
    const IDB_VERSION = 1;
    let contentCacheMap = new Map();
    let contentCacheLoaded = false;
    let contentCacheSyncInfo = { lastSyncTs: 0, count: 0 };
    let isSyncingContent = false;
    let cancelContentSyncFlag = false;
    let lastContentSearchLogs = '';

    function extractContentText(data) {
        if (typeof data === 'string') return data;
        if (!data || typeof data !== 'object') return '';
        const priorityKeys = ['content', 'code', 'text', 'data', 'value', 'body', 'message', 'detail'];
        for (const k of priorityKeys) {
            if (typeof data[k] === 'string' && data[k].length > 0) return data[k];
        }
        return Object.entries(data)
            .filter(([k, v]) => typeof v === 'string' && k !== 'updateDate' && k !== 'updateTime')
            .map(([, v]) => v)
            .join('\n');
    }

    function openContentIDB() {
        return new Promise((resolve, reject) => {
            if (!window.indexedDB) {
                reject(new Error('IndexedDB not supported'));
                return;
            }
            const req = indexedDB.open(IDB_NAME, IDB_VERSION);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('topics')) {
                    db.createObjectStore('topics', { keyPath: 'topic' });
                }
                if (!db.objectStoreNames.contains('meta')) {
                    db.createObjectStore('meta', { keyPath: 'key' });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('IDB open error'));
        });
    }

    async function loadContentCacheFromIDB() {
        if (contentCacheLoaded) return contentCacheMap;
        try {
            const db = await openContentIDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(['topics', 'meta'], 'readonly');
                const topicsStore = tx.objectStore('topics');
                const metaStore = tx.objectStore('meta');

                const allReq = topicsStore.getAll();
                allReq.onsuccess = () => {
                    contentCacheMap.clear();
                    for (const rec of (allReq.result || [])) {
                        contentCacheMap.set(rec.topic, rec);
                    }
                };
                const metaReq = metaStore.get('syncInfo');
                metaReq.onsuccess = () => {
                    if (metaReq.result) {
                        contentCacheSyncInfo = {
                            lastSyncTs: metaReq.result.lastSyncTs || 0,
                            count: metaReq.result.count || contentCacheMap.size
                        };
                    }
                };
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
            contentCacheLoaded = true;
        } catch (err) {
            console.warn('[BangGunDo Pro] IndexedDB load warning:', err);
        }
        return contentCacheMap;
    }

    async function saveContentEntriesToIDB(entries, syncTs = null) {
        try {
            const db = await openContentIDB();
            const BATCH = 500;
            for (let i = 0; i < entries.length; i += BATCH) {
                const slice = entries.slice(i, i + BATCH);
                await new Promise((resolve, reject) => {
                    const tx = db.transaction('topics', 'readwrite');
                    const store = tx.objectStore('topics');
                    for (const item of slice) store.put(item);
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                });
            }
            if (syncTs !== null) {
                contentCacheSyncInfo = { lastSyncTs: syncTs, count: contentCacheMap.size };
                await new Promise((resolve, reject) => {
                    const tx = db.transaction('meta', 'readwrite');
                    tx.objectStore('meta').put({ key: 'syncInfo', ...contentCacheSyncInfo });
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error);
                });
            }
            db.close();
        } catch (err) {
            console.warn('[BangGunDo Pro] IndexedDB save warning:', err);
        }
    }

    function upsertContentCacheEntry(topic, data) {
        if (!topic || !data) return;
        const text = extractContentText(data);
        const updateDate = data.updateDate || '';
        const updateTime = data.updateTime || '';
        const entry = {
            topic,
            text,
            updateDate,
            updateTime,
            ts: parseDateTime(updateDate, updateTime),
            cachedAt: Date.now()
        };
        contentCacheMap.set(topic, entry);
        saveContentEntriesToIDB([entry], null);
    }

    async function clearContentCache() {
        contentCacheMap.clear();
        contentCacheSyncInfo = { lastSyncTs: 0, count: 0 };
        contentCacheLoaded = true;
        try {
            const db = await openContentIDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction(['topics', 'meta'], 'readwrite');
                tx.objectStore('topics').clear();
                tx.objectStore('meta').clear();
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            db.close();
        } catch (err) {
            console.warn('[BangGunDo Pro] IndexedDB clear warning:', err);
        }
    }

    async function syncAllContentToCache(onProgress) {
        if (isSyncingContent) return;
        isSyncingContent = true;
        cancelContentSyncFlag = false;

        try {
            if (onProgress) onProgress('⏳ กำลังดาวน์โหลดข้อมูลเนื้อเรื่องทั้งหมดจากฐานข้อมูล...');
            const res = await fetch(`${DB_URL}.json`);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            if (cancelContentSyncFlag) return;

            if (onProgress) onProgress('⚙️ กำลังแยกข้อมูลและบันทึกลงแคชเครื่อง (IndexedDB)...');
            const rawAll = await res.json();
            const prefix = 'masharecode-';
            const entries = [];
            const now = Date.now();

            for (const key in rawAll) {
                if (cancelContentSyncFlag) return;
                const val = rawAll[key];
                if (!val) continue;
                const topic = key.startsWith(prefix) ? key.substring(prefix.length) : key;
                const text = extractContentText(val);
                const updateDate = (val && typeof val === 'object' && val.updateDate) ? val.updateDate : '';
                const updateTime = (val && typeof val === 'object' && val.updateTime) ? val.updateTime : '';
                const entry = {
                    topic,
                    text,
                    updateDate,
                    updateTime,
                    ts: parseDateTime(updateDate, updateTime),
                    cachedAt: now
                };
                contentCacheMap.set(topic, entry);
                entries.push(entry);
                if (updateDate) saveMetaCache(topic, updateDate, updateTime);
            }

            contentCacheLoaded = true;
            await saveContentEntriesToIDB(entries, now);
            showToast(`✅ ซิงค์แคชสำเร็จ ${entries.length.toLocaleString()} หัวข้อ เก็บลงเครื่องแล้ว!`, 'success');
        } catch (fullErr) {
            console.warn('[BangGunDo Pro] Full dump sync failed, falling back to batch sync:', fullErr);
            // Fallback: batch fetch per topic
            try {
                if (allTopics.length === 0) await fetchTopics();
                const total = allTopics.length;
                const CONCURRENCY = 25;
                const now = Date.now();
                let done = 0;

                for (let i = 0; i < total; i += CONCURRENCY) {
                    if (cancelContentSyncFlag) break;
                    const batch = allTopics.slice(i, i + CONCURRENCY);
                    const batchEntries = [];
                    await Promise.all(batch.map(async (topic) => {
                        try {
                            const r = await fetch(`${DB_URL}masharecode-${encodeURIComponent(topic)}.json`);
                            const d = await r.json();
                            if (d) {
                                const text = extractContentText(d);
                                const updateDate = (d && typeof d === 'object' && d.updateDate) ? d.updateDate : '';
                                const updateTime = (d && typeof d === 'object' && d.updateTime) ? d.updateTime : '';
                                const entry = {
                                    topic,
                                    text,
                                    updateDate,
                                    updateTime,
                                    ts: parseDateTime(updateDate, updateTime),
                                    cachedAt: now
                                };
                                contentCacheMap.set(topic, entry);
                                batchEntries.push(entry);
                            }
                        } catch (e) {}
                    }));
                    done = Math.min(total, i + batch.length);
                    if (batchEntries.length > 0) {
                        await saveContentEntriesToIDB(batchEntries, done >= total ? now : null);
                    }
                    if (onProgress) {
                        const pct = Math.round((done / Math.max(1, total)) * 100);
                        onProgress(`⏳ กำลังซิงค์ทีละชุด: ${done.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`);
                    }
                }
                contentCacheLoaded = true;
                if (!cancelContentSyncFlag) {
                    await saveContentEntriesToIDB([], Date.now());
                    showToast(`✅ ซิงค์แคชสำเร็จ ${contentCacheMap.size.toLocaleString()} หัวข้อแล้ว!`, 'success');
                } else {
                    await saveContentEntriesToIDB([], Date.now());
                    showToast(`⏹️ หยุดซิงค์แล้ว (เก็บไว้ ${contentCacheMap.size.toLocaleString()} หัวข้อในแคช)`, 'info');
                }
            } catch (batchErr) {
                console.error('[BangGunDo Pro] Batch sync error:', batchErr);
                showToast('❌ ซิงค์ข้อมูลลงแคชไม่สำเร็จ กรุณาลองใหม่', 'error');
            }
        } finally {
            isSyncingContent = false;
            cancelContentSyncFlag = false;
        }
    }

    function highlightKeywords(text, tokens) {
        let escaped = escapeHtml(text);
        if (!tokens || tokens.length === 0) return escaped;
        const pattern = tokens
            .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .sort((a, b) => b.length - a.length)
            .join('|');
        if (!pattern) return escaped;
        const regex = new RegExp(`(${pattern})`, 'gi');
        return escaped.replace(regex, '<mark style="background:#fef08a; color:#1e293b; padding:0 2px; border-radius:2px; font-weight:700;">$1</mark>');
    }

    // --- Inject Styles ---
    const styleEl = document.createElement('style');
    styleEl.textContent = `
        /* Toolbar */
        .bgd-toolbar {
            display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
            margin: 8px 0 0 0; padding: 6px 10px; background: #f8fafc;
            border: 1px solid #e2e8f0; border-radius: 6px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            box-sizing: border-box; width: 100%;
        }
        .bgd-btn {
            display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px;
            font-size: 12.5px; font-weight: 500; border-radius: 5px;
            border: 1px solid #cbd5e1; background: #ffffff; color: #334155;
            cursor: pointer; transition: all 0.15s ease; white-space: nowrap;
        }
        .bgd-btn:hover { background: #f1f5f9; border-color: #94a3b8; color: #0f172a; }
        .bgd-btn-primary { background: #1976d2; border-color: #1565c0; color: #ffffff; font-weight: 600; }
        .bgd-btn-primary:hover { background: #1565c0; color: #ffffff; }
        .bgd-btn-content-search { background: #eef2ff; border-color: #a5b4fc; color: #3730a3; font-weight: 600; }
        .bgd-btn-content-search:hover { background: #e0e7ff; border-color: #818cf8; color: #312e81; }
        .bgd-btn-star.active { background: #fef9c3; border-color: #facc15; color: #854d0e; font-weight: 600; }
        .bgd-badge-time {
            display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px;
            background: #f1f5f9; color: #475569; padding: 4px 8px; border-radius: 4px;
            border: 1px solid #e2e8f0; font-weight: 500; margin-left: auto;
        }

        /* Toast */
        .bgd-toast {
            position: fixed; bottom: 24px; right: 24px; padding: 11px 18px;
            background: #1e293b; color: #ffffff; border-radius: 8px; font-size: 13.5px;
            font-weight: 500; box-shadow: 0 6px 18px rgba(0,0,0,0.22); z-index: 1000000;
            opacity: 0; transform: translateY(12px); transition: all 0.25s ease; pointer-events: none;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .bgd-toast.show { opacity: 1; transform: translateY(0); }
        .bgd-toast.success { background: #15803d; }
        .bgd-toast.error { background: #b91c1c; }
        .bgd-toast.warn { background: #b45309; }

        /* Fullscreen Overlay */
        .bgd-fullscreen-overlay {
            position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
            background: #0f172a; z-index: 999999; display: flex; flex-direction: column;
            padding: 16px 24px; box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .bgd-fs-header { display: flex; justify-content: space-between; align-items: center; color: #ffffff; margin-bottom: 12px; }
        .bgd-fs-title { font-size: 16px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
        .bgd-fs-actions { display: flex; gap: 8px; }
        .bgd-fs-textarea {
            flex: 1; width: 100%; background: #1e293b; color: #f8fafc; border: 1px solid #334155;
            border-radius: 8px; padding: 16px; font-family: "Fira Code", Consolas, Monaco, monospace;
            font-size: 14px; line-height: 1.6; outline: none; resize: none; box-sizing: border-box;
        }
        .bgd-fs-textarea:focus { border-color: #38bdf8; }

        /* Modal Navigator */
        .bgd-modal-overlay {
            position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0, 0, 0, 0.6);
            backdrop-filter: blur(3px); z-index: 999999; display: flex; align-items: center; justify-content: center; padding: 16px;
        }
        .bgd-modal {
            background: #fff; width: 100%; max-width: 780px; max-height: 88vh;
            border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,0.25);
            display: flex; flex-direction: column; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .bgd-modal-header { padding: 14px 20px; border-bottom: 1px solid #eef0f2; display: flex; align-items: center; justify-content: space-between; background: #fafbfc; }
        .bgd-modal-title { font-size: 16px; font-weight: 600; color: #24292f; display: flex; align-items: center; gap: 8px; }
        .bgd-tabs { display: flex; flex-wrap: wrap; border-bottom: 1px solid #e1e4e8; background: #f6f8fa; padding: 0 16px; }
        .bgd-tab {
            padding: 10px 14px; font-size: 13px; font-weight: 500; color: #57606a;
            border: none; background: none; cursor: pointer; border-bottom: 2px solid transparent;
            display: inline-flex; align-items: center; gap: 6px;
        }
        .bgd-tab:hover { color: #0969da; }
        .bgd-tab.active { color: #0969da; border-bottom-color: #0969da; font-weight: 600; background: #fff; }
        .bgd-search-box { padding: 12px 20px 8px; border-bottom: 1px solid #f0f2f5; display: flex; gap: 10px; align-items: center; }
        .bgd-search-input { flex: 1; padding: 9px 14px; font-size: 14px; border: 1.5px solid #d0d7de; border-radius: 8px; outline: none; }
        .bgd-search-input:focus { border-color: #0969da; box-shadow: 0 0 0 3px rgba(9, 105, 218, 0.15); }
        .bgd-sort-select { padding: 8px 10px; font-size: 12.5px; border: 1.5px solid #d0d7de; border-radius: 8px; outline: none; background: #fff; color: #334155; font-weight: 500; cursor: pointer; }
        .bgd-list-pane { flex: 1; overflow-y: auto; padding: 10px 16px; max-height: 400px; }
        .bgd-row {
            display: flex; justify-content: space-between; align-items: center;
            padding: 9px 12px; border-radius: 6px; cursor: pointer;
            border-bottom: 1px solid #f6f8fa; transition: background 0.12s;
        }
        .bgd-row:hover { background: #f3f6fa; }
        .bgd-row-title { font-size: 14px; color: #24292f; font-weight: 500; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .bgd-tag-count { font-size: 11px; background: #eef2f7; color: #57606a; padding: 2px 6px; border-radius: 10px; }
        .bgd-tag-date { font-size: 11px; background: #e0f2fe; color: #0284c7; padding: 2px 6px; border-radius: 6px; font-weight: 500; }
        .bgd-star-btn { background: none; border: none; font-size: 16px; cursor: pointer; color: #d0d7de; transition: transform 0.15s; }
        .bgd-star-btn.pinned { color: #e3b341; }
        .bgd-star-btn:hover { transform: scale(1.2); }
        .bgd-modal-footer { padding: 10px 20px; background: #fafbfc; border-top: 1px solid #eef0f2; display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: #656d76; }
        .bgd-history-card { border: 1px solid #d0d7de; border-radius: 8px; padding: 10px 14px; margin-bottom: 8px; background: #fafbfc; }
        .bgd-history-meta { display: flex; justify-content: space-between; font-size: 12px; color: #57606a; margin-bottom: 6px; }
        .bgd-history-preview { font-family: monospace; font-size: 12px; background: #fff; padding: 8px; border: 1px solid #e1e4e8; border-radius: 4px; max-height: 70px; overflow: hidden; white-space: pre-wrap; word-break: break-all; color: #24292f; }

        /* Content / Log Search */
        .bgd-content-search-wrap {
            padding: 12px 20px 10px; border-bottom: 1px solid #e2e8f0; background: #f8fafc;
            display: none; flex-direction: column; gap: 8px;
        }
        .bgd-content-search-row { display: flex; gap: 8px; align-items: center; }
        .bgd-cache-bar {
            display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
            gap: 8px; font-size: 12px; color: #475569;
        }
        .bgd-cache-actions { display: flex; gap: 6px; flex-wrap: wrap; }
        .bgd-mini-btn {
            padding: 4px 9px; font-size: 11.5px; font-weight: 600; border-radius: 5px;
            border: 1px solid #cbd5e1; background: #fff; color: #334155; cursor: pointer;
            transition: all 0.15s ease;
        }
        .bgd-mini-btn:hover { background: #f1f5f9; border-color: #94a3b8; }
        .bgd-mini-btn-primary { background: #4f46e5; border-color: #4338ca; color: #fff; }
        .bgd-mini-btn-primary:hover { background: #4338ca; color: #fff; }
        .bgd-mini-btn-danger { color: #dc2626; border-color: #fecaca; background: #fef2f2; }
        .bgd-mini-btn-danger:hover { background: #fee2e2; }
        .bgd-sync-banner {
            display: none; align-items: center; justify-content: space-between; gap: 8px;
            background: #eff6ff; border: 1px solid #bfdbfe; color: #1d4ed8;
            padding: 6px 10px; border-radius: 6px; font-size: 12px; font-weight: 500;
        }
        .bgd-log-card {
            border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px;
            margin-bottom: 10px; background: #ffffff; transition: border-color 0.15s;
        }
        .bgd-log-card:hover { border-color: #93c5fd; box-shadow: 0 2px 8px rgba(37, 99, 235, 0.08); }
        .bgd-log-header {
            display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
            gap: 8px; margin-bottom: 8px;
        }
        .bgd-log-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 13.5px; font-weight: 600; color: #0f172a; }
        .bgd-log-badge-hits { font-size: 11px; background: #eef2ff; color: #4338ca; padding: 2px 7px; border-radius: 10px; font-weight: 600; }
        .bgd-log-lines {
            background: #0f172a; color: #e2e8f0; border-radius: 6px; padding: 8px 10px;
            font-family: "Fira Code", Consolas, Monaco, monospace; font-size: 12px; line-height: 1.55;
            overflow-x: auto;
        }
        .bgd-log-line { display: flex; gap: 8px; white-space: pre-wrap; word-break: break-word; padding: 1px 0; }
        .bgd-log-lineno { color: #64748b; user-select: none; min-width: 36px; text-align: right; flex-shrink: 0; }
        .bgd-log-more { color: #94a3b8; font-size: 11px; margin-top: 4px; font-style: italic; }

        /* Upload Widget & Dropzone */
        #bgd-upload-container {
            margin-top: 18px;
            margin-bottom: 24px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        }
        .bgd-dropzone {
            border: 2px dashed #1976d2;
            background-color: #f8fbff;
            border-radius: 10px;
            padding: 20px 16px;
            text-align: center;
            cursor: pointer;
            transition: all 0.25s ease;
            position: relative;
        }
        .bgd-dropzone:hover, .bgd-dropzone.dragover {
            background-color: #e3f2fd;
            border-color: #0d47a1;
            box-shadow: 0 4px 14px rgba(25, 118, 210, 0.18);
            transform: translateY(-1px);
        }
        .bgd-dropzone-icon {
            font-size: 32px;
            margin-bottom: 6px;
        }
        .bgd-dropzone-title {
            font-size: 15px;
            font-weight: 600;
            color: #1565c0;
            margin-bottom: 4px;
        }
        .bgd-dropzone-subtitle {
            font-size: 13px;
            color: #5f6368;
        }
        .bgd-badges-row {
            display: flex;
            gap: 6px;
            justify-content: center;
            margin-top: 8px;
            flex-wrap: wrap;
        }
        .bgd-badge {
            display: inline-block;
            font-size: 11px;
            font-weight: 700;
            padding: 3px 9px;
            border-radius: 12px;
        }
        .bgd-badge-unlimited {
            background: #e8f5e9;
            color: #2e7d32;
            border: 1px solid #c8e6c9;
        }
        .bgd-badge-5min {
            background: #fff3e0;
            color: #e65100;
            border: 1px solid #ffe0b2;
        }
        .bgd-progress-wrap {
            display: none;
            margin-top: 12px;
        }
        .bgd-progress-bar-bg {
            width: 100%;
            height: 10px;
            background: #e0e0e0;
            border-radius: 5px;
            overflow: hidden;
        }
        .bgd-progress-bar-fill {
            width: 0%;
            height: 100%;
            background: linear-gradient(90deg, #1976d2, #42a5f5);
            transition: width 0.2s ease;
        }
        .bgd-progress-text {
            font-size: 12px;
            color: #424242;
            margin-top: 6px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
        }
        .bgd-progress-right {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            flex-shrink: 0;
        }
        .bgd-cancel-upload-btn {
            border: 1px solid #fecaca;
            background: #fef2f2;
            color: #dc2626;
            font-size: 11px;
            font-weight: 600;
            padding: 2px 8px;
            border-radius: 5px;
            cursor: pointer;
            transition: all 0.15s ease;
        }
        .bgd-cancel-upload-btn:hover {
            background: #fee2e2;
            border-color: #f87171;
        }
        .bgd-file-list {
            margin-top: 14px;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .bgd-file-card {
            display: flex;
            align-items: center;
            justify-content: space-between;
            background: #ffffff;
            border: 1px solid #e0e0e0;
            border-radius: 8px;
            padding: 10px 14px;
            box-shadow: 0 1px 4px rgba(0,0,0,0.05);
            transition: all 0.2s ease;
        }
        .bgd-file-card:hover {
            border-color: #bbdefb;
            box-shadow: 0 2px 8px rgba(25, 118, 210, 0.12);
        }
        .bgd-file-info {
            display: flex;
            align-items: center;
            gap: 10px;
            min-width: 0;
            flex: 1;
        }
        .bgd-file-icon {
            font-size: 24px;
            flex-shrink: 0;
        }
        .bgd-file-meta {
            min-width: 0;
        }
        .bgd-file-name {
            font-size: 14px;
            font-weight: 600;
            color: #212121;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .bgd-file-size {
            font-size: 12px;
            color: #757575;
        }
        .bgd-file-timer {
            font-size: 11.5px;
            color: #d97706;
            font-weight: 600;
            margin-top: 2px;
            display: flex;
            align-items: center;
            gap: 4px;
        }
        .bgd-file-actions {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
            margin-left: 10px;
        }
        .bgd-card-btn {
            border: none;
            background: #1976d2;
            color: #fff;
            font-size: 12px;
            font-weight: 600;
            padding: 6px 12px;
            border-radius: 6px;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            text-decoration: none;
            transition: background 0.2s;
        }
        .bgd-card-btn:hover {
            background: #1565c0;
            color: #fff;
        }
        .bgd-card-btn-copy {
            background: #f5f5f5;
            color: #424242;
            border: 1px solid #e0e0e0;
        }
        .bgd-card-btn-copy:hover {
            background: #eeeeee;
            color: #212121;
        }
        /* Minimal X Delete Button */
        .bgd-btn-close-x {
            background: none;
            border: none;
            color: #94a3b8;
            font-size: 16px;
            font-weight: bold;
            cursor: pointer;
            padding: 5px 9px;
            border-radius: 6px;
            transition: all 0.15s ease;
            line-height: 1;
            margin-left: 2px;
        }
        .bgd-btn-close-x:hover {
            color: #ef4444;
            background: #fee2e2;
        }
    `;
    document.head.appendChild(styleEl);

    // --- Modal Navigation ---
    let modalEl = null;
    let activeTab = 'all';

    function openModal(defaultTab = 'all') {
        activeTab = defaultTab;
        if (!modalEl) {
            modalEl = document.createElement('div');
            modalEl.className = 'bgd-modal-overlay';
            modalEl.innerHTML = `
                <div class="bgd-modal">
                    <div class="bgd-modal-header">
                        <div class="bgd-modal-title">
                            🚀 BangGunDo Pro Center
                            <span id="bgd-modal-badge" style="font-size:12px; background:#e1f0ff; color:#0969da; padding:2px 8px; border-radius:12px;">8,800+ หัวข้อ</span>
                        </div>
                        <button id="bgd-modal-close" style="background:none; border:none; font-size:20px; cursor:pointer; color:#656d76;">✕</button>
                    </div>
                    <div class="bgd-tabs">
                        <button class="bgd-tab" data-tab="all">📑 หัวข้อทั้งหมด</button>
                        <button class="bgd-tab" data-tab="content">🔎 ค้นหาในเนื้อเรื่อง (Log)</button>
                        <button class="bgd-tab" data-tab="frequent">🔥 เข้าบ่อยสุด</button>
                        <button class="bgd-tab" data-tab="pinned">⭐ ปักหมุดโปรด</button>
                        <button class="bgd-tab" data-tab="history">🛡️ ประวัติแบ็กอัป</button>
                    </div>
                    <div class="bgd-search-box" id="bgd-search-container">
                        <input type="text" class="bgd-search-input" id="bgd-search" placeholder="พิมพ์ชื่อหัวข้อ (เช่น 0911, 1607, worklist)..." autocomplete="off" />
                        <select class="bgd-sort-select" id="bgd-sort">
                            <option value="newest">🕒 ล่าสุดไปเก่าสุด</option>
                            <option value="alpha">🔤 ตามตัวอักษร (A-Z)</option>
                        </select>
                    </div>
                    <div class="bgd-content-search-wrap" id="bgd-content-search-container">
                        <div class="bgd-content-search-row">
                            <input type="text" class="bgd-search-input" id="bgd-content-search" placeholder="พิมพ์คำค้นหาในเนื้อเรื่อง / Log (เช่น error, IP, ชื่อ, คำสั่ง — เว้นวรรคหลายคำได้)..." autocomplete="off" />
                            <button type="button" class="bgd-btn bgd-btn-primary" id="bgd-content-search-go">🔎 ค้นหา</button>
                        </div>
                        <div class="bgd-cache-bar">
                            <span id="bgd-cache-status">💾 กำลังตรวจสอบแคชในเครื่อง...</span>
                            <div class="bgd-cache-actions">
                                <button type="button" class="bgd-mini-btn bgd-mini-btn-primary" id="bgd-sync-cache-btn">📥 ซิงค์แคชลงเครื่อง</button>
                                <button type="button" class="bgd-mini-btn" id="bgd-copy-log-btn">📋 คัดลอกผล Log</button>
                                <button type="button" class="bgd-mini-btn bgd-mini-btn-danger" id="bgd-clear-cache-btn">🗑️ ล้างแคช</button>
                            </div>
                        </div>
                        <div class="bgd-sync-banner" id="bgd-sync-banner">
                            <span id="bgd-sync-status-text">⏳ กำลังซิงค์ข้อมูล...</span>
                            <button type="button" class="bgd-mini-btn bgd-mini-btn-danger" id="bgd-stop-sync-btn">⏹️ หยุด</button>
                        </div>
                    </div>
                    <div class="bgd-list-pane" id="bgd-pane">
                        <div style="text-align: center; color: #656d76; padding: 30px;">กำลังโหลด...</div>
                    </div>
                    <div class="bgd-modal-footer">
                        <span>💡 คลิกหัวข้อเพื่อเปิดทันที | กด Esc เพื่อปิด</span>
                        <div>
                            <button id="bgd-refresh-all" style="background:none; border:none; color:#0969da; cursor:pointer; text-decoration:underline; font-size:12px; margin-right:10px;">🔄 รีเฟรช</button>
                            <button id="bgd-copy-all" style="background:none; border:none; color:#0969da; cursor:pointer; text-decoration:underline; font-size:12px;">📋 คัดลอกรายชื่อทั้งหมด</button>
                        </div>
                    </div>
                </div>
            `;
            document.body.appendChild(modalEl);

            modalEl.addEventListener('click', e => { if (e.target === modalEl) closeModal(); });
            modalEl.querySelector('#bgd-modal-close').addEventListener('click', closeModal);
            window.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

            modalEl.querySelectorAll('.bgd-tab').forEach(btn => {
                btn.addEventListener('click', () => {
                    activeTab = btn.getAttribute('data-tab');
                    updateTabUI();
                    renderPane();
                });
            });

            let inputTimer = null;
            const searchInput = modalEl.querySelector('#bgd-search');
            searchInput.addEventListener('input', () => {
                clearTimeout(inputTimer);
                inputTimer = setTimeout(() => {
                    renderPane();
                }, 80);
            });

            const sortSelect = modalEl.querySelector('#bgd-sort');
            sortSelect.value = sortMode;
            sortSelect.addEventListener('change', (e) => {
                sortMode = e.target.value;
                renderPane();
            });

            // Content / Log Search Events
            let contentInputTimer = null;
            const contentSearchInput = modalEl.querySelector('#bgd-content-search');
            contentSearchInput.addEventListener('input', () => {
                clearTimeout(contentInputTimer);
                contentInputTimer = setTimeout(() => {
                    if (activeTab === 'content') renderContentSearchView();
                }, 180);
            });
            contentSearchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    clearTimeout(contentInputTimer);
                    if (activeTab === 'content') renderContentSearchView();
                }
            });
            modalEl.querySelector('#bgd-content-search-go').addEventListener('click', () => {
                if (activeTab === 'content') renderContentSearchView();
            });
            modalEl.querySelector('#bgd-sync-cache-btn').addEventListener('click', () => {
                triggerContentCacheSync();
            });
            modalEl.querySelector('#bgd-stop-sync-btn').addEventListener('click', () => {
                cancelContentSyncFlag = true;
            });
            modalEl.querySelector('#bgd-clear-cache-btn').addEventListener('click', async () => {
                if (!confirm('ต้องการล้างแคชเนื้อเรื่องทั้งหมดในเครื่องนี้ใช่หรือไม่?')) return;
                await clearContentCache();
                showToast('🗑️ ล้างแคชเนื้อเรื่องในเครื่องเรียบร้อยแล้ว', 'info');
                if (activeTab === 'content') renderContentSearchView();
            });
            modalEl.querySelector('#bgd-copy-log-btn').addEventListener('click', () => {
                if (!lastContentSearchLogs) {
                    showToast('⚠️ ยังไม่มีผลลัพธ์ Log ให้คัดลอก', 'warn');
                    return;
                }
                navigator.clipboard.writeText(lastContentSearchLogs).then(() => {
                    showToast('📋 คัดลอกผลลัพธ์ Log ทั้งหมดลง Clipboard แล้ว!');
                });
            });

            modalEl.querySelector('#bgd-refresh-all').addEventListener('click', async () => {
                modalEl.querySelector('#bgd-modal-badge').textContent = 'กำลังโหลด...';
                await fetchTopics(true);
                modalEl.querySelector('#bgd-modal-badge').textContent = `${allTopics.length.toLocaleString()} หัวข้อ`;
                renderPane();
            });
            modalEl.querySelector('#bgd-copy-all').addEventListener('click', () => {
                if (!allTopics.length) return;
                navigator.clipboard.writeText(allTopics.join('\n')).then(() => {
                    showToast(`📋 คัดลอกรายชื่อ ${allTopics.length.toLocaleString()} หัวข้อเรียบร้อยแล้ว!`);
                });
            });
        }

        modalEl.style.display = 'flex';
        updateTabUI();
        if (activeTab === 'content') {
            const contentInput = modalEl.querySelector('#bgd-content-search');
            setTimeout(() => contentInput && contentInput.focus(), 60);
        } else {
            const searchInput = modalEl.querySelector('#bgd-search');
            searchInput.value = '';
            setTimeout(() => searchInput.focus(), 60);
        }

        if (allTopics.length === 0) {
            fetchTopics().then(() => {
                modalEl.querySelector('#bgd-modal-badge').textContent = `${allTopics.length.toLocaleString()} หัวข้อ`;
                renderPane();
            });
        } else {
            renderPane();
        }
    }

    function closeModal() {
        if (modalEl) modalEl.style.display = 'none';
    }

    function updateTabUI() {
        if (!modalEl) return;
        modalEl.querySelectorAll('.bgd-tab').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-tab') === activeTab);
        });
        const searchBox = modalEl.querySelector('#bgd-search-container');
        const contentBox = modalEl.querySelector('#bgd-content-search-container');
        searchBox.style.display = (activeTab === 'history' || activeTab === 'content') ? 'none' : 'flex';
        if (contentBox) contentBox.style.display = (activeTab === 'content') ? 'flex' : 'none';
    }

    function renderPane() {
        if (!modalEl) return;
        const currentToken = ++searchRequestId;
        const query = (modalEl.querySelector('#bgd-search').value || '').trim().toLowerCase();

        if (activeTab === 'frequent') renderFrequent(currentToken, query);
        else if (activeTab === 'pinned') renderPinned(currentToken, query);
        else if (activeTab === 'history') renderHistoryView();
        else if (activeTab === 'content') renderContentSearchView();
        else renderAllTopics(currentToken, query);
    }

    function updateCacheStatusBar() {
        if (!modalEl) return;
        const statusEl = modalEl.querySelector('#bgd-cache-status');
        const syncBtn = modalEl.querySelector('#bgd-sync-cache-btn');
        if (!statusEl) return;

        const count = contentCacheMap.size;
        if (count > 0) {
            let timeLabel = '';
            if (contentCacheSyncInfo.lastSyncTs) {
                const d = new Date(contentCacheSyncInfo.lastSyncTs);
                timeLabel = ` • อัปเดต ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} ${formatTimeHM(d)}`;
            }
            statusEl.innerHTML = `💾 แคชในเครื่อง: <b>${count.toLocaleString()}</b> หัวข้อ${timeLabel}`;
            if (syncBtn) syncBtn.textContent = '🔄 อัปเดตแคช';
        } else {
            statusEl.innerHTML = `⚠️ ยังไม่มีแคชเนื้อเรื่องในเครื่อง`;
            if (syncBtn) syncBtn.textContent = '📥 ซิงค์แคชลงเครื่อง';
        }
    }

    async function triggerContentCacheSync() {
        if (!modalEl || isSyncingContent) return;
        const banner = modalEl.querySelector('#bgd-sync-banner');
        const statusText = modalEl.querySelector('#bgd-sync-status-text');
        const syncBtn = modalEl.querySelector('#bgd-sync-cache-btn');

        if (banner) banner.style.display = 'flex';
        if (syncBtn) syncBtn.disabled = true;

        await syncAllContentToCache((msg) => {
            if (statusText) statusText.textContent = msg;
            updateCacheStatusBar();
        });

        if (banner) banner.style.display = 'none';
        if (syncBtn) syncBtn.disabled = false;
        updateCacheStatusBar();
        if (activeTab === 'content') renderContentSearchView();
    }

    async function renderContentSearchView() {
        if (!modalEl) return;
        const pane = modalEl.querySelector('#bgd-pane');
        const contentInput = modalEl.querySelector('#bgd-content-search');
        const rawQuery = (contentInput ? contentInput.value : '').trim();

        if (!contentCacheLoaded) {
            pane.innerHTML = `<div style="text-align:center; color:#656d76; padding:30px;">⏳ กำลังโหลดแคชจากเครื่อง (IndexedDB)...</div>`;
            await loadContentCacheFromIDB();
        }
        updateCacheStatusBar();

        if (contentCacheMap.size === 0) {
            lastContentSearchLogs = '';
            pane.innerHTML = `
                <div style="text-align:center; color:#475569; padding:36px 20px;">
                    <div style="font-size:34px; margin-bottom:8px;">💾</div>
                    <div style="font-size:15px; font-weight:600; color:#1e293b; margin-bottom:6px;">ยังไม่ได้เก็บแคชเนื้อเรื่องไว้ในเครื่อง</div>
                    <div style="font-size:13px; color:#64748b; margin-bottom:16px;">กดปุ่มด้านล่างเพื่อดึงเนื้อเรื่องทั้งหมดมาเก็บไว้ในแคชเครื่อง (IndexedDB)<br>หลังจากนั้นจะค้นหาคำในเนื้อเรื่อง/Log ได้ทันทีแบบออฟไลน์</div>
                    <button type="button" class="bgd-btn bgd-btn-primary" id="bgd-empty-sync-now" style="padding:8px 16px; font-size:13.5px;">📥 ซิงค์ข้อมูลลงแคชเครื่องเลย</button>
                </div>
            `;
            const emptyBtn = pane.querySelector('#bgd-empty-sync-now');
            if (emptyBtn) emptyBtn.addEventListener('click', () => triggerContentCacheSync());
            return;
        }

        if (!rawQuery) {
            lastContentSearchLogs = '';
            pane.innerHTML = `
                <div style="text-align:center; color:#64748b; padding:36px 20px;">
                    <div style="font-size:32px; margin-bottom:8px;">🔎</div>
                    <div style="font-size:14px; font-weight:600; color:#334155; margin-bottom:6px;">พร้อมค้นหาเนื้อเรื่องจากแคช ${contentCacheMap.size.toLocaleString()} หัวข้อ</div>
                    <div style="font-size:12.5px;">พิมพ์คำที่ต้องการค้นหาในช่องด้านบน (เช่น <code>error</code>, <code>192.168</code>, <code>SELECT</code>)<br>สามารถเว้นวรรคเพื่อค้นหาหลายคำพร้อมกันได้</div>
                </div>
            `;
            return;
        }

        if (rawQuery.length < 2) {
            lastContentSearchLogs = '';
            pane.innerHTML = `<div style="text-align:center; color:#64748b; padding:30px;">กรุณาพิมพ์อย่างน้อย 2 ตัวอักษรเพื่อค้นหาในเนื้อเรื่อง</div>`;
            return;
        }

        const tokens = rawQuery.toLowerCase().split(/\s+/).filter(Boolean);
        const matches = [];
        let totalMatchedLines = 0;

        for (const entry of contentCacheMap.values()) {
            const text = entry.text || '';
            const haystack = `${entry.topic}\n${text}`.toLowerCase();
            let allFound = true;
            for (const tk of tokens) {
                if (!haystack.includes(tk)) {
                    allFound = false;
                    break;
                }
            }
            if (!allFound) continue;

            const lines = text.split(/\r?\n/);
            const matchedLines = [];
            for (let i = 0; i < lines.length; i++) {
                const lowerLine = lines[i].toLowerCase();
                if (tokens.some(tk => lowerLine.includes(tk))) {
                    let snippet = lines[i];
                    if (snippet.length > 220) {
                        const firstIdx = Math.min(...tokens.map(tk => {
                            const idx = lowerLine.indexOf(tk);
                            return idx === -1 ? 999999 : idx;
                        }));
                        const start = Math.max(0, firstIdx - 60);
                        snippet = (start > 0 ? '...' : '') + snippet.slice(start, start + 220) + (start + 220 < lines[i].length ? '...' : '');
                    }
                    matchedLines.push({ lineNo: i + 1, text: snippet });
                }
            }

            totalMatchedLines += matchedLines.length;
            matches.push({
                topic: entry.topic,
                updateDate: entry.updateDate,
                updateTime: entry.updateTime,
                ts: entry.ts || 0,
                matchedLines
            });
        }

        if (matches.length === 0) {
            lastContentSearchLogs = '';
            pane.innerHTML = `<div style="text-align:center; color:#656d76; padding:36px;">ไม่พบเนื้อเรื่องหรือ Log ที่ตรงกับ "<b>${escapeHtml(rawQuery)}</b>" ในแคช ${contentCacheMap.size.toLocaleString()} หัวข้อ</div>`;
            return;
        }

        matches.sort((a, b) => {
            if (b.ts !== a.ts) return b.ts - a.ts;
            return b.matchedLines.length - a.matchedLines.length;
        });

        const MAX_SHOW = 50;
        const toShow = matches.slice(0, MAX_SHOW);

        // Build plain text log summary for copy button
        lastContentSearchLogs = matches.slice(0, 100).map(m => {
            const header = `=== หัวข้อ: ${m.topic}${m.updateDate ? ` (${m.updateDate} ${m.updateTime})` : ''} ===`;
            const body = m.matchedLines.slice(0, 20).map(l => `  L${l.lineNo}: ${l.text}`).join('\n');
            return `${header}\n${body || '  (ตรงกับชื่อหัวข้อ)'}`;
        }).join('\n\n');

        let html = `
            <div style="padding: 4px 4px 10px; font-size: 12.5px; color: #475569; display:flex; justify-content:space-between; align-items:center;">
                <span>พบ <b>${matches.length.toLocaleString()}</b> หัวข้อ (${totalMatchedLines.toLocaleString()} บรรทัดที่ตรงกัน)${matches.length > MAX_SHOW ? ` — แสดง ${MAX_SHOW} อันดับล่าสุด` : ''}</span>
            </div>
        `;

        toShow.forEach((m, idx) => {
            const previewLines = m.matchedLines.slice(0, 5);
            const moreCount = m.matchedLines.length - previewLines.length;
            const linesHtml = previewLines.length > 0
                ? previewLines.map(l => `<div class="bgd-log-line"><span class="bgd-log-lineno">L${l.lineNo}</span><span>${highlightKeywords(l.text, tokens)}</span></div>`).join('')
                : `<div class="bgd-log-line"><span class="bgd-log-lineno">-</span><span style="color:#94a3b8;">(คำค้นหาตรงกับชื่อหัวข้อ)</span></div>`;

            html += `
                <div class="bgd-log-card">
                    <div class="bgd-log-header">
                        <div class="bgd-log-title">
                            <span>📄 ${highlightKeywords(m.topic, tokens)}</span>
                            <span class="bgd-log-badge-hits">พบ ${m.matchedLines.length} บรรทัด</span>
                            ${m.updateDate ? `<span class="bgd-tag-date">🕒 ${escapeHtml(m.updateDate)} ${escapeHtml(m.updateTime || '')}</span>` : ''}
                        </div>
                        <div style="display:flex; gap:6px;">
                            <button type="button" class="bgd-mini-btn bgd-copy-single-log" data-match-idx="${idx}">📋 ก็อปปี้ Log</button>
                            <button type="button" class="bgd-mini-btn bgd-mini-btn-primary bgd-open-log-topic" data-topic="${escapeHtml(m.topic)}">เปิด ➔</button>
                        </div>
                    </div>
                    <div class="bgd-log-lines">
                        ${linesHtml}
                        ${moreCount > 0 ? `<div class="bgd-log-more">... และอีก ${moreCount.toLocaleString()} บรรทัดในหัวข้อนี้</div>` : ''}
                    </div>
                </div>
            `;
        });

        pane.innerHTML = html;

        pane.querySelectorAll('.bgd-open-log-topic').forEach(btn => {
            btn.addEventListener('click', () => {
                const topic = btn.getAttribute('data-topic');
                applyTopic(topic);
                closeModal();
            });
        });

        pane.querySelectorAll('.bgd-copy-single-log').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.getAttribute('data-match-idx'), 10);
                const m = toShow[idx];
                if (!m) return;
                const textToCopy = `[${m.topic}${m.updateDate ? ` | ${m.updateDate} ${m.updateTime}` : ''}]\n` +
                    m.matchedLines.map(l => `L${l.lineNo}: ${l.text}`).join('\n');
                navigator.clipboard.writeText(textToCopy).then(() => {
                    showToast(`📋 คัดลอก Log จากหัวข้อ "${m.topic}" แล้ว!`);
                });
            });
        });
    }

    function renderFrequent(token, q) {
        if (!modalEl || token !== searchRequestId) return;
        const pane = modalEl.querySelector('#bgd-pane');
        const visits = getVisitCounts();
        const entries = Object.entries(visits).sort((a, b) => b[1] - a[1]);
        if (entries.length === 0) {
            pane.innerHTML = `<div style="text-align: center; color: #656d76; padding: 40px;">ยังไม่มีประวัติการเปิดหัวข้อ<br><small style="color:#8c959f">เมื่อคุณเปิดดูหัวข้อใด สคริปต์จะเริ่มนับจำนวนครั้งให้อัตโนมัติ</small></div>`;
            return;
        }
        let filtered = entries;
        if (q) filtered = entries.filter(([name]) => name.toLowerCase().includes(q));

        let html = `<div style="padding: 4px 8px 8px; font-size: 12px; color: #57606a;">เรียงลำดับตามหัวข้อที่คุณเปิดบ่อยที่สุด:</div>`;
        const metaCache = getMetaCache();

        filtered.forEach(([topic, count]) => {
            const pinned = isPinned(topic);
            const meta = metaCache[topic];
            html += `
                <div class="bgd-row" data-topic="${escapeHtml(topic)}">
                    <div class="bgd-row-title">
                        <button class="bgd-star-btn ${pinned ? 'pinned' : ''}" data-pin-topic="${escapeHtml(topic)}" title="ปักหมุด">${pinned ? '⭐' : '☆'}</button>
                        <span>${escapeHtml(topic)}</span>
                        <span class="bgd-tag-count">เข้าดู ${count} ครั้ง</span>
                        ${meta && meta.date ? `<span class="bgd-tag-date">🕒 ${meta.date} ${meta.time}</span>` : ''}
                    </div>
                    <span style="color: #0969da; font-size: 13px;">เปิด ➔</span>
                </div>
            `;
        });
        pane.innerHTML = html;
        bindRowEvents(pane);
    }

    function renderPinned(token, q) {
        if (!modalEl || token !== searchRequestId) return;
        const pane = modalEl.querySelector('#bgd-pane');
        const pins = getPinned();
        if (pins.length === 0) {
            pane.innerHTML = `<div style="text-align: center; color: #656d76; padding: 40px;">ยังไม่มีหัวข้อที่ปักหมุดไว้<br><small style="color:#8c959f">คลิกรูปดาว ⭐ ที่หัวข้อไหนก็ได้ เพื่อปักหมุดไว้ที่นี่</small></div>`;
            return;
        }
        let filtered = pins;
        if (q) filtered = pins.filter(t => t.toLowerCase().includes(q));

        let html = `<div style="padding: 4px 8px 8px; font-size: 12px; color: #57606a;">หัวข้อโปรดที่ปักหมุดไว้ (${pins.length} หัวข้อ):</div>`;
        const metaCache = getMetaCache();

        filtered.forEach(topic => {
            const meta = metaCache[topic];
            html += `
                <div class="bgd-row" data-topic="${escapeHtml(topic)}">
                    <div class="bgd-row-title">
                        <button class="bgd-star-btn pinned" data-pin-topic="${escapeHtml(topic)}" title="ยกเลิกปักหมุด">⭐</button>
                        <span>${escapeHtml(topic)}</span>
                        ${meta && meta.date ? `<span class="bgd-tag-date">🕒 ${meta.date} ${meta.time}</span>` : ''}
                    </div>
                    <span style="color: #0969da; font-size: 13px;">เปิด ➔</span>
                </div>
            `;
        });
        pane.innerHTML = html;
        bindRowEvents(pane);
    }

    function renderAllTopics(token, q) {
        if (!modalEl || token !== searchRequestId) return;
        const pane = modalEl.querySelector('#bgd-pane');

        let filtered = allTopics;
        if (q) filtered = allTopics.filter(t => t.toLowerCase().includes(q));

        if (filtered.length === 0) {
            pane.innerHTML = `<div style="text-align: center; color: #656d76; padding: 30px;">ไม่พบหัวข้อที่ตรงกับ "<b>${escapeHtml(q)}</b>"</div>`;
            return;
        }

        const visits = getVisitCounts();
        const metaCache = getMetaCache();
        const toShow = filtered.slice(0, 100);

        function getSorted(items) {
            let arr = [...items];
            if (sortMode === 'newest') {
                arr.sort((a, b) => {
                    const tsA = metaCache[a]?.ts || 0;
                    const tsB = metaCache[b]?.ts || 0;
                    if (tsA !== tsB) return tsB - tsA;
                    return a.localeCompare(b, undefined, { sensitivity: 'base' });
                });
            } else {
                arr.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
            }
            return arr;
        }

        function drawList(items, isCheckingMeta) {
            if (token !== searchRequestId) return;

            let headerText = q
                ? `พบ ${filtered.length.toLocaleString()} หัวข้อ (แสดง ${items.length} อันดับแรก - ${sortMode === 'newest' ? 'เรียงล่าสุดไปเก่าสุด' : 'เรียง A-Z'}):`
                : `หัวข้อทั้งหมด ${allTopics.length.toLocaleString()} หัวข้อ (${sortMode === 'newest' ? 'เรียงล่าสุดไปเก่าสุด' : 'เรียง A-Z'}):`;

            let html = `<div style="padding: 4px 8px 8px; font-size: 12px; color: #57606a; display:flex; justify-content:space-between; align-items:center;">
                <span>${headerText}</span>
                ${isCheckingMeta ? '<span style="color:#0284c7; font-size:11px;">⚡ กำลังเช็คเวลาอัปเดต...</span>' : ''}
            </div>`;

            items.forEach(topic => {
                const pinned = isPinned(topic);
                const count = visits[topic] || 0;
                const meta = metaCache[topic];

                html += `
                    <div class="bgd-row" data-topic="${escapeHtml(topic)}">
                        <div class="bgd-row-title">
                            <button class="bgd-star-btn ${pinned ? 'pinned' : ''}" data-pin-topic="${escapeHtml(topic)}">${pinned ? '⭐' : '☆'}</button>
                            <span>${highlightMatch(escapeHtml(topic), q)}</span>
                            ${count > 0 ? `<span class="bgd-tag-count">${count} ครั้ง</span>` : ''}
                            ${meta && meta.date ? `<span class="bgd-tag-date">🕒 ${meta.date} ${meta.time}</span>` : ''}
                        </div>
                        <span style="color: #0969da; font-size: 13px;">เลือก ➔</span>
                    </div>
                `;
            });
            pane.innerHTML = html;
            bindRowEvents(pane);
        }

        const missingMeta = toShow.filter(t => !metaCache[t]);
        const initialSorted = getSorted(toShow);
        drawList(initialSorted, missingMeta.length > 0);

        if (missingMeta.length > 0) {
            const batch = missingMeta.slice(0, 30);
            Promise.all(batch.map(t => fetchSingleTopicMetaSilently(t))).then(() => {
                if (token !== searchRequestId) return;
                const updatedSorted = getSorted(toShow);
                drawList(updatedSorted, false);
            });
        }
    }

    function renderHistoryView() {
        if (!modalEl) return;
        const pane = modalEl.querySelector('#bgd-pane');
        const input = document.getElementById('outlined-name');
        const activeTopic = input ? input.value : currentTopic;
        if (!activeTopic) {
            pane.innerHTML = `<div style="text-align: center; color: #656d76; padding: 30px;">กรุณาเลือกหรือพิมพ์ชื่อหัวข้อก่อน เพื่อดูประวัติเวอร์ชัน</div>`;
            return;
        }
        const snapshots = getHistory(activeTopic);
        if (snapshots.length === 0) {
            pane.innerHTML = `<div style="text-align: center; color: #656d76; padding: 30px;">ยังไม่มี Snapshot สำรองของหัวข้อ "<b>${escapeHtml(activeTopic)}</b>"<br><small style="color:#8c959f">สคริปต์จะบันทึก Snapshot ให้อัตโนมัติเมื่อมีการเปลี่ยนแปลงข้อความ</small></div>`;
            return;
        }

        let html = `<div style="padding: 4px 8px 8px; font-size: 13px; font-weight: 600; color: #24292f;">ประวัติเวอร์ชันย้อนหลังของ: ${escapeHtml(activeTopic)}</div>`;
        snapshots.forEach((snap, idx) => {
            html += `
                <div class="bgd-history-card">
                    <div class="bgd-history-meta">
                        <span>🕒 ${snap.timeStr} (${snap.length.toLocaleString()} ตัวอักษร) ${idx === 0 ? '<b style="color:#1f883d;">[เวอร์ชันล่าสุดที่บันทึก]</b>' : ''}</span>
                        <div>
                            <button class="bgd-btn bgd-restore-btn" data-snap-idx="${idx}" style="padding:2px 8px; font-size:12px; color:#cf222e;">🔄 กู้คืนเวอร์ชันนี้</button>
                            <button class="bgd-btn bgd-copy-snap-btn" data-snap-idx="${idx}" style="padding:2px 8px; font-size:12px;">📋 ก็อปปี้</button>
                        </div>
                    </div>
                    <div class="bgd-history-preview">${escapeHtml(snap.content.substring(0, 300))}${snap.content.length > 300 ? '...' : ''}</div>
                </div>
            `;
        });
        pane.innerHTML = html;

        pane.querySelectorAll('.bgd-restore-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.getAttribute('data-snap-idx'));
                const snap = snapshots[idx];
                if (confirm(`คุณต้องการกู้คืนข้อความย้อนกลับไปเวอร์ชันเมื่อ "${snap.timeStr}" ใช่หรือไม่?`)) {
                    const textarea = getTextarea();
                    if (textarea) {
                        setReactValue(textarea, snap.content);
                        closeModal();
                        showToast(`🔄 กู้คืนข้อความเวอร์ชัน ${snap.timeStr} เรียบร้อยแล้ว!`);
                    }
                }
            });
        });

        pane.querySelectorAll('.bgd-copy-snap-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const idx = parseInt(btn.getAttribute('data-snap-idx'));
                const snap = snapshots[idx];
                navigator.clipboard.writeText(snap.content).then(() => {
                    showToast(`📋 คัดลอกเวอร์ชัน ${snap.timeStr} ลง Clipboard แล้ว`);
                });
            });
        });
    }

    function bindRowEvents(pane) {
        pane.querySelectorAll('.bgd-row').forEach(row => {
            row.addEventListener('click', (e) => {
                if (e.target.closest('.bgd-star-btn')) return;
                const topic = row.getAttribute('data-topic');
                applyTopic(topic);
                closeModal();
            });
        });
        pane.querySelectorAll('.bgd-star-btn').forEach(star => {
            star.addEventListener('click', (e) => {
                e.stopPropagation();
                const topic = star.getAttribute('data-pin-topic');
                const isNowPinned = togglePin(topic);
                star.textContent = isNowPinned ? '⭐' : '☆';
                star.classList.toggle('pinned', isNowPinned);
                updatePinButtonState();
                showToast(isNowPinned ? `⭐ ปักหมุด "${topic}" แล้ว` : `ยกเลิกการปักหมุด "${topic}"`);
            });
        });
    }

    function updatePinButtonState() {
        const input = document.getElementById('outlined-name');
        const topic = input ? input.value : currentTopic;
        const pinBtn = document.getElementById('bgd-btn-star-toolbar');
        if (pinBtn) {
            const pinned = isPinned(topic);
            pinBtn.innerHTML = pinned ? '⭐ ปักหมุดแล้ว' : '☆ ปักหมุดหัวข้อนี้';
            pinBtn.classList.toggle('active', pinned);
        }
    }

    // --- Fullscreen Editor ---
    let fsOverlay = null;

    function openFullscreenEditor() {
        const input = document.getElementById('outlined-name');
        const realTextarea = getTextarea();
        const topic = input ? input.value : "";

        if (!topic) {
            showToast("⚠️ กรุณาใส่ชื่อหัวข้อก่อนเปิดโหมดเต็มจอ", 'warn');
            return;
        }

        if (!fsOverlay) {
            fsOverlay = document.createElement('div');
            fsOverlay.className = 'bgd-fullscreen-overlay';
            fsOverlay.innerHTML = `
                <div class="bgd-fs-header">
                    <div class="bgd-fs-title">
                        <span>⛶ โหมดแก้ไขเต็มจอ</span>
                        <span id="bgd-fs-topic-badge" style="font-size:12px; background:#38bdf8; color:#0f172a; padding:2px 8px; border-radius:12px; font-weight:600;"></span>
                    </div>
                    <div class="bgd-fs-actions">
                        <button class="bgd-btn" id="bgd-fs-copy-btn">📋 คัดลอกทั้งหมด</button>
                        <button class="bgd-btn bgd-btn-primary" id="bgd-fs-close-btn">✓ บันทึกและออก (Esc)</button>
                    </div>
                </div>
                <textarea class="bgd-fs-textarea" id="bgd-fs-editor" spellcheck="false"></textarea>
            `;
            document.body.appendChild(fsOverlay);

            const fsEditor = fsOverlay.querySelector('#bgd-fs-editor');
            const closeBtn = fsOverlay.querySelector('#bgd-fs-close-btn');
            const copyBtn = fsOverlay.querySelector('#bgd-fs-copy-btn');

            function syncAndClose() {
                const currentReal = getTextarea();
                if (currentReal && currentReal.value !== fsEditor.value) {
                    setReactValue(currentReal, fsEditor.value);
                    showToast("💾 ซิงค์การเปลี่ยนแปลงเรียบร้อยแล้ว");
                }
                fsOverlay.style.display = 'none';
            }

            closeBtn.addEventListener('click', syncAndClose);
            copyBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(fsEditor.value).then(() => {
                    showToast(`📋 คัดลอกโค้ด (${fsEditor.value.length.toLocaleString()} ตัวอักษร) แล้ว!`);
                });
            });

            window.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && fsOverlay.style.display !== 'none') {
                    syncAndClose();
                }
            });
        }

        fsOverlay.querySelector('#bgd-fs-topic-badge').textContent = `หัวข้อ: ${topic}`;
        const fsEditor = fsOverlay.querySelector('#bgd-fs-editor');
        fsEditor.value = realTextarea ? realTextarea.value : "";
        fsOverlay.style.display = 'flex';
        setTimeout(() => fsEditor.focus(), 60);
    }

    // --- Direct Firebase Storage Delete / Purge Function ---
    function purgeFileFromStorage(storagePath, fileUrl, fileName, updateText = true) {
        if (!storagePath) return;
        const encodedPath = encodeURIComponent(storagePath);
        const deleteUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_CONFIG.STORAGE_BUCKET}/o/${encodedPath}?key=${STORAGE_CONFIG.API_KEY}`;

        // Send HTTP DELETE to Firebase Storage REST API
        if (typeof GM_xmlhttpRequest !== 'undefined') {
            GM_xmlhttpRequest({
                method: 'DELETE',
                url: deleteUrl,
                onload: function(res) {
                    console.log(`[BangGunDo] File purged: ${fileName} (${storagePath})`);
                }
            });
        } else {
            fetch(deleteUrl, { method: 'DELETE' }).catch(() => {});
        }

        // Remove card completely from screen
        if (fileUrl) {
            deletedUrls.add(fileUrl);
            const card = document.querySelector(`.bgd-file-card[data-url="${fileUrl}"]`);
            if (card) {
                card.style.transition = 'all 0.25s ease';
                card.style.opacity = '0';
                card.style.transform = 'scale(0.95)';
                setTimeout(() => card.remove(), 250);
            }
        }

        // Remove attachment block completely from textarea
        if (updateText && fileUrl) {
            const textarea = getTextarea();
            if (textarea && textarea.value.includes(fileUrl)) {
                let currentVal = textarea.value;
                const escapedUrl = fileUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const blockRegex = new RegExp(`\\n*\\[📎 ไฟล์แนบ:[^\\]]+\\]\\s*\\n🔗 ลิงก์ดาวน์โหลด:\\s*${escapedUrl}(?:\\s*\\n<!--bgd_exp:[^>]+-->)?\\n*`, 'g');

                const newVal = currentVal.replace(blockRegex, '\n').trim();
                if (newVal !== currentVal) {
                    setReactValue(textarea, newVal);
                }
            }
        }
    }

    // --- File Upload Logic (BangGunDo V2 Storage - Resumable Chunked Upload via Native XHR) ---
    let activeUpload = null;

    function parseFirebaseError(status, responseText) {
        try {
            const parsed = JSON.parse(responseText || '{}');
            if (parsed.error && parsed.error.message) {
                return `${parsed.error.message} (HTTP ${status})`;
            }
        } catch (e) {}
        return `รหัสข้อผิดพลาด: ${status}`;
    }

    function sendXhrRequest({ method, url, headers = {}, body = null, onProgress = null, timeout = 5 * 60 * 1000, controller = null }) {
        return new Promise((resolve, reject) => {
            if (controller && controller.cancelled) {
                reject(new Error('CANCELLED'));
                return;
            }
            const xhr = new XMLHttpRequest();
            if (controller) controller.xhr = xhr;

            xhr.open(method, url, true);
            xhr.timeout = timeout;

            for (const [k, v] of Object.entries(headers)) {
                xhr.setRequestHeader(k, v);
            }

            if (onProgress && xhr.upload) {
                xhr.upload.onprogress = onProgress;
            }

            xhr.onload = () => resolve({
                status: xhr.status,
                responseText: xhr.responseText,
                getHeader: (name) => xhr.getResponseHeader(name),
            });
            xhr.onerror = () => reject(new Error('NETWORK_ERROR'));
            xhr.ontimeout = () => reject(new Error('TIMEOUT'));
            xhr.onabort = () => reject(new Error('CANCELLED'));

            xhr.send(body);
        });
    }

    async function handleFileUpload(file) {
        const topicInput = document.getElementById('outlined-name');

        const topic = (topicInput?.value || '').trim();
        if (!topic) {
            showToast('⚠️ กรุณาระบุ "หัวข้อ" เรื่องที่ต้องการแบ่งปันด้านบนก่อนอัปโหลดไฟล์', 'warn');
            if (topicInput) topicInput.focus();
            return;
        }

        if (activeUpload) {
            showToast('⚠️ กำลังอัปโหลดไฟล์อื่นอยู่ กรุณารอให้เสร็จหรือกดยกเลิกก่อน', 'warn');
            return;
        }

        const now = Date.now();
        const safeTopic = topic.replace(/[^\w\d\u0E00-\u0E7F-_]/g, '_');
        const safeFilename = file.name.replace(/[^\w\d\u0E00-\u0E7F\.-_]/g, '_');
        const storagePath = `topics/${safeTopic}/uploaded/${now}_${safeFilename}`;
        const encodedPath = encodeURIComponent(storagePath);
        const contentType = file.type || 'application/octet-stream';
        const baseUploadUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_CONFIG.STORAGE_BUCKET}/o?name=${encodedPath}&key=${STORAGE_CONFIG.API_KEY}`;

        const progressWrap = document.getElementById('bgd-progress-wrap');
        const progressFill = document.getElementById('bgd-progress-fill');
        const progressPercent = document.getElementById('bgd-progress-percent');
        const progressStatus = document.getElementById('bgd-progress-status');

        if (progressWrap) progressWrap.style.display = 'block';
        if (progressFill) progressFill.style.width = '0%';
        if (progressPercent) progressPercent.textContent = `0% (0 B / ${formatBytes(file.size)})`;
        if (progressStatus) progressStatus.textContent = `กำลังเตรียมอัปโหลด ${file.name}...`;

        const controller = { cancelled: false, xhr: null, sessionUrl: null };
        activeUpload = controller;

        const uploadStartTime = Date.now();
        function updateProgressUI(loadedBytes) {
            const clamped = Math.min(loadedBytes, file.size);
            const percent = file.size > 0 ? Math.min(100, Math.round((clamped / file.size) * 100)) : 100;
            const elapsedSec = Math.max(0.2, (Date.now() - uploadStartTime) / 1000);
            const speedStr = `${formatBytes(clamped / elapsedSec)}/s`;
            if (progressFill) progressFill.style.width = `${percent}%`;
            if (progressPercent) {
                progressPercent.textContent = `${percent}% (${formatBytes(clamped)} / ${formatBytes(file.size)} • ${speedStr})`;
            }
        }

        try {
            // Step 1: Start Firebase Storage Resumable Upload Session (Native XHR - avoids GM_xmlhttpRequest IPC freeze)
            const startRes = await sendXhrRequest({
                method: 'POST',
                url: baseUploadUrl,
                headers: {
                    'X-Goog-Upload-Protocol': 'resumable',
                    'X-Goog-Upload-Command': 'start',
                    'X-Goog-Upload-Header-Content-Length': String(file.size),
                    'X-Goog-Upload-Header-Content-Type': contentType,
                    'Content-Type': 'application/json; charset=utf-8',
                },
                body: JSON.stringify({ name: storagePath, contentType }),
                timeout: 60 * 1000,
                controller,
            });

            if (startRes.status < 200 || startRes.status >= 300) {
                throw new Error(`HTTP:${startRes.status}:${startRes.responseText}`);
            }

            const sessionUrl = startRes.getHeader('X-Goog-Upload-URL');
            if (!sessionUrl) {
                // Fallback: direct native XHR single-request upload
                if (progressStatus) progressStatus.textContent = `กำลังอัปโหลด ${file.name}...`;
                const directRes = await sendXhrRequest({
                    method: 'POST',
                    url: `${baseUploadUrl}&uploadType=media`,
                    headers: { 'Content-Type': contentType },
                    body: file,
                    timeout: 30 * 60 * 1000,
                    controller,
                    onProgress: (ev) => {
                        if (ev.lengthComputable) updateProgressUI(ev.loaded);
                    },
                });
                if (directRes.status < 200 || directRes.status >= 300) {
                    throw new Error(`HTTP:${directRes.status}:${directRes.responseText}`);
                }
                const resData = JSON.parse(directRes.responseText);
                const finishExpireTs = Date.now() + STORAGE_CONFIG.FILE_EXPIRY_MS;
                onUploadSuccess(file, resData, storagePath, finishExpireTs, new Date(finishExpireTs));
                return;
            }

            controller.sessionUrl = sessionUrl;
            const rawGranularity = parseInt(startRes.getHeader('X-Goog-Upload-Chunk-Granularity'), 10);
            const granularity = (rawGranularity && rawGranularity > 0) ? rawGranularity : (256 * 1024);
            // 4 MB chunks aligned to server chunk granularity
            const CHUNK_SIZE = Math.max(granularity, Math.floor((4 * 1024 * 1024) / granularity) * granularity);

            if (progressStatus) progressStatus.textContent = `กำลังอัปโหลด ${file.name}...`;

            // Step 2: Upload file in chunks sequentially
            let offset = 0;
            let finalResData = null;
            let consecutiveRetries = 0;

            do {
                const end = Math.min(offset + CHUNK_SIZE, file.size);
                const isLast = end >= file.size;
                const chunk = file.slice(offset, end);
                const command = isLast ? 'upload, finalize' : 'upload';

                let chunkDone = false;

                while (!chunkDone) {
                    try {
                        const chunkRes = await sendXhrRequest({
                            method: 'POST',
                            url: sessionUrl,
                            headers: {
                                'X-Goog-Upload-Offset': String(offset),
                                'X-Goog-Upload-Command': command,
                            },
                            body: chunk,
                            timeout: 5 * 60 * 1000,
                            controller,
                            onProgress: (ev) => {
                                if (ev.lengthComputable) {
                                    updateProgressUI(offset + ev.loaded);
                                }
                            },
                        });

                        if (chunkRes.status >= 200 && chunkRes.status < 300) {
                            consecutiveRetries = 0;
                            const uploadStatus = (chunkRes.getHeader('X-Goog-Upload-Status') || '').toLowerCase();
                            offset = end;
                            updateProgressUI(offset);
                            if (isLast || uploadStatus === 'final') {
                                finalResData = JSON.parse(chunkRes.responseText);
                            }
                            chunkDone = true;
                        } else if (chunkRes.status >= 500 && consecutiveRetries < 3) {
                            consecutiveRetries++;
                            if (progressStatus) progressStatus.textContent = `กำลังลองส่งชิ้นส่วนใหม่ (${consecutiveRetries}/3)...`;
                            await new Promise(r => setTimeout(r, 1500 * consecutiveRetries));
                            const qRes = await sendXhrRequest({
                                method: 'POST',
                                url: sessionUrl,
                                headers: { 'X-Goog-Upload-Command': 'query' },
                                timeout: 30 * 1000,
                                controller,
                            });
                            const received = parseInt(qRes.getHeader('X-Goog-Upload-Size-Received'), 10);
                            if (!isNaN(received) && received >= 0 && received !== offset) {
                                offset = received;
                                break; // Re-slice from server-confirmed offset
                            }
                        } else {
                            throw new Error(`HTTP:${chunkRes.status}:${chunkRes.responseText}`);
                        }
                    } catch (chunkErr) {
                        if (chunkErr.message === 'CANCELLED') throw chunkErr;
                        if ((chunkErr.message === 'NETWORK_ERROR' || chunkErr.message === 'TIMEOUT') && consecutiveRetries < 3) {
                            consecutiveRetries++;
                            if (progressStatus) progressStatus.textContent = `เชื่อมต่อสะดุด กำลังลองใหม่ (${consecutiveRetries}/3)...`;
                            await new Promise(r => setTimeout(r, 1500 * consecutiveRetries));
                            try {
                                const qRes = await sendXhrRequest({
                                    method: 'POST',
                                    url: sessionUrl,
                                    headers: { 'X-Goog-Upload-Command': 'query' },
                                    timeout: 30 * 1000,
                                    controller,
                                });
                                const received = parseInt(qRes.getHeader('X-Goog-Upload-Size-Received'), 10);
                                if (!isNaN(received) && received >= 0 && received !== offset) {
                                    offset = received;
                                    break;
                                }
                            } catch (qErr) {
                                if (qErr.message === 'CANCELLED') throw qErr;
                            }
                        } else {
                            throw chunkErr;
                        }
                    }
                }
            } while (offset < file.size && !finalResData);

            if (!finalResData) {
                throw new Error('ไม่พบข้อมูลตอบกลับจากเซิร์ฟเวอร์หลังอัปโหลดเสร็จ');
            }

            const finishExpireTs = Date.now() + STORAGE_CONFIG.FILE_EXPIRY_MS;
            onUploadSuccess(file, finalResData, storagePath, finishExpireTs, new Date(finishExpireTs));
        } catch (err) {
            if (err.message === 'CANCELLED') {
                showToast('⏹️ ยกเลิกการอัปโหลดแล้ว', 'info');
            } else if (err.message && err.message.startsWith('HTTP:')) {
                const firstColon = err.message.indexOf(':');
                const secondColon = err.message.indexOf(':', firstColon + 1);
                const status = err.message.slice(firstColon + 1, secondColon);
                const bodyText = err.message.slice(secondColon + 1);
                const detail = parseFirebaseError(status, bodyText);
                console.error('[BangGunDo Upload Error]', status, bodyText);
                showToast(`❌ อัปโหลดไม่สำเร็จ (${detail})`, 'error');
            } else if (err.message === 'NETWORK_ERROR') {
                showToast('❌ การเชื่อมต่อขัดข้องระหว่างอัปโหลด กรุณาลองใหม่อีกครั้ง', 'error');
            } else if (err.message === 'TIMEOUT') {
                showToast('❌ หมดเวลาการเชื่อมต่อระหว่างอัปโหลด กรุณาลองใหม่อีกครั้ง', 'error');
            } else {
                console.error('[BangGunDo Upload Error]', err);
                showToast(`❌ เกิดข้อผิดพลาดในการอัปโหลด: ${err.message}`, 'error');
            }
        } finally {
            if (activeUpload === controller) activeUpload = null;
            if (progressWrap) progressWrap.style.display = 'none';
        }
    }

    function cancelActiveUpload() {
        if (!activeUpload) return;
        const ctrl = activeUpload;
        ctrl.cancelled = true;
        if (ctrl.xhr) {
            try { ctrl.xhr.abort(); } catch (e) {}
        }
        if (ctrl.sessionUrl) {
            fetch(ctrl.sessionUrl, {
                method: 'POST',
                headers: { 'X-Goog-Upload-Command': 'cancel' }
            }).catch(() => {});
        }
    }

    function onUploadSuccess(file, resData, storagePath, expireTs, expireDate) {
        const downloadToken = resData.downloadTokens || '';
        const encodedName = encodeURIComponent(resData.name || storagePath);
        const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_CONFIG.STORAGE_BUCKET}/o/${encodedName}?alt=media&token=${downloadToken}`;

        showToast(`✅ อัปโหลดไฟล์ "${file.name}" สำเร็จ!`, 'success');

        const expireTimeStr = formatTimeHM(expireDate);

        // Insert into textarea with expiry metadata tag
        const textarea = getTextarea();
        if (textarea) {
            const currentVal = textarea.value || '';
            const sizeFormatted = formatBytes(file.size);
            const attachmentBlock = `\n[📎 ไฟล์แนบ: ${file.name} (${sizeFormatted}) | ⏳ หมดอายุ: ${expireTimeStr} น. (5 นาที)]\n🔗 ลิงก์ดาวน์โหลด: ${downloadUrl}\n<!--bgd_exp:${expireTs}:${storagePath}-->\n`;

            const newVal = currentVal ? `${currentVal.trimEnd()}\n${attachmentBlock}` : attachmentBlock.trimStart();
            setReactValue(textarea, newVal);
        }

        // Schedule auto-delete at exactly 5 minutes (while tab is open)
        setTimeout(() => {
            if (!deletedUrls.has(downloadUrl)) {
                purgeFileFromStorage(storagePath, downloadUrl, file.name, true);
                showToast(`🗑️ ไฟล์ "${file.name}" ครบ 5 นาทีและถูกลบเรียบร้อยแล้ว`, 'info');
            }
        }, STORAGE_CONFIG.FILE_EXPIRY_MS);

        addFileCard({
            name: file.name,
            size: formatBytes(file.size),
            url: downloadUrl,
            storagePath: storagePath,
            expireTs: expireTs
        });
    }

    function addFileCard(item) {
        if (knownAttachmentUrls.has(item.url) || deletedUrls.has(item.url)) return;

        // If file is already expired, purge immediately and DO NOT show card!
        const isExpired = item.expireTs && (Date.now() > item.expireTs);
        if (isExpired) {
            if (item.storagePath) {
                purgeFileFromStorage(item.storagePath, item.url, item.name, true);
            }
            return;
        }

        knownAttachmentUrls.add(item.url);

        const list = document.getElementById('bgd-file-list');
        if (!list) return;

        const card = document.createElement('div');
        card.className = 'bgd-file-card';
        card.setAttribute('data-url', item.url);

        let timerHtml = '';
        if (item.expireTs) {
            const expireDate = new Date(item.expireTs);
            timerHtml = `<div class="bgd-file-timer" id="timer-${item.expireTs}">⏳ จะถูกลบเวลา ${formatTimeHM(expireDate)} น. (5 นาที)</div>`;
        }

        card.innerHTML = `
            <div class="bgd-file-info">
                <span class="bgd-file-icon">${getFileIcon(item.name)}</span>
                <div class="bgd-file-meta">
                    <div class="bgd-file-name" title="${item.name}">${escapeHtml(item.name)}</div>
                    <div class="bgd-file-size">${escapeHtml(item.size || 'ไฟล์แนบ')}</div>
                    ${timerHtml}
                </div>
            </div>
            <div class="bgd-file-actions">
                <button class="bgd-card-btn bgd-card-btn-copy" type="button" title="คัดลอกลิงก์ดาวน์โหลด">📋 คัดลอกลิงก์</button>
                <a class="bgd-card-btn" href="${item.url}" target="_blank" rel="noopener noreferrer" download="${escapeHtml(item.name)}">📥 ดาวน์โหลด</a>
                <button class="bgd-btn-close-x" type="button" title="ลบไฟล์นี้ออกทันที">✕</button>
            </div>
        `;

        const copyBtn = card.querySelector('.bgd-card-btn-copy');
        if (copyBtn) {
            copyBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(item.url).then(() => {
                    copyBtn.textContent = '✅ คัดลอกแล้ว';
                    setTimeout(() => { copyBtn.textContent = '📋 คัดลอกลิงก์'; }, 2000);
                });
            });
        }

        // Minimal X button: Delete from storage and remove card instantly
        const delBtn = card.querySelector('.bgd-btn-close-x');
        if (delBtn) {
            delBtn.addEventListener('click', () => {
                purgeFileFromStorage(item.storagePath, item.url, item.name, true);
                showToast(`🗑️ ลบไฟล์ "${item.name}" เรียบร้อยแล้ว`, 'info');
            });
        }

        list.prepend(card);
    }

    // Scan textarea for attachment tags and handle auto-deletion
    function syncFileListFromText(text) {
        const regexExp = /\[📎 ไฟล์แนบ:\s*([^\]]+?)(?:\s*\(([^)]+)\))?(?:\s*\|\s*⏳[^\]]+)?\]\s*\n🔗 ลิงก์ดาวน์โหลด:\s*(https:\/\/firebasestorage\.googleapis\.com\/[^\s]+)(?:\s*\n<!--bgd_exp:(\d+):([^>]+)-->)?/g;
        let match;
        while ((match = regexExp.exec(text)) !== null) {
            const fileName = match[1].trim();
            const fileSize = match[2] ? match[2].trim() : '';
            const fileUrl = match[3].trim();
            const expireTs = match[4] ? parseInt(match[4], 10) : null;
            const storagePath = match[5] ? match[5].trim() : null;

            if (expireTs && Date.now() > expireTs) {
                if (storagePath && !deletedUrls.has(fileUrl)) {
                    purgeFileFromStorage(storagePath, fileUrl, fileName, true);
                }
            } else if (expireTs && storagePath && !deletedUrls.has(fileUrl)) {
                const remaining = expireTs - Date.now();
                if (remaining > 0 && remaining <= STORAGE_CONFIG.FILE_EXPIRY_MS) {
                    setTimeout(() => {
                        if (!deletedUrls.has(fileUrl)) {
                            purgeFileFromStorage(storagePath, fileUrl, fileName, true);
                        }
                    }, remaining);
                }
                addFileCard({
                    name: fileName,
                    size: fileSize,
                    url: fileUrl,
                    storagePath: storagePath,
                    expireTs: expireTs
                });
            } else if (!deletedUrls.has(fileUrl)) {
                addFileCard({
                    name: fileName,
                    size: fileSize,
                    url: fileUrl,
                    storagePath: storagePath,
                    expireTs: expireTs
                });
            }
        }

        // Fallback for raw Firebase Storage URLs
        const rawUrlRegex = /(https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/banggundo-v2\.firebasestorage\.app\/o\/([^\s\?]+)(?:\?[^\s]+)?)/g;
        let rawMatch;
        while ((rawMatch = rawUrlRegex.exec(text)) !== null) {
            const fileUrl = rawMatch[1];
            const rawPath = decodeURIComponent(rawMatch[2]);
            if (!knownAttachmentUrls.has(fileUrl) && !deletedUrls.has(fileUrl)) {
                const parts = rawPath.split('/');
                let decodedName = parts[parts.length - 1];
                if (decodedName.includes('_')) {
                    decodedName = decodedName.split('_').slice(1).join('_');
                }
                addFileCard({
                    name: decodedName || 'ไฟล์ที่แนบมา',
                    size: '',
                    url: fileUrl,
                    storagePath: rawPath,
                    expireTs: null
                });
            }
        }
    }

    // --- Inject Upload Dropzone Widget ---
    function tryInjectUploadWidget() {
        if (document.getElementById('bgd-upload-container')) return true;

        const textarea = getTextarea();
        if (!textarea) return false;

        let targetContainer = textarea.closest('.MuiFormControl-root');
        if (!targetContainer) targetContainer = textarea.parentElement;
        if (!targetContainer) return false;

        const widget = document.createElement('div');
        widget.id = 'bgd-upload-container';
        widget.innerHTML = `
            <div class="bgd-dropzone" id="bgd-dropzone">
                <input type="file" id="bgd-file-input" style="display: none;">
                <div class="bgd-dropzone-icon">📤</div>
                <div class="bgd-dropzone-title">คลิกเพื่อเลือกไฟล์ หรือ ลากไฟล์มาวางที่นี่</div>
                <div class="bgd-dropzone-subtitle">รองรับทุกประเภทไฟล์สำหรับการแบ่งปัน</div>
                <div class="bgd-badges-row">
                    <span class="bgd-badge bgd-badge-unlimited">⚡ ไม่จำกัดขนาดไฟล์</span>
                    <span class="bgd-badge bgd-badge-5min">⏳ ลบไฟล์อัตโนมัติใน 5 นาที</span>
                </div>
            </div>

            <div class="bgd-progress-wrap" id="bgd-progress-wrap">
                <div class="bgd-progress-bar-bg">
                    <div class="bgd-progress-bar-fill" id="bgd-progress-fill"></div>
                </div>
                <div class="bgd-progress-text">
                    <span id="bgd-progress-status">กำลังอัปโหลด...</span>
                    <span class="bgd-progress-right">
                        <span id="bgd-progress-percent">0%</span>
                        <button type="button" class="bgd-cancel-upload-btn" id="bgd-cancel-upload">ยกเลิก</button>
                    </span>
                </div>
            </div>

            <div class="bgd-file-list" id="bgd-file-list"></div>
        `;

        targetContainer.insertAdjacentElement('afterend', widget);

        const dropzone = widget.querySelector('#bgd-dropzone');
        const fileInput = widget.querySelector('#bgd-file-input');
        const cancelBtn = widget.querySelector('#bgd-cancel-upload');

        if (cancelBtn) {
            cancelBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                cancelActiveUpload();
            });
        }

        dropzone.addEventListener('click', () => fileInput.click());

        fileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleFileUpload(e.target.files[0]);
                e.target.value = '';
            }
        });

        dropzone.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.add('dragover');
        });

        dropzone.addEventListener('dragleave', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('dragover');
        });

        dropzone.addEventListener('drop', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropzone.classList.remove('dragover');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleFileUpload(e.dataTransfer.files[0]);
            }
        });

        textarea.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
        textarea.addEventListener('drop', (e) => {
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                e.preventDefault();
                e.stopPropagation();
                handleFileUpload(e.dataTransfer.files[0]);
            }
        });

        let lastText = '';
        setInterval(() => {
            const currentText = textarea.value || '';
            if (currentText !== lastText) {
                lastText = currentText;
                syncFileListFromText(currentText);
            }
        }, 1500);

        return true;
    }

    // --- Inject Main Toolbar ---
    function tryInjectToolbar() {
        const input = document.getElementById('outlined-name');
        if (!input) return false;

        const form = input.closest('form');
        if (!form) return false;

        if (document.getElementById('bgd-main-toolbar')) return true;

        currentTopic = input.value || "";

        input.addEventListener('change', (e) => {
            currentTopic = e.target.value;
            recordVisit(currentTopic);
            updatePinButtonState();
            fetchSingleTopicMeta(currentTopic);
        });

        let snapTimer = null;
        document.addEventListener('input', (e) => {
            if (e.target && e.target.tagName === 'TEXTAREA') {
                clearTimeout(snapTimer);
                snapTimer = setTimeout(() => {
                    const topic = input.value;
                    if (topic && e.target.value) {
                        saveSnapshot(topic, e.target.value);
                    }
                }, 3000);
            }
        });

        const toolbar = document.createElement('div');
        toolbar.id = 'bgd-main-toolbar';
        toolbar.className = 'bgd-toolbar';
        toolbar.innerHTML = `
            <button class="bgd-btn bgd-btn-primary" id="bgd-btn-search">🔍 ค้นหาหัวข้อ (8,800+)</button>
            <button class="bgd-btn bgd-btn-content-search" id="bgd-btn-content-search">🔎 ค้นหาในเนื้อเรื่อง</button>
            <button class="bgd-btn" id="bgd-btn-frequent">🔥 เข้าบ่อยสุด</button>
            <button class="bgd-btn" id="bgd-btn-star-toolbar">☆ ปักหมุดหัวข้อนี้</button>
            <button class="bgd-btn" id="bgd-btn-copy-code">📋 คัดลอกโค้ดทั้งหมด</button>
            <button class="bgd-btn" id="bgd-btn-history">🛡️ ประวัติเวอร์ชัน</button>
            <button class="bgd-btn" id="bgd-btn-fullscreen">⛶ เต็มจอ</button>
            <span class="bgd-badge-time" id="bgd-meta-badge" style="display:none;"></span>
        `;

        form.appendChild(toolbar);

        toolbar.querySelector('#bgd-btn-search').addEventListener('click', (e) => {
            e.preventDefault();
            openModal('all');
        });

        toolbar.querySelector('#bgd-btn-content-search').addEventListener('click', (e) => {
            e.preventDefault();
            openModal('content');
        });

        toolbar.querySelector('#bgd-btn-frequent').addEventListener('click', (e) => {
            e.preventDefault();
            openModal('frequent');
        });

        const starBtn = toolbar.querySelector('#bgd-btn-star-toolbar');
        starBtn.addEventListener('click', (e) => {
            e.preventDefault();
            const topic = input.value;
            if (!topic) {
                showToast("⚠️ กรุณาใส่ชื่อหัวข้อก่อนปักหมุด", 'warn');
                return;
            }
            const isNowPinned = togglePin(topic);
            updatePinButtonState();
            showToast(isNowPinned ? `⭐ ปักหมุด "${topic}" เรียบร้อยแล้ว` : `ยกเลิกการปักหมุด "${topic}"`);
        });

        toolbar.querySelector('#bgd-btn-copy-code').addEventListener('click', (e) => {
            e.preventDefault();
            const textarea = getTextarea();
            const val = textarea ? textarea.value : "";
            if (!val || val === "เริ่มด้วยการใส่หัวข้อเรื่อง ก่อนแบ่งกันดู") {
                showToast("⚠️ ไม่มีข้อความให้คัดลอก (กรุณาเลือกหัวข้อก่อน)", 'warn');
                return;
            }
            navigator.clipboard.writeText(val).then(() => {
                showToast(`📋 คัดลอกโค้ดทั้งหมด (${val.length.toLocaleString()} ตัวอักษร) แล้ว!`);
            });
        });

        toolbar.querySelector('#bgd-btn-history').addEventListener('click', (e) => {
            e.preventDefault();
            openModal('history');
        });

        toolbar.querySelector('#bgd-btn-fullscreen').addEventListener('click', (e) => {
            e.preventDefault();
            openFullscreenEditor();
        });

        updatePinButtonState();
        if (currentTopic) fetchSingleTopicMeta(currentTopic);

        return true;
    }

    // --- Master Initialization Loop ---
    const timer = setInterval(() => {
        const toolbarReady = tryInjectToolbar();
        const uploadReady = tryInjectUploadWidget();
        if (toolbarReady && uploadReady) {
            clearInterval(timer);
        }
    }, 300);

    fetchTopics();
})();
