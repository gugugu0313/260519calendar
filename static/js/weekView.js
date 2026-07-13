import { S, loadRange, loadChecklist, viewStartMin } from './state.js';
import { dkey, addDays, weekMon, isSameDay, toMin, WDAYS, makeTimeLabels, escH } from './utils.js';
import { mkBlock, initDragCreate } from './drag.js';
import { renderGoals } from './goals.js';
import { openNoteEditor } from './notes.js';

export async function renderWeek() {
  const mon   = weekMon(S.date);
  const sun   = addDays(mon, 6);
  const days  = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const today = new Date();

  await loadRange(dkey(mon), dkey(sun));
  // 预加载本周7天清单（失败则静默，不影响主渲染）
  await Promise.all(days.map(d => loadChecklist(dkey(d)).catch(() => {})));

  const monKey = dkey(mon);
  const off    = viewStartMin();        // 视图起始偏移（分钟）
  const gridH  = 1440 - off;            // 压缩后网格高度

  // ── 表头：圆圈周几 + 纯文字日期 + 内嵌前3条今日计划 ───────────
  let headHtml = '<div></div>';
  days.forEach(d => {
    const isTod = isSameDay(d, today);
    const wdCh  = WDAYS[d.getDay() === 0 ? 6 : d.getDay() - 1].slice(1); // 去掉"周"
    const key   = dkey(d);
    const items = S.checklist[key] || [];
    const planHtml = items.length
      ? items.slice(0, 3).map(it =>
          `<div class="dpl-item${it.completed ? ' done' : ''}"><span class="dpl-dot"></span><span>${escH(it.title)}</span></div>`
        ).join('')
      : `<div class="dpl-empty">📋 制定今日计划</div>`;

    headHtml += `
      <div class="week-day-header${isTod ? ' is-today' : ''}" data-key="${key}">
        <span class="wd-circle">${wdCh}</span>
        <span class="wdate">${d.getDate()}</span>
        <div class="day-plan-list" data-key="${key}">${planHtml}</div>
      </div>`;
  });

  // ── 子标题行：计划 | 实际 ────────────────────────────────────
  let subHtml = '<div></div>';
  days.forEach(() => {
    subHtml += '<div class="ch-plan">计划</div><div class="ch-actual">实际</div>';
  });

  const ma = document.getElementById('mainArea');
  ma.innerHTML = `
    <div class="panel">
      <div id="goalsArea"></div>
      <div class="col-head-row week-head-row">${headHtml}</div>
      <div class="col-head-row week-sub-row">${subHtml}</div>
      <div class="grid-scroll" id="gridScroll">
        <div class="week-grid" style="height:${gridH}px">
          <div class="col-time" id="colTime"></div>
          ${days.map(d => {
            const key = dkey(d);
            const isTod = isSameDay(d, today);
            return `
              <div class="week-day-col col-plan hour-bg${isTod ? ' is-today' : ''}"
                   id="wcol-plan-${key}"></div>
              <div class="week-day-col col-actual hour-bg${isTod ? ' is-today' : ''}"
                   id="wcol-act-${key}"></div>`;
          }).join('')}
        </div>
      </div>
    </div>`;

  makeTimeLabels(document.getElementById('colTime'), off);

  // ── 渲染周目标（失败则静默） ────────────────────────────────
  try {
    await renderGoals('week', monKey, document.getElementById('goalsArea'));
  } catch (err) {
    console.warn('[Calendar] goals load failed:', err);
  }

  // ── 渲染事件 & 绑定交互 ──────────────────────────────────────
  days.forEach(d => {
    const key     = dkey(d);
    const planEl  = document.getElementById(`wcol-plan-${key}`);
    const actEl   = document.getElementById(`wcol-act-${key}`);
    const evs     = (S.data[key] || []).slice().sort((a, b) => toMin(a.ps) - toMin(b.ps));

    evs.forEach(ev => {
      const psM = toMin(ev.ps);
      const peM = toMin(ev.pe);
      const asM = toMin(ev.as);
      const aeM = ev.ae ? toMin(ev.ae) : peM;
      const inP = !ev.ae;
      const done = ev.completed;

      planEl.appendChild(mkBlock(
        `ev-block ev-plan${done ? ' done' : ''}`,
        psM - off, peM - psM,
        ev.title, `${ev.ps}–${ev.pe}`,
        ev.id, 'ps', 'pe', planEl, key,
      ));

      actEl.appendChild(mkBlock(
        `ev-block ev-actual${inP ? ' in-progress' : ''}${done ? ' done' : ''}`,
        asM - off, aeM - asM,
        ev.title, `${ev.as}–${ev.ae || '进行中'}`,
        ev.id, 'as', 'ae', actEl, key,
      ));
    });

    initDragCreate(planEl, key);
  });

  // ── 日期清单点击 ──────────────────────────────────────────────
  document.querySelectorAll('.day-plan-list').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      openNoteEditor(el.dataset.key);
    });
  });

  // ── 计划↔实际连接虚线 ─────────────────────────────────────────
  drawConnectors(days, document.getElementById('gridScroll'));

  // ── 表头/目标条与网格列对齐（补偿滚动条宽度）──────────────────
  _alignToGrid();

  refreshNowLine();
}

/**
 * .grid-scroll 有竖直滚动条时，网格 14 列按 (面板宽 - 滚动条宽) 计算，
 * 而表头/目标条无滚动条按整宽计算 → 越往右偏移越大。
 * 给表头两行和目标条补 padding-right = 滚动条宽，使列宽一致。
 */
function _alignToGrid() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const gs = document.getElementById('gridScroll');
    if (!gs) return;
    const sbw = gs.offsetWidth - gs.clientWidth;     // 滚动条宽度
    const px  = sbw > 0 ? `${sbw}px` : '';
    document.querySelectorAll('.week-head-row, .week-sub-row')
      .forEach(el => { el.style.paddingRight = px; });
    const g = document.getElementById('goalsArea');
    if (g && (g.classList.contains('goals-stack') || g.classList.contains('goals-timeline') || g.classList.contains('month-goals-timeline'))) g.style.paddingRight = px;
  }));
}

/** 在计划列/实际列分界处绘制虚线，连接同一任务的开始/结束 */
function drawConnectors(days, scrollEl) {
  if (!scrollEl) return;
  const gridEl = scrollEl.querySelector('.week-grid');
  if (!gridEl) return;
  gridEl.querySelectorAll('.connector-svg').forEach(e => e.remove());

  const gw   = gridEl.clientWidth;
  const colW = (gw - 44) / 14;          // 单列宽（计划或实际）
  const NS   = 'http://www.w3.org/2000/svg';
  const off  = viewStartMin();
  const gridH = 1440 - off;

  days.forEach((d, i) => {
    const key = dkey(d);
    const evs = (S.data[key] || []).filter(ev => ev.ae);
    if (!evs.length) return;

    const bx = 44 + i * colW * 2 + colW; // 计划列右边缘 = 实际列左边缘

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'connector-svg');
    Object.assign(svg.style, {
      position: 'absolute', top: '0', left: `${bx - 4}px`,
      width: '8px', height: `${gridH}px`,
      pointerEvents: 'none', overflow: 'visible', zIndex: '2',
    });

    evs.forEach(ev => {
      [[toMin(ev.ps) - off, toMin(ev.as) - off], [toMin(ev.pe) - off, toMin(ev.ae) - off]].forEach(([y1, y2]) => {
        const line = document.createElementNS(NS, 'line');
        line.setAttribute('x1', 4); line.setAttribute('y1', y1);
        line.setAttribute('x2', 4); line.setAttribute('y2', y2);
        line.setAttribute('stroke', 'rgba(120,120,120,0.4)');
        line.setAttribute('stroke-width', '1');
        line.setAttribute('stroke-dasharray', '3 2');
        svg.appendChild(line);
      });
    });

    gridEl.style.position = 'relative';
    gridEl.appendChild(svg);
  });
}

export function refreshNowLine() {
  document.querySelectorAll('.now-line').forEach(el => el.remove());
  if (S.view !== 'week') return;
  const now = new Date();
  const key = dkey(now);
  const off = viewStartMin();
  const min = now.getHours() * 60 + now.getMinutes() - off;
  if (min < 0) return;                  // 当前时间在压缩区内，不画
  ['wcol-plan-', 'wcol-act-'].forEach(prefix => {
    const col = document.getElementById(`${prefix}${key}`);
    if (!col) return;
    const line = document.createElement('div');
    line.className = 'now-line';
    line.style.top = `${min}px`;
    col.appendChild(line);
  });
}
