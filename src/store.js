'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const VERSION = 1;
const SECTIONS = ['today', 'tomorrow', 'upcoming'];
const MAX_TEXT = 200;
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

function loadState(filePath) {
  if (!fs.existsSync(filePath)) {
    const state = createInitialState();
    saveState(filePath, state);
    return { state, warning: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!isValidState(parsed)) throw new Error('结构不符合预期');
    return { state: parsed, warning: null };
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

module.exports = {
  VERSION,
  SECTIONS,
  MAX_TEXT,
  ARCHIVE_DAYS,
  DEFAULT_OPACITY,
  todayStr,
  formatStamp,
  daysBetween,
  createInitialState,
  saveState,
  loadState
};
