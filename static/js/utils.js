export const TOTAL_MIN = 1440;
export const WDAYS = ['周一','周二','周三','周四','周五','周六','周日'];

export function p2(n) { return String(n).padStart(2, '0'); }

export function dkey(d) {
  return `${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}`;
}

export function toMin(t) {
  if (!t) return 0;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function toTime(m) {
  m = Math.min(Math.max(Math.round(m), 0), TOTAL_MIN - 1);
  return `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
}

/** 对齐到 15 分钟整 */
export function snap(y) {
  return Math.round(Math.max(0, Math.min(y, TOTAL_MIN)) / 15) * 15;
}

export function addDays(d, n) {
  const r = new Date(d);
  r.setDate(d.getDate() + n);
  return r;
}

export function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth()    === b.getMonth()    &&
         a.getDate()     === b.getDate();
}

/** 返回包含 d 的周一 00:00:00 */
export function weekMon(d) {
  const day  = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const mon  = new Date(d);
  mon.setDate(d.getDate() + diff);
  mon.setHours(0, 0, 0, 0);
  return mon;
}

export function escH(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 每小时一个整点刻度（文字仅整点数字）；offMin 为视图起始偏移，跳过被压缩的小时 */
export function makeTimeLabels(colEl, offMin = 0) {
  for (let h = 0; h < 24; h++) {
    const min = h * 60;
    if (min < offMin) continue;
    const el = document.createElement('div');
    el.className  = 'time-label';
    el.style.top  = `${min - offMin}px`;
    el.textContent = `${h}`;
    colEl.appendChild(el);
  }
}
