import { S, loadChecklistRange } from './state.js';
import { dkey, addDays, isSameDay, escH } from './utils.js';
import { renderGoals } from './goals.js';

let _onGoto = null;

/** 由 app.js 注入：切换到周视图后的回调 */
export function setGotoCallback(fn) { _onGoto = fn; }

const WD_HEAD = ['一','二','三','四','五','六','日'];

export async function renderMonth() {
  const today = new Date();
  const yr    = S.date.getFullYear();
  const mo    = S.date.getMonth();

  const firstDay = new Date(yr, mo, 1);
  let startOffset = firstDay.getDay() - 1;
  if (startOffset < 0) startOffset = 6;
  const gridStart = addDays(firstDay, -startOffset);
  const daysInMonth = new Date(yr, mo + 1, 0).getDate();
  const weekCount = Math.max(4, Math.min(6, Math.ceil((startOffset + daysInMonth) / 7)));
  const gridEnd   = addDays(gridStart, weekCount * 7 - 1);

  // 月视图只显示每日计划清单（不显示日历事件）
  await loadChecklistRange(dkey(gridStart), dkey(gridEnd));

  // 月目标的 ref_date = 本月第一天
  const monthKey = `${yr}-${String(mo + 1).padStart(2,'0')}-01`;

  let cellsHtml = '';
  for (let i = 0; i < weekCount * 7; i++) {
    const day   = addDays(gridStart, i);
    const key   = dkey(day);
    const items = S.checklist[key] || [];
    const isCur = day.getMonth() === mo;
    const isTod = isSameDay(day, today);

    cellsHtml += `
      <div class="month-cell${!isCur ? ' other-month' : ''}${isTod ? ' is-today' : ''}"
           data-key="${key}">
        <div class="day-num">${day.getDate()}</div>
        ${items.map(item => `
          <div class="month-checklist-item${item.completed ? ' done' : ''}">
            <span class="mci-dot"></span>
            <span>${escH(item.title)}</span>
          </div>`).join('')}
      </div>`;
  }

  const ma = document.getElementById('mainArea');
  ma.innerHTML = `
    <div class="panel">
      <div class="month-layout">
        <div class="month-goals-pane">
          <div class="month-goals-head">&#26376;&#20219;&#21153;</div>
          <div id="goalsArea"></div>
        </div>
        <div class="month-calendar-pane">
          <div class="month-head-row">
            ${WD_HEAD.map(d => `<div>${d}</div>`).join('')}
          </div>
          <div class="month-grid" style="grid-template-rows:repeat(${weekCount}, minmax(70px, 1fr))">${cellsHtml}</div>
        </div>
      </div>
    </div>`;

  try {
    await renderGoals('month', monthKey, document.getElementById('goalsArea'));
  } catch (err) {
    console.warn('[Calendar] goals load failed:', err);
  }

  // 点击月格 → 切换到周视图
  document.querySelectorAll('.month-cell').forEach(cell => {
    cell.addEventListener('click', () => {
      const parts = cell.dataset.key.split('-').map(Number);
      S.date = new Date(parts[0], parts[1] - 1, parts[2]);
      S.view = 'week';
      if (_onGoto) _onGoto();
    });
  });
}
