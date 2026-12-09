export function ProgressBar({ label, value, compact = false }: { label: string; value?: number; compact?: boolean }) {
  const percent = value === undefined ? undefined : Math.floor(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={compact ? 'task-progress compact' : 'task-progress'}>
      <div className="task-progress-label">
        <span>{label}</span>
        {percent !== undefined && <span aria-hidden="true">{percent} %</span>}
      </div>
      <progress aria-label={label} max={100} value={percent} />
    </div>
  );
}
