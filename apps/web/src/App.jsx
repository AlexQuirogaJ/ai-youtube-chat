import { useEffect, useRef, useState } from 'react';
import { Menu, ChevronDown, PanelRightOpen, PanelLeftOpen, LogOut } from 'lucide-react';
import Sidebar from './components/Sidebar.jsx';
import VideoPanel from './components/VideoPanel.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import Modal from './components/Modal.jsx';
import PromptsDialog from './components/PromptsDialog.jsx';
import { initialChats, initialPrompts, evidence } from './data/demo.js';
import { formatTime, youtubeId } from './lib/video.js';
import { readLocal, writeLocal } from './lib/storage.js';

export default function App() {
  const [chats, setChats] = useState(() => readLocal('yt-chat.chats.v1', initialChats));
  const [prompts, setPrompts] = useState(() => readLocal('yt-chat.prompts.v1', initialPrompts));
  const [activeId, setActiveId] = useState(() => readLocal('yt-chat.chats.v1', initialChats)[0]?.id ?? null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1100);
  const [chatVisible, setChatVisible] = useState(true);
  const [url, setUrl] = useState('https://www.youtube.com/watch?v=entre-paginas-scifi');
  const [urlError, setUrlError] = useState('');
  const [seek, setSeek] = useState(null);
  const [modal, setModal] = useState(null);
  const [profile, setProfile] = useState(false);
  const [signedIn, setSignedIn] = useState(true);
  const [notice, setNotice] = useState('');
  const promptSelection = useRef(null);
  const profileRef = useRef(null);
  const chat = chats.find(item => item.id === activeId);
  useEffect(() => { if (!writeLocal('yt-chat.chats.v1', chats)) setNotice('No se pudo guardar el historial en este navegador.'); }, [chats]);
  useEffect(() => { if (!writeLocal('yt-chat.prompts.v1', prompts)) setNotice('No se pudieron guardar los prompts en este navegador.'); }, [prompts]);
  useEffect(() => {
    const close = event => { if (!profileRef.current?.contains(event.target)) setProfile(false); };
    const escape = event => { if (event.key === 'Escape') { setProfile(false); if (window.innerWidth < 1100) setSidebarOpen(false); } };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, []);
  function updateChat(id, patch) { setChats(items => items.map(item => item.id === id ? { ...item, ...patch } : item)); }
  function selectChat(id) {
    const selected = chats.find(item => item.id === id);
    setActiveId(id); setSeek(selected?.videoId ? 0 : null); setUrlError('');
    setUrl(selected?.videoId ? `https://www.youtube.com/watch?v=${selected.videoId}` : 'https://www.youtube.com/watch?v=entre-paginas-scifi');
    if (window.innerWidth < 1100) setSidebarOpen(false);
  }
  function loadVideo(event) {
    event.preventDefault();
    const id = youtubeId(url.trim());
    if (!id) { setUrlError('Introduce una URL de YouTube válida con un identificador de vídeo de 11 caracteres.'); return; }
    const created = { id: crypto.randomUUID(), videoId: id, title: `Vídeo de YouTube · ${id}`, channel: 'Metadatos pendientes', duration: null, start: 0, end: 0, tag: '', messages: [], demo: false };
    setChats(items => [created, ...items]); setActiveId(created.id); setSeek(0); setUrlError('');
    setNotice('Vídeo añadido. Los metadatos, subtítulos y duración requieren el backend.');
  }
  function send(text, prompt) {
    if (!chat?.demo) return;
    const message = { id: crypto.randomUUID(), text, prompt: prompt ? { title: prompt.title, instructions: prompt.instructions } : null, start: chat.start, end: chat.end, time: new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' }).format(new Date()) };
    updateChat(chat.id, { messages: [...chat.messages, message] });
  }
  function confirmAction() {
    if (modal.type === 'clear') updateChat(modal.chat.id, { messages: [] });
    if (modal.type === 'delete') {
      const remaining = chats.filter(item => item.id !== modal.chat.id);
      setChats(remaining);
      if (activeId === modal.chat.id) setActiveId(remaining[0]?.id ?? null);
    }
    setModal(null);
  }
  return <div className="app-shell">
    <header className="app-header"><div className="brand-area"><button className="icon-button history-toggle" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label={sidebarOpen ? 'Ocultar historial' : 'Abrir historial'} aria-expanded={sidebarOpen}><Menu size={22} /></button><div className="brand-mark">YT</div><div><div className="brand-title">YT Chat <span className="beta">BETA</span></div><p>Preguntas respondidas exclusivamente con subtítulos temporales</p></div></div>
      <div ref={profileRef} className="profile-area"><button className="profile-button" onClick={() => setProfile(!profile)} aria-label="Menú de perfil" aria-expanded={profile}><span className="avatar">EP</span><span className="profile-info"><strong>Elena Pons</strong><small>elena.lecturas@gmail.com</small></span><ChevronDown className="profile-chevron" size={16} /></button>{profile && <div className="dropdown profile-dropdown"><strong>Elena Pons</strong><small>Perfil de ejemplo · sin autenticación</small><button className="danger" onClick={() => { setSignedIn(false); setProfile(false); }}><LogOut size={15} />Salir de la vista de ejemplo</button></div>}</div>
    </header>
    {!signedIn ? <main className="welcome"><div className="brand-mark">YT</div><h1>Tus vídeos, tus preguntas</h1><p>La autenticación con Google se conectará con el backend.</p><button className="primary" onClick={() => setSignedIn(true)}>Explorar la interfaz de ejemplo</button></main> : <div className={`workspace ${!sidebarOpen ? 'sidebar-hidden' : ''} ${!chatVisible ? 'chat-hidden' : ''}`}>
      <Sidebar chats={chats} activeId={activeId} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onSelect={selectChat} onNew={() => { setActiveId(null); setUrl(''); setUrlError(''); if (window.innerWidth < 1100) setSidebarOpen(false); requestAnimationFrame(() => document.getElementById('video-url')?.focus()); }} onAction={(type, item) => setModal({ type, chat: item })} />
      <main className="main-panels">{!sidebarOpen && <button className="reopen-history secondary" onClick={() => setSidebarOpen(true)}><PanelLeftOpen size={16} />Historial</button>}
        <VideoPanel key={`video-${activeId ?? 'new'}`} chat={chat} url={url} setUrl={setUrl} onLoad={loadVideo} urlError={urlError} onRange={(start, end) => updateChat(chat.id, { start, end })} seek={seek} onSeek={setSeek} />
        {chatVisible ? <ChatPanel key={`chat-${activeId ?? 'new'}`} chat={chat} onClear={() => setModal({ type: 'clear', chat })} onHide={() => setChatVisible(false)} onSeek={setSeek} onSavePrompt={(text, callback) => { promptSelection.current = callback; setModal({ type: 'prompts', initialText: text }); }} prompts={prompts} onManagePrompts={callback => { promptSelection.current = callback; setModal({ type: 'prompts' }); }} onSend={send} /> : <button className="reopen-chat secondary" onClick={() => setChatVisible(true)}><PanelRightOpen size={17} />Mostrar conversación</button>}
      </main>
    </div>}
    {notice && <div className="toast" role="status"><span>{notice}</span><button className="text-button" aria-label="Cerrar aviso" onClick={() => setNotice('')}>Cerrar</button></div>}
    {modal?.type === 'prompts' && <PromptsDialog prompts={prompts} initialText={modal.initialText} onClose={() => setModal(null)} onSave={value => { setPrompts(items => value.id ? items.map(item => item.id === value.id ? value : item) : [...items, { ...value, id: crypto.randomUUID() }]); }} onDelete={id => setPrompts(items => items.filter(item => item.id !== id))} onSelect={id => { promptSelection.current?.(id); setModal(null); }} />}
    {['clear', 'delete'].includes(modal?.type) && <Modal title={modal.type === 'clear' ? '¿Limpiar este chat?' : '¿Eliminar esta conversación?'} onClose={() => setModal(null)}><p>{modal.type === 'clear' ? 'Se borrarán los mensajes locales. Se conservarán el vídeo, la etiqueta y el tramo seleccionado.' : `Se eliminará «${modal.chat.title}» del historial de este navegador.`}</p><div className="modal-actions"><button className="secondary" onClick={() => setModal(null)}>Cancelar</button><button className="primary destructive" onClick={confirmAction}>{modal.type === 'clear' ? 'Limpiar chat' : 'Eliminar conversación'}</button></div></Modal>}
    {modal?.type === 'tag' && <Modal title="Cambiar etiqueta" onClose={() => setModal(null)}><form className="prompt-editor" onSubmit={event => { event.preventDefault(); updateChat(modal.chat.id, { tag: new FormData(event.currentTarget).get('tag').trim() }); setModal(null); }}><label>Etiqueta<input name="tag" autoFocus maxLength={40} defaultValue={modal.chat.tag} placeholder="Por ejemplo: Literatura" /></label><button className="primary">Guardar etiqueta</button></form></Modal>}
    {modal?.type === 'transcript' && <Modal title="Transcripción" onClose={() => setModal(null)}><p className="muted">{modal.chat.title}</p>{modal.chat.demo && modal.chat.id === 'scifi' ? <><p className="local-caption">Fragmentos de ejemplo del diseño. No son subtítulos obtenidos de YouTube.</p><div className="transcript">{evidence.map(item => <p key={item.time}><strong>{formatTime(item.time)}</strong> {item.quote}.</p>)}</div></> : <p>La transcripción estará disponible al conectar el servicio de subtítulos.</p>}</Modal>}
  </div>;
}
