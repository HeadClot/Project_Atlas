import { uvttGeometry, uvttMapRequest, uvttPreviewResponse } from '@atlas/protocol';
import type { importedSessionRequest } from '@atlas/protocol';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { InnMap } from './inn-demo.tsx';

type ImportRequest = ReturnType<typeof importedSessionRequest.parse>;
type Preview = ReturnType<typeof uvttPreviewResponse.parse>;
type DraftMap = ReturnType<typeof uvttMapRequest.parse>;

export function InnMapImport({ starting, onStart }: {
  starting: boolean;
  onStart: (request: ImportRequest) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ request: DraftMap; preview: Preview }>();
  const [spawns, setSpawns] = useState({ scout: '', guide: '' });

  async function previewMap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const file = fields.get('map');
    if (!(file instanceof File) || file.size === 0) return;
    setDraft(undefined);
    setError('');
    if (file.size > 32 * 1024 * 1024) {
      setError('Choose a UVTT file no larger than 32 MB.');
      return;
    }
    setLoading(true);
    try {
      const text = await file.text();
      const geometry = uvttGeometry.safeParse(JSON.parse(text.replace(/^\uFEFF/, '')));
      if (!geometry.success) {
        setError('Choose a UVTT 0.2 or 0.3 map with whole grid dimensions up to 32 × 32.');
        return;
      }
      const request = uvttMapRequest.parse({ geometry: geometry.data, gridSize: Number(fields.get('gridSize')) });
      const response = await fetch('/api/inn-sessions/preview-map', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
        signal: AbortSignal.timeout(5000),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(typeof result.message === 'string' ? result.message : 'The host could not preview this map.');
        return;
      }
      const preview = uvttPreviewResponse.parse(result);
      setSpawns({
        scout: preview.scene.tokens.find(token => token.id === 'scout')!.cellId,
        guide: preview.scene.tokens.find(token => token.id === 'guide')!.cellId,
      });
      setDraft({ request, preview });
    } catch {
      setError('The map could not be read. Check the UVTT file and the host connection.');
    } finally {
      setLoading(false);
    }
  }

  const projection = useMemo(() => draft && ({
    ...draft.preview.scene,
    tokens: draft.preview.scene.tokens.map(token => ({ ...token, cellId: token.id === 'scout' ? spawns.scout : spawns.guide })),
  }), [draft, spawns]);

  return (
    <details className="seat-links">
      <summary>Import a Universal VTT map</summary>
      <p>Preview walls, obstacles, and closed portals on a single playable grid floor.</p>
      <form className="map-controls" onSubmit={event => void previewMap(event)}>
        <label>UVTT file
          <input type="file" name="map" accept=".uvtt,.dd2vtt,.df2vtt" onChange={() => setDraft(undefined)}
            disabled={loading || starting} required />
        </label>
        <label>Grid size (mm)
          <input type="number" name="gridSize" min="500" max="3000" step="1" defaultValue="1500"
            onChange={() => setDraft(undefined)} disabled={loading || starting} required />
        </label>
        <button type="submit" disabled={loading || starting}>{loading ? 'Preparing preview…' : 'Preview map'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {draft && (
        <>
          <InnMap title="Imported map preview" projection={projection} floor="ground" />
          <div className="map-controls">
            {(['scout', 'guide'] as const).map(seat => (
              <label key={seat}>{seat === 'scout' ? 'Scout spawn' : 'Guide spawn'}
                <select value={spawns[seat]} disabled={starting}
                  onChange={event => setSpawns(previous => ({ ...previous, [seat]: event.target.value }))}>
                  {draft.preview.spawnCells.map(id => (
                    <option key={id} value={id}>{`Tile ${id.slice(5).replace('-', ', ')}`}</option>
                  ))}
                </select>
              </label>
            ))}
            <button type="button" disabled={starting || spawns.scout === spawns.guide}
              onClick={() => onStart({ ...draft.request, spawns })}>
              Start imported session
            </button>
          </div>
        </>
      )}
    </details>
  );
}
