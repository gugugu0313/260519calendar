import { S, loadGoals, saveGoals } from './state.js';

/**
 * 周/月目标区域。week → 可拖拽跨天时间条；month → 原 chip 列表。
 * loadGoals 失败时静默忽略，渲染始终执行。
 */
export async function renderGoals(type, refDate, containerEl) {
  try {
    await loadGoals(type, refDate);
  } catch {
    // API 不可用时忽略，用空数组渲染
  }
  if (type === 'week') {
    _renderTimeline(refDate, containerEl);
  } else {
    _render(type, refDate, containerEl);
  }
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const gridCol = (s, e) => `${s + 2} / ${e + 3}`;

// ─────────────────── 周目标：可拖拽跨天时间条 ───────────────────

function _renderTimeline(refDate, containerEl) {
  const cacheKey = `week|${refDate}`;
  const goals    = S.goals[cacheKey] || [];

  containerEl.className = 'goals-timeline';
  containerEl.innerHTML = '';
  // 稳态行数 = 目标数（至少1），不再为添加按钮单独占行
  containerEl.style.gridTemplateRows = `repeat(${Math.max(goals.length, 1)}, 22px)`;

  // 左侧 gutter：仅 ＋ 图标按钮（去掉"本周目标"文字），跨全部行，不占额外高度
  const gutter = document.createElement('div');
  gutter.className = 'goals-tl-gutter';
  const addBtn = document.createElement('button');
  addBtn.className   = 'goals-tl-add';
  addBtn.textContent = '＋';
  addBtn.title = '添加目标';
  addBtn.addEventListener('click', () => _showTlAddInput(refDate, containerEl, goals.length));
  gutter.appendChild(addBtn);
  containerEl.appendChild(gutter);

  goals.forEach((g, i) => {
    if (g.start_day == null) g.start_day = 0;
    if (g.end_day == null || g.end_day < g.start_day) g.end_day = g.start_day;

    const bar = document.createElement('div');
    bar.className = `goal-bar${g.completed ? ' done' : ''}`;
    bar.style.gridColumn = gridCol(g.start_day, g.end_day);
    bar.style.gridRow    = `${i + 1}`;
    bar.title = g.title;

    const titleSpan = document.createElement('span');
    titleSpan.textContent = g.title;
    bar.appendChild(titleSpan);

    const hL = document.createElement('div');
    hL.className = 'gb-handle left';
    const hR = document.createElement('div');
    hR.className = 'gb-handle right';

    const del = document.createElement('span');
    del.className   = 'gb-del';
    del.textContent = '×';
    del.addEventListener('mousedown', e => e.stopPropagation());
    del.addEventListener('click', async e => {
      e.stopPropagation();
      S.goals[cacheKey] = (S.goals[cacheKey] || []).filter(x => x.id !== g.id);
      try { await saveGoals('week', refDate); } catch { /* 本地仍生效 */ }
      _renderTimeline(refDate, containerEl);
    });

    bar.appendChild(hL);
    bar.appendChild(hR);
    bar.appendChild(del);

    _bindResize(hL, 'left',  g, refDate, containerEl);
    _bindResize(hR, 'right', g, refDate, containerEl);
    _bindMoveOrToggle(bar, g, refDate, containerEl);

    containerEl.appendChild(bar);
  });
}

/** 拖左/右手柄改变 start_day / end_day */
function _bindResize(handleEl, side, g, refDate, containerEl) {
  handleEl.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const rect = containerEl.getBoundingClientRect();
    const dayW = (rect.width - 44) / 7;
    const bar  = handleEl.parentElement;

    const onMove = evt => {
      const relX = evt.clientX - rect.left - 44;
      const day  = clamp(Math.floor(relX / dayW), 0, 6);
      if (side === 'left')  g.start_day = clamp(day, 0, g.end_day);
      else                  g.end_day   = clamp(day, g.start_day, 6);
      bar.style.gridColumn = gridCol(g.start_day, g.end_day);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      try { await saveGoals('week', refDate); } catch { /* 本地仍生效 */ }
      _renderTimeline(refDate, containerEl);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

/** 拖条体 = 整体平移；未拖动 = 切换完成 */
function _bindMoveOrToggle(bar, g, refDate, containerEl) {
  bar.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.classList.contains('gb-handle') || e.target.classList.contains('gb-del')) return;
    e.preventDefault();

    const rect   = containerEl.getBoundingClientRect();
    const dayW   = (rect.width - 44) / 7;
    const startX = e.clientX;
    const origS  = g.start_day;
    const origE  = g.end_day;
    const len    = origE - origS;
    let   moved  = false;

    const onMove = evt => {
      const delta = Math.round((evt.clientX - startX) / dayW);
      if (delta === 0 && !moved) return;
      moved = true;
      const ns = clamp(origS + delta, 0, 6 - len);
      g.start_day = ns;
      g.end_day   = ns + len;
      bar.style.gridColumn = gridCol(g.start_day, g.end_day);
    };
    const onUp = async () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      if (!moved) {
        g.completed = !g.completed;
      }
      try { await saveGoals('week', refDate); } catch { /* 本地仍生效 */ }
      _renderTimeline(refDate, containerEl);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function _showTlAddInput(refDate, containerEl, goalsLen) {
  // 临时多一行放输入框（跨日列），输入完成后 _renderTimeline 收回
  const tmpRows = Math.max(goalsLen, 1) + 1;
  containerEl.style.gridTemplateRows = `repeat(${tmpRows}, 22px)`;

  const inp = document.createElement('input');
  inp.className   = 'goals-tl-input';
  inp.placeholder = '输入目标，回车添加';
  inp.type        = 'text';
  inp.style.gridColumn = '2 / -1';
  inp.style.gridRow    = `${tmpRows}`;
  containerEl.appendChild(inp);
  inp.focus();

  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    const title = inp.value.trim();
    inp.remove();
    if (!title) {
      containerEl.style.gridTemplateRows = `repeat(${Math.max(goalsLen, 1)}, 22px)`;
      return;
    }

    const cacheKey = `week|${refDate}`;
    if (!S.goals[cacheKey]) S.goals[cacheKey] = [];
    S.goals[cacheKey].push({
      id:        Date.now().toString(36),
      title,
      completed: false,
      start_day: 0,
      end_day:   0,
    });
    try { await saveGoals('week', refDate); } catch { /* 本地仍生效 */ }
    _renderTimeline(refDate, containerEl);
  };

  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter')  finish();
    if (e.key === 'Escape') { inp.value = ''; finish(); }
  });
  inp.addEventListener('blur', finish);
}

// ─────────────────── 月目标：原 chip 列表（保留不变） ───────────────────

function _render(type, refDate, containerEl) {
  const cacheKey = `${type}|${refDate}`;
  const goals    = S.goals[cacheKey] || [];
  const label    = type === 'week' ? '本周目标' : '本月目标';

  containerEl.className = 'goals-section';
  containerEl.style.gridTemplateRows = '';
  containerEl.innerHTML = '';

  const lbl = document.createElement('span');
  lbl.className   = 'goals-label';
  lbl.textContent = label;
  containerEl.appendChild(lbl);

  goals.forEach(g => {
    containerEl.appendChild(_makeChip(g, type, refDate, containerEl));
  });

  const addBtn = document.createElement('button');
  addBtn.className   = 'goals-add-btn';
  addBtn.textContent = '+ 添加目标';
  addBtn.addEventListener('click', () => _showAddInput(type, refDate, containerEl, addBtn));
  containerEl.appendChild(addBtn);
}

function _makeChip(g, type, refDate, containerEl) {
  const chip = document.createElement('span');
  chip.className = `goal-chip${g.completed ? ' done' : ''}`;

  const dot = document.createElement('span');
  dot.className = 'gc-dot';

  const txt = document.createElement('span');
  txt.textContent = g.title;
  txt.style.cursor = 'default';

  const del = document.createElement('span');
  del.className   = 'gc-del';
  del.textContent = '×';

  chip.appendChild(dot);
  chip.appendChild(txt);
  chip.appendChild(del);

  chip.addEventListener('click', async e => {
    if (e.target === del) return;
    const cacheKey = `${type}|${refDate}`;
    const goal = (S.goals[cacheKey] || []).find(x => x.id === g.id);
    if (goal) {
      goal.completed = !goal.completed;
      try { await saveGoals(type, refDate); } catch { /* 本地仍生效 */ }
      _render(type, refDate, containerEl);
    }
  });

  del.addEventListener('click', async e => {
    e.stopPropagation();
    const cacheKey = `${type}|${refDate}`;
    S.goals[cacheKey] = (S.goals[cacheKey] || []).filter(x => x.id !== g.id);
    try { await saveGoals(type, refDate); } catch { /* 本地仍生效 */ }
    _render(type, refDate, containerEl);
  });

  return chip;
}

function _showAddInput(type, refDate, containerEl, addBtn) {
  addBtn.style.display = 'none';

  const inp = document.createElement('input');
  inp.className   = 'goals-input';
  inp.placeholder = '输入目标，回车添加';
  inp.type        = 'text';
  containerEl.appendChild(inp);
  inp.focus();

  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    const title = inp.value.trim();
    inp.remove();
    addBtn.style.display = '';
    if (!title) return;

    const cacheKey = `${type}|${refDate}`;
    if (!S.goals[cacheKey]) S.goals[cacheKey] = [];
    S.goals[cacheKey].push({
      id:        Date.now().toString(36),
      title,
      completed: false,
    });
    try { await saveGoals(type, refDate); } catch { /* 本地仍生效 */ }
    _render(type, refDate, containerEl);
  };

  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter')  finish();
    if (e.key === 'Escape') { inp.value = ''; finish(); }
  });
  inp.addEventListener('blur', finish);
}
