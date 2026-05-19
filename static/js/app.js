import { S, loadSettings, viewStartMin } from './state.js';
import { dkey, weekMon, addDays, p2 } from './utils.js';
import { renderWeek, refreshNowLine } from './weekView.js';
import { renderMonth, setGotoCallback } from './monthView.js';
import { initModal, openAddWithTime } from './modal.js';
import { setRenderCallback } from './drag.js';
import { setNotesRefreshCallback } from './notes.js';
import { initSettings, setSettingsRefresh } from './settings.js';
import { initReminder } from './reminder.js';

// ── 主渲染函数 ────────────────────────────────────────────────────────────────

async function render() {
  updateNav();
  updateViewSwitcher();

  if (S.view === 'week') {
    await renderWeek();
    scrollToNow();
  } else {
    await renderMonth();
  }
}

// ── 标题 ──────────────────────────────────────────────────────────────────────

function updateNav() {
  const d = S.date;
  if (S.view === 'week') {
    const mon    = weekMon(d);
    const sun    = addDays(mon, 6);
    const monStr = mon.toLocaleDateString('zh-CN', { month:'long', day:'numeric' });
    const sunStr = sun.toLocaleDateString('zh-CN', { month:'long', day:'numeric' });
    document.getElementById('dateTitle').textContent =
      `${mon.getFullYear()}年 ${monStr} – ${sunStr}`;
  } else {
    document.getElementById('dateTitle').textContent =
      d.toLocaleDateString('zh-CN', { year:'numeric', month:'long' });
  }
}

function updateViewSwitcher() {
  document.querySelectorAll('.view-sw button').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === S.view);
  });
}

// ── 滚动到当前时间（最少展示到 6am = 360px） ─────────────────────────────────

function scrollToNow() {
  // 双重 RAF 确保布局完成后再设置 scrollTop
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const el = document.getElementById('gridScroll');
    if (!el) return;
    const now    = new Date();
    // 偏移后坐标：当前分钟 - 起始偏移 - 提前2小时余量
    const target = now.getHours() * 60 + now.getMinutes() - viewStartMin() - 120;
    el.scrollTop  = Math.max(0, target);
  }));
}

// ── 全天切换（展开/收起 0:00 → 起始时间） ────────────────────────────────────

function toggleShowAll() {
  S.showAll = !S.showAll;
  const btn = document.getElementById('btnShowAll');
  btn.classList.toggle('active', S.showAll);
  render().then(scrollToNow);
}

// ── 当前时间线刷新 ────────────────────────────────────────────────────────────

function refreshNow() {
  if (S.view === 'week') refreshNowLine();
}

// ── 回调注入 ──────────────────────────────────────────────────────────────────

initModal(render);
setRenderCallback(render);
setGotoCallback(() => render().then(scrollToNow));
setNotesRefreshCallback(render);
setSettingsRefresh(() => render().then(scrollToNow));
initSettings();
initReminder(render);

// ── 按钮绑定 ──────────────────────────────────────────────────────────────────

document.getElementById('btnAdd').addEventListener('click', () => {
  const now = new Date();
  const h   = now.getHours();
  const mon = weekMon(S.date);
  openAddWithTime(
    `${p2(h)}:00`,
    `${p2(Math.min(h + 1, 23))}:00`,
    dkey(S.date),
  );
});

document.getElementById('btnPrev').addEventListener('click', () => {
  if (S.view === 'week')  S.date.setDate(S.date.getDate() - 7);
  else S.date = new Date(S.date.getFullYear(), S.date.getMonth() - 1, 1);
  render();
});

document.getElementById('btnNext').addEventListener('click', () => {
  if (S.view === 'week')  S.date.setDate(S.date.getDate() + 7);
  else S.date = new Date(S.date.getFullYear(), S.date.getMonth() + 1, 1);
  render();
});

document.getElementById('btnToday').addEventListener('click', () => {
  S.date = new Date();
  render().then(scrollToNow);
});

document.getElementById('btnShowAll').addEventListener('click', toggleShowAll);

document.querySelectorAll('.view-sw button').forEach(btn => {
  btn.addEventListener('click', () => {
    S.view = btn.dataset.view;
    render();
  });
});

// ── 定时刷新 & resize ─────────────────────────────────────────────────────────

setInterval(refreshNow, 60000);
window.addEventListener('resize', render);

// ── 迁移旧 localStorage 数据 ──────────────────────────────────────────────────

async function migrateLocalStorage() {
  try {
    const raw = localStorage.getItem('clender');
    if (!raw) return;
    const data = JSON.parse(raw);
    for (const [date, evs] of Object.entries(data)) {
      if (Array.isArray(evs) && evs.length > 0) {
        await fetch(`/api/events/${date}`, {
          method:  'PUT',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify(evs.map(ev => ({ ...ev, date, completed: false }))),
        });
      }
    }
    localStorage.removeItem('clender');
  } catch (err) {
    console.warn('[Calendar] 迁移失败:', err);
  }
}

// ── 初始化 ────────────────────────────────────────────────────────────────────

migrateLocalStorage().then(() => loadSettings()).then(() => render());
