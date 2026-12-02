# C4 · Nivel 2 · Contenedores

Este nivel muestra las tres unidades que forman YT Chat: la aplicación web que usa la persona, la API que procesa sus peticiones y la base de datos que conserva el estado. El diagrama muestra sus conexiones y los servicios externos que usa cada aplicación.

```mermaid
---
config:
  flowchart:
    nodeSpacing: 24
    rankSpacing: 32
    padding: 10
    wrappingWidth: 250
    subGraphTitleMargin:
      bottom: 14
---
flowchart TB
    User["Persona usuaria"]

    subgraph System["YT Chat"]
        Web["<b>Aplicación web · React</b><br/>Interfaz de vídeo y chat"]
        API["<b>API · FastAPI</b><br/>Sesiones, subtítulos y respuestas"]
        DB[("<b>Base de datos · PostgreSQL</b><br/>Cuentas, chats, subtítulos y turnos")]

        Web -->|"/api · HTTP(S)"| API
        API -->|"SQL"| DB
    end

    WebServices["<b>Integraciones del navegador</b><br/>Google Identity · Inicio de sesión<br/>YouTube · Reproducción"]
    ApiServices["<b>Integraciones de la API</b><br/>Google Identity · Certificados<br/>YouTube · Metadatos y subtítulos<br/>Gemini API · Embeddings para RAG<br/>OpenRouter · Respuestas y búsqueda web"]

    User --> Web
    Web -->|"HTTPS"| WebServices
    API -->|"HTTPS"| ApiServices

    classDef external stroke-dasharray: 4 3
    class WebServices,ApiServices external
```

La SPA React se ejecuta en el navegador y llama a la API en el mismo origen. Caddy sirve los archivos de React y reenvía las peticiones a FastAPI. FastAPI gestiona las cuentas, los subtítulos y las respuestas. PostgreSQL conserva los datos de la aplicación y FastAPI mantiene en memoria el índice de subtítulos que usa RAG.

## Aplicación web (React)

La aplicación web es una SPA que se ejecuta en el navegador. Desde ella, la persona inicia sesión, abre un vídeo de YouTube, selecciona un tramo y conversa sobre su contenido. React integra el reproductor y llama a FastAPI para cargar el historial, guardar cambios y solicitar respuestas.

El [flujo de peticiones HTTP](#cómo-enruta-caddy-cada-petición) muestra cómo el navegador carga la aplicación y llega a la API.

Al abrirse, React [comprueba la sesión de YT Chat](#comprobar-la-sesión-al-abrir-yt-chat) para decidir si muestra el espacio de trabajo o la pantalla de acceso.

### Cómo se publica React

Docker Compose usa el mismo Dockerfile para construir Caddy en local y en EC2. La primera etapa, basada en Node, instala las dependencias y ejecuta `npm run build`. Vite empaqueta React y genera `dist/` dentro de `/web`. La segunda etapa copia su contenido a `/srv/site/`, el directorio que Caddy sirve al navegador. [Script de build](../../../apps/web/package.json#L9) · [Dockerfile de Caddy](../../../apps/web/Dockerfile.ec2#L1)

```mermaid
flowchart LR
    Src["Código de React"]
    Build["Etapa Node<br/>npm ci<br/>npm run build"]
    Dist["/web/dist/<br/>index.html y assets/"]
    Site["Imagen de Caddy<br/>/srv/site/"]

    Src --> Build
    Build -->|"Vite genera"| Dist
    Dist -->|"Docker copia"| Site
    linkStyle default stroke-width:2.5px
```

Con `npm run dev`, Vite sirve los módulos de React al navegador y actúa como proxy de `/api`. El build y la copia a Caddy corresponden al arranque con Docker Compose. [Configuración de Vite](../../../apps/web/vite.config.js#L4)

### Entornos

| Entorno | Entrada y recorrido de `/api` | PostgreSQL |
| --- | --- | --- |
| Desarrollo con Vite | Navegador → Vite en `:5173` → FastAPI en `127.0.0.1:8001`. [Configuración](../../../apps/web/vite.config.js) | Conexión configurada mediante `DATABASE_URL`. [Compose de base de datos](../../../apps/api/compose.db.yaml) |
| Compose local | Navegador → `localhost:5173` → Caddy en `:80` → `api:8000` en la red de Compose. [Compose local](../../../compose.local.yaml) · [Rutas de Caddy](../../../apps/web/routes.caddy) | Servicio `db:5432` del mismo Compose, con volumen persistente. |
| Despliegue descrito para AWS | Navegador → Cloudflare por HTTPS → Caddy en EC2 por HTTPS → `api:8000` por HTTP interno. [Compose EC2](../../../compose.yaml) · [Guía de despliegue](../../guides/aws-deployment.md) | RDS privado. FastAPI usa `DATABASE_URL` de `/etc/yt-chat/api.env`. |

En EC2, Docker Compose carga `/etc/yt-chat/api.env` como variables de entorno del contenedor FastAPI. Ahí se definen la conexión a RDS, la clave de OpenRouter y la configuración de Google. Para habilitar RAG, también se configura `GEMINI_API_KEY`. Compose lee el hostname de Caddy desde `/etc/yt-chat/deploy.env`. Si se usan cookies para extraer subtítulos, se montan desde `secrets/youtube.cookies.txt`. [Configuración en EC2](../../guides/aws-deployment.md)

### Conexiones externas del navegador

React se integra con Google Identity para el [inicio de sesión](#inicio-de-sesión-con-google) y con YouTube para la [reproducción del vídeo](#reproducción-del-vídeo).

## API (FastAPI)

FastAPI recibe las peticiones de React, verifica la sesión y comprueba que la cuenta tenga acceso al chat solicitado. Coordina la extracción de subtítulos, la recuperación de evidencia con RAG y la generación de respuestas. Usa PostgreSQL para guardar el estado del chat, los resultados y el consumo de cuota.

FastAPI [comprueba la sesión existente](#comprobar-la-sesión-al-abrir-yt-chat), verifica la identidad en el [inicio de sesión con Google](#inicio-de-sesión-con-google) y coordina los flujos de [respuesta a una pregunta](#responder-a-una-pregunta) y [eliminación de cuenta](#eliminar-la-cuenta).

### Conexiones externas de FastAPI

```mermaid
flowchart LR
    API["FastAPI<br/>API de YT Chat"]
    Google["Google<br/>Certificados públicos"]
    Ytdlp["yt-dlp<br/>Subproceso de FastAPI"]
    Youtube["YouTube<br/>Metadatos y pistas"]
    Track["YouTube<br/>URL de la pista"]
    Gemini["Gemini API<br/>Embeddings"]
    Router["OpenRouter<br/>Chat Completions"]

    API -->|"HTTPS<br/>Obtiene certificados"| Google
    API -->|"Lanza proceso<br/>para consultar el vídeo"| Ytdlp
    Ytdlp -->|"HTTPS<br/>Consulta metadatos<br/>y descarga con cookies"| Youtube
    API -->|"HTTPS · HTTPX<br/>Descarga sin cookies"| Track
    API -->|"HTTPS · POST<br/>Con RAG activo<br/>Embeddings de consulta<br/>y fragmentos"| Gemini
    API -->|"HTTPS · POST<br/>Query rewriting con RAG<br/>Respuestas<br/>Búsqueda web opcional"| Router
    linkStyle default stroke-width:2.5px
```

- **Google.** FastAPI consulta los certificados públicos y verifica el ID token recibido del navegador antes de crear la sesión de YT Chat. [Verificación de Google](../../../apps/api/app/routes/auth.py#L67)
- **YouTube.** FastAPI usa `yt-dlp` para obtener metadatos y descubrir las pistas. Luego descarga la pista elegida, con `yt-dlp` si hay archivo de cookies o por HTTPS directo con HTTPX si se usa acceso anónimo. Normaliza los subtítulos y guarda la fuente en PostgreSQL. [Extracción de subtítulos](../../../apps/api/app/transcripts.py#L299)
- **Gemini API.** Cuando React activa RAG y hay subtítulos elegibles, FastAPI solicita un embedding de la consulta con `embedContent` y usa `batchEmbedContents` para los fragmentos que necesita indexar. [Cliente de embeddings](../../../apps/api/app/rag.py#L113)
- **OpenRouter.** Con RAG, FastAPI solicita primero el *query rewriting* y usa la entrada original si la petición falla. Después, envía la evidencia seleccionada a `/api/v1/chat/completions`. La búsqueda web opcional usa el mismo endpoint y se ejecuta en paralelo cuando también se solicita una respuesta sobre el vídeo. [Generación](../../../apps/api/app/generation.py)

## Base de datos (PostgreSQL)

PostgreSQL conserva las cuentas, las sesiones, los chats y su historial. Varios chats pueden compartir una versión de los subtítulos. Cada turno conserva su propia referencia a la fuente y el rango que tenía al enviarse. La base de datos también registra las operaciones de generación, el consumo diario y los permisos temporales de extracción.

Los flujos de [inicio de sesión](#inicio-de-sesión-con-google), [respuesta a una pregunta](#responder-a-una-pregunta) y [eliminación de cuenta](#eliminar-la-cuenta) muestran qué datos lee, guarda o borra la API.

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

## Flujos entre contenedores

Estos flujos muestran cómo colaboran los contenedores al atender una petición o completar una acción. Al inicio de cada flujo se indica qué contenedores intervienen y qué papel tienen los servicios externos o el proxy HTTP, cuando corresponda.

### Cómo enruta Caddy cada petición

Cuando YT Chat se ejecuta con Compose, el navegador pide a **Caddy** los archivos de **React**. Cuando React llama a `/api`, Caddy reenvía la petición a **FastAPI**, que consulta o actualiza **PostgreSQL** según la operación.

```mermaid
flowchart LR
    subgraph System["YT Chat"]
        Web["Navegador<br/>SPA React"]
        Entry["Caddy<br/>Archivos de React y proxy HTTP"]
        API["FastAPI · api:8000<br/>Sesiones, subtítulos y generación<br/>LanceDB embebido para RAG"]
        DB[("PostgreSQL<br/>Cuentas, subtítulos y turnos")]
        Assets["Sirve desde /srv/site/assets/<br/>Caché de un año · immutable"]
        Page{"¿Existe el archivo<br/>en /srv/site?"}
        File["Sirve el archivo solicitado<br/>Cache-Control: no-cache"]
        Index["Sirve index.html<br/>Cache-Control: no-cache"]
    end

    Web -->|"HTTP(S) · Mismo origen"| Entry
    Entry -->|"/api o /api/*<br/>Proxy HTTP<br/>Respuesta: no-store"| API
    API -->|"SQL<br/>SQLAlchemy y psycopg"| DB
    Entry -->|"/assets/*"| Assets
    Entry -->|"Resto de rutas"| Page
    Page -->|"Sí"| File
    Page -->|"No"| Index
    linkStyle default stroke-width:2.5px
```

- **Página.** Caddy busca el archivo solicitado y usa `index.html` si la ruta no coincide con un archivo. El navegador carga el JavaScript que inicia React. Caddy marca la respuesta con `Cache-Control: no-cache`. [Ruta de la SPA](../../../apps/web/routes.caddy#L18)
- **Assets.** Caddy sirve los archivos bajo `/assets/` directamente desde `/srv/site/`, con caché de un año y la directiva `immutable`. [Ruta de assets](../../../apps/web/routes.caddy#L13)
- **API.** Caddy conserva la ruta y reenvía la petición, incluida la cookie de sesión, a FastAPI por la red de Compose. La respuesta vuelve al navegador por Caddy con `Cache-Control: no-store`. [Ruta de la API](../../../apps/web/routes.caddy#L7)

### Comprobar la sesión al abrir YT Chat

Al abrir o recargar YT Chat, **React** llama a `GET /api/auth/me`. El navegador incluye la cookie `ytchat_session` si la tiene. **FastAPI** valida el token mediante el hash y la fecha de caducidad guardados en **PostgreSQL**. Cuando la sesión requiere volver a autenticarse, React pasa al [inicio de sesión con Google](#inicio-de-sesión-con-google). [Comprobación en React](../../../apps/web/src/App.jsx#L15) · [Validación en FastAPI](../../../apps/api/app/routes/auth.py#L33)

```mermaid
sequenceDiagram
    actor Usuario
    participant Web as React
    participant API as FastAPI
    participant DB as PostgreSQL

    Usuario->>Web: Abre o recarga YT Chat
    Web-->>Usuario: Comprobando la sesión…
    Note over Web,API: Tráfico vía Caddy en Compose
    Web->>API: GET /api/auth/me<br/>con ytchat_session si está disponible
    opt La petición trae la cookie
        API->>DB: Busca una sesión vigente por el hash del token
        DB-->>API: Cuenta asociada, si existe
    end
    alt Sesión vigente
        API-->>Web: 200 · ID y nombre visible de la cuenta
        Web-->>Usuario: Abre el espacio de trabajo
    else Cookie ausente o sesión caducada o eliminada
        API-->>Web: 401 · session_required
        Web-->>Usuario: Muestra la pantalla de acceso con Google
    else Error al comprobar la sesión
        Note over Web,API: Error de red u otra respuesta de error
        Web-->>Usuario: Muestra «Reintentar conexión»
    end
```

La sesión caduca siete días después de su creación. La comprobación de entrada es de solo lectura y las peticiones protegidas vuelven a verificar la vigencia. Si una petición del espacio de trabajo devuelve `session_required`, React vuelve a la pantalla de acceso. [Creación de la sesión](../../../apps/api/app/routes/auth.py#L136) · [Gestión de la sesión durante el uso](../../../apps/web/src/components/Workspace.jsx#L84)

### Inicio de sesión con Google

**React** muestra el botón de **Google Identity** y entrega el ID token a **FastAPI**. La API verifica la firma con los certificados de Google y usa **PostgreSQL** para registrar el intento de acceso, la cuenta y la sesión.

Cuando el usuario abre YT Chat sin una sesión válida, el navegador prepara el botón de Google automáticamente. El primer clic del usuario en este flujo abre el popup de Google. [Componente GoogleLogin](../../../apps/web/src/components/GoogleLogin.jsx#L47) · [Flujo completo de sesión](04-code-flows.md#sesión)

```mermaid
sequenceDiagram
    actor Usuario
    participant Web as Navegador · React
    participant Google as Google Identity
    participant API as API de YT Chat
    Usuario->>Web: Abre YT Chat
    Web->>Google: HTTPS · Carga el SDK
    Web->>API: POST /api/auth/google/challenge
    API-->>Web: Client ID, nonce<br/>y cookie del intento
    Web-->>Usuario: Muestra el botón de Google
    Usuario->>Web: Pulsa «Continuar con Google»
    Web->>Google: Abre el popup<br/>con el Client ID y el nonce
    opt Google pide seleccionar o confirmar la cuenta
        Usuario->>Google: Selecciona o confirma su cuenta<br/>en el popup del navegador
    end
    Google-->>Web: Entrega el ID token al SDK
    Web->>API: POST /api/auth/google<br/>ID token y cookie del intento
    API-->>Web: Cuenta y cookie de sesión
    Web-->>Usuario: Muestra el espacio de trabajo
```

| Término | Qué significa en este flujo |
| --- | --- |
| **SDK de Google** | Biblioteca JavaScript que el navegador descarga de Google. Dibuja el botón, abre el popup al pulsarlo y entrega el ID token a React. |
| **Client ID** (`client_id`) | Identificador público del cliente OAuth 2.0 de tipo «Aplicación web» creado para YT Chat en **Google Auth Platform → Clients**. Todas las personas que acceden a la misma instancia de YT Chat usan ese mismo Client ID. |
| **Nonce** (`nonce`) | Valor aleatorio que FastAPI guarda directamente en `login_attempts.nonce`. React se lo pasa al SDK y Google lo incluye en el ID token firmado. FastAPI compara ese valor con el de la fila del intento. |
| **Cookie del intento** (`ytchat_google_attempt`) | El navegador guarda el token original que FastAPI emite al preparar el botón. En PostgreSQL, FastAPI guarda su hash SHA-256 en `login_attempts.token_hash`, junto con `nonce` y `expires_at`. Al recibir la cookie y el ID token, vuelve a calcular el hash y comprueba el nonce y la vigencia. El intento caduca a los cinco minutos y su fila se elimina al completar el inicio de sesión. |
| **ID token** (`credential`) | JWT firmado que contiene afirmaciones (*claims*) de Google sobre quién se autenticó (`sub`) y para qué aplicación se emitió el token (`aud`). React lo envía a FastAPI como credencial de inicio de sesión. |
| **Cuenta** | Perfil de YT Chat que la API devuelve a React con el ID interno y el nombre visible. FastAPI vincula ese perfil a la cuenta de Google mediante `sub`. |
| **Cookie de sesión** (`ytchat_session`) | El navegador guarda el token original que FastAPI emite tras verificar el inicio de sesión. En PostgreSQL, FastAPI guarda su hash SHA-256 en `sessions.token_hash`, junto con `account_id` y `expires_at` (siete días desde la creación). En cada petición protegida, vuelve a calcular el hash de la cookie, busca una sesión vigente y recupera su cuenta mediante `sessions.account_id` → `accounts.id`. |

El `challenge` prepara el intento. La cookie indica a FastAPI qué intento recuperar, y el nonce dentro del token firmado permite comprobar que Google respondió a ese mismo intento. El ID token acredita la identidad ante FastAPI y la cookie de sesión mantiene el acceso a YT Chat. [Rutas de autenticación](../../../apps/api/app/routes/auth.py#L77) · [Detalle de autenticación](../google-authentication.md)

#### Formato y contenido del ID token

- **Token de identidad.** La carga útil contiene afirmaciones (*claims*) de Google sobre quién se autenticó (`sub`) y para qué aplicación se emitió el token (`aud`). Incluye también el emisor (`iss`) y la caducidad (`exp`). Un **access token** autoriza el acceso a un recurso protegido dentro de los permisos concedidos.
- **Credencial de inicio de sesión.** React envía el ID token a FastAPI como prueba de identidad en el campo `credential`. FastAPI valida el token y comprueba el nonce del intento. Después crea la sesión de YT Chat y emite su propia cookie `ytchat_session`.
- **Firma criptográfica y certificado.** Google firma el JWT con su clave privada. FastAPI usa la clave pública del certificado de Google para comprobar que la firma corresponde al token recibido. El certificado es un documento separado que vincula a Google con esa clave pública.

El callback del SDK recibe un **objeto JavaScript** con la propiedad `credential`. Su valor es el **JWT como texto**, con tres segmentos codificados en Base64URL y separados por puntos: cabecera, contenido y firma. React envía esa misma cadena dentro del cuerpo **JSON** de `POST /api/auth/google`.

```json
{"credential":"CABECERA_BASE64URL.CONTENIDO_BASE64URL.FIRMA_BASE64URL"}
```

**Estructura de un JWT firmado**

- **Header (encabezado).** Es un objeto JSON. El campo `alg` indica el algoritmo, como `RS256` (firma RSA con SHA-256), que usa Google, o `HS256` (HMAC con SHA-256), que usa una clave secreta compartida. Si aparece `typ`, puede indicar el tipo `JWT`.

  ```json
  { "alg": "RS256", "typ": "JWT", "kid": "clave-42" }
  ```

- **Payload (carga útil).** Es un objeto JSON con los *claims*, que describen la identidad y aportan metadatos como `sub`, `iat` o `exp`. Este ejemplo muestra solo tres campos.

  ```json
  { "sub": "1234567890", "name": "Ana", "iat": 1516239022 }
  ```

- **Signature (firma).** Protege la integridad del encabezado y la carga útil y permite verificar el origen del token. Google firma `base64url(header) + "." + base64url(payload)` con su clave privada y codifica el resultado en Base64URL. FastAPI verifica la firma con la clave pública correspondiente. [Especificación JWS](https://www.rfc-editor.org/rfc/rfc7515.html#section-3.1) · [Verificación del ID token de Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

  **Cómo se verifica.** La librería `google-auth` descarga por HTTPS los certificados públicos de Google. Usa el `kid` del encabezado para elegir el certificado y extraer su clave pública. Con `RS256`, calcula el hash SHA-256 de los dos primeros segmentos tal como llegaron, incluido el punto que los separa, y usa la clave pública RSA para comprobar que la firma del tercer segmento corresponde a ese hash. Si cambia el contenido, la firma deja de ser válida. [Endpoint de certificados de Google](https://www.googleapis.com/oauth2/v1/certs) · [Detalle en el flujo de autenticación](../google-authentication.md#de-dónde-sale-la-clave-pública)

  **SHA-256 es determinista.** Parte de constantes fijas y produce el mismo hash en cualquier ordenador cuando recibe exactamente los mismos bytes. El `nonce` forma parte de los datos del JWT que se hashean. [Estándar SHA-256, §5.3.3](https://csrc.nist.gov/files/pubs/fips/180-4/final/docs/fips180-4.pdf)

Al decodificar el segmento central se obtiene un objeto JSON con campos como estos:

| Campo | Qué indica |
| --- | --- |
| `aud` | Para qué aplicación se emitió el token. FastAPI comprueba que coincide con el Client ID de YT Chat. |
| `sub` | Qué cuenta de Google inició sesión. FastAPI lo usa para encontrar o crear su perfil en YT Chat. |
| `iss` | Quién emitió el token, en este caso Google. |
| `iat` | Cuándo se emitió el token, en segundos desde la época Unix. |
| `exp` | Cuándo caduca el token, en segundos desde la época Unix. |
| `nonce` | A qué intento de inicio de sesión corresponde. FastAPI lo compara con el nonce que guardó. |
| `name`, `email`, `email_verified` | Datos de perfil que Google puede incluir. La API usa el nombre para el perfil y puede usar el correo verificado para comprobar el acceso si hay una lista de cuentas permitidas. |

### Reproducción del vídeo

El contenedor que interviene es **React** en el navegador. Se conecta con **YouTube** para cargar el reproductor, leer la posición y saltar al momento indicado por una cita.

```mermaid
flowchart LR
    Web["Navegador<br/>SPA React"]
    Script["YouTube · IFrame API<br/>youtube.com/iframe_api"]
    Player["YouTube · Reproductor<br/>youtube-nocookie.com/embed"]

    Web -->|"HTTPS<br/>Carga el script"| Script
    Web -->|"HTTPS<br/>Carga el iframe<br/>con el ID del vídeo"| Player
    linkStyle default stroke-width:2.5px
```

El iframe reproduce el vídeo y la IFrame API permite a React leer la posición de reproducción. Al pulsar una cita, React vuelve a cargar el iframe indicando el segundo de inicio. [Reproductor](../../../apps/web/src/components/YouTubePlayer.jsx#L24)

### Responder a una pregunta

**React** envía la pregunta o el prompt a **FastAPI** junto con la versión del contexto, el identificador de operación y las opciones de fuentes. FastAPI lee el chat y el historial de **PostgreSQL**, prepara las peticiones a **OpenRouter** y guarda el resultado del turno. Si el tramo tiene subtítulos completos y el Filtro inteligente está activado, FastAPI también usa **Gemini API** para recuperar evidencia.

El **Filtro inteligente** (`use_rag`) aplica RAG (*retrieval-augmented generation*, generación aumentada por recuperación) para seleccionar subtítulos relevantes, incluso si todos los del tramo caben en el contexto. La **Búsqueda web** (`allow_external_knowledge`) solicita a OpenRouter una respuesta con fuentes de internet. Las dos opciones se pueden activar por separado.

| Filtro inteligente | Búsqueda web | Qué hace FastAPI cuando hay subtítulos completos en el tramo |
| --- | --- | --- |
| Desactivado | Desactivada | Envía todos los subtítulos completos del tramo para generar la respuesta del vídeo. |
| Activado | Desactivada | Selecciona los subtítulos relevantes con RAG y los usa para generar la respuesta del vídeo. |
| Desactivado | Activada | Solicita una respuesta del vídeo con todos los subtítulos completos y una respuesta web por separado. |
| Activado | Activada | Selecciona los subtítulos con RAG y solicita una respuesta del vídeo con esa evidencia y una respuesta web por separado. |

```mermaid
---
config:
  sequence:
    actorMargin: 24
    width: 110
    height: 44
    diagramMarginX: 12
    messageMargin: 24
    boxMargin: 8
    mirrorActors: false
---
sequenceDiagram
    participant Web as React
    participant API as FastAPI
    participant DB as PostgreSQL
    participant Router as OpenRouter
    participant Gemini as Gemini API

    Note over Web,API: Tráfico vía Caddy en Compose
    Web->>API: Envía la pregunta o el prompt<br/>y las dos opciones
    API->>DB: Valida la sesión y carga el chat,<br/>el tramo, los subtítulos y el historial
    DB-->>API: Contexto del turno

    alt Sin subtítulos y sin búsqueda web
        API-->>Web: 422 · range_has_no_subtitles
    else Hay subtítulos o búsqueda web
        API->>DB: Reserva cuota y registra<br/>la operación y el turno pendiente
        DB-->>API: Confirma la transacción

        opt Hay subtítulos completos en el tramo
            alt Filtro inteligente activado
                API->>Router: Pide reformular la consulta
                Router-->>API: Consulta para RAG
                API->>Gemini: Pide embeddings de la consulta<br/>y de los fragmentos que faltan
                Gemini-->>API: Vectores
                API->>API: Recupera evidencia<br/>con LanceDB en memoria
            else Filtro inteligente desactivado
                API->>API: Usa todos los subtítulos<br/>completos del tramo
            end
        end

        alt Hay evidencia del vídeo o búsqueda web activada
            par Rama del vídeo
                opt Hay subtítulos seleccionados
                    API->>Router: Pide una respuesta<br/>con citas a los subtítulos
                    Router-->>API: Respuesta del vídeo
                    API->>API: Verifica las citas
                end
            and Rama web
                opt Búsqueda web activada
                    API->>Router: Pide respuesta con búsqueda web
                    Router-->>API: Respuesta y fuentes web
                end
            end
        else RAG sin resultados y sin búsqueda web
            API->>API: Prepara un aviso de<br/>evidencia insuficiente
        end

        API->>DB: Guarda el resultado del turno
        API-->>Web: 201 · Turno con el resultado
    end
```

#### Cómo se combinan las respuestas

FastAPI solo solicita una respuesta del vídeo cuando tiene subtítulos que enviar. Si la Búsqueda web está activa y también hay evidencia del vídeo, las dos peticiones a OpenRouter se ejecutan en paralelo. La búsqueda web puede recibir un extracto breve de los subtítulos como contexto. React presenta la respuesta del vídeo con citas a sus tiempos y la respuesta web con sus propias fuentes. [Construcción de mensajes y generación](../../../apps/api/app/generation.py#L212)

Si el tramo carece de subtítulos completos, FastAPI omite RAG y solicita solo la respuesta web cuando está activada. Con la Búsqueda web apagada, rechaza la petición antes de registrar el turno. Si RAG llega a ejecutarse y devuelve una selección vacía, FastAPI sigue con la respuesta web cuando está activada o guarda un turno con un aviso de evidencia insuficiente. [Admisión y generación del turno](../../../apps/api/app/routes/turns.py#L180)

#### Cómo se recuperan los subtítulos

1. **Preparar la consulta.** Una vez registrado el turno, FastAPI pide a OpenRouter el *query rewriting* en el idioma de la pista. Si la llamada falla o supera cinco segundos, usa el texto original de la pregunta y las instrucciones del prompt disponibles.
2. **Obtener el índice.** El backend de Python usa LanceDB dentro del mismo proceso de FastAPI. Cada proceso conserva una caché en memoria por vídeo, versión de subtítulos y configuración del índice. Si necesita construirlo, agrupa la transcripción completa en fragmentos de unos 15 segundos con hasta 5 segundos de solapamiento. Gemini convierte esos fragmentos en vectores por lotes. La caché se reconstruye según haga falta tras un reinicio.
3. **Buscar dentro del tramo.** Gemini genera el vector de la consulta. LanceDB filtra los fragmentos por inicio y fin antes de buscar y combina la similitud vectorial con la búsqueda por texto BM25. La fusión de resultados da un 60 % de peso a la búsqueda vectorial y un 40 % a BM25. Si ningún fragmento cabe entero, FastAPI usa un índice temporal limitado a los subtítulos completos del tramo.
4. **Preparar el contexto.** FastAPI recupera los subtítulos originales de los fragmentos encontrados, incluye los subtítulos elegibles que hayan quedado fuera en los bordes y elimina duplicados. Si los candidatos superan el presupuesto de entrada, prioriza el orden de recuperación y omite los que no caben. Envía los subtítulos elegidos a OpenRouter en orden cronológico. [Componentes de RAG](03-components.md#9a-recuperar-subtítulos-con-rag)

#### Qué se guarda y cómo se muestran los fallos

PostgreSQL guarda el estado del turno, las respuestas disponibles y sus citas o fuentes. Cuando se ejecuta RAG, también conserva la consulta utilizada y los IDs de los subtítulos enviados. PostgreSQL conserva los subtítulos originales. Al responder o volver a cargar el chat, React muestra la consulta y los fragmentos seleccionados, con enlaces a sus tiempos en el vídeo.

El diagrama sigue la admisión y la generación habituales. Si el contexto supera el límite de entrada durante la admisión, FastAPI rechaza la petición con `422 context_too_large`. Una vez admitido el turno, la recuperación con RAG tiene un plazo configurable de 45 segundos por defecto. Si falla, FastAPI guarda el error y React conserva el borrador para reintentar. Cuando se piden las dos respuestas y falla una petición de generación, FastAPI puede guardar la respuesta que sí obtuvo. [Flujo de código del turno](04-code-flows.md#enviar-una-pregunta) · [Reintento del turno](03-components.md#9c-reintentar-una-pregunta) · [Recuperación de subtítulos](../../planning/features/transcript-rag.md)

### Eliminar la cuenta

**React** recoge la confirmación y envía la petición a **FastAPI** a través de **Caddy** en Compose. FastAPI valida la sesión e inicia el borrado en **PostgreSQL**, que elimina en cascada los datos vinculados a la cuenta.

La opción «Eliminar cuenta» está en el menú de perfil y abre un diálogo de confirmación. El borrado se aplica a la cuenta de YT Chat que corresponde a la sesión vigente.

```mermaid
sequenceDiagram
    actor Usuario
    participant Web as Navegador · React
    participant Caddy
    participant API as FastAPI
    participant DB as PostgreSQL
    Usuario->>Web: Pulsa «Eliminar cuenta»
    Web-->>Usuario: Abre el diálogo de confirmación
    alt La persona cancela
        Usuario->>Web: Pulsa «Cancelar»
        Web-->>Usuario: Cierra el diálogo
    else La persona confirma
        Usuario->>Web: Confirma la eliminación
        Web->>Caddy: DELETE /api/auth/me<br/>Origin y cookie de sesión
        Caddy->>API: Reenvía la petición
        API->>API: Valida el origen
        opt El origen está permitido
            API->>DB: Busca una sesión vigente<br/>por el hash de la cookie
            DB-->>API: Cuenta asociada, si existe
        end
        alt Sesión válida y origen permitido
            API->>DB: Borra la cuenta y sus cuotas<br/>en una transacción
            DB->>DB: Elimina en cascada las sesiones<br/>y los datos asociados
            API->>DB: Borra las fuentes afectadas<br/>sin referencias de chats ni turnos
            DB-->>API: Confirma la transacción
            API-->>Caddy: 204 y Set-Cookie<br/>para borrar ytchat_session
            Caddy-->>Web: Reenvía la respuesta
            Web-->>Usuario: Vuelve a la pantalla de acceso
        else Origen inválido o sesión ausente o caducada
            API-->>Caddy: 403 invalid_origin o 401 session_required
            Caddy-->>Web: Reenvía el error
        end
    end
```

- **Validación.** FastAPI comprueba la cabecera `Origin` y calcula el hash SHA-256 de `ytchat_session`. Busca ese hash en `sessions.token_hash` y exige que `expires_at` siga vigente. La sesión identifica la cuenta a borrar mediante `account_id`.
- **Borrado.** PostgreSQL elimina en cascada todas las sesiones de la cuenta, sus chats, turnos, etiquetas y asociaciones, prompts y operaciones. En la misma transacción, FastAPI borra las cuotas individuales y elimina cada fuente afectada si ya carece de referencias en `chats.source_id` y `turns.source_id`. Se conservan las fuentes que siguen respaldando chats o citas, la cuenta de Google y los contadores globales de uso.
- **Vuelta al acceso.** Tras el `204`, el navegador borra su cookie y React vuelve al inicio de sesión. Las demás sesiones de esa cuenta dejan de ser válidas desde que se confirma la transacción. Si la persona vuelve a iniciar sesión con Google y sigue autorizada, YT Chat crea un perfil vacío. [Componentes del borrado](03-components.md#5a-eliminar-la-cuenta) · [Datos de la cuenta](../../planning/features/account-history.md#eliminar-la-cuenta)

[Índice de arquitectura](../overview.md) · [Nivel 1 · Contexto](01-system-context.md) · [Nivel 3 · Componentes](03-components.md)
