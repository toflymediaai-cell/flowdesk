// Shared helpers for the Holidays section and the dashboard Holidays card.
//
// The server stores ONE Holiday document per calendar date; a multi-day holiday
// (e.g. 6th–11th) is simply several documents sharing a `groupId`. These helpers
// fold them back into a single entry for display.

const IST = 'Asia/Kolkata';

/** Today as YYYY-MM-DD in IST */
export const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: IST });

/** Last day of NEXT month (IST) — the furthest date admins can pick */
export const maxSelectableDate = () => {
  const [y, m] = todayStr().split('-').map(Number); // m is 1-based
  return new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
};

const parse = (s) => new Date(`${s}T00:00:00`);

export const fmtDate = (s) =>
  parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

export const fmtShort = (s) => parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** "Fri, 6 Nov 2026" or "6 Nov – 11 Nov 2026" */
export const fmtRange = (start, end) => {
  if (!end || start === end) return fmtDate(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${sameYear ? fmtShort(start) : `${fmtShort(start)} ${start.slice(0, 4)}`} – ${fmtShort(end)} ${end.slice(0, 4)}`;
};

/**
 * Dates a start→end selection will actually cover. Mirrors the server: a real
 * range skips Sundays (already off), a single day is always kept.
 */
export const expandRange = (start, end) => {
  if (!start) return [];
  const last = end || start;
  if (last < start) return [];
  if (start === last) return [start];
  const out = [];
  const cur = new Date(`${start}T00:00:00Z`);
  const stop = new Date(`${last}T00:00:00Z`);
  while (cur <= stop) {
    if (cur.getUTCDay() !== 0) out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
};

export const sundaysInRange = (start, end) => {
  if (!start || !end || end < start || start === end) return 0;
  let n = 0;
  const cur = new Date(`${start}T00:00:00Z`);
  const stop = new Date(`${end}T00:00:00Z`);
  while (cur <= stop) {
    if (cur.getUTCDay() === 0) n += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return n;
};

export const daysBetween = (a, b) =>
  Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000);

/** Folds per-date holiday docs into one entry per holiday, sorted by start date */
export const groupHolidays = (list = []) => {
  const map = new Map();
  for (const h of list) {
    const key = h.groupId || h._id;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(h);
  }
  return [...map.entries()]
    .map(([key, items]) => {
      const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
      const first = sorted[0];
      return {
        key,
        id: first._id,
        name: first.name,
        label: first.label || '',
        dates: sorted.map((s) => s.date),
        startDate: first.date,
        endDate: sorted[sorted.length - 1].date,
        count: sorted.length,
        isRange: sorted.length > 1,
      };
    })
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
};

/** 'ongoing' | 'upcoming' | 'past' relative to today (IST) */
export const holidayState = (g, today = todayStr()) => {
  if (g.endDate < today) return 'past';
  if (g.startDate > today) return 'upcoming';
  return 'ongoing';
};