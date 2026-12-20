// Conservative parser for the common subset of OSM `opening_hours`.
//
// Supported: "24/7", day selectors (Mo, Mo-Fr, Mo,We,Fr), "off"/"closed",
// one or more HH:MM-HH:MM ranges per rule, overnight ranges (18:00-02:00),
// and ";" separated rules. Anything else (PH, sunrise/sunset, month or week
// selectors, comments, open-ended "+", overlapping rules for a day, ...)
// yields { state: "unknown" } — we never guess open/closed.

const DAY_INDEX = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };
const DAY = "(?:Mo|Tu|We|Th|Fr|Sa|Su)";
const RULE_RE = new RegExp(
  `^(?:(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)\\s+)?` +
    `(off|closed|\\d{1,2}:\\d{2}\\s*-\\s*\\d{1,2}:\\d{2}` +
    `(?:\\s*,\\s*\\d{1,2}:\\d{2}\\s*-\\s*\\d{1,2}:\\d{2})*)$`,
  "i",
);

const UNKNOWN = Object.freeze({ state: "unknown", closesAt: null, opensAt: null, opensDayOffset: null });

function parseTime(text, { allow24 = false } = {}) {
  const [h, m] = text.split(":").map(Number);
  if (m > 59 || h > (allow24 ? 24 : 23) || (h === 24 && m !== 0)) return null;
  return h * 60 + m;
}

function formatMinutes(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function expandDays(selector) {
  if (!selector) return [0, 1, 2, 3, 4, 5, 6];
  const days = new Set();
  for (const part of selector.split(",")) {
    const [from, to] = part.trim().split("-").map((d) => DAY_INDEX[d[0].toUpperCase() + d[1].toLowerCase()]);
    if (from === undefined || (part.includes("-") && to === undefined)) return null;
    if (to === undefined) {
      days.add(from);
    } else {
      // Walk forward from `from` to `to`, wrapping around the week.
      for (let d = from; ; d = (d + 1) % 7) {
        days.add(d);
        if (d === to) break;
      }
    }
  }
  return [...days];
}

/**
 * Parse into a week array: index 0=Sunday..6=Saturday, each entry null
 * (unspecified), [] (closed), or [[startMin, endMin], ...] where endMin
 * may exceed 1440 for overnight ranges. Returns null if unparseable.
 */
export function parseOpeningHours(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (text === "24/7") return Array.from({ length: 7 }, () => [[0, 1440]]);

  const week = Array.from({ length: 7 }, () => null);
  for (const rawRule of text.split(";")) {
    const rule = rawRule.trim();
    if (!rule) return null;
    const match = RULE_RE.exec(rule);
    if (!match) return null;
    const days = expandDays(match[1]);
    if (!days) return null;

    let intervals;
    if (/^(off|closed)$/i.test(match[2])) {
      intervals = [];
    } else {
      intervals = [];
      for (const range of match[2].split(",")) {
        const [startText, endText] = range.split("-").map((s) => s.trim());
        const start = parseTime(startText);
        let end = parseTime(endText, { allow24: true });
        if (start === null || end === null) return null;
        if (end <= start) end += 1440; // overnight, e.g. 18:00-02:00
        intervals.push([start, end]);
      }
    }

    for (const day of days) {
      if (week[day] !== null) return null; // overlapping rules: don't guess
      week[day] = intervals;
    }
  }
  return week;
}

/**
 * Evaluate opening hours at `date` (interpreted in the date's local time;
 * callers pass a date shifted to the user's timezone).
 * Returns { state: "open"|"closed"|"unknown", closesAt, opensAt, opensDayOffset }
 * with times as "HH:MM" strings.
 */
export function evaluateOpeningHours(value, date = new Date()) {
  const week = parseOpeningHours(value);
  if (!week) return { ...UNKNOWN };

  const day = date.getDay();
  const minutes = date.getHours() * 60 + date.getMinutes();

  // Still open from yesterday's overnight range?
  const yesterday = week[(day + 6) % 7];
  if (yesterday) {
    for (const [start, end] of yesterday) {
      if (end > 1440 && minutes + 1440 < end) {
        return { state: "open", closesAt: formatMinutes(end), opensAt: null, opensDayOffset: null };
      }
    }
  }

  const today = week[day];
  if (today === null) return { ...UNKNOWN };

  for (const [start, end] of today) {
    if (minutes >= start && minutes < Math.min(end, 1440)) {
      return { state: "open", closesAt: formatMinutes(end), opensAt: null, opensDayOffset: null };
    }
    if (end > 1440 && minutes >= start) {
      return { state: "open", closesAt: formatMinutes(end), opensAt: null, opensDayOffset: null };
    }
  }

  // Closed now. Find the next opening, stopping at the first unspecified
  // day (beyond which we honestly don't know).
  for (let offset = 0; offset <= 7; offset++) {
    const intervals = week[(day + offset) % 7];
    if (intervals === null) break;
    const starts = intervals
      .map(([start]) => start)
      .filter((start) => offset > 0 || start > minutes)
      .sort((a, b) => a - b);
    if (starts.length > 0) {
      return {
        state: "closed",
        closesAt: null,
        opensAt: formatMinutes(starts[0]),
        opensDayOffset: offset,
      };
    }
  }
  return { state: "closed", closesAt: null, opensAt: null, opensDayOffset: null };
}
