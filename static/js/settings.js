import { S, applyFontSize } from './state.js';
import * as api from './api.js';

const FONT_OPTIONS  = [
  { label: '小', size: 13 },
  { label: '中', size: 15 },
  { label: '大', size: 17 },
  { label: '特大', size: 20 },
];
const TASK_OPTIONS  = [
  { label: '小', size: 12 },
  { label: '中', size: 14 },
  { label: '大', size: 16 },
  { label: '特大', size: 18 },
];
const START_OPTIONS = [6, 7, 8, 9, 10];

let _onRefresh = null;
/** 由 app.js 注入：起始时间变化后重渲染 */
export function setSettingsRefresh(fn) { _onRefresh = fn; }

/** 由 app.js 调用，绑定设置按钮 */
export function initSettings() {
  const btn = document.getElementById('btnSettings');
  if (!btn) return;

  const panel = document.createElement('div');
  panel.id        = 'settingsPanel';
  panel.className = 'settings-panel hidden';

  // ── 全局字体大小 ──
  panel.appendChild(_section('字体大小', FONT_OPTIONS.map(o => ({
    text: `${o.label} ${o.size}`,
    value: o.size,
    active: () => (S.settings.font_size || 15) === o.size,
    onPick: async () => {
      S.settings.font_size = o.size;
      applyFontSize();
      try { await api.putSettings({ font_size: o.size }); } catch { /* 忽略 */ }
    },
  }))));

  // ── 任务名字体（独立） ──
  panel.appendChild(_section('任务名字体', TASK_OPTIONS.map(o => ({
    text: `${o.label} ${o.size}`,
    value: o.size,
    active: () => (S.settings.task_font_size || 14) === o.size,
    onPick: async () => {
      S.settings.task_font_size = o.size;
      applyFontSize();   // 内部 set --task-font
      try { await api.putSettings({ task_font_size: o.size }); } catch { /* 忽略 */ }
    },
  }))));

  // ── 每天起始时间 ──
  panel.appendChild(_section('每天起始', START_OPTIONS.map(h => ({
    text: `${h} 点`,
    value: h,
    active: () => (S.settings.start_hour ?? 8) === h,
    onPick: async () => {
      S.settings.start_hour = h;
      try { await api.putSettings({ start_hour: h }); } catch { /* 忽略 */ }
      if (_onRefresh) _onRefresh();   // 重渲染应用压缩
    },
  }))));

  document.body.appendChild(panel);

  btn.addEventListener('click', e => {
    e.stopPropagation();
    panel.classList.toggle('hidden');
    _syncActive(panel);
  });
  document.addEventListener('click', e => {
    if (!panel.contains(e.target) && e.target !== btn) panel.classList.add('hidden');
  });
}

/** 构建一个标题 + 一排按钮的设置组 */
function _section(title, opts) {
  const wrap = document.createElement('div');
  wrap.className = 'settings-group';

  const h3 = document.createElement('h3');
  h3.textContent = title;
  wrap.appendChild(h3);

  const row = document.createElement('div');
  row.className = 'font-size-row';

  opts.forEach(o => {
    const b = document.createElement('button');
    b.className   = 'font-size-btn';
    b.textContent = o.text;
    b.dataset.value = o.value;
    b._active = o.active;
    if (o.active()) b.classList.add('active');
    b.addEventListener('click', async () => {
      await o.onPick();
      row.querySelectorAll('.font-size-btn').forEach(el => el.classList.remove('active'));
      b.classList.add('active');
    });
    row.appendChild(b);
  });

  wrap.appendChild(row);
  return wrap;
}

/** 打开面板时同步各组激活态 */
function _syncActive(panel) {
  panel.querySelectorAll('.font-size-btn').forEach(b => {
    b.classList.toggle('active', typeof b._active === 'function' && b._active());
  });
}
