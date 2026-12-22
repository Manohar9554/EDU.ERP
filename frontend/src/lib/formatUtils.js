const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Formats a date string or Date instance using abbreviated month names (e.g. "22 Dec 2026").
 * Parses YYYY-MM-DD directly so DATE values never shift across local timezones.
 */
export function formatShortDate(value) {
  if (value == null || value === '') return '—';

  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = DATE_ONLY_RE.exec(trimmed);
    if (match) {
      const year = Number(match[1]);
      const monthIdx = Number(match[2]) - 1;
      const day = Number(match[3]);
      if (monthIdx >= 0 && monthIdx < 12 && day >= 1 && day <= 31) {
        return `${day} ${SHORT_MONTHS[monthIdx]} ${year}`;
      }
    }
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.getDate()} ${SHORT_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

/**
 * Formats a timestamp as "22 Dec 2026, 3:56 pm" using abbreviated month names.
 */
export function formatShortDateTime(value) {
  if (value == null || value === '') return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const time = date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${formatShortDate(date)}, ${time}`;
}
