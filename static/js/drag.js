import { S, saveDay, viewStartMin } from './state.js';
import { snap, toTime, toMin } from './utils.js';
import { openAddWithTime, openEdit } from './modal.js';

let _onRender = null;

/** 由 app.js 注入 render 回调 */
export function setRenderCallback(fn) { _onRender = fn; }

function getY(e, colEl) {
  return e.clientY - colEl.getBoundingClientRect().top;
}

// ── 通用事件块工厂 ────────────────────────────────────────────────────────────

export function mkBlock(cls, topPx, hPx, title, timeStr, id, topField, botField, colEl, key) {
  const el = document.createElement('div');
  el.className   = cls;
  el.style.top   = `${topPx}px`;
  el.style.height = `${Math.max(hPx, 26)}px`;
  el.dataset.id  = id;
  el.dataset.key = key;

  const rhTop = document.createElement('div');
  rhTop.className = 'rh rh-top';
  if (topField) {
    rhTop.addEventListener('mousedown', e => startResize(e, id, topField, colEl, el, key));
  }

  const rhBot = document.createElement('div');
  rhBot.className = 'rh rh-bot';
  if (botField) {
    rhBot.addEventListener('mousedown', e => startResize(e, id, botField, colEl, el, key));
  }

  const strong = document.createElement('strong');
  strong.textContent = title;

  const span = document.createElement('span');
  span.className   = 'ev-time';
  span.textContent = timeStr;

  // 完成状态切换按钮（右上角，18×18px）
  const statusBtn = document.createElement('button');
  statusBtn.className = 'ev-status-btn';
  const ev0 = (S.data[key] || []).find(e => e.id === id);
  if (ev0?.series_id) el.classList.add('ev-repeat');   // 周期实例：右上角 ↻
  if (ev0?.completed) {
    statusBtn.classList.add('checked');
    statusBtn.textContent = '✓';
  }
  statusBtn.title = ev0?.completed ? '已完成，点击取消' : '标记为已完成';
  statusBtn.addEventListener('mousedown', e => e.stopPropagation());
  statusBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const ev = (S.data[key] || []).find(e2 => e2.id === id);
    if (ev) {
      ev.completed = !ev.completed;
      await saveDay(key);
      if (_onRender) await _onRender();
    }
  });

  el.appendChild(rhTop);
  el.appendChild(strong);
  el.appendChild(span);
  el.appendChild(statusBtn);
  el.appendChild(rhBot);

  // 内联标题编辑（点击文字）
  strong.addEventListener('click', e => {
    e.stopPropagation();
    strong.contentEditable = 'true';
    strong.focus();
    const range = document.createRange();
    range.selectNodeContents(strong);
    range.collapse(false);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  });
  strong.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); strong.blur(); }
    if (e.key === 'Escape') {
      strong.textContent = title;
      strong.contentEditable = 'false';
    }
  });
  strong.addEventListener('blur', async () => {
    if (strong.contentEditable !== 'true') return;
    strong.contentEditable = 'false';
    const newTitle = strong.textContent.trim();
    if (!newTitle) { strong.textContent = title; return; }
    const ev = (S.data[key] || []).find(e => e.id === id);
    if (ev && newTitle !== ev.title) {
      ev.title = newTitle;
      await saveDay(key);
      if (_onRender) await _onRender();
    }
  });

  // 双击打开编辑弹窗（单击不响应）
  el.addEventListener('dblclick', e => {
    if (e.target.classList.contains('rh')) return;
    if (e.target === strong || strong.contains(e.target)) return;
    if (e.target === statusBtn) return;
    openEdit(id, key);
  });

  // 当天内拖拽移动（只移动本列字段：计划=ps/pe，实际=as/ae，二者解耦）
  initDragMove(el, id, key, topField, botField);

  return el;
}

// ── 当天内拖拽移动 ────────────────────────────────────────────────────────────

function initDragMove(el, id, key, startField, endField) {
  el.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('rh')) return;
    if (e.target === el.querySelector('strong') || el.querySelector('strong').contains(e.target)) return;
    if (e.target.classList.contains('ev-status-btn')) return;

    e.preventDefault();
    e.stopPropagation();

    const origTop = parseInt(el.style.top) || 0;  // view-relative
    const startY  = e.clientY;
    let   moved   = false;

    const onMove = evt => {
      const delta  = evt.clientY - startY;
      const newTop = snap(origTop + delta);
      el.style.top = `${newTop}px`;
      moved = true;
    };

    const onUp = async evt => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!moved) return;

      const off      = viewStartMin();
      const delta    = evt.clientY - startY;
      const newStart = snap(origTop + delta) + off;   // → 绝对分钟
      const ev = (S.data[key] || []).find(e2 => e2.id === id);
      if (!ev) return;

      // 只移动本列字段，保持时长；不联动另一列（计划/实际解耦）
      const hasEnd = !!ev[endField];
      const dur    = hasEnd ? toMin(ev[endField]) - toMin(ev[startField]) : 0;
      ev[startField] = toTime(newStart);
      if (hasEnd) ev[endField] = toTime(newStart + dur);

      await saveDay(key);   // saveDay 内部归一 as≥ps
      if (_onRender) await _onRender();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// ── 拖拽创建（在空白列区域按住拖拽）────────────────────────────────────────

export function initDragCreate(colEl, key) {
  colEl.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('.ev-block') || e.target.classList.contains('rh')) return;
    e.preventDefault();

    const off      = viewStartMin();        // 视图起始偏移：tooltip 要显示绝对时间
    const startMin = snap(getY(e, colEl));
    let endMin   = startMin + 60;
    let hasMoved = false;

    const sel = document.createElement('div');
    sel.style.cssText = [
      'position:absolute;left:2px;right:2px',
      'background:rgba(26,115,232,0.12)',
      'border:2px solid #1a73e8',
      'border-radius:4px',
      'pointer-events:none',
      'z-index:5',
    ].join(';');

    const tip = document.createElement('div');
    tip.style.cssText = 'padding:3px 5px;font-size:0.72rem;color:#1557b0;font-weight:600;';
    sel.appendChild(tip);
    colEl.appendChild(sel);

    function updateSel(sM, eM) {
      const top = Math.min(sM, eM);
      const h   = Math.max(Math.abs(eM - sM), 5);
      sel.style.top    = `${top}px`;
      sel.style.height = `${h}px`;
      tip.textContent  = `${toTime(Math.min(sM, eM) + off)} – ${toTime(Math.max(sM, eM) + off)}`;
    }
    updateSel(startMin, endMin);

    const onMove = e => {
      endMin   = snap(getY(e, colEl));
      hasMoved = true;
      updateSel(startMin, endMin);
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      sel.remove();

      let s  = Math.min(startMin, endMin);
      let en = Math.max(startMin, endMin);
      if (!hasMoved || en - s < 15) en = s + 60;
      const sAbs  = Math.min(s + off, 1439);
      const enAbs = Math.min(en + off, 1439);

      openAddWithTime(toTime(sAbs), toTime(enAbs), key);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// ── 拖拽 resize handle 调整时间 ──────────────────────────────────────────────

export function startResize(e, id, field, colEl, blockEl, key) {
  e.preventDefault();
  e.stopPropagation();

  const origTop = parseInt(blockEl.style.top);
  const origH   = parseInt(blockEl.style.height);
  const origBot = origTop + origH;
  const isTop   = (field === 'ps' || field === 'as');

  const onMove = evt => {
    const y = snap(getY(evt, colEl));
    if (isTop) {
      const newTop = Math.min(y, origBot - 15);
      blockEl.style.top    = `${newTop}px`;
      blockEl.style.height = `${origBot - newTop}px`;
    } else {
      blockEl.style.height = `${Math.max(y - origTop, 15)}px`;
    }
  };

  const onUp = async evt => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);

    const off     = viewStartMin();
    const y       = snap(getY(evt, colEl));
    const newTime = isTop
      ? toTime(Math.min(y, origBot - 15) + off)
      : toTime(Math.max(y, origTop + 15) + off);

    const ev = (S.data[key] || []).find(e => e.id === id);
    if (ev) {
      ev[field] = newTime;
      if (field === 'ps' && toMin(ev.ps) >= toMin(ev.pe)) ev.ps = toTime(toMin(ev.pe) - 15);
      if (field === 'pe' && toMin(ev.pe) <= toMin(ev.ps)) ev.pe = toTime(toMin(ev.ps) + 15);
      if (field === 'as' && toMin(ev.as) >= toMin(ev.ae || ev.pe)) ev.as = toTime(toMin(ev.ae || ev.pe) - 15);
      if (field === 'ae' && ev.ae && toMin(ev.ae) <= toMin(ev.as)) ev.ae = toTime(toMin(ev.as) + 15);

      await saveDay(key);
      if (_onRender) await _onRender();
    }
  };

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}
