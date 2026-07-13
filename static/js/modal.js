import { S, saveDay } from './state.js';
import { dkey } from './utils.js';
import * as api from './api.js';

let _onSave = null;
let _subtasks = [];

const $ = id => document.getElementById(id);
const on = (id, type, fn) => { const el = $(id); if (el) el.addEventListener(type, fn); };
const cls = (id, fn) => { const el = $(id); if (el) fn(el.classList); };
export function initModal(onSave) {
  _onSave = onSave;

  on('fTitle', 'keydown', e => {
    if (e.key === 'Enter') saveEvent();
    if (e.key === 'Escape') closeModal();
  });
  on('fRepeat', 'change', () => updateRepeatDays());
  on('fSubtaskInput', 'keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const title = $('fSubtaskInput').value.trim();
    if (!title) return;
    $('fSubtaskInput').value = '';
    _subtasks.push({ id: Date.now().toString(36), title, completed: false });
    renderSubtasks();
  });
  on('btnDelete', 'click', deleteEvent);
  on('btnDeleteSeries', 'click', deleteSeries);
  on('btnDeleteFuture', 'click', deleteFutureSeries);
  on('btnCancel', 'click', closeModal);
  on('modal', 'click', e => {
    if (e.target.id === 'modal') closeModal();
  });
}

function defaultWeekday(key) {
  const d = new Date((key || dkey(S.date)) + 'T00:00:00');
  return (d.getDay() + 6) % 7;
}

function setSelectedWeekdays(days) {
  const selected = new Set((days || []).map(Number));
  $('fWeekdays').querySelectorAll('input[type="checkbox"]').forEach(input => {
    input.checked = selected.has(Number(input.value));
  });
}

function getSelectedWeekdays(key) {
  const days = [...$('fWeekdays').querySelectorAll('input[type="checkbox"]')]
    .filter(input => input.checked)
    .map(input => Number(input.value));
  return days.length ? days : [defaultWeekday(key)];
}

function updateRepeatDays(disabled = false) {
  const show = $('fRepeat').value === 'weekly';
  $('fWeekdays').classList.toggle('hidden', !show);
  $('fWeekdays').querySelectorAll('input').forEach(input => { input.disabled = disabled; });
}

function setSubtasks(items) {
  _subtasks = (items || []).map(item => ({
    ...item,
    id: item.id || Date.now().toString(36) + Math.random().toString(36).slice(2),
    title: item.title || '',
    completed: !!item.completed,
  })).filter(item => item.title.trim());
  renderSubtasks();
}

function renderSubtasks() {
  const list = $('fSubtaskList');
  list.innerHTML = '';
  if (!_subtasks.length) {
    const empty = document.createElement('div');
    empty.className = 'modal-subtask-empty';
    empty.textContent = '\u6682\u65e0\u5b50\u4efb\u52a1';
    list.appendChild(empty);
    return;
  }
  _subtasks.forEach(item => {
    const row = document.createElement('div');
    row.className = 'modal-subtask-row' + (item.completed ? ' done' : '');

    const check = document.createElement('button');
    check.type = 'button';
    check.className = 'modal-subtask-check';
    check.textContent = item.completed ? '\u2713' : '';
    check.addEventListener('click', () => {
      item.completed = !item.completed;
      renderSubtasks();
    });

    const title = document.createElement('span');
    title.textContent = item.title;

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'modal-subtask-del';
    del.textContent = '\u00d7';
    del.addEventListener('click', () => {
      _subtasks = _subtasks.filter(x => x.id !== item.id);
      renderSubtasks();
    });

    row.append(check, title, del);
    list.appendChild(row);
  });
}

export function openAddWithTime(ps, pe, key) {
  S.editId = null;
  S.editKey = key;
  S.pendingTime = { ps, pe };
  $('fTitle').value = '';
  $('fRepeat').value = '';
  $('fRepeat').disabled = false;
  setSelectedWeekdays([defaultWeekday(key)]);
  updateRepeatDays(false);
  setSubtasks([]);
  cls('btnDelete', c => c.add('hidden'));
  cls('btnDeleteSeries', c => c.add('hidden'));
  cls('btnDeleteFuture', c => c.add('hidden'));
  $('modal').classList.remove('hidden');
  setTimeout(() => $('fTitle').focus(), 40);
}

export function openEdit(id, key) {
  const ev = (S.data[key] || []).find(e => e.id === id);
  if (!ev) return;
  S.editId = id;
  S.editKey = key;
  $('fTitle').value = ev.title;
  const inSeries = !!ev.series_id;
  $('fRepeat').value = ev.repeat || '';
  $('fRepeat').disabled = inSeries;
  setSelectedWeekdays(ev.repeat_days?.length ? ev.repeat_days : [defaultWeekday(key)]);
  updateRepeatDays(inSeries);
  setSubtasks(ev.subtasks || []);
  cls('btnDelete', c => c.remove('hidden'));
  cls('btnDeleteSeries', c => c.toggle('hidden', !inSeries));
  cls('btnDeleteFuture', c => c.toggle('hidden', !inSeries));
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

  const key = S.editKey || dkey(S.date);
  const repeat = $('fRepeat').value;
  const repeatDays = repeat === 'weekly' ? getSelectedWeekdays(key) : [];
  const keepOnBaseDate = repeat !== 'weekly' || repeatDays.includes(defaultWeekday(key));
  const subtasks = _subtasks.map(item => ({ ...item, title: item.title.trim() })).filter(item => item.title);
  if (!S.data[key]) S.data[key] = [];

  let ev;
  let changedBaseDay = false;
  if (S.editId) {
    ev = S.data[key].find(e => e.id === S.editId);
    if (!ev) { closeModal(); return; }
    ev.title = title;
    ev.subtasks = subtasks;
    if (!ev.series_id) ev.repeat_days = repeatDays;
    changedBaseDay = true;
  } else {
    const { ps, pe } = S.pendingTime || { ps: '09:00', pe: '10:00' };
    ev = {
      id: Date.now().toString(36),
      title,
      ps, pe,
      as: ps,
      ae: pe,
      completed: false,
      repeat: '',
      repeat_days: repeatDays,
      series_id: '',
      subtasks,
    };
    if (keepOnBaseDate) {
      S.data[key].push(ev);
      changedBaseDay = true;
    }
  }

  const makeSeries = repeat && !ev.series_id;
  if (makeSeries) {
    ev.repeat = repeat;
    ev.repeat_days = repeatDays;
    ev.series_id = ev.id;
  }

  if (changedBaseDay) await saveDay(key);
  if (makeSeries) {
    try {
      await api.createSeries({
        series_id: ev.id,
        title: ev.title,
        ps: ev.ps,
        pe: ev.pe,
        repeat,
        repeat_days: repeatDays,
        subtasks,
        from: key,
      });
    } catch (err) {
      console.warn('[Calendar] create series failed:', err);
    }
  }
  closeModal();
  if (_onSave) await _onSave();
}

async function deleteEvent() {
  if (!S.editId) return;
  const key = S.editKey;
  S.data[key] = (S.data[key] || []).filter(e => e.id !== S.editId);
  await saveDay(key);
  closeModal();
  if (_onSave) await _onSave();
}

async function deleteFutureSeries() {
  const ev = (S.data[S.editKey] || []).find(e => e.id === S.editId);
  if (!ev?.series_id || !confirm('\u5220\u9664\u4eca\u5929\u53ca\u4ee5\u540e\u7684\u91cd\u590d\u4efb\u52a1\uff1f')) return;
  try {
    await api.deleteSeriesFrom(ev.series_id, S.editKey);
    for (const key of Object.keys(S.data)) {
      if (key >= S.editKey) S.data[key] = (S.data[key] || []).filter(x => x.series_id !== ev.series_id);
    }
  } catch (err) {
    console.warn('[Calendar] delete future series failed:', err);
  }
  closeModal();
  if (_onSave) await _onSave();
}

async function deleteSeries() {
  const ev = (S.data[S.editKey] || []).find(e => e.id === S.editId);
  if (!ev?.series_id || !confirm('\u5220\u9664\u6574\u4e2a\u91cd\u590d\u7cfb\u5217\uff1f')) return;
  try {
    await api.deleteSeries(ev.series_id);
    for (const key of Object.keys(S.data)) {
      S.data[key] = (S.data[key] || []).filter(x => x.series_id !== ev.series_id);
    }
  } catch (err) {
    console.warn('[Calendar] delete series failed:', err);
  }
  closeModal();
  if (_onSave) await _onSave();
}
