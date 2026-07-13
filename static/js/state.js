import { toMin, toTime, dkey } from './utils.js';
import * as api from './api.js';

export const S = {
  date:        new Date(),
  view:        'week',           // 默认周视图
  data:        {},               // { "YYYY-MM-DD": [event, ...] }
  notes:       {},               // { "YYYY-MM-DD": {plan, summary} }
  goals:       {},               // { "week|YYYY-MM-DD": [...] }
  checklist:   {},               // { "YYYY-MM-DD": [{id, title, completed}, ...] }
  settings:    { font_size: 15, task_font_size: 14, start_hour: 8 },
  showAll:     false,            // "全天"：true 时展开 0:00
  editId:      null,
  editKey:     null,
  pendingTime: null,             // { ps, pe } — 新建事件时暂存时间
};

/** 视图起始分钟偏移：showAll 时 0，否则 start_hour*60 */
export function viewStartMin() {
  if (S.showAll) return 0;
  return (S.settings.start_hour ?? 8) * 60;
}

/** 不变式：实际开始不早于计划开始（as ≥ ps），保留时长（最短15分钟） */
function _enforceActualNotBeforePlan(ev) {
  if (toMin(ev.as) < toMin(ev.ps)) {
    const dur = ev.ae ? Math.max(toMin(ev.ae) - toMin(ev.as), 15) : 0;
    ev.as = ev.ps;
    if (ev.ae) ev.ae = toTime(toMin(ev.ps) + dur);
  }
}

/** 自动顺延：前一个实际结束超出后一个实际开始时，后移（保留时长） */
export function autoShift(key) {
  const evs = S.data[key];
  if (!evs || evs.length < 2) return;
  evs.sort((a, b) => toMin(a.ps) - toMin(b.ps));
  for (let i = 1; i < evs.length; i++) {
    const prev = evs[i - 1];
    const curr = evs[i];
    if (!prev.ae) continue;
    const prevEnd   = toMin(prev.ae);
    const currStart = toMin(curr.as);
    if (prevEnd > currStart) {
      const dur  = toMin(curr.ae) - toMin(curr.as);
      curr.as    = toTime(prevEnd);
      curr.ae    = curr.ae ? toTime(prevEnd + dur) : '';
    }
  }
}

/** 从 API 加载指定日期的事件，存入 S.data */
export async function loadDay(key) {
  S.data[key] = await api.getDay(key);
}

/** 从 API 加载日期范围事件，按日期分组存入 S.data */
export async function loadRange(from, to) {
  const evs = await api.getRange(from, to);
  const grouped = {};
  for (const ev of evs) {
    if (!grouped[ev.date]) grouped[ev.date] = [];
    grouped[ev.date].push(ev);
  }
  const cur = new Date(from + 'T00:00:00');
  const end = new Date(to + 'T00:00:00');
  while (cur <= end) {
    const key = dkey(cur);
    S.data[key] = grouped[key] || [];
    cur.setDate(cur.getDate() + 1);
  }
}

/** 自动顺延后整天持久化到后端 */
export async function saveDay(key) {
  autoShift(key);
  (S.data[key] || []).forEach(_enforceActualNotBeforePlan);
  const evs = (S.data[key] || []).map(ev => ({ ...ev, date: key }));
  await api.putDay(key, evs);
}

/** 加载当日笔记 */
export async function loadNote(key) {
  if (!S.notes[key]) {
    S.notes[key] = await api.getNote(key);
  }
  return S.notes[key];
}

/** 保存当日笔记 */
export async function saveNote(key) {
  await api.putNote(key, S.notes[key] || { plan: '', summary: '' });
}

/** 加载周/月目标 */
export async function loadGoals(type, refDate) {
  const cacheKey = `${type}|${refDate}`;
  if (!S.goals[cacheKey]) {
    S.goals[cacheKey] = await api.getGoals(type, refDate);
  }
  return S.goals[cacheKey];
}

/** 保存周/月目标 */
export async function saveGoals(type, refDate) {
  const cacheKey = `${type}|${refDate}`;
  await api.putGoals(type, refDate, S.goals[cacheKey] || []);
}

/** 加载单日清单 */
export async function loadChecklist(key) {
  if (!S.checklist[key]) {
    S.checklist[key] = await api.getChecklist(key);
  }
  return S.checklist[key];
}

/** 保存单日清单 */
export async function saveChecklist(key) {
  await api.putChecklist(key, S.checklist[key] || []);
}

/** 加载日期范围清单（月视图用），按日期分组存入 S.checklist */
export async function loadChecklistRange(from, to) {
  const items = await api.getChecklistRange(from, to);
  const grouped = {};
  for (const item of items) {
    if (!grouped[item.date]) grouped[item.date] = [];
    grouped[item.date].push(item);
  }
  Object.assign(S.checklist, grouped);
}

/** 加载设置并应用字体 */
export async function loadSettings() {
  const defaults = { font_size: 15, task_font_size: 14, start_hour: 8 };
  try {
    S.settings = { ...defaults, ...(await api.getSettings()) };
  } catch {
    S.settings = { ...defaults };
  }
  applyFontSize();
}

/** 应用全局字体大小（rem 根）+ 任务名独立字体（CSS 变量） */
export function applyFontSize() {
  document.documentElement.style.fontSize = (S.settings.font_size || 15) + 'px';
  document.documentElement.style.setProperty(
    '--task-font', (S.settings.task_font_size || 14) + 'px',
  );
}
