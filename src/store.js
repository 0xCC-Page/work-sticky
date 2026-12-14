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

module.exports = {
  VERSION,
  SECTIONS,
  MAX_TEXT,
  ARCHIVE_DAYS,
  DEFAULT_OPACITY,
  todayStr,
  formatStamp,
  daysBetween
};
