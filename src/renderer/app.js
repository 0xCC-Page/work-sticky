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

const ctxMenu = document.getElementById('ctxMenu');
const historyPanel = document.getElementById('historyPanel');
let historyDays = 7;
const SECTION_NAMES = { today: '今日', tomorrow: '明日', upcoming: '近期' };
let lastDeleteAt = 0;

let view = { items: [], settings: {}, warning: null };
let activeAddSection = null;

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

  check.addEventListener('click', async () => {
    view = await window.sticky.toggleItem({ id: item.id });
    render();
  });

  row.append(check, text);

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
      if (!input.isConnected) return;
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

  return section;
}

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

let lockHoverActive = false;
document.addEventListener('mousemove', (ev) => {
  if (!view.settings.clickThrough) {
    if (lockHoverActive) {
      lockHoverActive = false;
      window.sticky.lockHover({ active: false });
    }
    return;
  }
  const r = document.getElementById('btnLock').getBoundingClientRect();
  const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
  if (inside !== lockHoverActive) {
    lockHoverActive = inside;
    window.sticky.lockHover({ active: inside });
  }
});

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
  const close = document.createElement('button');
  close.className = 'history-close';
  close.textContent = '×';
  close.title = '关闭';
  close.addEventListener('click', () => historyPanel.classList.add('hidden'));

  head.append(title, switcher, close);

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

  const lockBtn = document.getElementById('btnLock');
  const locked = !!view.settings.clickThrough;
  lockBtn.textContent = locked ? '◆' : '◇';
  lockBtn.title = locked ? '已锁定（鼠标穿透），点击解锁' : '锁定（鼠标穿透）';
}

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

window.sticky.onLockChanged((locked) => {
  view.settings.clickThrough = locked;
  render();
});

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

  document.getElementById('btnLock').addEventListener('click', async () => {
    view = await window.sticky.setClickThrough({ enabled: !view.settings.clickThrough });
    render();
  });
}

document.getElementById('btnClose').addEventListener('click', () => window.sticky.hide());

boot();
