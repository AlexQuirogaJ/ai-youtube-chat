import { useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import Modal from './Modal.jsx';
import { formatChatMarkdown } from '../lib/chatMarkdown.js';

export default function ChatExportDialog({ chat, turns, onClose }) {
  const markdown = useMemo(() => formatChatMarkdown(chat, turns), [chat, turns]);
  const [notice, setNotice] = useState(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(markdown);
      setNotice({ message: 'Chat copiado al portapapeles.' });
    } catch {
      setNotice({ error: 'No se pudo copiar el chat al portapapeles.' });
    }
  }

  function download() {
    const filename = chat.title.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 60).replace(/-$/, '');
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `chat-${filename || chat.videoId}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <Modal title="Exportar chat a Markdown" onClose={onClose}>
    <div className="transcript-dialog">
      <div className="transcript-toolbar">
        <div className="transcript-meta"><p>{chat.title}</p></div>
        <div className="transcript-actions">
          <button className="secondary" type="button" onClick={copy}><Copy size={15} aria-hidden="true" />Copiar</button>
          <button className="secondary" type="button" onClick={download}><Download size={15} aria-hidden="true" />Descargar Markdown</button>
        </div>
      </div>
      <pre className="transcript chat-export-preview" role="region" aria-label="Vista previa del chat en Markdown" tabIndex={0}>{markdown}</pre>
      {notice?.error && <p className="field-error" role="alert">{notice.error}</p>}
      <p className="muted" role="status" hidden={!notice?.message}>{notice?.message}</p>
    </div>
  </Modal>;
}
