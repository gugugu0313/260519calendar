import { dkey, toMin, toTime, weekMon } from './utils.js';
import * as api from './api.js';
import { S, saveDay } from './state.js';
import { openEdit } from './modal.js';

const POLL_MS = 30_000;
const GRACE_MIN = 60;
const SNOOZE_MIN = 15;
const ACK_KEY = 'clender_remind_ack';
const SUMMARY_SKIP_KEY = 'calendar_summary_skip_until';
const SUMMARY_PENDING_KEY = 'calendar_summary_pending';

let _render = null;
let _active = null;
let _ov, _elIcon, _elHead, _elTitle, _elTime, _elActions;

const _ackId = (id, phase) => (phase === 'end' ? id + '#end' : id);

function _loadAck() {
  try {
    const all = JSON.parse(localStorage.getItem(ACK_KEY) || '{}');
    return new Set(all[dkey(new Date())] || []);
  } catch { return new Set(); }
}
function _saveAck(set) {
  localStorage.setItem(ACK_KEY, JSON.stringify({ [dkey(new Date())]: [...set] }));
}
function _ack(id, phase) {
  const s = _loadAck();
  s.add(_ackId(id, phase));
  _saveAck(s);
}

function _winFocus() { try { window.pywebview?.api?.reminder_focus?.(); } catch {} }
function _winRelease() { try { window.pywebview?.api?.reminder_release?.(); } catch {} }

function _buildOverlay() {
  _ov = document.createElement('div');
  _ov.className = 'remind-overlay hidden';
  _ov.innerHTML = '<div class="remind-box"><div class="remind-icon"></div><div class="remind-head"></div><div class="remind-title"></div><div class="remind-time"></div><div class="remind-actions"></div></div>';
  document.body.appendChild(_ov);
  _elIcon = _ov.querySelector('.remind-icon');
  _elHead = _ov.querySelector('.remind-head');
  _elTitle = _ov.querySelector('.remind-title');
  _elTime = _ov.querySelector('.remind-time');
  _elActions = _ov.querySelector('.remind-actions');
}

function _mkBtn(label, cls) {
  const b = document.createElement('button');
  b.className = cls;
  b.textContent = label;
  return b;
}

function _firstOpenSubtask(ev) {
  return (ev?.subtasks || []).find(item => !item.completed) || null;
}

function _coverSubtaskTime(ev, startMin, endMin) {
  if (!ev.as) ev.as = ev.ps;
  if (!ev.ae) ev.ae = ev.pe;
  if (startMin < toMin(ev.as)) ev.as = toTime(startMin);
  if (endMin > toMin(ev.ae)) ev.ae = toTime(endMin);
}

async function _completeSubtask(key, eventId, subtaskId) {
  const evs = await api.getDay(key);
  const ev = evs.find(e => e.id === eventId);
  if (!ev?.subtasks) return null;
  const item = ev.subtasks.find(x => x.id === subtaskId);
  if (!item) return ev;
  item.completed = true;
  S.data[key] = evs;
  await saveDay(key);
  if (_render) await _render();
  return ev;
}

function _show(item) {
  _active = { id: item.id, key: item.key, phase: item.phase, type: item.type, refDate: item.refDate };
  const ev = item.ev;
  _elTitle.textContent = ev?.title || '';
  _elTime.textContent = ev ? '\u8ba1\u5212 ' + ev.ps + '-' + ev.pe : '';
  _elActions.innerHTML = '';

  if (item.phase === 'summary') {
    _elIcon.textContent = item.type === 'week' ? '\u5468' : '\u6708';
    _elHead.textContent = item.type === 'week' ? '\u5fc5\u987b\u64b0\u5199\u5468\u603b\u7ed3' : '\u5fc5\u987b\u64b0\u5199\u6708\u603b\u7ed3';
    _elTitle.textContent = item.type === 'week' ? '\u8bf7\u5b8c\u6210\u672c\u5468\u603b\u7ed3' : '\u8bf7\u5b8c\u6210\u672c\u6708\u603b\u7ed3';
    _elTime.textContent = item.label || '';
    const textarea = document.createElement('textarea');
    textarea.className = 'remind-summary-input';
    textarea.rows = 5;
    textarea.placeholder = item.type === 'week' ? '\u5199\u4e0b\u672c\u5468\u590d\u76d8\u548c\u4e0b\u5468\u91cd\u70b9' : '\u5199\u4e0b\u672c\u6708\u590d\u76d8\u548c\u4e0b\u6708\u91cd\u70b9';
    const skip = _mkBtn('\u8df3\u8fc7\uff0c\u660e\u5929\u518d\u63d0\u9192', 'remind-snooze');
    const save = _mkBtn('\u4fdd\u5b58\u603b\u7ed3', 'remind-ok btn-primary');
    skip.addEventListener('click', () => {
      _skipSummary(item.type, item.refDate);
      _hide();
    });
    save.addEventListener('click', async () => {
      const summary = textarea.value.trim();
      if (!summary) {
        textarea.focus();
        return;
      }
      save.disabled = true;
      try {
        await api.putPeriodSummary(item.type, item.refDate, summary);
        _clearSummarySkip(item.type, item.refDate);
        _clearSummaryPending(item.type, item.refDate);
        _hide();
      } finally {
        save.disabled = false;
      }
    });
    _elActions.append(textarea, skip, save);
  } else if (item.phase === 'subtask') {
    _elIcon.textContent = '\u2713';
    _elHead.textContent = '\u5b50\u4efb\u52a1\u5b8c\u6210\u4e86\u5417\uff1f';
    _elTitle.textContent = item.subtask?.title || '';
    _elTime.textContent = ev ? '\u5f52\u5c5e\uff1a' + ev.title : '';
    const later = _mkBtn('\u5148\u95ee\u5f53\u524d\u4efb\u52a1', 'remind-snooze');
    const doneSubtask = _mkBtn('\u5b8c\u6210\u5b50\u4efb\u52a1', 'remind-done');
    later.addEventListener('click', () => {
      _show({ ...item, phase: 'end' });
    });
    doneSubtask.addEventListener('click', async () => {
      doneSubtask.disabled = true;
      try {
        const fresh = await _completeSubtask(item.key, item.id, item.subtask.id);
        _show({ ...item, phase: 'end', ev: fresh || ev });
      } finally {
        doneSubtask.disabled = false;
      }
    });
    _elActions.append(later, doneSubtask);
  } else if (item.phase === 'start') {
    _elIcon.textContent = '\u23f0';
    _elHead.textContent = '\u8be5\u5f00\u59cb\u8fd9\u9879\u4efb\u52a1\u4e86';
    const snooze = _mkBtn('\u7a0d\u540e ' + SNOOZE_MIN + ' \u5206\u949f', 'remind-snooze');
    const ok = _mkBtn('\u77e5\u9053\u4e86\uff0c\u73b0\u5728\u5f00\u59cb', 'remind-ok btn-primary');
    snooze.addEventListener('click', () => _shift(snooze, ev0 => {
      ev0.as = toTime(toMin(ev0.as) + SNOOZE_MIN);
      if (ev0.ae) ev0.ae = toTime(toMin(ev0.ae) + SNOOZE_MIN);
    }));
    ok.addEventListener('click', () => { _ack(_active.id, 'start'); _hide(); });
    _elActions.append(snooze, ok);
  } else {
    _elIcon.textContent = '\u2713';
    _elHead.textContent = '\u8fd9\u9879\u4efb\u52a1\u5b8c\u6210\u4e86\u5417\uff1f';
    const done = _mkBtn('\u5b8c\u6210', 'remind-done');
    const delay = _mkBtn('\u5ef6\u8fdf ' + SNOOZE_MIN + ' \u5206\u949f', 'remind-snooze');
    const subtask = _mkBtn('\u521b\u5efa\u5b50\u4efb\u52a1', 'remind-snooze');
    subtask.addEventListener('click', () => _createSubtask());
    delay.addEventListener('click', () => _shift(delay, ev0 => {
      ev0.ae = toTime(toMin(ev0.ae || ev0.pe) + SNOOZE_MIN);
    }));
    done.addEventListener('click', () => {
      _shift(done, ev0 => { ev0.completed = true; });
    });
    _elActions.append(done, delay, subtask);
  }

  _ov.classList.remove('hidden');
  _winFocus();
}

function _hide() {
  _ov.classList.add('hidden');
  _active = null;
  _winRelease();
}

async function _shift(btn, mutate) {
  if (!_active) return;
  const { id, key } = _active;
  btn.disabled = true;
  try {
    const evs = await api.getDay(key);
    const ev = evs.find(e => e.id === id);
    if (ev) {
      mutate(ev);
      S.data[key] = evs;
      await saveDay(key);
      if (_render) await _render();
    }
  } catch (err) {
    console.warn('[Calendar] reminder failed:', err);
  } finally {
    btn.disabled = false;
    _hide();
  }
}

async function _createSubtask() {
  if (!_active) return;
  const { id, key } = _active;
  const title = window.prompt('\u5b50\u4efb\u52a1\u540d\u79f0');
  if (!title || !title.trim()) return;
  try {
    const evs = await api.getDay(key);
    const ev = evs.find(e => e.id === id);
    if (!ev) return;
    if (!Array.isArray(ev.subtasks)) ev.subtasks = [];
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = Math.max(nowMin - 30, 0);
    const endMin = Math.min(nowMin + 30, 1439);
    ev.subtasks.push({
      id: Date.now().toString(36),
      title: title.trim(),
      completed: false,
      ps: toTime(startMin),
      pe: toTime(Math.max(endMin, startMin + 15)),
    });
    _coverSubtaskTime(ev, startMin, Math.max(endMin, startMin + 15));
    S.data[key] = evs;
    await saveDay(key);
    if (_render) await _render();
    _hide();
  } catch (err) {
    console.warn('[Calendar] create subtask failed:', err);
  }
}

async function _modifyPlan() {
  if (!_active) return;
  const { id, key } = _active;
  _ack(id, 'end');
  try { S.data[key] = await api.getDay(key); } catch {}
  _hide();
  openEdit(id, key);
}

function _monthStart(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function _monthEnd(d) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}
function _addDays(d, n) {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}
function _summarySkipMap() {
  try { return JSON.parse(localStorage.getItem(SUMMARY_SKIP_KEY) || '{}'); } catch { return {}; }
}
function _summaryPendingMap() {
  try { return JSON.parse(localStorage.getItem(SUMMARY_PENDING_KEY) || '{}'); } catch { return {}; }
}
function _summaryKey(type, refDate) {
  return type + '|' + refDate;
}
function _setSummaryPending(type, refDate) {
  const all = _summaryPendingMap();
  all[_summaryKey(type, refDate)] = true;
  localStorage.setItem(SUMMARY_PENDING_KEY, JSON.stringify(all));
}
function _clearSummaryPending(type, refDate) {
  const all = _summaryPendingMap();
  delete all[_summaryKey(type, refDate)];
  localStorage.setItem(SUMMARY_PENDING_KEY, JSON.stringify(all));
}
function _isSummarySkipped(type, refDate) {
  const until = _summarySkipMap()[_summaryKey(type, refDate)];
  return until && dkey(new Date()) < until;
}
function _skipSummary(type, refDate) {
  const all = _summarySkipMap();
  all[_summaryKey(type, refDate)] = dkey(_addDays(new Date(), 1));
  localStorage.setItem(SUMMARY_SKIP_KEY, JSON.stringify(all));
}
function _clearSummarySkip(type, refDate) {
  const all = _summarySkipMap();
  delete all[_summaryKey(type, refDate)];
  localStorage.setItem(SUMMARY_SKIP_KEY, JSON.stringify(all));
}
async function _missingSummary(type, refDate) {
  if (_isSummarySkipped(type, refDate)) return false;
  try {
    const res = await api.getPeriodSummary(type, refDate);
    return !(res.summary || '').trim();
  } catch { return false; }
}
async function _summaryCandidate(now) {
  if (now.getDay() === 0) {
    const refDate = dkey(weekMon(now));
    if (await _missingSummary('week', refDate)) {
      return { id: 'summary-week-' + refDate, phase: 'summary', type: 'week', refDate, label: refDate };
    }
  } else {
    const prevWeek = weekMon(_addDays(now, -7));
    const refDate = dkey(prevWeek);
    if (await _missingSummary('week', refDate)) {
      return { id: 'summary-week-' + refDate, phase: 'summary', type: 'week', refDate, label: refDate };
    }
  }

  const pending = _summaryPendingMap();
  for (const key of Object.keys(pending)) {
    const [type, refDate] = key.split('|');
    if (type !== 'month') continue;
    if (_isSummarySkipped('month', refDate)) continue;
    if (await _missingSummary('month', refDate)) {
      return { id: 'summary-month-' + refDate, phase: 'summary', type: 'month', refDate, label: refDate.slice(0, 7) };
    }
    _clearSummaryPending('month', refDate);
  }

  const todayKey = dkey(now);
  const thisMonth = _monthStart(now);
  if (todayKey === dkey(_monthEnd(now))) {
    const refDate = dkey(thisMonth);
    _setSummaryPending('month', refDate);
    if (await _missingSummary('month', refDate)) {
      return { id: 'summary-month-' + refDate, phase: 'summary', type: 'month', refDate, label: refDate.slice(0, 7) };
    }
    if (!_isSummarySkipped('month', refDate)) _clearSummaryPending('month', refDate);
  }
  return null;
}

async function _tick() {
  if (_active) return;
  let evs;
  const now = new Date();
  const key = dkey(now);
  try { evs = await api.getDay(key); } catch { return; }

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ack = _loadAck();
  let best = null;
  for (const e of evs) {
    if (e.completed || e.deleted) continue;
    const sM = toMin(e.as);
    const eM = toMin(e.ae || e.pe);
    let cand = null;
    if (nowMin >= eM && nowMin - eM <= GRACE_MIN && !ack.has(_ackId(e.id, 'end'))) {
      const subtask = _firstOpenSubtask(e);
      cand = { id: e.id, key, phase: subtask ? 'subtask' : 'end', ev: e, subtask, at: eM };
    } else if (nowMin >= sM && nowMin < eM && nowMin - sM <= GRACE_MIN && !ack.has(_ackId(e.id, 'start'))) {
      cand = { id: e.id, key, phase: 'start', ev: e, at: sM };
    }
    if (cand && (!best || cand.at < best.at)) best = cand;
  }
  if (best) {
    _show(best);
    return;
  }

  const summary = await _summaryCandidate(now);
  if (summary) _show(summary);
}

export function initReminder(renderCb) {
  _render = renderCb;
  _buildOverlay();
  _tick();
  setInterval(_tick, POLL_MS);
}
