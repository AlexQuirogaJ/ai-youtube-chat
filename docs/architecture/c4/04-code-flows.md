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
   - **Acceder y gestionar la cuenta** · [Sesión](#sesión) · [Eliminar la cuenta](#5-eliminar-la-cuenta)
   - **Abrir un vídeo y preparar el chat** · [Abrir el espacio de trabajo o cambiar de chat](#abrir-el-workspace-o-cambiar-de-chat) · [Crear un chat desde un enlace de YouTube](#crear-un-chat) · [Gestionar los subtítulos](#cambiar-pista-actualizar-o-leer-la-transcripción) · [Guardar el rango](#guardar-el-rango)
   - **Preguntar y revisar la respuesta** · [Enviar una pregunta](#enviar-una-pregunta) · [Recuperar un turno](#recuperar-un-turno)
   - **Gestionar y exportar conversaciones** · [Gestionar el historial, las etiquetas y los prompts](#gestionar-el-historial-y-los-prompts) · [Exportar el chat a Markdown](#exportar-el-chat-a-markdown)
4. [Referencia de endpoints](#referencia-de-endpoints)
   - [Rutas utilizadas por React](#rutas-utilizadas-por-react)
   - [Rutas sin llamada desde React](#rutas-sin-llamada-desde-react)

**Web** identifica React en `apps/web` y **API** identifica FastAPI en `apps/api`. Las firmas incluyen tipos documentales para las funciones sin anotaciones y los diccionarios que se serializan.

## Infraestructura común

### Canal HTTP

**Web** · `apps/web/src/components/`\
[Workspace.jsx:84](../../../apps/web/src/components/Workspace.jsx#L84)\
`apps/web/src/lib/`\
[api.js:48](../../../apps/web/src/lib/api.js#L48)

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

**API** · `apps/api/app/`\
[main.py:23](../../../apps/api/app/main.py#L23) · [main.py:73](../../../apps/api/app/main.py#L73) · [main.py:82](../../../apps/api/app/main.py#L82)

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

**API → PostgreSQL** · `apps/api/app/routes/`\
[auth.py:30](../../../apps/api/app/routes/auth.py#L30) · [auth.py:34](../../../apps/api/app/routes/auth.py#L34)

```python
digest(value: str) -> str
require_account(request: Request) -> Account
```

`CurrentAccount` lee la cookie `ytchat_session`, calcula su SHA-256 y busca una sesión vigente y su cuenta. Si no hay sesión, devuelve 401 `session_required`. El wrapper de Workspace avisa a App para desmontar la sesión si la petición sigue activa. Los handlers usan `account.id` para acotar las consultas y comprobar propiedad.

### Persistencia y transacciones

**API → PostgreSQL** · `apps/api/app/`\
[db.py:16](../../../apps/api/app/db.py#L16) · [db.py:32](../../../apps/api/app/db.py#L32)\
Raíz del repositorio\
[compose.yaml:14](../../../compose.yaml#L14)

```python
engine() -> Engine
db_session() -> Session
```

SQLAlchemy usa psycopg. Los bloques `db.begin()` confirman al salir correctamente y revierten si hay excepción. En EC2, Compose carga `DATABASE_URL` y `OPENROUTER_API_KEY` desde `/etc/yt-chat/api.env` en el entorno de FastAPI.

**API · Acceso al chat y control de generación** · `apps/api/app/routes/`\
[chats.py:67](../../../apps/api/app/routes/chats.py#L67) · [chats.py:82](../../../apps/api/app/routes/chats.py#L82) · [chats.py:88](../../../apps/api/app/routes/chats.py#L88)

```python
owned_chat(db: Session, account_id: UUID, chat_id: UUID, *, lock: bool = False) -> Row[Chat, Source]
expire_pending(db: Session, chat_id: UUID) -> None
ensure_idle(db: Session, chat_id: UUID) -> None
```

`owned_chat` devuelve el chat y su fuente, o 404 `chat_not_found`. Con `lock=True` bloquea la fila de `Chat` hasta el final de la transacción. `ensure_idle` marca los turnos pendientes caducados como `failed` con `generation_interrupted` y devuelve 409 `generation_pending` si queda un pendiente vigente.

### Paginación y mutaciones

**Web** · `apps/web/src/lib/`\
[api.js:69](../../../apps/web/src/lib/api.js#L69)\
`apps/web/src/components/`\
[Workspace.jsx:198](../../../apps/web/src/components/Workspace.jsx#L198)

```typescript
list<T>(api: Function, path: string, signal: AbortSignal): Promise<T[]>
run(action: string, task: () => Promise<void>, report?: (message: string) => void): Promise<boolean>
```

`list` pide páginas de 100 elementos en serie con el mismo `signal` hasta que `next_offset` es `null`. `run` ejecuta una mutación de Workspace a la vez. Si ya hay una en curso devuelve `false`. Durante la ejecución actualiza `busy`, comunica los errores y libera el estado al terminar. Ante `generation_pending`, solicita una recarga de los turnos.

**API** · `apps/api/app/routes/`\
[chats.py:134](../../../apps/api/app/routes/chats.py#L134)

```python
page(items: list[T], limit: int, offset: int) -> Page[T]
```

El handler consulta hasta `limit + 1` filas. Si hay una fila adicional, `next_offset` es `offset + limit`.

## Contratos de datos

Las definiciones TypeScript representan los datos que pasan por el código. En JSON, los UUID y las fechas se serializan como cadenas, los tiempos del vídeo se expresan en segundos y los enteros de Python llegan a JavaScript como `number`.

### Usuarios y sesión

**API** · `apps/api/app/routes/`\
[auth.py:52](../../../apps/api/app/routes/auth.py#L52) · [auth.py:58](../../../apps/api/app/routes/auth.py#L58) · [auth.py:78](../../../apps/api/app/routes/auth.py#L78)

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

**API** · `apps/api/app/routes/`\
[chats.py:107](../../../apps/api/app/routes/chats.py#L107) · [chats.py:179](../../../apps/api/app/routes/chats.py#L179) · [chats.py:299](../../../apps/api/app/routes/chats.py#L299)\
`apps/api/app/`\
[transcripts.py:108](../../../apps/api/app/transcripts.py#L108) · [transcripts.py:115](../../../apps/api/app/transcripts.py#L115)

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

**Web** · `apps/web/src/lib/`\
[api.js:80](../../../apps/web/src/lib/api.js#L80)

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

**API** · `apps/api/app/routes/`\
[turns.py:29](../../../apps/api/app/routes/turns.py#L29) · [turns.py:90](../../../apps/api/app/routes/turns.py#L90)

```typescript
interface TurnInput {
  operation_id: UUID;
  context_version: number;
  question?: string | null;
  prompt_id?: UUID | null;
  allow_external_knowledge?: boolean;
  use_rag?: boolean;
}

type PromptSnapshot = {
  title: string;
  instructions: string;
  complement: string | null;
};

type WebSource = { url: string; title: string };
type RagSearchDTO = { query: string; segments: Segment[] };

interface TurnDTO {
  // Entrada y operación
  id: UUID;
  operation_id: UUID;
  question: string | null;
  prompt: PromptSnapshot | null;

  // Resultado
  answer: string | null;
  citations: (Segment & { excerpt?: string })[];
  web_answer: string | null;
  web_sources: WebSource[];
  rag_search: RagSearchDTO | null;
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

`TurnInput` requiere texto o un prompt guardado. El texto admite hasta 8000 caracteres, o 2000 si acompaña a un prompt. `allow_external_knowledge` y `use_rag` valen `false` por defecto. El turno conserva la fuente, el rango y una copia del prompt que se usaron al generar.

`rag_search` contiene la consulta utilizada y los segmentos seleccionados para la generación cuando se guardó esa información. PostgreSQL guarda sus IDs y `show_turn` reconstruye los segmentos a partir de la fuente del turno. `citations` recoge los subtítulos citados en la respuesta. [Serialización del turno](../../../apps/api/app/routes/turns.py#L90)

### Etiquetas, prompts y paginación

**API** · `apps/api/app/routes/`\
[chats.py:62](../../../apps/api/app/routes/chats.py#L62) · [chats.py:134](../../../apps/api/app/routes/chats.py#L134) · [chats.py:267](../../../apps/api/app/routes/chats.py#L267) · [chats.py:348](../../../apps/api/app/routes/chats.py#L348) · [turns.py:134](../../../apps/api/app/routes/turns.py#L134)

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

**Disparador.** Montar App, entrar con Google, cerrar sesión o eliminar la cuenta.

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
    alt Cerrar sesión
        W->>A: POST /api/auth/logout
        A->>D: Elimina la sesión
        A-->>W: 204 y eliminación de cookie
    else Confirma eliminar cuenta
        W->>A: DELETE /api/auth/me
        A->>D: Borra la cuenta y sus datos asociados
        A-->>W: 204 y eliminación de cookie
    end
```

#### 1. Comprobar sesión existente

`GET /api/auth/me` · sin cuerpo · `200 UserResponse`

**Web → API** · `apps/web/src/`\
[App.jsx:15](../../../apps/web/src/App.jsx#L15)\
`apps/api/app/routes/`\
[auth.py:147](../../../apps/api/app/routes/auth.py#L147)

```python
me(account: CurrentAccount) -> UserResponse
```

App monta Workspace con la cuenta recibida. Ante 401 muestra GoogleLogin. Al limpiar el efecto cancela la petición.

#### 2. Preparar el acceso con Google

`POST /api/auth/google/challenge` · sin cuerpo · `200 GoogleChallenge`

**Web** · `apps/web/src/components/`\
[GoogleLogin.jsx:47](../../../apps/web/src/components/GoogleLogin.jsx#L47) · [GoogleLogin.jsx:8](../../../apps/web/src/components/GoogleLogin.jsx#L8)

```typescript
prepare(): Promise<void>
loadGoogle(): Promise<GoogleIdentity>
```

`prepare` espera el SDK de `https://accounts.google.com/gsi/client` y solicita el desafío.

**API → PostgreSQL** · `apps/api/app/routes/`\
[auth.py:78](../../../apps/api/app/routes/auth.py#L78)

```python
challenge(response: Response) -> dict
```

Genera un nonce y un token, borra los intentos caducados y guarda el nonce, el hash del token y una caducidad de cinco minutos. Devuelve el nonce y el client ID, con la cookie HttpOnly `ytchat_google_attempt`.

**Web → Google.** `identity.initialize({ client_id, nonce, ux_mode, callback })` configura el popup y `renderButton` muestra el botón. El callback recibe `{ credential: string }`.

#### 3. Verificar la credencial y crear la sesión

`POST /api/auth/google` · `Credential` y cookie del intento · `200 UserResponse`

**API** · `apps/api/app/routes/`\
[auth.py:92](../../../apps/api/app/routes/auth.py#L92) · [auth.py:68](../../../apps/api/app/routes/auth.py#L68)

```python
login(body: Credential, request: Request, response: Response) -> UserResponse
verify_google(credential: str, client_id: str) -> dict
```

1. **Google.** `verify_google` verifica el ID token con `google-auth`, los certificados de Google y el client ID. El handler valida `sub` y el nonce. Si hay lista de acceso, exige un `sub` permitido o un correo verificado permitido.
2. **PostgreSQL.** Una transacción consume el intento vigente por hash y nonce, crea o actualiza `Account`, elimina la sesión de la cookie anterior si existe y guarda la nueva con siete días de vigencia en base de datos.
3. **API → Web.** Devuelve la cuenta, establece `ytchat_session` como HttpOnly y elimina la cookie del intento. `onLogin(account: UserResponse)` actualiza App y monta Workspace.

#### 4. Cerrar sesión

`POST /api/auth/logout` · sin cuerpo · `204 No Content`

**Web → API** · `apps/api/app/routes/`\
[Cierre de sesión en FastAPI](../../../apps/api/app/routes/auth.py#L171)

```python
logout(request: Request) -> Response
```

Si recibe la cookie, calcula su SHA-256 y elimina la fila de `sessions` cuyo `token_hash` coincide. Devuelve un `Set-Cookie` para borrar `ytchat_session`. React desmonta Workspace al completarse la petición.

#### 5. Eliminar la cuenta

`DELETE /api/auth/me` · sesión y origen válidos · sin cuerpo · `204 No Content`

Tras confirmar en el menú de perfil, `Workspace` envía la petición. `delete_account` recoge las fuentes de los chats y turnos de la cuenta y elimina la cuenta y sus cuotas individuales. PostgreSQL elimina en cascada las sesiones, los chats, los turnos, las etiquetas y asociaciones, los prompts y las operaciones. Antes de confirmar la transacción, FastAPI elimina las fuentes afectadas que ya carecen de referencias en `chats` y `turns`. FastAPI borra la cookie de sesión y React vuelve al acceso. [Confirmación en React](../../../apps/web/src/components/Workspace.jsx#L373) · [Ruta de borrado](../../../apps/api/app/routes/auth.py#L153) · [Datos conservados](../../planning/features/account-history.md#eliminar-la-cuenta)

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

**Web** · `apps/web/src/components/`\
[Workspace.jsx:116](../../../apps/web/src/components/Workspace.jsx#L116)\
`apps/web/src/lib/`\
[api.js:69](../../../apps/web/src/lib/api.js#L69)

`Promise.all` inicia ambas listas con un mismo `AbortSignal`. Cada lista recorre sus páginas en serie.

| Rama | Petición | Respuesta |
| --- | --- | --- |
| Historial | `GET /api/chats?limit=100&offset=…` | `Page<ChatDTO>` |
| Prompts | `GET /api/prompts?limit=100&offset=…` | `Page<PromptDTO>` |

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:152](../../../apps/api/app/routes/chats.py#L152) · [chats.py:94](../../../apps/api/app/routes/chats.py#L94) · [chats.py:352](../../../apps/api/app/routes/chats.py#L352)

```python
list_chats(
    account: CurrentAccount, limit: int, offset: int, tag_id: list[UUID] | None = None
) -> Page[ChatDTO]
chat_tags(db: Session, account_id: UUID, chat_ids: list[UUID]) -> dict[UUID, list[TagDTO]]
list_prompts(account: CurrentAccount, limit: int, offset: int, q: str = "") -> Page[PromptDTO]
```

La lista de chats ordena por actividad descendente y adjunta las etiquetas. El filtro opcional `tag_id` acepta cualquier coincidencia. Los prompts se ordenan por título e ID y admiten un filtro `q` por título. Workspace carga el catálogo completo.

#### 2. Seleccionar un chat

**Web** · `apps/web/src/lib/`\
[api.js:80](../../../apps/web/src/lib/api.js#L80)\
`apps/web/src/components/`\
[Workspace.jsx:216](../../../apps/web/src/components/Workspace.jsx#L216)

```typescript
chatFromApi(chat: ChatDTO): ChatView
selectChat(item?: ChatView): void
```

Al recibir ambas listas, Workspace convierte los chats a `ChatView` y activa el primero si existe. Al elegir un chat distinto, `selectChat` reinicia el borrador de rango y limpia la conversación visible. Los efectos y componentes del chat activo lanzan las siguientes ramas de forma independiente.

#### 3. Cargar conversación y transcripción

`GET /api/chats/{chat_id}/turns?limit=100&offset=…` · `200 Page<TurnDTO>`

**Web → API → PostgreSQL** · `apps/web/src/components/`\
[Workspace.jsx:134](../../../apps/web/src/components/Workspace.jsx#L134)\
`apps/api/app/routes/`\
[turns.py:150](../../../apps/api/app/routes/turns.py#L150)

```python
list_turns(chat_id: UUID, account: CurrentAccount, limit: int, offset: int) -> Page[TurnDTO]
```

La API comprueba propiedad, marca como fallidos los pendientes caducados y devuelve los turnos con su fuente en orden descendente. React invierte la lista y activa la [consulta de estado](#recuperar-un-turno) si hay un pendiente.

`GET /api/chats/{chat_id}/transcript` · `200 TranscriptDTO`

**Web** · `apps/web/src/components/`\
[Workspace.jsx:97](../../../apps/web/src/components/Workspace.jsx#L97)\
`apps/web/src/lib/`\
[video.js:66](../../../apps/web/src/lib/video.js#L66) · [video.js:84](../../../apps/web/src/lib/video.js#L84)

```typescript
type CountedSegment = { start: number; end: number; words: number };

subtitleWordCounts(segments: Segment[], language: string): CountedSegment[]
wordsInRange(subtitles: CountedSegment[], start: number, end: number): number
```

Workspace carga los segmentos para contar palabras y recalcula el total localmente al cambiar el rango. El efecto vuelve a pedir los segmentos cuando cambia la clave de transcripción. Véase [lectura de la transcripción guardada](#cambiar-pista-actualizar-o-leer-la-transcripción).

#### 4. Cargar pistas y reproductor

**Pistas.** `SubtitlePicker` [pide el catálogo con metadatos](#cambiar-pista-actualizar-o-leer-la-transcripción) si el chat carece de `subtitleTracks`. [VideoPanel.jsx:253](../../../apps/web/src/components/VideoPanel.jsx#L253)

**Web → YouTube** · `apps/web/src/components/`\
[YouTubePlayer.jsx:24](../../../apps/web/src/components/YouTubePlayer.jsx#L24) · [YouTubePlayer.jsx:5](../../../apps/web/src/components/YouTubePlayer.jsx#L5) · [Workspace.jsx:411](../../../apps/web/src/components/Workspace.jsx#L411)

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

**Web** · `apps/web/src/components/`\
[Workspace.jsx:258](../../../apps/web/src/components/Workspace.jsx#L258)

```typescript
loadVideo(event: FormEvent): Promise<boolean>
```

**API** · `apps/api/app/routes/`\
[chats.py:138](../../../apps/api/app/routes/chats.py#L138)\
`apps/api/app/`\
[transcripts.py:24](../../../apps/api/app/transcripts.py#L24)

```python
create_chat(body: NewChat, account: CurrentAccount) -> ChatDTO
video_id(url: str) -> str
```

Workspace recorta la URL y ejecuta la mutación con `run`. La API valida la URL y extrae el ID del vídeo.

#### 2. Extraer la fuente bajo un cupo temporal

**API → PostgreSQL → YouTube** · `apps/api/app/`\
[extraction.py:15](../../../apps/api/app/extraction.py#L15) · [transcripts.py:293](../../../apps/api/app/transcripts.py#L293) · [transcripts.py:299](../../../apps/api/app/transcripts.py#L299)

```python
extraction_slot() -> ContextManager[None]
load_transcript(identifier: str, selection: tuple[str, Kind] | None = None) -> SourceData
extract_transcript(
    identifier: str, selection: tuple[str, Kind] | None, config: Settings, cookies: Path | None
) -> SourceData
```

El cupo se registra en `ExtractionLease` con caducidad y se libera desde `finally`. La extracción ocurre antes de la transacción que crea el chat. `load_transcript` prepara la configuración y las cookies temporales si están habilitadas.

**Metadatos y pistas** · `apps/api/app/`\
[transcripts.py:233](../../../apps/api/app/transcripts.py#L233) · [transcripts.py:194](../../../apps/api/app/transcripts.py#L194) · [transcripts.py:155](../../../apps/api/app/transcripts.py#L155) · [transcripts.py:51](../../../apps/api/app/transcripts.py#L51)

```python
video_metadata(identifier: str, timeout: float, *options: str) -> dict
yt_dlp_metadata(url: str, timeout: float, *options: str) -> dict
run_yt_dlp(timeout: float, *options: str, file_limit: int | None = None) -> bytes
subtitle_tracks(metadata: dict) -> dict[tuple[str, Kind], dict]
```

El subproceso de `yt-dlp` devuelve metadatos JSON. La API valida la duración, ordena las pistas y usa la solicitada o la primera por prioridad.

**Descarga y normalización** · `apps/api/app/`\
[transcripts.py:347](../../../apps/api/app/transcripts.py#L347) · [transcripts.py:374](../../../apps/api/app/transcripts.py#L374) · [transcripts.py:115](../../../apps/api/app/transcripts.py#L115)

```python
download_authenticated_track(
    identifier: str, code: str, kind: str, cookies: Path, timeout: float, max_bytes: int
) -> bytes
async def download_track(url: str, remaining: float, max_bytes: int) -> bytearray
normalize(payload: dict, duration: float) -> list[Segment]
```

La pista se descarga en JSON3. Con cookies se usa el subproceso. Sin ellas, HTTPX hace un GET HTTPS. `normalize` filtra, ordena y numera los segmentos.

**Descripción del vídeo** · `apps/api/app/`\
[transcripts.py:207](../../../apps/api/app/transcripts.py#L207) · [transcripts.py:261](../../../apps/api/app/transcripts.py#L261)

```python
load_channel_metadata(channel_id: object, deadline: float, *options: str) -> dict
describe_video(metadata: dict, channel_name: object = None) -> dict
```

Si queda tiempo, la API intenta completar los datos del canal. `SourceData` reúne la descripción del vídeo, los segmentos, la pista activa, el hash de versión y las pistas disponibles.

#### 3. Guardar la fuente y activar el chat

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:122](../../../apps/api/app/routes/chats.py#L122) · [chats.py:107](../../../apps/api/app/routes/chats.py#L107)

```python
store_source(db: Session, source_data: SourceData) -> Source
show_chat(chat: Chat, source: Source, tags: list[TagDTO], subtitle_tracks: list[Track] | None = None) -> ChatDTO
```

La API inserta o reutiliza la fuente por `(video_id, version)` y crea un `Chat` con el rango `[0, duration]` en la misma transacción. Cada creación aceptada inserta un chat, aunque reutilice la fuente.

**Web** · `apps/web/src/components/`\
[Workspace.jsx:233](../../../apps/web/src/components/Workspace.jsx#L233)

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

**Web → API → YouTube** · `apps/web/src/components/`\
[VideoPanel.jsx:263](../../../apps/web/src/components/VideoPanel.jsx#L263)\
`apps/api/app/routes/`\
[chats.py:179](../../../apps/api/app/routes/chats.py#L179)\
`apps/api/app/`\
[transcripts.py:282](../../../apps/api/app/transcripts.py#L282)

```python
get_subtitle_tracks(
    chat_id: UUID, account: CurrentAccount, include_video_metadata: bool = False
) -> list[Track] | TracksWithMetadata
list_subtitle_tracks(identifier: str, *, include_video_metadata: bool = False) -> list[Track] | TracksWithMetadata
```

La API verifica propiedad y consulta el catálogo con `yt-dlp` bajo [un cupo de extracción](#crear-un-chat). Con la opción activa añade nombre del canal, descripción y fecha de publicación. Sin la opción devuelve `Track[]`.

**API y Web** · `apps/api/app/routes/`\
[chats.py:195](../../../apps/api/app/routes/chats.py#L195)\
`apps/web/src/components/`\
[Workspace.jsx:248](../../../apps/web/src/components/Workspace.jsx#L248)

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

**Web** · `apps/web/src/components/`\
[Workspace.jsx:288](../../../apps/web/src/components/Workspace.jsx#L288) · [TranscriptDialog.jsx:32](../../../apps/web/src/components/TranscriptDialog.jsx#L32) · [Workspace.jsx:295](../../../apps/web/src/components/Workspace.jsx#L295)

```typescript
changeSubtitles(selection: { language: string; kind: Kind }): Promise<boolean>
refresh(): Promise<void>
refreshSubtitles(id: string, report: (message: string) => void): Promise<boolean>
```

**API → PostgreSQL y YouTube** · `apps/api/app/routes/`\
[chats.py:243](../../../apps/api/app/routes/chats.py#L243) · [chats.py:248](../../../apps/api/app/routes/chats.py#L248) · [chats.py:202](../../../apps/api/app/routes/chats.py#L202)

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

**Web → API → PostgreSQL** · `apps/web/src/components/`\
[TranscriptDialog.jsx:16](../../../apps/web/src/components/TranscriptDialog.jsx#L16) · [Workspace.jsx:97](../../../apps/web/src/components/Workspace.jsx#L97)\
`apps/api/app/routes/`\
[chats.py:299](../../../apps/api/app/routes/chats.py#L299)

```python
get_transcript(chat_id: UUID, account: CurrentAccount, download: bool = False) -> TranscriptDTO | Response
```

La API comprueba propiedad y lee los segmentos del vídeo completo de la fuente guardada. Workspace los usa para contar palabras. El diálogo permite ver, copiar o descargar el texto con marcas de tiempo opcionales.

**Web** · `apps/web/src/lib/`\
[video.js:20](../../../apps/web/src/lib/video.js#L20)\
`apps/web/src/components/`\
[TranscriptDialog.jsx:40](../../../apps/web/src/components/TranscriptDialog.jsx#L40) · [TranscriptDialog.jsx:49](../../../apps/web/src/components/TranscriptDialog.jsx#L49)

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

**Web** · `apps/web/src/components/`\
[VideoPanel.jsx:90](../../../apps/web/src/components/VideoPanel.jsx#L90) · [Workspace.jsx:268](../../../apps/web/src/components/Workspace.jsx#L268) · [Workspace.jsx:275](../../../apps/web/src/components/Workspace.jsx#L275) · [Workspace.jsx:282](../../../apps/web/src/components/Workspace.jsx#L282)

```typescript
updateTime(side: "start" | "end", value: number): boolean
editRange(start: number, end: number): void
saveRange(id: string, draft: VideoRange): void
```

`editRange` actualiza el borrador local. Con chat activo, rango válido y sin una mutación ni un turno pendiente, el efecto espera 350 ms antes de guardar. Su limpieza cancela el temporizador pendiente al cambiar sus dependencias.

#### 2. Validar y persistir el rango

`PATCH /api/chats/{chat_id}/range` · `VideoRange` · `200 ChatDTO`

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:42](../../../apps/api/app/routes/chats.py#L42) · [chats.py:253](../../../apps/api/app/routes/chats.py#L253)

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

**Componentes.** Web · API · PostgreSQL · LanceDB embebido · Gemini API · OpenRouter.

```mermaid
sequenceDiagram
    participant W as ChatPanel y Workspace
    participant A as FastAPI
    participant D as PostgreSQL
    participant G as Gemini API
    participant O as OpenRouter
    W->>A: POST /api/chats/{id}/turns
    A->>D: Busca el ID de operación bajo bloqueo
    alt Operación nueva admitida
        A->>D: Reserva cuota y guarda el turno pendiente
        D-->>A: Confirma la transacción
        opt RAG activo con subtítulos elegibles
            A->>O: Solicita reformular la consulta en el idioma de la pista
            O-->>A: Consulta reformulada o fallo
            Note over A: Si la reformulación falla, usa la entrada original
            A->>G: Embedding de la consulta y lotes de fragmentos si hace falta
            G-->>A: Vectores
            A->>A: LanceDB filtra por rango y combina kNN y BM25
            A->>A: Ajusta los subtítulos al presupuesto
        end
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

**Web** · `apps/web/src/components/`\
[ChatPanel.jsx:189](../../../apps/web/src/components/ChatPanel.jsx#L189) · [Workspace.jsx:302](../../../apps/web/src/components/Workspace.jsx#L302)\
`apps/web/src/lib/`\
[api.js:92](../../../apps/web/src/lib/api.js#L92)

```typescript
submit(event: FormEvent): Promise<void>
send(
  question: string,
  prompt: PromptDTO | undefined,
  operationId: string,
  allowExternalKnowledge: boolean,
  useRag: boolean
): Promise<false | 'retry' | 'sent' | 'context_too_large'>
sendTurn(api: Function, chatPath: string, body: TurnInput): Promise<TurnDTO>
```

`submit` valida el formulario y conserva el UUID de un intento si siguen coincidiendo la versión de contexto, el prompt, el texto y las opciones de RAG y búsqueda web. Workspace añade la versión al cuerpo y cambia a la vista de chat en móvil.

#### 2. Admitir el turno en una transacción

**API → PostgreSQL** · `apps/api/app/routes/`\
[turns.py:186](../../../apps/api/app/routes/turns.py#L186) · [turns.py:125](../../../apps/api/app/routes/turns.py#L125) · [chats.py:341](../../../apps/api/app/routes/chats.py#L341)

```python
create_turn(chat_id: UUID, body: TurnInput, account: CurrentAccount, response: Response) -> TurnDTO
use_existing(db: Session, existing: Operation, chat: Chat, fingerprint: str, response: Response) -> TurnDTO
owned_prompt(db: Session, account_id: UUID, prompt_id: UUID) -> SavedPrompt
```

1. **Identidad.** El handler calcula una huella del cuerpo, bloquea el chat con `owned_chat(..., lock=True)` y busca la operación por cuenta y UUID. Si el chat y la huella coinciden, devuelve el turno existente con 202 o 200, según su estado. El reenvío no reserva otra cuota. Reutilizar el UUID con otro chat o cuerpo da 409.
2. **Contexto.** Para una operación nueva, comprueba que el chat esté libre y compara `context_version`. Selecciona los segmentos enteros contenidos en el rango. Si hay un prompt, verifica propiedad y guarda una copia del título, las instrucciones y el texto complementario.
3. **Mensajes.** La rama de vídeo envía el ID y el texto de cada segmento. La rama web usa un extracto breve y su propia representación del historial, con las respuestas web previas. Ambas usan solo turnos completados de la misma versión de contexto. El handler estima el tamaño con bytes UTF-8, margen para el esquema e historial. Con RAG activo, comprueba el espacio disponible antes de seleccionar la evidencia fuera de la transacción.

**API · Construcción y estimación** · `apps/api/app/`\
[generation.py:212](../../../apps/api/app/generation.py#L212) · [generation.py:252](../../../apps/api/app/generation.py#L252)

```python
build_messages(
    evidence: list[Segment], history: list[dict], question: str | None, snapshot: dict | None,
    *, video_metadata: dict, allow_external_knowledge: bool = False
) -> list[Message]
input_token_bound(messages: list[Message]) -> int
```

Cada `Message` contiene `{role: str, content: str}`.

**API → PostgreSQL · Cuota y concurrencia** · `apps/api/app/`\
[generation.py:448](../../../apps/api/app/generation.py#L448)\
`apps/api/app/routes/`\
[turns.py:50](../../../apps/api/app/routes/turns.py#L50)

```python
provider_key() -> str
reserve_quota(db: Session, account_id: UUID, day: date) -> None
```

`provider_key` resuelve la clave configurada para OpenRouter, desde Secrets Manager si se configuró un ARN o desde `OPENROUTER_API_KEY`. La API inserta `Operation`, adquiere el bloqueo transaccional de admisión e incrementa los contadores UTC global y de cuenta. Comprueba el límite de generaciones concurrentes y registra el turno `pending` con caducidad de 90 segundos. La operación, la cuota, el turno y la nueva fecha de actividad del chat se confirman juntos.

#### 3. Ejecutar las ramas fuera de la transacción

Con `use_rag: true` y subtítulos elegibles, `rewrite_rag_query` envía a OpenRouter la pregunta, las instrucciones del prompt si existe, el idioma de la pista y el historial compatible. Si la reformulación falla, agota su plazo o supera el presupuesto de entrada, usa la pregunta y las instrucciones disponibles. `retrieve` selecciona candidatos mediante Gemini y LanceDB. `fit_rag_context` ajusta los subtítulos al presupuesto antes de generar. Si la selección queda vacía, FastAPI sigue con la búsqueda web cuando está activada o guarda un aviso de evidencia insuficiente. [Reformulación](../../../apps/api/app/generation.py#L368) · [Recuperación](../../../apps/api/app/rag.py#L223) · [Selección de contexto](../../../apps/api/app/routes/turns.py#L63) · [Generación del turno](../../../apps/api/app/routes/turns.py#L284)

**API** · `apps/api/app/`\
[generation.py:257](../../../apps/api/app/generation.py#L257) · [generation.py:398](../../../apps/api/app/generation.py#L398) · [generation.py:341](../../../apps/api/app/generation.py#L341)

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

**API → OpenRouter** · `apps/api/app/`\
[generation.py:261](../../../apps/api/app/generation.py#L261)

```python
async def request_completion(client: AsyncClient, key: str, timeout: float, payload: dict) -> dict
```

Ambas ramas envían el modelo, los mensajes y el límite de salida. La API lee hasta 128 KiB y extrae `choices[0].message` cuando la generación termina con `stop`.

| Rama | Cuándo se ejecuta | Resultado |
| --- | --- | --- |
| Vídeo | Hay subtítulos que enviar tras aplicar el rango y, cuando corresponde, RAG. | Respuesta estructurada con citas al vídeo. |
| Web | La persona habilita la búsqueda web. | Texto con fuentes URL. |

**Rama de vídeo** · `apps/api/app/`\
[generation.py:308](../../../apps/api/app/generation.py#L308) · [generation.py:282](../../../apps/api/app/generation.py#L282)

```python
async def request_video_reply(
    client: AsyncClient, key: str, timeout: float, payload: dict, evidence: list[Segment]
) -> ModelReply
parse_video_reply(message: dict, evidence: list[Segment]) -> ModelReply
```

Envía un esquema JSON estricto para `{answer: str, citations: list[int], insufficient_evidence: bool}`. `parse_video_reply` deriva los IDs de las citas inline y los valida contra la evidencia. Si falla el análisis de la primera respuesta, la rama pide una corrección al modelo una vez.

**Rama web** · `apps/api/app/`\
[generation.py:330](../../../apps/api/app/generation.py#L330) · [generation.py:173](../../../apps/api/app/generation.py#L173)

```python
async def request_web_reply(client: AsyncClient, key: str, timeout: float, payload: dict) -> tuple[str, list[WebSource]]
extract_web_sources(message: dict) -> list[WebSource]
```

Requiere la herramienta `openrouter:web_search` con motor Parallel. Extrae anotaciones URL válidas y únicas, y retira los marcadores internos del texto. La sección web visible requiere texto y fuentes.

**Resultado combinado** · `apps/api/app/`\
[generation.py:167](../../../apps/api/app/generation.py#L167)

```python
class GeneratedTurn:
    video: ModelReply | None
    web_answer: str | None
    web_sources: list[WebSource]
```

Si falla la rama web y el vídeo es válido, se conserva la respuesta del vídeo. Si falla el vídeo y hay respuesta web con contenido, esa respuesta completa el turno.

#### 4. Confirmar y mostrar el resultado

**API → PostgreSQL** · `apps/api/app/`\
[generation.py:455](../../../apps/api/app/generation.py#L455)\
`apps/api/app/routes/`\
[turns.py:118](../../../apps/api/app/routes/turns.py#L118) · [turns.py:90](../../../apps/api/app/routes/turns.py#L90)

```python
verified_citations(reply: ModelReply, evidence: list[Segment]) -> list[Segment]
find_turn(db: Session, chat_id: UUID, operation_id: UUID) -> Turn
show_turn(turn: Turn, source: Source) -> TurnDTO
```

La API verifica las citas y recupera sus segmentos. Una excepción `ModelFailure` produce un resultado `failed` con su código en `error`. La segunda transacción aplica el resultado si el turno sigue `pending`, vuelve a leerlo y serializa el estado persistido. La respuesta HTTP del turno recién creado es 201, incluso si el estado es `failed`.

**Web** · `apps/web/src/components/`\
[Workspace.jsx:302](../../../apps/web/src/components/Workspace.jsx#L302) · [ChatPanel.jsx:67](../../../apps/web/src/components/ChatPanel.jsx#L67)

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
| 503 `rag_unavailable` | El turno pide RAG y falta la clave de Gemini. Si falla la recuperación tras admitir el turno, el error de RAG se guarda en el turno. |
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

**Web** · `apps/web/src/lib/`\
[api.js:92](../../../apps/web/src/lib/api.js#L92)

```typescript
sendTurn(api: Function, chatPath: string, body: TurnInput): Promise<TurnDTO>
```

Tras un fallo de red o un 5xx sin código o con `service_unavailable`, `sendTurn` consulta el mismo UUID. Si recibe `operation_not_found`, repite el POST una vez con el mismo cuerpo e identificador.

#### 2. Resolver la operación persistida

**API → PostgreSQL** · `apps/api/app/routes/`\
[turns.py:173](../../../apps/api/app/routes/turns.py#L173) · [turns.py:118](../../../apps/api/app/routes/turns.py#L118) · [chats.py:82](../../../apps/api/app/routes/chats.py#L82)

```python
get_operation(chat_id: UUID, operation_id: UUID, account: CurrentAccount, response: Response) -> TurnDTO
```

En una transacción comprueba la propiedad del chat, busca la operación por cuenta e ID y verifica que pertenezca al chat. Aplica `expire_pending` y devuelve el turno con su fuente. Responde 202 si sigue pendiente o 200 si tiene estado definitivo.

#### 3. Consultar periódicamente el pendiente

**Web** · `apps/web/src/components/`\
[Workspace.jsx:146](../../../apps/web/src/components/Workspace.jsx#L146)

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

**Web → API → PostgreSQL** · `apps/web/src/components/`\
[Workspace.jsx:322](../../../apps/web/src/components/Workspace.jsx#L322) · [Workspace.jsx:345](../../../apps/web/src/components/Workspace.jsx#L345)\
`apps/api/app/routes/`\
[chats.py:172](../../../apps/api/app/routes/chats.py#L172)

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

**Web** · `apps/web/src/components/`\
[Workspace.jsx:336](../../../apps/web/src/components/Workspace.jsx#L336) · [Workspace.jsx:355](../../../apps/web/src/components/Workspace.jsx#L355)

```typescript
confirmAction(): void
confirmTurnDeletion(): void
```

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:316](../../../apps/api/app/routes/chats.py#L316) · [chats.py:329](../../../apps/api/app/routes/chats.py#L329) · [turns.py:161](../../../apps/api/app/routes/turns.py#L161)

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

**Web** · `apps/web/src/components/`\
[Workspace.jsx:380](../../../apps/web/src/components/Workspace.jsx#L380)

```typescript
saveTags(event: FormEvent): void
```

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:275](../../../apps/api/app/routes/chats.py#L275)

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

**Web** · `apps/web/src/components/`\
[PromptsDialog.jsx:5](../../../apps/web/src/components/PromptsDialog.jsx#L5) · [Workspace.jsx:389](../../../apps/web/src/components/Workspace.jsx#L389) · [Workspace.jsx:399](../../../apps/web/src/components/Workspace.jsx#L399)

```typescript
savePrompt(input: PromptInput & { id?: UUID }): Promise<boolean>
deletePrompt(id: string): Promise<boolean>
```

**API → PostgreSQL** · `apps/api/app/routes/`\
[chats.py:365](../../../apps/api/app/routes/chats.py#L365) · [chats.py:380](../../../apps/api/app/routes/chats.py#L380) · [chats.py:388](../../../apps/api/app/routes/chats.py#L388)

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

### Exportar el chat a Markdown

**Disparador.** Elegir «Exportar a Markdown» en «Opciones del chat». `Workspace` abre `ChatExportDialog` con el chat activo y los turnos que tiene cargados en ese momento. [Apertura en Workspace](../../../apps/web/src/components/Workspace.jsx#L497) · [Diagrama de secuencia del nivel 3](03-components.md#11-exportar-el-chat-a-markdown)

**Web** · `apps/web/src/components/`\
[ChatExportDialog.jsx:6](../../../apps/web/src/components/ChatExportDialog.jsx#L6)\
`apps/web/src/lib/`\
[chatMarkdown.js:18](../../../apps/web/src/lib/chatMarkdown.js#L18)

```typescript
ChatExportDialog(props: { chat: ChatView; turns: TurnDTO[]; onClose: () => void }): JSX.Element
formatChatMarkdown(chat: ChatView, turns: TurnDTO[]): string
```

`formatChatMarkdown` genera el texto de la vista previa con el rango de cada turno completado, las citas enlazadas al vídeo y las fuentes web. Para los turnos pendientes o fallidos incluye el mensaje de estado. `copy` llama a `navigator.clipboard.writeText` y muestra el resultado. `download` crea un `Blob` de tipo `text/markdown`, activa la descarga del archivo `.md` y revoca la URL temporal. La exportación reutiliza el estado de React, por lo que la vista previa, la copia y la descarga se ejecutan sin peticiones HTTP adicionales. [Copia y descarga](../../../apps/web/src/components/ChatExportDialog.jsx#L10) · [Carga previa de turnos](#3-cargar-conversación-y-transcripción)

## Referencia de endpoints

### Rutas utilizadas por React

| Método y ruta | Flujo |
| --- | --- |
| `GET /api/auth/me` | [Sesión](#sesión) |
| `POST /api/auth/google/challenge` | [Sesión](#sesión) |
| `POST /api/auth/google` | [Sesión](#sesión) |
| `POST /api/auth/logout` | [Sesión](#sesión) |
| `DELETE /api/auth/me` | [Eliminar la cuenta](#5-eliminar-la-cuenta) |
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
| `GET /api/usage` | `UsageDTO` con los contadores de `DailyQuota` del día UTC y los límites de configuración. | [turns.py:134](../../../apps/api/app/routes/turns.py#L134) |
| `GET /api/tags` | `Page<TagDTO>` con las etiquetas de la cuenta. | [chats.py:267](../../../apps/api/app/routes/chats.py#L267) |
| `GET /api/prompts/{prompt_id}` | `PromptDTO`, tras comprobar propiedad con `owned_prompt`. | [chats.py:374](../../../apps/api/app/routes/chats.py#L374) |
| `GET /api/chats/{chat_id}/transcript?download=true` | Respuesta de texto con `Content-Disposition: attachment`. | [chats.py:299](../../../apps/api/app/routes/chats.py#L299) |

```python
health() -> dict[str, str]
readiness() -> dict[str, str]
usage(account: CurrentAccount) -> UsageDTO
list_tags(account: CurrentAccount, limit: int, offset: int) -> Page[TagDTO]
get_prompt(prompt_id: UUID, account: CurrentAccount) -> PromptDTO
timestamp(seconds: float) -> str
```

Los healthchecks de Compose invocan `readiness`. [Compose local](../../../compose.local.yaml) · [Compose EC2](../../../compose.yaml)

Para la descarga HTTP, `get_transcript` llama a `timestamp` para formatear los límites de cada segmento. [chats.py:291](../../../apps/api/app/routes/chats.py#L291)

[Índice de arquitectura](../overview.md) · [Nivel 3 · Componentes](03-components.md) · [Copia de la versión anterior](../04-code-flows.backup.md)
