import { S, loadNote, saveNote, loadChecklist, saveChecklist } from './state.js';

let _onRefresh = null;

/** 由 app.js 注入 render 回调（用于刷新笔记预览） */
export function setNotesRefreshCallback(fn) { _onRefresh = fn; }

/** 打开指定日期的清单面板 */
export async function openNoteEditor(key) {
  // 并行加载清单和笔记（容错）
  await Promise.all([
    loadChecklist(key).catch(() => {}),
    loadNote(key).catch(() => {}),
  ]);

  let overlay = document.getElementById('checklistOverlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id        = 'checklistOverlay';
    overlay.className = 'checklist-overlay hidden';
    overlay.innerHTML = `
      <div class="checklist-box">
        <div class="checklist-header" id="clHeader"></div>
        <div class="checklist-items" id="clItems"></div>
        <div class="checklist-add-row">
          <input class="checklist-add-inp" id="clAddInp" type="text" placeholder="输入计划项，回车添加">
        </div>
        <div class="checklist-summary-section">
          <span class="unlock-hint" id="clUnlockHint" style="display:none">✏️ 填写今日总结后可标记完成</span>
          <label>今日总结</label>
          <textarea id="clSummary" rows="3" placeholder="记录今天完成了什么…"></textarea>
        </div>
        <div class="checklist-footer">
          <button id="clClose">关闭</button>
          <button class="btn-primary" id="clSaveSummary">保存总结</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', e => {
      if (e.target === overlay) _close();
    });
    document.getElementById('clClose').addEventListener('click', _close);

    const addInp = document.getElementById('clAddInp');
    addInp.addEventListener('keydown', async e => {
      if (e.key !== 'Enter') return;
      const title = addInp.value.trim();
      if (!title) return;
      addInp.value = '';
      const k = overlay.dataset.key;
      if (!S.checklist[k]) S.checklist[k] = [];
      S.checklist[k].push({ id: Date.now().toString(36), title, completed: false });
      try { await saveChecklist(k); } catch { /* 本地仍生效 */ }
      _renderItems(k);
      if (_onRefresh) _onRefresh();
    });
  }

  overlay.dataset.key = key;

  // 渲染标题
  const d = key.split('-');
  document.getElementById('clHeader').textContent =
    `${d[0]}年${Number(d[1])}月${Number(d[2])}日 今日计划`;

  // 渲染 summary
  const note = S.notes[key] || { plan: '', summary: '' };
  document.getElementById('clSummary').value = note.summary || '';

  // 重新绑定"保存总结"（key 可能变化）
  const saveBtn = document.getElementById('clSaveSummary');
  const newSave = saveBtn.cloneNode(true);
  saveBtn.parentNode.replaceChild(newSave, saveBtn);
  newSave.addEventListener('click', async () => {
    const k = overlay.dataset.key;
    const summary = document.getElementById('clSummary').value.trim();
    if (!S.notes[k]) S.notes[k] = { plan: '', summary: '' };
    S.notes[k].summary = summary;
    try { await saveNote(k); } catch { /* 本地仍生效 */ }
    // 刷新：解锁完成状态
    _renderItems(k);
    if (_onRefresh) _onRefresh();
  });

  _renderItems(key);

  overlay.classList.remove('hidden');
  document.getElementById('clAddInp').focus();
}

function _renderItems(key) {
  const items   = S.checklist[key] || [];
  const note    = S.notes[key] || { summary: '' };
  const hasSummary = (note.summary || '').trim() !== '';
  const container = document.getElementById('clItems');
  container.innerHTML = '';

  // 提示
  const hint = document.getElementById('clUnlockHint');
  if (hint) hint.style.display = hasSummary ? 'none' : '';

  items.forEach(item => {
    const row = document.createElement('div');
    row.className = `checklist-item${item.completed ? ' done' : ''}${!hasSummary ? ' locked' : ''}`;

    const dot = document.createElement('span');
    dot.className = 'cli-dot';
    dot.textContent = item.completed ? '✓' : '';
    if (hasSummary) {
      dot.addEventListener('click', async () => {
        item.completed = !item.completed;
        try { await saveChecklist(key); } catch { /* 本地仍生效 */ }
        _renderItems(key);
        if (_onRefresh) _onRefresh();
      });
    }

    const titleEl = document.createElement('span');
    titleEl.className = 'cli-title';
    titleEl.textContent = item.title;

    const del = document.createElement('span');
    del.className   = 'cli-del';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      S.checklist[key] = (S.checklist[key] || []).filter(x => x.id !== item.id);
      try { await saveChecklist(key); } catch { /* 本地仍生效 */ }
      _renderItems(key);
      if (_onRefresh) _onRefresh();
    });

    row.appendChild(dot);
    row.appendChild(titleEl);
    row.appendChild(del);
    container.appendChild(row);
  });

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'padding:12px 16px;font-size:0.78rem;color:#bbb;';
    empty.textContent = '暂无计划，在下方添加';
    container.appendChild(empty);
  }
}

function _close() {
  const overlay = document.getElementById('checklistOverlay');
  if (overlay) overlay.classList.add('hidden');
}
