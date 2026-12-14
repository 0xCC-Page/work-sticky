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

async function boot() {
  view = await window.sticky.getState();
  render();
}

document.getElementById('btnClose').addEventListener('click', () => window.sticky.hide());

boot();
