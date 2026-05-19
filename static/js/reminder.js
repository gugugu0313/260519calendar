// 任务开始提醒：到点弹持久遮罩，桌面端把窗口抢到最前；
// "稍后" 每点一次把任务整体后移 15 分钟（再点再 +15），到新时间再提醒。
import { dkey, toMin, toTime } from './utils.js';
import * as api from './api.js';

const POLL_MS    = 30_000;  // 轮询间隔
const GRACE_MIN  = 60;      // 开始后多少分钟内仍提醒；防止迟开 app 时历史任务刷屏（可调）
const SNOOZE_MIN = 15;      // "稍后" 一次后移的分钟数
const ACK_KEY    = 'clender_remind_ack';

let _render   = null;       // 顺延后刷新网格的回调
let _activeId = null;       // 当前弹出的事件 id（同一时刻只弹一个）
let _ov, _elTitle, _elTime, _btnOk, _btnSnooze;

/** 已点过"知道了"的事件：{ "YYYY-MM-DD": ["id", ...] }，只保留今天 */
function _loadAck() {
  try {
    const all = JSON.parse(localStorage.getItem(ACK_KEY) || '{}');
    return new Set(all[dkey(new Date())] || []);
  } catch { return new Set(); }
}
function _saveAck(set) {
  localStorage.setItem(ACK_KEY, JSON.stringify({ [dkey(new Date())]: [...set] }));
}

// ── pywebview：把窗口抢到最前 / 解除置顶（非桌面端静默 no-op）──
function _winFocus()   { try { window.pywebview?.api?.reminder_focus?.();   } catch {} }
function _winRelease() { try { window.pywebview?.api?.reminder_release?.(); } catch {} }

function _buildOverlay() {
  _ov = document.createElement('div');
  _ov.className = 'remind-overlay hidden';
  _ov.innerHTML = `
    <div class="remind-box">
      <div class="remind-icon">⏰</div>
      <div class="remind-head">该开始这项任务了</div>
      <div class="remind-title"></div>
      <div class="remind-time"></div>
      <div class="remind-actions">
        <button class="remind-snooze">稍后 ${SNOOZE_MIN} 分钟</button>
        <button class="remind-ok btn-primary">知道了，现在开始</button>
      </div>
    </div>`;
  document.body.appendChild(_ov);
  _elTitle   = _ov.querySelector('.remind-title');
  _elTime    = _ov.querySelector('.remind-time');
  _btnOk     = _ov.querySelector('.remind-ok');
  _btnSnooze = _ov.querySelector('.remind-snooze');
  _btnOk.addEventListener('click', _onAck);
  _btnSnooze.addEventListener('click', _onSnooze);
  // 持久：不绑 ESC、点遮罩不关闭，只能点按钮
}

function _show(ev) {
  _activeId = ev.id;
  _elTitle.textContent = ev.title;
  _elTime.textContent  = `计划 ${ev.ps}–${ev.pe}`;
  _ov.classList.remove('hidden');
  _winFocus();
}

function _hide() {
  _ov.classList.add('hidden');
  _activeId = null;
  _winRelease();
}

function _onAck() {
  if (!_activeId) return;
  const ack = _loadAck();
  ack.add(_activeId);
  _saveAck(ack);
  _hide();
}

async function _onSnooze() {
  const id = _activeId;
  if (!id) return;
  _btnSnooze.disabled = true;
  try {
    const key = dkey(new Date());
    const evs = await api.getDay(key);
    const ev  = evs.find(e => e.id === id);
    if (ev) {
      const push = t => toTime(toMin(t) + SNOOZE_MIN);
      ev.ps = push(ev.ps);
      ev.pe = push(ev.pe);
      ev.as = push(ev.as);
      if (ev.ae) ev.ae = push(ev.ae);
      await api.putDay(key, evs);
      if (_render) await _render();   // 网格里把任务整体下移
    }
  } catch (err) {
    console.warn('[Calendar] 顺延失败:', err);
  } finally {
    _btnSnooze.disabled = false;
    _hide();   // 关闭；任务已整体后移，到新时间会再弹（再点一次再 +15）
  }
}

async function _tick() {
  if (_activeId) return;                 // 上一个提醒没处理完，不叠加
  let evs;
  try {
    evs = await api.getDay(dkey(new Date()));
  } catch { return; }                    // 服务没起来等下一轮
  const now    = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const ack    = _loadAck();
  const due = evs
    .filter(e => !e.completed && !ack.has(e.id))
    .filter(e => {
      const d = nowMin - toMin(e.as);    // 已到点且在补提醒窗口内
      return d >= 0 && d <= GRACE_MIN;
    })
    .sort((a, b) => toMin(a.as) - toMin(b.as));
  if (due.length) _show(due[0]);
}

/** app.js 初始化时调用，renderCb 用于顺延后刷新网格 */
export function initReminder(renderCb) {
  _render = renderCb;
  _buildOverlay();
  _tick();
  setInterval(_tick, POLL_MS);
}
