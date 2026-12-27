// Subtract local date ordinals so DST and the time of day cannot change the count.
function calendarDay(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function getDurationDays(
  createdAt?: string | null,
  endedAt?: string | null,
  status?: string | null,
  today = new Date(),
): number | null {
  if (!createdAt) return null;
  // Some public lists expose only the end timestamp. An explicit status takes precedence.
  const ended = status == null ? Boolean(endedAt) : status === "ended";
  const through = ended ? endedAt : today;
  if (!through) return null;
  const days = calendarDay(through) - calendarDay(createdAt) + 1;
  return Number.isFinite(days) ? Math.max(1, days) : null;
}
