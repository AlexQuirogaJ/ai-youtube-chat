# YT Chat

**YT Chat usa los subtítulos de un tramo de YouTube como contexto para la conversación.** Desde la línea de tiempo puedes acotar el fragmento que quieres consultar y pedir un resumen, localizar una mención concreta o extraer vocabulario. Las respuestas sobre el vídeo citan los subtítulos y enlazan al instante correspondiente en el reproductor.

## Interfaz

### Escritorio

La barra lateral izquierda da acceso al **historial**. El **vídeo** ocupa el centro, con la línea de tiempo debajo del reproductor, y el **chat** se muestra a la derecha. Un separador ajustable permite cambiar el ancho del chat.

### Móvil

El selector inferior **Vídeo / Chat** alterna entre la conversación y el reproductor con los controles del tramo. El botón **Abrir historial**, junto al selector, despliega el panel lateral para recuperar otro chat.

### Funciones

- **Control del vídeo y del tramo.** La línea de tiempo permite mover el marcador de reproducción y ajustar los límites del tramo. Puedes arrastrar los marcadores o usar los botones de ajuste.
- **Filtro inteligente.** Recupera los subtítulos más relevantes para cada pregunta dentro del tramo elegido. El chat muestra la consulta utilizada y permite desplegar esos subtítulos.
- **Búsqueda web.** Añade un complemento externo con sus propias fuentes.
- **Historial y etiquetas.** Inicia sesión con Google para recuperar tus conversaciones y filtrarlas por etiquetas.
- **Eliminar cuenta.** El menú de perfil permite borrar la cuenta de YT Chat y los datos asociados.
- **Prompts reutilizables.** Guarda instrucciones para tareas recurrentes o asigna un rol al chat, como tutor de idiomas para explicar vocabulario en contexto o profesor para aclarar un concepto con ejemplos.
- **Exportación a Markdown.** Copia o descarga una conversación para guardarla en tus notas.

## Tecnologías y arquitectura

| Componente | Función |
| --- | --- |
| **React y Vite** | Interfaz web y compilación del frontend. |
| **`react-markdown`, remark y KaTeX** | Formato Markdown y renderizado de fórmulas LaTeX en las respuestas del chat. |
| **Python, FastAPI, Pydantic y Uvicorn** | Implementación de la API, validación de datos y configuración, y servidor ASGI. |
| **Google Identity Services** | Inicio de sesión con una cuenta de Google. |
| **YouTube IFrame Player API** | Reproducción integrada y control de la posición del vídeo desde YT Chat. |
| **`yt-dlp`** | Extracción de metadatos y subtítulos de YouTube. |
| **OpenRouter** | Reformulación de consultas del Filtro inteligente, generación de respuestas y búsqueda web opcional. |
| **Gemini y LanceDB** | Embeddings y búsqueda híbrida de subtítulos para el Filtro inteligente. |
| **HTTPX** | Cliente HTTP asíncrono para OpenRouter, Gemini y la descarga de subtítulos. |
| **PostgreSQL, SQLAlchemy, psycopg y Alembic** | Almacenamiento de chats, etiquetas y prompts, acceso a la base de datos y migraciones. |
| **Docker Compose y Caddy** | Ejecución de los servicios, entrega del frontend y reenvío de las peticiones a la API. |

```mermaid
flowchart LR
    User["Persona usuaria"]
    App["YT Chat"]
    Google["Google Identity Services"]
    YouTube["YouTube"]
    Router["OpenRouter"]
    Gemini["Gemini"]

    User -->|"Abre vídeos, ajusta el tramo y pregunta"| App
    App -->|"Inicio de sesión"| Google
    App -->|"Reproduce vídeos y obtiene subtítulos"| YouTube
    App -->|"Envía contexto y solicita respuestas"| Router
    App -->|"Solicita embeddings para el Filtro inteligente"| Gemini
```

### Qué aporta YT Chat

Herramientas como **NotebookLM** están orientadas a reunir y consultar varias fuentes en un cuaderno. Al añadir un enlace de YouTube, NotebookLM importa la transcripción como fuente. Su flujo de trabajo permite elegir qué fuentes consultar y acotar la búsqueda al formular la pregunta.

En YT Chat, **eliges el contexto de la pregunta desde el propio reproductor**. Si una explicación te genera una duda mientras ves el vídeo, marcas el inicio y el final del fragmento en la línea de tiempo y preguntas «¿por qué llega a esta conclusión?». Los subtítulos del tramo delimitan el contexto de la pregunta y las citas que puede incluir la respuesta sobre el vídeo.

La filosofía del proyecto es **usar el modelo para aprender y analizar información manteniendo el control sobre qué se analiza y cómo se puede comprobar la respuesta**. Puedes seguir las citas para escuchar de nuevo lo que se dijo y retomar la conversación desde el historial. Los prompts guardados te permiten definir y reutilizar tus propias instrucciones, como pedir que el chat actúe como tutor de idiomas y explique el vocabulario en contexto, o que identifique los argumentos y ejemplos de una exposición.

### Limitaciones

La extracción depende de que el vídeo tenga una pista de subtítulos accesible. En el modo directo, la duración del tramo que puedes consultar depende de la densidad de los subtítulos, del historial y del límite de entrada configurado. Si la petición supera ese límite, puedes acortar el tramo o activar el **Filtro inteligente** para recuperar los fragmentos que mejor respondan a la pregunta. Para resumir un tramo completo, el modo directo incluye todos sus subtítulos elegibles si caben en el contexto.

## Cómo está implementado

### Contenedores y conexiones

YT Chat tiene tres unidades principales. **React** se ejecuta en el navegador, **FastAPI** procesa las peticiones y **PostgreSQL** conserva el estado. El diagrama muestra las conexiones lógicas. El recorrido HTTP pasa por Vite en desarrollo o por Caddy con Docker Compose.

```mermaid
flowchart TB
    User["Persona usuaria"]
    subgraph System["YT Chat"]
        Web["React · navegador<br/>Vídeo, chat e historial"]
        API["FastAPI · servidor<br/>Sesiones, subtítulos y generación"]
        DB[("PostgreSQL<br/>Datos persistentes")]
        Web -->|"/api · mismo origen"| API
        API -->|"SQL"| DB
    end
    BrowserServices["Google Identity · inicio de sesión<br/>YouTube · reproducción"]
    ApiServices["Google · certificados públicos<br/>YouTube · metadatos y subtítulos<br/>OpenRouter · consultas, respuestas y búsqueda web<br/>Gemini · embeddings"]
    User --> Web
    Web -->|"HTTPS"| BrowserServices
    API -->|"HTTPS"| ApiServices
```

| Contenedor | Responsabilidad |
| --- | --- |
| **Aplicación web · React** | Integra el reproductor de YouTube y el acceso con Google. Mantiene el estado de la interfaz y llama a `/api` para cargar el historial, guardar el tramo y enviar preguntas. |
| **API · FastAPI** | Comprueba la sesión y la propiedad del chat. Obtiene los subtítulos con ayuda de `yt-dlp`, coordina las llamadas a OpenRouter y usa Gemini para los embeddings del Filtro inteligente. LanceDB se ejecuta dentro del proceso de FastAPI y sus índices se guardan en memoria. |
| **Base de datos · PostgreSQL** | Guarda cuentas y sesiones, chats y turnos, etiquetas y prompts, transcripciones versionadas, operaciones para reconocer reintentos y cuotas. Un chat y sus turnos pueden apuntar a versiones distintas de la transcripción. |

#### Cómo se sirve la aplicación

Con Docker Compose, Vite compila React en `dist/` durante la construcción de la imagen. Docker copia los archivos a `/srv/site/`. Caddy los sirve al navegador y reenvía las peticiones a `/api` a FastAPI por la red de Compose. Así, la aplicación y la API comparten origen.

```mermaid
flowchart LR
    Browser["Navegador"] -->|"HTTP(S)"| Caddy["Caddy"]
    Caddy -->|"Páginas y /assets/*"| Static["Archivos de React<br/>/srv/site/"]
    Caddy -->|"/api y /api/*"| FastAPI["FastAPI<br/>api:8000"]
    FastAPI -->|"SQL"| Postgres[("PostgreSQL")]
```

| Entorno | Recorrido de `/api` | Base de datos |
| --- | --- | --- |
| Desarrollo con Vite | Vite en `:5173` → FastAPI en `127.0.0.1:8001`. | PostgreSQL en Docker, accesible desde el equipo. |
| Compose local | `localhost:5173` → Caddy → `api:8000`. | PostgreSQL en el mismo Compose, en `db:5432`. |
| AWS | Cloudflare → Caddy en EC2 → `api:8000`. | Amazon RDS en la red privada. |

### Componentes de React, FastAPI y PostgreSQL

| Área | Componentes y responsabilidades |
| --- | --- |
| **Acceso y espacio de trabajo** | `App` comprueba la sesión y muestra `GoogleLogin` o `Workspace`. `Workspace` coordina el chat activo, el historial y los cambios de tramo. `lib/api.js` concentra las peticiones HTTP y la recuperación de turnos. |
| **Chat, vídeo e historial** | `ChatPanel` recibe preguntas y muestra respuestas y citas. `Sidebar` muestra el historial. `VideoPanel` reúne los controles del tramo y usa `YouTubePlayer` para reproducir el vídeo o saltar a una cita. |
| **Rutas de FastAPI** | `main` configura el middleware y registra las rutas. `routes/auth` gestiona cuentas y sesiones. `routes/chats` gestiona chats, rangos, pistas, etiquetas y prompts, y se apoya en `extraction` y `transcripts` para obtener los subtítulos. `routes/turns` admite las preguntas, reserva cuota y guarda sus resultados. |
| **Generación y recuperación** | `generation` construye los mensajes, llama a OpenRouter y valida las citas. `rag` solicita embeddings a Gemini, mantiene los índices de LanceDB y devuelve los subtítulos candidatos del tramo. |
| **Persistencia** | `db` abre las sesiones SQL y `models` define las entidades. En PostgreSQL, `chats.source_id` apunta a la transcripción activa y `turns.source_id` conserva la que se usó al responder. Así, las citas anteriores siguen apuntando a sus subtítulos al cambiar de pista. |

El esquema reúne las relaciones que explican esa separación. Cada chat pertenece a una cuenta y tiene una fuente activa. Sus turnos pueden conservar otras versiones de los subtítulos. `chat_tags` vincula chats y etiquetas de la misma cuenta.

```mermaid
erDiagram
    accounts ||..o{ sessions : mantiene
    accounts ||..o{ saved_prompts : guarda
    accounts ||..o{ chats : posee
    accounts ||..o{ tags : define
    sources ||..o{ chats : "fuente activa"
    sources ||..o{ turns : "fuente utilizada"
    chats ||..o{ turns : contiene
    chats ||--o{ chat_tags : "recibe etiquetas"
    tags ||--o{ chat_tags : "se asigna"
```

#### Tablas y propiedades de PostgreSQL

**PK** indica la clave primaria de la tabla. Los campos marcados como opcionales admiten `NULL`.

| Tabla | Para qué sirve | Propiedades |
| --- | --- | --- |
| `accounts` | Vincula la cuenta de YT Chat con la identidad de Google. | `id` (PK), `google_sub` (identificador único de Google) y `display_name` (opcional). |
| `login_attempts` | Guarda el intento de acceso hasta que FastAPI valida el nonce del ID token y la cookie del intento. | `token_hash` (PK, hash de la cookie), `nonce` y `expires_at` (caducidad). |
| `sessions` | Identifica la cuenta de cada sesión y permite comprobar su vigencia. | `token_hash` (PK, hash de la cookie de sesión), `account_id` (referencia a `accounts`) y `expires_at`. |
| `sources` | Conserva las transcripciones por versión para que varios chats y turnos puedan compartirlas. | **Identidad** — `id` (PK) y par único `video_id` + `version`.<br/>**Pista** — `language`, `kind` (manual o automática) y `segments` (subtítulos con tiempos en JSON).<br/>**Vídeo** — `title`, `duration` (segundos) y los campos opcionales `video_description`, `published_on`, `channel_name` y `channel_description`. |
| `chats` | Guarda el chat de una cuenta, su transcripción activa y el tramo seleccionado. | `id` (PK), `account_id` y `source_id` (referencias a la cuenta y la fuente activa), `range_start` y `range_end` (segundos), `context_version`, `created_at` y `updated_at`. |
| `turns` | Conserva la pregunta, el contexto y el resultado de cada turno. Puede haber un solo turno pendiente por chat. | **Identidad y contexto** — `id` (PK), `chat_id`, `operation_id`, `source_id`, `context_version`, `range_start` y `range_end`.<br/>**Entrada** — `question` y `prompt_snapshot` (opcionales).<br/>**Resultado** — `answer`, `web_answer`, `rag_search` y `error` (opcionales), `citations`, `web_sources` e `insufficient_evidence`.<br/>**Seguimiento** — `status` (`pending`, `completed` o `failed`), `created_at` y `expires_at` (plazo del turno pendiente). |
| `tags` | Guarda las etiquetas de cada cuenta y evita duplicados por nombre normalizado. | `id` (PK), `account_id`, `name` (nombre visible) y `name_key` (nombre normalizado, único dentro de la cuenta). |
| `chat_tags` | Asocia chats y etiquetas y comprueba que pertenezcan a la misma cuenta. | PK compuesta por `account_id`, `chat_id` y `tag_id`. Dos claves foráneas compuestas incluyen `account_id` al referenciar el chat y la etiqueta. |
| `saved_prompts` | Guarda las instrucciones que una cuenta puede reutilizar en sus preguntas. | `id` (PK), `account_id`, `title` e `instructions`. |
| `operations` | Identifica los envíos para recuperar un turno en un reintento y detectar si cambió el contenido de la petición. | PK compuesta por `account_id` e `id` (identificador del envío). Guarda `chat_id` y `fingerprint` (hash SHA-256 de la petición). |
| `daily_quotas` | Cuenta las generaciones admitidas cada día por cuenta y para toda la aplicación. | PK compuesta por `day` (fecha UTC) y `scope` (ID de cuenta o `global`). `used` es un contador no negativo. |
| `extraction_leases` | Limita las extracciones de subtítulos simultáneas mediante plazas temporales. | `slot` (PK, número de plaza), `token` (UUID de la reserva) y `expires_at` (momento a partir del que puede reutilizarse la plaza). |

### Inicio de sesión con Google y autenticación de las peticiones

Google acredita la identidad mediante un **ID token**, la credencial firmada que su SDK devuelve a React en el campo `credential`. FastAPI verifica ese token al iniciar sesión y emite su propio token de sesión. El navegador conserva este último en la cookie `ytchat_session` y lo envía en las peticiones posteriores a la API.

Al abrir la aplicación, `App` consulta si esa cookie corresponde a una sesión vigente. El resultado determina si React abre el espacio de trabajo, muestra el acceso con Google u ofrece reintentar la conexión.

```mermaid
flowchart LR
    App["React · App<br/>Comprueba la sesión"]
    Me["FastAPI · GET /api/auth/me<br/>require_account resuelve la cuenta"]
    DB[("PostgreSQL<br/>sessions · accounts")]
    Result{"React · App<br/>Resultado de la consulta"}
    Work["Workspace"]
    Login["GoogleLogin"]
    Retry["Mensaje de error<br/>Reintentar conexión"]

    App -->|"Cookie si existe"| Me
    Me -->|"Busca por SHA-256<br/>y comprueba la caducidad"| DB
    Me -.-> Result
    Result -->|"200 · Perfil"| Work
    Result -->|"401 · Sin sesión válida"| Login
    Result -->|"Fallo de red u otro error"| Retry
```

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as Navegador y React
    participant G as Google Identity Services
    participant A as FastAPI
    participant D as PostgreSQL
    U->>W: Abre YT Chat
    W->>A: GET /api/auth/me con ytchat_session si existe
    A->>D: Si llega la cookie, busca una sesión vigente por su hash
    alt Sesión vigente
        A-->>W: 200 con el perfil
        W-->>U: Muestra el espacio de trabajo
    else 401 · Sin sesión válida
        A-->>W: 401 · session_required
        W->>G: Carga el SDK de Google
        W->>A: POST /api/auth/google/challenge
        A->>D: Guarda hash, nonce y caducidad en login_attempts
        A-->>W: 200 con client_id, nonce y cookie ytchat_google_attempt
        W-->>U: Muestra el botón de Google
        U->>W: Pulsa «Continuar con Google»
        W->>G: Abre el popup con client_id y nonce
        opt Google pide seleccionar o confirmar la cuenta
            U->>G: Selecciona o confirma su cuenta
        end
        G-->>W: Entrega el ID token en credential
        W->>A: POST /api/auth/google con credential y cookie del intento
        A->>G: Obtiene los certificados públicos para verificar la firma
        A->>A: Verifica el ID token
        A->>D: Consume el intento, vincula la cuenta y guarda la sesión
        A-->>W: 200 con el perfil, crea ytchat_session y borra la cookie del intento
        W-->>U: Muestra el espacio de trabajo
    else Fallo de red u otro error al comprobar la sesión
        W-->>U: Muestra «Reintentar conexión»
    end
```

| Endpoint | Qué recibe y qué hace |
| --- | --- |
| `POST /api/auth/google/challenge` | Prepara el acceso sin cuerpo de petición. Devuelve `client_id`, `nonce` y la cookie `HttpOnly` `ytchat_google_attempt`, válida durante cinco minutos. |
| `POST /api/auth/google` | Recibe `{"credential":"<ID token>"}` y la cookie del intento. Verifica el token y consume el intento si su hash y `nonce` coinciden y sigue vigente. Devuelve el perfil, establece `ytchat_session` como `HttpOnly` y borra la cookie del intento. |
| `GET /api/auth/me` | Recibe `ytchat_session` en la cabecera `Cookie` si el navegador la conserva. Devuelve `200` con el perfil cuando la sesión está vigente o `401 session_required` en caso contrario. |

**Qué se verifica en el ID token.** Los tres segmentos del JWT van separados por puntos y contienen la cabecera, el payload y la firma. Para verificar una firma `RS256`, `google-auth` selecciona la clave pública de Google indicada por el `kid` de la cabecera. Calcula SHA-256 sobre `cabecera_base64url.payload_base64url`, usando los dos segmentos tal como llegaron y el punto entre ellos, y verifica la firma RSA del tercer segmento. También comprueba el emisor, la audiencia (`client_id`) y la caducidad. FastAPI valida el `nonce` del payload al consumir el intento. El hash de la cabecera y el payload se usa durante la verificación de la firma. Los hashes que se guardan en PostgreSQL corresponden a los valores aleatorios de las cookies.

| Tabla | Qué guarda |
| --- | --- |
| `login_attempts` | `token_hash` (SHA-256 del valor de `ytchat_google_attempt`, clave primaria), `nonce` y `expires_at`. FastAPI elimina la fila al consumir el intento. |
| `accounts` | `id` (UUID interno), `google_sub` (el `sub` del ID token, único) y `display_name`. FastAPI vincula la cuenta de Google por `google_sub`. |
| `sessions` | `token_hash` (SHA-256 del valor de `ytchat_session`, clave primaria), `account_id` (referencia a `accounts.id`) y `expires_at` (siete días desde el inicio de sesión). |

### Caducidad y cierre de sesión

FastAPI emite `ytchat_session` como cookie de sesión del navegador. La vigencia que aplica el servidor está en `sessions.expires_at`, siete días desde el inicio de sesión. Aunque el navegador siga enviando la cookie pasada esa fecha, FastAPI rechaza la sesión al consultar una ruta protegida. Si el navegador ya descartó la cookie o el hash del token dejó de existir en `sessions`, la API devuelve el mismo `401 session_required`. React vuelve a mostrar el acceso con Google al recibir ese código.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as Navegador y React
    participant A as FastAPI
    participant D as PostgreSQL
    alt React carga el historial
        U->>W: Abre el espacio de trabajo
        W->>A: GET /api/chats con ytchat_session si existe
        opt Llega la cookie
            A->>D: Busca su SHA-256 y comprueba expires_at
        end
        alt Sesión vigente
            A-->>W: 200 con los chats de la cuenta
        else Cookie ausente o sesión caducada o revocada
            A-->>W: 401 · session_required
            W-->>U: Muestra el acceso con Google
        end
    else El usuario pulsa «Cerrar sesión»
        U->>W: Pulsa «Cerrar sesión»
        W->>A: POST /api/auth/logout con ytchat_session si existe
        opt Llega la cookie
            A->>D: Borra la sesión por token_hash
        end
        A-->>W: 204 · Set-Cookie con Max-Age=0
        W-->>U: Muestra el acceso con Google
    end
```

| Endpoint | Estado HTTP | Cuándo se devuelve |
| --- | --- | --- |
| `GET /api/auth/me` o `GET /api/chats` | `200 OK` | La sesión está vigente. Devuelve el perfil o los chats de la cuenta, según la ruta. |
| `GET /api/auth/me` o `GET /api/chats` | `401 Unauthorized` | `session_required` si falta la cookie, el token no corresponde a una sesión registrada o la sesión caducó. |
| `POST /api/auth/logout` | `204 No Content` | La API elimina la sesión si encuentra su hash y envía `Set-Cookie` para borrar `ytchat_session`. Devuelve `204` también si la cookie ya faltaba o la sesión había caducado. |
| `POST /api/auth/logout` | `403 Forbidden` | `invalid_origin` si la cabecera `Origin` no coincide con el origen configurado. El middleware rechaza la petición antes de ejecutar el cierre de sesión. |

### Eliminación de cuenta y limpieza de subtítulos

Al confirmar **Eliminar cuenta**, React envía `DELETE /api/auth/me` con la cookie de sesión. FastAPI exige una sesión vigente y un origen válido. En una transacción, bloquea las operaciones que modifican las referencias de subtítulos y recoge las fuentes de los chats y turnos de la cuenta. Al borrar la cuenta, PostgreSQL elimina en cascada las sesiones, los chats, los turnos, las etiquetas, los prompts y las operaciones. FastAPI elimina la cuota individual y las fuentes afectadas que han perdido su última referencia.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as React
    participant A as FastAPI
    participant D as PostgreSQL
    U->>W: Confirma «Eliminar cuenta»
    W->>A: DELETE /api/auth/me
    A->>D: Comprueba la sesión y recopila las fuentes referenciadas
    A->>D: Borra la cuenta, sus datos asociados y su cuota individual
    A->>D: Borra las fuentes sin referencias y confirma la transacción
    A-->>W: 204 y Set-Cookie para borrar ytchat_session
    W-->>U: Vuelve al acceso con Google
```

Los chats y turnos pueden compartir una versión de subtítulos. La limpieza conserva una fuente mientras exista alguna referencia en `chats.source_id` o `turns.source_id`. La misma comprobación se aplica al eliminar un chat, vaciar su conversación o borrar un turno. La cuenta de Google y los contadores globales siguen activos.

### Apertura del espacio de trabajo y cambio de chat

`Workspace` carga en paralelo el historial y los prompts guardados. Si hay chats, activa el primero de la lista, ordenada por actividad reciente. Al abrir ese chat o elegir otro desde `Sidebar`, carga los turnos para mostrar la conversación y lee la transcripción guardada para calcular cuántas palabras quedan dentro del tramo. `VideoPanel` pasa a `YouTubePlayer` el ID del vídeo para cargar el reproductor de YouTube.

```mermaid
flowchart LR
    Work["React · Workspace"]
    Chats["FastAPI · routes/chats<br/>GET /api/chats y /api/prompts<br/>GET /api/chats/{chat_id}/transcript"]
    Turns["FastAPI · routes/turns<br/>GET /api/chats/{chat_id}/turns"]
    DB[("PostgreSQL")]
    Chat["React · ChatPanel"]
    Video["React · VideoPanel"]
    Player["React · YouTubePlayer"]

    Work -->|"Pide historial, prompts<br/>y transcripción activa"| Chats
    Work -->|"Pide los turnos del chat activo"| Turns
    Chats -->|"Chats, prompts y fuente"| DB
    Turns -->|"Turnos guardados"| DB
    Chats -.-> Work
    Turns -.-> Work
    Work -->|"Conversación"| Chat
    Work -->|"Vídeo y tramo"| Video
    Video -->|"ID de YouTube"| Player
```

### Creación del chat y selección del tramo

Al recibir un enlace, FastAPI valida el identificador del vídeo, consulta los metadatos y las pistas disponibles con `yt-dlp` y descarga una pista. La API normaliza los subtítulos en segmentos numerados, cada uno con texto y marcas de inicio y fin. PostgreSQL reutiliza la fuente si ya existe para ese vídeo y esa versión de los subtítulos. El chat empieza con un rango que abarca el vídeo completo.

```mermaid
flowchart LR
    Video["React · VideoPanel"]
    Work["React · Workspace"]
    Create["FastAPI · routes/chats<br/>POST /api/chats"]
    Extract["FastAPI · extraction y transcripts"]
    YouTube["YouTube"]
    DB[("PostgreSQL")]

    Video -->|"Enlace de vídeo"| Work
    Work -->|"Solicita el alta"| Create
    Create -->|"Solicita la extracción"| Extract
    Extract -->|"Reserva un cupo temporal"| DB
    Extract -->|"Metadatos y subtítulos"| YouTube
    Extract -.->|"Pista normalizada"| Create
    Create -->|"Guarda la fuente y el chat"| DB
    Create -.->|"201 · Chat y pistas"| Work
```

React mantiene un borrador mientras mueves los marcadores y lo envía a la API tras una pausa. Cuando cambia el rango o la fuente activa, FastAPI incrementa `context_version`. Ese valor delimita qué turnos anteriores se usan en la siguiente consulta. Los turnos guardados conservan el rango y la fuente con los que se generaron, así que sus citas siguen disponibles al cambiar de pista.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant Y as YouTube
    participant D as PostgreSQL
    W->>A: POST /api/chats con el enlace
    A->>Y: Consulta los metadatos y descarga una pista
    Y-->>A: Devuelve los metadatos y los subtítulos
    A->>D: Guarda o reutiliza la fuente y crea el chat
    A-->>W: Devuelve el chat con el rango completo
    W->>A: PATCH /api/chats/{id}/range con el tramo elegido
    A->>D: Guarda el tramo y actualiza la versión del contexto
    A-->>W: Devuelve el rango y la versión vigentes
```

| Endpoint | Entrada | Respuesta |
| --- | --- | --- |
| `POST /api/chats` | JSON con `url`, el enlace de YouTube. | `201` con el chat creado, el rango inicial que abarca todo el vídeo y las pistas de subtítulos disponibles. |
| `PATCH /api/chats/{chat_id}/range` | ID del chat y JSON con `start` y `end` en segundos. El inicio debe ser mayor o igual a cero y el fin debe quedar después del inicio y dentro del vídeo. | `200` con el chat y el rango guardado. `context_version` aumenta si el rango cambia. |

### Pistas de subtítulos y transcripción

El **catálogo de pistas** indica qué subtítulos ofrece YouTube. Cada pista incluye `language`, `kind` (`manual` o `automatic`), `locale` y `name`. Al crear el chat, React recibe el catálogo en `subtitle_tracks`. Si el catálogo falta al abrir un chat guardado, el selector lo pide con `GET /api/chats/{chat_id}/subtitles?include_video_metadata=true`. El catálogo se consulta en YouTube. PostgreSQL guarda la transcripción de cada pista que YT Chat ha descargado en la columna JSON `sources.segments`, con un `id`, `start`, `end` y `text` por segmento.

La referencia `chats.source_id` apunta a la fila de `sources` que contiene la transcripción activa. Cada fuente se identifica por su `id` y se reutiliza si ya existe para el mismo par `(video_id, version)`. Al cambiar de pista, FastAPI descarga y normaliza la seleccionada. Si cambia la fuente, actualiza `chats.source_id`, incrementa `context_version` y ajusta el tramo a la duración del vídeo cuando corresponde. Los turnos anteriores mantienen su propio `turns.source_id` y el tramo original.

En React, `SubtitlePicker` compone el `value` de cada opción como `${track.kind}:${track.language}`. Por ejemplo, `automatic:es` identifica la pista automática en español. Al cambiar la selección, el componente busca en el catálogo el objeto que coincide con ese valor. `Workspace` toma `language` y `kind` del objeto y los envía como dos campos del JSON, por ejemplo `{"language":"es","kind":"automatic"}`. Tras recibir el chat actualizado, React vuelve a pedir la transcripción cuando cambia la fuente activa.

```mermaid
sequenceDiagram
    actor U as Usuario
    participant W as React
    participant A as FastAPI
    participant Y as YouTube
    participant D as PostgreSQL
    U->>W: Selecciona otra pista
    W->>W: Busca el objeto de pista por el valor de la opción
    W->>A: PATCH /api/chats/{chat_id}/subtitles con language y kind
    A->>Y: Descarga la pista elegida
    Y-->>A: Devuelve los subtítulos
    A->>D: Guarda o reutiliza la fuente y actualiza el chat
    A-->>W: Devuelve la pista y la versión activas
    W->>A: GET /api/chats/{chat_id}/transcript
    A->>D: Lee sources.segments a partir de chats.source_id
    A-->>W: Devuelve los segmentos del vídeo completo
```

| Endpoint | Entrada | Respuesta |
| --- | --- | --- |
| `GET /api/chats/{chat_id}/subtitles` | ID del chat y, opcionalmente, `include_video_metadata=true`. | `200` con la **lista de pistas**. Con el parámetro activado, devuelve un objeto con `tracks` y los metadatos del vídeo. |
| `PATCH /api/chats/{chat_id}/subtitles` | ID del chat y JSON con `language` y `kind`. | `200` con el chat actualizado. Incluye `language`, `subtitle_kind`, `source_version`, `range` y `context_version`. |
| `GET /api/chats/{chat_id}/transcript` | ID del chat y, opcionalmente, `download=true`. | `200` con la **transcripción de la pista activa para todo el vídeo** en `segments`. Con `download=true`, devuelve un archivo de texto con marcas de tiempo. |
| `POST /api/chats/{chat_id}/subtitles/refresh` | ID del chat, sin cuerpo. | Vuelve a descargar la pista activa y devuelve `200` con el chat. Si la transcripción cambió, el chat pasa a usar la nueva versión. |

### Prompts guardados y etiquetas de los chats

En **Mis prompts** puedes guardar un título y unas instrucciones para reutilizarlas en cualquier chat de tu cuenta. FastAPI guarda ambos campos en `saved_prompts`, junto con el `id` del prompt y el `account_id`. Al abrir el espacio de trabajo, React carga el catálogo para que puedas editar los prompts o seleccionarlos al preparar una pregunta.

Las **etiquetas** se asignan a cada chat de vídeo y sirven para filtrar el historial. El formulario acepta una etiqueta por línea y React envía la lista completa. FastAPI reutiliza los nombres de `tags` de esa cuenta sin distinguir mayúsculas de minúsculas y reemplaza las asociaciones del chat en `chat_tags` con una sola transacción.

| Endpoint | Operación |
| --- | --- |
| `GET /api/prompts` | Lista los prompts guardados de la cuenta. |
| `POST /api/prompts` | Crea un prompt con `title` e `instructions` y lo devuelve con su `id`. |
| `PUT /api/prompts/{prompt_id}` | Actualiza el título y las instrucciones del prompt. |
| `DELETE /api/prompts/{prompt_id}` | Elimina el prompt del catálogo. |
| `PUT /api/chats/{chat_id}/tags` | Recibe `tags` como lista de nombres y devuelve el chat con sus etiquetas actualizadas. |

### Generación de la respuesta y validación de las citas

El mapa sigue una pregunta desde `ChatPanel` hasta la API y sitúa los módulos que recuperan evidencia, generan la respuesta y la guardan. La secuencia de esta sección muestra cuándo se confirma el turno pendiente y cuándo salen las peticiones a OpenRouter.

```mermaid
flowchart TB
    subgraph Web["React"]
        Chat["ChatPanel<br/>Pregunta y opciones de fuentes"]
        Client["Workspace y lib/api.js<br/>Envío y actualización del chat"]
        Chat -->|"Envía la pregunta"| Client
        Client -.->|"Muestra la respuesta y las citas"| Chat
    end
    subgraph API["FastAPI"]
        Turns["routes/turns<br/>Admite y coordina el turno"]
        Generation["generation<br/>Reformula, genera y valida citas"]
        Rag["rag<br/>Recupera subtítulos con LanceDB"]
        Turns -->|"Generación y reformulación"| Generation
        Turns -->|"Con Filtro inteligente"| Rag
    end
    DB[("PostgreSQL")]
    Router["OpenRouter"]
    Gemini["Gemini"]
    Client -->|"POST /api/chats/{chat_id}/turns"| Turns
    Turns -.->|"Turno guardado"| Client
    Turns -->|"Contexto, cuota y resultado"| DB
    Generation -->|"Respuesta y búsqueda web opcional"| Router
    Rag -->|"Embeddings"| Gemini
```

Puedes escribir una pregunta, seleccionar un prompt desde **Mis prompts** o combinar ambos. Con un prompt seleccionado, el cuadro de texto permite añadir una indicación para ese turno. Al preparar un nuevo envío, React genera un UUID con `crypto.randomUUID()` y lo envía como `operation_id`, junto con `context_version` y, según corresponda, `prompt_id` y `question`. FastAPI comprueba que el chat y el prompt pertenecen a la cuenta y que el contexto sigue vigente. El turno conserva una copia del título, las instrucciones y el texto adicional en `prompt_snapshot`, de modo que una edición posterior del prompt no cambia lo que quedó registrado.

Para construir la petición al modelo, FastAPI prepara dos mensajes en `build_messages`.

- **`system`** contiene la fecha de la conversación y las reglas de la aplicación. Para la rama de vídeo, pide que las afirmaciones sobre el tramo se apoyen en los subtítulos, que las citas aparezcan junto a cada afirmación con IDs como `[34, 46]` y que se indique si falta evidencia. También define cómo escribir la respuesta en Markdown y formatear las fórmulas en LaTeX.
- **`user`** contiene un objeto JSON serializado con `question`, `saved_instructions`, `video_metadata` e `history`. En la rama de vídeo añade `evidence`, una lista con el `id` y el `text` de los subtítulos enviados. En modo directo incluye todos los segmentos completos del tramo. Con el **Filtro inteligente** incluye los que pasan la recuperación y el límite de entrada. El historial recoge los turnos completados de la misma versión de contexto para interpretar preguntas de seguimiento. Se retiran los marcadores de cita de las respuestas previas del historial que recibe el modelo, porque cada turno puede usar subtítulos distintos.

La API comprueba el presupuesto de entrada, reserva cuota y registra el turno como pendiente en una transacción. La recuperación de subtítulos y la generación se ejecutan después de confirmarla. Cuando queda evidencia de vídeo y **Búsqueda web** está activada, FastAPI ejecuta ambas ramas en paralelo. La de vídeo pide el JSON con las citas. La web usa la herramienta de OpenRouter con el motor Parallel y devuelve texto en Markdown con enlaces que se muestran en **Fuentes web**. Cuando hay evidencia, la rama web recibe un extracto breve para orientar la búsqueda.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant D as PostgreSQL
    participant O as OpenRouter
    W->>A: POST /api/chats/{chat_id}/turns con la pregunta o el prompt<br/>Incluye operation_id, context_version y las opciones de fuentes
    A->>D: Carga el chat de la cuenta y su fuente de subtítulos
    A->>A: Comprueba la versión y selecciona los segmentos del tramo
    opt Se seleccionó un prompt guardado
        A->>D: Busca el prompt por ID y cuenta en saved_prompts
        D-->>A: Devuelve el título y las instrucciones
        A->>A: Prepara prompt_snapshot con el título,<br/>las instrucciones y el texto adicional si se escribió
    end
    A->>D: Lee los turnos completados de la misma versión
    A->>A: Construye los mensajes y comprueba el presupuesto de entrada
    A->>D: Reserva cuota y guarda el turno pendiente con prompt_snapshot si existe
    opt Filtro inteligente activo y tramo con subtítulos
        A->>A: Reformula la consulta, recupera los subtítulos y ajusta la entrada
    end
    par Vídeo, si queda evidencia
        A->>O: Envía los mensajes y el esquema JSON de respuesta
        O-->>A: Devuelve la respuesta con IDs de segmentos
    and Web, si está habilitada
        A->>O: Solicita una búsqueda web con Parallel
        O-->>A: Devuelve la respuesta web y sus fuentes
    end
    Note over A: Valida los IDs de las citas contra los segmentos enviados
    A->>D: Guarda el resultado del turno
    A-->>W: Devuelve el resultado y los datos del filtro si están disponibles
```

FastAPI genera el esquema de la rama de vídeo a partir del modelo Pydantic `ModelReply` y lo envía en `response_format`. Esta versión del esquema omite los títulos que añade Pydantic y muestra las restricciones que debe cumplir la salida.

```json
{
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "grounded_reply",
      "strict": true,
      "schema": {
        "type": "object",
        "properties": {
          "answer": { "type": "string", "minLength": 1 },
          "citations": { "type": "array", "items": { "type": "integer" } },
          "insufficient_evidence": { "type": "boolean" }
        },
        "required": ["answer", "citations", "insufficient_evidence"],
        "additionalProperties": false
      }
    }
  }
}
```

El esquema fija la estructura. FastAPI valida el JSON con Pydantic, reconstruye `citations` a partir de los IDs que aparecen en `answer` y comprueba que todos pertenecen a `evidence`. Si la respuesta es inválida, pide al modelo que la corrija una vez. Para cada cita válida guarda el texto y los tiempos del segmento. React muestra los fragmentos como citas desplegables y, al pulsar una marca de tiempo, el reproductor salta al inicio del segmento citado.

| Endpoint | Entrada | Respuesta |
| --- | --- | --- |
| `POST /api/chats/{chat_id}/turns` | `chat_id` (UUID) en la ruta. El cuerpo JSON requiere `operation_id` (UUID) y `context_version` (entero), además de `question` (texto), `prompt_id` (UUID) o ambos. `use_rag` activa el Filtro inteligente y `allow_external_knowledge` activa la Búsqueda web. Ambos son opcionales y valen `false` por defecto. | `201` con el turno nuevo tras la generación. Si la misma operación ya existe, devuelve el turno con `202` mientras siga pendiente o `200` si terminó. |
| `GET /api/chats/{chat_id}/turns` | `chat_id` (UUID) en la ruta. Parámetros de consulta opcionales `limit` y `offset` (enteros, `30` y `0` por defecto). | `200` con un objeto JSON que contiene `items` (lista de turnos) y `next_offset` (entero o `null`). React usa esta ruta para cargar la conversación al abrir un chat guardado. |

El objeto JSON de un turno incluye `id` (UUID del turno), `operation_id` (UUID del envío), `status` (`pending`, `completed` o `failed`), `answer` (texto o `null`) y `citations` (lista de citas). También incluye el prompt registrado, si se usó, y el código de error si la generación falló.

### Recuperación de subtítulos con el Filtro inteligente

El filtro aplica recuperación aumentada por generación (RAG) a la pista activa. Primero, OpenRouter reformula la pregunta como una consulta breve en el idioma de la pista. Recibe la pregunta, las instrucciones del prompt guardado y el historial de la versión de contexto. Si la reformulación falla, excede el presupuesto de entrada o supera cinco segundos, FastAPI usa la pregunta y las instrucciones originales que estén disponibles.

La primera consulta que necesita una versión de subtítulos agrupa la transcripción del vídeo completo en fragmentos de unos 15 segundos y envía sus textos a Gemini para obtener embeddings. FastAPI guarda el índice de LanceDB en una caché en memoria por proceso. Las consultas siguientes reutilizan el índice mientras siga en caché y solicitan a Gemini el embedding de la consulta. LanceDB ordena los fragmentos por similitud vectorial por coseno y por coincidencia léxica con BM25. El filtro fusiona ambas clasificaciones mediante RRF, con un peso del 60 % para la vectorial y del 40 % para la léxica. Por defecto, la búsqueda devuelve hasta 20 fragmentos.

```mermaid
sequenceDiagram
    participant A as FastAPI
    participant O as OpenRouter
    participant G as Gemini
    participant L as LanceDB en memoria
    A->>O: Pide una consulta en el idioma de la pista
    alt Reformulación válida
        O-->>A: Devuelve la consulta
    else Fallo o plazo agotado
        A->>A: Usa la pregunta y las instrucciones originales
    end
    opt La versión de subtítulos aún no está en caché
        A->>G: Solicita embeddings de los fragmentos del vídeo completo
        G-->>A: Devuelve los vectores
        A->>L: Construye el índice de esa versión
    end
    A->>G: Solicita el embedding de la consulta
    G-->>A: Devuelve el vector
    A->>L: Busca por similitud y por texto dentro del tramo
    L-->>A: Devuelve los fragmentos ordenados por relevancia
    A->>A: Recupera los subtítulos originales y aplica el presupuesto
```

La búsqueda prefiltra los fragmentos que caben enteros en el tramo. Si el tramo contiene subtítulos completos pero ningún fragmento completo del índice, FastAPI crea un índice temporal limitado a esos subtítulos. Si quedan subtítulos elegibles en los bordes, los incorpora como candidatos. Después elimina duplicados, ajusta la selección al presupuesto de entrada y devuelve los subtítulos seleccionados en orden cronológico para la generación.

Si la búsqueda termina sin evidencia, el turno guarda un aviso de evidencia insuficiente o sigue solo con la rama web cuando está activada. Si había candidatos pero ninguno cabe, devuelve `rag_context_too_large` como error del turno. Para usar el filtro con subtítulos se requiere `GEMINI_API_KEY` en el backend.

El turno guarda la consulta y los IDs de los subtítulos que pasaron el filtro de contexto. La API los resuelve contra la versión de la transcripción que usó el turno y devuelve `rag_search` con `query` y `segments`. React muestra la consulta debajo de la pregunta y permite desplegar esos segmentos y saltar a sus marcas de tiempo. Las citas de la respuesta sobre el vídeo se validan contra esa selección.

### Recuperación de un turno tras un fallo de conexión

Cuando FastAPI admite la pregunta, crea dos registros en PostgreSQL dentro de la misma transacción. En `operations` registra el envío y en `turns` crea el turno pendiente. Al terminar la generación, actualiza ese mismo turno con la respuesta o el error.

| Tabla | Campos | Contenido |
| --- | --- | --- |
| `operations` | `account_id`, `id`, `chat_id` | UUID de la cuenta, del envío y del chat. `id` es el `operation_id` que envía React y, junto con `account_id`, forma la clave primaria. |
| `operations` | `fingerprint` | Huella SHA-256 de la petición validada y serializada como JSON. Para calcularla se omiten `use_rag` y `allow_external_knowledge` cuando valen `false`. Permite comprobar que un reintento con el mismo UUID corresponde al mismo envío y mantiene compatibles los envíos anteriores. |
| `turns` | `id`, `chat_id`, `operation_id`, `source_id` | UUID del turno, del chat, del envío y de la fuente de subtítulos utilizada. |
| `turns` | `context_version`, `range_start`, `range_end`, `question`, `prompt_snapshot` | Versión del contexto, tramo en segundos, pregunta en texto y copia del prompt en JSON, si se usó. |
| `turns` | `answer`, `web_answer`, `citations`, `web_sources` | Respuesta sobre el vídeo y respuesta web en columnas de texto. Las citas y las fuentes web se guardan en columnas JSON. |
| `turns` | `rag_search` | JSON opcional con la consulta y los IDs de los subtítulos seleccionados por el Filtro inteligente. |
| `turns` | `status`, `error`, `insufficient_evidence`, `created_at`, `expires_at` | Estado, código de error si falla, indicador de evidencia insuficiente, fecha de creación y plazo a partir del cual el turno pendiente se considera interrumpido. |

El registro de `operations` se conserva al completar o borrar el turno. Así, una consulta tardía recupera el resultado guardado o devuelve `410 turn_removed` si se borró el turno y el chat sigue existiendo.

Si React pierde la conexión antes de recibir la respuesta al enviar una pregunta, consulta a FastAPI por el `operation_id`. Solo reintenta el envío si la API indica que la operación no existe. El reintento conserva el identificador original, así que FastAPI devuelve el turno existente si el primer envío ya lo había creado. Así se evitan turnos duplicados y el doble consumo de cuota.

```mermaid
sequenceDiagram
    participant W as React
    participant A as FastAPI
    participant D as PostgreSQL
    W->>W: Genera operation_id con crypto.randomUUID()
    W->>A: Envía la pregunta con operation_id
    Note over W,A: React pierde la conexión antes de recibir la respuesta
    W->>A: Consulta la operación por su ID
    A->>D: Busca la operación y el turno
    alt El turno ya terminó
        A-->>W: 200 con el resultado guardado
    else El turno sigue pendiente
        A-->>W: 202 con el turno pendiente
    else El turno se borró
        A-->>W: 410 turn_removed
    else La operación no existe
        A-->>W: 404 operation_not_found
        W->>A: Reintenta una vez con el mismo cuerpo y operation_id
        A-->>W: 201 si lo crea, 200 o 202 si ya existe
    end
    opt El último estado recibido es pendiente
        loop Cada dos segundos mientras siga pendiente
            W->>A: Consulta la misma operación
            A->>D: Lee el estado del turno
            A-->>W: 202 si sigue pendiente o 200 si terminó
        end
    end
```

| Endpoint | Entrada | Respuesta durante la recuperación |
| --- | --- | --- |
| `GET /api/chats/{chat_id}/operations/{operation_id}` | Dos UUID en la ruta, `chat_id` y `operation_id`. Sin cuerpo. | `200` con el objeto JSON del turno si terminó o `202` si sigue pendiente. Devuelve `404 operation_not_found` si la operación no existe en ese chat y `410 turn_removed` si existe pero se borró el turno. |
| `POST /api/chats/{chat_id}/turns` | `chat_id` (UUID) en la ruta y el mismo cuerpo JSON del envío original, incluido su `operation_id` (UUID). | `201` con el turno nuevo. Si la operación ya existe, devuelve el turno con `200` si terminó o `202` si sigue pendiente. |

## Despliegue en AWS

YT Chat también se desplegó en una instancia de **Amazon EC2 (Elastic Compute Cloud)**, con la web y la API ejecutándose en contenedores de Docker Compose. La base de datos PostgreSQL se aloja por separado en **Amazon RDS (Relational Database Service)**. Esta separación permite reconstruir los contenedores o reemplazar la instancia de EC2 y volver a conectar la aplicación a la misma base de datos, donde se guardan el historial de chats, las etiquetas y los prompts.

### Red, EC2 y base de datos

El primer paso fue crear una **VPC (Virtual Private Cloud)**, una red virtual aislada dentro de AWS. Una **subred** es una parte de esa red con su propio rango de direcciones IP, situada en una zona de disponibilidad (AZ). La VPC de YT Chat se dividió en cuatro subredes repartidas entre dos zonas, con una pública y una privada en cada zona. Las públicas tienen una ruta directa a la puerta de enlace a Internet de la VPC.

La instancia EC2 pertenece a una sola subred, que es pública, y tiene dos direcciones asociadas. Su **IP privada** pertenece al rango de esa subred y se usa para comunicarse dentro de la VPC. Su **IP elástica** es la dirección pública fija que Cloudflare usa para reenviarle las peticiones HTTPS. Por la ruta a Internet también salen las solicitudes de la aplicación a OpenRouter, las de `yt-dlp` a YouTube y, si se habilita el Filtro inteligente, las de embeddings a Gemini.

Las dos subredes privadas forman el grupo de subredes de RDS. AWS exige que el grupo abarque al menos dos zonas de disponibilidad (AZ), aunque PostgreSQL solo use una en **Single-AZ**. Cuando FastAPI se conecta a PostgreSQL, el tráfico va de la IP privada de EC2 a la IP privada de RDS. Las rutas internas de la VPC conectan ambas subredes y todo el tráfico de esa conexión permanece dentro de la VPC. La conexión se cifra con TLS y el grupo de seguridad de RDS solo permite conexiones a PostgreSQL desde el grupo asignado a EC2.

La instancia EC2 arranca desde un volumen de **Amazon EBS (Elastic Block Store)** de 20 GiB. En ese disco se guardan Ubuntu Server 24.04 LTS, las imágenes de Docker, la copia local del repositorio, los archivos de configuración del despliegue, los certificados instalados en la instancia y la clave privada de Caddy.

El navegador, Cloudflare y FastAPI verifican certificados de servidor distintos en sus conexiones TLS.

- **Cloudflare → Caddy.** El certificado de origen y su clave privada se generaron desde el panel de Cloudflare y se copiaron a `/etc/yt-chat/tls/origin.pem` y `/etc/yt-chat/tls/origin.key`, respectivamente. Caddy presenta el certificado a Cloudflare y usa la clave para demostrar que la posee. La clave privada permanece en EC2.
- **FastAPI → PostgreSQL.** RDS gestiona y presenta su propio certificado de servidor. FastAPI lo verifica con los certificados de las autoridades de confianza de AWS, descargados del sitio oficial de RDS y guardados en `/etc/yt-chat/rds-ca.pem`.
- **Navegador → Cloudflare.** Cloudflare gestiona el certificado público del subdominio y lo presenta al navegador.

Separar PostgreSQL de la aplicación permite reemplazar la EC2 y conectar la nueva instancia a la misma base de datos. RDS se encarga de aplicar parches y hacer copias automáticas. Si se borran datos por error, esas copias permiten restaurar la base en una nueva instancia al momento anterior al borrado, dentro del periodo de retención. La desventaja de RDSes que suma un coste al de la EC2. Alojar PostgreSQL en esa misma máquina con un volumen EBS persistente podría reducir el gasto de la demo, aunque dejaría las copias, la restauración y los parches a cargo del proyecto. 

Finalmente, para administrar el servidor se usó **Session Manager**, de AWS Systems Manager. El servicio abre una terminal remota y **AWS IAM (Identity and Access Management)** controla quién tiene permiso para acceder. El puerto de SSH queda cerrado.

### Publicación de la aplicación

Desde la terminal de EC2 se descargó el código de GitHub y se construyeron las imágenes con Docker Compose. Como se ha mencionado, **Caddy** sirve el frontend compilado de React y reenvía las peticiones a `/api` a **FastAPI** dentro de la red de Docker. De este modo, el navegador usa el mismo dominio para cargar la web y consultar la API. La configuración de producción y las credenciales se guardan en la instancia, fuera del repositorio y antes de arrancar la aplicación se aplicaron las migraciones de PostgreSQL con Alembic.

#### DNS y certificados HTTPS

**Cloudflare** publica el subdominio mediante un registro **`CNAME`** que apunta al nombre DNS público de EC2, el cual resuelve a su IP elástica. Con el proxy activado, el navegador recibe direcciones de Cloudflare al resolver el subdominio. Cloudflare filtra las peticiones con su firewall de aplicaciones web (WAF) antes de reenviarlas a EC2. El grupo de seguridad de la instancia limita el acceso HTTPS a las direcciones de Cloudflare.

En el apartado de red se describieron tres conexiones TLS. Una conecta FastAPI, en EC2, con PostgreSQL, en RDS. Las otras dos son **conexiones HTTPS** y usan certificados distintos para el mismo subdominio público.

- **Navegador → Cloudflare.** El navegador valida el certificado público que Cloudflare gestiona mediante **Universal SSL**. En la comprobación del subdominio de YT Chat, la autoridad emisora fue **Google Trust Services**.
- **Cloudflare → EC2.** Caddy presenta el certificado de origen emitido por **Cloudflare Origin CA**. En modo **Full (strict)**, Cloudflare verifica el certificado y que cubra el subdominio.

```mermaid
flowchart LR
    Browser["Navegador"] -->|"HTTPS · certificado público"| CF["Cloudflare · DNS y WAF"]
    CF -->|"HTTPS · certificado de Cloudflare Origin CA"| Caddy
    subgraph EC2["Amazon EC2 · Docker Compose"]
        Caddy["Caddy · sirve React"] -->|"/api"| API["FastAPI"]
    end
    API -->|"TLS · red privada"| DB[("Amazon RDS · PostgreSQL")]
```

Tras el despliegue se probó manualmente la aplicación desde su URL pública. Se abrió la web, se inició sesión con Google, se importó un vídeo con subtítulos y se envió una pregunta. Al recargar la página se comprobó que el chat seguía disponible, lo que confirmó que la API podía guardar y recuperar el historial de PostgreSQL.

Las actualizaciones se publican manualmente desde Session Manager. Se traen los cambios de GitHub, se reconstruyen las imágenes afectadas y, si cambia el esquema, se aplican las migraciones antes de arrancar la nueva versión de la API.

Para habilitar el Filtro inteligente en EC2, añade `GEMINI_API_KEY` al entorno del backend en `/etc/yt-chat/api.env`. Los índices se construyen en memoria y se vuelven a generar cuando una consulta los necesita tras reiniciar el proceso o después de que salgan de la caché.

### Limitaciones del despliegue

Cuando se importa un vídeo, `yt-dlp` solicita los subtítulos a YouTube desde la EC2. YouTube puede bloquear o limitar las peticiones que salen de una IP de centro de datos y pedir una verificación para confirmar que el acceso no viene de un bot. En ese caso, el vídeo puede seguir reproduciéndose en el navegador mientras falla la importación de los subtítulos en el servidor.

En las pruebas del despliegue, las cookies de una sesión autenticada de YouTube permitieron descargar subtítulos con `yt-dlp` durante unas horas. Cuando YouTube dejó de aceptar esa sesión, la descarga volvió a fallar. Repetir la autenticación cada pocas horas hacía inviable mantener la importación disponible de forma continua. Estas cookies corresponden a la sesión que usa el servidor para acceder a YouTube. El inicio de sesión con Google en YT Chat es independiente.

Otra opción sería enviar las peticiones a través de proxies residenciales, que usan direcciones IP de conexiones domésticas pero el coste de contratar ese servicio sería demasiado alto para el propósito de esta demo.

### Costes

Los recursos de AWS se identifican con la etiqueta del proyecto para consultar su gasto en **AWS Cost Explorer**. El coste medio diario de cada servicio y el total se calcularán para el mismo periodo. Los cargos de Cloudflare, OpenRouter y Gemini, si los hay, se consultan en sus propias plataformas.

| Servicio o recurso | Coste medio diario |
| --- | ---: |
| Amazon EC2 (instancia) | Pendiente |
| Amazon EBS (volumen de EC2) | Pendiente |
| IPv4 pública (IP elástica) | Pendiente |
| Amazon RDS (PostgreSQL) | Pendiente |
| Cloudflare | Pendiente |
| OpenRouter | Pendiente |
| Gemini (embeddings del Filtro inteligente) | Pendiente |
| **Total** | **Pendiente** |
