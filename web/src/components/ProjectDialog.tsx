import { useEffect, useId, useRef, type ReactNode } from 'react';

export function ProjectDialog({ title, subtitle, onClose, children }: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subtitleId = useId();

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  return (
    <dialog ref={dialog} className="project-dialog" aria-labelledby={titleId} aria-describedby={subtitle ? subtitleId : undefined}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="project-dialog-header">
        <div>
          <h2 id={titleId}>{title}</h2>
          {subtitle && <p id={subtitleId}>{subtitle}</p>}
        </div>
        <button type="button" className="ghost dialog-close" aria-label="Fermer" onClick={onClose}>×</button>
      </header>
      {children}
    </dialog>
  );
}
