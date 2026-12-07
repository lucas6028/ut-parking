/* Pure rules for the visitor parking application page. No DOM, no storage. Dates are local Date objects. */

const WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];

export function normalizePlate(input) {
  let s = String(input ?? '');
  s = s.replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  s = s.replace(/[　\s]+/g, '');
  s = s.replace(/[‐-―−－ー]/g, '-');
  s = s.toUpperCase();
  if (!s.includes('-')) {
    const bounds = [];
    for (let i = 1; i < s.length; i++) {
      const a = /[A-Z]/.test(s[i - 1]) ? 'L' : /[0-9]/.test(s[i - 1]) ? 'D' : '';
      const b = /[A-Z]/.test(s[i]) ? 'L' : /[0-9]/.test(s[i]) ? 'D' : '';
      if (a && b && a !== b) bounds.push(i);
    }
    if (bounds.length === 1) s = `${s.slice(0, bounds[0])}-${s.slice(bounds[0])}`;
  }
  return s;
}

export function validatePlate(p) {
  const s = String(p ?? '');
  if (!s) return '請輸入車號，例如 ABC-1234。';
  const bad = '車號格式不正確：英文與數字之間需有「-」，例如 ABC-1234 或 1234-AB。';
  if (!/^[A-Z0-9]{2,4}-[A-Z0-9]{2,4}$/.test(s)) return bad;
  const alnum = s.replace('-', '');
  if (alnum.length < 5 || alnum.length > 7) return bad;
  if (!/[A-Z]/.test(alnum) || !/[0-9]/.test(alnum)) return bad;
  return null;
}

export function normalizePhone(s) {
  return String(s ?? '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/\D/g, '');
}
export function validatePhone(p) {
  return /^09\d{8}$/.test(normalizePhone(p)) ? null : '請輸入 10 碼手機號碼，例如 0912-345-678。';
}
export function formatPhone(p) {
  const d = normalizePhone(p);
  return d.length === 10 ? `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}` : d;
}
export function maskPhone(p) {
  const d = normalizePhone(p);
  return d.length === 10 ? `${d.slice(0, 4)}-***-${d.slice(7)}` : d;
}

export function rocDate(d) {
  return `${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日（${WEEKDAY[d.getDay()]}）`;
}

const pad = (n) => String(n).padStart(2, '0');
/** Local 'YYYY-MM-DD'. */
export function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Move n working days (Sat/Sun skipped); negative n goes back. Returns a new local Date at 00:00. */
export function addWorkingDays(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  while (left > 0) {
    d.setDate(d.getDate() + step);
    const w = d.getDay();
    if (w !== 0 && w !== 6) left--;
  }
  return d;
}

export function deadlineFor(eventDate) {
  return addWorkingDays(eventDate, -2);
}

export function demoEventDate(today) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 10);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
}

export function validateTimes(enter, leave) {
  const re = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!re.test(String(enter ?? ''))) return '請輸入預計進入時間。';
  if (!re.test(String(leave ?? ''))) return '請輸入預計離開時間。';
  const m = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  if (m(leave) <= m(enter)) return '預計離開時間必須晚於進入時間。';
  return null;
}
