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
