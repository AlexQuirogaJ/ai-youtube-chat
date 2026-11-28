# C4 · Nivel 4 · Flujos de código

[Sesión](#sesión) · [Abrir el workspace o cambiar de chat](#abrir-el-workspace-o-cambiar-de-chat) · [Crear un chat](#crear-un-chat) · [Cambiar pista, actualizar o leer la transcripción](#cambiar-pista-actualizar-o-leer-la-transcripción) · [Guardar el rango](#guardar-el-rango) · [Enviar una pregunta](#enviar-una-pregunta) · [Recuperar un turno](#recuperar-un-turno) · [Gestionar el historial y los prompts](#gestionar-el-historial-y-los-prompts) · [Rutas sin llamada desde React](#rutas-sin-llamada-desde-react)

Los bullets sangrados son llamadas o pasos del nivel anterior. Lee de arriba abajo los pasos de cada rama. Los grupos marcados **En paralelo** contienen llamadas independientes y sus viñetas hijas representan las ramas. Cada enlace lleva al archivo y a la línea de la función o del efecto. **Web** corresponde a `apps/web` y **API** a `apps/api`. Las rutas junto a cada llamada muestran el canal HTTP, y los pasos que abren una sesión SQL llegan a PostgreSQL. Para JavaScript y los diccionarios de Python, los tipos de esta guía describen los valores que pasan por el código.

## Canal común

- **Web ·** [`api(path: string, options?: RequestOptions) → Promise<T | null>`](../../apps/web/src/components/Workspace.jsx#L69) llama a [`request(path: string, options?: RequestOptions) → Promise<T | null>`](../../apps/web/src/lib/api.js#L45). `RequestOptions` admite `method?: string`, `body?: object` y `signal?: AbortSignal`. `request` antepone `/api`, usa `fetch` con las cookies del mismo origen y serializa el cuerpo a JSON cuando existe. En éxito decodifica el JSON o devuelve `null` para HTTP 204. En error lanza un `Error` con `status: number` y `code?: string` cuando hay respuesta. El wrapper de Workspace desmonta la sesión ante `session_required`.
  - **Proxy HTTP ·** [Caddy](../../apps/web/routes.caddy#L8) conserva método, ruta y query al reenviar a `api:8000`. En desarrollo, [Vite](../../apps/web/vite.config.js#L4) dirige `/api` a `127.0.0.1:8001`.
  - **API ·** [`ApiRequests.__call__(scope: Scope, receive: Receive, send: Send) → None`](../../apps/api/app/main.py#L23) intercepta `/api/*`, añade `Cache-Control: no-store` y, para mutaciones, valida `Origin` contra `WEB_ORIGIN` y limita el cuerpo a 96 KiB. FastAPI resuelve ruta, query, modelos Pydantic y dependencias. [`invalid_request`](../../apps/api/app/main.py#L73) devuelve 422 para errores de validación y [`service_error`](../../apps/api/app/main.py#L82) devuelve 503 para fallos de las dependencias que registra.
  - **API ·** [`require_account(request: Request) → Account`](../../apps/api/app/routes/auth.py#L33) resuelve `CurrentAccount` en las rutas protegidas. Lee `ytchat_session`, calcula el hash con [`digest(value: str) → str`](../../apps/api/app/routes/auth.py#L29) y busca en PostgreSQL una sesión vigente con su cuenta. Si falta, devuelve 401 `session_required`. Los handlers reutilizan `account.id` en las consultas.
- **Web ·** [`run(action: string, task: () => Promise<void>, report?: (message: string) => void) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L183) ejecuta las mutaciones de Workspace de una en una, actualiza `busy` y devuelve si la tarea terminó sin lanzar un error.
- **API → PostgreSQL ·** [`db_session() → Session`](../../apps/api/app/db.py#L32) usa [`engine() → Engine`](../../apps/api/app/db.py#L16), con SQLAlchemy y psycopg. En un bloque `db.begin()`, la sesión confirma al salir correctamente o revierte si hay excepción. En EC2, Compose carga `DATABASE_URL` desde `/etc/yt-chat/api.env` en el entorno de FastAPI. [Compose EC2](../../compose.yaml#L14)
- **Web ·** [`list(api: Function, path: string, signal: AbortSignal) → Promise<T[]>`](../../apps/web/src/lib/api.js#L66) pide páginas de 100 elementos en serie hasta que `next_offset` sea `null`. **API ·** [`page(items: list[T], limit: int, offset: int) → Page<T>`](../../apps/api/app/routes/chats.py#L133) usa el elemento adicional consultado por el handler para calcular el próximo offset.

### Tipos de los contratos HTTP

En JSON, los UUID y fechas son cadenas. Los tiempos de vídeo son segundos y los enteros de Python llegan a JavaScript como `number`. Los nombres de estos contratos sirven como referencia rápida para los flujos.

| Tipo | Campos |
| --- | --- |
| [`UserResponse`](../../apps/api/app/routes/auth.py#L51) | `{id: UUID, display_name: str \| null}` |
| [`ChatDTO`](../../apps/api/app/routes/chats.py#L106) | `id: UUID`, `video_id/title/source_version/language: str`, `subtitle_kind: Kind`, `channel_name/video_description/published_on: str \| null`, `duration: float`, `range: {start: float, end: float}`, `context_version: int`, `tags: TagDTO[]`, `created_at/updated_at: datetime`, `subtitle_tracks?: Track[]` |
| [`ChatView`](../../apps/web/src/lib/api.js#L77) | Versión de `ChatDTO` para React con campos en camelCase, `start/end: number` al primer nivel y `tags: string[]`. |
| [`Track`](../../apps/api/app/transcripts.py#L108) y [`Segment`](../../apps/api/app/transcripts.py#L115) | `Track = {language: str, kind: Kind, locale: str, name: str}`. `Kind` es `manual` o `automatic`. `Segment = {id: int, start: float, end: float, text: str}`. |
| [`TranscriptDTO`](../../apps/api/app/routes/chats.py#L294) | `{scope: "full_video", video_id: str, source_version: str, language: str, subtitle_kind: Kind, segments: Segment[]}` |
| [`TurnDTO`](../../apps/api/app/routes/turns.py#L56) | `id/operation_id: UUID`, `question/answer/web_answer/error: str \| null`, `prompt: {title: str, instructions: str, complement: str \| null} \| null`, `citations: Segment[]`, `web_sources: {url: str, title: str}[]`, `source_version/video_id/language: str`, `subtitle_kind: Kind`, `range: {start: float, end: float}`, `context_version: int`, `status: pending \| completed \| failed`, `insufficient_evidence: bool`, `created_at: datetime` |
| [`Page<T>`](../../apps/api/app/routes/chats.py#L133), [`TagDTO`](../../apps/api/app/routes/chats.py#L262) y [`PromptDTO`](../../apps/api/app/routes/chats.py#L336) | `Page<T> = {items: T[], next_offset: int \| null}`. `TagDTO = {id: UUID, name: str}`. `PromptDTO = {id: UUID, title: str, instructions: str}`. |

## Sesión

- **Web ·** [Efecto de `App`](../../apps/web/src/App.jsx#L15) → **GET `/api/auth/me`**, sin cuerpo → **API ·** [`me(account: CurrentAccount) → UserResponse`](../../apps/api/app/routes/auth.py#L147). Con 200 monta Workspace. Con 401 muestra GoogleLogin.
- **Web ·** [`prepare() → Promise<void>`](../../apps/web/src/components/GoogleLogin.jsx#L47) espera a [`loadGoogle() → Promise<GoogleIdentity>`](../../apps/web/src/components/GoogleLogin.jsx#L8), que carga el SDK desde `https://accounts.google.com/gsi/client`. Luego envía **POST `/api/auth/google/challenge`** sin cuerpo.
  - **API ·** [`challenge(response: Response) → {nonce: str, client_id: str}`](../../apps/api/app/routes/auth.py#L78) genera nonce y token. Guarda el intento con hash y caducidad en PostgreSQL y envía la cookie HttpOnly `ytchat_google_attempt`.
  - **Web → Google ·** `identity.initialize({client_id, nonce, ux_mode, callback})` configura el popup y `renderButton` muestra el botón. El callback recibe `{credential: string}` al completar la autenticación.
  - **Web → API ·** **POST `/api/auth/google`** con `{credential: string}` y la cookie del intento → [`login(body: Credential, request: Request, response: Response) → UserResponse`](../../apps/api/app/routes/auth.py#L92).
    - **API → Google ·** [`verify_google(credential: str, client_id: str) → dict`](../../apps/api/app/routes/auth.py#L67) verifica el ID token contra el client ID, consultando certificados de Google mediante `google-auth`. El handler valida `sub`, nonce y la lista de acceso si está configurada.
    - **API → PostgreSQL ·** Consume el intento con hash y nonce, crea o actualiza `Account`, sustituye la sesión anterior si existe y guarda la nueva. Responde con la cuenta y la cookie HttpOnly `ytchat_session`, y elimina la cookie del intento.
    - **Web ·** `onLogin(account: UserResponse) → void` actualiza App y monta Workspace.
- **Web ·** [Acción «Cerrar sesión»](../../apps/web/src/components/Workspace.jsx#L423) → **POST `/api/auth/logout`**, sin cuerpo → **API ·** [`logout(request: Request) → Response`](../../apps/api/app/routes/auth.py#L152). Si llega `ytchat_session`, calcula el SHA-256 de su valor y borra la fila cuyo `token_hash` coincide (`sessions`). Responde `204` con un `Set-Cookie` que borra `ytchat_session` del navegador. React desmonta Workspace.

## Abrir el workspace o cambiar de chat

```mermaid
sequenceDiagram
    participant W as Workspace
    participant A as FastAPI
    participant Y as YouTube
    par Historial
        W->>A: GET /api/chats<br/>por páginas
        A-->>W: Page de chats
    and Prompts
        W->>A: GET /api/prompts<br/>por páginas
        A-->>W: Page de prompts
    end
    Note over W: Selecciona el primer<br/>chat si existe
    par Turnos
        W->>A: GET /api/chats/{id}/turns
    and Transcripción
        W->>A: GET /api/chats/{id}/transcript
    and Pistas cuando faltan
        W->>A: GET /api/chats/{id}/subtitles
    and Reproductor
        W->>Y: Iframe y script
    end
```

- **Web ·** [Efecto de historial de `Workspace`](../../apps/web/src/components/Workspace.jsx#L101), con `account: UserResponse` en estado, inicia dos lecturas **en paralelo** con `Promise.all`.
  - **Chats ·** [`list`](../../apps/web/src/lib/api.js#L66) → **GET `/api/chats?limit=100&offset=…`** → **API ·** [`list_chats(account: CurrentAccount, limit: int, offset: int, tag_id: list[UUID] | None) → Page<ChatDTO>`](../../apps/api/app/routes/chats.py#L151). Consulta los chats de la cuenta por actividad descendente y llama a [`chat_tags(db: Session, account_id: UUID, chat_ids: list[UUID]) → dict[UUID, list[TagDTO]]`](../../apps/api/app/routes/chats.py#L93). El filtro opcional por `tag_id` usa coincidencia con cualquiera de las etiquetas.
  - **Prompts ·** [`list`](../../apps/web/src/lib/api.js#L66) → **GET `/api/prompts?limit=100&offset=…`** → **API ·** [`list_prompts(account: CurrentAccount, limit: int, offset: int, q: str = "") → Page<PromptDTO>`](../../apps/api/app/routes/chats.py#L341). Consulta los prompts de la cuenta y ordena por título e ID. La query opcional `q` filtra por título. Workspace carga el catálogo completo.
- **Web ·** Cuando llegan ambas listas, [`chatFromApi(chat: ChatDTO) → ChatView`](../../apps/web/src/lib/api.js#L77) transforma los chats a propiedades de React y Workspace selecciona el primero. Al elegir otro, [`selectChat(item?: ChatView) → void`](../../apps/web/src/components/Workspace.jsx#L201) reinicia el borrador de rango y la conversación visible. Para un chat activo se ejecutan **en paralelo**, según el montaje y el estado de cada componente.
  - **Turnos ·** [Efecto de conversación](../../apps/web/src/components/Workspace.jsx#L119) → **GET `/api/chats/{chat_id}/turns?limit=100&offset=…`** por páginas → **API ·** [`list_turns(chat_id: UUID, account: CurrentAccount, limit: int, offset: int) → Page<TurnDTO>`](../../apps/api/app/routes/turns.py#L102). Verifica propiedad, marca como fallidos los pendientes caducados y devuelve los turnos con su fuente en orden descendente. React invierte la lista para mostrar los más antiguos primero. Si aparece un pendiente, activa la [consulta de estado](#recuperar-un-turno).
  - **Transcripción ·** [Efecto de recuento](../../apps/web/src/components/Workspace.jsx#L78) → **GET `/api/chats/{chat_id}/transcript`** → `TranscriptDTO`. Aplica [`subtitleWordCounts(segments: Segment[], language: string) → CountedSegment[]`](../../apps/web/src/lib/video.js#L66) y [`wordsInRange(subtitles: CountedSegment[], start: number, end: number) → number`](../../apps/web/src/lib/video.js#L84). Cada `CountedSegment` lleva `{start: number, end: number, words: number}`. Los cambios de rango recalculan el conteo localmente.
  - **Pistas ·** [`SubtitlePicker`](../../apps/web/src/components/VideoPanel.jsx#L197) solicita la [lista de pistas con metadatos](#cambiar-pista-actualizar-o-leer-la-transcripción) cuando `ChatView.subtitleTracks` falta.
  - **Reproductor ·** [`YouTubePlayer({videoId, title, seek, onTime}) → JSX.Element`](../../apps/web/src/components/YouTubePlayer.jsx#L24) recibe `videoId/title: string`, `seek: {seconds: number, revision: number} | null` y `onTime: (seek, seconds: number | null) => void`. El navegador carga `https://www.youtube-nocookie.com/embed/{videoId}` en un iframe, con `origin`, `start`, `autoplay` y `enablejsapi`. [`loadPlayerApi() → Promise<PlayerConstructor | null>`](../../apps/web/src/components/YouTubePlayer.jsx#L5) carga `https://www.youtube.com/iframe_api` y permite consultar la posición cada 500 ms. Al pulsar una cita, [`seekTo(seconds: number) → void`](../../apps/web/src/components/Workspace.jsx#L374) cambia `seek` y React recrea el iframe en ese instante.

## Crear un chat

- **Web ·** [`loadVideo(event: FormEvent) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L243) → **POST `/api/chats`** con `{url: string}` → **API ·** [`create_chat(body: NewChat, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L138), HTTP 201.
  - **API ·** [`video_id(url: str) → str`](../../apps/api/app/transcripts.py#L24) valida la URL y devuelve el ID de un vídeo individual.
  - **API → PostgreSQL ·** [`extraction_slot() → ContextManager[None]`](../../apps/api/app/extraction.py#L15) adquiere un cupo con caducidad en `ExtractionLease`. Si se agotan los cupos devuelve 429 `transcript_busy`. Al finalizar la extracción, libera su cupo desde `finally`.
    - **API ·** [`load_transcript(identifier: str, selection: tuple[str, Kind] | None = None) → SourceData`](../../apps/api/app/transcripts.py#L293) prepara la configuración y, si están habilitadas, unas cookies temporales. Llama a [`extract_transcript(identifier: str, selection: tuple[str, Kind] | None, config: Settings, cookies: Path | None) → SourceData`](../../apps/api/app/transcripts.py#L299).
    - **API → YouTube ·** [`video_metadata(identifier: str, timeout: float, *options: str) → dict`](../../apps/api/app/transcripts.py#L233) → [`yt_dlp_metadata(url: str, timeout: float, *options: str) → dict`](../../apps/api/app/transcripts.py#L194) → [`run_yt_dlp(timeout: float, *options: str, file_limit: int | None = None) → bytes`](../../apps/api/app/transcripts.py#L155). El subproceso devuelve metadatos JSON. [`subtitle_tracks(metadata: dict) → dict[tuple[str, Kind], dict]`](../../apps/api/app/transcripts.py#L51) prepara y ordena las pistas. La extracción valida duración y toma la pista solicitada o la primera por prioridad.
    - **API → YouTube ·** Descarga en JSON3 por una de dos vías. Con cookies, [`download_authenticated_track(identifier: str, code: str, kind: str, cookies: Path, timeout: float, max_bytes: int) → bytes`](../../apps/api/app/transcripts.py#L347) usa el subproceso. Sin cookies, [`download_track(url: str, remaining: float, max_bytes: int) → bytearray`](../../apps/api/app/transcripts.py#L374) usa GET HTTPS con HTTPX. [`normalize(payload: dict, duration: float) → list[Segment]`](../../apps/api/app/transcripts.py#L115) filtra, ordena y numera los segmentos.
    - **API ·** [`load_channel_metadata(channel_id: object, deadline: float, *options: str) → dict`](../../apps/api/app/transcripts.py#L207) intenta enriquecer la fuente con el canal si queda tiempo. [`describe_video(metadata: dict, channel_name: object = None) → dict`](../../apps/api/app/transcripts.py#L261) prepara los metadatos. `SourceData` incluye datos de vídeo, segmentos, pista, hash de versión y pistas disponibles.
  - **API → PostgreSQL ·** [`store_source(db: Session, source_data: SourceData) → Source`](../../apps/api/app/routes/chats.py#L121) inserta o reutiliza por `(video_id, version)`. En la misma transacción, `create_chat` crea un `Chat` con rango `[0, duration]`. [`show_chat(chat: Chat, source: Source, tags: list[TagDTO], subtitle_tracks: list[Track] | None = None) → ChatDTO`](../../apps/api/app/routes/chats.py#L106) prepara el JSON.
  - **Web ·** [`storeChat(data: ChatDTO) → ChatView`](../../apps/web/src/components/Workspace.jsx#L218) convierte y ordena el chat. `selectChat` lo activa, disparando los efectos de la sección anterior. Si la creación ya devolvió las pistas, el selector las usa directamente.

## Cambiar pista, actualizar o leer la transcripción

- **Web ·** [Efecto de `SubtitlePicker`](../../apps/web/src/components/VideoPanel.jsx#L204) → **GET `/api/chats/{chat_id}/subtitles?include_video_metadata=true`** → **API ·** [`get_subtitle_tracks(chat_id: UUID, account: CurrentAccount, include_video_metadata: bool = False) → Track[] | TracksWithMetadata`](../../apps/api/app/routes/chats.py#L178).
  - Verifica propiedad y, bajo [`extraction_slot`](../../apps/api/app/extraction.py#L15), llama a [`list_subtitle_tracks(identifier: str, include_video_metadata: bool) → Track[] | TracksWithMetadata`](../../apps/api/app/transcripts.py#L282). El subproceso consulta metadatos de YouTube y devuelve el catálogo. Con la opción activa añade `channel_name: str | None`, `video_description: str | None` y `published_on: date | None` junto a `tracks: Track[]`.
  - Si detectó metadatos incompletos, [`fill_video_metadata(db: Session, identifier: str, details: dict) → None`](../../apps/api/app/routes/chats.py#L193) completa columnas nulas de las fuentes del mismo vídeo. En la web, [`fillVideoMetadata(videoId: string, details: TracksWithMetadata) → void`](../../apps/web/src/components/Workspace.jsx#L233) completa los datos que faltan en los chats del mismo vídeo.
- **Web ·** [`changeSubtitles({language, kind}: {language: string, kind: Kind}) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L273) → **PATCH `/api/chats/{chat_id}/subtitles`** con `{language, kind}` → **API ·** [`set_subtitle_track(chat_id: UUID, body: SubtitleSelection, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L239).
  - **API ·** [`update_subtitles(chat_id: UUID, account_id: UUID, selection: tuple[str, Kind] | None = None) → ChatDTO`](../../apps/api/app/routes/chats.py#L200) bloquea el chat en la primera transacción y devuelve el existente si la pista solicitada ya está activa. Las demás solicitudes comprueban que el chat esté libre y extraen la pista fuera de la transacción con [`load_transcript`](../../apps/api/app/transcripts.py#L293).
  - **API → PostgreSQL ·** En una segunda transacción vuelve a comprobar propiedad y disponibilidad. Si la fuente cambia, ajusta el rango a la duración y aumenta `context_version`. En una recarga, un cambio de fuente durante la extracción da 409 `context_changed`.
  - **Web ·** `storeChat` guarda el resultado. Un cambio en la clave de transcripción vuelve a disparar la lectura para el recuento.
- **Web ·** [`TranscriptDialog.refresh() → Promise<void>`](../../apps/web/src/components/TranscriptDialog.jsx#L32) → [`refreshSubtitles(id: string, report: (message: string) => void) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L280) → **POST `/api/chats/{chat_id}/subtitles/refresh`**, sin cuerpo → **API ·** [`refresh_subtitles(chat_id: UUID, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L244). Llama a `update_subtitles` con `selection=None` para volver a descargar la pista activa. Tras guardar el chat, el diálogo vuelve a pedir su transcripción.
- **Web ·** [Efecto de `TranscriptDialog`](../../apps/web/src/components/TranscriptDialog.jsx#L16) o [efecto de recuento](../../apps/web/src/components/Workspace.jsx#L78) → **GET `/api/chats/{chat_id}/transcript`** → **API ·** [`get_transcript(chat_id: UUID, account: CurrentAccount, download: bool = False) → TranscriptDTO | Response`](../../apps/api/app/routes/chats.py#L295). Consulta los segmentos de la fuente guardada en PostgreSQL y devuelve el vídeo completo.
  - **Web ·** [`formatTranscript(segments: Segment[], withTimestamps: boolean) → string`](../../apps/web/src/lib/video.js#L20) formatea el texto. [`copy() → Promise<void>`](../../apps/web/src/components/TranscriptDialog.jsx#L40) usa el portapapeles del navegador. [`download() → void`](../../apps/web/src/components/TranscriptDialog.jsx#L49) crea un `Blob` de texto y descarga el TXT localmente.

## Guardar el rango

- **Web ·** [`RangePanel.updateTime(side: "start" | "end", value: number) → boolean`](../../apps/web/src/components/VideoPanel.jsx#L85) pasa los segundos a [`editRange(start: number, end: number) → void`](../../apps/web/src/components/Workspace.jsx#L253), que actualiza el borrador.
  - **Web ·** [Efecto de guardado](../../apps/web/src/components/Workspace.jsx#L267) espera 350 ms cuando el chat está libre. [`saveRange(id: string, draft: {start: number, end: number}) → void`](../../apps/web/src/components/Workspace.jsx#L260) → **PATCH `/api/chats/{chat_id}/range`** con `draft` en JSON.
  - **API ·** [`set_range(chat_id: UUID, body: Range, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L249) recibe los límites como números finitos. Bloquea el chat, comprueba que no haya generación pendiente y valida que el final esté dentro del vídeo. Si el rango cambia, lo guarda e incrementa `context_version`.
  - **Web ·** `storeChat` aplica el rango confirmado y limpia ese borrador. Si falla, conserva el borrador y muestra el error para reintentar.

## Enviar una pregunta

```mermaid
sequenceDiagram
    participant W as ChatPanel y Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    participant O as OpenRouter
    W->>A: POST /api/chats/{id}/turns
    A->>D: Valida contexto, reserva cuota<br/>y registra el turno pending
    D-->>A: Confirma la transacción
    par Vídeo cuando hay evidencia
        A->>O: Chat Completions<br/>con segmentos y esquema JSON
        O-->>A: Respuesta y citas del vídeo
    and Web cuando el usuario la habilita
        A->>O: Chat Completions<br/>con herramienta de búsqueda
        O-->>A: Respuesta web<br/>y anotaciones URL
    end
    A->>D: Actualiza el turno<br/>a completed o failed
    A-->>W: 201 con TurnDTO
```

- **Web ·** [`submit(event: FormEvent) → Promise<void>`](../../apps/web/src/components/ChatPanel.jsx#L130) comprueba el formulario y conserva el mismo UUID si coinciden versión de contexto, prompt, texto y permiso web.
  - **Web ·** [`send(question: string, prompt: PromptDTO | undefined, operationId: string, allowExternalKnowledge: boolean) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L287) llama a [`sendTurn(api: Function, chatPath: string, body: TurnInput) → Promise<TurnDTO>`](../../apps/web/src/lib/api.js#L89).
  - **HTTP ·** **POST `/api/chats/{chat_id}/turns`** con [`TurnInput`](../../apps/api/app/routes/turns.py#L23). Envía `operation_id: UUID`, `context_version: int`, `question: str | null`, `prompt_id: UUID | null` y `allow_external_knowledge: bool`. Hace falta texto o un prompt. El límite de texto es 8000 caracteres o 2000 si acompaña a un prompt.
  - **API ·** [`create_turn(chat_id: UUID, body: TurnInput, account: CurrentAccount, response: Response) → TurnDTO`](../../apps/api/app/routes/turns.py#L134) prepara la huella del cuerpo y ejecuta tres fases.
    - **Admisión en PostgreSQL.** [`owned_chat(db: Session, account_id: UUID, chat_id: UUID, lock: bool = False) → Row[Chat, Source]`](../../apps/api/app/routes/chats.py#L66) comprueba propiedad y adquiere el bloqueo cuando se le pasa `lock=True`. Si ya existe la operación, [`use_existing(db: Session, existing: Operation, chat: Chat, fingerprint: str, response: Response) → TurnDTO`](../../apps/api/app/routes/turns.py#L76) comprueba su identidad y devuelve el turno persistido. Devuelve 202 si sigue pendiente y 200 si ya terminó. Un UUID reutilizado con otros datos da 409.
      - [`ensure_idle(db: Session, chat_id: UUID) → None`](../../apps/api/app/routes/chats.py#L87) llama a [`expire_pending(db: Session, chat_id: UUID) → None`](../../apps/api/app/routes/chats.py#L81), que marca los pendientes caducados como `failed`. Un pendiente vigente bloquea una generación nueva.
      - El handler compara `context_version` y toma segmentos enteros dentro del rango. Si faltan segmentos y la web está desactivada, devuelve 422. Si hay `prompt_id`, [`owned_prompt(db: Session, account_id: UUID, prompt_id: UUID) → SavedPrompt`](../../apps/api/app/routes/chats.py#L329) devuelve el prompt de la cuenta para guardar una copia de título, instrucciones y complemento.
      - [`build_messages(evidence: list[Segment], history: list[dict], question: str | None, snapshot: dict | None, video_metadata: dict, allow_external_knowledge: bool = False) → list[Message]`](../../apps/api/app/generation.py#L112) produce mensajes `{role: str, content: str}`. La rama de vídeo envía ID y texto de cada segmento. La web usa un extracto breve y una versión del historial con las respuestas web. El historial se limita a los turnos completados de la misma versión de contexto. [`input_token_bound(messages: list[Message]) → int`](../../apps/api/app/generation.py#L152) estima el tamaño con bytes UTF-8 y margen para el esquema. El handler ajusta la estimación con el historial y devuelve 422 si excede el límite.
      - [`provider_key() → str`](../../apps/api/app/generation.py#L305) lee `OPENROUTER_API_KEY` de la configuración. En EC2, Compose carga esta variable desde `/etc/yt-chat/api.env`. El handler inserta `Operation`, adquiere un bloqueo transaccional de admisión y llama a [`reserve_quota(db: Session, account_id: UUID, day: date) → None`](../../apps/api/app/routes/turns.py#L43), que incrementa los contadores UTC global y de cuenta o devuelve 429. Comprueba el límite de generaciones concurrentes, registra el turno `pending` con caducidad de 90 segundos y confirma la transacción.
    - **Generación fuera de la transacción.** [`generate(messages: list[Message], key: str, evidence: list[Segment], web_messages: list[Message] | None) → GeneratedTurn`](../../apps/api/app/generation.py#L157) ejecuta [`request_generation(... mismos argumentos) → GeneratedTurn`](../../apps/api/app/generation.py#L248). [`generation_attempt(request: Awaitable[T] | None, timeout: float) → T | ModelFailure | None`](../../apps/api/app/generation.py#L232) aplica el límite de tiempo y convierte errores de cada rama en un resultado manejable.
      - **Canal de ambas ramas ·** [`request_completion(client: AsyncClient, key: str, timeout: float, payload: dict) → dict`](../../apps/api/app/generation.py#L161) envía **POST HTTPS `https://openrouter.ai/api/v1/chat/completions`** con Bearer y JSON. Lee hasta 128 KiB y extrae `choices[0].message` si la generación terminó con `stop`. El navegador recibe el turno como JSON al finalizar.
      - **En paralelo.** `asyncio.gather` espera las ramas habilitadas.
        - **Vídeo, si hay evidencia ·** [`request_video_reply(client: AsyncClient, key: str, timeout: float, payload: dict, evidence: list[Segment]) → ModelReply`](../../apps/api/app/generation.py#L205) envía el modelo, el tope de salida, los mensajes y el esquema JSON. [`parse_video_reply(message: dict, evidence: list[Segment]) → ModelReply`](../../apps/api/app/generation.py#L182) valida `{answer: str, citations: list[int], insufficient_evidence: bool}` y calcula los IDs a partir de las citas inline. Si falla esta validación, pide una corrección al modelo una vez dentro de la misma rama.
        - **Web, si se habilitó ·** [`request_web_reply(client: AsyncClient, key: str, timeout: float, payload: dict) → tuple[str, list[WebSource]]`](../../apps/api/app/generation.py#L221) envía mensajes web y la herramienta requerida `openrouter:web_search` con motor Parallel. [`extract_web_sources(message: dict) → list[WebSource]`](../../apps/api/app/generation.py#L89) devuelve anotaciones URL válidas y únicas como `{url: str, title: str}`. La respuesta web visible requiere texto y fuentes.
      - **Resultado de las ramas ·** [`GeneratedTurn`](../../apps/api/app/generation.py#L83) contiene `video: ModelReply | None`, `web_answer: str | None` y `web_sources: list[WebSource]`. Si falla la web y el vídeo es válido, se conserva el vídeo. Si falla el vídeo, una respuesta web con contenido puede completar el turno.
    - **Cierre en PostgreSQL.** [`verified_citations(reply: ModelReply, evidence: list[Segment]) → list[Segment]`](../../apps/api/app/generation.py#L312) comprueba las referencias y recupera los segmentos citados. Una excepción `ModelFailure` produce `status="failed"` y su código en `error`. La segunda transacción actualiza el turno si sigue `pending`, llama a [`find_turn(db: Session, chat_id: UUID, operation_id: UUID) → Turn`](../../apps/api/app/routes/turns.py#L69) y serializa con [`show_turn(turn: Turn, source: Source) → TurnDTO`](../../apps/api/app/routes/turns.py#L56), HTTP 201 para el turno recién creado.
  - **Web ·** `send` inserta o sustituye el turno en la conversación y actualiza el orden de actividad. [`Answer({turn, videoId, onSeek}) → JSX.Element`](../../apps/web/src/components/ChatPanel.jsx#L20) muestra los bloques de vídeo y web que llegaron. Si la API señala `context_changed`, la web recarga el chat y presenta el error para que la persona confirme el nuevo contexto.

## Recuperar un turno

- **Web ·** [`sendTurn`](../../apps/web/src/lib/api.js#L89) consulta **GET `/api/chats/{chat_id}/operations/{operation_id}`** si el POST falla por red o devuelve un 5xx sin código o con `service_unavailable`. Si recibe `operation_not_found`, repite el POST con el mismo cuerpo y UUID.
  - **API ·** [`get_operation(chat_id: UUID, operation_id: UUID, account: CurrentAccount, response: Response) → TurnDTO`](../../apps/api/app/routes/turns.py#L121) comprueba el chat y busca la operación por cuenta e ID. Aplica `expire_pending` y devuelve 202 si el turno sigue pendiente o 200 para un estado definitivo. Si la operación existe y se borró el turno, devuelve 410 `turn_removed`.
- **Web ·** [`refresh() → Promise<void>` del efecto de pendientes](../../apps/web/src/components/Workspace.jsx#L136) consulta el mismo GET cada dos segundos cuando hay un pendiente y Workspace está libre. Sustituye el turno cuando termina. Ante 404 o 410, vuelve a cargar la lista. La limpieza del efecto cancela la petición y el temporizador, por ejemplo al cambiar de chat.

## Gestionar el historial y los prompts

- **Recargar un chat · Web ·** [`send`](../../apps/web/src/components/Workspace.jsx#L300) ante `context_changed`, o [`confirmAction`](../../apps/web/src/components/Workspace.jsx#L322) después de vaciar turnos → **GET `/api/chats/{chat_id}`** → **API ·** [`get_chat(chat_id: UUID, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L171). Consulta chat, fuente y etiquetas de la cuenta. `storeChat` actualiza la copia de React.
- **Eliminar un chat · Web ·** [`confirmAction() → void`](../../apps/web/src/components/Workspace.jsx#L313) usa el chat del diálogo → **DELETE `/api/chats/{chat_id}`** → **API ·** [`delete_chat(chat_id: UUID, account: CurrentAccount) → None`](../../apps/api/app/routes/chats.py#L312). Bloquea el chat, comprueba que esté libre y lo elimina dentro de una transacción. PostgreSQL elimina las filas dependientes definidas con cascada. Tras 204, React retira el chat de la lista y elige otro si era el activo. [Modelos SQL](../../apps/api/app/models.py#L53)
- **Vaciar un chat · Web ·** [`confirmAction() → void`](../../apps/web/src/components/Workspace.jsx#L313) → **DELETE `/api/chats/{chat_id}/turns`** → **API ·** [`clear_turns(chat_id: UUID, account: CurrentAccount) → None`](../../apps/api/app/routes/chats.py#L320). Bloquea el chat, comprueba que esté libre, borra sus turnos e incrementa `context_version`. Tras 204, React vacía la conversación visible y vuelve a pedir el chat para refrescar la versión.
- **Eliminar un turno · Web ·** [`confirmTurnDeletion() → void`](../../apps/web/src/components/Workspace.jsx#L332) usa `chatId/turnId: string` del diálogo → **DELETE `/api/chats/{chat_id}/turns/{turn_id}`** → **API ·** [`delete_turn(chat_id: UUID, turn_id: UUID, account: CurrentAccount) → None`](../../apps/api/app/routes/turns.py#L113). Bloquea el chat, verifica que esté libre y borra el turno dentro del chat. Tras 204, React filtra el turno del estado visible.
- **Editar etiquetas · Web ·** [`saveTags(event: FormEvent) → void`](../../apps/web/src/components/Workspace.jsx#L343) obtiene una etiqueta por línea → **PUT `/api/chats/{chat_id}/tags`** con `{tags: string[]}` → **API ·** [`replace_tags(chat_id: UUID, body: ChatTags, account: CurrentAccount) → ChatDTO`](../../apps/api/app/routes/chats.py#L271). Deduplica los nombres con `casefold`, bloquea el chat y reemplaza las asociaciones `ChatTag` en una transacción. React aplica la respuesta con `storeChat`.
- **Gestionar prompts · Web ·** [`PromptsDialog`](../../apps/web/src/components/PromptsDialog.jsx#L5) consume la lista ya cargada. El guardado envía [`PromptInput`](../../apps/api/app/routes/chats.py#L61), con `title: str` e `instructions: str`.
  - **Crear ·** [`savePrompt({title, instructions}: PromptInput) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L352) → **POST `/api/prompts`** → **API ·** [`create_prompt(body: PromptInput, account: CurrentAccount) → PromptDTO`](../../apps/api/app/routes/chats.py#L354). Inserta `SavedPrompt` para la cuenta y responde 201. React lo añade a la lista.
  - **Editar ·** [`savePrompt({id, title, instructions}: PromptDTO) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L352) → **PUT `/api/prompts/{prompt_id}`** con título e instrucciones → **API ·** [`replace_prompt(prompt_id: UUID, body: PromptInput, account: CurrentAccount) → PromptDTO`](../../apps/api/app/routes/chats.py#L369). `owned_prompt` comprueba la cuenta. PostgreSQL guarda los nuevos campos y React sustituye la entrada.
  - **Eliminar ·** [`deletePrompt(id: string) → Promise<boolean>`](../../apps/web/src/components/Workspace.jsx#L362) → **DELETE `/api/prompts/{prompt_id}`** → **API ·** [`delete_prompt(prompt_id: UUID, account: CurrentAccount) → None`](../../apps/api/app/routes/chats.py#L377). Comprueba propiedad y elimina el prompt. React lo retira al recibir 204.

## Rutas sin llamada desde React

| HTTP | Función y recorrido |
| --- | --- |
| **GET `/api/health`** | **API ·** [`health() → {status: str}`](../../apps/api/app/main.py#L88) devuelve `{"status":"ok"}` desde FastAPI. |
| **GET `/api/ready`** | **API ·** [`readiness() → {status: str}`](../../apps/api/app/main.py#L93) ejecuta `SELECT 1` en PostgreSQL antes de responder. Lo invocan los healthchecks de [Compose local](../../compose.local.yaml) y [Compose EC2](../../compose.yaml). |
| **GET `/api/docs`** y **GET `/api/openapi.json`** | **API ·** [Configuración de FastAPI](../../apps/api/app/main.py#L65) registra la UI de Swagger y el esquema OpenAPI. |
| **GET `/api/usage`** | **API ·** [`usage(account: CurrentAccount) → UsageDTO`](../../apps/api/app/routes/turns.py#L86) consulta `DailyQuota` para el día UTC. Devuelve `reset_at: str` y los enteros `user_used`, `global_used`, `daily_user_limit`, `daily_global_limit`, `max_context_tokens` y `max_output_tokens`. |
| **GET `/api/tags`** | **API ·** [`list_tags(account: CurrentAccount, limit: int, offset: int) → Page<TagDTO>`](../../apps/api/app/routes/chats.py#L263) consulta las etiquetas de la cuenta en PostgreSQL. |
| **GET `/api/prompts/{prompt_id}`** | **API ·** [`get_prompt(prompt_id: UUID, account: CurrentAccount) → PromptDTO`](../../apps/api/app/routes/chats.py#L363) llama a `owned_prompt` y serializa el resultado de PostgreSQL. |
| **GET `/api/chats/{chat_id}/transcript?download=true`** | **API ·** [`get_transcript`](../../apps/api/app/routes/chats.py#L295) devuelve una `Response` de texto con `Content-Disposition: attachment`. [`timestamp(seconds: float) → str`](../../apps/api/app/routes/chats.py#L286) formatea los límites de cada segmento. |

[Índice de arquitectura](overview.md) · [Nivel 3 · Componentes](c4/03-components.md)
