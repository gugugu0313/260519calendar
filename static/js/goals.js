import { S, loadGoals, saveGoals } from './state.js';
import { addDays, dkey, weekMon } from './utils.js';

const COLORS = ['#e53935', '#1e88e5', '#43a047', '#8e24aa', '#fb8c00', '#00897b', '#5e35b1', '#6d4c41'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const gridCol = (s, e) => String(s + 2) + ' / ' + String(e + 3);

function randomColor() {
  return COLORS[Math.floor(Math.random() * COLORS.length)];
}
function colorFor(g) {
  if (!g.color) g.color = randomColor();
  return g.color;
}
async function persistMissingColors(type, refDate) {
  const cacheKey = type + '|' + refDate;
  const goals = S.goals[cacheKey] || [];
  let changed = false;
  goals.forEach(g => {
    if (!g.color) {
      g.color = randomColor();
      changed = true;
    }
  });
  if (changed) {
    try { await saveGoals(type, refDate); } catch {}
  }
}
function tint(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',0.14)';
}
function monthKeyOf(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01';
}
function parseDate(key) {
  const parts = key.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]);
}
function monthGridStart(monthKey) {
  const first = parseDate(monthKey);
  let offset = first.getDay() - 1;
  if (offset < 0) offset = 6;
  return addDays(first, -offset);
}
function weekIndexInMonth(monthKey, mondayDate) {
  const start = monthGridStart(monthKey);
  return Math.floor((weekMon(mondayDate) - start) / (7 * 86400000));
}
function monthWeekCount(monthKey) {
  const first = parseDate(monthKey);
  let offset = first.getDay() - 1;
  if (offset < 0) offset = 6;
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return clamp(Math.ceil((offset + days) / 7), 4, 6);
}

export async function renderGoals(type, refDate, containerEl) {
  try { await loadGoals(type, refDate); } catch {}
  await persistMissingColors(type, refDate);
  if (type === 'week') {
    const mon = parseDate(refDate);
    const sun = addDays(mon, 6);
    const monthRefs = [monthKeyOf(mon)];
    if (monthKeyOf(sun) !== monthRefs[0]) monthRefs.push(monthKeyOf(sun));
    await Promise.all(monthRefs.map(k => loadGoals('month', k).catch(() => {})));
    await Promise.all(monthRefs.map(k => persistMissingColors('month', k)));
    _renderWeekStack(refDate, monthRefs, containerEl);
  } else {
    _renderMonthTimeline(refDate, containerEl);
  }
}

function _applyBarColor(bar, g) {
  const c = colorFor(g);
  bar.style.borderLeftColor = c;
  bar.style.borderColor = c;
  bar.style.background = tint(c);
  bar.style.color = c;
}

function _renderWeekStack(refDate, monthRefs, containerEl) {
  containerEl.className = 'goals-stack';
  containerEl.innerHTML = '';
  containerEl.style.gridTemplateRows = '';
  const monthStrip = document.createElement('div');
  monthStrip.className = 'month-week-strip';
  _renderMonthStrip(refDate, monthRefs, monthStrip);
  const weekTl = document.createElement('div');
  weekTl.className = 'week-goals-timeline';
  _renderWeekTimeline(refDate, weekTl);
  containerEl.append(monthStrip, weekTl);
}

function _renderMonthStrip(weekRefDate, monthRefs, el) {
  const weekDate = parseDate(weekRefDate);
  const active = [];
  monthRefs.forEach(monthRef => {
    const idx = weekIndexInMonth(monthRef, weekDate);
    if (idx < 0 || idx > 5) return;
    const goals = S.goals['month|' + monthRef] || [];
    goals.forEach(g => {
      const maxWeek = monthWeekCount(monthRef) - 1;
      const s = clamp(Number(g.start_day || 0), 0, maxWeek);
      const e = clamp(Number(g.end_day == null ? s : g.end_day), s, maxWeek);
      if (s <= idx && idx <= e) active.push(g);
    });
  });
  el.style.gridTemplateRows = 'repeat(' + Math.max(active.length, 1) + ', 20px)';
  const label = document.createElement('div');
  label.className = 'goals-strip-label';
  label.textContent = '\u6708';
  el.appendChild(label);
  active.forEach((g, i) => {
    const bar = document.createElement('div');
    bar.className = 'goal-bar month-active-bar' + (g.completed ? ' done' : '');
    bar.style.gridColumn = '2 / -1';
    bar.style.gridRow = String(i + 1);
    bar.textContent = g.title;
    _applyBarColor(bar, g);
    el.appendChild(bar);
  });
}

function _renderWeekTimeline(refDate, el) {
  const cacheKey = 'week|' + refDate;
  const goals = S.goals[cacheKey] || [];
  el.innerHTML = '';
  el.style.gridTemplateRows = 'repeat(3, 22px)';
  const gutter = document.createElement('div');
  gutter.className = 'goals-tl-gutter';
  const addBtn = document.createElement('button');
  addBtn.className = 'goals-tl-add';
  addBtn.textContent = '+';
  addBtn.title = '\u6dfb\u52a0\u5468\u4efb\u52a1';
  addBtn.addEventListener('click', () => _showWeekAddInput(refDate, el));
  gutter.appendChild(addBtn);
  el.appendChild(gutter);
  goals.forEach(g => {
    g.start_day = clamp(Number(g.start_day || 0), 0, 6);
    g.end_day = clamp(Number(g.end_day == null ? g.start_day : g.end_day), g.start_day, 6);
    g.row = clamp(Number(g.row || 0), 0, 2);
    const bar = _makeBar(g, 'week', refDate, el);
    bar.style.gridColumn = gridCol(g.start_day, g.end_day);
    bar.style.gridRow = String(g.row + 1);
    _bindWeekBar(bar, g, refDate, el);
    el.appendChild(bar);
  });
}

function _makeBar(g, type, refDate, containerEl) {
  const bar = document.createElement('div');
  bar.className = 'goal-bar' + (g.completed ? ' done' : '');
  bar.title = g.title;
  _applyBarColor(bar, g);
  const titleSpan = document.createElement('span');
  titleSpan.textContent = g.title;
  const hL = document.createElement('div');
  hL.className = 'gb-handle left';
  const hR = document.createElement('div');
  hR.className = 'gb-handle right';
  const del = document.createElement('span');
  del.className = 'gb-del';
  del.textContent = 'x';
  del.addEventListener('mousedown', e => e.stopPropagation());
  del.addEventListener('click', async e => {
    e.stopPropagation();
    const cacheKey = type + '|' + refDate;
    S.goals[cacheKey] = (S.goals[cacheKey] || []).filter(x => x.id !== g.id);
    try { await saveGoals(type, refDate); } catch {}
    if (type === 'week') _renderWeekTimeline(refDate, containerEl);
    else _renderMonthTimeline(refDate, containerEl);
  });
  bar.append(titleSpan, hL, hR, del);
  return bar;
}

function _bindWeekBar(bar, g, refDate, el) {
  _bindWeekResize(bar.querySelector('.left'), 'left', g, refDate, el);
  _bindWeekResize(bar.querySelector('.right'), 'right', g, refDate, el);
  bar.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('gb-handle') || e.target.classList.contains('gb-del')) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const dayW = (rect.width - 44) / 7;
    const rowH = 22;
    const startX = e.clientX;
    const startY = e.clientY;
    const origS = g.start_day;
    const origE = g.end_day;
    const origRow = g.row;
    const len = origE - origS;
    let moved = false;
    const onMove = evt => {
      const dx = Math.round((evt.clientX - startX) / dayW);
      const dy = Math.round((evt.clientY - startY) / rowH);
      if (dx || dy) moved = true;
      const ns = clamp(origS + dx, 0, 6 - len);
      g.start_day = ns;
      g.end_day = ns + len;
      g.row = clamp(origRow + dy, 0, 2);
      bar.style.gridColumn = gridCol(g.start_day, g.end_day);
      bar.style.gridRow = String(g.row + 1);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!moved) g.completed = !g.completed;
      try { await saveGoals('week', refDate); } catch {}
      _renderWeekTimeline(refDate, el);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function _bindWeekResize(handle, side, g, refDate, el) {
  handle.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    const dayW = (rect.width - 44) / 7;
    const bar = handle.parentElement;
    const onMove = evt => {
      const day = clamp(Math.floor((evt.clientX - rect.left - 44) / dayW), 0, 6);
      if (side === 'left') g.start_day = clamp(day, 0, g.end_day);
      else g.end_day = clamp(day, g.start_day, 6);
      bar.style.gridColumn = gridCol(g.start_day, g.end_day);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      try { await saveGoals('week', refDate); } catch {}
      _renderWeekTimeline(refDate, el);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function _showWeekAddInput(refDate, el) {
  const inp = document.createElement('input');
  inp.className = 'goals-tl-input';
  inp.placeholder = '\u8f93\u5165\u5468\u4efb\u52a1';
  inp.style.gridColumn = '2 / -1';
  inp.style.gridRow = '3';
  el.appendChild(inp);
  inp.focus();
  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    const title = inp.value.trim();
    inp.remove();
    if (!title) return;
    const cacheKey = 'week|' + refDate;
    if (!S.goals[cacheKey]) S.goals[cacheKey] = [];
    S.goals[cacheKey].push({ id: Date.now().toString(36), title, completed: false, start_day: 0, end_day: 0, row: 0, color: randomColor() });
    try { await saveGoals('week', refDate); } catch {}
    _renderWeekTimeline(refDate, el);
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') finish(); if (e.key === 'Escape') { inp.value = ''; finish(); } });
  inp.addEventListener('blur', finish);
}

function _renderMonthTimeline(refDate, el) {
  const cacheKey = 'month|' + refDate;
  const goals = S.goals[cacheKey] || [];
  const weeks = monthWeekCount(refDate);
  const maxWeek = weeks - 1;
  el.className = 'month-goals-timeline';
  el.innerHTML = '';
  el.dataset.weeks = String(weeks);
  el.style.gridTemplateRows = 'repeat(' + weeks + ', minmax(70px, 1fr))';
  for (let i = 0; i < weeks; i++) {
    const label = document.createElement('div');
    label.className = 'month-week-label';
    label.style.gridColumn = '1';
    label.style.gridRow = String(i + 1);
    label.textContent = '\u7b2c' + String(i + 1) + '\u5468';
    el.appendChild(label);
  }
  const addBtn = document.createElement('button');
  addBtn.className = 'goals-tl-add month-goals-add';
  addBtn.textContent = '+';
  addBtn.title = '\u6dfb\u52a0\u6708\u4efb\u52a1';
  addBtn.style.gridColumn = '1';
  addBtn.style.gridRow = '1';
  addBtn.addEventListener('click', () => _showMonthAddInput(refDate, el));
  el.appendChild(addBtn);
  goals.forEach(g => {
    g.start_day = clamp(Number(g.start_day || 0), 0, maxWeek);
    g.end_day = clamp(Number(g.end_day == null ? g.start_day : g.end_day), g.start_day, maxWeek);
    g.row = clamp(Number(g.row || 0), 0, 1);
    const bar = _makeBar(g, 'month', refDate, el);
    bar.classList.add('month-goal-bar');
    bar.style.gridColumn = String(g.row + 2);
    bar.style.gridRow = String(g.start_day + 1) + ' / ' + String(g.end_day + 2);
    _bindMonthBar(bar, g, refDate, el, weeks);
    el.appendChild(bar);
  });
}

function _bindMonthBar(bar, g, refDate, el, weeks = monthWeekCount(refDate)) {
  _bindMonthResize(bar.querySelector('.left'), 'top', g, refDate, el, weeks);
  _bindMonthResize(bar.querySelector('.right'), 'bottom', g, refDate, el, weeks);
  bar.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('gb-handle') || e.target.classList.contains('gb-del')) return;
    e.preventDefault();
    const rect = el.getBoundingClientRect();
    const colW = (rect.width - 58) / 2;
    const rowH = rect.height / weeks;
    const startX = e.clientX;
    const startY = e.clientY;
    const origS = g.start_day;
    const origE = g.end_day;
    const origLane = g.row;
    const len = origE - origS;
    let moved = false;
    const onMove = evt => {
      const dy = Math.round((evt.clientY - startY) / rowH);
      const dx = Math.round((evt.clientX - startX) / colW);
      if (dx || dy) moved = true;
      const ns = clamp(origS + dy, 0, weeks - 1 - len);
      g.start_day = ns;
      g.end_day = ns + len;
      g.row = clamp(origLane + dx, 0, 1);
      bar.style.gridColumn = String(g.row + 2);
      bar.style.gridRow = String(g.start_day + 1) + ' / ' + String(g.end_day + 2);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!moved) g.completed = !g.completed;
      try { await saveGoals('month', refDate); } catch {}
      _renderMonthTimeline(refDate, el);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function _bindMonthResize(handle, side, g, refDate, el, weeks = monthWeekCount(refDate)) {
  handle.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = el.getBoundingClientRect();
    const rowH = rect.height / weeks;
    const bar = handle.parentElement;
    const onMove = evt => {
      const row = clamp(Math.floor((evt.clientY - rect.top) / rowH), 0, weeks - 1);
      if (side === 'top') g.start_day = clamp(row, 0, g.end_day);
      else g.end_day = clamp(row, g.start_day, weeks - 1);
      bar.style.gridRow = String(g.start_day + 1) + ' / ' + String(g.end_day + 2);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      try { await saveGoals('month', refDate); } catch {}
      _renderMonthTimeline(refDate, el);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function _showMonthAddInput(refDate, el) {
  const inp = document.createElement('input');
  inp.className = 'goals-tl-input';
  inp.placeholder = '\u8f93\u5165\u6708\u4efb\u52a1';
  inp.style.gridColumn = '2 / -1';
  inp.style.gridRow = String(monthWeekCount(refDate));
  el.appendChild(inp);
  inp.focus();
  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    const title = inp.value.trim();
    inp.remove();
    if (!title) return;
    const cacheKey = 'month|' + refDate;
    if (!S.goals[cacheKey]) S.goals[cacheKey] = [];
    S.goals[cacheKey].push({ id: Date.now().toString(36), title, completed: false, start_day: 0, end_day: Math.min(1, monthWeekCount(refDate) - 1), row: 0, color: randomColor() });
    try { await saveGoals('month', refDate); } catch {}
    _renderMonthTimeline(refDate, el);
  };
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') finish(); if (e.key === 'Escape') { inp.value = ''; finish(); } });
  inp.addEventListener('blur', finish);
}
