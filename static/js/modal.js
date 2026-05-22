import { S, saveDay } from './state.js';
import { dkey } from './utils.js';
import * as api from './api.js';

let _onSave = null;

const $ = id => document.getElementById(id);

/** 由 app.js 在初始化时注入 render 回调 */
export function initModal(onSave) {
  _onSave = onSave;

  $('fTitle').addEventListener('keydown', e => {
    if (e.key === 'Enter')  saveEvent();
    if (e.key === 'Escape') closeModal();
  });
  $('btnDelete').addEventListener('click', deleteEvent);
  $('btnDeleteSeries').addEventListener('click', deleteSeries);
  $('btnCancel').addEventListener('click', closeModal);
  $('modal').addEventListener('click', e => {
    if (e.target.id === 'modal') closeModal();
  });
}

/** 拖拽创建 / 点击 "+" 时调用，携带已选时间 */
export function openAddWithTime(ps, pe, key) {
  S.editId      = null;
  S.editKey     = key;
  S.pendingTime = { ps, pe };
  $('fTitle').value = '';
  $('fRepeat').value = '';
  $('fRepeat').disabled = false;
  $('btnDelete').classList.add('hidden');
  $('btnDeleteSeries').classList.add('hidden');
  $('modal').classList.remove('hidden');
  setTimeout(() => $('fTitle').focus(), 40);
}

/** 点击已有事件块时调用 */
export function openEdit(id, key) {
  const ev = (S.data[key] || []).find(e => e.id === id);
  if (!ev) return;
  S.editId  = id;
  S.editKey = key;
  $('fTitle').value = ev.title;
  // 已是周期系列：重复类型只读（改某天不影响系列），并给"删除整个系列"
  const inSeries = !!ev.series_id;
  $('fRepeat').value    = ev.repeat || '';
  $('fRepeat').disabled = inSeries;
  $('btnDelete').classList.remove('hidden');
  $('btnDeleteSeries').classList.toggle('hidden', !inSeries);
  $('modal').classList.remove('hidden');
  setTimeout(() => {
    const inp = $('fTitle');
    inp.focus();
    inp.select();
  }, 40);
}

export function closeModal() {
  $('modal').classList.add('hidden');
  S.editId = S.editKey = S.pendingTime = null;
}

async function saveEvent() {
  const title = $('fTitle').value.trim();
  if (!title) { closeModal(); return; }

  const key    = S.editKey || dkey(S.date);
  const repeat = $('fRepeat').value;
  if (!S.data[key]) S.data[key] = [];

  let ev;
  if (S.editId) {
    ev = S.data[key].find(e => e.id === S.editId);
    if (!ev) { closeModal(); return; }
    ev.title = title;
  } else {
    const { ps, pe } = S.pendingTime || { ps: '09:00', pe: '10:00' };
    ev = {
      id:        Date.now().toString(36),
      title,
      ps, pe,
      as:        ps,
      ae:        pe,
      completed: false,
      repeat:    '',
      series_id: '',
    };
    S.data[key].push(ev);
  }

  // 选了重复且当前还不是系列 → 标记本条并预生成之后的实例
  const makeSeries = repeat && !ev.series_id;
  if (makeSeries) {
    ev.repeat    = repeat;
    ev.series_id = ev.id;
  }

  await saveDay(key);                       // 先存当天这条（含 series_id/repeat）
  if (makeSeries) {
    try {
      await api.createSeries({
        series_id: ev.id, title: ev.title,
        ps: ev.ps, pe: ev.pe, repeat, from: key,
      });
    } catch (err) {
      console.warn('[Calendar] 生成周期系列失败:', err);
    }
  }
  closeModal();
  if (_onSave) await _onSave();
}

async function deleteEvent() {
  if (!S.editId || !confirm('确定删除？')) return;
  const key = S.editKey;
  S.data[key] = (S.data[key] || []).filter(e => e.id !== S.editId);
  await saveDay(key);
  closeModal();
  if (_onSave) await _onSave();
}

async function deleteSeries() {
  const ev = (S.data[S.editKey] || []).find(e => e.id === S.editId);
  if (!ev?.series_id || !confirm('删除整个周期系列（所有重复实例）？')) return;
  try {
    await api.deleteSeries(ev.series_id);
  } catch (err) {
    console.warn('[Calendar] 删除系列失败:', err);
  }
  closeModal();
  if (_onSave) await _onSave();   // renderWeek 会重新 loadRange，系列已消失
}
