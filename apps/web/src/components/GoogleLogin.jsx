import { useEffect, useRef, useState } from 'react';
import { Brain, MessageCircle, Search } from 'lucide-react';
import brandLogo from '../assets/yt-chat-logo.svg?no-inline';
import { errorMessage, request } from '../lib/api.js';

let scriptLoad;

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  scriptLoad ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject({ code: 'google_script_failed' });
    };
    const timeout = window.setTimeout(fail, 12000);
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timeout);
      const identity = window.google?.accounts?.id;
      if (identity) resolve(identity);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    scriptLoad = undefined;
    throw error;
  });
  return scriptLoad;
}

export default function GoogleLogin({ onLogin }) {
  const button = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState('preparing');
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const container = button.current;
    let submitting = false;

    async function prepare() {
      try {
        const identity = await loadGoogle();
        if (signal.aborted) return;
        const challenge = await request('/auth/google/challenge', { method: 'POST', signal });
        if (signal.aborted) return;
        identity.initialize({
          client_id: challenge.client_id,
          nonce: challenge.nonce,
          ux_mode: 'popup',
          callback: async ({ credential }) => {
            if (signal.aborted || submitting) return;
            submitting = true;
            setStatus('submitting');
            try {
              const account = await request('/auth/google', { method: 'POST', body: { credential }, signal });
              if (!signal.aborted) onLogin(account);
            } catch (failure) {
              if (!signal.aborted) {
                setError(errorMessage(failure));
                setStatus('failed');
              }
            }
          },
        });
        identity.renderButton(container, {
          theme: 'outline_dark',
          shape: 'pill',
          size: 'large',
          text: 'continue_with',
          locale: 'es',
        });
        setStatus('ready');
      } catch (failure) {
        if (!signal.aborted) {
          setError(errorMessage(failure));
          setStatus('failed');
        }
      }
    }

    prepare();
    return () => {
      controller.abort();
      container.replaceChildren();
    };
  }, [attempt, onLogin]);

  function retry() {
    setError('');
    setStatus('preparing');
    setAttempt(value => value + 1);
  }

  return <main className="welcome">
    <img className="brand-mark" src={brandLogo} alt="YT Chat" />
    <h1>Tus vídeos, tus preguntas</h1>
    <div className="login-intro">
      <p>Convierte cualquier vídeo de YouTube en una conversación interactiva.</p>
      <ul className="login-features" role="list">
        <li>
          <Search className="login-feature-icon" aria-hidden="true" />
          <div>
            <strong>Encuentra momentos concretos</strong>
            <p>Pregunta por cualquier parte del vídeo.</p>
          </div>
        </li>
        <li>
          <MessageCircle className="login-feature-icon" aria-hidden="true" />
          <div>
            <strong>Entiende cada fragmento</strong>
            <p>Obtén explicaciones de lo que estás viendo.</p>
          </div>
        </li>
        <li>
          <Brain className="login-feature-icon" aria-hidden="true" />
          <div>
            <strong>Profundiza en cualquier tema</strong>
            <p>Explora conceptos y resuelve tus dudas.</p>
          </div>
        </li>
      </ul>
    </div>
    <div ref={button} className="google-button" hidden={status === 'failed'} inert={status !== 'ready'} />
    {status === 'preparing' && <p role="status">Preparando el acceso con Google…</p>}
    {status === 'submitting' && <p role="status">Verificando tu cuenta…</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {status === 'failed' && <button className="secondary" onClick={retry}>Reintentar acceso</button>}
  </main>;
}
