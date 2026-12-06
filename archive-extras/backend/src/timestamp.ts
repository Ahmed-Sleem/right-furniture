/**
 * Parses an explicitly offset ISO timestamp without accepting JavaScript's
 * calendar rollover (for example, February 30 becoming a March date).
 * Callers still own their context-specific future/range rules.
 */
const STRICT_EXPLICIT_OFFSET_TIMESTAMP = /^(?<year>[1-9]\d{3})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>[01]\d|2[0-3]):(?<minute>[0-5]\d)(?::(?<second>[0-5]\d)(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;

/** Returns an instant only when both the ISO syntax and civil calendar date are valid. */
export function parseStrictExplicitOffsetTimestamp(value: string): Date | undefined {
  const match = STRICT_EXPLICIT_OFFSET_TIMESTAMP.exec(value);
  if (match?.groups === undefined) return undefined;

  const year = Number(match.groups.year);
  const month = Number(match.groups.month);
  const day = Number(match.groups.day);
  if (month < 1 || month > 12 || day < 1) return undefined;

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return undefined;

  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? undefined : timestamp;
}
