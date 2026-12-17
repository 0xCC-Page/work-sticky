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
let editingId = null;
const openComments = new Set();
let pendingFocus = null;

function weekLabel(d = new Date()) {
  const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return `${d.getMonth() + 1}/${d.getDate()} ${names[d.getDay()]}`;
}

function sortSection(list) {
  const undone = list.filter((i) => !i.doneDate);
  const done = list.filter((i) => i.doneDate).sort((a, b) => (a.doneDate < b.doneDate ? -1 : 1));
  return [...undone, ...done];
}

function renderEditInput(item) {
  const input = document.createElement('input');
  input.className = 'edit-input';
  input.value = item.text;
  input.maxLength = 200;
  let settled = false;
  const finish = async (save) => {
    if (settled) return;
    settled = true;
    editingId = null;
    const text = input.value.trim();
    if (save && text && text !== item.text) {
      view = await window.sticky.updateItem({ id: item.id, text });
    }
    render();
  };
  input.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Enter') finish(true);
    else if (ev.key === 'Escape') finish(false);
  });
  // 重新渲染会连带移除输入框，此时不重复提交
  input.addEventListener('blur', () => {
    if (input.isConnected) finish(true);
  });
  return input;
}

function renderCommentLines(item, peek) {
  const comments = Array.isArray(item.comments) ? item.comments : [];
  const box = document.createElement('div');
  box.className = peek ? 'comment-peek' : 'comment-box';

  for (const c of comments) {
    const line = document.createElement('div');
    line.className = 'comment-line';
    const time = document.createElement('span');
    time.className = 'comment-time';
    time.textContent = c.createdAt.slice(5);
    time.title = c.createdAt;
    const body = document.createElement('span');
    body.className = 'comment-text';
    body.textContent = c.text;

    const del = document.createElement('button');
    del.className = 'comment-del';
    del.textContent = '×';
    del.title = '删除批注';
    del.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      view = await window.sticky.deleteComment({ id: item.id, commentId: c.id });
      render();
    });
    line.append(time, body, del);
    box.append(line);
  }
  return box;
}

function renderComments(item) {
  const box = renderCommentLines(item, false);

  const input = document.createElement('input');
  input.className = 'comment-input';
  input.placeholder = '添加批注，回车保存';
  input.maxLength = 500;
  input.addEventListener('keydown', async (ev) => {
    ev.stopPropagation();
    if (ev.key === 'Escape') {
      openComments.delete(item.id);
      render();
    } else if (ev.key === 'Enter') {
      const text = input.value.trim();
      if (!text) {
        openComments.delete(item.id);
        render();
        return;
      }
      view = await window.sticky.addComment({ id: item.id, text });
      // 保存后收起面板，批注内容在悬停时仍可查看
      openComments.delete(item.id);
      render();
    }
  });
  box.append(input);
  return box;
}

function startEdit(id) {
  openComments.delete(id);
  editingId = id;
  pendingFocus = { kind: 'edit', id };
  render();
}

function toggleComments(id) {
  editingId = null;
  if (openComments.has(id)) {
    openComments.delete(id);
  } else {
    openComments.add(id);
    pendingFocus = { kind: 'comment', id };
  }
  render();
}

function renderItem(item) {
  const wrap = document.createElement('div');
  wrap.className = 'item-wrap';
  wrap.dataset.id = item.id;

  const row = document.createElement('div');
  row.className = 'item' + (item.doneDate ? ' done' : '');
  row.dataset.section = item.section;
  row.dataset.id = item.id;

  const check = document.createElement('button');
  check.className = 'check';
  check.textContent = item.doneDate ? '✓' : '';

  check.addEventListener('click', async () => {
    view = await window.sticky.toggleItem({ id: item.id });
    render();
  });

  row.append(check);

  const main = document.createElement('div');
  main.className = 'item-main';
  if (editingId === item.id) {
    main.append(renderEditInput(item));
  } else {
    const text = document.createElement('span');
    text.className = 'item-text';
    text.textContent = item.text;
    main.append(text);
  }
  // 推迟标签放到文字下一行，避免挤占横向空间
  if (item.carriedDays > 0 && !item.doneDate) {
    const tag = document.createElement('span');
    tag.className = 'carried-tag';
    tag.textContent = `推迟 ${item.carriedDays} 天`;
    main.append(tag);
  }
  row.append(main);

  const comments = Array.isArray(item.comments) ? item.comments : [];
  if (comments.length > 0) {
    const chip = document.createElement('span');
    chip.className = 'comment-chip comment-toggle';
    chip.textContent = `❝${comments.length}`;
    chip.title = `${comments.length} 条批注，移动鼠标查看，点击添加`;
    chip.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleComments(item.id);
    });
    row.append(chip);
  }

  const actions = document.createElement('span');
  actions.className = 'item-actions';

  const editBtn = document.createElement('button');
  editBtn.textContent = '✎';
  editBtn.title = '编辑文字';
  editBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    startEdit(item.id);
  });

  const noteBtn = document.createElement('button');
  noteBtn.textContent = '❝';
  noteBtn.title = '批注';
  noteBtn.className = 'comment-toggle';
  noteBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    toggleComments(item.id);
  });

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

  actions.append(editBtn, noteBtn, moveBtn, delBtn);
  row.append(actions);

  row.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    openCtxMenu(ev.clientX, ev.clientY, item);
  });

  wrap.append(row);

  if (openComments.has(item.id)) {
    wrap.append(renderComments(item));
  } else if (comments.length > 0) {
    // 收起状态：鼠标移到条目上才展示批注，不占常驻空间
    wrap.append(renderCommentLines(item, true));
  }
  return wrap;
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

  const edit = document.createElement('button');
  edit.textContent = '编辑文字';
  edit.addEventListener('click', () => {
    hideCtxMenu();
    startEdit(item.id);
  });

  const note = document.createElement('button');
  note.textContent = '添加批注';
  note.addEventListener('click', () => {
    hideCtxMenu();
    if (!openComments.has(item.id)) toggleComments(item.id);
    else {
      pendingFocus = { kind: 'comment', id: item.id };
      render();
    }
  });

  ctxMenu.append(edit, note);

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
  ctxMenu.style.top = `${Math.min(y, window.innerHeight - 140)}px`;
  ctxMenu.classList.remove('hidden');
}

function hideCtxMenu() {
  ctxMenu.classList.add('hidden');
}

document.addEventListener('click', (ev) => {
  hideCtxMenu();
  if (openComments.size === 0) return;
  if (ev.target.closest('.comment-box') || ev.target.closest('.comment-toggle')) return;
  openComments.clear();
  render();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && openComments.size > 0) {
    openComments.clear();
    render();
  }
});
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

function applyPendingFocus() {
  if (!pendingFocus) return;
  const { kind, id } = pendingFocus;
  pendingFocus = null;
  const wrap = document.querySelector(`.item-wrap[data-id="${id}"]`);
  const input = wrap?.querySelector(kind === 'edit' ? '.edit-input' : '.comment-input');
  if (!input) return;
  input.focus();
  if (kind === 'edit') input.select();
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

  applyPendingFocus();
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
