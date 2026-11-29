import { useEffect, useState } from 'react';

type Theme = 'auto' | 'light' | 'dark';
const KEY = 'monteur.theme';

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === 'light' || t === 'dark' ? t : 'auto';
  } catch {
    return 'auto';
  }
}

/** Clair / Sombre / Auto (suit le système). Le choix est mémorisé dans le navigateur. */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* stockage indisponible : le choix vaut pour cette session */
    }
  }, [theme]);

  const options: { value: Theme; label: string; title: string }[] = [
    { value: 'light', label: '☀', title: 'Mode clair' },
    { value: 'dark', label: '☾', title: 'Mode sombre' },
    { value: 'auto', label: 'Auto', title: 'Suivre le réglage du système' },
  ];

  return (
    <div className={`theme-toggle ${className}`} role="radiogroup" aria-label="Thème">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={theme === o.value} title={o.title} className={theme === o.value ? 'on' : ''} onClick={() => setTheme(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
