# C4 · Nivel 2 · Contenedores

La SPA React se ejecuta en el navegador. El navegador pide los archivos y llama a la API en el mismo origen. Caddy sirve los archivos y reenvía las peticiones de API a FastAPI. FastAPI valida la sesión, consulta PostgreSQL y coordina la extracción de subtítulos y la generación.

## Cómo se publica React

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

## Cómo enruta Caddy cada petición

```mermaid
flowchart LR
    Web["Navegador"]
    Entry["Caddy<br/>Punto de entrada"]
    API["FastAPI<br/>api:8000"]
    DB[("PostgreSQL<br/>Datos de la app")]

    subgraph Site["Archivos en /srv/site/"]
        Page["Archivo de la ruta<br/>o index.html"]
        Assets["assets/<br/>JavaScript, CSS e imágenes"]
    end

    Web -->|"HTTP(S)<br/>Mismo origen"| Entry
    Entry -->|"Página u otra ruta"| Page
    Entry -->|"/assets/*"| Assets
    Entry -->|"/api o /api/*<br/>Proxy HTTP"| API
    API -->|"SQL<br/>SQLAlchemy y psycopg"| DB
    linkStyle default stroke-width:2.5px
```

- **Página.** Caddy busca el archivo solicitado y usa `index.html` si la ruta no coincide con un archivo. El navegador carga el JavaScript que inicia React. Caddy marca la respuesta con `Cache-Control: no-cache`. [Ruta de la SPA](../../../apps/web/routes.caddy#L18)
- **Assets.** Caddy sirve los archivos bajo `/assets/` directamente desde `/srv/site/`, con caché de un año y la directiva `immutable`. [Ruta de assets](../../../apps/web/routes.caddy#L13)
- **API.** Caddy conserva la ruta y reenvía la petición, incluida la cookie de sesión, a FastAPI por la red de Compose. La respuesta vuelve al navegador por Caddy con `Cache-Control: no-store`. [Ruta de la API](../../../apps/web/routes.caddy#L7)

## Conexiones externas del navegador

### Inicio de sesión con Google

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
| **Nonce** (`nonce`) | Valor aleatorio que FastAPI genera para cada intento. React se lo pasa al SDK y Google lo incluye en el ID token firmado. FastAPI comprueba que coincide con el que guardó para ese intento. |
| **Cookie del intento** (`ytchat_google_attempt`) | Identificador temporal que FastAPI entrega al navegador al preparar el botón. El navegador lo reenvía automáticamente a la API con el ID token. FastAPI lo usa para localizar el intento y su nonce. El intento caduca a los cinco minutos y se consume al iniciar sesión. |
| **ID token** (`credential`) | Credencial firmada por Google que el SDK entrega a React como una cadena de texto en formato JWT. FastAPI verifica su firma, emisor, audiencia y vigencia. |
| **Cuenta** | Perfil de YT Chat que la API devuelve a React con el ID interno y el nombre visible. FastAPI vincula ese perfil a la cuenta de Google mediante `sub`. |
| **Cookie de sesión** (`ytchat_session`) | Identificador que emite YT Chat tras verificar el inicio de sesión. El navegador lo envía automáticamente en las siguientes peticiones a la API, que lo usa para recuperar la sesión y su cuenta. |

El `challenge` prepara el intento. La cookie indica a FastAPI qué intento recuperar, y el nonce dentro del token firmado permite comprobar que Google respondió a ese mismo intento. El ID token acredita la identidad ante FastAPI y la cookie de sesión mantiene el acceso a YT Chat. [Rutas de autenticación](../../../apps/api/app/routes/auth.py#L77) · [Detalle de autenticación](../google-authentication.md)

#### Formato y contenido del ID token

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

**Credencial y certificado.** Una credencial sirve para acreditar una identidad o un permiso de acceso. Un certificado digital es un documento firmado que vincula una clave pública con una identidad y también puede servir como credencial. En este flujo, la credencial (`credential`) es el ID token que React envía a FastAPI para acreditar qué cuenta de Google inició sesión. FastAPI obtiene por separado el certificado de Google, que contiene la clave pública con la que comprueba la firma del token.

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

## Conexiones externas de FastAPI

```mermaid
flowchart LR
    API["FastAPI<br/>API de YT Chat"]
    Google["Google<br/>Certificados públicos"]
    Ytdlp["yt-dlp<br/>Subproceso de FastAPI"]
    Youtube["YouTube<br/>Metadatos y pistas"]
    Track["YouTube<br/>URL de la pista"]
    Router["OpenRouter<br/>Chat Completions"]

    API -->|"HTTPS<br/>Obtiene certificados"| Google
    API -->|"Lanza proceso<br/>para consultar el vídeo"| Ytdlp
    Ytdlp -->|"HTTPS<br/>Consulta metadatos<br/>y descarga con cookies"| Youtube
    API -->|"HTTPS · HTTPX<br/>Descarga sin cookies"| Track
    API -->|"HTTPS · POST<br/>JSON con Bearer"| Router
    linkStyle default stroke-width:2.5px
```

- **Google.** FastAPI consulta los certificados públicos y verifica el ID token recibido del navegador antes de crear la sesión de YT Chat. [Verificación de Google](../../../apps/api/app/routes/auth.py#L67)
- **YouTube.** FastAPI usa `yt-dlp` para obtener metadatos y descubrir las pistas. Luego descarga la pista elegida, con `yt-dlp` si hay archivo de cookies o por HTTPS directo con HTTPX si se usa acceso anónimo. Normaliza los subtítulos y guarda la fuente en PostgreSQL. [Extracción de subtítulos](../../../apps/api/app/transcripts.py#L299)
- **OpenRouter.** FastAPI envía el contexto del vídeo a `/api/v1/chat/completions` y recibe texto y citas. Si se activa la búsqueda web, envía una petición adicional al mismo endpoint con la herramienta de búsqueda. Cuando hay evidencia de vídeo y la búsqueda está activada, las dos peticiones se ejecutan en paralelo. [Generación](../../../apps/api/app/generation.py#L248)

## Entornos

| Entorno | Entrada y recorrido de `/api` | PostgreSQL |
| --- | --- | --- |
| Desarrollo con Vite | Navegador → Vite en `:5173` → FastAPI en `127.0.0.1:8001`. [Configuración](../../../apps/web/vite.config.js) | Conexión configurada mediante `DATABASE_URL`. [Compose de base de datos](../../../apps/api/compose.db.yaml) |
| Compose local | Navegador → `localhost:5173` → Caddy en `:80` → `api:8000` en la red de Compose. [Compose local](../../../compose.local.yaml) · [Rutas de Caddy](../../../apps/web/routes.caddy) | Servicio `db:5432` del mismo Compose, con volumen persistente. |
| Despliegue descrito para AWS | Navegador → Cloudflare por HTTPS → Caddy en EC2 por HTTPS → `api:8000` por HTTP interno. [Compose EC2](../../../compose.yaml) · [Guía de despliegue](../../guides/aws-deployment.md) | RDS privado. FastAPI usa `DATABASE_URL` de `/etc/yt-chat/api.env`. |

En EC2, Docker Compose carga `/etc/yt-chat/api.env` como variables de entorno del contenedor FastAPI. Ahí se definen la conexión a RDS, la clave de OpenRouter y la configuración de Google. Compose lee el hostname de Caddy desde `/etc/yt-chat/deploy.env`. Si se usan cookies para extraer subtítulos, se montan desde `secrets/youtube.cookies.txt`. [Configuración en EC2](../../guides/aws-deployment.md)

[Índice de arquitectura](../overview.md) · [Nivel 1 · Contexto](01-system-context.md) · [Nivel 3 · Componentes](03-components.md)
