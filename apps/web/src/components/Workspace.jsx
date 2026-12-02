import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { ChevronDown, CirclePlay, LogOut, MessageCircle, PanelLeftOpen, PanelRightClose, PanelRightOpen, Trash2 } from 'lucide-react';
import brandLogo from '../assets/yt-chat-logo.svg?no-inline';
import ChatDivider from './ChatDivider.jsx';
import Sidebar from './Sidebar.jsx';
import VideoPanel from './VideoPanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import ChatExportDialog from './ChatExportDialog.jsx';
import Modal from './Modal.jsx';
import PromptsDialog from './PromptsDialog.jsx';
import TranscriptDialog from './TranscriptDialog.jsx';
import { chatFromApi, errorMessage, list, request, sendTurn } from '../lib/api.js';
import { subtitleLanguageCode, subtitleWordCounts, wordsInRange } from '../lib/video.js';

const CHAT_DIVIDER_WIDTH = 12;
const DEFAULT_CHAT_SHARE = 49;
const MIN_CHAT_WIDTH = 280;

function compareChatActivity(a, b) {
  return Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || b.id.localeCompare(a.id);
}

export default function Workspace({ account, onSessionEnd }) {
  const [chats, setChats] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1100);
  const [chatVisible, setChatVisible] = useState(true);
  const [mobileView, setMobileView] = useState('video');
  const [chatShare, setChatShare] = useState(DEFAULT_CHAT_SHARE);
  const [panelsWidth, setPanelsWidth] = useState(0);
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
  const [transcriptAttempt, setTranscriptAttempt] = useState(0);
  const [transcriptResult, setTranscriptResult] = useState(null);
  const mutation = useRef(false);
  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);
  const promptSelection = useRef(null);
  const historyToggleRef = useRef(null);
  const mobileHistoryToggleRef = useRef(null);
  const chatToggleRef = useRef(null);

  const observePanels = useCallback(node => {
    setPanelsWidth(node.clientWidth);
    const observer = new ResizeObserver(() => setPanelsWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const availablePanelsWidth = Math.max(1, panelsWidth - CHAT_DIVIDER_WIDTH);
  const minChatShare = Math.min(DEFAULT_CHAT_SHARE, Math.max(20,
    Math.ceil(MIN_CHAT_WIDTH / availablePanelsWidth * 1000) / 10));
  const visibleChatShare = Math.max(minChatShare, chatShare);
  const chat = chats.find(item => item.id === activeId);
  const chatId = chat?.id;
  const selectedRange = chat ? rangeDraft ?? chat : null;
  const { start, end } = selectedRange ?? {};
  const transcriptKey = JSON.stringify([chatId, chat?.sourceVersion, chat?.language, chat?.subtitleKind, transcriptAttempt]);
  const transcript = transcriptResult?.key === transcriptKey ? transcriptResult : null;
  const subtitles = transcript?.subtitles;
  const count = useMemo(() => subtitles ? wordsInRange(subtitles, start, end) : null, [subtitles, start, end]);
  const wordCount = { count, error: transcript?.error, onRetry: () => setTranscriptAttempt(attempt => attempt + 1) };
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
    if (!chatId) return;
    const controller = new AbortController();
    const { signal } = controller;
    api(`/chats/${chatId}/transcript`, { signal }).then(data => {
      if (!signal.aborted) {
        const language = subtitleLanguageCode(data.language, data.subtitle_kind);
        setTranscriptResult({ key: transcriptKey, subtitles: subtitleWordCounts(data.segments, language) });
      }
    }).catch(error => {
      if (!signal.aborted) setTranscriptResult({ key: transcriptKey, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [api, chatId, transcriptKey]);

  const closeHistory = useCallback(() => {
    setSidebarOpen(false);
    requestAnimationFrame(() => {
      const toggle = window.matchMedia('(max-width: 760px)').matches ? mobileHistoryToggleRef : historyToggleRef;
      toggle.current?.focus();
    });
  }, []);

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
          if (historyToggleRef.current === document.activeElement || document.getElementById('video-history')?.contains(document.activeElement)) {
            closeHistory();
          } else {
            setSidebarOpen(false);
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
  }, [sidebarOpen, closeHistory]);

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
      setMobileView('video');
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
      closeHistory();
    }
  }

  function storeChat(data) {
    const item = chatFromApi(data);
    setChats(items => {
      const previous = items.find(chat => chat.id === item.id);
      return [{
        ...item,
        subtitleTracks: item.subtitleTracks ?? previous?.subtitleTracks,
        channelName: item.channelName ?? previous?.channelName,
        videoDescription: item.videoDescription ?? previous?.videoDescription,
        publishedOn: item.publishedOn ?? previous?.publishedOn,
      }, ...items.filter(chat => chat.id !== item.id)].sort(compareChatActivity);
    });
    return item;
  }

  const fillVideoMetadata = useCallback((videoId, { channel_name, video_description, published_on }) => {
    if (!channel_name && !video_description && !published_on) return;
    setChats(items => items.map(item => item.videoId === videoId ? {
      ...item,
      channelName: item.channelName ?? channel_name,
      videoDescription: item.videoDescription ?? video_description,
      publishedOn: item.publishedOn ?? published_on,
    } : item));
  }, []);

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

  async function send(question, prompt, operationId, allowExternalKnowledge, useRag) {
    let result = 'sent';
    const sent = await run('turn', async () => {
      setMobileView('chat');
      const path = `/chats/${chat.id}`;
      let turn;
      try {
        turn = await sendTurn(api, path, {
          operation_id: operationId,
          context_version: chat.contextVersion,
          question: question || null,
          prompt_id: prompt?.id ?? null,
          allow_external_knowledge: allowExternalKnowledge,
          use_rag: useRag,
        });
      } catch (error) {
        if (error.code === 'context_too_large' && !useRag) {
          result = 'context_too_large';
          return;
        }
        if (error.code === 'context_changed') storeChat(await api(path));
        throw error;
      }
      if (turn.status === 'failed' && turn.error?.startsWith('rag_')) result = 'retry';
      setConversation(current => current?.id === chat.id
        ? { id: chat.id, turns: [...current.turns.filter(item => item.id !== turn.id), turn] }
        : current);
      setChats(items => items.map(item => item.id === chat.id && Date.parse(turn.created_at) > Date.parse(item.updatedAt)
        ? { ...item, updatedAt: turn.created_at }
        : item).sort(compareChatActivity));
    });
    return sent && result;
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

  function confirmTurnDeletion() {
    const { chatId, turnId } = modal;
    void run('delete-turn', async () => {
      await api(`/chats/${chatId}/turns/${turnId}`, { method: 'DELETE' });
      setConversation(current => current?.id === chatId && current.turns
        ? { ...current, turns: current.turns.filter(turn => turn.id !== turnId) }
        : current);
      setModal(null);
    });
  }

  function openAccountDeletion() {
    profileButtonRef.current?.focus();
    setProfile(false);
    setNotice('');
    setModal({ type: 'delete-account' });
  }

  function confirmAccountDeletion() {
    void run('delete-account', async () => {
      await api('/auth/me', { method: 'DELETE' });
      onSessionEnd(account);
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
    setMobileView('video');
    setSeek(previous => ({ seconds, revision: (previous?.revision ?? 0) + 1 }));
    if (window.matchMedia('(max-width: 760px)').matches) {
      requestAnimationFrame(() => document.getElementById('video-panel')?.scrollTo(0, 0));
    }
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
  const mobileNavigation = <div className="mobile-composer-navigation">
    <button ref={mobileHistoryToggleRef} className="secondary mobile-history-toggle" type="button"
      aria-label="Abrir historial" title="Abrir historial" aria-controls="video-history" aria-expanded={sidebarOpen}
      onClick={() => {
        setSidebarOpen(true);
        requestAnimationFrame(() => historyToggleRef.current?.focus());
      }}><PanelLeftOpen size={19} aria-hidden="true" /></button>
    <div className="mobile-view-toggle" role="group" aria-label="Vista del espacio de trabajo">
      <button className="secondary" type="button" aria-label="Vídeo" title="Vídeo" aria-controls="video-panel"
        aria-pressed={mobileView === 'video'} onClick={() => setMobileView('video')}><CirclePlay size={18} aria-hidden="true" /></button>
      <button className="secondary" type="button" aria-label="Chat" title="Chat" aria-controls="chat-messages"
        aria-pressed={mobileView === 'chat'} disabled={!chat}
        onClick={() => setMobileView('chat')}><MessageCircle size={18} aria-hidden="true" /></button>
    </div>
  </div>;

  return <div className="app-shell">
    <header className="app-header">
      <div className="brand-area">
        <img className="brand-mark" src={brandLogo} alt="" /><div><div className="brand-title">YT Chat <span className="beta">BETA</span></div><p>Preguntas respondidas con subtítulos de YouTube</p></div>
      </div>
      <div ref={profileRef} className="profile-area">
        <button ref={profileButtonRef} className="profile-button" onClick={() => setProfile(!profile)} aria-label="Menú de perfil" aria-expanded={profile}><span className="avatar">{initials}</span><span className="profile-info"><strong>{name}</strong></span><ChevronDown className="profile-chevron" size={16} /></button>
        {profile && <div className="dropdown profile-dropdown">
          <strong>{name}</strong>
          <button disabled={Boolean(busy)} onClick={() => run('logout', async () => { await api('/auth/logout', { method: 'POST' }); onSessionEnd(account); })}><LogOut size={15} />Cerrar sesión</button>
          <button className="danger" disabled={Boolean(busy)} onClick={openAccountDeletion}><Trash2 size={15} />Eliminar cuenta</button>
        </div>}
      </div>
    </header>
    {history.status === 'loading' && <main className="welcome" role="status">Cargando tu historial…</main>}
    {history.status === 'failed' && <main className="welcome">
      <p className="field-error" role="alert">{history.message}</p>
      <button className="secondary" onClick={() => { setHistory({ status: 'loading' }); setHistoryAttempt(value => value + 1); }}>Reintentar</button>
    </main>}
    {history.status === 'ready' && <div className={`workspace ${!chatVisible ? 'chat-hidden' : ''}`}>
      <Sidebar chats={chats} activeId={activeId} open={sidebarOpen} busy={Boolean(busy) || rangeSaving}
        toggleRef={historyToggleRef} onToggle={() => sidebarOpen ? closeHistory() : setSidebarOpen(true)}
        onClose={closeHistory}
        onSelect={id => selectChat(chats.find(item => item.id === id))}
        onNew={() => { selectChat(); requestAnimationFrame(() => document.getElementById('video-url')?.focus()); }}
        onAction={(type, item) => { setNotice(''); setModal({ type, chat: item }); }} />
      <main ref={observePanels} className="main-panels" data-mobile-view={mobileView}
        style={{ '--chat-share': visibleChatShare / 100, '--chat-divider-width': `${CHAT_DIVIDER_WIDTH}px` }}>
        {!chatVisible && <div className="chat-toggle-overlay">{chatToggle}</div>}
        <VideoPanel key={`video-${activeId ?? 'new'}`} chat={chat} url={url} setUrl={value => { setUrl(value); setUrlError(''); }}
          onLoad={loadVideo} urlError={urlError} loading={busy === 'video'} busy={Boolean(busy)}
          rangeDraft={rangeDraft} rangeError={rangeError} onRange={editRange} onRangeRetry={() => setRangeFailure(null)}
          rangeDisabled={Boolean(busy && busy !== 'range') || pending}
          subtitlesDisabled={Boolean(busy) || pending || rangeSaving} subtitlesSaving={busy === 'subtitles'}
          subtitleError={subtitleError} onSubtitles={changeSubtitles} onVideoMetadata={fillVideoMetadata}
          onTranscript={() => setModal({ type: 'transcript', chat })}
          seek={seek} api={api} wordCount={wordCount} />
        {chatVisible && <ChatDivider share={visibleChatShare} minShare={minChatShare} onResize={setChatShare} />}
        <ChatPanel key={`chat-${activeId ?? 'new'}`} chat={chat} selectedRange={selectedRange} wordCount={wordCount}
          turns={turns} turnsError={detail?.error}
          loading={Boolean(chat && !detail)} busy={Boolean(busy)} sending={busy === 'turn'}
          pending={pending} rangeStatus={rangeDraft && (rangeError ? 'Reintenta guardar el tramo para enviar.' : 'Guardando el tramo…')}
          onRetry={() => { setConversation(null); setTurnsAttempt(value => value + 1); }}
          onClear={() => { setNotice(''); setModal({ type: 'clear', chat }); }}
          onExport={() => setModal({ type: 'chat-export', chat, turns })}
          onDeleteTurn={turnId => { setNotice(''); setModal({ type: 'delete-turn', chatId: chat.id, turnId }); }}
          chatToggle={chatVisible && chatToggle}
          mobileNavigation={mobileNavigation} onSeek={seekTo} prompts={prompts} onOpenPrompts={openPrompts} onSend={send} />
      </main>
    </div>}
    {notice && !modal && <div className="toast" role="alert"><span>{notice}</span><button className="text-button" onClick={() => setNotice('')}>Cerrar</button></div>}
    {modal?.type === 'prompts' && <PromptsDialog prompts={prompts} initialText={modal.initialText} busy={Boolean(busy)} error={notice} onClose={closeModal} onSave={savePrompt} onDelete={deletePrompt} onSelect={id => { promptSelection.current?.(id); setModal(null); }} />}
    {modal?.type === 'delete-account' && <Modal title="¿Eliminar tu cuenta de YT Chat?" onClose={closeModal}>
      <p>Se borrarán permanentemente todos tus chats, mensajes, etiquetas y prompts guardados. Se cerrarán todas tus sesiones.</p>
      {notice && <p className="field-error" role="alert">{notice}</p>}
      <div className="modal-actions">
        <button className="secondary" autoFocus disabled={Boolean(busy)} onClick={closeModal}>Cancelar</button>
        <button className="primary destructive" disabled={Boolean(busy)} onClick={confirmAccountDeletion}>{busy === 'delete-account' ? 'Eliminando…' : 'Eliminar cuenta'}</button>
      </div>
    </Modal>}
    {modal?.type === 'delete-turn' && <Modal title="¿Eliminar la pregunta y su respuesta?" onClose={closeModal}>
      <p>Se borrará este intercambio del chat.</p>
      {notice && <p className="field-error" role="alert">{notice}</p>}
      <div className="modal-actions">
        <button className="secondary" disabled={Boolean(busy)} onClick={closeModal}>Cancelar</button>
        <button className="primary destructive" disabled={Boolean(busy)} onClick={confirmTurnDeletion}>Eliminar</button>
      </div>
    </Modal>}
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
    {modal?.type === 'chat-export' && <ChatExportDialog chat={modal.chat} turns={modal.turns} onClose={closeModal} />}
  </div>;
}
