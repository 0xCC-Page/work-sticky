'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const VERSION = 1;
const SECTIONS = ['today', 'tomorrow', 'upcoming'];
const MAX_TEXT = 200;
const MAX_COMMENT = 500;
const ARCHIVE_DAYS = 30;
const DEFAULT_OPACITY = 0.87;

function pad(n) {
  return String(n).padStart(2, '0');
}

function todayStr(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatStamp(d = new Date()) {
  return `${todayStr(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function daysBetween(from, to) {
  const [ay, am, ad] = from.split('-').map(Number);
  const [by, bm, bd] = to.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

function createInitialState() {
  return {
    version: VERSION,
    settings: {
      bounds: null,
      opacity: DEFAULT_OPACITY,
      clickThrough: false,
      desktopMode: true,
      lastRolloverDate: null
    },
    items: [],
    archive: []
  };
}

function isValidState(s) {
  return !!s && typeof s === 'object' && s.version === VERSION &&
    !!s.settings && typeof s.settings === 'object' &&
    Array.isArray(s.items) && Array.isArray(s.archive);
}

function saveState(filePath, state) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

// 旧版本数据没有 comments 字段，读入时补齐，调用处就不必到处判空
function normalizeItems(state) {
  for (const item of state.items) {
    if (!Array.isArray(item.comments)) item.comments = [];
  }
  return state;
}

function loadState(filePath) {
  if (!fs.existsSync(filePath)) {
    const state = createInitialState();
    saveState(filePath, state);
    return { state, warning: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!isValidState(parsed)) throw new Error('结构不符合预期');
    return { state: normalizeItems(parsed), warning: null };
  } catch (err) {
    const backup = filePath.replace(/\.json$/, `.corrupt-${Date.now()}.json`);
    try {
      fs.renameSync(filePath, backup);
    } catch (_) {
      /* 备份失败时继续重置 */
    }
    const state = createInitialState();
    saveState(filePath, state);
    return {
      state,
      warning: `数据文件损坏（${err.message}），已备份为 ${path.basename(backup)} 并重置为空`
    };
  }
}

function ensureArchiveEntry(map, date) {
  let entry = map.get(date);
  if (!entry) {
    entry = { date, completed: [], carriedCount: 0, totalCount: 0 };
    map.set(date, entry);
  }
  return entry;
}

function pruneArchive(state, today) {
  state.archive = state.archive.filter((e) => daysBetween(e.date, today) <= ARCHIVE_DAYS);
}

function rollover(state, today = todayStr()) {
  const last = state.settings.lastRolloverDate;
  if (!last) {
    state.settings.lastRolloverDate = today;
    return { changed: false };
  }
  const gap = daysBetween(last, today);
  if (gap <= 0) return { changed: false };

  const map = new Map(state.archive.map((e) => [e.date, e]));
  const kept = [];

  for (const item of state.items) {
    if (item.doneDate) {
      ensureArchiveEntry(map, item.doneDate.slice(0, 10))
        .completed.push({ text: item.text, section: item.section });
    } else {
      kept.push(item);
    }
  }

  const carryCount = kept.filter((i) => i.section === 'today' || i.section === 'tomorrow').length;
  if (carryCount > 0) ensureArchiveEntry(map, last).carriedCount += carryCount;

  for (const item of kept) {
    if (item.section === 'today') {
      item.carriedDays += gap;
    } else if (item.section === 'tomorrow') {
      item.section = 'today';
      item.carriedDays += gap - 1;
    }
  }

  for (const entry of map.values()) {
    entry.totalCount = entry.completed.length + entry.carriedCount;
  }

  state.items = kept;
  state.archive = [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  state.settings.lastRolloverDate = today;
  pruneArchive(state, today);
  return { changed: true };
}

function addItem(state, { section, text }, today = todayStr()) {
  const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
  if (!clean) return null;
  const target = SECTIONS.includes(section) ? section : 'today';
  const item = {
    id: randomUUID(),
    text: clean,
    section: target,
    createdDate: today,
    doneDate: null,
    carriedDays: 0,
    comments: []
  };
  state.items.push(item);
  return item;
}

function updateItemText(state, id, text) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return null;
  const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
  if (!clean) return null;
  item.text = clean;
  return item;
}

function addComment(state, id, text, now = new Date()) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return null;
  const clean = String(text ?? '').trim().slice(0, MAX_COMMENT);
  if (!clean) return null;
  if (!Array.isArray(item.comments)) item.comments = [];
  const comment = { id: randomUUID(), text: clean, createdAt: formatStamp(now) };
  item.comments.push(comment);
  return comment;
}

function deleteComment(state, id, commentId) {
  const item = state.items.find((i) => i.id === id);
  if (!item || !Array.isArray(item.comments)) return null;
  const index = item.comments.findIndex((c) => c.id === commentId);
  if (index === -1) return null;
  const [comment] = item.comments.splice(index, 1);
  return comment;
}

function toggleItem(state, id, now = new Date()) {
  const item = state.items.find((i) => i.id === id);
  if (!item) return null;
  item.doneDate = item.doneDate ? null : formatStamp(now);
  return item;
}

function deleteItem(state, id) {
  const index = state.items.findIndex((i) => i.id === id);
  if (index === -1) return null;
  const [item] = state.items.splice(index, 1);
  return { item, index };
}

function restoreItem(state, { item, index }) {
  if (!item) return null;
  const at = Math.max(0, Math.min(index ?? state.items.length, state.items.length));
  state.items.splice(at, 0, item);
  return item;
}

function nextSection(section) {
  const i = SECTIONS.indexOf(section);
  return SECTIONS[(i + 1) % SECTIONS.length];
}

function moveItem(state, id, section) {
  const item = state.items.find((i) => i.id === id);
  if (!item || !SECTIONS.includes(section)) return null;
  item.section = section;
  return item;
}

function getHistory(state, days = 7, today = todayStr()) {
  return state.archive
    .filter((e) => {
      const diff = daysBetween(e.date, today);
      return diff >= 0 && diff < days;
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

module.exports = {
  VERSION,
  SECTIONS,
  MAX_TEXT,
  MAX_COMMENT,
  ARCHIVE_DAYS,
  DEFAULT_OPACITY,
  todayStr,
  formatStamp,
  daysBetween,
  createInitialState,
  saveState,
  loadState,
  rollover,
  pruneArchive,
  addItem,
  updateItemText,
  addComment,
  deleteComment,
  toggleItem,
  deleteItem,
  restoreItem,
  nextSection,
  moveItem,
  getHistory
};
