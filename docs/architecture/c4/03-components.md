# C4 · Nivel 3 · Componentes

Esta vista amplía los tres contenedores de YT Chat. Los diagramas de React y FastAPI muestran sus componentes y dependencias, y la vista de PostgreSQL muestra cómo se relacionan los datos que la API persiste. Los [flujos entre componentes](#flujos-entre-componentes) muestran cómo colaboran al realizar una acción. [Contenedores de YT Chat](02-containers.md)

## Componentes de React

`App` comprueba la sesión y muestra `GoogleLogin` o `Workspace`. Dentro del espacio de trabajo, `Workspace` coordina el chat activo, el vídeo y el historial. El cliente `lib/api.js` concentra las peticiones a FastAPI.

```mermaid
---
config:
  flowchart:
    nodeSpacing: 22
    rankSpacing: 30
    padding: 10
    subGraphTitleMargin:
      bottom: 14
---
flowchart TB
    subgraph React["Aplicación web · React"]
        App["App<br/>Pantalla de entrada"]
        Login["GoogleLogin<br/>Acceso con Google"]
        Work["Workspace<br/>Coordina el chat activo"]
        Chat["ChatPanel y Sidebar<br/>Chat e historial"]
        Video["VideoPanel<br/>Vídeo y rango"]
        Player["YouTubePlayer<br/>Reproducción y saltos"]
        Dialogs["Diálogos<br/>Prompts, subtítulos<br/>y exportación"]
        Client["lib/api.js<br/>Cliente HTTP"]

        App --> Login
        App --> Work
        App --> Client
        Login --> Client
        Work --> Client
        Work --> Chat
        Work --> Video
        Work --> Dialogs
        Video --> Player
    end

    API["API · FastAPI"]
    Client -->|"/api · JSON"| API
```

Las flechas internas indican qué componente monta o usa a otro. `GoogleLogin` se integra con Google Identity y `YouTubePlayer` usa el reproductor de YouTube.

| Componente | Responsabilidad |
| --- | --- |
| [App](../../../apps/web/src/App.jsx#L6) y [GoogleLogin](../../../apps/web/src/components/GoogleLogin.jsx#L35) | Comprueban la sesión y completan el inicio de sesión. |
| [Workspace](../../../apps/web/src/components/Workspace.jsx#L18) | Coordina la carga del historial, el chat activo, el borrador de rango y las mutaciones. |
| [ChatPanel](../../../apps/web/src/components/ChatPanel.jsx#L75), [Sidebar](../../../apps/web/src/components/Sidebar.jsx#L6), [PromptsDialog](../../../apps/web/src/components/PromptsDialog.jsx#L5) y [TranscriptDialog](../../../apps/web/src/components/TranscriptDialog.jsx#L7) | Capturan acciones y presentan turnos, historial, prompts y transcripciones. |
| [VideoPanel](../../../apps/web/src/components/VideoPanel.jsx#L246) y [YouTubePlayer](../../../apps/web/src/components/YouTubePlayer.jsx#L24) | Presentan metadatos, pistas y rango. Conectan las marcas de tiempo de las citas con el reproductor. |
| [lib/api.js](../../../apps/web/src/lib/api.js#L45) | Envía JSON, convierte la representación del chat, pagina listas y recupera operaciones. |
| [ChatExportDialog](../../../apps/web/src/components/ChatExportDialog.jsx) | Prepara la vista previa y permite copiar o descargar el chat en Markdown. |

## Componentes de FastAPI

`main` configura el middleware y registra las rutas de autenticación, chats y turnos. Las rutas protegidas resuelven la cuenta a través de `routes/auth`. Las rutas de chats coordinan la extracción de subtítulos, y las de turnos coordinan la generación y la recuperación con RAG. El esquema relacional se describe en el [catálogo de tablas de PostgreSQL](02-containers.md#tablas-y-propiedades).

```mermaid
---
config:
  flowchart:
    nodeSpacing: 20
    rankSpacing: 30
    padding: 10
    subGraphTitleMargin:
      bottom: 14
---
flowchart TB
    subgraph FastAPI["API · FastAPI"]
        Main["main<br/>Middleware y registro de rutas"]
        Auth["routes/auth<br/>Cuentas y sesiones"]
        Chats["routes/chats<br/>Chats, rangos y fuentes"]
        Turns["routes/turns<br/>Operaciones y turnos"]
        Extract["extraction y transcripts<br/>Cupo y descarga"]
        Gen["generation<br/>Respuestas y citas"]
        Rag["rag<br/>Recupera evidencia"]
        Persistence["db y models<br/>Sesiones SQL y entidades"]

        Main --> Auth
        Main --> Chats
        Main --> Turns
        Auth --> Persistence
        Chats --> Persistence
        Turns --> Persistence
        Chats --> Extract
        Extract --> Persistence
        Turns --> Gen
        Turns --> Rag
    end

    DB[("PostgreSQL")]
    Persistence -->|"SQL"| DB
```

Las integraciones se concentran en los módulos que las usan. `routes/auth` verifica la identidad con Google, `transcripts` consulta YouTube, `generation` llama a OpenRouter y `rag` solicita embeddings a Gemini API. [Conexiones externas de FastAPI](02-containers.md#conexiones-externas-de-fastapi)

| Componente | Responsabilidad |
| --- | --- |
| [main](../../../apps/api/app/main.py#L19) | Comprueba el origen y el tamaño de las mutaciones HTTP. Registra rutas y formatea errores comunes. |
| [routes/auth](../../../apps/api/app/routes/auth.py#L22) | Verifica la identidad de Google, emite cookies, resuelve la cuenta de cada petición protegida y gestiona su eliminación. |
| [routes/chats](../../../apps/api/app/routes/chats.py#L137) | Gestiona chats, rangos, pistas, transcripciones, etiquetas y prompts. |
| [routes/turns](../../../apps/api/app/routes/turns.py#L168) | Comprueba versión y propiedad, reserva cuota, registra operaciones y guarda el resultado de cada turno. |
| [extraction](../../../apps/api/app/extraction.py#L15) y [transcripts](../../../apps/api/app/transcripts.py#L293) | Reservan capacidad en PostgreSQL, consultan YouTube y normalizan los subtítulos. |
| [generation](../../../apps/api/app/generation.py#L212) | Construye mensajes, reformula consultas para RAG, invoca OpenRouter y valida las citas. |
| [rag](../../../apps/api/app/rag.py) | Agrupa subtítulos, mantiene la caché por proceso y recupera evidencia para los turnos con RAG. |
| [db](../../../apps/api/app/db.py#L16), [models](../../../apps/api/app/models.py#L11) y [config](../../../apps/api/app/config.py#L13) | Abren sesiones SQL, definen entidades y cargan la configuración. |

## Esquema de PostgreSQL

El esquema separa los datos de cada cuenta de las fuentes de subtítulos compartidas. Cada bloque del diagrama representa una tabla y cada línea representa una relación mediante una *foreign key*. La tabla debajo del diagrama identifica las columnas de cada relación. [Catálogo de tablas y campos](#tablas-y-propiedades) · [Modelos de SQLAlchemy](../../../apps/api/app/models.py)

```mermaid
---
config:
  er:
    minEntityWidth: 75
    minEntityHeight: 45
    entityPadding: 8
    nodeSpacing: 36
    rankSpacing: 75
---
erDiagram
    direction LR
    accounts ||..o{ sessions : mantiene
    accounts ||..o{ saved_prompts : guarda
    accounts ||..o{ chats : posee
    accounts ||..o{ tags : define
    accounts ||--o{ operations : registra
    sources ||..o{ chats : "fuente activa"
    sources ||..o{ turns : "fuente utilizada"
    chats ||..o{ turns : contiene
    chats ||--o{ chat_tags : "recibe etiquetas"
    tags ||--o{ chat_tags : "se asigna"
```

Por ejemplo, la línea entre `accounts` y `sessions` corresponde a `sessions.account_id` → `accounts.id`. Las dos barras del lado de `accounts` indican que cada sesión pertenece a una sola cuenta. El círculo y las tres ramas del lado de `sessions` indican que una cuenta puede tener cero o más sesiones.

| Foreign key | Columnas referenciadas |
| --- | --- |
| `sessions.account_id` | `accounts.id` |
| `saved_prompts.account_id` | `accounts.id` |
| `chats.account_id` | `accounts.id` |
| `tags.account_id` | `accounts.id` |
| `operations.account_id` | `accounts.id` |
| `chats.source_id` | `sources.id` |
| `turns.source_id` | `sources.id` |
| `turns.chat_id` | `chats.id` |
| `chat_tags(account_id, chat_id)` | `chats(account_id, id)` |
| `chat_tags(account_id, tag_id)` | `tags(account_id, id)` |

Las dos últimas filas son *composite foreign keys*. PostgreSQL comprueba la pareja de valores de cada una en la tabla de destino.

- **Fuentes y turnos.** `chats.source_id` apunta a la fuente activa y `turns.source_id` conserva la fuente que se usó al generar ese turno. Varios chats pueden compartir una misma versión de los subtítulos. [Selección de pistas y transcripción](#8-ajustar-el-rango-y-gestionar-los-subtítulos)
- **Etiquetas y propiedad.** Las *composite foreign keys* de `chat_tags` incluyen `account_id`, por lo que un chat solo puede vincularse a etiquetas de su propia cuenta. [Historial, etiquetas y prompts](#10-gestionar-el-historial-las-etiquetas-y-los-prompts)
- **Borrado y reintentos.** PostgreSQL borra en cascada los datos de la cuenta. Cuando una operación quita referencias a una fuente, FastAPI comprueba si algún chat o turno sigue usándola y la borra solo si ha perdido la última referencia. Un turno puede conservar una pista anterior para sus citas. FastAPI relaciona un turno con su operación mediante el chat y el identificador de operación. [Eliminar la cuenta](#5a-eliminar-la-cuenta) · [Limpieza de fuentes](../../../apps/api/app/sources.py) · [Reintentar una pregunta](#9c-reintentar-una-pregunta)

FastAPI también usa tres tablas de control. `login_attempts` guarda los intentos temporales de acceso, `daily_quotas` cuenta las generaciones admitidas por día y ámbito, y `extraction_leases` limita las extracciones de subtítulos simultáneas. Al eliminar una cuenta, FastAPI borra sus cuotas individuales en la misma transacción.

### Tablas y propiedades

La tabla recoge las 12 tablas de la aplicación. **PK** significa *primary key* y **opcional** señala los campos que admiten `NULL`. [Modelos de SQLAlchemy](../../../apps/api/app/models.py) · [Migraciones de Alembic](../../../apps/api/migrations/versions/)

| Tabla | Función | Propiedades |
| --- | --- | --- |
| `accounts` | Vincula una cuenta interna de YT Chat con una identidad de Google. | `id` (PK), `google_sub` (identificador único de Google), `display_name` (opcional). |
| `login_attempts` | Registra los intentos temporales de inicio de sesión para validar la cookie del intento y el nonce del ID token. | `token_hash` (PK, hash de la cookie), `nonce`, `expires_at`. |
| `sessions` | Asocia cada sesión de YT Chat con su cuenta y controla su vencimiento. | `token_hash` (PK, hash de la cookie), `account_id` → `accounts.id`, `expires_at`. |
| `sources` | Guarda una versión de la transcripción y los metadatos de un vídeo. La combinación `video_id` + `version` es única. | **Identidad** — `id` (PK), `video_id`, `version`.<br/>**Pista** — `language`, `kind`, `segments` (subtítulos temporizados en JSON).<br/>**Vídeo** — `title`, `duration`, `video_description`, `published_on`, `channel_name`, `channel_description` (estos cuatro últimos son opcionales). |
| `chats` | Guarda la cuenta propietaria, la fuente activa y el contexto vigente del chat. | `id` (PK), `account_id` → `accounts.id`, `source_id` → `sources.id`, `range_start` y `range_end` (segundos), `context_version`, `created_at`, `updated_at`. |
| `turns` | Guarda la entrada, el contexto y el resultado de cada turno. Puede haber un solo turno pendiente por chat. | **Identidad y contexto** — `id` (PK), `chat_id` → `chats.id`, `operation_id`, `source_id` → `sources.id`, `context_version`, `range_start`, `range_end`.<br/>**Entrada** — `question`, `prompt_snapshot` (ambos opcionales).<br/>**Resultado** — `answer`, `web_answer`, `rag_search`, `error` (opcionales), `citations`, `web_sources`, `insufficient_evidence`.<br/>**Seguimiento** — `status` (`pending`, `completed` o `failed`), `created_at`, `expires_at` (plazo del turno pendiente). |
| `tags` | Guarda las etiquetas de cada cuenta. El nombre normalizado es único dentro de la cuenta. | `id` (PK), `account_id` → `accounts.id`, `name` (nombre visible), `name_key` (nombre normalizado). |
| `chat_tags` | Vincula chats y etiquetas de la misma cuenta. Las dos *composite foreign keys* garantizan que compartan propietario. | *Composite primary key* formada por `account_id`, `chat_id` y `tag_id`. Referencias a `chats(account_id, id)` y `tags(account_id, id)`. |
| `saved_prompts` | Guarda las instrucciones que la persona puede reutilizar en sus turnos. | `id` (PK), `account_id` → `accounts.id`, `title`, `instructions`. |
| `operations` | Identifica cada solicitud de generación para reconocer reintentos y detectar cambios en la petición. | *Composite primary key* formada por `account_id` e `id` (identificador de operación). También guarda `chat_id` y `fingerprint` (hash de la petición). `account_id` referencia `accounts.id`. |
| `daily_quotas` | Cuenta las solicitudes de generación admitidas por día y ámbito, tanto para cada cuenta como para todo el sistema. | *Composite primary key* formada por `day` (fecha UTC) y `scope` (ID de cuenta o `global`). `used` es el contador y tiene un mínimo de cero. |
| `extraction_leases` | Limita las extracciones de subtítulos simultáneas mediante plazas reservadas temporalmente. | `slot` (PK, número de plaza), `token` (UUID de la reserva), `expires_at` (momento a partir del que se puede reutilizar la plaza). |

## Flujos entre componentes

Los flujos se agrupan por acciones del usuario. Cada uno identifica los componentes implicados y enlaza al código que los implementa. La [referencia de endpoints del nivel 4](04-code-flows.md#referencia-de-endpoints) reúne los contratos de la API.

`App` y `GoogleLogin` coordinan el acceso con las rutas de autenticación de FastAPI y PostgreSQL. Con una sesión válida, `Workspace` coordina la experiencia de vídeo y chat. Las flechas continuas muestran peticiones y pasos del flujo. Las discontinuas muestran respuestas explícitas. El proxy del mismo origen está descrito en el [nivel 2](02-containers.md#cómo-enruta-caddy-cada-petición).

Las tablas de endpoints indican el cuerpo, los parámetros de ruta y los parámetros de consulta que acepta cada operación. Las rutas protegidas también reciben la cookie `ytchat_session`. El middleware exige la cabecera `Origin` con el valor de `WEB_ORIGIN` para `POST`, `PUT`, `PATCH` y `DELETE`. Una página JSON contiene `items` (lista) y `next_offset` (entero o nulo). [Cómo se resuelve la cuenta en los endpoints protegidos](#entrada-común-de-los-endpoints-protegidos)

**Vídeo y conversación** · [Abrir o cambiar de chat](#6-abrir-el-espacio-de-trabajo-o-cambiar-de-chat) · [Crear un chat](#7-crear-un-chat-desde-un-enlace-de-youtube) · [Rango y subtítulos](#8-ajustar-el-rango-y-gestionar-los-subtítulos) · [Enviar una pregunta](#9-enviar-una-pregunta-y-seguir-sus-citas) · [Recuperar subtítulos con RAG](#9a-recuperar-subtítulos-con-rag) · [Revisar la evidencia](#9b-revisar-la-evidencia-de-un-turno) · [Reintentar una pregunta](#9c-reintentar-una-pregunta)

**Cuenta e historial** · [Eliminar la cuenta](#5a-eliminar-la-cuenta) · [Historial y prompts](#10-gestionar-el-historial-las-etiquetas-y-los-prompts) · [Exportar a Markdown](#11-exportar-el-chat-a-markdown)

### Acceder y gestionar la cuenta

#### 1. Abrir la app o recuperar una sesión

```mermaid
flowchart LR
    App["React · App<br/>Comprueba la sesión al abrir"]
    Me["FastAPI · me<br/>GET /api/auth/me<br/>require_account resuelve la cuenta"]
    DB[("PostgreSQL<br/>sessions · accounts")]
    Result{"React · App<br/>Resultado de la consulta"}
    Work["Workspace"]
    Login["GoogleLogin"]
    Error["Error de conexión<br/>con opción de reintentar"]

    App -->|"Cookie de sesión, si existe"| Me
    Me -->|"Calcula SHA-256<br/>del valor de la cookie<br/>y busca una sesión<br/>vigente por token_hash"| DB
    Me -.-> Result
    Result -->|"200 · Perfil"| Work
    Result -->|"401 · Sin sesión válida"| Login
    Result -->|"Otro error"| Error
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`GET /api/auth/me`](../../../apps/api/app/routes/auth.py#L146) | Recupera el perfil de la sesión activa. | **Cookie**<br/>• `ytchat_session` (texto) | **`200` · JSON · `UserResponse`**<br/>• `id` (UUID)<br/>• `display_name` (texto o nulo)<br/><br/>**`401`** · Sesión ausente o inválida. |

- **Petición.** Al abrirse, `App` muestra «Comprobando la sesión…» mientras consulta `GET /api/auth/me`. Si el navegador tiene la cookie `ytchat_session`, la envía en la cabecera HTTP `Cookie`. El valor de `ytchat_session` es el token de sesión aleatorio que generó FastAPI. [App](../../../apps/web/src/App.jsx#L15) · [Creación de la sesión](../../../apps/api/app/routes/auth.py#L119)
- **Datos en PostgreSQL.** Cada fila de `sessions` guarda tres campos. [Modelo de sesión](../../../apps/api/app/models.py#L29)
  - `token_hash` es el SHA-256 del token y hace de ID de la fila. Es la *primary key*.
  - `account_id` apunta a `accounts.id`. Varias sesiones pueden apuntar a la misma cuenta.
  - `expires_at` indica cuándo caduca la sesión.
- **Búsqueda.** FastAPI calcula el SHA-256 del valor recibido, busca la fila por `token_hash` y recupera la cuenta si `expires_at` es posterior a la hora actual. [Consulta de sesión](../../../apps/api/app/routes/auth.py#L29)
- **Resultado en React.** `App` decide qué mostrar según el código de estado HTTP de la respuesta. [App](../../../apps/web/src/App.jsx#L15)
  - Con `200 OK`, monta `Workspace` con el perfil.
  - Con `401 Unauthorized`, la API indica que falta una sesión válida y `App` muestra `GoogleLogin`.
  - Si falla la conexión, «Reintentar conexión» vuelve a consultar `/api/auth/me`.

##### Cómo leer los códigos de estado HTTP

El primer dígito indica la familia del código.

- **`2xx` (`200–299`).** La petición se procesó correctamente. `200 OK` devuelve el perfil en la consulta de sesión. `204 No Content` confirma el cierre de sesión sin cuerpo de respuesta.
- **`3xx` (`300–399`).** Redirección o reutilización de una respuesta en caché. `302 Found` indica al navegador que consulte otra URL.
- **`4xx` (`400–499`).** El servidor no puede atender la petición tal como llegó. `401 Unauthorized` indica que falta una autenticación válida. `403 Forbidden` indica que el servidor deniega el acceso.
- **`5xx` (`500–599`).** El servidor no pudo completar la petición. `500 Internal Server Error` indica un fallo interno.

#### 2. Preparar el botón y el intento

```mermaid
flowchart LR
    Login["React · GoogleLogin<br/>Prepara el acceso"]
    SDK["Google Identity<br/>SDK del botón"]
    Origin{"FastAPI · Middleware<br/>¿Origin coincide con<br/>WEB_ORIGIN?"}
    Rejected["403 · invalid_origin"]
    Challenge["FastAPI · challenge<br/>POST /api/auth/google/challenge<br/>Genera el intento"]
    DB[("PostgreSQL<br/>login_attempts")]
    Button["Navegador y React<br/>Guardan la cookie y muestran el botón"]

    Login -->|"1 · Carga el SDK"| SDK
    Login -->|"2 · Solicita el intento<br/>con el SDK listo"| Origin
    Origin -->|"Sí"| Challenge
    Origin -.->|"No"| Rejected
    Challenge -->|"Guarda SHA-256<br/>del token del intento,<br/>nonce y caducidad<br/>de 5 minutos"| DB
    Challenge -.->|"3 · Client ID, nonce<br/>y cookie del intento"| Button
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/auth/google/challenge`](../../../apps/api/app/routes/auth.py#L77) | Crea un intento de acceso que caduca a los cinco minutos. | **Cabecera**<br/>• `Origin` (texto)<br/><br/>Sin cuerpo. | **`200` · JSON**<br/>• `client_id` (texto)<br/>• `nonce` (texto)<br/><br/>**Cabecera `Set-Cookie`**<br/>• `ytchat_google_attempt` (texto) |
| [`GET /api/auth/me`](../../../apps/api/app/routes/auth.py#L146) | Comprueba si ya hay una sesión activa. | **Cookie**<br/>• `ytchat_session` (texto) | **`200` · JSON · `UserResponse`**<br/>• `id` (UUID)<br/>• `display_name` (texto o nulo)<br/><br/>**`401`** · Sesión ausente o inválida. |

- **Middleware antes de `challenge`.** Con el SDK ya cargado, el middleware comprueba el origen del primer `POST`. Si devuelve `403 invalid_origin`, FastAPI no crea el intento ni el nonce y React no llega a inicializar el botón de Google. [Middleware](../../../apps/api/app/main.py#L33) · [Preparación del botón](../../../apps/web/src/components/GoogleLogin.jsx#L47)
- **Creación del intento.** Cuando el SDK está listo, `GoogleLogin` solicita el intento y FastAPI genera dos valores aleatorios. [Preparación del botón](../../../apps/web/src/components/GoogleLogin.jsx#L47) · [Creación del intento](../../../apps/api/app/routes/auth.py#L77)
  - **Token del intento.** El navegador guarda el valor original en la cookie temporal `ytchat_google_attempt`. PostgreSQL guarda su SHA-256 como *primary key* de `login_attempts`. El intento caduca a los cinco minutos. [Modelo del intento](../../../apps/api/app/models.py#L22)
  - **Nonce.** Vincula el ID token de Google con ese intento. FastAPI lo guarda en la misma fila y lo devuelve en el JSON junto al Client ID para que `GoogleLogin` inicialice el SDK. [Respuesta del desafío](../../../apps/api/app/routes/auth.py#L86) · [Inicialización del SDK](../../../apps/web/src/components/GoogleLogin.jsx#L53)
- **Reintento.** Si falla la carga del SDK, el desafío o el envío de la credencial, «Reintentar acceso» vuelve a preparar el botón y solicita un intento nuevo cuando el SDK está disponible. [Reintento de acceso](../../../apps/web/src/components/GoogleLogin.jsx#L95)

##### Dónde se comprueba el origen del navegador

- **En FastAPI.** El middleware compara la cabecera HTTP `Origin` con `WEB_ORIGIN` antes de ejecutar la ruta. El origen incluye el protocolo, el dominio y el puerto si corresponde. Por ejemplo, si la página es `http://localhost:5173/chats`, el origen es `http://localhost:5173`. Si la cabecera falta o el valor difiere, responde `403 invalid_origin`. La regla se aplica a `POST`, `PUT`, `PATCH` y `DELETE` bajo `/api/`. [Comprobación del origen](../../../apps/api/app/main.py#L33) · [Configuración de ejemplo](../../../apps/api/.env.example#L2)
- **En la consulta de sesión.** `GET /api/auth/me` comprueba la sesión y queda fuera de esta regla de origen. [Ruta de consulta](../../../apps/api/app/routes/auth.py#L146)

#### 3. Elegir la cuenta de Google y enviar la credencial

```mermaid
flowchart LR
    User["Persona"]
    Popup["Google Identity<br/>Popup en el navegador"]
    Callback["React · GoogleLogin<br/>Callback del SDK"]
    API["FastAPI · Middleware<br/>Recibe POST /api/auth/google"]

    User -->|"Pulsa Continuar con Google"| Popup
    Popup -.->|"ID token<br/>como credential<br/>Incluye el<br/>nonce firmado"| Callback
    Callback -->|"credential en JSON<br/>Cookie en la cabecera"| API
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/auth/google/challenge`](../../../apps/api/app/routes/auth.py#L77) | Proporciona los datos con los que React inicializa el SDK de Google. | **Cabecera**<br/>• `Origin` (texto)<br/><br/>Sin cuerpo. | **`200` · JSON**<br/>• `client_id` (texto)<br/>• `nonce` (texto)<br/><br/>**Cabecera `Set-Cookie`**<br/>• `ytchat_google_attempt` (texto) |
| [`POST /api/auth/google`](../../../apps/api/app/routes/auth.py#L91) | Recibe la credencial de Google y el intento asociado. | **JSON · `Credential`**<br/>• `credential` (ID token como texto)<br/><br/>**Cookies y cabecera**<br/>• `ytchat_google_attempt` (texto)<br/>• `ytchat_session` (texto, si existe)<br/>• `Origin` (texto) | **`200` · JSON · `UserResponse`**<br/>• `id` (UUID)<br/>• `display_name` (texto o nulo)<br/><br/>**Cabeceras `Set-Cookie`**<br/>• Crea `ytchat_session`.<br/>• Borra `ytchat_google_attempt`.<br/><br/>**`403`** · Origen inválido. |

- **Comprobación de Google.** Tras recibir el Client ID y el nonce de `/challenge`, React inicializa el acceso con Google. Google aplica su propia lista de **orígenes JavaScript autorizados** para ese Client ID. Si el origen coincide con `WEB_ORIGIN` pero falta en la lista de Google, el primer `POST` puede completarse y el acceso fallar después en Google, antes de obtener el ID token. [Inicialización del SDK](../../../apps/web/src/components/GoogleLogin.jsx#L47) · [Configuración de Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
- **Elección de cuenta.** Si Google pide elegir o confirmar la cuenta, la persona lo hace en el popup. El SDK entrega a `GoogleLogin` el ID token, que incluye el nonce. [Callback del SDK](../../../apps/web/src/components/GoogleLogin.jsx#L56)
- **Envío a FastAPI.** La misma petición lleva la credencial y la cookie del intento. [Cliente HTTP](../../../apps/web/src/lib/api.js#L45)
  - En el cuerpo JSON, `GoogleLogin` envía el ID token como campo `credential`.
  - En la cabecera HTTP `Cookie`, el navegador adjunta automáticamente `ytchat_google_attempt` porque la API usa el mismo origen.

#### 4. Verificar la identidad y crear la sesión de YT Chat

```mermaid
flowchart LR
    In["Navegador<br/>Credencial y cookie del intento"]
    Origin{"FastAPI · Middleware<br/>¿Origin coincide con<br/>WEB_ORIGIN?"}
    Rejected["403 · invalid_origin"]
    Verify["FastAPI · login<br/>POST /api/auth/google<br/>Verifica el ID token"]
    Google["Google<br/>Certificados públicos"]
    Save["FastAPI · login<br/>Vincula intento y cuenta"]
    DB[("PostgreSQL<br/>login_attempts<br/>accounts · sessions")]
    Web["Navegador y React<br/>Guardan cookie y perfil"]

    In --> Origin
    Origin -->|"Sí"| Verify
    Origin -.->|"No"| Rejected
    Verify -->|"google-auth obtiene<br/>los certificados"| Google
    Verify -->|"Token válido y<br/>cuenta autorizada"| Save
    Save -->|"Borra el intento<br/>(login_attempts)<br/>Crea o actualiza<br/>la cuenta (accounts)<br/>Si llega su cookie,<br/>borra la sesión anterior<br/>(sessions)<br/>Guarda la nueva sesión<br/>(sessions)"| DB
    Save -.->|"200 · Perfil y cookie<br/>ytchat_session<br/>Set-Cookie borra<br/>ytchat_google_attempt"| Web
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/auth/google`](../../../apps/api/app/routes/auth.py#L91) | Verifica el ID token, consume el intento y crea la sesión de la cuenta. | **JSON · `Credential`**<br/>• `credential` (ID token como texto)<br/><br/>**Cookies y cabecera**<br/>• `ytchat_google_attempt` (texto)<br/>• `ytchat_session` (texto, si existe)<br/>• `Origin` (texto) | **`200` · JSON · `UserResponse`**<br/>• `id` (UUID)<br/>• `display_name` (texto o nulo)<br/><br/>**Cabeceras `Set-Cookie`**<br/>• Crea `ytchat_session`.<br/>• Borra `ytchat_google_attempt`. |

- **Middleware antes de `login`.** El navegador ya tiene el ID token cuando envía `POST /api/auth/google`. El middleware vuelve a comprobar el origen. Si devuelve `403 invalid_origin`, la ruta de login no llega a verificar el token ni a crear la sesión. [Envío del ID token](../../../apps/web/src/components/GoogleLogin.jsx#L57) · [Middleware](../../../apps/api/app/main.py#L33)
- **Verificación del ID token.** La ruta de login usa `google-auth` para comprobar la firma, el emisor, la vigencia y la audiencia del ID token. FastAPI comprueba los campos de identidad y aplica la lista de cuentas permitidas si está configurada. [Verificación de Google](../../../apps/api/app/routes/auth.py#L67) · [Validación del login](../../../apps/api/app/routes/auth.py#L92)
  - Un token o intento inválido devuelve `401`.
  - Una cuenta fuera de la lista devuelve `403`.
- **Transacción en PostgreSQL.** FastAPI consume el intento, vincula la cuenta y crea la sesión en una sola transacción. [Transacción del login](../../../apps/api/app/routes/auth.py#L123)
  - Elimina la fila del intento si coinciden el SHA-256 de `ytchat_google_attempt` y `login_attempts.token_hash`, si el nonce del ID token coincide con el de esa fila y si el intento sigue vigente. El borrado impide reutilizarlo.
  - Crea o actualiza la cuenta por `accounts.google_sub`, que guarda el identificador `sub` devuelto por Google.
  - Crea una sesión con `accounts.id`, el ID interno de YT Chat, como `sessions.account_id`. La sesión caduca en PostgreSQL a los siete días. [Modelo de cuenta y sesión](../../../apps/api/app/models.py#L15)
- **Respuesta.** El navegador guarda el token original en `ytchat_session` y borra la cookie del intento. Con el perfil recibido, `GoogleLogin` llama a `onLogin` y `App` monta `Workspace`. [Respuesta del login](../../../apps/api/app/routes/auth.py#L141) · [Cambio de pantalla](../../../apps/web/src/App.jsx#L28)

#### 5. Cerrar la sesión o volver al login si deja de ser válida

```mermaid
flowchart LR
    Work["React · Workspace"]
    Logout["FastAPI · logout<br/>POST /api/auth/logout"]
    Protected["FastAPI · require_account"]
    DB[("PostgreSQL<br/>sessions · accounts")]
    App["React · App<br/>Limpia el perfil y<br/>monta GoogleLogin"]

    Work -->|"Al pulsar Cerrar sesión<br/>Cookie de sesión<br/>ytchat_session, si existe"| Logout
    Logout -->|"Si llega la cookie<br/>ytchat_session,<br/>calcula su SHA-256<br/>y borra la fila por<br/>token_hash (sessions)"| DB
    Logout -.->|"204 · Set-Cookie<br/>Max-Age=0<br/>Borra ytchat_session<br/>Workspace llama<br/>a onSessionEnd"| App
    Work -->|"Petición protegida<br/>Ej. GET /api/chats"| Protected
    Protected -->|"Busca sesión<br/>vigente si llega<br/>su cookie"| DB
    Protected -.->|"401<br/>session_required<br/>Workspace llama<br/>a onSessionEnd"| App
    linkStyle default stroke-width:2.5px
```

##### Entrada común de los endpoints protegidos

FastAPI pasa la petición HTTP (`Request`) a `require_account`. La dependencia lee el token de sesión de la cookie `ytchat_session` y busca la cuenta asociada a una sesión vigente. [Cómo se obtiene la cuenta](#qué-pasa-si-la-sesión-es-válida) · [Qué pasa si falta una sesión válida](#qué-pasa-si-falta-una-sesión-válida)

La columna **Entrada** describe lo que envía el cliente. La cookie `ytchat_session` es una entrada común de las rutas que declaran `CurrentAccount`, como `GET /api/chats` y `POST /api/chats`. La ruta de logout lee esa cookie directamente. [Endpoints que declaran `CurrentAccount`](#endpoints-que-declaran-currentaccount)

##### Tabla de endpoints

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/auth/logout`](../../../apps/api/app/routes/auth.py#L161) | Elimina la sesión si recibe su cookie y pide al navegador que la borre. | **Cabecera y cookie**<br/>• `Origin` (texto)<br/>• `ytchat_session` (texto, si existe)<br/><br/>Sin cuerpo. | **`204`** · Sin cuerpo.<br/><br/>**Cabecera `Set-Cookie`**<br/>• Borra `ytchat_session`. |
| [`GET /api/chats`](../../../apps/api/app/routes/chats.py#L150) | Lista los chats tras validar la sesión. | **Consulta opcional**<br/>• `limit` (`PageLimit`, entero de 1 a 100)<br/>• `offset` (`PageOffset`, entero de 0 a 100 000)<br/>• `tag_id` (lista de UUID) | **`200` · Página JSON**<br/>• `items` (lista de chats con datos del vídeo, rango, etiquetas y versión de contexto)<br/>• `next_offset` (entero o nulo)<br/><br/>**`401 session_required`** · Sesión ausente o inválida. |
| [`POST /api/chats`](../../../apps/api/app/routes/chats.py#L137) | Crea un chat tras validar el origen y la sesión. | **JSON · `NewChat`**<br/>• `url` (texto) | **`201` · JSON del chat**<br/>• `id` (UUID)<br/>• `video_id` y `title` (texto)<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `language` y `subtitle_kind` (texto)<br/>• `subtitle_tracks` (lista de pistas) |

- **Al pulsar «Cerrar sesión».** El middleware comprueba el origen de `POST /api/auth/logout` antes de que se ejecute la ruta. Si la petición pasa y trae `ytchat_session`, FastAPI calcula el SHA-256 de su valor y borra la fila cuyo `token_hash` coincide (`sessions`). [Middleware](../../../apps/api/app/main.py#L33) · [Ruta de cierre](../../../apps/api/app/routes/auth.py#L162)
- **Vuelta al acceso.** Tanto al cerrar sesión como al perderla, React vuelve a preparar el botón de Google. [Cliente de Workspace](../../../apps/web/src/components/Workspace.jsx#L69)

##### Cómo `Set-Cookie` guarda o borra la cookie de sesión

- **Al iniciar sesión**, la cabecera `Set-Cookie: ytchat_session=abc123; Path=/api` guarda el token. Si ya existe una cookie con el mismo nombre, dominio y ruta, el navegador la reemplaza. [Creación de la cookie](../../../apps/api/app/routes/auth.py#L141)
- **Al cerrar sesión**, la cabecera `Set-Cookie: ytchat_session=; Path=/api; Max-Age=0` hace que la cookie caduque de inmediato. El valor vacío por sí solo guardaría una cookie vacía. El código `204` indica que la respuesta no tiene cuerpo. [Borrado de la cookie](../../../apps/api/app/routes/auth.py#L157)

##### Cómo se activa la comprobación de sesión

```python
CurrentAccount = Annotated[Account, Depends(require_account)]
```

- **`Account`** es el modelo de SQLAlchemy de la tabla `accounts`. Contiene `id` (UUID interno de YT Chat), `google_sub` (identificador único de la cuenta en Google) y `display_name` (nombre visible, que puede ser nulo). [Modelo de cuenta](../../../apps/api/app/models.py#L15)
- **`Depends(require_account)`** indica a FastAPI que llame a `require_account` para obtener ese valor.
- **`Annotated`** reúne el tipo y la instrucción en `CurrentAccount`. Cuando una ruta declara `account: CurrentAccount`, FastAPI resuelve la dependencia antes del handler. [Definición de `CurrentAccount`](../../../apps/api/app/routes/auth.py#L48)
- **Orden con el middleware.** En `POST /api/chats`, el middleware comprueba el origen antes de resolver la dependencia. [Creación de chats](../../../apps/api/app/routes/chats.py#L137) · [Middleware](../../../apps/api/app/main.py#L33)

###### Qué pasa si la sesión es válida

`require_account` calcula el SHA-256 del token de la cookie `ytchat_session`. En una sola consulta, busca una fila de `sessions` cuyo `token_hash` coincida y cuyo `expires_at` sea posterior a la hora actual. La consulta usa un `JOIN` entre `sessions.account_id` y `accounts.id` para obtener la cuenta asociada. [Consulta de sesión](../../../apps/api/app/routes/auth.py#L33) · [Modelo de sesión](../../../apps/api/app/models.py#L29)

La dependencia devuelve el objeto `Account` y FastAPI lo pasa al handler como `account: CurrentAccount`. Por ejemplo, `GET /api/chats` usa `account.id` para listar los chats de esa cuenta. [Listado de chats](../../../apps/api/app/routes/chats.py#L150)

###### Qué pasa si falta una sesión válida

Si falta la cookie `ytchat_session` o su token no corresponde a una sesión vigente, `require_account` lanza una `HTTPException` con estado `401`. FastAPI convierte la excepción en una respuesta **HTTP 401 Unauthorized** con el cuerpo `{"detail":{"code":"session_required"}}` y el handler de la ruta nunca se ejecuta. [Comprobación de sesión](../../../apps/api/app/routes/auth.py#L33) · [Creación de la excepción](../../../apps/api/app/errors.py#L4)

###### Endpoints que declaran `CurrentAccount`

- **Cuenta.** [`GET /api/auth/me`](../../../apps/api/app/routes/auth.py#L146) y [endpoint de eliminación de cuenta](#5a-eliminar-la-cuenta).
- **Chats y sus datos.** [Rutas de chats](../../../apps/api/app/routes/chats.py#L137)
  - `GET, POST /api/chats`
  - `GET, DELETE /api/chats/{chat_id}`
  - `GET, PATCH /api/chats/{chat_id}/subtitles`
  - `POST /api/chats/{chat_id}/subtitles/refresh`
  - `PATCH /api/chats/{chat_id}/range`
  - `GET /api/chats/{chat_id}/transcript`
  - `GET /api/tags`
  - `PUT /api/chats/{chat_id}/tags`
- **Turnos, operaciones y cuota.** [Rutas de turnos](../../../apps/api/app/routes/turns.py#L133) · [Borrado de turnos](../../../apps/api/app/routes/chats.py#L319)
  - `GET, POST, DELETE /api/chats/{chat_id}/turns`
  - `DELETE /api/chats/{chat_id}/turns/{turn_id}`
  - `GET /api/chats/{chat_id}/operations/{operation_id}`
  - `GET /api/usage`
- **Prompts guardados.** [Rutas de prompts](../../../apps/api/app/routes/chats.py#L340)
  - `GET, POST /api/prompts`
  - `GET, PUT, DELETE /api/prompts/{prompt_id}`

#### 5a. Eliminar la cuenta

Desde el menú de perfil, `Workspace` abre el diálogo de confirmación. Al cancelar, cierra el diálogo. Al confirmar, envía la petición y, si recibe un error, lo muestra en el diálogo. Tras recibir `204`, notifica a `App` que la sesión terminó. [Confirmación en React](../../../apps/web/src/components/Workspace.jsx#L366)

```mermaid
flowchart LR
    Work["React · Workspace<br/>Diálogo de confirmación"]
    Auth["FastAPI · Middleware y require_account<br/>Valida origen y sesión"]
    DeleteAccount["FastAPI · delete_account"]
    DB[("PostgreSQL<br/>Cuenta y datos asociados")]
    App["React · App<br/>Vuelve a mostrar GoogleLogin"]

    Work -->|"Al confirmar<br/>DELETE /api/auth/me"| Auth
    Auth -->|"Cuenta autenticada"| DeleteAccount
    DeleteAccount -->|"Borra la cuenta<br/>y sus cuotas individuales"| DB
    DeleteAccount -.->|"204 · Set-Cookie<br/>Borra ytchat_session"| Work
    Work -->|"onSessionEnd"| App
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`DELETE /api/auth/me`](../../../apps/api/app/routes/auth.py#L151) | Borra la cuenta autenticada y cierra todas sus sesiones. | `Origin` permitido y cookie `ytchat_session` válida. Sin cuerpo. | **`204`** sin cuerpo, con `Set-Cookie` para borrar la cookie. **`401 session_required`** sin sesión válida. **`403 invalid_origin`** con origen inválido. |

PostgreSQL elimina en cascada las sesiones, los chats, los turnos, las etiquetas y sus asociaciones, los prompts y las operaciones. FastAPI elimina las cuotas individuales y comprueba las referencias que quedan antes de borrar las fuentes afectadas, todo en la misma transacción. [Datos que se conservan](../../planning/features/account-history.md#eliminar-la-cuenta) · [Flujo de código](04-code-flows.md#5-eliminar-la-cuenta)

### Abrir un vídeo y preparar el chat

#### 6. Abrir el espacio de trabajo o cambiar de chat

Las rutas de este espacio usan `require_account` para resolver la cuenta a partir de `ytchat_session`. Los componentes de FastAPI usan esa cuenta para listar sus recursos o comprobar a quién pertenece el chat solicitado. [Validación de sesión](../../../apps/api/app/routes/auth.py#L33) · [Comprobación del chat](../../../apps/api/app/routes/chats.py#L66)

```mermaid
flowchart LR
    Work["React · Workspace"]
    Chats["FastAPI · routes/chats<br/>GET /api/chats<br/>GET /api/prompts<br/>GET /api/chats/{chat_id}/transcript"]
    Turns["FastAPI · routes/turns<br/>GET /api/chats/{chat_id}/turns"]
    DB[("PostgreSQL<br/>accounts · sessions<br/>chats · sources · turns<br/>chat_tags · tags<br/>saved_prompts")]
    Panels["React<br/>ChatPanel y VideoPanel"]
    Player["React · YouTubePlayer"]

    Work -->|"Carga el historial<br/>y los prompts"| Chats
    Work -->|"Carga la transcripción<br/>del chat activo"| Chats
    Work -->|"Carga los turnos<br/>del chat activo"| Turns
    Chats --> DB
    Turns --> DB
    Chats -.->|"Historial, prompts<br/>y subtítulos"| Work
    Turns -.->|"Turnos guardados"| Work
    Work -->|"Chat y conversación<br/>activos"| Panels
    Panels -->|"VideoPanel pasa<br/>el ID de YouTube"| Player
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`GET /api/chats`](../../../apps/api/app/routes/chats.py#L150) | Lista los chats de la cuenta por actividad reciente. | **Consulta opcional**<br/>• `limit` (`PageLimit`, entero de 1 a 100)<br/>• `offset` (`PageOffset`, entero de 0 a 100 000)<br/>• `tag_id` (lista de UUID) | **`200` · Página JSON**<br/>• `items` (lista de chats con datos del vídeo, rango, etiquetas y versión de contexto)<br/>• `next_offset` (entero o nulo) |
| [`GET /api/prompts`](../../../apps/api/app/routes/chats.py#L340) | Lista los prompts guardados y permite buscar por título. | **Consulta opcional**<br/>• `limit` (`PageLimit`, entero de 1 a 100)<br/>• `offset` (`PageOffset`, entero de 0 a 100 000)<br/>• `q` (texto) | **`200` · Página JSON**<br/>• `items` (lista de prompts con `id` UUID, `title` e `instructions` de texto)<br/>• `next_offset` (entero o nulo) |
| [`GET /api/chats/{chat_id}/transcript`](../../../apps/api/app/routes/chats.py#L294) | Lee la transcripción completa del chat activo. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**Consulta opcional**<br/>• `download` (booleano, por defecto `false`) | **`200` · JSON con `download=false`**<br/>• `video_id`, `source_version`, `language` y `subtitle_kind` (texto)<br/>• `segments` (lista de objetos con `id` entero, `start` y `end` numéricos y `text` de texto)<br/><br/>**`200` · TXT adjunto** con `download=true` (`text/plain`). |
| [`GET /api/chats/{chat_id}/turns`](../../../apps/api/app/routes/turns.py#L149) | Carga el historial de turnos del chat activo. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**Consulta opcional**<br/>• `limit` (`PageLimit`, entero de 1 a 100)<br/>• `offset` (`PageOffset`, entero de 0 a 100 000) | **`200` · Página JSON**<br/>• `items` (lista de turnos con `question`, `status`, `answer`, `citations` y [datos de evidencia](#9b-revisar-la-evidencia-de-un-turno))<br/>• `next_offset` (entero o nulo) |

- **Carga inicial.** `Workspace` pide en paralelo el historial y el catálogo de prompts, ambos paginados. Si hay chats, selecciona el primero de la lista, ordenada por actividad reciente. `Sidebar` permite cambiar de chat. [Carga inicial](../../../apps/web/src/components/Workspace.jsx#L101) · [Orden del historial](../../../apps/api/app/routes/chats.py#L150) · [Sidebar](../../../apps/web/src/components/Sidebar.jsx#L6)
- **Al activar un chat.** `Workspace` carga sus turnos y la transcripción que usa para calcular el recuento de palabras del rango. `VideoPanel` muestra el vídeo y pide las pistas disponibles si faltan en el estado del chat. `YouTubePlayer` carga el iframe directamente desde YouTube. [Cargas del chat activo](04-code-flows.md#abrir-el-workspace-o-cambiar-de-chat)

#### 7. Crear un chat desde un enlace de YouTube

```mermaid
flowchart LR
    Video["React · VideoPanel"]
    Work["React · Workspace"]
    Chats["FastAPI · create_chat<br/>POST /api/chats<br/>Valida la URL"]
    Extract["FastAPI · extraction<br/>y transcripts"]
    YT["YouTube"]
    DB[("PostgreSQL<br/>accounts · sessions<br/>chats · sources<br/>extraction_leases")]

    Video -->|"Envía la URL del vídeo"| Work
    Work -->|"Solicita crear el chat"| Chats
    Chats -->|"Solicita la extracción<br/>por ID de vídeo"| Extract
    Extract -->|"Reserva un cupo<br/>temporal"| DB
    Extract -->|"Consulta metadatos<br/>y descarga subtítulos"| YT
    Extract -.->|"Pista normalizada<br/>y metadatos"| Chats
    Chats -->|"Persiste la fuente<br/>y crea el chat"| DB
    Chats -.->|"201 · Chat y pistas<br/>disponibles"| Work
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/chats`](../../../apps/api/app/routes/chats.py#L137) | Extrae los subtítulos de un vídeo de YouTube y crea un chat con el rango completo. | **JSON · `NewChat`**<br/>• `url` (texto) | **`201` · JSON del chat**<br/>• `id` (UUID)<br/>• `video_id` y `title` (texto)<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `language` y `subtitle_kind` (texto)<br/>• `subtitle_tracks` (lista de pistas) |

- **Extracción.** `extraction` limita las descargas simultáneas mediante cupos en PostgreSQL. `transcripts` descubre las pistas con `yt-dlp`, descarga la elegida y normaliza sus segmentos. [Cupo de extracción](../../../apps/api/app/extraction.py#L15) · [Extracción de la pista](../../../apps/api/app/transcripts.py#L293)
- **Alta y selección.** `routes/chats` guarda o reutiliza la versión de la fuente y crea un chat de la cuenta con el vídeo completo como rango inicial. `Workspace` lo añade al historial y lo activa. [Crear un chat en el nivel 4](04-code-flows.md#crear-un-chat)

##### Qué contiene `subtitle_tracks`

La respuesta incluye una lista de las pistas disponibles. Cada pista se identifica dentro del vídeo por la pareja `language` y `kind` (`manual` o `automatic`). También incluye `locale` y `name` para mostrarla en el selector. PostgreSQL guarda los segmentos de la pista extraída en `sources`. El catálogo de pistas se devuelve al cliente. [Campos de cada pista](../../../apps/api/app/transcripts.py#L108) · [Guardado de la fuente](../../../apps/api/app/routes/chats.py#L121)

1. Para cambiar de pista, React envía `PATCH /api/chats/{chat_id}/subtitles` con un cuerpo como `{"language":"es","kind":"automatic"}`. [Selección en React](../../../apps/web/src/components/Workspace.jsx#L273)
2. FastAPI obtiene el `video_id` a partir del chat, extrae la pista elegida y, si cambia la fuente, actualiza `chats.source_id` para apuntar a la nueva. [Cambio de pista](../../../apps/api/app/routes/chats.py#L200)
3. React vuelve a pedir `GET /api/chats/{chat_id}/transcript` usando solo el ID del chat. FastAPI devuelve los segmentos de la fuente activa. [Petición de React](../../../apps/web/src/components/Workspace.jsx#L82) · [Lectura de la transcripción](../../../apps/api/app/routes/chats.py#L294)

#### 8. Ajustar el rango y gestionar los subtítulos

```mermaid
flowchart LR
    Video["React · VideoPanel<br/>Rango y pista"]
    Dialog["React · TranscriptDialog<br/>Vista previa, copia<br/>y descarga TXT"]
    Work["React · Workspace<br/>Envía cambios"]
    Chats["FastAPI · routes/chats<br/>Bajo /api/chats/{chat_id}<br/>PATCH /range<br/>GET y PATCH /subtitles<br/>POST /subtitles/refresh<br/>GET /transcript"]
    Extract["FastAPI · extraction<br/>y transcripts"]
    YT["YouTube"]
    DB[("PostgreSQL<br/>accounts · sessions<br/>chats · sources · turns<br/>chat_tags · tags<br/>extraction_leases")]

    Video -->|"Edita el rango<br/>o cambia la pista"| Work
    Dialog -->|"Volver a descargar"| Work
    Work -->|"Guarda el rango,<br/>cambia la pista<br/>o la vuelve a descargar"| Chats
    Video -->|"Pide pistas y metadatos<br/>si falta el catálogo"| Chats
    Dialog -->|"Pide la<br/>transcripción"| Chats
    Chats -->|"Lee o actualiza<br/>el contexto"| DB
    Chats -->|"Lista las pistas,<br/>cambia o actualiza<br/>la pista activa"| Extract
    Extract -->|"Reserva un cupo<br/>temporal"| DB
    Extract --> YT
    Chats -.->|"Pistas y metadatos"| Video
    Chats -.->|"Contexto actualizado"| Work
    Chats -.->|"Segmentos del<br/>vídeo completo"| Dialog
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`PATCH /api/chats/{chat_id}/range`](../../../apps/api/app/routes/chats.py#L248) | Guarda el rango y aumenta la versión de contexto si cambia. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**JSON · `Range`**<br/>• `start` (número finito en segundos, mayor o igual a 0)<br/>• `end` (número finito en segundos, mayor que `start`) | **`200` · JSON del chat**<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `context_version` (entero) |
| [`GET /api/chats/{chat_id}/subtitles`](../../../apps/api/app/routes/chats.py#L177) | Lista las pistas disponibles en YouTube. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**Consulta opcional**<br/>• `include_video_metadata` (booleano, por defecto `false`) | **`200` · Lista JSON con `include_video_metadata=false`**<br/>• `language`, `kind` y `locale` (texto)<br/>• `name` (texto o nulo)<br/><br/>**`200` · Objeto JSON con `include_video_metadata=true`**<br/>• `tracks` (lista de pistas)<br/>• `video_description` y `channel_name` (texto o nulo)<br/>• `published_on` (fecha ISO o nulo) |
| [`PATCH /api/chats/{chat_id}/subtitles`](../../../apps/api/app/routes/chats.py#L238) | Selecciona una pista y la descarga cuando difiere de la activa. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**JSON · `SubtitleSelection`**<br/>• `language` (texto)<br/>• `kind` (`manual` o `automatic`) | **`200` · JSON del chat**<br/>• `language` y `subtitle_kind` (texto)<br/>• `source_version` (texto)<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `context_version` (entero) |
| [`POST /api/chats/{chat_id}/subtitles/refresh`](../../../apps/api/app/routes/chats.py#L243) | Vuelve a descargar la pista activa. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>Sin cuerpo. | **`200` · JSON del chat**<br/>• `language` y `subtitle_kind` (texto)<br/>• `source_version` (texto)<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `context_version` (entero) |
| [`GET /api/chats/{chat_id}/transcript`](../../../apps/api/app/routes/chats.py#L294) | Lee los segmentos guardados del vídeo completo. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**Consulta opcional**<br/>• `download` (booleano, por defecto `false`) | **`200` · JSON con `download=false`**<br/>• `video_id`, `source_version`, `language` y `subtitle_kind` (texto)<br/>• `segments` (lista de objetos con `id` entero, `start` y `end` numéricos y `text` de texto)<br/><br/>**`200` · TXT adjunto** con `download=true` (`text/plain`). |

##### Pistas disponibles, pista activa y transcripción

- **Listar pistas y completar metadatos.** Al crear el chat, React llena el selector con `subtitle_tracks`, la lista que devuelve `POST /api/chats`. Si falta el catálogo al cargar un chat, `VideoPanel` lo solicita con `GET /api/chats/{chat_id}/subtitles?include_video_metadata=true`. FastAPI consulta YouTube y devuelve las pistas junto con la descripción, el nombre del canal y la fecha de publicación disponibles. Si faltaban metadatos en la fuente activa, FastAPI rellena los campos vacíos de las fuentes guardadas de ese vídeo con los valores obtenidos. React usa los metadatos para actualizar sus chats del mismo vídeo y mantiene el catálogo en memoria. [Creación del chat](../../../apps/api/app/routes/chats.py#L138) · [Listado y actualización de metadatos](../../../apps/api/app/routes/chats.py#L179) · [Selector](../../../apps/web/src/components/VideoPanel.jsx#L253)
- **Cambiar o volver a descargar.** El selector usa un valor como `automatic:es` y envía `language` y `kind` por separado en el `PATCH /subtitles`. Si la pista elegida difiere de la activa, FastAPI la extrae. `POST /subtitles/refresh` vuelve a descargar la pista activa. Cuando la fuente resultante cambia, FastAPI actualiza `chats.source_id`, ajusta el rango a la duración si corresponde e incrementa `context_version`. [Selector](../../../apps/web/src/components/VideoPanel.jsx#L217) · [Petición de cambio](../../../apps/web/src/components/Workspace.jsx#L273) · [Actualización de subtítulos](../../../apps/api/app/routes/chats.py#L200)
- **Guardar y consultar el texto.** PostgreSQL guarda los segmentos con su texto y tiempos como JSON en `sources.segments`. `GET /transcript` devuelve la transcripción completa de la fuente a la que apunta `chats.source_id`. Al cambiar de pista o actualizarla, FastAPI elimina la versión anterior si ya carece de referencias. Un turno previo mantiene su `turns.source_id` y su rango, por lo que su fuente sigue disponible para consultar las citas. `TranscriptDialog` permite copiar la transcripción o descargarla como TXT. [Cambio de pista](../../../apps/api/app/routes/chats.py#L202) · [Limpieza de fuentes](../../../apps/api/app/sources.py#L11) · [Exportación en React](../../../apps/web/src/components/TranscriptDialog.jsx#L7)
- **Aplicar el rango al prompt.** `Workspace` guarda el rango válido tras una pausa y FastAPI incrementa `context_version` si el rango cambia. Al enviar una pregunta con `POST /turns`, FastAPI toma de la fuente activa solo los segmentos que empiezan y terminan dentro del rango guardado. [Guardado del rango](04-code-flows.md#guardar-el-rango) · [Filtro de segmentos](../../../apps/api/app/routes/turns.py#L134)

### Preguntar y revisar la respuesta

#### 9. Enviar una pregunta y seguir sus citas

```mermaid
flowchart LR
    Panel["React · ChatPanel"]
    Work["React · Workspace y lib/api.js"]
    Turns["FastAPI · routes/turns<br/>POST /api/chats/{chat_id}/turns<br/>GET /api/chats/{chat_id}/operations/{operation_id}"]
    Admission{"FastAPI · Admisión<br/>¿Hay cuota y capacidad?"}
    Admitted["FastAPI · Turno admitido<br/>Transacción confirmada"]
    DB[("PostgreSQL<br/>accounts · sessions<br/>chats · sources · turns<br/>operations · daily_quotas<br/>saved_prompts")]
    Gen["FastAPI · generation"]
    Router["OpenRouter"]
    RAG["FastAPI · rag<br/>Recuperación de subtítulos"]
    Player["React · YouTubePlayer"]

    Panel -->|"Pregunta, prompt<br/>y opciones RAG y web"| Work
    Work -->|"Envía la pregunta<br/>o consulta una operación<br/>para recuperar el turno"| Turns
    Turns -->|"Operación nueva"| Admission
    Admission -->|"Reserva cuota y<br/>comprueba capacidad"| DB
    Admission -.->|"429 tras revertir<br/>la transacción"| Work
    Admission -->|"Confirma operación,<br/>cuota y turno pendiente"| Admitted
    Admitted -->|"Solicita la respuesta<br/>y la reformulación si hay RAG"| Gen
    Admitted -->|"Con RAG, recupera<br/>evidencia del rango"| RAG
    RAG -.->|"Subtítulos candidatos"| Turns
    Gen -->|"Reformulación, respuesta del vídeo<br/>y búsqueda web opcional"| Router
    Gen -.->|"Respuesta<br/>y referencias"| Turns
    Turns -->|"Guarda el<br/>resultado"| DB
    Turns -.->|"Turno con respuesta,<br/>citas o error"| Work
    Work -->|"Actualiza la<br/>conversación"| Panel
    Panel -->|"Clic en cita vía<br/>Workspace y VideoPanel"| Player
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`POST /api/chats/{chat_id}/turns`](../../../apps/api/app/routes/turns.py#L181) | Genera un turno o recupera el de una operación ya registrada. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**JSON · `TurnInput`**<br/>• `operation_id` (UUID)<br/>• `context_version` (entero)<br/>• `question` (texto o nulo)<br/>• `prompt_id` (UUID o nulo)<br/>• `allow_external_knowledge` y `use_rag` (booleanos, por defecto `false`)<br/><br/>Indica una pregunta, un prompt o ambos. | **JSON del turno**<br/>• `id` y `operation_id` (UUID)<br/>• `status` (`pending`, `completed` o `failed`)<br/>• `answer`, `web_answer` y `error` (texto o nulo)<br/>• `citations` (lista de segmentos) y `web_sources` (lista de fuentes)<br/>• `rag_search` e `insufficient_evidence` ([datos de evidencia](#9b-revisar-la-evidencia-de-un-turno))<br/><br/>**Estados HTTP**<br/>• `201` si el turno es nuevo.<br/>• `202` si la operación existente sigue pendiente.<br/>• `200` si ya terminó. |
| [`GET /api/chats/{chat_id}/operations/{operation_id}`](../../../apps/api/app/routes/turns.py#L168) | Consulta el turno asociado a una operación. | **Ruta**<br/>• `chat_id` (UUID)<br/>• `operation_id` (UUID) | **JSON del turno**<br/>• `id` y `operation_id` (UUID)<br/>• `status` (`pending`, `completed` o `failed`)<br/>• `answer`, `web_answer` y `error` (texto o nulo)<br/>• `citations` (lista de segmentos) y `web_sources` (lista de fuentes)<br/>• `rag_search` e `insufficient_evidence` ([datos de evidencia](#9b-revisar-la-evidencia-de-un-turno))<br/><br/>**Estados HTTP**<br/>• `202` si sigue pendiente.<br/>• `200` si terminó.<br/>• `404` si no existe la operación.<br/>• `410` si se borró el turno. |
| [`GET /api/usage`](../../../apps/api/app/routes/turns.py#L133) | Consulta el consumo diario y los límites de generación. | **Cookie**<br/>• `ytchat_session` (texto)<br/><br/>Sin cuerpo ni parámetros. | **`200` · JSON**<br/>• `user_used` y `global_used` (enteros)<br/>• `daily_user_limit` y `daily_global_limit` (enteros)<br/>• `max_context_tokens` y `max_output_tokens` (enteros)<br/>• `reset_at` (fecha y hora ISO en UTC) |

- **Opciones de fuentes.** `ChatPanel` ofrece «Búsqueda web» y «Filtro inteligente» como controles independientes. `Workspace` envía sus valores en `allow_external_knowledge` y `use_rag`, junto con la operación, la versión de contexto y la pregunta o el prompt. [Controles en React](../../../apps/web/src/components/ChatPanel.jsx#L269) · [Envío del turno](../../../apps/web/src/components/Workspace.jsx#L302)
- **Contexto del turno.** La API comprueba la propiedad del chat y la versión de contexto, selecciona los subtítulos completos del rango y carga el historial compatible. Si hay un prompt, guarda una copia de sus instrucciones. Con el filtro activo, aplica la [recuperación con RAG](#9a-recuperar-subtítulos-con-rag). [Enviar una pregunta en el nivel 4](04-code-flows.md#enviar-una-pregunta)
- **Admisión y cuota.** Para una operación nueva, `routes/turns` reserva la cuota diaria global y de la cuenta en PostgreSQL y comprueba el límite de generaciones simultáneas. Si se agota una cuota o se alcanza el límite, la API revierte la transacción y responde `429`. Si admite la pregunta, confirma la operación, la reserva de cuota y el turno pendiente en la misma transacción. Las llamadas a OpenRouter y, con RAG, a Gemini ocurren después. Una operación ya registrada devuelve su turno sin consumir otra cuota. [Registro y admisión](../../../apps/api/app/routes/turns.py#L187) · [Control de cuota](../../../apps/api/app/routes/turns.py#L50)
- **Generación.** Cuando hay evidencia, `generation` solicita a OpenRouter la respuesta sobre el vídeo. La búsqueda web, si está activa, solicita una respuesta con fuentes propias y se ejecuta en paralelo si también hay una petición sobre el vídeo. Si RAG no selecciona evidencia y la búsqueda web está desactivada, FastAPI devuelve un aviso de evidencia insuficiente. [Generación](../../../apps/api/app/generation.py#L398) · [Revisar la evidencia](#9b-revisar-la-evidencia-de-un-turno)

#### 9a. Recuperar subtítulos con RAG

El mismo `POST /api/chats/{chat_id}/turns` activa la recuperación cuando recibe `use_rag: true` y hay subtítulos completos en el rango. Se aplica aunque todo el tramo quepa en el contexto. Una vez admitido el turno y reservada la cuota, la recuperación ocurre fuera de la transacción SQL. [Contrato del turno](#9-enviar-una-pregunta-y-seguir-sus-citas) · [Flujo de código](04-code-flows.md#enviar-una-pregunta)

```mermaid
sequenceDiagram
    participant T as FastAPI · routes/turns
    participant M as FastAPI · generation
    participant O as OpenRouter
    participant R as FastAPI · rag
    participant L as LanceDB en memoria
    participant G as Gemini API
    T->>M: Pregunta, instrucciones, idioma de la pista e historial compatible
    M->>O: Solicita una consulta para el filtro inteligente
    O-->>M: Resultado de la reformulación
    M-->>T: Consulta reformulada o texto original si falla
    T->>R: Fuente, rango, subtítulos elegibles y consulta
    R->>R: Busca en caché la tabla de esa versión
    opt La tabla aún no está en caché
        R->>R: Agrupa los subtítulos de la fuente completa
        R->>G: Embeddings de los fragmentos por lotes
        G-->>R: Vectores densos
        R->>L: Crea la tabla y el índice de texto
    end
    R->>R: Comprueba si hay fragmentos completos en el rango
    opt Solo caben subtítulos sueltos
        R->>G: Embeddings de los fragmentos del rango
        G-->>R: Vectores densos
        R->>L: Crea una tabla temporal con los subtítulos elegibles
    end
    R->>G: Embedding de la consulta
    G-->>R: Vector denso
    R->>L: Prefiltro temporal, kNN exacto y BM25
    L-->>R: Resultados de la búsqueda híbrida con fusión RRF
    R-->>T: Subtítulos originales elegibles sin duplicados
    T->>T: Ajusta el contexto al presupuesto y lo ordena por tiempo
```

##### Reformular la consulta del filtro inteligente

`generation.rewrite_rag_query` pide al modelo configurado en OpenRouter una consulta en el idioma de la pista. Envía la pregunta, las instrucciones del prompt y el historial compatible. Si la entrada excede el presupuesto, la llamada falla o supera cinco segundos, FastAPI usa el texto original de la pregunta y las instrucciones disponibles. En ambos casos, usa la misma consulta para generar el embedding y para la búsqueda BM25. [Reformulación](../../../apps/api/app/generation.py#L368) · [Recuperación](../../../apps/api/app/rag.py#L223)

##### Índice y metadatos de los fragmentos

FastAPI agrupa subtítulos consecutivos en fragmentos de **15 segundos de duración objetivo** (`RAG_CHUNK_SECONDS`), con hasta 5 segundos de solapamiento. Prioriza un límite de subtítulo que coincida con un fin de frase a 3 segundos o menos del objetivo. Si no encuentra uno, usa el límite de subtítulo más cercano. Solicita a Gemini los embeddings de los fragmentos en lotes de hasta 32. [Construcción del índice](../../../apps/api/app/rag.py#L147)

| Columna de LanceDB | Qué guarda |
| --- | --- |
| `chunk_id` | ID del fragmento dentro de esa tabla. LanceDB lo devuelve en los resultados. |
| `video_id`, `source_version` | Vídeo y versión exacta de la transcripción indexada. |
| `start_ms`, `end_ms` | Inicio del primer subtítulo y fin más tardío del grupo, en milisegundos. |
| `subtitle_ids` | IDs de los subtítulos originales con los que se reconstruye el contexto y se validan las citas. |
| `text`, `vector` | Texto concatenado para BM25 y embedding denso de Gemini de 768 dimensiones para la búsqueda semántica. |

La tabla se guarda en una caché LRU en el proceso de FastAPI. La clave incluye el vídeo, la versión, el modelo, la dimensionalidad y los parámetros de troceado. Mover el selector suele reutilizar la tabla. El límite configurable, de **1 GB estimado** por defecto, se comparte entre las peticiones del proceso. PostgreSQL conserva los subtítulos originales y los turnos. [Caché](../../../apps/api/app/rag.py#L176) · [Configuración de RAG](../../planning/features/transcript-rag.md#motor-embeddings-y-caché)

##### Filtro, ranking y contexto de la respuesta

1. **Filtrar antes de buscar.** LanceDB usa la tabla de la versión validada y aplica `start_ms >= inicio_ms AND end_ms <= fin_ms` antes de calcular el top-k. Si el tramo contiene subtítulos elegibles pero ningún fragmento completo, FastAPI construye un índice temporal limitado a esos subtítulos. [Recuperación y bordes](../../../apps/api/app/rag.py#L223)
2. **Combinar los rankings.** LanceDB compara el vector de la consulta con los embeddings densos por coseno exacto (kNN) y busca el texto de la consulta con BM25. RRF suma las contribuciones de cada posición con un 60 % de peso para la búsqueda vectorial y un 40 % para BM25. El resultado contiene hasta **20 fragmentos** por defecto (`RAG_MAX_RESULTS`). [Búsqueda híbrida](../../../apps/api/app/rag.py#L240)
3. **Preparar la evidencia final.** FastAPI resuelve los `subtitle_ids`, añade los subtítulos elegibles que hayan quedado sin cubrir en los bordes y elimina duplicados. Si los candidatos superan el presupuesto de entrada, prueba por orden de recuperación y omite los que no caben. Ordena la selección final por tiempo para construir las peticiones de generación. [Selección de contexto](../../../apps/api/app/routes/turns.py#L62)

La indexación, el embedding de la consulta y la búsqueda híbrida comparten un plazo configurable (`RAG_TIMEOUT`, 45 segundos por defecto). Si una petición de embeddings agota su plazo, se reintenta una vez dentro de ese presupuesto. [Cliente de embeddings](../../../apps/api/app/rag.py#L113) · [Reintentar una pregunta](#9c-reintentar-una-pregunta)

#### 9b. Revisar la evidencia de un turno

`routes/turns` guarda en `turns.rag_search` la consulta utilizada y los IDs de la evidencia final. Al enviar el turno, consultar su operación o volver a abrir el chat, `show_turn` reconstruye los subtítulos a partir de la versión de la fuente asociada a ese turno. [Persistencia](../../../apps/api/app/routes/turns.py#L279) · [Serialización](../../../apps/api/app/routes/turns.py#L89)

| Campo de respuesta | Qué recibe React |
| --- | --- |
| `rag_search` | `null` si no se registró la búsqueda. Si se registró, contiene `query` (texto) y `segments` (lista de subtítulos con `id`, `start`, `end` y `text`). La lista puede estar vacía. |
| `citations` | Subtítulos que cita la respuesta del vídeo. Con RAG, la vista previa de cada cita usa el texto del propio subtítulo recuperado. |
| `insufficient_evidence` | Si es `true`, `ChatPanel` muestra «Evidencia parcial en este tramo» cuando hay citas y «Evidencia insuficiente en este tramo» cuando no las hay. |

`ChatPanel` muestra la consulta bajo la pregunta y permite desplegar «Fragmentos seleccionados» con los tiempos y el texto. Pulsar el tiempo de un fragmento o una cita de la respuesta llama a `Workspace.seekTo`. `VideoPanel` pasa la posición a `YouTubePlayer`, que vuelve a cargar el iframe en ese punto. [Panel de chat](../../../apps/web/src/components/ChatPanel.jsx#L48) · [Salto de reproducción](../../../apps/web/src/components/Workspace.jsx#L411) · [Reproductor](../../../apps/web/src/components/YouTubePlayer.jsx#L24)

En un seguimiento, `routes/turns` retira los marcadores de citas de las respuestas previas al construir el historial para el modelo. `generation` valida los IDs que aparecen en la nueva respuesta contra los subtítulos enviados en el turno actual. Si falla la validación, vuelve a solicitar la respuesta una vez e incluye el motivo cuando el fallo corresponde a una cita. [Historial para el modelo](../../../apps/api/app/routes/turns.py#L230) · [Validación y corrección de citas](../../../apps/api/app/generation.py#L282)

#### 9c. Reintentar una pregunta

| Situación | Qué hacen FastAPI y React |
| --- | --- |
| `422 context_too_large` con el filtro apagado | FastAPI rechaza la petición antes de registrar el turno. `Workspace` comunica el resultado a `ChatPanel`, que conserva el borrador y ofrece «Activar filtro inteligente» para la versión vigente del contexto. Al activarlo, el foco vuelve a la pregunta. La persona decide cuándo reenviar. |
| Falta la clave de Gemini con RAG activo y subtítulos elegibles | FastAPI devuelve `503 rag_unavailable` antes de registrar el turno. React muestra el error y conserva el borrador. |
| Turno registrado con error de RAG | FastAPI guarda el turno como `failed` con `rag_timeout`, `rag_unavailable` o `rag_context_too_large`. `Workspace` incorpora el turno fallido y `ChatPanel` conserva la pregunta para un nuevo intento. |
| Envío interrumpido o resultado pendiente | `lib/api.js` consulta la operación tras un fallo de transporte o un error de servicio recuperable. Si recibe `operation_not_found`, repite el `POST` con el mismo identificador. `Workspace` consulta los turnos pendientes al cargar o refrescar el chat. |
| Turno pendiente caducado | Al consultar la operación o listar los turnos, FastAPI lo marca como `failed` con `generation_interrupted`. `ChatPanel` muestra el turno fallido con un mensaje que invita a volver a enviar la pregunta. [Caducidad del turno](../../../apps/api/app/routes/chats.py#L82) · [Estado en el chat](../../../apps/web/src/components/ChatPanel.jsx#L68) |
| Envío con una versión de contexto antigua | Si la versión enviada difiere de la vigente, FastAPI devuelve `409 context_changed`. `Workspace` recarga el chat y muestra un aviso para que la persona revise el rango y la pista antes de reenviar. [Validación de la versión de contexto](../../../apps/api/app/routes/turns.py#L198) · [Recarga del chat](../../../apps/web/src/components/Workspace.jsx#L317) |

`ChatPanel` identifica el envío por la versión de contexto, el prompt, el texto y las dos opciones de fuentes. Cambiar cualquiera de esos datos crea otro `operation_id`. Tras recibir un turno fallido con error de RAG, React también genera un identificador nuevo para el siguiente intento. [Envío y borrador](../../../apps/web/src/components/ChatPanel.jsx#L189) · [Resultados del envío](../../../apps/web/src/components/Workspace.jsx#L302) · [Recuperación de operaciones](04-code-flows.md#recuperar-un-turno)

### Gestionar y exportar conversaciones

#### 10. Gestionar el historial, las etiquetas y los prompts

```mermaid
flowchart LR
    History["React · Sidebar y ChatPanel"]
    Prompts["React · PromptsDialog"]
    Work["React · Workspace"]
    Chats["FastAPI · routes/chats<br/>GET y DELETE /api/chats/{chat_id}<br/>DELETE /api/chats/{chat_id}/turns<br/>PUT /api/chats/{chat_id}/tags<br/>POST /api/prompts<br/>PUT y DELETE /api/prompts/{prompt_id}"]
    Turns["FastAPI · routes/turns<br/>DELETE /api/chats/{chat_id}/turns/{turn_id}"]
    DB[("PostgreSQL<br/>accounts · sessions<br/>chats · sources · turns<br/>chat_tags · tags<br/>saved_prompts")]

    History -->|"Etiquetar, vaciar o eliminar"| Work
    Prompts -->|"Crear, editar o eliminar un prompt"| Work
    Work -->|"Gestiona chats, etiquetas y prompts"| Chats
    Work -->|"Eliminar un turno individual"| Turns
    Chats -->|"Borra el chat (chats)<br/>y sus filas en cascada<br/>(turns, chat_tags)<br/>Al vaciar, borra turnos<br/>(turns)<br/>Reemplaza vínculos<br/>de etiquetas (chat_tags)<br/>Borra el prompt<br/>(saved_prompts)"| DB
    Turns -->|"Borra el turno<br/>individual (turns)"| DB
    Chats -.->|"Recurso actualizado o confirmación"| Work
    Turns -.->|"Confirmación"| Work
    linkStyle default stroke-width:2.5px
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`GET /api/chats/{chat_id}`](../../../apps/api/app/routes/chats.py#L170) | Lee el estado del chat, por ejemplo después de vaciar su conversación. | **Ruta**<br/>• `chat_id` (UUID) | **`200` · JSON del chat**<br/>• `id` (UUID)<br/>• `range` (objeto con `start` y `end`, en segundos)<br/>• `context_version` (entero)<br/>• `tags` (lista de objetos con `id` UUID y `name` de texto) |
| [`DELETE /api/chats/{chat_id}`](../../../apps/api/app/routes/chats.py#L311) | Elimina el chat, sus turnos y sus vínculos con etiquetas. | **Ruta**<br/>• `chat_id` (UUID) | **`204`** · Sin cuerpo. |
| [`DELETE /api/chats/{chat_id}/turns`](../../../apps/api/app/routes/chats.py#L319) | Vacía la conversación y aumenta la versión de contexto del chat. | **Ruta**<br/>• `chat_id` (UUID) | **`204`** · Sin cuerpo. |
| [`DELETE /api/chats/{chat_id}/turns/{turn_id}`](../../../apps/api/app/routes/turns.py#L160) | Elimina un turno individual del chat. | **Ruta**<br/>• `chat_id` (UUID)<br/>• `turn_id` (UUID) | **`204`** · Sin cuerpo. |
| [`GET /api/tags`](../../../apps/api/app/routes/chats.py#L262) | Lista las etiquetas de la cuenta. | **Consulta opcional**<br/>• `limit` (`PageLimit`, entero de 1 a 100)<br/>• `offset` (`PageOffset`, entero de 0 a 100 000) | **`200` · Página JSON**<br/>• `items` (lista de etiquetas con `id` UUID y `name` de texto)<br/>• `next_offset` (entero o nulo) |
| [`PUT /api/chats/{chat_id}/tags`](../../../apps/api/app/routes/chats.py#L270) | Reemplaza las etiquetas del chat y crea las que aún no existen. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**JSON · `ChatTags`**<br/>• `tags` (`Tags`, lista de hasta 20 nombres `TagName` de 1 a 40 caracteres) | **`200` · JSON del chat**<br/>• `id` (UUID)<br/>• `tags` (lista de objetos con `id` UUID y `name` de texto) |
| [`POST /api/prompts`](../../../apps/api/app/routes/chats.py#L353) | Crea un prompt guardado. | **JSON · `PromptInput`**<br/>• `title` (texto)<br/>• `instructions` (texto) | **`201` · JSON**<br/>• `id` (UUID)<br/>• `title` (texto)<br/>• `instructions` (texto) |
| [`GET /api/prompts/{prompt_id}`](../../../apps/api/app/routes/chats.py#L362) | Lee un prompt guardado. | **Ruta**<br/>• `prompt_id` (UUID) | **`200` · JSON**<br/>• `id` (UUID)<br/>• `title` (texto)<br/>• `instructions` (texto) |
| [`PUT /api/prompts/{prompt_id}`](../../../apps/api/app/routes/chats.py#L368) | Reemplaza el título y las instrucciones de un prompt. | **Ruta**<br/>• `prompt_id` (UUID)<br/><br/>**JSON · `PromptInput`**<br/>• `title` (texto)<br/>• `instructions` (texto) | **`200` · JSON**<br/>• `id` (UUID)<br/>• `title` (texto)<br/>• `instructions` (texto) |
| [`DELETE /api/prompts/{prompt_id}`](../../../apps/api/app/routes/chats.py#L376) | Elimina un prompt guardado. | **Ruta**<br/>• `prompt_id` (UUID) | **`204`** · Sin cuerpo. |

- **Historial.** `Workspace` aplica al historial las etiquetas devueltas por `routes/chats`. Al vaciar una conversación, conserva el chat y recarga su versión de contexto. Al eliminar el chat activo, lo retira del historial y selecciona otro si existe. El borrado de un turno individual pasa por `routes/turns` y React retira ese turno de la conversación. [Acciones de historial](../../../apps/web/src/components/Workspace.jsx#L313) · [Detalle de las rutas](04-code-flows.md#gestionar-el-historial-y-los-prompts)
- **Fuentes de subtítulos.** Al eliminar un chat, vaciar su conversación o borrar un turno, FastAPI revisa las fuentes afectadas dentro de la misma transacción. Borra cada versión que ya carece de referencias en `chats.source_id` y `turns.source_id`. Al vaciar una conversación, el chat sigue referenciando su pista activa. [Limpieza de fuentes](../../../apps/api/app/sources.py#L11)
- **Prompts guardados.** `PromptsDialog` edita el catálogo de la cuenta y permite seleccionar un prompt para el próximo turno. `Workspace` llama a `/api/prompts` para crear la plantilla y a `/api/prompts/{id}` para editarla o eliminarla. Luego actualiza el catálogo que usa `ChatPanel`. [Diálogo de prompts](../../../apps/web/src/components/PromptsDialog.jsx#L5) · [Rutas de prompts](../../../apps/api/app/routes/chats.py#L340)

#### 11. Exportar el chat a Markdown

La exportación usa el chat activo y los turnos que `Workspace` ya tiene cargados. El diálogo genera el Markdown en el navegador, con las preguntas, las respuestas, las citas enlazadas al tiempo de YouTube, las fuentes web y los avisos de evidencia parcial o insuficiente. [Apertura del diálogo](../../../apps/web/src/components/Workspace.jsx#L497) · [Diálogo de exportación](../../../apps/web/src/components/ChatExportDialog.jsx#L6) · [Formato Markdown](../../../apps/web/src/lib/chatMarkdown.js#L18)

```mermaid
sequenceDiagram
    actor User as Usuario
    participant Panel as ChatPanel
    participant Work as Workspace
    participant Dialog as ChatExportDialog
    participant Browser as APIs del navegador

    Note over Work: Chat activo y turnos cargados
    User->>Panel: Elige «Exportar a Markdown» en «Opciones del chat»
    Panel->>Work: Solicita abrir el diálogo
    Work->>Dialog: Pasa el chat activo y los turnos
    Dialog->>Dialog: Genera el texto con formatChatMarkdown
    Dialog-->>User: Muestra la vista previa
    alt Pulsa «Copiar»
        User->>Dialog: Copiar
        Dialog->>Browser: Escribe el Markdown en el portapapeles
        Browser-->>Dialog: Confirma la copia o devuelve un error
        Dialog-->>User: Muestra el resultado
    else Pulsa «Descargar Markdown»
        User->>Dialog: Descargar Markdown
        Dialog->>Browser: Crea una URL para el Blob y activa el enlace de descarga
        Browser-->>User: Inicia la descarga del archivo .md
    end
```

| Endpoint | Qué hace | Entrada | Salida |
| --- | --- | --- | --- |
| [`GET /api/chats/{chat_id}/turns`](../../../apps/api/app/routes/turns.py#L150) | Carga los turnos al abrir o recargar el chat. El diálogo reutiliza esos datos. | **Ruta**<br/>• `chat_id` (UUID)<br/><br/>**Consulta opcional**<br/>• `limit` y `offset` (paginación) | **`200` · Página JSON**<br/>• `items` (turnos con preguntas, respuestas, citas y fuentes web)<br/>• `next_offset` (entero o nulo) |

Abrir la vista previa, copiar el texto y descargar el archivo son operaciones locales del navegador. La consulta de turnos forma parte de la [carga del chat activo](#6-abrir-el-espacio-de-trabajo-o-cambiar-de-chat).

[Índice de arquitectura](../overview.md) · [Nivel 2 · Contenedores](02-containers.md) · [Nivel 4 · Flujos de código](04-code-flows.md)
