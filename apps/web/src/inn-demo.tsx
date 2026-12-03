import { innSnapshot, innStep } from '@atlas/protocol';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { SceneProjection } from '../../../packages/domain/src/scene.ts';

const steps = { arrival: 'Arrival', breach: 'Wall breach', balcony: 'Balcony climb' };
export const floorLabels: Record<string, string> = { lower: 'Cellar', ground: 'Ground floor', upper: 'Balcony' };

export function InnDemo() {
  const [step, setStep] = useState<keyof typeof steps>('arrival');
  const [floor, setFloor] = useState('ground');
  const [projection, setProjection] = useState<SceneProjection>();
  const [loadStatus, setLoadStatus] = useState('Loading inn preview…');

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/demo/inn/${step}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Inn demo request failed');
        const snapshot = innSnapshot.parse(await response.json());
        if (!controller.signal.aborted) setProjection(snapshot);
      } catch {
        if (!controller.signal.aborted) setLoadStatus('The inn preview could not load.');
      }
    }
    void load();
    return () => controller.abort();
  }, [step]);

  return (
    <InnMap title="Inn preview" projection={projection} floor={floor} setFloor={setFloor} loadStatus={loadStatus}>
      <label>Scenario
        <select value={step} onChange={event => {
          const next = innStep.parse(event.target.value);
          setProjection(undefined);
          setLoadStatus('Loading inn preview…');
          setStep(next);
          setFloor(next === 'balcony' ? 'upper' : 'ground');
        }}>
          {innStep.options.map(value => <option key={value} value={value}>{steps[value]}</option>)}
        </select>
      </label>
    </InnMap>
  );
}

export function InnMap({ title, projection, floor, setFloor, loadStatus, children }: {
  title: string;
  projection?: SceneProjection;
  floor: string;
  setFloor?: (floor: string) => void;
  loadStatus?: string;
  children?: ReactNode;
}) {
  const headingId = useId();
  const [renderer, setRenderer] = useState<'2D' | '3D'>('2D');
  const [fallback, setFallback] = useState(false);
  const [mapStatus, setMapStatus] = useState('');
  const viewport = useRef<HTMLDivElement>(null);
  const floors = ['lower', 'ground', 'upper'].filter(id => projection?.cells.some(cell => cell.floorId === id) ||
    projection?.explored?.cells.some(cell => cell.floorId === id));
  const activeFloor = floors.includes(floor) ? floor : floors[0] ?? '';

  useEffect(() => {
    if (!projection || !viewport.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 420;
    canvas.setAttribute('aria-hidden', 'true');
    viewport.current.append(canvas);
    let disposed = false;
    let release: (() => void) | undefined;

    function useFallback() {
      if (disposed) return;
      setFallback(true);
      setRenderer('2D');
      setMapStatus('Loading 2D preview…');
    }
    async function render(snapshot: SceneProjection) {
      try {
        if (renderer === '3D' && (!window.isSecureContext || !('gpu' in navigator) || !navigator.gpu)) {
          useFallback();
          return;
        }
        const adapter = renderer === '3D'
          ? await import('../../../packages/render-babylon-lite/src/inn.ts')
          : await import('../../../packages/render-pixi/src/inn.ts');
        if (disposed) return;
        const cleanup = await adapter.drawInn(canvas, snapshot, activeFloor, useFallback);
        if (disposed) cleanup();
        else {
          release = cleanup;
          setMapStatus(renderer === '2D' && fallback ? '3D unavailable. Showing 2D.' : `Showing ${renderer}.`);
        }
      } catch {
        if (disposed) return;
        if (renderer === '3D') useFallback();
        else {
          canvas.remove();
          setMapStatus('2D map unavailable. Visible tokens are listed below.');
        }
      }
    }
    void render(projection);
    return () => {
      disposed = true;
      release?.();
      canvas.remove();
    };
  }, [activeFloor, fallback, projection, renderer]);

  const visibleCells = new Set(projection?.cells.filter(cell => cell.floorId === activeFloor).map(cell => cell.id));
  const tokens = projection?.tokens.filter(token => visibleCells.has(token.cellId)) ?? [];
  return (
    <section className="inn" aria-labelledby={headingId}>
      <header className="inn-header">
        <h2 id={headingId}>{title}</h2>
        <div className="view-buttons" role="group" aria-label="Renderer">
          {(['2D', '3D'] as const).map(view => (
            <button key={view} type="button" aria-pressed={renderer === view} onClick={() => {
              if (renderer === view) return;
              setMapStatus(`Loading ${view} preview…`);
              setFallback(false);
              setRenderer(view);
            }}>{view}</button>
          ))}
        </div>
      </header>
      <div className="map-controls">
        {children}
        <label>Floor
          <select value={activeFloor} disabled={floors.length === 0 || !setFloor} onChange={event => setFloor?.(event.target.value)}>
            {floors.map(id => <option key={id} value={id}>{floorLabels[id] ?? id}</option>)}
          </select>
        </label>
      </div>
      <div className="map" ref={viewport} />
      <p className="map-status" aria-live="polite">{projection ? mapStatus : loadStatus}</p>
      {projection?.explored && <p>Dimmed terrain was previously explored or revealed by the GM.</p>}
      <h3>Visible tokens</h3>
      {tokens.length ? <ul>{tokens.map(token => <li key={token.id}>{token.label}</li>)}</ul> : <p>None on this floor.</p>}
    </section>
  );
}
