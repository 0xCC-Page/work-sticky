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
