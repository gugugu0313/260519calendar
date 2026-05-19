import { S } from './state.js';
import { toMin, dkey, isSameDay, makeTimeLabels, TOTAL_MIN } from './utils.js';
import { mkBlock, initDragCreate } from './drag.js';

export function renderDay() {
  const key = dkey(S.date);
  const ma  = document.getElementById('mainArea');

  ma.innerHTML = `
    <div class="panel">
      <div class="col-head-row" style="grid-template-columns:56px 1fr 52px 1fr">
        <div></div>
        <div class="ch-plan">计划</div>
        <div class="ch-conn"></div>
        <div class="ch-actual">实际</div>
      </div>
      <div class="grid-scroll" id="gridScroll">
        <div class="day-grid">
          <div class="col-time"  id="colTime"></div>
          <div class="col-plan  hour-bg" id="colPlan"></div>
          <div class="col-conn" id="colConn">
            <svg id="connSvg" xmlns="http://www.w3.org/2000/svg"></svg>
          </div>
          <div class="col-actual hour-bg" id="colActual"></div>
        </div>
      </div>
    </div>`;

  makeTimeLabels(document.getElementById('colTime'));

  const colPlan   = document.getElementById('colPlan');
  const colActual = document.getElementById('colActual');
  const colConn   = document.getElementById('colConn');
  const svg       = document.getElementById('connSvg');
  const cw        = colConn.offsetWidth || 52;
  svg.setAttribute('width',  cw);
  svg.setAttribute('height', TOTAL_MIN);

  const evs   = (S.data[key] || []).slice().sort((a, b) => toMin(a.ps) - toMin(b.ps));
  const lines = [];

  evs.forEach(ev => {
    const psM = toMin(ev.ps);
    const peM = toMin(ev.pe);
    const asM = toMin(ev.as);
    const aeM = ev.ae ? toMin(ev.ae) : peM;
    const inP = !ev.ae;

    colPlan.appendChild(mkBlock(
      'ev-block ev-plan',
      psM, peM - psM,
      ev.title, `${ev.ps}–${ev.pe}`,
      ev.id, 'ps', 'pe', colPlan, key,
    ));

    colActual.appendChild(mkBlock(
      `ev-block ev-actual${inP ? ' in-progress' : ''}`,
      asM, aeM - asM,
      ev.title, `${ev.as}–${ev.ae || '进行中'}`,
      ev.id, 'as', 'ae', colActual, key,
    ));

    lines.push(svgLine(0, psM, cw, asM));
    lines.push(svgLine(0, peM, cw, ev.ae ? toMin(ev.ae) : aeM));
  });

  svg.innerHTML = lines.join('');
  renderNowLine();
  initDragCreate(colPlan, key);
}

export function renderNowLine() {
  document.querySelectorAll('.now-line').forEach(el => el.remove());
  if (S.view !== 'day') return;
  const now = new Date();
  if (!isSameDay(S.date, now)) return;
  const min = now.getHours() * 60 + now.getMinutes();
  ['colPlan', 'colActual'].forEach(id => {
    const col = document.getElementById(id);
    if (!col) return;
    const line = document.createElement('div');
    line.className  = 'now-line';
    line.style.top  = `${min}px`;
    col.appendChild(line);
  });
}

function svgLine(x1, y1, x2, y2) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" `
       + `stroke="#c5c5c5" stroke-dasharray="5,3" stroke-width="1.5" stroke-linecap="round"/>`;
}
