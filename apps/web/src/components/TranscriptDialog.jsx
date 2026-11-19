import { useEffect, useMemo, useState } from 'react';
import { Copy, Download, RefreshCw } from 'lucide-react';
import Modal from './Modal.jsx';
import { errorMessage } from '../lib/api.js';
import { formatTime, formatTranscript, subtitleTrackLabel } from '../lib/video.js';

export default function TranscriptDialog({ chat, api, onClose, refreshing, refreshDisabled, onRefresh }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [withTimestamps, setWithTimestamps] = useState(true);
  const [notice, setNotice] = useState(null);
  const path = `/chats/${chat.id}/transcript`;
  const segments = result?.segments;
  const text = useMemo(() => segments ? formatTranscript(segments, withTimestamps) : '', [segments, withTimestamps]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    api(path, { signal }).then(data => {
      if (!signal.aborted) setResult(data);
    }).catch(error => {
      if (!signal.aborted) setResult({ error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [api, path, attempt]);

  function loadSavedTranscript() {
    setResult(null);
    setAttempt(value => value + 1);
  }

  async function refresh() {
    setNotice(null);
    if (await onRefresh(error => setNotice({ error }))) {
      loadSavedTranscript();
      setNotice({ message: 'Subtítulos actualizados.' });
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ message: 'Transcripción copiada.' });
    } catch {
      setNotice({ error: 'No se pudo copiar la transcripción al portapapeles.' });
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${result.video_id}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <Modal title="Transcripción" onClose={onClose}>
    <div className="transcript-dialog">
      <div className="transcript-meta">
        <p>{chat.title}</p>
        {segments && <p className="muted">Vídeo completo · {subtitleTrackLabel(result.language, result.subtitle_kind)}</p>}
      </div>
      {segments && <div className="transcript-toolbar">
        <fieldset className="transcript-format">
          <legend className="sr-only">Formato de transcripción</legend>
          <label><input className="sr-only" type="radio" name="transcript-format" checked={withTimestamps}
            onChange={() => { setWithTimestamps(true); setNotice(null); }} /><span>Con marcas de tiempo</span></label>
          <label><input className="sr-only" type="radio" name="transcript-format" checked={!withTimestamps}
            onChange={() => { setWithTimestamps(false); setNotice(null); }} /><span>Solo texto</span></label>
        </fieldset>
        <div className="transcript-actions">
          <button className="secondary" type="button" disabled={!text || refreshing} onClick={copy}><Copy size={15} aria-hidden="true" />Copiar</button>
          <button className="secondary" type="button" disabled={!text || refreshing} onClick={download}><Download size={15} aria-hidden="true" />Descargar TXT</button>
        </div>
      </div>}
      {result?.error && <div className="subtitle-picker-error">
        <p role="alert">{result.error}</p>
        <button type="button" className="secondary" disabled={refreshing} onClick={loadSavedTranscript}>Reintentar lectura</button>
      </div>}
      {segments && <div className="transcript" role="region" aria-label="Vista previa de la transcripción" tabIndex={0}>
        {withTimestamps ? segments.map(segment => <p className="transcript-cue" key={segment.id}>
          <strong>{formatTime(segment.start)}</strong><span>{segment.text}</span>
        </p>) : text.split('\n\n').map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      </div>}
      <div className="transcript-footer">
        {notice?.error && <p className="field-error" role="alert">{notice.error}</p>}
        <p className="muted" role="status">{refreshing ? 'Volviendo a descargar la pista de YouTube…' : !result ? 'Cargando transcripción…' : notice?.message}</p>
        <button type="button" className="secondary" onClick={refresh} disabled={refreshDisabled || !result}>
          <RefreshCw size={15} aria-hidden="true" />Volver a descargar subtítulos
        </button>
      </div>
    </div>
  </Modal>;
}
