import { S, saveDay } from './state.js';
import { dkey } from './utils.js';

let _onSave = null;

/** 由 app.js 在初始化时注入 render 回调 */
export function initModal(onSave) {
  _onSave = onSave;

  document.getElementById('fTitle').addEventListener('keydown', e => {
    if (e.key === 'Enter')  saveEvent();
    if (e.key === 'Escape') closeModal();
  });
  document.getElementById('btnDelete').addEventListener('click', deleteEvent);
  document.getElementById('btnCancel').addEventListener('click', closeModal);
  document.getElementById('modal').addEventListener('click', e => {
    if (e.target.id === 'modal') closeModal();
  });
}

/** 拖拽创建 / 点击 "+" 时调用，携带已选时间 */
export function openAddWithTime(ps, pe, key) {
  S.editId      = null;
  S.editKey     = key;
  S.pendingTime = { ps, pe };
  document.getElementById('fTitle').value = '';
  document.getElementById('btnDelete').classList.add('hidden');
  document.getElementById('modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('fTitle').focus(), 40);
}

/** 点击已有事件块时调用 */
export function openEdit(id, key) {
  const ev = (S.data[key] || []).find(e => e.id === id);
  if (!ev) return;
  S.editId  = id;
  S.editKey = key;
  document.getElementById('fTitle').value = ev.title;
  document.getElementById('btnDelete').classList.remove('hidden');
  document.getElementById('modal').classList.remove('hidden');
  setTimeout(() => {
    const inp = document.getElementById('fTitle');
    inp.focus();
    inp.select();
  }, 40);
}

export function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  S.editId = S.editKey = S.pendingTime = null;
}

async function saveEvent() {
  const title = document.getElementById('fTitle').value.trim();
  if (!title) { closeModal(); return; }

  const key = S.editKey || dkey(S.date);
  if (!S.data[key]) S.data[key] = [];

  if (S.editId) {
    const ev = S.data[key].find(e => e.id === S.editId);
    if (ev) ev.title = title;
  } else {
    const { ps, pe } = S.pendingTime || { ps: '09:00', pe: '10:00' };
    S.data[key].push({
      id:        Date.now().toString(36),
      title,
      ps, pe,
      as:        ps,
      ae:        pe,
      completed: false,
    });
  }

  await saveDay(key);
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
