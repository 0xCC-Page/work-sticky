# 桌面工作便利贴 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Windows 上交付一个常驻桌面的半透明便利贴，含「今日 / 明日 / 近期」三段工作事项，支持勾选完成、跨天自动结转、历史回顾、置顶与鼠标穿透。

**Architecture:** Electron 三进程结构。`src/store.js` 是纯逻辑模块（文件读写、跨天结算、增删改），不依赖 Electron，可用 `node --test` 直接测试；`src/main.js` 只负责窗口、托盘、开机自启、单实例与 IPC；`src/renderer/` 用原生 HTML/CSS/JS 渲染，所有状态变更经 `preload.js` 白名单 IPC 交给主进程，主进程落盘后返回快照，渲染层整体重绘。

**Tech Stack:** Electron 33、原生 JS（无构建链）、node:test、electron-builder（NSIS + zip）

**参考设计文档:** `docs/superpowers/specs/2026-12-14-desktop-sticky-note-design.md`

---

## 文件结构

| 文件 | 职责 |
| --- | --- |
| `package.json` | 依赖、脚本、electron-builder 配置 |
| `.gitignore` | 忽略 node_modules / dist / .superpowers |
| `src/store.js` | 纯逻辑：日期工具、状态读写、跨天结算、条目增删改、历史查询 |
| `src/main.js` | 主进程：窗口、托盘、自启、单实例、IPC、日期轮询 |
| `src/preload.js` | contextBridge 白名单 API |
| `src/renderer/index.html` | 骨架 DOM |
| `src/renderer/styles.css` | 纸感样式、三段配色、状态样式 |
| `src/renderer/app.js` | 渲染与交互 |
| `scripts/make-icon.js` | 用 zlib 生成 `assets/tray.png` 与 `assets/icon.png`，避免提交二进制资源 |
| `test/store.test.js` | store.js 单元测试 |

---

## Task 0: 初始化项目骨架

**Files:**
- Create: `package.json`
- Create: `.gitignore`

- [ ] **Step 1: 创建 `package.json`**

```json
{
  "name": "work-sticky",
  "version": "0.1.0",
  "description": "Windows 桌面工作便利贴",
  "main": "src/main.js",
  "scripts": {
    "start": "electron .",
    "test": "node --test test/",
    "icon": "node scripts/make-icon.js",
    "dist": "npm run icon && electron-builder --win"
  },
  "devDependencies": {
    "electron": "^33.2.0",
    "electron-builder": "^25.1.8"
  },
  "build": {
    "appId": "com.worksticky.app",
    "productName": "工作便利贴",
    "files": ["src/**/*", "assets/**/*", "package.json"],
    "win": {
      "target": ["nsis", "zip"],
      "icon": "assets/icon.png"
    }
  }
}
```

- [ ] **Step 2: 创建 `.gitignore`**

```text
node_modules/
dist/
.superpowers/
*.log
```

- [ ] **Step 3: 初始化 git 并安装依赖**

Run:

```powershell
git init
npm install
```

Expected: 生成 `package-lock.json` 与 `node_modules/`，`npm install` 无错误退出。

- [ ] **Step 4: 提交**

```powershell
git add package.json package-lock.json .gitignore
git commit -m "chore: 初始化 Electron 项目骨架"
```

---

## Task 1: store.js 日期工具

**Files:**
- Create: `src/store.js`
- Test: `test/store.test.js`

- [ ] **Step 1: 写失败测试**

创建 `test/store.test.js`：

```js
const test = require('node:test');
const assert = require('node:assert');
const store = require('../src/store');

test('todayStr 输出本地日期 YYYY-MM-DD', () => {
  const d = new Date(2026, 11, 14, 23, 5);
  assert.strictEqual(store.todayStr(d), '2026-12-14');
});

test('formatStamp 输出日期加时分', () => {
  const d = new Date(2026, 11, 14, 9, 7);
  assert.strictEqual(store.formatStamp(d), '2026-12-14 09:07');
});

test('daysBetween 按自然日计算差值', () => {
  assert.strictEqual(store.daysBetween('2026-12-11', '2026-12-14'), 3);
  assert.strictEqual(store.daysBetween('2026-12-14', '2026-12-14'), 0);
  assert.strictEqual(store.daysBetween('2026-12-14', '2026-12-11'), -3);
});

test('daysBetween 跨月跨年正确', () => {
  assert.strictEqual(store.daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.strictEqual(store.daysBetween('2026-02-27', '2026-03-01'), 2);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test test/`
Expected: FAIL，报错信息包含 `Cannot find module '../src/store'`。

- [ ] **Step 3: 实现日期工具**

创建 `src/store.js`：

```js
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test test/`
Expected: PASS，4 个测试全绿。

- [ ] **Step 5: 提交**

```powershell
git add src/store.js test/store.test.js
git commit -m "feat: 日期工具与本地日期计算"
```

---

## Task 2: 状态读写（原子写与损坏回退）

**Files:**
- Modify: `src/store.js`
- Test: `test/store.test.js`

- [ ] **Step 1: 追加失败测试**

在 `test/store.test.js` 末尾追加：

```js
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'worksticky-'));
}

test('createInitialState 返回空状态与默认设置', () => {
  const s = store.createInitialState();
  assert.strictEqual(s.version, 1);
  assert.deepStrictEqual(s.items, []);
  assert.deepStrictEqual(s.archive, []);
  assert.strictEqual(s.settings.opacity, 0.87);
  assert.strictEqual(s.settings.clickThrough, false);
  assert.strictEqual(s.settings.lastRolloverDate, null);
});

test('loadState 在文件不存在时创建空文件', () => {
  const file = path.join(tmpDir(), 'data.json');
  const { state, warning } = store.loadState(file);
  assert.strictEqual(warning, null);
  assert.deepStrictEqual(state.items, []);
  assert.ok(fs.existsSync(file));
});

test('saveState 写入后可原样读回，且不残留 .tmp', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'data.json');
  const s = store.createInitialState();
  s.items.push({
    id: 'x1',
    text: '写周报',
    section: 'today',
    createdDate: '2026-12-14',
    doneDate: null,
    carriedDays: 0
  });
  store.saveState(file, s);
  const back = store.loadState(file).state;
  assert.strictEqual(back.items[0].text, '写周报');
  assert.strictEqual(fs.existsSync(`${file}.tmp`), false);
});

test('loadState 遇到损坏 JSON 时备份并重置', () => {
  const dir = tmpDir();
  const file = path.join(dir, 'data.json');
  fs.writeFileSync(file, '{ 这不是 json', 'utf8');
  const { state, warning } = store.loadState(file);
  assert.ok(warning && warning.includes('损坏'));
  assert.deepStrictEqual(state.items, []);
  const backups = fs.readdirSync(dir).filter((f) => f.includes('.corrupt-'));
  assert.strictEqual(backups.length, 1);
  const reset = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.strictEqual(reset.version, 1);
});

test('saveState 在目录不存在时抛错且不产生半截文件', () => {
  const file = path.join(tmpDir(), 'not-exist-dir', 'data.json');
  assert.throws(() => store.saveState(file, store.createInitialState()));
  assert.strictEqual(fs.existsSync(`${file}.tmp`), false);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test test/`
Expected: FAIL，`store.createInitialState is not a function`。

- [ ] **Step 3: 实现状态读写**

在 `src/store.js` 的 `module.exports` 之前插入：

```js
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
```

并把 `module.exports` 改为：

```js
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
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test test/`
Expected: PASS，9 个测试全绿。

- [ ] **Step 5: 提交**

```powershell
git add src/store.js test/store.test.js
git commit -m "feat: 状态文件原子读写与损坏回退"
```

---

## Task 3: 跨天结算

**Files:**
- Modify: `src/store.js`
- Test: `test/store.test.js`

- [ ] **Step 1: 追加失败测试**

```js
function mkItem(id, section, extra = {}) {
  return {
    id,
    text: `事项-${id}`,
    section,
    createdDate: '2026-12-13',
    doneDate: null,
    carriedDays: 0,
    ...extra
  };
}

function mkState(lastRolloverDate) {
  const s = store.createInitialState();
  s.settings.lastRolloverDate = lastRolloverDate;
  return s;
}

test('跨 1 天：今日项 +1，明日项变今日且不标注', () => {
  const s = mkState('2026-12-13');
  s.items = [mkItem('a', 'today'), mkItem('b', 'tomorrow'), mkItem('c', 'upcoming')];
  const r = store.rollover(s, '2026-12-14');
  assert.strictEqual(r.changed, true);
  const a = s.items.find((i) => i.id === 'a');
  const b = s.items.find((i) => i.id === 'b');
  const c = s.items.find((i) => i.id === 'c');
  assert.strictEqual(a.section, 'today');
  assert.strictEqual(a.carriedDays, 1);
  assert.strictEqual(b.section, 'today');
  assert.strictEqual(b.carriedDays, 0);
  assert.strictEqual(c.section, 'upcoming');
  assert.strictEqual(c.carriedDays, 0);
  assert.strictEqual(s.settings.lastRolloverDate, '2026-12-14');
});

test('跨 3 天：今日项 +3，明日项 +2', () => {
  const s = mkState('2026-12-11');
  s.items = [mkItem('a', 'today'), mkItem('b', 'tomorrow')];
  store.rollover(s, '2026-12-14');
  assert.strictEqual(s.items.find((i) => i.id === 'a').carriedDays, 3);
  assert.strictEqual(s.items.find((i) => i.id === 'b').carriedDays, 2);
});

test('已完成条目归档并从列表移除', () => {
  const s = mkState('2026-12-13');
  s.items = [
    mkItem('a', 'today', { doneDate: '2026-12-13 10:20' }),
    mkItem('b', 'today')
  ];
  store.rollover(s, '2026-12-14');
  assert.strictEqual(s.items.length, 1);
  const entry = s.archive.find((e) => e.date === '2026-12-13');
  assert.strictEqual(entry.completed.length, 1);
  assert.strictEqual(entry.completed[0].text, '事项-a');
  assert.strictEqual(entry.carriedCount, 1);
  assert.strictEqual(entry.totalCount, 2);
});

test('同日重复结算不产生变化', () => {
  const s = mkState('2026-12-13');
  s.items = [mkItem('a', 'today')];
  store.rollover(s, '2026-12-14');
  const first = JSON.stringify(s);
  const r2 = store.rollover(s, '2026-12-14');
  assert.strictEqual(r2.changed, false);
  assert.strictEqual(JSON.stringify(s), first);
});

test('首次运行仅记录日期，不做结转', () => {
  const s = store.createInitialState();
  s.items = [mkItem('a', 'today')];
  const r = store.rollover(s, '2026-12-14');
  assert.strictEqual(r.changed, false);
  assert.strictEqual(s.settings.lastRolloverDate, '2026-12-14');
  assert.strictEqual(s.items[0].carriedDays, 0);
});

test('超过 30 天的归档被清理', () => {
  const s = mkState('2026-12-13');
  s.archive = [
    { date: '2026-10-01', completed: [{ text: '旧', section: 'today' }], carriedCount: 0, totalCount: 1 },
    { date: '2026-12-10', completed: [], carriedCount: 0, totalCount: 0 }
  ];
  store.rollover(s, '2026-12-14');
  assert.strictEqual(s.archive.some((e) => e.date === '2026-10-01'), false);
  assert.strictEqual(s.archive.some((e) => e.date === '2026-12-10'), true);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test test/`
Expected: FAIL，`store.rollover is not a function`。

- [ ] **Step 3: 实现结算逻辑**

在 `src/store.js` 的 `loadState` 之后插入：

```js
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
```

在 `module.exports` 中补充 `rollover, pruneArchive`。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test test/`
Expected: PASS，15 个测试全绿。

- [ ] **Step 5: 提交**

```powershell
git add src/store.js test/store.test.js
git commit -m "feat: 跨天结算规则（幂等结转与归档）"
```

---

## Task 4: 条目增删改与历史查询

**Files:**
- Modify: `src/store.js`
- Test: `test/store.test.js`

- [ ] **Step 1: 追加失败测试**

```js
test('addItem 过滤空文本并截断超长文本', () => {
  const s = store.createInitialState();
  assert.strictEqual(store.addItem(s, { section: 'today', text: '   ' }, '2026-12-14'), null);
  assert.strictEqual(s.items.length, 0);
  const long = 'A'.repeat(300);
  const item = store.addItem(s, { section: 'today', text: long }, '2026-12-14');
  assert.strictEqual(item.text.length, 200);
  assert.strictEqual(item.createdDate, '2026-12-14');
  assert.strictEqual(item.doneDate, null);
  assert.strictEqual(item.carriedDays, 0);
});

test('addItem 对非法 section 回退到 today', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'nope', text: '写周报' }, '2026-12-14');
  assert.strictEqual(item.section, 'today');
});

test('toggleItem 设置与清除完成时间', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: '写周报' }, '2026-12-14');
  store.toggleItem(s, item.id, new Date(2026, 11, 14, 9, 5));
  assert.strictEqual(s.items[0].doneDate, '2026-12-14 09:05');
  store.toggleItem(s, item.id);
  assert.strictEqual(s.items[0].doneDate, null);
});

test('deleteItem 返回被删条目与位置，restoreItem 原位还原', () => {
  const s = store.createInitialState();
  const a = store.addItem(s, { section: 'today', text: 'A' }, '2026-12-14');
  store.addItem(s, { section: 'today', text: 'B' }, '2026-12-14');
  store.addItem(s, { section: 'today', text: 'C' }, '2026-12-14');
  const removed = store.deleteItem(s, a.id);
  assert.strictEqual(removed.index, 0);
  assert.strictEqual(s.items.length, 2);
  store.restoreItem(s, removed);
  assert.strictEqual(s.items.length, 3);
  assert.strictEqual(s.items[0].id, a.id);
});

test('deleteItem 对不存在 id 返回 null', () => {
  const s = store.createInitialState();
  assert.strictEqual(store.deleteItem(s, 'not-exist'), null);
});

test('moveItem 与 nextSection 循环', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: 'A' }, '2026-12-14');
  assert.strictEqual(store.nextSection('today'), 'tomorrow');
  assert.strictEqual(store.nextSection('tomorrow'), 'upcoming');
  assert.strictEqual(store.nextSection('upcoming'), 'today');
  store.moveItem(s, item.id, 'upcoming');
  assert.strictEqual(s.items[0].section, 'upcoming');
});

test('getHistory 按时间范围倒序返回', () => {
  const s = store.createInitialState();
  s.archive = [
    { date: '2026-12-14', completed: [], carriedCount: 0, totalCount: 0 },
    { date: '2026-12-12', completed: [], carriedCount: 0, totalCount: 0 },
    { date: '2026-12-01', completed: [], carriedCount: 0, totalCount: 0 }
  ];
  const week = store.getHistory(s, 7, '2026-12-14');
  assert.deepStrictEqual(week.map((e) => e.date), ['2026-12-14', '2026-12-12']);
  const month = store.getHistory(s, 30, '2026-12-14');
  assert.strictEqual(month.length, 3);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test test/`
Expected: FAIL，`store.addItem is not a function`。

- [ ] **Step 3: 实现条目操作**

在 `src/store.js` 的 `rollover` 之后插入：

```js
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
    carriedDays: 0
  };
  state.items.push(item);
  return item;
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
```

在 `module.exports` 中补充：

```js
  addItem,
  toggleItem,
  deleteItem,
  restoreItem,
  nextSection,
  moveItem,
  getHistory
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test test/`
Expected: PASS，22 个测试全绿。

- [ ] **Step 5: 提交**

```powershell
git add src/store.js test/store.test.js
git commit -m "feat: 条目增删改与历史查询"
```

---

## Task 5: 图标生成与主窗口

**Files:**
- Create: `scripts/make-icon.js`
- Create: `src/main.js`
- Create: `src/preload.js`
- Create: `src/renderer/index.html`
- Create: `src/renderer/styles.css`
- Create: `src/renderer/app.js`（本任务先只做只读渲染）

- [ ] **Step 1: 创建图标生成脚本**

`scripts/make-icon.js`：

```js
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function render(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const inset = Math.round(size * 0.09);
  const barX1 = Math.round(size * 0.2);
  const barX2 = Math.round(size * 0.3);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const o = row + 1 + x * 4;
      const inside = x >= inset && x < size - inset && y >= inset && y < size - inset;
      raw[o] = 253;
      raw[o + 1] = 246;
      raw[o + 2] = 227;
      raw[o + 3] = inside ? 255 : 0;
      if (inside && x >= barX1 && x <= barX2) {
        raw[o] = 217;
        raw[o + 1] = 119;
        raw[o + 2] = 6;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'tray.png'), render(32));
fs.writeFileSync(path.join(outDir, 'icon.png'), render(256));
console.log('图标已生成:', fs.readdirSync(outDir).join(', '));
```

- [ ] **Step 2: 生成并验证图标**

Run: `node scripts/make-icon.js`
Expected: 输出 `图标已生成: icon.png, tray.png`，两文件均非空。

- [ ] **Step 3: 创建 `src/main.js`（本任务只到窗口 + state:get）**

```js
'use strict';

const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const store = require('./store');

const DATA_DIR = path.join(app.getPath('appData'), 'work-sticky');
const DATA_FILE = path.join(DATA_DIR, 'data.json');

let win = null;
let state = null;
let startupWarning = null;
let isQuitting = false;
let saveTimer = null;

function snapshot() {
  const warning = startupWarning;
  startupWarning = null;
  return { items: state.items, settings: state.settings, warning };
}

function persistNow() {
  clearTimeout(saveTimer);
  store.saveState(DATA_FILE, state);
}

function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      store.saveState(DATA_FILE, state);
    } catch (err) {
      win?.webContents.send('save:failed', err.message);
    }
  }, 150);
}

function visibleBounds() {
  const fallback = () => {
    const wa = screen.getPrimaryDisplay().workArea;
    return { width: 300, height: 400, x: wa.x + wa.width - 332, y: wa.y + 32 };
  };
  const saved = state.settings.bounds;
  if (!saved || typeof saved !== 'object') return fallback();
  const b = {
    width: saved.width || 300,
    height: saved.height || 400,
    x: saved.x,
    y: saved.y
  };
  if (typeof b.x !== 'number' || typeof b.y !== 'number') return fallback();
  const visible = screen.getAllDisplays().some((d) => {
    const w = d.workArea;
    return b.x < w.x + w.width && b.x + b.width > w.x && b.y < w.y + w.height && b.y + b.height > w.y;
  });
  return visible ? b : fallback();
}

function createWindow() {
  win = new BrowserWindow({
    ...visibleBounds(),
    minWidth: 240,
    minHeight: 280,
    frame: false,
    transparent: true,
    resizable: true,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.setAlwaysOnTop(true, 'floating');
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  const remember = () => {
    state.settings.bounds = win.getBounds();
    persist();
  };
  win.on('moved', remember);
  win.on('resized', remember);
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });
}

function registerIpc() {
  ipcMain.handle('state:get', () => snapshot());
  ipcMain.handle('win:hide', () => {
    win?.hide();
  });
}

function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const loaded = store.loadState(DATA_FILE);
  state = loaded.state;
  startupWarning = loaded.warning;
  store.rollover(state, store.todayStr());
  store.saveState(DATA_FILE, state);
  registerIpc();
  createWindow();
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.show();
      win.focus();
    }
  });
  app.on('window-all-closed', () => {
    /* 常驻托盘，不退出 */
  });
  app.whenReady().then(init);
}
```

- [ ] **Step 4: 创建 `src/preload.js`**

```js
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sticky', {
  getState: () => ipcRenderer.invoke('state:get'),
  hide: () => ipcRenderer.invoke('win:hide'),
  onStateChanged: (cb) => ipcRenderer.on('state:changed', () => cb()),
  onSaveFailed: (cb) => ipcRenderer.on('save:failed', (_e, msg) => cb(msg)),
  onOpacityChanged: (cb) => ipcRenderer.on('settings:opacity', (_e, value) => cb(value))
});
```

- [ ] **Step 5: 创建 `src/renderer/index.html`**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'" />
  <title>工作便利贴</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="note">
    <header class="titlebar">
      <span class="app-name">工作贴</span>
      <span class="today-label" id="todayLabel"></span>
      <div class="title-actions">
        <button class="icon-btn" id="btnHistory" title="历史回顾">☰</button>
        <button class="icon-btn" id="btnLock" title="锁定（鼠标穿透）">◇</button>
        <button class="icon-btn" id="btnClose" title="隐藏到托盘">×</button>
      </div>
    </header>
    <div class="banner hidden" id="banner"></div>
    <main id="sections"></main>
    <footer class="status-bar" id="statusBar"></footer>
    <section class="history hidden" id="historyPanel"></section>
    <div class="ctx-menu hidden" id="ctxMenu"></div>
  </div>
  <script src="app.js"></script>
</body>
</html>
```

- [ ] **Step 6: 创建 `src/renderer/styles.css`**

```css
:root {
  --paper-alpha: 0.87;
  --ink: #3f3a35;
  --muted: #a8a29e;
  --line: rgba(120, 113, 108, 0.18);
  --today: #d97706;
  --today-ink: #b45309;
  --tomorrow: #0891b2;
  --tomorrow-ink: #0e7490;
  --upcoming: #7c3aed;
  --upcoming-ink: #6d28d9;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  height: 100%;
  background: transparent;
  overflow: hidden;
  font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif;
  font-size: 13px;
  color: var(--ink);
  user-select: none;
}

.note {
  position: relative;
  height: 100vh;
  padding: 10px 12px 8px;
  border-radius: 13px;
  background: rgba(253, 246, 227, var(--paper-alpha));
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(255, 255, 255, 0.35);
  display: flex;
  flex-direction: column;
}

.note::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background-image: radial-gradient(rgba(120, 90, 40, 0.05) 1px, transparent 1px);
  background-size: 3px 3px;
}

.titlebar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  -webkit-app-region: drag;
}

.app-name { font-weight: 650; font-size: 12px; }
.today-label { font-size: 10px; color: var(--muted); }
.title-actions { margin-left: auto; display: flex; gap: 4px; -webkit-app-region: no-drag; }

.icon-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.05);
  color: #78716c;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
}
.icon-btn:hover { background: rgba(0, 0, 0, 0.12); color: #44403c; }

main { flex: 1; overflow-y: auto; overflow-x: hidden; }
main::-webkit-scrollbar { width: 4px; }
main::-webkit-scrollbar-thumb { background: rgba(120, 113, 108, 0.25); border-radius: 2px; }

.section { margin-bottom: 10px; }

.section-head { display: flex; align-items: center; gap: 5px; margin-bottom: 5px; }
.section-bar { width: 3px; height: 11px; border-radius: 2px; }
.section-title { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; }
.section-badge {
  margin-left: auto;
  font-size: 9px;
  padding: 1px 5px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.05);
  color: var(--muted);
}

.section[data-section="today"] .section-bar { background: var(--today); }
.section[data-section="today"] .section-title { color: var(--today-ink); }
.section[data-section="tomorrow"] .section-bar { background: var(--tomorrow); }
.section[data-section="tomorrow"] .section-title { color: var(--tomorrow-ink); }
.section[data-section="upcoming"] .section-bar { background: var(--upcoming); }
.section[data-section="upcoming"] .section-title { color: var(--upcoming-ink); }

.item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 4px;
  border-radius: 5px;
}
.item:hover { background: rgba(0, 0, 0, 0.035); }

.check {
  width: 12px;
  height: 12px;
  flex: 0 0 auto;
  border-radius: 50%;
  border: 1.4px solid rgba(120, 113, 108, 0.55);
  background: transparent;
  padding: 0;
  cursor: pointer;
}
.item[data-section="today"] .check { border-color: #c99a5b; }
.item[data-section="tomorrow"] .check { border-color: #7fb6bd; }
.item[data-section="upcoming"] .check { border-color: #b3a3d6; }

.item-text { flex: 1; line-height: 1.45; word-break: break-word; }

.carried-tag { font-size: 9px; color: var(--today-ink); flex: 0 0 auto; }

.item-actions { display: flex; gap: 2px; opacity: 0; }
.item:hover .item-actions { opacity: 1; }
.item-actions button {
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: #a8a29e;
  font-size: 11px;
  cursor: pointer;
}
.item-actions button:hover { background: rgba(0, 0, 0, 0.1); color: #57534e; }

.item.done .item-text { text-decoration: line-through; opacity: 0.45; }
.item.done .check { background: #a8a29e; border-color: #a8a29e; color: #fff; font-size: 8px; }
.item.done .item-actions { display: none; }

.add-row {
  margin: 2px 4px 0;
  padding-top: 4px;
  border-top: 1px dashed rgba(120, 113, 108, 0.35);
  font-size: 11px;
  color: var(--muted);
  cursor: text;
}
.add-row:hover { color: #78716c; }

.add-input {
  width: 100%;
  border: 0;
  background: rgba(255, 255, 255, 0.5);
  border-radius: 4px;
  padding: 3px 5px;
  font: inherit;
  font-size: 12px;
  color: var(--ink);
  outline: 1px solid rgba(180, 83, 9, 0.35);
  user-select: text;
}

.status-bar { padding-top: 6px; font-size: 9px; color: var(--muted); }

.banner {
  margin-bottom: 8px;
  padding: 5px 7px;
  border-radius: 6px;
  background: rgba(220, 38, 38, 0.1);
  color: #b91c1c;
  font-size: 10px;
  line-height: 1.5;
}

.history {
  position: absolute;
  inset: 8px;
  border-radius: 11px;
  background: rgba(253, 246, 227, 0.97);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ctx-menu {
  position: fixed;
  z-index: 20;
  min-width: 108px;
  padding: 4px;
  border-radius: 7px;
  background: rgba(255, 253, 245, 0.99);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}
.ctx-menu button {
  display: block;
  width: 100%;
  padding: 4px 8px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  text-align: left;
  font: inherit;
  font-size: 11px;
  color: var(--ink);
  cursor: pointer;
}
.ctx-menu button:hover { background: rgba(0, 0, 0, 0.06); }
.ctx-menu .danger { color: #b91c1c; }

.hidden { display: none !important; }
```

- [ ] **Step 7: 创建最小 `src/renderer/app.js`（只读渲染）**

```js
'use strict';

const SECTIONS = [
  { key: 'today', title: '今日工作', addLabel: '+ 添加今日事项' },
  { key: 'tomorrow', title: '明日工作', addLabel: '+ 添加明日事项' },
  { key: 'upcoming', title: '近期工作', addLabel: '+ 添加近期事项' }
];

const el = {
  todayLabel: document.getElementById('todayLabel'),
  sections: document.getElementById('sections'),
  statusBar: document.getElementById('statusBar'),
  banner: document.getElementById('banner')
};

let view = { items: [], settings: {}, warning: null };

function weekLabel(d = new Date()) {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}/${d.getDate()} ${names[d.getDay()]}`;
}

function sortSection(list) {
  const undone = list.filter((i) => !i.doneDate);
  const done = list.filter((i) => i.doneDate).sort((a, b) => (a.doneDate < b.doneDate ? -1 : 1));
  return [...undone, ...done];
}

function renderItem(item) {
  const row = document.createElement('div');
  row.className = 'item' + (item.doneDate ? ' done' : '');
  row.dataset.section = item.section;
  row.dataset.id = item.id;

  const check = document.createElement('button');
  check.className = 'check';
  check.textContent = item.doneDate ? '✓' : '';

  const text = document.createElement('span');
  text.className = 'item-text';
  text.textContent = item.text;

  row.append(check, text);

  if (item.carriedDays > 0 && !item.doneDate) {
    const tag = document.createElement('span');
    tag.className = 'carried-tag';
    tag.textContent = `推迟 ${item.carriedDays} 天`;
    row.append(tag);
  }
  return row;
}

function renderSection(def) {
  const list = sortSection(view.items.filter((i) => i.section === def.key));
  const section = document.createElement('div');
  section.className = 'section';
  section.dataset.section = def.key;

  const head = document.createElement('div');
  head.className = 'section-head';
  const bar = document.createElement('span');
  bar.className = 'section-bar';
  const title = document.createElement('span');
  title.className = 'section-title';
  title.textContent = def.title;
  head.append(bar, title);

  const carried = list.filter((i) => !i.doneDate && i.carriedDays > 0).length;
  const doneCount = list.filter((i) => i.doneDate).length;
  if (list.length > 0) {
    const badge = document.createElement('span');
    badge.className = 'section-badge';
    badge.textContent = carried > 0 ? `${carried} 项推迟` : `${doneCount}/${list.length}`;
    head.append(badge);
  }
  section.append(head);

  for (const item of list) section.append(renderItem(item));

  const add = document.createElement('div');
  add.className = 'add-row';
  add.dataset.section = def.key;
  add.textContent = def.addLabel;
  section.append(add);

  return section;
}

function render() {
  el.todayLabel.textContent = weekLabel();
  el.sections.replaceChildren(...SECTIONS.map(renderSection));

  const todayList = view.items.filter((i) => i.section === 'today');
  const todayDone = todayList.filter((i) => i.doneDate).length;
  el.statusBar.textContent = todayList.length === 0
    ? '今天还没有事项'
    : todayDone === todayList.length
      ? '今日全部完成'
      : `今日 ${todayDone}/${todayList.length} 完成`;

  if (view.warning) {
    el.banner.textContent = view.warning;
    el.banner.classList.remove('hidden');
    view.warning = null;
  }
  document.documentElement.style.setProperty('--paper-alpha', String(view.settings.opacity ?? 0.87));
}

async function boot() {
  view = await window.sticky.getState();
  render();
}

document.getElementById('btnClose').addEventListener('click', () => window.sticky.hide());

boot();
```

- [ ] **Step 8: 运行应用验证窗口形态**

Run: `npm start`
Expected: 桌面右侧出现无边框半透明暖色贴纸，三段列表为空并显示「+ 添加…」行与「今天还没有事项」；任务栏无图标。

**风险与回退（重要）**：Electron 官方文档指出透明窗口在部分平台不支持拖边缘缩放，`resizable: true` 甚至可能导致透明失效。本步务必实测拖动右下角边缘能否改变尺寸：

- 若能缩放：保持 `resizable: true`，继续下一步。
- 若不能缩放或出现黑底：改为 `resizable: false`，并在托盘菜单「透明度」上方加一个「尺寸」子菜单（小 260×320 / 中 300×400 / 大 360×480），点击时调用 `win.setBounds()` 并写入 `state.settings.bounds`，替代自由拖拽缩放。

- [ ] **Step 9: 提交**

```powershell
git add scripts/make-icon.js src/main.js src/preload.js src/renderer assets
git commit -m "feat: 透明置顶主窗口与只读三段列表"
```

---

## Task 6: 托盘、锁定穿透、开机自启

**Files:**
- Modify: `src/main.js`

- [ ] **Step 1: 扩展 `src/main.js` 的引入与全局变量**

把文件顶部的 `require('electron')` 一行改为：

```js
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
```

在 `let state = null;` 之后追加：

```js
let tray = null;
```

新增常量：

```js
const TRAY_ICON = path.join(__dirname, '..', 'assets', 'tray.png');
const OPACITY_OPTIONS = [0.6, 0.75, 0.87, 0.95];
```

- [ ] **Step 2: 增加托盘、穿透、自启、透明度函数**

在 `createWindow` 之前插入：

```js
function applyClickThrough(enabled) {
  if (!win) return;
  win.setIgnoreMouseEvents(enabled, { forward: true });
  state.settings.clickThrough = enabled;
  persist();
  refreshTrayMenu();
}

function setOpacity(value) {
  state.settings.opacity = value;
  persist();
  win?.webContents.send('settings:opacity', value);
  refreshTrayMenu();
}

function isAutoLaunch() {
  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch (_) {
    return false;
  }
}

function setAutoLaunch(enabled) {
  app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath });
}

function toggleVisible() {
  if (!win) return;
  if (win.isVisible()) win.hide();
  else win.show();
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: win?.isVisible() ? '隐藏贴纸' : '显示贴纸', click: toggleVisible },
    {
      label: state.settings.clickThrough ? '解除锁定' : '锁定（鼠标穿透）',
      click: () => applyClickThrough(!state.settings.clickThrough)
    },
    { type: 'separator' },
    { label: '开机自启', type: 'checkbox', checked: isAutoLaunch(), click: (mi) => setAutoLaunch(mi.checked) },
    {
      label: '透明度',
      submenu: OPACITY_OPTIONS.map((v) => ({
        label: `${Math.round(v * 100)}%`,
        type: 'radio',
        checked: Math.abs(state.settings.opacity - v) < 0.001,
        click: () => setOpacity(v)
      }))
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
}

function refreshTrayMenu() {
  tray?.setContextMenu(buildTrayMenu());
}

function createTray() {
  let icon = nativeImage.createFromPath(TRAY_ICON);
  if (!icon.isEmpty()) icon = icon.resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip('工作便利贴');
  tray.setContextMenu(buildTrayMenu());
  tray.on('double-click', () => {
    if (state.settings.clickThrough) applyClickThrough(false);
    else toggleVisible();
  });
}
```

- [ ] **Step 3: 窗口显示后应用穿透状态**

把 `createWindow` 里的这一行：

```js
  win.once('ready-to-show', () => win.show());
```

替换为：

```js
  win.once('ready-to-show', () => {
    win.show();
    applyClickThrough(!!state.settings.clickThrough);
  });
```

- [ ] **Step 4: 注册新的 IPC 通道**

把 `registerIpc` 改为：

```js
function registerIpc() {
  ipcMain.handle('state:get', () => snapshot());
  ipcMain.handle('win:hide', () => {
    win?.hide();
  });
  ipcMain.handle('win:clickThrough', (_e, { enabled }) => {
    applyClickThrough(enabled);
    return snapshot();
  });
  ipcMain.handle('win:opacity', (_e, { value }) => {
    setOpacity(value);
    return snapshot();
  });
}
```

- [ ] **Step 5: 在 init 中创建托盘**

把 `init` 里的 `createWindow();` 之后补一行：

```js
  createTray();
```

- [ ] **Step 6: 手动验证**

Run: `npm start`

Expected:
1. 右下角托盘出现便利贴图标，右键菜单含「显示/隐藏贴纸、锁定（鼠标穿透）、开机自启、透明度、退出」。
2. 点标题栏 ◇ 后窗口不再响应点击（能透过它点到下面窗口），托盘菜单文案变为「解除锁定」，点它恢复。
3. 点 × 后贴纸消失、托盘图标仍在；托盘「显示贴纸」可再唤出。
4. 托盘点「退出」应用真正退出，托盘图标消失。

- [ ] **Step 7: 提交**

```powershell
git add src/main.js
git commit -m "feat: 托盘菜单、鼠标穿透与开机自启"
```

---

## Task 7: 录入交互与走后端持久化

**Files:**
- Modify: `src/main.js`
- Modify: `src/preload.js`
- Modify: `src/renderer/app.js`

- [ ] **Step 1: 主进程补齐条目 IPC**

在 `registerIpc` 内追加：

```js
  ipcMain.handle('item:add', (_e, { section, text }) => {
    store.addItem(state, { section, text });
    persistNow();
    return snapshot();
  });
  ipcMain.handle('item:toggle', (_e, { id }) => {
    store.toggleItem(state, id);
    persistNow();
    return snapshot();
  });
```

- [ ] **Step 2: preload 暴露新 API**

把 `contextBridge.exposeInMainWorld` 的对象改为（内容替换整个对象字面量）：

```js
contextBridge.exposeInMainWorld('sticky', {
  getState: () => ipcRenderer.invoke('state:get'),
  addItem: (payload) => ipcRenderer.invoke('item:add', payload),
  toggleItem: (payload) => ipcRenderer.invoke('item:toggle', payload),
  hide: () => ipcRenderer.invoke('win:hide'),
  onStateChanged: (cb) => ipcRenderer.on('state:changed', () => cb()),
  onSaveFailed: (cb) => ipcRenderer.on('save:failed', (_e, msg) => cb(msg)),
  onOpacityChanged: (cb) => ipcRenderer.on('settings:opacity', (_e, value) => cb(value))
});
```

- [ ] **Step 3: 渲染层实现添加与勾选**

在 `src/renderer/app.js` 中，`let view = ...` 之后追加：

```js
let activeAddSection = null;
```

把 `renderItem` 中的 `row.append(check, text);` 替换为：

```js
  check.addEventListener('click', async () => {
    view = await window.sticky.toggleItem({ id: item.id });
    render();
  });

  row.append(check, text);
```

把 `renderSection` 中创建 `add` 的那段（从 `const add = document.createElement('div');` 到 `section.append(add);`）替换为：

```js
  if (activeAddSection === def.key) {
    const input = document.createElement('input');
    input.className = 'add-input';
    input.placeholder = '输入事项，回车保存';
    input.maxLength = 200;
    input.addEventListener('keydown', async (ev) => {
      if (ev.key === 'Escape') {
        activeAddSection = null;
        render();
      } else if (ev.key === 'Enter') {
        const text = input.value.trim();
        if (!text) {
          activeAddSection = null;
          render();
          return;
        }
        view = await window.sticky.addItem({ section: def.key, text });
        render();
      }
    });
    input.addEventListener('blur', () => {
      if (activeAddSection !== def.key) return;
      activeAddSection = null;
      render();
    });
    const holder = document.createElement('div');
    holder.className = 'add-row';
    holder.append(input);
    section.append(holder);
    setTimeout(() => input.focus(), 0);
  } else {
    const add = document.createElement('div');
    add.className = 'add-row';
    add.dataset.section = def.key;
    add.textContent = def.addLabel;
    add.addEventListener('click', () => {
      activeAddSection = def.key;
      render();
    });
    section.append(add);
  }
```

注意：为避免 `blur` 在回车提交后再次触发 `render` 造成重复，回车分支里 `render()` 之后 `activeAddSection` 仍保持当前段落，输入框会被重新创建并聚焦，可连续录入。

- [ ] **Step 4: 挂接跨天推送与保存失败提示**

在 `boot` 之前追加：

```js
window.sticky.onStateChanged(async () => {
  view = await window.sticky.getState();
  render();
});

window.sticky.onSaveFailed((msg) => {
  el.banner.textContent = `保存失败：${msg}`;
  el.banner.classList.remove('hidden');
});

window.sticky.onOpacityChanged((value) => {
  view.settings.opacity = value;
  document.documentElement.style.setProperty('--paper-alpha', String(value));
});
```

- [ ] **Step 5: 手动验证**

Run: `npm start`

Expected:
1. 点「+ 添加今日事项」出现输入框并聚焦，输入文字回车后条目出现在今日段末尾，输入框保持可用可连续录入。
2. 输入中文后按 Esc，输入框消失且不产生条目。
3. 点条目左侧圆圈，文字划线变淡并沉到该段底部，标题右侧计数变化，底部状态行「今日 1/2 完成」。
4. 再点一次取消完成。
5. 关掉应用重开，条目仍在（已落盘到 `%APPDATA%/work-sticky/data.json`）。

- [ ] **Step 6: 提交**

```powershell
git add src/main.js src/preload.js src/renderer/app.js
git commit -m "feat: 事项录入与完成勾选"
```

---

## Task 8: 移段、删除与撤销、右键菜单

**Files:**
- Modify: `src/main.js`
- Modify: `src/preload.js`
- Modify: `src/renderer/app.js`
- Modify: `src/renderer/styles.css`

- [ ] **Step 1: 主进程增加删除、恢复、移动 IPC**

在 `let tray = null;` 之后追加：

```js
let lastDeleted = null;
```

在 `registerIpc` 内追加：

```js
  ipcMain.handle('item:delete', (_e, { id }) => {
    lastDeleted = store.deleteItem(state, id);
    persistNow();
    return snapshot();
  });
  ipcMain.handle('item:restore', () => {
    if (lastDeleted) {
      store.restoreItem(state, lastDeleted);
      lastDeleted = null;
      persistNow();
    }
    return snapshot();
  });
  ipcMain.handle('item:move', (_e, { id, section }) => {
    store.moveItem(state, id, section);
    persistNow();
    return snapshot();
  });
```

- [ ] **Step 2: preload 增加三个方法**

在 `toggleItem` 之后插入：

```js
  deleteItem: (payload) => ipcRenderer.invoke('item:delete', payload),
  restoreItem: () => ipcRenderer.invoke('item:restore'),
  moveItem: (payload) => ipcRenderer.invoke('item:move', payload),
```

- [ ] **Step 3: 渲染层加悬停操作按钮与右键菜单**

在 `app.js` 顶部 `const el = {...}` 之后追加：

```js
const ctxMenu = document.getElementById('ctxMenu');
const SECTION_NAMES = { today: '今日', tomorrow: '明日', upcoming: '近期' };
let lastDeleteAt = 0;
```

在 `renderItem` 的 `row.append(check, text)` 之后、`if (item.carriedDays > 0 ...)` 之前插入：

```js
  const actions = document.createElement('span');
  actions.className = 'item-actions';

  const moveBtn = document.createElement('button');
  moveBtn.textContent = '⇢';
  moveBtn.title = '移到下一段';
  moveBtn.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    const sections = ['today', 'tomorrow', 'upcoming'];
    const next = sections[(sections.indexOf(item.section) + 1) % sections.length];
    view = await window.sticky.moveItem({ id: item.id, section: next });
    render();
  });

  const delBtn = document.createElement('button');
  delBtn.textContent = '×';
  delBtn.title = '删除';
  delBtn.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    view = await window.sticky.deleteItem({ id: item.id });
    lastDeleteAt = Date.now();
    render();
  });

  actions.append(moveBtn, delBtn);
  row.append(actions);

  row.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    openCtxMenu(ev.clientX, ev.clientY, item);
  });
```

在 `render` 函数之前插入：

```js
function openCtxMenu(x, y, item) {
  ctxMenu.replaceChildren();
  for (const key of ['today', 'tomorrow', 'upcoming']) {
    if (key === item.section) continue;
    const b = document.createElement('button');
    b.textContent = `移到${SECTION_NAMES[key]}`;
    b.addEventListener('click', async () => {
      hideCtxMenu();
      view = await window.sticky.moveItem({ id: item.id, section: key });
      render();
    });
    ctxMenu.append(b);
  }
  const del = document.createElement('button');
  del.className = 'danger';
  del.textContent = '删除';
  del.addEventListener('click', async () => {
    hideCtxMenu();
    view = await window.sticky.deleteItem({ id: item.id });
    lastDeleteAt = Date.now();
    render();
  });
  ctxMenu.append(del);

  ctxMenu.style.left = `${Math.min(x, window.innerWidth - 120)}px`;
  ctxMenu.style.top = `${Math.min(y, window.innerHeight - 100)}px`;
  ctxMenu.classList.remove('hidden');
}

function hideCtxMenu() {
  ctxMenu.classList.add('hidden');
}

document.addEventListener('click', () => hideCtxMenu());
document.addEventListener('contextmenu', (ev) => {
  if (!ev.target.closest('.item')) hideCtxMenu();
});

document.addEventListener('keydown', async (ev) => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && Date.now() - lastDeleteAt < 10000) {
    lastDeleteAt = 0;
    view = await window.sticky.restoreItem();
    render();
  }
});
```

- [ ] **Step 4: 手动验证**

Run: `npm start`

Expected:
1. 悬停条目右侧出现「⇢」「×」两个小按钮。
2. 点「⇢」条目从今日移到明日，再点移到近期，再点回到今日。
3. 点「×」条目消失；10 秒内按 Ctrl+Z 条目回到原位置。
4. 右键条目弹出菜单，含另外两段与「删除」，点空白处菜单消失。

- [ ] **Step 5: 提交**

```powershell
git add src/main.js src/preload.js src/renderer/app.js src/renderer/styles.css
git commit -m "feat: 移段、删除与 Ctrl+Z 撤销"
```

---

## Task 9: 历史回顾面板

**Files:**
- Modify: `src/main.js`
- Modify: `src/preload.js`
- Modify: `src/renderer/app.js`
- Modify: `src/renderer/styles.css`

- [ ] **Step 1: 主进程增加历史查询 IPC**

在 `registerIpc` 内追加：

```js
  ipcMain.handle('history:get', (_e, { days }) => ({ entries: store.getHistory(state, days) }));
```

- [ ] **Step 2: preload 暴露 `getHistory`**

在 `moveItem` 之后插入：

```js
  getHistory: (payload) => ipcRenderer.invoke('history:get', payload),
```

- [ ] **Step 3: 渲染层实现历史面板**

在 `app.js` 顶部 `const ctxMenu = ...` 之后追加：

```js
const historyPanel = document.getElementById('historyPanel');
let historyDays = 7;
```

在 `render` 函数之前插入：

```js
function renderHistory(entries) {
  historyPanel.replaceChildren();

  const head = document.createElement('div');
  head.className = 'history-head';
  const title = document.createElement('span');
  title.className = 'history-title';
  title.textContent = '历史回顾';
  const switcher = document.createElement('span');
  switcher.className = 'history-switch';
  for (const days of [7, 30]) {
    const b = document.createElement('button');
    b.textContent = `${days} 天`;
    b.className = days === historyDays ? 'active' : '';
    b.addEventListener('click', () => {
      historyDays = days;
      loadHistory();
    });
    switcher.append(b);
  }
  head.append(title, switcher);

  const chart = document.createElement('div');
  chart.className = 'history-chart';
  const max = Math.max(1, ...entries.map((e) => e.completed.length));
  for (const e of [...entries].reverse()) {
    const col = document.createElement('div');
    col.className = 'chart-col';
    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    bar.style.height = `${Math.round((e.completed.length / max) * 100)}%`;
    bar.title = `${e.date} 完成 ${e.completed.length}`;
    col.append(bar);
    chart.append(col);
  }

  const list = document.createElement('div');
  list.className = 'history-list';
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = '这段时间还没有历史记录';
    list.append(empty);
  }
  for (const e of entries) {
    const block = document.createElement('div');
    block.className = 'history-day';
    const meta = document.createElement('div');
    meta.className = 'history-day-head';
    const day = document.createElement('span');
    day.textContent = e.date;
    const counts = document.createElement('span');
    counts.textContent = `完成 ${e.completed.length} · 结转 ${e.carriedCount} · 共 ${e.totalCount}`;
    meta.append(day, counts);
    block.append(meta);
    for (const c of e.completed) {
      const line = document.createElement('div');
      line.className = 'history-line';
      line.textContent = `✓ ${c.text}`;
      block.append(line);
    }
    if (e.carriedCount > 0) {
      const line = document.createElement('div');
      line.className = 'history-line carried';
      line.textContent = `↻ ${e.carriedCount} 项结转到下一天`;
      block.append(line);
    }
    list.append(block);
  }

  historyPanel.append(head, chart, list);
}

async function loadHistory() {
  const { entries } = await window.sticky.getHistory({ days: historyDays });
  renderHistory(entries);
}
```

在 `boot` 中 `render();` 之后追加事件绑定，先改 `boot`：

```js
async function boot() {
  view = await window.sticky.getState();
  render();

  document.getElementById('btnHistory').addEventListener('click', () => {
    const hidden = historyPanel.classList.contains('hidden');
    if (hidden) {
      historyPanel.classList.remove('hidden');
      loadHistory();
    } else {
      historyPanel.classList.add('hidden');
    }
  });
}
```

- [ ] **Step 4: 补齐历史面板样式**

在 `styles.css` 的 `.hidden` 规则之前追加：

```css
.history-head { display: flex; align-items: center; }
.history-title { font-weight: 650; font-size: 12px; }
.history-switch { margin-left: auto; display: flex; gap: 4px; }
.history-switch button {
  padding: 2px 7px;
  border: 0;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.05);
  color: #78716c;
  font-size: 9px;
  cursor: pointer;
}
.history-switch button.active { background: var(--today-ink); color: #fff; }

.history-chart {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 56px;
  padding: 0 2px;
}
.chart-col { flex: 1; height: 100%; display: flex; align-items: flex-end; }
.chart-bar { width: 100%; min-height: 1px; border-radius: 3px 3px 0 0; background: rgba(180, 83, 9, 0.45); }

.history-list { flex: 1; overflow-y: auto; font-size: 10px; }
.history-list::-webkit-scrollbar { width: 4px; }
.history-list::-webkit-scrollbar-thumb { background: rgba(120, 113, 108, 0.25); border-radius: 2px; }
.history-day { padding: 6px 0; border-top: 1px solid var(--line); }
.history-day-head { display: flex; margin-bottom: 3px; color: #78716c; font-weight: 700; }
.history-day-head span:last-child { margin-left: auto; font-weight: 400; color: var(--muted); }
.history-line { line-height: 1.7; color: #57534e; }
.history-line.carried { color: var(--today-ink); }
.history-empty { padding: 12px 0; color: var(--muted); text-align: center; }
```

- [ ] **Step 5: 手动验证**

Run: `npm start`

Expected:
1. 点顶栏 ☰ 打开历史面板，覆盖在贴纸上，含柱状图与日期列表，空数据时显示「这段时间还没有历史记录」。
2. 点「30 天」切换后表格与柱状图刷新，选中按钮高亮。
3. 再点 ☰ 面板关闭。

- [ ] **Step 6: 提交**

```powershell
git add src/main.js src/preload.js src/renderer/app.js src/renderer/styles.css
git commit -m "feat: 历史回顾面板（7/30 天）"
```

---

## Task 10: 打包与验收

**Files:**
- Modify: `package.json`（无需改动，`build` 字段已就绪）
- Create: `docs/acceptance.md`

- [ ] **Step 1: 生成安装包与便携版**

Run: `npm run dist`
Expected: 生成 `dist/工作便利贴 Setup 0.1.0.exe` 与 `dist/工作便利贴-0.1.0-win.zip`（文件名随版本略有差异）。

- [ ] **Step 2: 安装后冒烟验证**

Run: 安装 `dist` 中的 Setup 程序并启动
Expected: 贴纸出现、托盘图标存在、数据可正常读写；卸载后 `%APPDATA%/work-sticky` 目录保留。

- [ ] **Step 3: 写人工验收清单**

`docs/acceptance.md`：

```markdown
# 人工验收清单

- [ ] 浅色与深色壁纸下文字均可读，圆角与阴影无明显方块边
- [ ] 拖动标题栏可移动，拖边缘可缩放，重启后位置尺寸一致
- [ ] 点 ◇ 锁定后能透过贴纸点击下层窗口，托盘「解除锁定」可恢复
- [ ] 点 × 后隐藏到托盘，托盘「显示贴纸」可唤出
- [ ] 开启「开机自启」后重启系统，贴纸自动出现且只有一个托盘图标
- [ ] 透明度四档切换即时生效并可记忆
- [ ] 录入：回车连续输入、Esc 取消、失焦保存、空文本不产生条目、200 字截断
- [ ] 完成：勾选后划线沉底、计数正确、可取消
- [ ] 移段：⇢ 循环切换、右键菜单指定目标段
- [ ] 删除：× 删除后 10 秒内 Ctrl+Z 可原位恢复
- [ ] 历史：7 天 / 30 天切换、柱状图与列表与数据一致
- [ ] 跨天：把 `data.json` 里 `lastRolloverDate` 改成昨天并重启，今日未完成项显示「推迟 1 天」，昨日完成项出现在历史里
- [ ] 损坏恢复：把 `data.json` 改成非法内容并重启，应用以空数据启动并生成 `.corrupt-` 备份
- [ ] 意外退出：拖到副屏后拔掉副屏再启动，窗口回到主屏可见区域
```

- [ ] **Step 4: 提交**

```powershell
git add docs/acceptance.md
git commit -m "docs: 打包说明与人工验收清单"
```

---

## 自检记录

**设计文档覆盖对照**

| 设计章节 | 对应任务 |
| --- | --- |
| 4.1 窗口（尺寸/无边框/置顶/不占任务栏/bounds 记忆） | Task 5 |
| 4.2 视觉（纸色、圆角、阴影、配色、字号） | Task 5、Task 9 |
| 4.3 布局（三段 + 添加行 + 状态行） | Task 5 |
| 5.1 记录 | Task 7 |
| 5.2 完成 | Task 7 |
| 5.3 移段与删除（含撤销） | Task 8 |
| 5.4 跨天可见性（推迟标记/徽标） | Task 3（计算）、Task 5（展示） |
| 5.5 历史回顾 | Task 9 |
| 5.6 锁定穿透 | Task 6 |
| 5.7 托盘菜单 | Task 6 |
| 6 数据模型 | Task 2 |
| 7 跨天结算 | Task 3 |
| 8 架构与 IPC | Task 5–9 |
| 9 错误处理 | Task 2（损坏/原子写）、Task 5（越界）、Task 6（单实例）、Task 7（保存失败提示） |
| 10 测试策略 | Task 1–4（单元测试）、Task 10（人工验收） |
| 11 打包 | Task 10 |

**命名一致性**：`store.addItem/toggleItem/deleteItem/restoreItem/moveItem/nextSection/getHistory/rollover/loadState/saveState` 在计划各任务中签名一致；IPC 通道 `state:get / item:add / item:toggle / item:delete / item:restore / item:move / history:get / win:hide / win:clickThrough / win:opacity` 与 preload 方法一一对应。

**已知取舍**：设计文档第 10 节测试项「原子写中途失败不破坏原文件」在 Task 2 中以「向不存在目录写入抛错且不留 `.tmp`」实现——因为原文件从不被直接覆盖，只有 `.tmp` 成功后才 `rename`，该性质由写路径保证。
