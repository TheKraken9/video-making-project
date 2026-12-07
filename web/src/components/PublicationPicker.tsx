import { useId, useState, useSyncExternalStore } from 'react';
import { createPublicationRun, parsePublicationBanks, publicationTxtLine, type PublicationBank, type PublicationOrder } from '../../../shared/publications.js';

interface LoadedBank {
  bank: PublicationBank;
  run?: ReturnType<typeof createPublicationRun>;
  exporting?: boolean;
}

// Les banques et leurs parcours survivent aux changements d'onglet du monteur.
const banks: LoadedBank[] = [];
const subscribers = new Set<() => void>();
let revision = 0;

function subscribe(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}

function refreshBanks() {
  revision++;
  for (const callback of subscribers) callback();
}

const getRevision = () => revision;
const MAX_EXPORT = 10000;

type SavePicker = (options: { suggestedName: string }) => Promise<{
  createWritable(): Promise<WritableStream<Uint8Array>>;
}>;

function publicationStream(run: ReturnType<typeof createPublicationRun>, quantity: number) {
  const encoder = new TextEncoder();
  let written = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (written === quantity) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(publicationTxtLine(run.next()!.text)));
      written++;
    },
  });
}

export function PublicationPicker({ onPick }: { onPick: (text: string) => void }) {
  const inputId = useId();
  const [selected, setSelected] = useState(0);
  const [order, setOrder] = useState<PublicationOrder>('random');
  const [count, setCount] = useState('100');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  useSyncExternalStore(subscribe, getRevision);
  const current = banks[selected];
  const exporting = current?.exporting ?? false;
  const remaining = current?.run?.remaining ?? current?.bank.total ?? 0n;
  const quantity = Number(count);
  const validCount = Number.isInteger(quantity) && quantity > 0 && quantity <= MAX_EXPORT && BigInt(quantity) <= remaining;

  async function importBanks(files: File[]) {
    setLoading(true);
    const errors: string[] = [];
    let firstAdded: number | undefined;
    for (const file of files) {
      try {
        const loaded = parsePublicationBanks(await file.text(), file.name);
        for (const bank of loaded) {
          const existing = banks.findIndex((item) => item.bank.name === bank.name
            && item.bank.template === bank.template
            && JSON.stringify(item.bank.categories) === JSON.stringify(bank.categories));
          if (existing >= 0) {
            firstAdded ??= existing;
          } else {
            firstAdded ??= banks.length;
            banks.push({ bank });
          }
        }
      } catch (e) {
        errors.push(`${file.name} · ${(e as Error).message}`);
      }
    }
    if (firstAdded !== undefined) setSelected(firstAdded);
    setError(errors.join('\n'));
    setLoading(false);
    refreshBanks();
  }

  function runFor(item: LoadedBank) {
    item.run ??= createPublicationRun(item.bank, order);
    return item.run;
  }

  function pick() {
    const publication = runFor(current).next();
    if (!publication) return;
    onPick(publication.text);
    refreshBanks();
  }

  async function download() {
    if (!validCount || current.exporting) return;
    current.exporting = true;
    refreshBanks();
    setError('');
    try {
      const run = (current.run ?? createPublicationRun(current.bank, order)).copy();
      const stream = publicationStream(run, quantity);
      const picker = (window as Window & { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
      if (picker) {
        const file = await picker.call(window, { suggestedName: 'publications.txt' });
        await stream.pipeTo(await file.createWritable());
      } else {
        const blob = await new Response(stream, { headers: { 'content-type': 'text/plain;charset=utf-8' } }).blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'publications.txt';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      current.run = run;
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError((e as Error).message);
    } finally {
      current.exporting = false;
      refreshBanks();
    }
  }

  return (
    <fieldset className="phrase-picker publication-picker" disabled={exporting}>
      <label className="field-label" htmlFor={inputId}>Banques combinatoires JSON</label>
      <input id={inputId} type="file" accept=".json,application/json" multiple disabled={loading} onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        if (files.length) void importBanks(files);
      }} />
      {exporting && <p role="status">Export en cours…</p>}
      {loading && <p role="status">Import des banques…</p>}
      {error && <p className="error" role="alert" style={{ whiteSpace: 'pre-line' }}>{error}</p>}
      {current && (
        <>
          <label className="field-label">Banque
            <select value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
              {banks.map(({ bank }, index) => <option key={index} value={index}>{bank.name}</option>)}
            </select>
          </label>
          <p className="hint" role="status">
            {current.bank.total.toLocaleString('fr-FR')} combinaisons · {remaining.toLocaleString('fr-FR')} restantes
          </p>
          <label className="field-label">Ordre de génération
            <select value={current.run?.order ?? order} disabled={Boolean(current.run)} onChange={(event) => setOrder(event.target.value as PublicationOrder)}>
              <option value="random">Aléatoire</option>
              <option value="sequential">Séquentiel</option>
            </select>
          </label>
          <button type="button" className="block" disabled={!remaining} onClick={pick}>Insérer une publication</button>
          <label className="field-label">Publications à exporter
            <input type="number" min={1} max={Number(remaining < BigInt(MAX_EXPORT) ? remaining : BigInt(MAX_EXPORT))}
              value={count} onChange={(event) => setCount(event.target.value)} />
          </label>
          <button type="button" className="block" disabled={!validCount} onClick={download}>Exporter en TXT</button>
          <p className="hint">Jusqu’à {MAX_EXPORT.toLocaleString('fr-FR')} publications par fichier. L’insertion et l’export partagent le même parcours.</p>
          {current.run && <button type="button" className="link" onClick={() => {
            if (confirm('Recommencer cette banque ? Les combinaisons déjà utilisées pourront ressortir.')) {
              current.run = undefined;
              refreshBanks();
            }
          }}>Recommencer le parcours</button>}
        </>
      )}
    </fieldset>
  );
}
