import { useEffect, useState } from 'react';
import api from './services/api';

// PHASE 1 PLACEHOLDER
// This page only proves the wiring works: React -> Vite proxy -> Express.
// It is replaced by the real Home / Login / Signup / Dashboard pages in Phase 7.
function App() {
  // 'checking' while the request is in flight, then 'ok' or 'error'
  const [status, setStatus] = useState('checking');

  useEffect(() => {
    // Ask the backend GET /api/health once when the page loads
    api
      .get('/health')
      .then((response) => {
        setStatus(response.data.status === 'ok' ? 'ok' : 'error');
      })
      .catch(() => {
        setStatus('error');
      });
  }, []);

  return (
    <main className="setup-check">
      <h1>Krikbuzz Live</h1>
      <p>Phase 1 setup check</p>
      <p aria-live="polite">
        {status === 'checking' && 'Checking backend...'}
        {status === 'ok' && 'Backend connected: {"status":"ok"}'}
        {status === 'error' && 'Backend not reachable. Is the server running on port 5000?'}
      </p>
    </main>
  );
}

export default App;
