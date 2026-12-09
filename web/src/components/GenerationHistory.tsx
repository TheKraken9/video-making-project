import { useEffect, useState } from 'react';
import { generationFileUrl, listGenerations } from '../api';
import type { Generation } from '../types';
import { MediaThumbnail } from './MediaThumbnail';

const formatHour = (value: string) => new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export interface ArchivePreview { title: string; source: string; url: string; download: string }

export function GenerationHistory({ visible, onPreview }: { visible: boolean; onPreview: (preview: ArchivePreview) => void }) {
  const [items, setItems] = useState<Generation[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const records = await listGenerations();
        if (!mounted) return;
        setItems(records);
        setError('');
      } catch (e) {
        if (!mounted) return;
        setError((e as Error).message);
      }
      timer = setTimeout(refresh, 3500);
    }
    void refresh();
    return () => { mounted = false; clearTimeout(timer); };
  }, [retry, visible]);

  const active = items?.find((item) => item.id === selected) ?? items?.[0];
  const days = new Map<string, Generation[]>();
  for (const item of items ?? []) {
    const generations = days.get(item.day) ?? [];
    generations.push(item);
    days.set(item.day, generations);
  }

  return (
    <main className="batch history">
      <header className="library-heading"><h1>Historique</h1></header>
      {error && <p className="error" role="alert">{error} <button onClick={() => setRetry((value) => value + 1)}>Réessayer</button></p>}
      {items === null && !error && <p role="status">Chargement de l’historique…</p>}
      {items?.length === 0 && <div className="history-empty">
        <strong>Aucun export</strong>
        <p className="muted">Les exports du montage et les générations par lot apparaîtront ici.</p>
      </div>}
      {active && <div className="history-layout">
        <nav className="history-nav" aria-label="Dossiers de génération">
          {[...days].map(([day, generations]) => <section key={day}>
            <h2>{day}</h2>
            {generations.map((generation) => <button type="button" key={generation.id}
              aria-current={generation.id === active.id ? 'location' : undefined}
              onClick={() => setSelected(generation.id)}>
              <strong>{generation.name}</strong>
              <span>{formatHour(generation.createdAt)}</span>
            </button>)}
          </section>)}
        </nav>
        <section className="history-content" aria-label="Contenu de la génération">
          <header className="history-breadcrumb"><span>{active.day}</span><span aria-hidden="true">/</span><h2>{active.name}</h2></header>
          {active.sources.map((source) => (
            <section className="archive-source" key={source.folder}>
              <header>
                <span className="archive-folder">{source.folder}</span>
                <div className="archive-source-title">
                  <h3>{source.name}</h3>
                  <span className="muted">{source.variants.length} / {active.variantCount} variantes enregistrées</span>
                </div>
              </header>
              <ul>
                {[source.original, ...source.variants.map((variant) => `Variante-${variant}.mp4`)].map((filename) => {
                  const url = generationFileUrl(active.id, source.folder, filename);
                  const title = filename === source.original ? 'Originale' : filename.replace(/^Variante-(\d+)\.mp4$/, 'Variante $1');
                  const download = generationFileUrl(active.id, source.folder, filename, true);
                  return <li key={filename} className="archive-card">
                    <MediaThumbnail key={url} src={url} showDuration />
                    <strong>{title}</strong>
                    <div className="archive-file-actions">
                      <button type="button" className="ghost small" onClick={() => onPreview({ title, source: source.name, url, download })}>Visionner dans Montage</button>
                      <a className="button small" href={download} download>Télécharger</a>
                    </div>
                  </li>;
                })}
              </ul>
            </section>
          ))}
        </section>
      </div>}
    </main>
  );
}
