export const uid = () => Math.random().toString(36).slice(2, 10);

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function formatTime(t: number): string {
  if (!Number.isFinite(t)) return '0:00.0';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export const isActive = (item: { start: number; end: number }, t: number) => t >= item.start && t <= item.end;
