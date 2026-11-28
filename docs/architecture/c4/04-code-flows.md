# C4 · Nivel 4 · Flujos de código

Referencia de la ejecución de YT Chat, desde los componentes de React y las rutas HTTP hasta PostgreSQL y los servicios externos.

## Índice

1. [Infraestructura común](#infraestructura-común)
   - [Canal HTTP](#canal-http)
   - [Autenticación y autorización](#autenticación-y-autorización)
   - [Persistencia y transacciones](#persistencia-y-transacciones)
   - [Paginación y mutaciones](#paginación-y-mutaciones)
2. [Contratos de datos](#contratos-de-datos)
   - [Usuarios y sesión](#usuarios-y-sesión)
   - [Chats y transcripciones](#chats-y-transcripciones)
   - [Turnos y respuestas](#turnos-y-respuestas)
   - [Etiquetas, prompts y paginación](#etiquetas-prompts-y-paginación)
3. [Flujos de ejecución](#flujos-de-ejecución)
   1. [Sesión](#sesión)
   2. [Abrir el workspace o cambiar de chat](#abrir-el-workspace-o-cambiar-de-chat)
   3. [Crear un chat](#crear-un-chat)
   4. [Cambiar pista, actualizar o leer la transcripción](#cambiar-pista-actualizar-o-leer-la-transcripción)
   5. [Guardar el rango](#guardar-el-rango)
   6. [Enviar una pregunta](#enviar-una-pregunta)
   7. [Recuperar un turno](#recuperar-un-turno)
   8. [Gestionar el historial y los prompts](#gestionar-el-historial-y-los-prompts)
4. [Referencia de endpoints](#referencia-de-endpoints)
   - [Rutas utilizadas por React](#rutas-utilizadas-por-react)
   - [Rutas sin llamada desde React](#rutas-sin-llamada-desde-react)

**Web** identifica React en `apps/web` y **API** identifica FastAPI en `apps/api`. Las firmas incluyen tipos documentales para las funciones sin anotaciones y los diccionarios que se serializan.

## Infraestructura común

### Canal HTTP

**Web** · [Workspace.jsx:69](../../../apps/web/src/components/Workspace.jsx#L69) · [api.js:45](../../../apps/web/src/lib/api.js#L45)

```typescript
type RequestOptions = {
  method?: string;
  body?: object;
  signal?: AbortSignal;
};

api<T>(path: string, options?: RequestOptions): Promise<T | null>
request<T>(path: string, options?: RequestOptions): Promise<T | null>
```

`request` antepone `/api`, usa las cookies del mismo origen y serializa a JSON cuando recibe un cuerpo. Un 204 se convierte en `null`. Si hay respuesta HTTP con error, lanza un `Error` con `status` y, cuando está disponible, `code` de `detail.code`. Los efectos de lectura pasan su `AbortSignal` a `fetch` y omiten actualizaciones de estado tras cancelar.

**Proxy HTTP.** Caddy conserva método, ruta y query al reenviar a `api:8000`. En desarrollo, Vite dirige `/api` a `127.0.0.1:8001`. [routes.caddy:8](../../../apps/web/routes.caddy#L8) · [vite.config.js:4](../../../apps/web/vite.config.js#L4)

**API** · [main.py:23](../../../apps/api/app/main.py#L23) · [main.py:73](../../../apps/api/app/main.py#L73) · [main.py:82](../../../apps/api/app/main.py#L82)

```python
async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None
invalid_request(request: Request, exc: RequestValidationError) -> JSONResponse
service_error(request: Request, exc: Exception) -> JSONResponse
```

`ApiRequests` intercepta `/api/*` y añade `Cache-Control: no-store`. FastAPI resuelve la ruta, los parámetros de consulta, los modelos Pydantic y las dependencias.

| HTTP | Código | Causa |
| --- | --- | --- |
| 403 | `invalid_origin` | El `Origin` de una mutación difiere de `WEB_ORIGIN`. |
| 413 | `body_too_large` | El cuerpo de una mutación supera 96 KiB. |
| 422 | `invalid_request` | FastAPI rechaza la petición. `detail.fields` indica ubicación y tipo de cada fallo. |
| 503 | `service_unavailable` | Excepción registrada de configuración de base de datos, SQLAlchemy o AWS. |

### Autenticación y autorización

**API → PostgreSQL** · [auth.py:29](../../../apps/api/app/routes/auth.py#L29) · [auth.py:33](../../../apps/api/app/routes/auth.py#L33)

```python
digest(value: str) -> str
require_account(request: Request) -> Account
```

`CurrentAccount` lee la cookie `ytchat_session`, calcula su SHA-256 y busca una sesión vigente y su cuenta. Si no hay sesión, devuelve 401 `session_required`. El wrapper de Workspace avisa a App para desmontar la sesión si la petición sigue activa. Los handlers usan `account.id` para acotar las consultas y comprobar propiedad.

### Persistencia y transacciones

**API → PostgreSQL** · [db.py:16](../../../apps/api/app/db.py#L16) · [db.py:32](../../../apps/api/app/db.py#L32) · [compose.yaml:14](../../../compose.yaml#L14)

```python
engine() -> Engine
db_session() -> Session
```

SQLAlchemy usa psycopg. Los bloques `db.begin()` confirman al salir correctamente y revierten si hay excepción. En EC2, Compose carga `DATABASE_URL` y `OPENROUTER_API_KEY` desde `/etc/yt-chat/api.env` en el entorno de FastAPI.

**API · Acceso al chat y control de generación** · [chats.py:66](../../../apps/api/app/routes/chats.py#L66) · [chats.py:81](../../../apps/api/app/routes/chats.py#L81) · [chats.py:87](../../../apps/api/app/routes/chats.py#L87)

```python
owned_chat(db: Session, account_id: UUID, chat_id: UUID, *, lock: bool = False) -> Row[Chat, Source]
expire_pending(db: Session, chat_id: UUID) -> None
ensure_idle(db: Session, chat_id: UUID) -> None
```

`owned_chat` devuelve el chat y su fuente, o 404 `chat_not_found`. Con `lock=True` bloquea la fila de `Chat` hasta el final de la transacción. `ensure_idle` marca los turnos pendientes caducados como `failed` con `generation_interrupted` y devuelve 409 `generation_pending` si queda un pendiente vigente.

### Paginación y mutaciones

**Web** · [api.js:66](../../../apps/web/src/lib/api.js#L66) · [Workspace.jsx:183](../../../apps/web/src/components/Workspace.jsx#L183)

```typescript
list<T>(api: Function, path: string, signal: AbortSignal): Promise<T[]>
run(action: string, task: () => Promise<void>, report?: (message: string) => void): Promise<boolean>
```

`list` pide páginas de 100 elementos en serie con el mismo `signal` hasta que `next_offset` es `null`. `run` ejecuta una mutación de Workspace a la vez. Si ya hay una en curso devuelve `false`. Durante la ejecución actualiza `busy`, comunica los errores y libera el estado al terminar. Ante `generation_pending`, solicita una recarga de los turnos.

**API** · [chats.py:133](../../../apps/api/app/routes/chats.py#L133)

```python
page(items: list[T], limit: int, offset: int) -> Page[T]
```

El handler consulta hasta `limit + 1` filas. Si hay una fila adicional, `next_offset` es `offset + limit`.

## Contratos de datos

Las definiciones TypeScript representan los datos que pasan por el código. En JSON, los UUID y las fechas se serializan como cadenas, los tiempos del vídeo se expresan en segundos y los enteros de Python llegan a JavaScript como `number`.

### Usuarios y sesión

**API** · [auth.py:51](../../../apps/api/app/routes/auth.py#L51) · [auth.py:57](../../../apps/api/app/routes/auth.py#L57) · [auth.py:78](../../../apps/api/app/routes/auth.py#L78)

```typescript
type UUID = string;

interface UserResponse {
  id: UUID;
  display_name: string | null;
}

type Credential = { credential: string };
type GoogleChallenge = { nonce: string; client_id: string };
```

### Chats y transcripciones

**API** · [chats.py:106](../../../apps/api/app/routes/chats.py#L106) · [chats.py:178](../../../apps/api/app/routes/chats.py#L178) · [chats.py:295](../../../apps/api/app/routes/chats.py#L295) · [transcripts.py:108](../../../apps/api/app/transcripts.py#L108) · [transcripts.py:115](../../../apps/api/app/transcripts.py#L115)

```typescript
type Kind = "manual" | "automatic";
type VideoRange = { start: number; end: number };

interface VideoMetadata {
  channel_name: string | null;
  video_description: string | null;
  published_on: string | null;
}

interface ChatDTO extends VideoMetadata {
  // Identidad y vídeo
  id: UUID;
  video_id: string;
  title: string;
  duration: number;

  // Fuente y contexto
  source_version: string;
  language: string;
  subtitle_kind: Kind;
  subtitle_tracks?: Track[];
  range: VideoRange;
  context_version: number;

  // Historial
  tags: TagDTO[];
  created_at: string;
  updated_at: string;
}

interface Track {
  language: string;
  kind: Kind;
  locale: string;
  name: string;
}

interface Segment extends VideoRange {
  id: number;
  text: string;
}

interface TranscriptDTO {
  scope: "full_video";
  video_id: string;
  source_version: string;
  language: string;
  subtitle_kind: Kind;
  segments: Segment[];
}

interface TracksWithMetadata extends VideoMetadata {
  tracks: Track[];
}
```

| Campo | Significado |
| --- | --- |
| `range` | Intervalo guardado para una pregunta. `TranscriptDTO` contiene los segmentos de todo el vídeo. |
| `source_version` | Hash que identifica la versión de la fuente de subtítulos. |
| `context_version` | Versión del contexto del chat. Cambia al modificar rango o fuente y al vaciar los turnos. |
| `subtitle_tracks` | Catálogo opcional. Si falta, el selector lo solicita al activar el chat. |

**Web** · [api.js:77](../../../apps/web/src/lib/api.js#L77)

```typescript
interface ChatView {
  id: UUID;
  videoId: string;
  title: string;
  duration: number;
  channelName: string | null;
  videoDescription: string | null;
  publishedOn: string | null;
  updatedAt: string;
  start: number;
  end: number;
  contextVersion: number;
  tags: string[];
  language: string;
  subtitleKind: Kind;
  sourceVersion: string;
  subtitleTracks?: Track[];
}
```

### Turnos y respuestas

**API** · [turns.py:23](../../../apps/api/app/routes/turns.py#L23) · [turns.py:56](../../../apps/api/app/routes/turns.py#L56)

```typescript
interface TurnInput {
  operation_id: UUID;
  context_version: number;
  question?: string | null;
  prompt_id?: UUID | null;
  allow_external_knowledge?: boolean;
}

type PromptSnapshot = {
  title: string;
  instructions: string;
  complement: string | null;
};

type WebSource = { url: string; title: string };

interface TurnDTO {
  // Entrada y operación
  id: UUID;
  operation_id: UUID;
  question: string | null;
  prompt: PromptSnapshot | null;

  // Resultado
  answer: string | null;
  citations: Segment[];
  web_answer: string | null;
  web_sources: WebSource[];
  insufficient_evidence: boolean;
  status: "pending" | "completed" | "failed";
  error: string | null;

  // Fuente y contexto del turno
  source_version: string;
  video_id: string;
  language: string;
  subtitle_kind: Kind;
  range: VideoRange;
  context_version: number;
  created_at: string;
}
```

`TurnInput` requiere texto o un prompt guardado. El texto admite hasta 8000 caracteres, o 2000 si acompaña a un prompt. `allow_external_knowledge` vale `false` por defecto. El turno conserva la fuente, el rango y una copia del prompt que se usaron al generar.

### Etiquetas, prompts y paginación

**API** · [chats.py:61](../../../apps/api/app/routes/chats.py#L61) · [chats.py:133](../../../apps/api/app/routes/chats.py#L133) · [chats.py:263](../../../apps/api/app/routes/chats.py#L263) · [chats.py:336](../../../apps/api/app/routes/chats.py#L336) · [turns.py:86](../../../apps/api/app/routes/turns.py#L86)

```typescript
type TagDTO = { id: UUID; name: string };
type PromptInput = { title: string; instructions: string };
type PromptDTO = PromptInput & { id: UUID };
type Page<T> = { items: T[]; next_offset: number | null };

interface UsageDTO {
  reset_at: string;
  user_used: number;
  global_used: number;
  daily_user_limit: number;
  daily_global_limit: number;
  max_context_tokens: number;
  max_output_tokens: number;
}
```

## Flujos de ejecución

### Sesión

**Disparador.** Montar App, entrar con Google o pulsar «Cerrar sesión».

**Componentes.** Web · API · Google Identity · PostgreSQL.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant G as Google Identity
    participant D as PostgreSQL
    W->>A: GET /api/auth/me
    A->>D: Busca la sesión vigente
    alt Sesión válida
        A-->>W: UserResponse
    else Sin sesión
        A-->>W: 401
        W->>G: Carga el SDK
        W->>A: POST /api/auth/google/challenge
        A->>D: Guarda el intento
        A-->>W: nonce, client_id y cookie de intento
        W->>G: Autenticación en popup
        G-->>W: Credencial
        W->>A: POST /api/auth/google
        A->>G: Verifica el ID token
        A->>D: Consume el intento y guarda la sesión
        A-->>W: UserResponse y cookie de sesión
    end
    opt Cerrar sesión
        W->>A: POST /api/auth/logout
        A->>D: Elimina la sesión
        A-->>W: 204 y eliminación de cookie
    end
```

#### 1. Comprobar sesión existente

`GET /api/auth/me` · sin cuerpo · `200 UserResponse`

**Web → API** · [App.jsx:15](../../../apps/web/src/App.jsx#L15) · [auth.py:147](../../../apps/api/app/routes/auth.py#L147)

```python
me(account: CurrentAccount) -> UserResponse
```

App monta Workspace con la cuenta recibida. Ante 401 muestra GoogleLogin. Al limpiar el efecto cancela la petición.

#### 2. Preparar el acceso con Google

`POST /api/auth/google/challenge` · sin cuerpo · `200 GoogleChallenge`

**Web** · [GoogleLogin.jsx:47](../../../apps/web/src/components/GoogleLogin.jsx#L47) · [GoogleLogin.jsx:8](../../../apps/web/src/components/GoogleLogin.jsx#L8)

```typescript
prepare(): Promise<void>
loadGoogle(): Promise<GoogleIdentity>
```

`prepare` espera el SDK de `https://accounts.google.com/gsi/client` y solicita el desafío.

**API → PostgreSQL** · [auth.py:78](../../../apps/api/app/routes/auth.py#L78)

```python
challenge(response: Response) -> dict
```

Genera un nonce y un token, borra los intentos caducados y guarda el nonce, el hash del token y una caducidad de cinco minutos. Devuelve el nonce y el client ID, con la cookie HttpOnly `ytchat_google_attempt`.

**Web → Google.** `identity.initialize({ client_id, nonce, ux_mode, callback })` configura el popup y `renderButton` muestra el botón. El callback recibe `{ credential: string }`.

#### 3. Verificar la credencial y crear la sesión

`POST /api/auth/google` · `Credential` y cookie del intento · `200 UserResponse`

**API** · [auth.py:92](../../../apps/api/app/routes/auth.py#L92) · [auth.py:67](../../../apps/api/app/routes/auth.py#L67)

```python
login(body: Credential, request: Request, response: Response) -> UserResponse
verify_google(credential: str, client_id: str) -> dict
```

1. **Google.** `verify_google` verifica el ID token con `google-auth`, los certificados de Google y el client ID. El handler valida `sub` y el nonce. Si hay lista de acceso, exige un `sub` permitido o un correo verificado permitido.
2. **PostgreSQL.** Una transacción consume el intento vigente por hash y nonce, crea o actualiza `Account`, elimina la sesión de la cookie anterior si existe y guarda la nueva con siete días de vigencia en base de datos.
3. **API → Web.** Devuelve la cuenta, establece `ytchat_session` como HttpOnly y elimina la cookie del intento. `onLogin(account: UserResponse)` actualiza App y monta Workspace.

#### 4. Cerrar sesión

`POST /api/auth/logout` · sin cuerpo · `204 No Content`

**Web → API** · [Workspace.jsx:423](../../../apps/web/src/components/Workspace.jsx#L423) · [auth.py:152](../../../apps/api/app/routes/auth.py#L152)

```python
logout(request: Request) -> Response
```

Si recibe la cookie, calcula su SHA-256 y elimina la fila de `sessions` cuyo `token_hash` coincide. Devuelve un `Set-Cookie` para borrar `ytchat_session`. React desmonta Workspace al completarse la petición.

#### Errores y casos especiales de sesión

| Respuesta | Efecto |
| --- | --- |
| 401 en `/auth/me` | App ofrece el acceso con Google. Otros fallos de esta lectura muestran «Reintentar conexión». |
| 401 `invalid_google_attempt` o `invalid_google_credential` | El intento falta, expiró o no coincide, o la credencial es inválida. |
| 403 `account_not_allowed` | La cuenta no cumple la lista de acceso configurada. |
| 503 `google_unavailable` | Falta el client ID o falla el transporte al verificar la credencial. |

### Abrir el workspace o cambiar de chat

**Disparador.** Montar Workspace con una cuenta, reintentar la carga del historial o cambiar el chat activo.

**Componentes.** Web · API · PostgreSQL · YouTube.

```mermaid
sequenceDiagram
    participant W as Workspace
    participant A as FastAPI
    participant Y as YouTube
    par Historial
        W->>A: GET /api/chats por páginas
        A-->>W: Page de chats
    and Prompts
        W->>A: GET /api/prompts por páginas
        A-->>W: Page de prompts
    end
    Note over W: Selección inicial o manual
    opt Hay un chat activo
        par Conversación
            W->>A: GET /api/chats/{id}/turns
        and Recuento de palabras
            W->>A: GET /api/chats/{id}/transcript
        and Catálogo si faltan pistas
            W->>A: GET /api/chats/{id}/subtitles
        and Montaje del reproductor
            W->>Y: Iframe y script
        end
    end
```

#### 1. Cargar historial y prompts

**Web** · [Workspace.jsx:101](../../../apps/web/src/components/Workspace.jsx#L101) · [api.js:66](../../../apps/web/src/lib/api.js#L66)

`Promise.all` inicia ambas listas con un mismo `AbortSignal`. Cada lista recorre sus páginas en serie.

| Rama | Petición | Respuesta |
| --- | --- | --- |
| Historial | `GET /api/chats?limit=100&offset=…` | `Page<ChatDTO>` |
| Prompts | `GET /api/prompts?limit=100&offset=…` | `Page<PromptDTO>` |

**API → PostgreSQL** · [chats.py:151](../../../apps/api/app/routes/chats.py#L151) · [chats.py:93](../../../apps/api/app/routes/chats.py#L93) · [chats.py:341](../../../apps/api/app/routes/chats.py#L341)

```python
list_chats(
    account: CurrentAccount, limit: int, offset: int, tag_id: list[UUID] | None = None
) -> Page[ChatDTO]
chat_tags(db: Session, account_id: UUID, chat_ids: list[UUID]) -> dict[UUID, list[TagDTO]]
list_prompts(account: CurrentAccount, limit: int, offset: int, q: str = "") -> Page[PromptDTO]
```

La lista de chats ordena por actividad descendente y adjunta las etiquetas. El filtro opcional `tag_id` acepta cualquier coincidencia. Los prompts se ordenan por título e ID y admiten un filtro `q` por título. Workspace carga el catálogo completo.

#### 2. Seleccionar un chat

**Web** · [api.js:77](../../../apps/web/src/lib/api.js#L77) · [Workspace.jsx:201](../../../apps/web/src/components/Workspace.jsx#L201)

```typescript
chatFromApi(chat: ChatDTO): ChatView
selectChat(item?: ChatView): void
```

Al recibir ambas listas, Workspace convierte los chats a `ChatView` y activa el primero si existe. Al elegir un chat distinto, `selectChat` reinicia el borrador de rango y limpia la conversación visible. Los efectos y componentes del chat activo lanzan las siguientes ramas de forma independiente.

#### 3. Cargar conversación y transcripción

`GET /api/chats/{chat_id}/turns?limit=100&offset=…` · `200 Page<TurnDTO>`

**Web → API → PostgreSQL** · [Workspace.jsx:119](../../../apps/web/src/components/Workspace.jsx#L119) · [turns.py:102](../../../apps/api/app/routes/turns.py#L102)

```python
list_turns(chat_id: UUID, account: CurrentAccount, limit: int, offset: int) -> Page[TurnDTO]
```

La API comprueba propiedad, marca como fallidos los pendientes caducados y devuelve los turnos con su fuente en orden descendente. React invierte la lista y activa la [consulta de estado](#recuperar-un-turno) si hay un pendiente.

`GET /api/chats/{chat_id}/transcript` · `200 TranscriptDTO`

**Web** · [Workspace.jsx:78](../../../apps/web/src/components/Workspace.jsx#L78) · [video.js:66](../../../apps/web/src/lib/video.js#L66) · [video.js:84](../../../apps/web/src/lib/video.js#L84)

```typescript
type CountedSegment = { start: number; end: number; words: number };

subtitleWordCounts(segments: Segment[], language: string): CountedSegment[]
wordsInRange(subtitles: CountedSegment[], start: number, end: number): number
```

Workspace carga los segmentos para contar palabras y recalcula el total localmente al cambiar el rango. El efecto vuelve a pedir los segmentos cuando cambia la clave de transcripción. Véase [lectura de la transcripción guardada](#cambiar-pista-actualizar-o-leer-la-transcripción).

#### 4. Cargar pistas y reproductor

**Pistas.** `SubtitlePicker` [pide el catálogo con metadatos](#cambiar-pista-actualizar-o-leer-la-transcripción) si el chat carece de `subtitleTracks`. [VideoPanel.jsx:197](../../../apps/web/src/components/VideoPanel.jsx#L197)

**Web → YouTube** · [YouTubePlayer.jsx:24](../../../apps/web/src/components/YouTubePlayer.jsx#L24) · [YouTubePlayer.jsx:5](../../../apps/web/src/components/YouTubePlayer.jsx#L5) · [Workspace.jsx:374](../../../apps/web/src/components/Workspace.jsx#L374)

```typescript
type Seek = { seconds: number; revision: number } | null;

YouTubePlayer(props: {
  videoId: string;
  title: string;
  seek: Seek;
  onTime: (seek: Seek, seconds: number | null) => void;
}): JSX.Element
loadPlayerApi(): Promise<PlayerConstructor | null>
seekTo(seconds: number): void
```

El navegador carga el iframe `https://www.youtube-nocookie.com/embed/{videoId}` con `origin`, `start`, `autoplay` y `enablejsapi`. El script `https://www.youtube.com/iframe_api` permite consultar la posición cada 500 ms. Al pulsar una cita, `seekTo` cambia `seek` y React recrea el iframe en ese instante.

#### Errores y cancelación del workspace

- Si falla cualquiera de las listas iniciales, Workspace marca la carga del historial como fallida y permite reintentar.
- Turnos, transcripción y pistas registran sus fallos por separado.
- Al limpiar los efectos, React cancela sus peticiones. Un cambio de chat limpia los efectos ligados al chat anterior.

### Crear un chat

**Disparador.** Enviar el formulario con la URL de un vídeo individual.

**Componentes.** Web · API · PostgreSQL · YouTube.

```mermaid
sequenceDiagram
    participant W as Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    participant Y as YouTube
    W->>A: POST /api/chats
    A->>D: Adquiere un cupo de extracción
    A->>Y: Consulta metadatos y descarga la pista
    A->>D: Libera el cupo
    A->>D: Guarda la fuente y crea el chat
    A-->>W: 201 y chat con rango completo
```

#### 1. Enviar y validar la URL

`POST /api/chats` · `{ url: string }` · `201 ChatDTO`

**Web** · [Workspace.jsx:243](../../../apps/web/src/components/Workspace.jsx#L243)

```typescript
loadVideo(event: FormEvent): Promise<boolean>
```

**API** · [chats.py:138](../../../apps/api/app/routes/chats.py#L138) · [transcripts.py:24](../../../apps/api/app/transcripts.py#L24)

```python
create_chat(body: NewChat, account: CurrentAccount) -> ChatDTO
video_id(url: str) -> str
```

Workspace recorta la URL y ejecuta la mutación con `run`. La API valida la URL y extrae el ID del vídeo.

#### 2. Extraer la fuente bajo un cupo temporal

**API → PostgreSQL → YouTube** · [extraction.py:15](../../../apps/api/app/extraction.py#L15) · [transcripts.py:293](../../../apps/api/app/transcripts.py#L293) · [transcripts.py:299](../../../apps/api/app/transcripts.py#L299)

```python
extraction_slot() -> ContextManager[None]
load_transcript(identifier: str, selection: tuple[str, Kind] | None = None) -> SourceData
extract_transcript(
    identifier: str, selection: tuple[str, Kind] | None, config: Settings, cookies: Path | None
) -> SourceData
```

El cupo se registra en `ExtractionLease` con caducidad y se libera desde `finally`. La extracción ocurre antes de la transacción que crea el chat. `load_transcript` prepara la configuración y las cookies temporales si están habilitadas.

**Metadatos y pistas** · [transcripts.py:233](../../../apps/api/app/transcripts.py#L233) · [transcripts.py:194](../../../apps/api/app/transcripts.py#L194) · [transcripts.py:155](../../../apps/api/app/transcripts.py#L155) · [transcripts.py:51](../../../apps/api/app/transcripts.py#L51)

```python
video_metadata(identifier: str, timeout: float, *options: str) -> dict
yt_dlp_metadata(url: str, timeout: float, *options: str) -> dict
run_yt_dlp(timeout: float, *options: str, file_limit: int | None = None) -> bytes
subtitle_tracks(metadata: dict) -> dict[tuple[str, Kind], dict]
```

El subproceso de `yt-dlp` devuelve metadatos JSON. La API valida la duración, ordena las pistas y usa la solicitada o la primera por prioridad.

**Descarga y normalización** · [transcripts.py:347](../../../apps/api/app/transcripts.py#L347) · [transcripts.py:374](../../../apps/api/app/transcripts.py#L374) · [transcripts.py:115](../../../apps/api/app/transcripts.py#L115)

```python
download_authenticated_track(
    identifier: str, code: str, kind: str, cookies: Path, timeout: float, max_bytes: int
) -> bytes
async def download_track(url: str, remaining: float, max_bytes: int) -> bytearray
normalize(payload: dict, duration: float) -> list[Segment]
```

La pista se descarga en JSON3. Con cookies se usa el subproceso. Sin ellas, HTTPX hace un GET HTTPS. `normalize` filtra, ordena y numera los segmentos.

**Descripción del vídeo** · [transcripts.py:207](../../../apps/api/app/transcripts.py#L207) · [transcripts.py:261](../../../apps/api/app/transcripts.py#L261)

```python
load_channel_metadata(channel_id: object, deadline: float, *options: str) -> dict
describe_video(metadata: dict, channel_name: object = None) -> dict
```

Si queda tiempo, la API intenta completar los datos del canal. `SourceData` reúne la descripción del vídeo, los segmentos, la pista activa, el hash de versión y las pistas disponibles.

#### 3. Guardar la fuente y activar el chat

**API → PostgreSQL** · [chats.py:121](../../../apps/api/app/routes/chats.py#L121) · [chats.py:106](../../../apps/api/app/routes/chats.py#L106)

```python
store_source(db: Session, source_data: SourceData) -> Source
show_chat(chat: Chat, source: Source, tags: list[TagDTO], subtitle_tracks: list[Track] | None = None) -> ChatDTO
```

La API inserta o reutiliza la fuente por `(video_id, version)` y crea un `Chat` con el rango `[0, duration]` en la misma transacción. Cada creación aceptada inserta un chat, aunque reutilice la fuente.

**Web** · [Workspace.jsx:218](../../../apps/web/src/components/Workspace.jsx#L218)

```typescript
storeChat(data: ChatDTO): ChatView
```

Workspace convierte y ordena el chat, lo activa con `selectChat` y muestra la conversación. Las pistas incluidas en la respuesta se usan directamente.

#### Errores y casos especiales al crear un chat

| Respuesta | Causa |
| --- | --- |
| 422 `invalid_video_url` | URL inválida para un vídeo individual. |
| 422 `video_unavailable`, `video_too_long`, `subtitles_unavailable` o `transcript_too_large` | El vídeo o sus subtítulos no cumplen las condiciones de extracción. |
| 429 `transcript_busy` | Los cupos de extracción están ocupados. |
| 503 `transcript_unavailable` o 504 `transcript_timeout` | Falla la consulta o vence su plazo. |

Workspace muestra el fallo en el formulario de URL.

### Cambiar pista, actualizar o leer la transcripción

**Disparador.** Activar un chat sin catálogo, seleccionar otra pista, actualizar desde el diálogo o cargar los segmentos guardados.

**Componentes.** Web · API · PostgreSQL · YouTube.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant D as PostgreSQL
    participant Y as YouTube
    alt Consultar catálogo
        W->>A: GET subtitles
        A->>Y: Lee las pistas y los metadatos
        A-->>W: Devuelve el catálogo
    else Cambiar o actualizar pista
        W->>A: PATCH subtitles o POST subtitles/refresh
        A->>D: Comprueba el chat bajo bloqueo
        A->>Y: Descarga la pista cuando corresponde
        A->>D: Vuelve a comprobar y aplica la nueva fuente
        A-->>W: Devuelve el chat
    else Leer transcripción
        W->>A: GET transcript
        A->>D: Lee los segmentos guardados
        A-->>W: Devuelve el vídeo completo
    end
```

#### 1. Consultar pistas y completar metadatos

`GET /api/chats/{chat_id}/subtitles?include_video_metadata=true` · `200 TracksWithMetadata`

**Web → API → YouTube** · [VideoPanel.jsx:204](../../../apps/web/src/components/VideoPanel.jsx#L204) · [chats.py:178](../../../apps/api/app/routes/chats.py#L178) · [transcripts.py:282](../../../apps/api/app/transcripts.py#L282)

```python
get_subtitle_tracks(
    chat_id: UUID, account: CurrentAccount, include_video_metadata: bool = False
) -> list[Track] | TracksWithMetadata
list_subtitle_tracks(identifier: str, *, include_video_metadata: bool = False) -> list[Track] | TracksWithMetadata
```

La API verifica propiedad y consulta el catálogo con `yt-dlp` bajo [un cupo de extracción](#crear-un-chat). Con la opción activa añade nombre del canal, descripción y fecha de publicación. Sin la opción devuelve `Track[]`.

**API y Web** · [chats.py:193](../../../apps/api/app/routes/chats.py#L193) · [Workspace.jsx:233](../../../apps/web/src/components/Workspace.jsx#L233)

```python
fill_video_metadata(db: Session, identifier: str, details: dict) -> None
```

```typescript
fillVideoMetadata(videoId: string, details: TracksWithMetadata): void
```

Si faltaban metadatos y YouTube aporta valores, una transacción completa las columnas nulas de las fuentes del mismo vídeo. React completa los campos ausentes en sus chats de ese vídeo.

#### 2. Cambiar pista o volver a descargar la activa

| Acción | Petición | Entrada | Resultado |
| --- | --- | --- | --- |
| Cambiar | `PATCH /api/chats/{chat_id}/subtitles` | `{ language: string, kind: Kind }` | `200 ChatDTO` |
| Actualizar | `POST /api/chats/{chat_id}/subtitles/refresh` | Sin cuerpo | `200 ChatDTO` |

**Web** · [Workspace.jsx:273](../../../apps/web/src/components/Workspace.jsx#L273) · [TranscriptDialog.jsx:32](../../../apps/web/src/components/TranscriptDialog.jsx#L32) · [Workspace.jsx:280](../../../apps/web/src/components/Workspace.jsx#L280)

```typescript
changeSubtitles(selection: { language: string; kind: Kind }): Promise<boolean>
refresh(): Promise<void>
refreshSubtitles(id: string, report: (message: string) => void): Promise<boolean>
```

**API → PostgreSQL y YouTube** · [chats.py:239](../../../apps/api/app/routes/chats.py#L239) · [chats.py:244](../../../apps/api/app/routes/chats.py#L244) · [chats.py:200](../../../apps/api/app/routes/chats.py#L200)

```python
set_subtitle_track(chat_id: UUID, body: SubtitleSelection, account: CurrentAccount) -> ChatDTO
refresh_subtitles(chat_id: UUID, account: CurrentAccount) -> ChatDTO
update_subtitles(chat_id: UUID, account_id: UUID, selection: tuple[str, Kind] | None = None) -> ChatDTO
```

1. **Primera transacción.** Bloquea el chat y resuelve la selección. Si el PATCH pide la pista activa, devuelve el chat existente. La actualización con `selection=None` elige la pista activa para descargarla de nuevo. Las operaciones que extraen comprueban que el chat esté libre.
2. **Extracción.** `load_transcript` descarga la pista bajo un cupo, entre ambas transacciones. [transcripts.py:293](../../../apps/api/app/transcripts.py#L293)
3. **Segunda transacción.** Bloquea el chat y comprueba otra vez propiedad y disponibilidad. Si la fuente cambia, actualiza su referencia, incrementa `context_version` y registra la actividad. Restaura el rango completo si antes cubría todo el vídeo o el inicio queda fuera de la nueva duración. En los demás casos acota el final.
4. **Estado en React.** `storeChat` aplica la respuesta. Si cambia la clave de la transcripción, Workspace recarga el recuento. Si se actualizó desde el diálogo, el diálogo vuelve a pedir los segmentos.

#### 3. Leer la transcripción guardada

`GET /api/chats/{chat_id}/transcript` · `200 TranscriptDTO`

**Web → API → PostgreSQL** · [TranscriptDialog.jsx:16](../../../apps/web/src/components/TranscriptDialog.jsx#L16) · [Workspace.jsx:78](../../../apps/web/src/components/Workspace.jsx#L78) · [chats.py:295](../../../apps/api/app/routes/chats.py#L295)

```python
get_transcript(chat_id: UUID, account: CurrentAccount, download: bool = False) -> TranscriptDTO | Response
```

La API comprueba propiedad y lee los segmentos del vídeo completo de la fuente guardada. Workspace los usa para contar palabras. El diálogo permite ver, copiar o descargar el texto con marcas de tiempo opcionales.

**Web** · [video.js:20](../../../apps/web/src/lib/video.js#L20) · [TranscriptDialog.jsx:40](../../../apps/web/src/components/TranscriptDialog.jsx#L40) · [TranscriptDialog.jsx:49](../../../apps/web/src/components/TranscriptDialog.jsx#L49)

```typescript
formatTranscript(segments: Segment[], withTimestamps: boolean): string
copy(): Promise<void>
download(): void
```

`copy` escribe en el portapapeles y `download` crea un `Blob` para el TXT. Las lecturas de pistas y segmentos se cancelan al limpiar sus efectos.

#### Errores y casos especiales de transcripción

| Respuesta | Causa o manejo |
| --- | --- |
| 409 `context_changed` | Cambió la fuente mientras una actualización descargaba la pista activa. |
| 409 `generation_pending` | Hay una generación vigente al comprobar disponibilidad. |
| 422 `subtitle_track_unavailable` | YouTube ya no ofrece la pista solicitada. |
| 429 `transcript_busy` | Los cupos de extracción están ocupados. |

El selector ofrece reintentar la carga del catálogo. El diálogo permite volver a leer los segmentos guardados si esa lectura falla.

### Guardar el rango

**Disparador.** Editar un límite temporal en `RangePanel`.

**Componentes.** Web · API · PostgreSQL.

```mermaid
sequenceDiagram
    participant W as Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    Note over W: Edita el borrador y espera 350 ms
    W->>A: PATCH /api/chats/{id}/range
    A->>D: Bloquea el chat y guarda si cambió
    A-->>W: ChatDTO con el rango confirmado
```

#### 1. Actualizar el borrador y esperar la pausa

**Web** · [VideoPanel.jsx:85](../../../apps/web/src/components/VideoPanel.jsx#L85) · [Workspace.jsx:253](../../../apps/web/src/components/Workspace.jsx#L253) · [Workspace.jsx:260](../../../apps/web/src/components/Workspace.jsx#L260) · [Workspace.jsx:267](../../../apps/web/src/components/Workspace.jsx#L267)

```typescript
updateTime(side: "start" | "end", value: number): boolean
editRange(start: number, end: number): void
saveRange(id: string, draft: VideoRange): void
```

`editRange` actualiza el borrador local. Con chat activo, rango válido y sin una mutación ni un turno pendiente, el efecto espera 350 ms antes de guardar. Su limpieza cancela el temporizador pendiente al cambiar sus dependencias.

#### 2. Validar y persistir el rango

`PATCH /api/chats/{chat_id}/range` · `VideoRange` · `200 ChatDTO`

**API → PostgreSQL** · [chats.py:41](../../../apps/api/app/routes/chats.py#L41) · [chats.py:249](../../../apps/api/app/routes/chats.py#L249)

```python
set_range(chat_id: UUID, body: Range, account: CurrentAccount) -> ChatDTO
```

Pydantic exige límites finitos, un inicio no negativo y un fin posterior al inicio. En una transacción, la API bloquea el chat, comprueba que esté libre y exige que el final quede dentro del vídeo. Si el rango cambia, lo guarda junto con una nueva `context_version` y fecha de actividad. Repetir el mismo rango conserva esas dos propiedades.

#### 3. Aplicar la confirmación en React

`storeChat` aplica el rango confirmado. Workspace limpia el borrador únicamente si coincide con el que se envió, de modo que las ediciones posteriores se mantienen.

#### Errores y casos especiales del rango

- **422 `invalid_request` o `invalid_range`.** La estructura o los límites no son válidos.
- **409 `generation_pending`.** El chat tiene una generación vigente.
- Si falla el guardado, Workspace conserva el borrador y muestra el error asociado. Una nueva edición limpia ese fallo y permite intentar guardar de nuevo.

### Enviar una pregunta

**Disparador.** Enviar texto, un prompt guardado o ambos desde `ChatPanel`.

**Precondición.** Chat propio con la versión de contexto vigente y sin una generación pendiente para una operación nueva.

**Componentes.** Web · API · PostgreSQL · OpenRouter.

```mermaid
sequenceDiagram
    participant W as ChatPanel y Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    participant O as OpenRouter
    W->>A: POST /api/chats/{id}/turns
    A->>D: Busca el ID de operación bajo bloqueo
    alt Operación nueva admitida
        A->>D: Reserva cuota y guarda el turno pendiente
        D-->>A: Confirma la transacción
        par Vídeo si hay evidencia
            A->>O: Mensajes y esquema JSON
            O-->>A: Respuesta y citas del vídeo
        and Web si está habilitada
            A->>O: Mensajes y herramienta de búsqueda
            O-->>A: Respuesta web y anotaciones URL
        end
        A->>D: Guarda el resultado si sigue pendiente
        A-->>W: 201 con TurnDTO
    else Operación existente con los mismos datos
        A-->>W: 202 si sigue pendiente o 200 si terminó
    end
```

#### 1. Preparar y enviar la operación

`POST /api/chats/{chat_id}/turns` · [TurnInput](#turnos-y-respuestas) · `201 TurnDTO` para un turno nuevo

**Web** · [ChatPanel.jsx:144](../../../apps/web/src/components/ChatPanel.jsx#L144) · [Workspace.jsx:287](../../../apps/web/src/components/Workspace.jsx#L287) · [api.js:89](../../../apps/web/src/lib/api.js#L89)

```typescript
submit(event: FormEvent): Promise<void>
send(
  question: string,
  prompt: PromptDTO | undefined,
  operationId: string,
  allowExternalKnowledge: boolean
): Promise<boolean>
sendTurn(api: Function, chatPath: string, body: TurnInput): Promise<TurnDTO>
```

`submit` valida el formulario y conserva el UUID de un intento si siguen coincidiendo la versión de contexto, el prompt, el texto y el permiso web. Workspace añade la versión al cuerpo y cambia a la vista de chat en móvil.

#### 2. Admitir el turno en una transacción

**API → PostgreSQL** · [turns.py:134](../../../apps/api/app/routes/turns.py#L134) · [turns.py:76](../../../apps/api/app/routes/turns.py#L76) · [chats.py:329](../../../apps/api/app/routes/chats.py#L329)

```python
create_turn(chat_id: UUID, body: TurnInput, account: CurrentAccount, response: Response) -> TurnDTO
use_existing(db: Session, existing: Operation, chat: Chat, fingerprint: str, response: Response) -> TurnDTO
owned_prompt(db: Session, account_id: UUID, prompt_id: UUID) -> SavedPrompt
```

1. **Identidad.** El handler calcula una huella del cuerpo, bloquea el chat con `owned_chat(..., lock=True)` y busca la operación por cuenta y UUID. Si el chat y la huella coinciden, devuelve el turno existente con 202 o 200, según su estado. El reenvío no reserva otra cuota. Reutilizar el UUID con otro chat o cuerpo da 409.
2. **Contexto.** Para una operación nueva, comprueba que el chat esté libre y compara `context_version`. Selecciona los segmentos enteros contenidos en el rango. Si hay un prompt, verifica propiedad y guarda una copia del título, las instrucciones y el texto complementario.
3. **Mensajes.** La rama de vídeo envía el ID y el texto de cada segmento. La rama web usa un extracto breve y su propia representación del historial, con las respuestas web previas. Ambas usan solo turnos completados de la misma versión de contexto. El handler estima el tamaño con bytes UTF-8, margen para el esquema e historial, y rechaza un contexto por encima del límite.

**API · Construcción y estimación** · [generation.py:126](../../../apps/api/app/generation.py#L126) · [generation.py:166](../../../apps/api/app/generation.py#L166)

```python
build_messages(
    evidence: list[Segment], history: list[dict], question: str | None, snapshot: dict | None,
    *, video_metadata: dict, allow_external_knowledge: bool = False
) -> list[Message]
input_token_bound(messages: list[Message]) -> int
```

Cada `Message` contiene `{role: str, content: str}`.

**API → PostgreSQL · Cuota y concurrencia** · [generation.py:322](../../../apps/api/app/generation.py#L322) · [turns.py:43](../../../apps/api/app/routes/turns.py#L43)

```python
provider_key() -> str
reserve_quota(db: Session, account_id: UUID, day: date) -> None
```

`provider_key` resuelve la clave configurada para OpenRouter, desde Secrets Manager si se configuró un ARN o desde `OPENROUTER_API_KEY`. La API inserta `Operation`, adquiere el bloqueo transaccional de admisión e incrementa los contadores UTC global y de cuenta. Comprueba el límite de generaciones concurrentes y registra el turno `pending` con caducidad de 90 segundos. La operación, la cuota, el turno y la nueva fecha de actividad del chat se confirman juntos.

#### 3. Ejecutar las ramas fuera de la transacción

**API** · [generation.py:171](../../../apps/api/app/generation.py#L171) · [generation.py:265](../../../apps/api/app/generation.py#L265) · [generation.py:249](../../../apps/api/app/generation.py#L249)

```python
generate(
    messages: list[Message], key: str, *, evidence: list[Segment],
    web_messages: list[Message] | None = None
) -> GeneratedTurn
async def request_generation(
    messages: list[Message], key: str, *, evidence: list[Segment],
    web_messages: list[Message] | None = None
) -> GeneratedTurn
async def generation_attempt(request: Awaitable[T] | None, timeout: float) -> T | ModelFailure | None
```

`asyncio.gather` espera en paralelo las ramas habilitadas. `generation_attempt` aplica un plazo por rama y convierte los fallos en resultados evaluables.

`POST https://openrouter.ai/api/v1/chat/completions` · HTTPS con Bearer y cuerpo JSON

**API → OpenRouter** · [generation.py:175](../../../apps/api/app/generation.py#L175)

```python
async def request_completion(client: AsyncClient, key: str, timeout: float, payload: dict) -> dict
```

Ambas ramas envían el modelo, los mensajes y el límite de salida. La API lee hasta 128 KiB y extrae `choices[0].message` cuando la generación termina con `stop`.

| Rama | Cuándo se ejecuta | Resultado |
| --- | --- | --- |
| Vídeo | Hay segmentos en el rango. | Respuesta estructurada con citas al vídeo. |
| Web | La persona habilita la búsqueda web. | Texto con fuentes URL. |

**Rama de vídeo** · [generation.py:222](../../../apps/api/app/generation.py#L222) · [generation.py:196](../../../apps/api/app/generation.py#L196)

```python
async def request_video_reply(
    client: AsyncClient, key: str, timeout: float, payload: dict, evidence: list[Segment]
) -> ModelReply
parse_video_reply(message: dict, evidence: list[Segment]) -> ModelReply
```

Envía un esquema JSON estricto para `{answer: str, citations: list[int], insufficient_evidence: bool}`. `parse_video_reply` deriva los IDs de las citas inline y los valida contra la evidencia. Si falla el análisis de la primera respuesta, la rama pide una corrección al modelo una vez.

**Rama web** · [generation.py:238](../../../apps/api/app/generation.py#L238) · [generation.py:103](../../../apps/api/app/generation.py#L103)

```python
async def request_web_reply(client: AsyncClient, key: str, timeout: float, payload: dict) -> tuple[str, list[WebSource]]
extract_web_sources(message: dict) -> list[WebSource]
```

Requiere la herramienta `openrouter:web_search` con motor Parallel. Extrae anotaciones URL válidas y únicas, y retira los marcadores internos del texto. La sección web visible requiere texto y fuentes.

**Resultado combinado** · [generation.py:97](../../../apps/api/app/generation.py#L97)

```python
class GeneratedTurn:
    video: ModelReply | None
    web_answer: str | None
    web_sources: list[WebSource]
```

Si falla la rama web y el vídeo es válido, se conserva la respuesta del vídeo. Si falla el vídeo y hay respuesta web con contenido, esa respuesta completa el turno.

#### 4. Confirmar y mostrar el resultado

**API → PostgreSQL** · [generation.py:329](../../../apps/api/app/generation.py#L329) · [turns.py:69](../../../apps/api/app/routes/turns.py#L69) · [turns.py:56](../../../apps/api/app/routes/turns.py#L56)

```python
verified_citations(reply: ModelReply, evidence: list[Segment]) -> list[Segment]
find_turn(db: Session, chat_id: UUID, operation_id: UUID) -> Turn
show_turn(turn: Turn, source: Source) -> TurnDTO
```

La API verifica las citas y recupera sus segmentos. Una excepción `ModelFailure` produce un resultado `failed` con su código en `error`. La segunda transacción aplica el resultado si el turno sigue `pending`, vuelve a leerlo y serializa el estado persistido. La respuesta HTTP del turno recién creado es 201, incluso si el estado es `failed`.

**Web** · [Workspace.jsx:287](../../../apps/web/src/components/Workspace.jsx#L287) · [ChatPanel.jsx:39](../../../apps/web/src/components/ChatPanel.jsx#L39)

```typescript
Answer(props: { turn: TurnDTO; videoId: string; onSeek: (seconds: number) => void }): JSX.Element
```

`send` inserta o sustituye el turno de la conversación visible y actualiza el orden de actividad. `Answer` muestra los bloques de vídeo y web recibidos. El navegador recibe el turno como JSON al finalizar el POST.

#### Errores y casos especiales al enviar una pregunta

| Respuesta | Causa o manejo |
| --- | --- |
| 409 `operation_conflict` | Se reutilizó el UUID con otro cuerpo o chat. |
| 409 `generation_pending` | Ya hay una generación vigente en el chat. Workspace recarga turnos. |
| 409 `context_changed` | Workspace recarga el chat y muestra el error para que la persona revise el contexto. |
| 422 `range_has_no_subtitles` o `context_too_large` | No hay evidencia con búsqueda web desactivada, o el contexto supera el máximo. |
| 429 `global_quota_exhausted`, `user_quota_exhausted` o `generation_busy` | Se alcanzó una cuota diaria o el límite de generaciones concurrentes. |
| 503 `generation_unavailable` | Falta la clave o la configuración necesaria para iniciar la generación. |
| `TurnDTO.status = "failed"` | La generación admitida acabó en fallo, sin una respuesta utilizable, o el turno caducó. |
| Fallo de red o determinados 5xx | [Consulta de la operación y posible reenvío](#recuperar-un-turno). |

### Recuperar un turno

**Disparador.** El envío pierde la respuesta o el chat muestra un turno pendiente.

**Componentes.** Web · API · PostgreSQL.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant D as PostgreSQL
    W->>A: GET /api/chats/{id}/operations/{operation_id}
    A->>D: Busca la operación y resuelve caducidad
    alt Turno encontrado
        A-->>W: 202 pendiente o 200 definitivo
    else Operación ausente tras el fallo del POST
        A-->>W: 404 operation_not_found
        W->>A: Repite el POST con el mismo UUID
    end
```

#### 1. Consultar tras un fallo de envío

`GET /api/chats/{chat_id}/operations/{operation_id}` · sin cuerpo · `200` o `202 TurnDTO`

**Web** · [api.js:89](../../../apps/web/src/lib/api.js#L89)

```typescript
sendTurn(api: Function, chatPath: string, body: TurnInput): Promise<TurnDTO>
```

Tras un fallo de red o un 5xx sin código o con `service_unavailable`, `sendTurn` consulta el mismo UUID. Si recibe `operation_not_found`, repite el POST una vez con el mismo cuerpo e identificador.

#### 2. Resolver la operación persistida

**API → PostgreSQL** · [turns.py:121](../../../apps/api/app/routes/turns.py#L121) · [turns.py:69](../../../apps/api/app/routes/turns.py#L69) · [chats.py:81](../../../apps/api/app/routes/chats.py#L81)

```python
get_operation(chat_id: UUID, operation_id: UUID, account: CurrentAccount, response: Response) -> TurnDTO
```

En una transacción comprueba la propiedad del chat, busca la operación por cuenta e ID y verifica que pertenezca al chat. Aplica `expire_pending` y devuelve el turno con su fuente. Responde 202 si sigue pendiente o 200 si tiene estado definitivo.

#### 3. Consultar periódicamente el pendiente

**Web** · [Workspace.jsx:136](../../../apps/web/src/components/Workspace.jsx#L136)

```typescript
refresh(): Promise<void>
```

Workspace inicia la consulta a los dos segundos cuando hay una operación pendiente y ninguna mutación en curso. Si el turno continúa pendiente, programa otra consulta a los dos segundos. Cuando termina, sustituye la fila visible. Al cambiar de chat o limpiar el efecto, cancela la petición y el temporizador.

#### Errores y casos especiales de recuperación

| Respuesta | Efecto |
| --- | --- |
| 401 | La consulta periódica se detiene. Ante `session_required`, Workspace cierra la sesión local. |
| 404 `operation_not_found` | Tras un POST fallido, `sendTurn` vuelve a enviarlo. Durante la consulta periódica, Workspace recarga los turnos. |
| 404 `chat_not_found` o 410 `turn_removed` | Durante la consulta periódica se recarga la conversación. El 410 indica que la operación existe y su turno fue eliminado. |
| Otros fallos de la consulta periódica | El efecto programa el siguiente intento mientras siga activo. |

### Gestionar el historial y los prompts

**Disparador.** Confirmar una acción del historial, editar etiquetas, guardar un prompt o refrescar el contexto.

**Componentes.** Web · API · PostgreSQL.

```mermaid
sequenceDiagram
    participant W as Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    W->>A: Recarga del chat o acción de historial
    A->>D: Comprueba propiedad y lee o aplica el cambio
    A-->>W: Datos actualizados o 204
    Note over W: Aplica el resultado al historial o al catálogo
```

#### 1. Recargar los datos de un chat

`GET /api/chats/{chat_id}` · `200 ChatDTO`

**Web → API → PostgreSQL** · [Workspace.jsx:301](../../../apps/web/src/components/Workspace.jsx#L301) · [Workspace.jsx:322](../../../apps/web/src/components/Workspace.jsx#L322) · [chats.py:171](../../../apps/api/app/routes/chats.py#L171)

```python
get_chat(chat_id: UUID, account: CurrentAccount) -> ChatDTO
```

Workspace lo pide tras `context_changed` o después de vaciar la conversación. La API lee el chat, la fuente y las etiquetas de la cuenta. `storeChat` actualiza la copia de React.

#### 2. Eliminar un chat, vaciarlo o eliminar un turno

| Acción | Petición | Respuesta |
| --- | --- | --- |
| Eliminar chat | `DELETE /api/chats/{chat_id}` | 204 |
| Vaciar conversación | `DELETE /api/chats/{chat_id}/turns` | 204 |
| Eliminar turno | `DELETE /api/chats/{chat_id}/turns/{turn_id}` | 204 |

**Web** · [Workspace.jsx:313](../../../apps/web/src/components/Workspace.jsx#L313) · [Workspace.jsx:332](../../../apps/web/src/components/Workspace.jsx#L332)

```typescript
confirmAction(): void
confirmTurnDeletion(): void
```

**API → PostgreSQL** · [chats.py:312](../../../apps/api/app/routes/chats.py#L312) · [chats.py:320](../../../apps/api/app/routes/chats.py#L320) · [turns.py:113](../../../apps/api/app/routes/turns.py#L113)

```python
delete_chat(chat_id: UUID, account: CurrentAccount) -> None
clear_turns(chat_id: UUID, account: CurrentAccount) -> None
delete_turn(chat_id: UUID, turn_id: UUID, account: CurrentAccount) -> None
```

Las tres operaciones bloquean el chat, comprueban que esté libre y aplican el borrado dentro de una transacción.

- **Eliminar chat.** PostgreSQL elimina las filas asociadas definidas con cascada. Tras el 204, React retira el chat y selecciona otro si era el activo. [models.py:53](../../../apps/api/app/models.py#L53)
- **Vaciar conversación.** Borra los turnos y aumenta `context_version`. Tras el 204, React limpia la conversación visible y vuelve a pedir el chat.
- **Eliminar turno.** El cliente toma `chatId` y `turnId` del diálogo. La API limita el borrado a ese chat y React filtra el turno visible tras el 204.

#### 3. Reemplazar etiquetas

`PUT /api/chats/{chat_id}/tags` · `{ tags: string[] }` · `200 ChatDTO`

**Web** · [Workspace.jsx:343](../../../apps/web/src/components/Workspace.jsx#L343)

```typescript
saveTags(event: FormEvent): void
```

**API → PostgreSQL** · [chats.py:271](../../../apps/api/app/routes/chats.py#L271)

```python
replace_tags(chat_id: UUID, body: ChatTags, account: CurrentAccount) -> ChatDTO
```

React obtiene un nombre por línea. La API deduplica con `casefold`, bloquea el chat y reemplaza las asociaciones `ChatTag` en una transacción. Guarda la fecha de actividad y devuelve el chat para `storeChat`.

#### 4. Crear, editar o eliminar prompts

| Acción | Petición | Cuerpo | Respuesta |
| --- | --- | --- | --- |
| Crear | `POST /api/prompts` | `PromptInput` | `201 PromptDTO` |
| Editar | `PUT /api/prompts/{prompt_id}` | `PromptInput` | `200 PromptDTO` |
| Eliminar | `DELETE /api/prompts/{prompt_id}` | Sin cuerpo | 204 |

**Web** · [PromptsDialog.jsx:5](../../../apps/web/src/components/PromptsDialog.jsx#L5) · [Workspace.jsx:352](../../../apps/web/src/components/Workspace.jsx#L352) · [Workspace.jsx:362](../../../apps/web/src/components/Workspace.jsx#L362)

```typescript
savePrompt(input: PromptInput & { id?: UUID }): Promise<boolean>
deletePrompt(id: string): Promise<boolean>
```

**API → PostgreSQL** · [chats.py:354](../../../apps/api/app/routes/chats.py#L354) · [chats.py:369](../../../apps/api/app/routes/chats.py#L369) · [chats.py:377](../../../apps/api/app/routes/chats.py#L377)

```python
create_prompt(body: PromptInput, account: CurrentAccount) -> PromptDTO
replace_prompt(prompt_id: UUID, body: PromptInput, account: CurrentAccount) -> PromptDTO
delete_prompt(prompt_id: UUID, account: CurrentAccount) -> None
```

El diálogo usa la lista cargada por Workspace. El POST inserta un `SavedPrompt` de la cuenta. El PUT y el DELETE usan `owned_prompt` para comprobar propiedad y aplicar el cambio. React añade o reemplaza el prompt recibido y ordena el catálogo por título, o retira la entrada tras el 204.

#### Errores y casos especiales de historial y prompts

- **404 `chat_not_found` o `prompt_not_found`.** El recurso falta o pertenece a otra cuenta.
- **409 `generation_pending`.** El chat está ocupado al intentar borrarlo, vaciarlo o eliminar un turno.
- Los errores de las mutaciones pasan por [`run`](#paginación-y-mutaciones).

## Referencia de endpoints

### Rutas utilizadas por React

| Método y ruta | Flujo |
| --- | --- |
| `GET /api/auth/me` | [Sesión](#sesión) |
| `POST /api/auth/google/challenge` | [Sesión](#sesión) |
| `POST /api/auth/google` | [Sesión](#sesión) |
| `POST /api/auth/logout` | [Sesión](#sesión) |
| `GET /api/chats` | [Cargar historial](#abrir-el-workspace-o-cambiar-de-chat) |
| `GET /api/prompts` | [Cargar prompts](#abrir-el-workspace-o-cambiar-de-chat) |
| `GET /api/chats/{chat_id}/turns` | [Cargar conversación](#abrir-el-workspace-o-cambiar-de-chat) |
| `POST /api/chats` | [Crear un chat](#crear-un-chat) |
| `GET /api/chats/{chat_id}/subtitles?include_video_metadata=true` | [Cargar pistas](#cambiar-pista-actualizar-o-leer-la-transcripción) |
| `PATCH /api/chats/{chat_id}/subtitles` | [Cambiar pista](#cambiar-pista-actualizar-o-leer-la-transcripción) |
| `POST /api/chats/{chat_id}/subtitles/refresh` | [Actualizar transcripción](#cambiar-pista-actualizar-o-leer-la-transcripción) |
| `GET /api/chats/{chat_id}/transcript` | [Leer transcripción](#cambiar-pista-actualizar-o-leer-la-transcripción) |
| `PATCH /api/chats/{chat_id}/range` | [Guardar el rango](#guardar-el-rango) |
| `POST /api/chats/{chat_id}/turns` | [Enviar una pregunta](#enviar-una-pregunta) |
| `GET /api/chats/{chat_id}/operations/{operation_id}` | [Recuperar un turno](#recuperar-un-turno) |
| `GET /api/chats/{chat_id}` | [Recargar chat](#gestionar-el-historial-y-los-prompts) |
| `DELETE /api/chats/{chat_id}` | [Eliminar chat](#gestionar-el-historial-y-los-prompts) |
| `DELETE /api/chats/{chat_id}/turns` | [Vaciar conversación](#gestionar-el-historial-y-los-prompts) |
| `DELETE /api/chats/{chat_id}/turns/{turn_id}` | [Eliminar turno](#gestionar-el-historial-y-los-prompts) |
| `PUT /api/chats/{chat_id}/tags` | [Reemplazar etiquetas](#gestionar-el-historial-y-los-prompts) |
| `POST /api/prompts` | [Crear prompt](#gestionar-el-historial-y-los-prompts) |
| `PUT /api/prompts/{prompt_id}` | [Editar prompt](#gestionar-el-historial-y-los-prompts) |
| `DELETE /api/prompts/{prompt_id}` | [Eliminar prompt](#gestionar-el-historial-y-los-prompts) |

### Rutas sin llamada desde React

| Petición | Resultado | Código |
| --- | --- | --- |
| `GET /api/health` | `{"status":"ok"}` desde FastAPI. | [main.py:88](../../../apps/api/app/main.py#L88) |
| `GET /api/ready` | Ejecuta `SELECT 1` y devuelve `{"status":"ok"}`. | [main.py:93](../../../apps/api/app/main.py#L93) |
| `GET /api/docs` y `GET /api/openapi.json` | UI de Swagger y esquema OpenAPI. | [main.py:65](../../../apps/api/app/main.py#L65) |
| `GET /api/usage` | `UsageDTO` con los contadores de `DailyQuota` del día UTC y los límites de configuración. | [turns.py:86](../../../apps/api/app/routes/turns.py#L86) |
| `GET /api/tags` | `Page<TagDTO>` con las etiquetas de la cuenta. | [chats.py:263](../../../apps/api/app/routes/chats.py#L263) |
| `GET /api/prompts/{prompt_id}` | `PromptDTO`, tras comprobar propiedad con `owned_prompt`. | [chats.py:363](../../../apps/api/app/routes/chats.py#L363) |
| `GET /api/chats/{chat_id}/transcript?download=true` | Respuesta de texto con `Content-Disposition: attachment`. | [chats.py:295](../../../apps/api/app/routes/chats.py#L295) |

```python
health() -> dict[str, str]
readiness() -> dict[str, str]
usage(account: CurrentAccount) -> UsageDTO
list_tags(account: CurrentAccount, limit: int, offset: int) -> Page[TagDTO]
get_prompt(prompt_id: UUID, account: CurrentAccount) -> PromptDTO
timestamp(seconds: float) -> str
```

Los healthchecks de Compose invocan `readiness`. [Compose local](../../../compose.local.yaml) · [Compose EC2](../../../compose.yaml)

Para la descarga HTTP, `get_transcript` llama a `timestamp` para formatear los límites de cada segmento. [chats.py:286](../../../apps/api/app/routes/chats.py#L286)

[Índice de arquitectura](../overview.md) · [Nivel 3 · Componentes](03-components.md) · [Copia de la versión anterior](../04-code-flows.backup.md)
