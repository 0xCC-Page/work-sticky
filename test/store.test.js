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

test('updateItemText 去空白、拒绝空值、截断超长，未知 id 返回 null', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: '旧文字' }, '2026-12-14');
  assert.strictEqual(store.updateItemText(s, item.id, '  新文字  ').text, '新文字');
  assert.strictEqual(store.updateItemText(s, item.id, '   '), null);
  assert.strictEqual(s.items[0].text, '新文字');
  assert.strictEqual(store.updateItemText(s, item.id, 'B'.repeat(300)).text.length, 200);
  assert.strictEqual(store.updateItemText(s, 'not-exist', 'x'), null);
});

test('addItem 初始带空批注数组', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: 'A' }, '2026-12-14');
  assert.deepStrictEqual(item.comments, []);
});

test('addComment 追加批注并记录时间，拒绝空值', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: 'A' }, '2026-12-14');
  const c = store.addComment(s, item.id, '  等财务确认口径  ', new Date(2026, 11, 17, 14, 3));
  assert.strictEqual(c.text, '等财务确认口径');
  assert.strictEqual(c.createdAt, '2026-12-17 14:03');
  assert.strictEqual(s.items[0].comments.length, 1);
  assert.strictEqual(store.addComment(s, item.id, '   '), null);
  assert.strictEqual(store.addComment(s, 'not-exist', 'x'), null);
});

test('deleteComment 按 id 删除并保留其余批注', () => {
  const s = store.createInitialState();
  const item = store.addItem(s, { section: 'today', text: 'A' }, '2026-12-14');
  const c1 = store.addComment(s, item.id, '批注一');
  const c2 = store.addComment(s, item.id, '批注二');
  assert.strictEqual(store.deleteComment(s, item.id, c1.id).text, '批注一');
  assert.deepStrictEqual(s.items[0].comments.map((c) => c.id), [c2.id]);
  assert.strictEqual(store.deleteComment(s, item.id, c1.id), null);
});

test('loadState 为缺 comments 的旧数据补齐空数组', () => {
  const file = path.join(tmpDir(), 'data.json');
  const legacy = store.createInitialState();
  legacy.items.push({
    id: 'legacy-1',
    text: '旧事项',
    section: 'today',
    createdDate: '2026-12-14',
    doneDate: null,
    carriedDays: 0
  });
  fs.writeFileSync(file, JSON.stringify(legacy), 'utf8');
  const { state, warning } = store.loadState(file);
  assert.strictEqual(warning, null);
  assert.deepStrictEqual(state.items[0].comments, []);
});
