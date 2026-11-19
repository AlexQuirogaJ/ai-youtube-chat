import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ChevronDown, LogOut, PanelRightClose, PanelRightOpen } from 'lucide-react';
import brandLogo from '../assets/yt-chat-logo.svg?no-inline';
import ChatDivider from './ChatDivider.jsx';
import Sidebar from './Sidebar.jsx';
import VideoPanel from './VideoPanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import Modal from './Modal.jsx';
import PromptsDialog from './PromptsDialog.jsx';
import TranscriptDialog from './TranscriptDialog.jsx';
import { chatFromApi, errorMessage, list, request, sendTurn } from '../lib/api.js';

export default function Workspace({ account, onSessionEnd }) {
  const [chats, setChats] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1100);
  const [chatVisible, setChatVisible] = useState(true);
  const [chatShare, setChatShare] = useState(49);
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [seek, setSeek] = useState(null);
  const [modal, setModal] = useState(null);
  const [profile, setProfile] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [history, setHistory] = useState({ status: 'loading' });
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const [conversation, setConversation] = useState(null);
  const [turnsAttempt, setTurnsAttempt] = useState(0);
  const [rangeDraft, setRangeDraft] = useState(null);
  const [rangeFailure, setRangeFailure] = useState(null);
  const [subtitleError, setSubtitleError] = useState('');
  const mutation = useRef(false);
  const profileRef = useRef(null);
  const promptSelection = useRef(null);
  const historyToggleRef = useRef(null);
  const chatToggleRef = useRef(null);

  const minChatShare = sidebarOpen ? 40 : 30;
  const visibleChatShare = Math.max(minChatShare, chatShare);
  const chat = chats.find(item => item.id === activeId);
  const detail = conversation?.id === activeId ? conversation : null;
  const turns = detail?.turns ?? [];
  const pendingOperation = turns.find(turn => turn.status === 'pending')?.operation_id;
  const pending = Boolean(pendingOperation);
  const rangeError = rangeFailure?.draft === rangeDraft ? rangeFailure.message : '';
  const rangeSaving = Boolean(rangeDraft && !rangeError && !pending);
  const name = account.display_name?.trim() || 'Mi cuenta';
  const initials = name.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toLocaleUpperCase();

  const api = useCallback(async (path, options) => {
    try {
      return await request(path, options);
    } catch (error) {
      if (error.code === 'session_required' && !options?.signal?.aborted) onSessionEnd(account);
      throw error;
    }
  }, [account, onSessionEnd]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([list(api, '/chats', signal), list(api, '/prompts', signal)])
      .then(([savedChats, savedPrompts]) => {
        if (signal.aborted) return;
        const items = savedChats.map(chatFromApi);
        setChats(items);
        setPrompts(savedPrompts);
        if (items.length) setActiveId(items[0].id);
        setHistory({ status: 'ready' });
      })
      .catch(error => {
        if (!signal.aborted) setHistory({ status: 'failed', message: errorMessage(error) });
      });
    return () => controller.abort();
  }, [api, historyAttempt]);

  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    const { signal } = controller;
    list(api, `/chats/${activeId}/turns`, signal).then(items => {
      if (!signal.aborted) setConversation({ id: activeId, turns: items.reverse() });
    }).catch(error => {
      if (!signal.aborted) setConversation({ id: activeId, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [api, activeId, turnsAttempt]);

  useEffect(() => {
    if (!pendingOperation || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function refresh() {
      try {
        const updated = await api(`/chats/${activeId}/operations/${pendingOperation}`, { signal });
        if (signal.aborted) return;
        if (updated.status !== 'pending') {
          setConversation(current => current?.id === activeId && current.turns
            ? { id: activeId, turns: current.turns.map(turn => turn.id === updated.id ? updated : turn) }
            : current);
          return;
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error.status === 401) return;
        if ([404, 410].includes(error.status)) {
          setConversation(null);
          setTurnsAttempt(value => value + 1);
          return;
        }
      }
      timer = window.setTimeout(refresh, 2000);
    }
    timer = window.setTimeout(refresh, 2000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [api, activeId, pendingOperation, busy]);

  useEffect(() => {
    const close = event => { if (!profileRef.current?.contains(event.target)) setProfile(false); };
    const escape = event => {
      if (event.key === 'Escape') {
        setProfile(false);
        if (window.innerWidth < 1100 && sidebarOpen) {
          setSidebarOpen(false);
          if (document.getElementById('video-history')?.contains(document.activeElement)) {
            historyToggleRef.current?.focus();
          }
        }
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [sidebarOpen]);

  async function run(action, task, report = setNotice) {
    if (mutation.current) return false;
    mutation.current = true;
    setBusy(action);
    setNotice('');
    try {
      await task();
      return true;
    } catch (error) {
      if (error.code === 'generation_pending') setTurnsAttempt(value => value + 1);
      report(errorMessage(error));
      return false;
    } finally {
      mutation.current = false;
      setBusy('');
    }
  }

  function selectChat(item) {
    if ((item?.id ?? null) !== activeId) {
      setConversation(null);
      setRangeDraft(null);
      setRangeFailure(null);
      setSubtitleError('');
    }
    setActiveId(item?.id ?? null);
    setUrl('');
    setSeek(null);
    setUrlError('');
    if (window.innerWidth < 1100 && sidebarOpen) {
      setSidebarOpen(false);
      historyToggleRef.current?.focus();
    }
  }

  function storeChat(data) {
    const item = chatFromApi(data);
    setChats(items => [{
      ...item, subtitleTracks: item.subtitleTracks ?? items.find(previous => previous.id === item.id)?.subtitleTracks,
    }, ...items.filter(previous => previous.id !== item.id)]);
    return item;
  }

  function loadVideo(event) {
    event.preventDefault();
    setUrlError('');
    return run('video', async () => {
      const created = await api('/chats', { method: 'POST', body: { url: url.trim() } });
      selectChat(storeChat(created));
      setChatVisible(true);
    }, setUrlError);
  }

  function editRange(start, end) {
    setRangeDraft(!rangeError && busy !== 'range' && start === chat.start && end === chat.end
      ? null
      : { start, end });
    setRangeFailure(null);
  }

  const saveRange = useEffectEvent((id, draft) => {
    void run('range', async () => {
      storeChat(await api(`/chats/${id}/range`, { method: 'PATCH', body: draft }));
      setRangeDraft(current => current === draft ? null : current);
    }, message => setRangeFailure({ draft, message }));
  });

  useEffect(() => {
    if (!activeId || !rangeSaving || busy) return;
    const timer = window.setTimeout(() => saveRange(activeId, rangeDraft), 350);
    return () => window.clearTimeout(timer);
  }, [activeId, rangeDraft, rangeSaving, busy]);

  function changeSubtitles({ language, kind }) {
    setSubtitleError('');
    return run('subtitles', async () => {
      storeChat(await api(`/chats/${chat.id}/subtitles`, { method: 'PATCH', body: { language, kind } }));
    }, setSubtitleError);
  }

  function refreshSubtitles(id, report) {
    return run('subtitle-refresh', async () => {
      storeChat(await api(`/chats/${id}/subtitles/refresh`, { method: 'POST' }));
      if (id === activeId) setSubtitleError('');
    }, report);
  }

  function send(question, prompt, operationId, allowExternalKnowledge) {
    return run('turn', async () => {
      const path = `/chats/${chat.id}`;
      let turn;
      try {
        turn = await sendTurn(api, path, {
          operation_id: operationId,
          context_version: chat.contextVersion,
          question: question || null,
          prompt_id: prompt?.id ?? null,
          allow_external_knowledge: allowExternalKnowledge,
        });
      } catch (error) {
        if (error.code === 'context_changed') storeChat(await api(path));
        throw error;
      }
      setConversation(current => current?.id === chat.id
        ? { id: chat.id, turns: [...current.turns.filter(item => item.id !== turn.id), turn] }
        : current);
    });
  }

  function confirmAction() {
    const target = modal.chat;
    const clearing = modal.type === 'clear';
    const path = `/chats/${target.id}`;
    void run('history', async () => {
      await api(clearing ? `${path}/turns` : path, { method: 'DELETE' });
      if (clearing) {
        setConversation(current => current?.id === target.id ? { id: target.id, turns: [] } : current);
        setModal(null);
        storeChat(await api(path));
      } else {
        const remaining = chats.filter(item => item.id !== target.id);
        setChats(remaining);
        if (activeId === target.id) selectChat(remaining[0]);
      }
      setModal(null);
    });
  }

  function saveTags(event) {
    event.preventDefault();
    const tags = new FormData(event.currentTarget).get('tags').split('\n').map(tag => tag.trim()).filter(Boolean);
    void run('tags', async () => {
      storeChat(await api(`/chats/${modal.chat.id}/tags`, { method: 'PUT', body: { tags } }));
      setModal(null);
    });
  }

  function savePrompt({ id, title, instructions }) {
    return run('prompt', async () => {
      const saved = await api(id ? `/prompts/${id}` : '/prompts', {
        method: id ? 'PUT' : 'POST', body: { title, instructions },
      });
      setPrompts(items => [...items.filter(item => item.id !== saved.id), saved]
        .sort((a, b) => a.title.localeCompare(b.title)));
    });
  }

  function deletePrompt(id) {
    return run('prompt', async () => {
      await api(`/prompts/${id}`, { method: 'DELETE' });
      setPrompts(items => items.filter(item => item.id !== id));
    });
  }

  function openPrompts(callback, initialText) {
    promptSelection.current = callback;
    setModal({ type: 'prompts', initialText });
  }

  function seekTo(seconds) {
    setSeek(previous => ({ seconds, revision: (previous?.revision ?? 0) + 1 }));
  }

  const closeModal = () => { if (!mutation.current) setModal(null); };
  const chatToggleLabel = chatVisible ? 'Ocultar panel' : 'Abrir panel';
  const chatToggle = <button
    ref={chatToggleRef}
    type="button"
    className="secondary chat-toggle"
    aria-label={chatToggleLabel}
    title={chatToggleLabel}
    aria-controls="chat-panel"
    aria-expanded={chatVisible}
    disabled={busy === 'turn' && chatVisible}
    onClick={() => {
      setChatVisible(visible => !visible);
      requestAnimationFrame(() => chatToggleRef.current?.focus());
    }}
  >
    {chatVisible ? <PanelRightClose size={16} aria-hidden="true" /> : <PanelRightOpen size={16} aria-hidden="true" />}
  </button>;

  return <div className="app-shell">
    <header className="app-header">
      <div className="brand-area">
        <img className="brand-mark" src={brandLogo} alt="" /><div><div className="brand-title">YT Chat <span className="beta">BETA</span></div><p>Preguntas respondidas con subtítulos de YouTube</p></div>
      </div>
      <div ref={profileRef} className="profile-area">
        <button className="profile-button" onClick={() => setProfile(!profile)} aria-label="Menú de perfil" aria-expanded={profile}><span className="avatar">{initials}</span><span className="profile-info"><strong>{name}</strong></span><ChevronDown className="profile-chevron" size={16} /></button>
        {profile && <div className="dropdown profile-dropdown"><strong>{name}</strong><button className="danger" disabled={Boolean(busy)} onClick={() => run('logout', async () => { await api('/auth/logout', { method: 'POST' }); onSessionEnd(account); })}><LogOut size={15} />Cerrar sesión</button></div>}
      </div>
    </header>
    {history.status === 'loading' && <main className="welcome" role="status">Cargando tu historial…</main>}
    {history.status === 'failed' && <main className="welcome">
      <p className="field-error" role="alert">{history.message}</p>
      <button className="secondary" onClick={() => { setHistory({ status: 'loading' }); setHistoryAttempt(value => value + 1); }}>Reintentar</button>
    </main>}
    {history.status === 'ready' && <div className={`workspace ${!chatVisible ? 'chat-hidden' : ''} ${!sidebarOpen ? 'history-collapsed' : ''}`}>
      <Sidebar chats={chats} activeId={activeId} open={sidebarOpen} busy={Boolean(busy) || rangeSaving}
        toggleRef={historyToggleRef} onToggle={() => setSidebarOpen(open => !open)}
        onClose={() => { setSidebarOpen(false); historyToggleRef.current?.focus(); }}
        onSelect={id => selectChat(chats.find(item => item.id === id))}
        onNew={() => { selectChat(); requestAnimationFrame(() => document.getElementById('video-url')?.focus()); }}
        onAction={(type, item) => { setNotice(''); setModal({ type, chat: item }); }} />
      <main className="main-panels" style={{ '--chat-share': visibleChatShare / 100 }}>
        {!chatVisible && <div className="chat-toggle-overlay">{chatToggle}</div>}
        <VideoPanel key={`video-${activeId ?? 'new'}`} chat={chat} url={url} setUrl={value => { setUrl(value); setUrlError(''); }}
          onLoad={loadVideo} urlError={urlError} loading={busy === 'video'} busy={Boolean(busy)}
          rangeDraft={rangeDraft} rangeError={rangeError} onRange={editRange} onRangeRetry={() => setRangeFailure(null)}
          rangeDisabled={Boolean(busy && busy !== 'range') || pending}
          subtitlesDisabled={Boolean(busy) || pending || rangeSaving} subtitlesSaving={busy === 'subtitles'}
          subtitleError={subtitleError} onSubtitles={changeSubtitles}
          onTranscript={() => setModal({ type: 'transcript', chat })}
          seek={seek} api={api} />
        {chatVisible && <ChatDivider share={visibleChatShare} minShare={minChatShare} onResize={setChatShare} />}
        <ChatPanel key={`chat-${activeId ?? 'new'}`} chat={chat} turns={turns} turnsError={detail?.error}
          loading={Boolean(chat && !detail)} busy={Boolean(busy)} sending={busy === 'turn'}
          pending={pending} rangeStatus={rangeDraft && (rangeError ? 'Reintenta guardar el tramo para enviar.' : 'Guardando el tramo…')}
          onRetry={() => { setConversation(null); setTurnsAttempt(value => value + 1); }}
          onClear={() => setModal({ type: 'clear', chat })} hidden={!chatVisible} chatToggle={chatVisible && chatToggle}
          onSeek={seekTo} prompts={prompts} onOpenPrompts={openPrompts} onSend={send} />
      </main>
    </div>}
    {notice && !modal && <div className="toast" role="alert"><span>{notice}</span><button className="text-button" onClick={() => setNotice('')}>Cerrar</button></div>}
    {modal?.type === 'prompts' && <PromptsDialog prompts={prompts} initialText={modal.initialText} busy={Boolean(busy)} error={notice} onClose={closeModal} onSave={savePrompt} onDelete={deletePrompt} onSelect={id => { promptSelection.current?.(id); setModal(null); }} />}
    {['clear', 'delete'].includes(modal?.type) && <Modal title={modal.type === 'clear' ? '¿Limpiar este chat?' : '¿Eliminar esta conversación?'} onClose={closeModal}>
      <p>{modal.type === 'clear' ? 'Se borrarán todos los mensajes de este chat.' : `Se eliminará «${modal.chat.title}» de tu historial.`}</p>
      {notice && <p className="field-error" role="alert">{notice}</p>}
      <div className="modal-actions"><button className="secondary" disabled={Boolean(busy)} onClick={closeModal}>Cancelar</button><button className="primary destructive" disabled={Boolean(busy)} onClick={confirmAction}>{modal.type === 'clear' ? 'Limpiar chat' : 'Eliminar conversación'}</button></div>
    </Modal>}
    {modal?.type === 'tag' && <Modal title="Editar etiquetas" onClose={closeModal}>
      <form className="prompt-editor" onSubmit={saveTags}><label>Una etiqueta por línea<textarea name="tags" autoFocus rows={4} defaultValue={modal.chat.tags.join('\n')} placeholder="Literatura" /></label>
        {notice && <p className="field-error" role="alert">{notice}</p>}
        <button className="primary" disabled={Boolean(busy)}>Guardar etiquetas</button>
      </form>
    </Modal>}
    {modal?.type === 'transcript' && <TranscriptDialog chat={modal.chat} api={api} onClose={closeModal}
      refreshing={busy === 'subtitle-refresh'} refreshDisabled={Boolean(busy) || (modal.chat.id === activeId && pending)}
      onRefresh={report => refreshSubtitles(modal.chat.id, report)} />}
  </div>;
}
