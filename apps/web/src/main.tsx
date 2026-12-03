import { healthResponse } from '@atlas/protocol';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { InnDemo } from './inn-demo.tsx';
import { InnSession } from './inn-session.tsx';
import './style.css';

function App() {
  const [status, setStatus] = useState('Checking host connection…');

  useEffect(() => {
    const controller = new AbortController();

    async function checkHost() {
      try {
        const response = await fetch('/api/health', { signal: controller.signal });
        if (!response.ok) throw new Error('Health check failed');
        healthResponse.parse(await response.json());
        setStatus('Host connected. SQLite available.');
      } catch {
        if (!controller.signal.aborted) setStatus('Host unavailable. Reload to retry.');
      }
    }

    void checkHost();
    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Project Atlas</h1>
      <p role="status">{status}</p>
      <a className="play-link" href="/inn">Play the inn</a>
      <InnDemo />
    </main>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');
createRoot(root).render(window.location.pathname === '/inn'
  ? <main><h1>Project Atlas</h1><InnSession /></main>
  : <App />);
