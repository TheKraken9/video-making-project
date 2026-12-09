import { useRef, type ReactNode } from 'react';

export function MediaActions({ name, children }: { name: string; children: ReactNode }) {
  const container = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  function close(restoreFocus: boolean) {
    if (container.current) container.current.open = false;
    if (restoreFocus) trigger.current?.focus();
  }

  return <details ref={container} className="media-actions"
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) close(false); }}
    onKeyDown={(event) => { if (event.key === 'Escape' && container.current?.open) { event.stopPropagation(); close(true); } }}>
    <summary ref={trigger} aria-label={`Actions pour ${name}`}>···</summary>
    <div className="media-actions-popover" onClick={(event) => {
      if ((event.target as HTMLElement).closest('button:not(:disabled)')) close(true);
    }}>{children}</div>
  </details>;
}
