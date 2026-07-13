/** 获取指定日期的所有事件 */
export async function getDay(date) {
  const r = await fetch(`/api/events?date=${date}`);
  return r.json();
}

/** 获取 [from, to] 日期范围内的所有事件（含两端） */
export async function getRange(from, to) {
  const r = await fetch(`/api/events?from=${from}&to=${to}`);
  return r.json();
}

/** 整天替换 */
export async function putDay(date, events) {
  await fetch(`/api/events/${date}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(events),
  });
}

/** 创建周期系列（from 当天那条由 putDay 单独存，这里生成之后的实例） */
export async function createSeries(payload) {
  const r = await fetch('/api/series', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(payload),
  });
  if (!r.ok) throw new Error('create series failed');
  return r.json();
}

/** 删除整个周期系列 */
export async function deleteSeries(seriesId) {
  const r = await fetch(`/api/series/${seriesId}`, { method: 'DELETE' });
  if (!r.ok) throw new Error('delete series failed');
}

/** ?????????????? */
export async function deleteSeriesFrom(seriesId, fromDate) {
  const r = await fetch(`/api/series/${seriesId}/from/${fromDate}`, { method: 'DELETE' });
  if (!r.ok) throw new Error('delete future series failed');
}

/** 获取当日笔记（summary） */
export async function getNote(date) {
  const r = await fetch(`/api/notes/${date}`);
  return r.json();
}

/** 保存当日笔记 */
export async function putNote(date, data) {
  await fetch(`/api/notes/${date}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(data),
  });
}

/** 获取周/月目标 */

/** Get week/month summary */
export async function getPeriodSummary(type, refDate) {
  const r = await fetch('/api/period-summary/' + type + '/' + refDate);
  return r.json();
}

/** Save week/month summary */
export async function putPeriodSummary(type, refDate, summary) {
  await fetch('/api/period-summary/' + type + '/' + refDate, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ summary }),
  });
}

/** Get week/month goals */
export async function getGoals(type, refDate) {
  const r = await fetch(`/api/goals?type=${type}&ref_date=${refDate}`);
  return r.json();
}

/** 替换周/月目标 */
export async function putGoals(type, refDate, goals) {
  await fetch(`/api/goals/${type}/${refDate}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(goals),
  });
}

/** 获取单日清单 */
export async function getChecklist(date) {
  const r = await fetch(`/api/checklist?date=${date}`);
  return r.json();
}

/** 获取日期范围清单（月视图用） */
export async function getChecklistRange(from, to) {
  const r = await fetch(`/api/checklist?from=${from}&to=${to}`);
  return r.json();
}

/** 替换单日清单 */
export async function putChecklist(date, items) {
  await fetch(`/api/checklist/${date}`, {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(items),
  });
}

/** 获取应用设置 */
export async function getSettings() {
  const r = await fetch('/api/settings');
  return r.json();
}

/** 保存应用设置 */
export async function putSettings(data) {
  await fetch('/api/settings', {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(data),
  });
}

/** 获取当前数据库保存位置 */
export async function getDatabasePath() {
  const r = await fetch('/api/database-path');
  if (!r.ok) throw new Error('读取数据库路径失败');
  return r.json();
}

/** 切换数据库保存文件夹 */
export async function putDatabasePath(directory) {
  const r = await fetch('/api/database-path', {
    method:  'PUT',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ directory }),
  });
  if (!r.ok) {
    let msg = '切换数据库路径失败';
    try {
      const body = await r.json();
      msg = body.detail || msg;
    } catch {}
    throw new Error(msg);
  }
  return r.json();
}
