// 任务提醒：两种——
//  · 开始(start)：到 as 弹"该开始了"，可"知道了"或"稍后15分钟"(只后移实际 as/ae，计划不动)。
//  · 结束(end)  ：到 ae 弹"完成了吗"，可"完成"(置 completed 变绿)/"延迟15分钟"(只后移 ae)/"修改计划"(开编辑弹窗)。
// 持久遮罩(只能点按钮)，桌面端把窗口抢到最前。
import { dkey, toMin, toTime } from './utils.js';
import * as api from './api.js';
import { S, saveDay } from './state.js';
import { openEdit } from './modal.js';

const POLL_MS    = 30_000;  // 轮询间隔
const GRACE_MIN  = 60;      // 到点后多少分钟内仍补提醒；防止迟开 app 时历史任务刷屏（可调）
const SNOOZE_MIN = 15;      // "稍后/延迟" 一次后移的分钟数
const ACK_KEY    = 'clender_remind_ack';

let _render = null;         // 改动后刷新网格的回调
let _active = null;         // { id, key, phase } 当前弹出的（同一时刻只弹一个）
let _ov, _elIcon, _elHead, _elTitle, _elTime, _elActions;

const _ackId = (id, phase) => (phase === 'end' ? id + '#end' : id);

/** 已确认的提醒 id 集合：{ "YYYY-MM-DD": [...] }，只保留今天 */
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

// ── pywebview：把窗口抢到最前 / 解除置顶（非桌面端静默 no-op）──
function _winFocus()   { try { window.pywebview?.api?.reminder_focus?.();   } catch {} }
function _winRelease() { try { window.pywebview?.api?.reminder_release?.(); } catch {} }

function _buildOverlay() {
  _ov = document.createElement('div');
  _ov.className = 'remind-overlay hidden';
  _ov.innerHTML = `
    <div class="remind-box">
      <div class="remind-icon"></div>
      <div class="remind-head"></div>
      <div class="remind-title"></div>
      <div class="remind-time"></div>
      <div class="remind-actions"></div>
    </div>`;
  document.body.appendChild(_ov);
  _elIcon    = _ov.querySelector('.remind-icon');
  _elHead    = _ov.querySelector('.remind-head');
  _elTitle   = _ov.querySelector('.remind-title');
  _elTime    = _ov.querySelector('.remind-time');
  _elActions = _ov.querySelector('.remind-actions');
  // 持久：不绑 ESC、点遮罩不关闭，只能点按钮
}

function _mkBtn(label, cls) {
  const b = document.createElement('button');
  b.className   = cls;
  b.textContent = label;
  return b;
}

function _show(item) {
  _active = { id: item.id, key: item.key, phase: item.phase };
  const ev = item.ev;
  _elTitle.textContent = ev.title;
  _elTime.textContent  = `计划 ${ev.ps}–${ev.pe}`;
  _elActions.innerHTML = '';

  if (item.phase === 'start') {
    _elIcon.textContent = '⏰';
    _elHead.textContent = '该开始这项任务了';
    const snooze = _mkBtn(`稍后 ${SNOOZE_MIN} 分钟`, 'remind-snooze');
    const ok     = _mkBtn('知道了，现在开始', 'remind-ok btn-primary');
    snooze.addEventListener('click', () => _shift(snooze, ev0 => {
      ev0.as = toTime(toMin(ev0.as) + SNOOZE_MIN);          // 只后移实际，计划不动
      if (ev0.ae) ev0.ae = toTime(toMin(ev0.ae) + SNOOZE_MIN);
    }));
    ok.addEventListener('click', () => { _ack(_active.id, 'start'); _hide(); });
    _elActions.append(snooze, ok);
  } else {
    _elIcon.textContent = '✅';
    _elHead.textContent = '这项任务完成了吗？';
    const edit  = _mkBtn('修改计划', 'remind-snooze');
    const delay = _mkBtn(`延迟 ${SNOOZE_MIN} 分钟`, 'remind-snooze');
    const done  = _mkBtn('完成', 'remind-done');
    edit.addEventListener('click', () => _modifyPlan());
    delay.addEventListener('click', () => _shift(delay, ev0 => {
      ev0.ae = toTime(toMin(ev0.ae || ev0.pe) + SNOOZE_MIN);  // 只后移实际结束，计划不动
    }));
    done.addEventListener('click', () => _shift(done, ev0 => { ev0.completed = true; }));
    _elActions.append(edit, delay, done);
  }

  _ov.classList.remove('hidden');
  _winFocus();
}

function _hide() {
  _ov.classList.add('hidden');
  _active = null;
  _winRelease();
}

/** 取今天事件、按 id 改一改、走 saveDay 存回、刷新网格；失败静默 */
async function _shift(btn, mutate) {
  if (!_active) return;
  const { id } = _active;
  btn.disabled = true;
  try {
    const key = dkey(new Date());
    const evs = await api.getDay(key);
    const ev  = evs.find(e => e.id === id);
    if (ev) {
      mutate(ev);
      // 经 saveDay → autoShift：后移导致实际重叠时，后面的任务依次顺延
      // 并保留各自时长；后面空闲则不动
      S.data[key] = evs;
      await saveDay(key);
      if (_render) await _render();
    }
  } catch (err) {
    console.warn('[Calendar] 提醒处理失败:', err);
  } finally {
    btn.disabled = false;
    _hide();   // 关闭；如只是后移，到新时间会再弹
  }
}

/** "修改计划"：ack 本次结束提醒(不再纠缠) → 关遮罩 → 打开该任务编辑弹窗 */
async function _modifyPlan() {
  if (!_active) return;
  const { id, key } = _active;
  _ack(id, 'end');
  try {
    S.data[key] = await api.getDay(key);   // 确保 openEdit 能在 S.data 找到该事件
  } catch { /* 仍尝试打开 */ }
  _hide();
  openEdit(id, key);
}

async function _tick() {
  if (_active) return;                      // 上一个提醒没处理完，不叠加
  let evs;
  try {
    evs = await api.getDay(dkey(new Date()));
  } catch { return; }                       // 服务没起来等下一轮
  const key    = dkey(new Date());
  const now    = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ack    = _loadAck();

  let best = null;   // 取最早到点的那个
  for (const e of evs) {
    if (e.completed || e.deleted) continue;
    const sM = toMin(e.as);
    const eM = toMin(e.ae || e.pe);
    let cand = null;
    if (nowMin >= eM && nowMin - eM <= GRACE_MIN && !ack.has(_ackId(e.id, 'end'))) {
      cand = { id: e.id, key, phase: 'end', ev: e, at: eM };
    } else if (
      nowMin >= sM && nowMin < eM &&
      nowMin - sM <= GRACE_MIN && !ack.has(_ackId(e.id, 'start'))
    ) {
      cand = { id: e.id, key, phase: 'start', ev: e, at: sM };
    }
    if (cand && (!best || cand.at < best.at)) best = cand;
  }
  if (best) _show(best);
}

/** app.js 初始化时调用，renderCb 用于改动后刷新网格 */
export function initReminder(renderCb) {
  _render = renderCb;
  _buildOverlay();
  _tick();
  setInterval(_tick, POLL_MS);
}
