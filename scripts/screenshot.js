'use strict';

// 仅用于生成 README 截图：用示例数据渲染界面并截图，不参与应用运行。
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const store = require('../src/store');

const OUT_DIR = path.join(__dirname, '..', 'docs', 'images');

const now = new Date();
const today = store.todayStr(now);
const stamp = store.formatStamp(now);

function daysAgo(n) {
  const d = new Date(now.getTime() - n * 86400000);
  return store.todayStr(d);
}

const state = {
  version: 1,
  settings: { bounds: null, opacity: 0.94, clickThrough: false, lastRolloverDate: today },
  items: [
    {
      id: 'a1',
      text: '整理周报数据，含 Q4 汇总',
      section: 'today',
      createdDate: daysAgo(2),
      doneDate: null,
      carriedDays: 2,
      comments: [
        { id: 'k1', text: '等财务确认口径后再定稿', createdAt: `${daysAgo(1)} 16:20` },
        { id: 'k2', text: '图表用上季度同款配色', createdAt: `${today} 09:12` }
      ]
    },
    { id: 'a2', text: '评审便利贴原型', section: 'today', createdDate: today, doneDate: null, carriedDays: 0, comments: [] },
    { id: 'a3', text: '回复产品确认邮件', section: 'today', createdDate: today, doneDate: stamp, carriedDays: 0, comments: [] },
    { id: 'b1', text: '需求对齐会 10:00', section: 'tomorrow', createdDate: today, doneDate: null, carriedDays: 0, comments: [] },
    { id: 'b2', text: '验收测试用例评审', section: 'tomorrow', createdDate: today, doneDate: null, carriedDays: 0, comments: [] },
    { id: 'c1', text: '季度汇报材料初稿', section: 'upcoming', createdDate: today, doneDate: null, carriedDays: 0, comments: [] }
  ],
  archive: [
    {
      date: daysAgo(1),
      completed: [
        { text: '客户演示准备', section: 'today' },
        { text: '数据核对', section: 'today' },
        { text: '周会纪要', section: 'today' }
      ],
      carriedCount: 1,
      totalCount: 4
    },
    {
      date: daysAgo(2),
      completed: [
        { text: '接口联调', section: 'today' },
        { text: '版本发布检查', section: 'tomorrow' }
      ],
      carriedCount: 0,
      totalCount: 2
    },
    {
      date: daysAgo(3),
      completed: [
        { text: '疑难问题排查', section: 'today' },
        { text: '方案评审', section: 'today' },
        { text: '性能压测', section: 'tomorrow' },
        { text: '写测试用例', section: 'upcoming' }
      ],
      carriedCount: 2,
      totalCount: 6
    },
    { date: daysAgo(4), completed: [{ text: '需求澄清会', section: 'today' }], carriedCount: 0, totalCount: 1 },
    {
      date: daysAgo(5),
      completed: [
        { text: '原型走查', section: 'today' },
        { text: '术语表整理', section: 'upcoming' }
      ],
      carriedCount: 1,
      totalCount: 3
    },
    { date: daysAgo(6), completed: [{ text: '周计划拆解', section: 'today' }], carriedCount: 0, totalCount: 1 }
  ]
};

function snapshot() {
  return { items: state.items, settings: state.settings, warning: null };
}

function registerMockIpc() {
  ipcMain.handle('state:get', () => snapshot());
  ipcMain.handle('item:add', (_e, { section, text }) => {
    store.addItem(state, { section, text }, today);
    return snapshot();
  });
  ipcMain.handle('item:toggle', (_e, { id }) => {
    store.toggleItem(state, id, now);
    return snapshot();
  });
  ipcMain.handle('item:update', (_e, { id, text }) => {
    store.updateItemText(state, id, text);
    return snapshot();
  });
  ipcMain.handle('comment:add', (_e, { id, text }) => {
    store.addComment(state, id, text, now);
    return snapshot();
  });
  ipcMain.handle('comment:delete', (_e, { id, commentId }) => {
    store.deleteComment(state, id, commentId);
    return snapshot();
  });
  ipcMain.handle('item:delete', (_e, { id }) => {
    store.deleteItem(state, id);
    return snapshot();
  });
  ipcMain.handle('item:restore', () => snapshot());
  ipcMain.handle('item:move', (_e, { id, section }) => {
    store.moveItem(state, id, section);
    return snapshot();
  });
  ipcMain.handle('history:get', (_e, { days }) => ({ entries: store.getHistory(state, days, today) }));
  ipcMain.handle('win:hide', () => null);
  ipcMain.handle('win:clickThrough', () => snapshot());
  ipcMain.handle('win:lockHover', () => true);
  ipcMain.handle('win:opacity', () => snapshot());
}

const BACKDROP = `<style>
  html, body { background: radial-gradient(circle at 22% 12%, #2b3648, #141b26 55%, #0b1017 100%) !important; }
  body { padding: 20px; }
  .note { height: calc(100vh - 40px) !important; }
</style>`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  registerMockIpc();
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const win = new BrowserWindow({
    width: 330,
    height: 430,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'index.html'));
  await win.webContents.executeJavaScript(
    `document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(BACKDROP)})`
  );
  await wait(700);

  const mainShot = await win.capturePage();
  fs.writeFileSync(path.join(OUT_DIR, 'note.png'), mainShot.toPNG());

  await win.webContents.executeJavaScript("document.getElementById('btnHistory').click()");
  await wait(600);
  const historyShot = await win.capturePage();
  fs.writeFileSync(path.join(OUT_DIR, 'note-history.png'), historyShot.toPNG());

  await win.webContents.executeJavaScript("document.getElementById('historyPanel').classList.add('hidden')");
  await win.webContents.executeJavaScript("document.querySelector('.comment-chip').click()");
  await wait(400);
  const commentShot = await win.capturePage();
  fs.writeFileSync(path.join(OUT_DIR, 'note-comment.png'), commentShot.toPNG());
  await win.webContents.executeJavaScript("document.querySelector('.comment-chip').click()");
  await wait(200);

  await win.webContents.executeJavaScript(
    "document.querySelector('.add-input') || document.querySelectorAll('.add-row')[0].click()"
  );
  await wait(400);
  await win.webContents.executeJavaScript(
    "const i=document.querySelector('.add-input'); if(i){i.value='给新用户写一份使用说明';}"
  );
  await wait(300);
  const inputShot = await win.capturePage();
  fs.writeFileSync(path.join(OUT_DIR, 'note-input.png'), inputShot.toPNG());

  console.log('截图完成:', fs.readdirSync(OUT_DIR).join(', '));
  app.quit();
}

app.whenReady().then(main);
