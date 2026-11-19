import { useCallback, useEffect, useState } from 'react';
import GoogleLogin from './components/GoogleLogin.jsx';
import Workspace from './components/Workspace.jsx';
import { errorMessage, request } from './lib/api.js';

export default function App() {
  const [account, setAccount] = useState(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const endSession = useCallback(session => {
    setAccount(current => current === session ? null : current);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    request('/auth/me', { signal }).then(session => {
      if (!signal.aborted) setAccount(session);
    }).catch(failure => {
      if (!signal.aborted && failure.status !== 401) setError(errorMessage(failure));
    }).finally(() => {
      if (!signal.aborted) setStatus('ready');
    });
    return () => controller.abort();
  }, [attempt]);

  if (account) return <Workspace key={account.id} account={account} onSessionEnd={endSession} />;

  return <div className="app-shell">
    {status === 'loading' ? <main className="welcome" role="status">Comprobando la sesión…</main>
      : error ? <main className="welcome">
        <h1>YT Chat</h1>
        <p className="field-error" role="alert">{error}</p>
        <button className="secondary" onClick={() => { setError(''); setStatus('loading'); setAttempt(value => value + 1); }}>Reintentar conexión</button>
      </main> : <GoogleLogin onLogin={setAccount} />}
  </div>;
}
