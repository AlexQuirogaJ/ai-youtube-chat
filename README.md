# YT Chat

**Conversa con un vídeo de YouTube mientras lo ves.** Pega su enlace, selecciona un tramo y pregunta sobre lo que se dice en ese momento. Puedes resumir las ideas principales, localizar menciones concretas o extraer vocabulario del idioma que estás aprendiendo. Las respuestas sobre el vídeo incluyen citas a los subtítulos que te permiten volver al momento correspondiente.

## Interfaz

### Escritorio

El **historial** se abre en la barra lateral izquierda. El **vídeo** ocupa el centro, con la línea de tiempo debajo del reproductor, y el **chat** queda a la derecha. Puedes arrastrar el separador para ajustar el ancho del chat.

<p align="center">
  <img src="assets/desktop_math_video_mockup.png" alt="YT Chat en escritorio con el vídeo, la selección del tramo y el chat" width="90%">
</p>

### Móvil

El selector inferior **Vídeo / Chat** cambia entre el reproductor con los controles del tramo y la conversación. Junto al selector, el botón **Abrir historial** despliega el panel lateral para recuperar otro chat.

<p align="center">
  <img src="assets/mobile_history_mockup.png" alt="Historial de conversaciones en el móvil" width="32%">
  <img src="assets/mobile_video_mockup.png" alt="Reproductor y selección del tramo en el móvil" width="32%">
  <img src="assets/mobile_chat_mockup.png" alt="Conversación sobre un vídeo en el móvil" width="32%">
</p>

### Funciones

- **Control del vídeo y del tramo.** Desde la línea de tiempo de YT Chat puedes mover el marcador de reproducción y ajustar el inicio y el fin del tramo de contexto. Arrastra los marcadores o usa los botones de ajuste.
- **Filtro inteligente.** Actívalo para buscar los subtítulos más relevantes dentro del tramo seleccionado. Debajo de la pregunta puedes consultar la búsqueda utilizada y desplegar los subtítulos recuperados.
- **Historial y etiquetas.** Inicia sesión con Google para recuperar tus conversaciones y filtrarlas por etiquetas.
- **Eliminar cuenta.** Desde el menú de perfil puedes borrar tu cuenta de YT Chat, sus sesiones, conversaciones, etiquetas y prompts guardados.
- **Prompts reutilizables.** Guarda instrucciones para tareas recurrentes o asigna un rol al chat, como tutor de idiomas para explicar vocabulario en contexto o profesor para aclarar un concepto con ejemplos.
- **Exportación a Markdown.** Copia o descarga una conversación para guardarla en tus notas.

## Demos

[desktop_demo.webm](https://github.com/user-attachments/assets/bde4de6d-9008-498f-be01-7aa07bdde0d3)

[mobile_demo.webm](https://github.com/user-attachments/assets/0d164318-3821-47a9-8a8a-8fc557ba7737)


## Tecnologías y arquitectura

| Componente | Función |
| --- | --- |
| **React y Vite** | Interfaz web y compilación del frontend. |
| **`react-markdown`, remark y KaTeX** | Formato Markdown y renderizado de fórmulas LaTeX en las respuestas del chat. |
| **Python, FastAPI, Pydantic y Uvicorn** | Implementación de la API, validación de datos y configuración, y servidor ASGI. |
| **Google Identity Services** | Inicio de sesión con una cuenta de Google. |
| **YouTube IFrame Player API** | Reproducción integrada y control de la posición del vídeo desde YT Chat. |
| **`yt-dlp`** | Extracción de metadatos y subtítulos de YouTube. |
| **OpenRouter** | Generación de respuestas con el modelo configurado y búsqueda web opcional. |
| **Gemini y LanceDB** | Embeddings y búsqueda híbrida de subtítulos para el Filtro inteligente. |
| **HTTPX** | Cliente HTTP asíncrono para las solicitudes a OpenRouter y Gemini y la descarga de subtítulos. |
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

Con Docker Compose, **Caddy** sirve los archivos del frontend y reenvía las peticiones a `/api` a **FastAPI**. El navegador accede a ambos servicios desde el mismo origen.

```mermaid
flowchart LR
    Web["Navegador"]
    Entry["Caddy"]
    Site["Frontend estático<br/>/srv/site/"]
    API["FastAPI<br/>api:8000"]
    DB[("PostgreSQL")]

    Web -->|"HTTP(S)"| Entry
    Entry -->|"Páginas y recursos estáticos"| Site
    Entry -->|"/api y /api/*"| API
    API -->|"SQLAlchemy y psycopg"| DB
```

### Cómo está implementado

React envía a FastAPI el enlace del vídeo y los cambios en el tramo seleccionado. La API obtiene los subtítulos con `yt-dlp` y guarda en PostgreSQL la transcripción y los datos del chat. Por defecto, FastAPI reúne los subtítulos del tramo y el historial de ese contexto. Con el **Filtro inteligente** activado, OpenRouter reformula la petición como consulta de búsqueda y FastAPI usa Gemini y LanceDB para recuperar los fragmentos más relevantes dentro del tramo. En ambos modos, OpenRouter genera la respuesta y FastAPI comprueba las citas frente a los subtítulos enviados al modelo. [Especificación del Filtro inteligente](docs/planning/features/transcript-rag.md)

| Documento | Qué encontrarás |
| --- | --- |
| [Arquitectura C4](docs/architecture/overview.md) | Punto de partida para recorrer el sistema desde la vista general hasta las funciones del código. |
| [Contexto del sistema](docs/architecture/c4/01-system-context.md) | Cómo intervienen Google, YouTube y OpenRouter en las acciones del usuario. |
| [Contenedores](docs/architecture/c4/02-containers.md) | Qué se ejecuta en el navegador y en el servidor, cómo enruta Caddy las peticiones y qué cambia entre entornos. |
| [Componentes](docs/architecture/c4/03-components.md) | Cómo colaboran React y FastAPI al crear un chat, cambiar los subtítulos, ajustar el tramo y gestionar el historial. |
| [Flujos de código](docs/architecture/c4/04-code-flows.md) | Rutas HTTP, contratos de datos y enlaces a las funciones que ejecutan cada operación. |
| [Inicio de sesión con Google](docs/architecture/google-authentication.md) | Cómo se verifica el token de Google y se crea, recupera y cierra la sesión de YT Chat. |
| [Backend en local y AWS](docs/architecture/backend.md) | Qué ocurre desde que llega una petición HTTP hasta que FastAPI ejecuta la lógica y accede a PostgreSQL. |
| [PostgreSQL y Alembic](docs/guides/postgresql-connection.md) | Cómo se configura la conexión, dónde se guardan los datos y cómo se aplican las migraciones. |

[Índice completo de la documentación](docs/README.md)

### Qué aporta YT Chat

Herramientas como **NotebookLM** están orientadas a reunir y consultar varias fuentes en un cuaderno. Al añadir un enlace de YouTube, NotebookLM importa la transcripción como fuente. Su flujo de trabajo permite elegir qué fuentes consultar y acotar la búsqueda al formular la pregunta. [Cómo se consultan las fuentes en NotebookLM](https://support.google.com/gemininotebook/answer/16215270?co=GENIE.Platform%3DDesktop&hl=es)

En YT Chat, **eliges el contexto de la pregunta desde el propio reproductor**. Si una explicación te genera una duda mientras ves el vídeo, marcas el inicio y el final del fragmento en la línea de tiempo y preguntas «¿por qué llega a esta conclusión?». La aplicación toma los subtítulos de ese tramo como fuente del vídeo. Así puedes formular la pregunta tal como te surge, con el fragmento ya seleccionado.

La filosofía del proyecto es **usar el modelo para aprender y analizar información manteniendo el control sobre qué se analiza y cómo se puede comprobar la respuesta**. Puedes seguir las citas para escuchar de nuevo lo que se dijo y retomar la conversación desde el historial. Los prompts guardados te permiten definir y reutilizar tus propias instrucciones, como pedir que el chat actúe como tutor de idiomas y explique el vocabulario en contexto, o que identifique los argumentos y ejemplos de una exposición.

### Limitaciones

La extracción depende de que el vídeo tenga una pista de subtítulos accesible. La cantidad de subtítulos que cabe en una consulta depende de su densidad, del historial y del límite de entrada configurado. Si el tramo supera ese límite, puedes acortarlo o activar el **Filtro inteligente** para enviar solo los fragmentos recuperados que quepan en el contexto. Al crear el índice, el filtro envía a Gemini fragmentos de la transcripción del vídeo completo. La búsqueda y las citas se limitan al tramo seleccionado.

## Instalación

### Configurar Google y OpenRouter

1. En **Google Auth Platform → Clients**, pulsa **Create client** y selecciona **Web application** en **Application type**. Añade `http://localhost` y `http://localhost:5173` a **Authorized JavaScript origins** y copia el ID del cliente. Si vas a publicar la aplicación, añade también el origen HTTPS que abrirás en el navegador. [Guía de inicio de sesión con Google](docs/guides/google-sign-in-local.md) · [Configuración del cliente OAuth en Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
2. En **OpenRouter**, selecciona el workspace que usarás, por ejemplo **Default**, y crea una clave en **API keys → Create**. Elige un modelo que admita salida estructurada mediante JSON Schema. Si tu plan incluye presupuestos por workspace, puedes configurarlos en **Settings → Budgets**. [Crear una clave](https://learn.openrouter.ai/courses/first-request/create-an-api-key) · [Presupuestos por workspace](https://learn.openrouter.ai/courses/openrouter-for-admins/set-up-workspaces)
3. Si vas a usar **Búsqueda web** en YT Chat, elige un modelo que admita llamadas a herramientas. En **Tools**, dentro de la configuración del workspace de OpenRouter, comprueba que **Web search** permita el motor **Parallel**. [Configuración de OpenRouter en el backend](apps/api/README.md#ejecutar-en-local) · [Herramientas de OpenRouter](https://openrouter.ai/tools)

### Preparar los archivos de entorno

Desde la raíz del repositorio, copia las plantillas si todavía no tienes los archivos.

```sh
test -f .env || cp .env.example .env
test -f apps/api/.env || cp apps/api/.env.example apps/api/.env
```

Configura estas variables en `apps/api/.env`. [Plantilla de la API](apps/api/.env.example)

| Variable | Valor |
| --- | --- |
| `WEB_ORIGIN` | Origen exacto que abrirás en el navegador, con protocolo y sin barra final. En local, usa `http://localhost:5173`. |
| `DATABASE_URL` | URL de PostgreSQL con el formato `postgresql+psycopg://{usuario}:{contraseña}@{host}:{puerto}/{base_de_datos}`. Para ejecutar FastAPI en tu equipo, la plantilla `apps/api/.env.example` incluye `postgresql+psycopg://ytchat:ytchat-local@localhost:5432/ytchat`. Si ejecutas toda la aplicación con `compose.local.yaml`, puedes omitir esta entrada del archivo de entorno local. Compose usa la URL completa definida en `environment`, que apunta a `db:5432`. |
| `GOOGLE_CLIENT_ID` | ID del cliente OAuth de Google. |
| `GOOGLE_ALLOWED_EMAILS`, `GOOGLE_ALLOWED_SUBJECTS` | Listas opcionales en formato JSON para limitar el acceso por dirección verificada de `@gmail.com` o por identificador de Google (`sub`). |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Clave de API e identificador del modelo, con el formato `proveedor/modelo`. |
| `GEMINI_API_KEY` | Clave de la API de Gemini, necesaria si vas a usar el Filtro inteligente. [Ajustes del filtro](apps/api/README.md#ejecutar-en-local) |
| `MODEL_CONTEXT_WINDOW` | Tamaño de la ventana de contexto documentada para el modelo elegido. |
| `MAX_CONTEXT_TOKENS`, `MAX_OUTPUT_TOKENS` | Presupuestos de entrada y salida. La suma de ambos debe caber en `MODEL_CONTEXT_WINDOW`. |
| `DAILY_USER_REQUESTS`, `DAILY_GLOBAL_REQUESTS` | Cuotas de generación por usuario y para toda la aplicación. Se reinician a medianoche UTC. |

En el `.env` de la raíz, puedes personalizar `POSTGRES_DATA_DIR` para el Compose local. `YTCHAT_PUBLIC_ORIGIN` y `CLOUDFLARE_TUNNEL_TOKEN` se usan al arrancar con Cloudflare Tunnel. [Plantilla de la raíz](.env.example) · [Configurar Cloudflare Tunnel](#cloudflare-tunnel)

## Ejecutar en local

Los dos modos requieren **Docker con Compose** en ejecución. Puedes levantar toda la aplicación en contenedores o ejecutar **FastAPI y Vite** en tu equipo y usar Docker solo para PostgreSQL. Cada modo guarda los datos de PostgreSQL por separado.

### Aplicación completa con Docker Compose

El archivo `compose.local.yaml` ejecuta FastAPI, Caddy y PostgreSQL. Por defecto, la base de datos guarda sus archivos en `.data/postgres`. Para elegir otra carpeta, indica una ruta absoluta o relativa a `compose.local.yaml` en `POSTGRES_DATA_DIR`. Si vienes de una instalación que usaba el volumen `ytchat-local_db`, exporta la base de datos anterior y restaura la copia en el nuevo contenedor.

Puedes omitir `DATABASE_URL` del archivo de entorno local. En `compose.local.yaml`, `environment` tiene prioridad sobre `env_file`, así que Compose ignora el valor de esa entrada si está presente y pasa al contenedor `api` la URL completa `postgresql+psycopg://ytchat:ytchat-local@db:5432/ytchat`. `db` es el nombre del servicio PostgreSQL en la red de Docker. Conserva el archivo de entorno local para cargar otras variables, como `OPENROUTER_API_KEY`.

Si tienes Vite abierto en el puerto `5173`, páralo antes de iniciar Caddy. Desde la raíz del repositorio, construye las imágenes, arranca PostgreSQL, aplica las migraciones e inicia la aplicación. La secuencia se detiene si falla algún paso.

```sh
docker compose -f compose.local.yaml build &&
docker compose -f compose.local.yaml up -d --wait db &&
docker compose -f compose.local.yaml run --rm api alembic upgrade head &&
docker compose -f compose.local.yaml up -d --wait --no-build
```

Abre [http://localhost:5173](http://localhost:5173). La ruta [`/api/ready`](http://localhost:5173/api/ready) devuelve `{"status":"ok"}` cuando la API puede consultar PostgreSQL.

Para ver el estado de los servicios, consultar los registros o detener la aplicación conservando los datos, usa el comando correspondiente.

```sh
docker compose -f compose.local.yaml ps
docker compose -f compose.local.yaml logs --tail=100 api caddy db
docker compose -f compose.local.yaml down
```

### API y frontend en tu equipo, PostgreSQL en Docker

Además de Docker Compose, necesitas **Python 3.12, 3.13 o 3.14**, **`uv`** y **Node.js 22.12 o posterior** con npm.

En este modo, FastAPI usa `DATABASE_URL` del archivo de entorno local. El valor de `apps/api/.env.example` apunta a `localhost:5432`, el puerto que se publica por defecto en tu equipo.

Desde la raíz del repositorio, arranca PostgreSQL, instala las dependencias de la API, aplica las migraciones y ejecuta FastAPI.

```sh
cd apps/api
docker compose -f compose.db.yaml up -d --wait
uv sync --locked
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8001
```

En otra terminal, desde la raíz del repositorio, arranca Vite.

```sh
cd apps/web
npm ci
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173) y comprueba la conexión con la base de datos en [`/api/ready`](http://localhost:5173/api/ready). [Guía de PostgreSQL y Alembic](docs/guides/postgresql-connection.md)

#### Acceder desde otro dispositivo con ngrok y Vite

Para iniciar sesión desde otro dispositivo, usa un dominio HTTPS registrado en el cliente de Google. Las IP privadas de la red local quedan fuera de los orígenes admitidos por Google. [Reglas de Google para los orígenes](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow#javascript-origin-validation-rules)

Con ngrok instalado y configurado, abre un túnel al puerto de Vite en otra terminal.

```sh
ngrok http http://127.0.0.1:5173
```

Copia la URL HTTPS que aparece en **Forwarding**. Añádela a **Authorized JavaScript origins** en el cliente OAuth de Google y ponla en `WEB_ORIGIN` en `apps/api/.env`, sin barra final. Reinicia FastAPI. Desde `apps/web`, sustituye el dominio del ejemplo por el de tu túnel, sin `https://`, y arranca Vite con este comando en lugar de `npm run dev`.

```sh
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=mi-app.ngrok-free.dev \
  npm exec -- vite --host 127.0.0.1 --port 5173 --strictPort
```

Abre la URL de **Forwarding** en el navegador del dispositivo que quieras usar. Cuando termines, detén ngrok, restaura `WEB_ORIGIN=http://localhost:5173` y vuelve a arrancar FastAPI y Vite. [Guía de acceso desde otro dispositivo con ngrok](docs/guides/ngrok-mobile-access.md)

## Despliegue

### Cloudflare Tunnel

Combina `compose.local.yaml` con `compose.cloudflare.yaml` para servir la aplicación en un dominio HTTPS sin abrir puertos entrantes. El archivo adicional ejecuta `cloudflared` en la red de Docker y configura el origen público de la API. [Documentación de Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/)

La API sigue usando el `DATABASE_URL` definido en `compose.local.yaml`, con destino `db:5432`. Puedes omitir esa entrada del archivo de entorno local también con el túnel activo.

1. En Cloudflare, ve a **Networking → Tunnels** y pulsa **Create Tunnel**. Selecciona **Docker** en **Setup Environment** y copia el valor que aparece después de `--token` en el comando de **Install and Run**.
2. Guarda el token y el origen público en el `.env` de la raíz. Escribe el origen con `https://` y sin barra final.

   ```dotenv
   YTCHAT_PUBLIC_ORIGIN=https://chat.midominio.es
   CLOUDFLARE_TUNNEL_TOKEN=pega_aquí_el_token
   ```

3. Registra ese origen en **Authorized JavaScript origins** del cliente OAuth de Google. Con el túnel activo, Compose usa `YTCHAT_PUBLIC_ORIGIN` como `WEB_ORIGIN` y puedes conservar el valor de localhost en `apps/api/.env`.
4. Sigue los pasos de [Docker Compose](#aplicación-completa-con-docker-compose) para construir las imágenes, arrancar PostgreSQL y aplicar las migraciones. Ejecuta este comando como último paso, en lugar del arranque con el archivo base.

   ```sh
   docker compose -f compose.local.yaml -f compose.cloudflare.yaml up -d --wait --no-build
   ```

5. Cuando Cloudflare detecte el conector, abre **Routes → Add route** y selecciona **Published application**. Introduce el dominio elegido en **Hostname** y `http://caddy:80` en **Service URL**. En **HTTP Host Header**, escribe `localhost`, el host que espera Caddy. [Rutas de aplicaciones publicadas](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) · [Parámetros de origen](https://developers.cloudflare.com/tunnel/configuration/)
6. Abre `https://chat.midominio.es/api/ready` y comprueba que devuelve `{"status":"ok"}`. Después, abre la aplicación e inicia sesión con Google. Si el dominio no responde, consulta los registros de `cloudflared`.

   ```sh
   docker compose -f compose.local.yaml -f compose.cloudflare.yaml logs --tail=100 cloudflared
   ```

Si ejecutas `cloudflared` directamente en el equipo, arranca la aplicación con `compose.local.yaml` y configura el origen HTTPS en `WEB_ORIGIN` dentro de `apps/api/.env`. En Cloudflare, usa `http://127.0.0.1:5173` en **Service URL** y `localhost` en **HTTP Host Header**.

Si quieres volver a localhost y has arrancado el conector con Compose, ejecuta estos comandos antes de retirar el token y el origen público del `.env`. Ambas configuraciones usan el mismo directorio de datos de PostgreSQL.

```sh
docker compose -f compose.local.yaml -f compose.cloudflare.yaml rm --stop --force cloudflared
docker compose -f compose.local.yaml up -d --wait
```

### Desplegar en AWS

En **EC2**, usa `docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env`. Ese archivo de Compose ejecuta FastAPI y Caddy. Define `DATABASE_URL` en `/etc/yt-chat/api.env` con el endpoint de **RDS**. Compose carga ese valor en el contenedor `api`. [Guía de despliegue en AWS](docs/guides/aws-deployment.md)

## Añadir cookies para yt-dlp

De forma predeterminada, la API consulta YouTube de forma anónima. Si quieres que `yt-dlp` utilice una sesión autenticada, exporta las cookies de `youtube.com` en formato **Netscape**. Desde la raíz del repositorio, guárdalas como `secrets/youtube.cookies.txt`.

```sh
install -d -m 700 secrets
install -m 600 /ruta/al/archivo-exportado.txt secrets/youtube.cookies.txt
```

Docker Compose monta `secrets/` en **modo de solo lectura** tanto en local como en EC2. Si ejecutas FastAPI directamente desde `apps/api`, añade `YOUTUBE_COOKIES_FILE=../../secrets/youtube.cookies.txt` a `apps/api/.env`. La carpeta `secrets/` está excluida de Git y queda fuera del contexto de construcción de las imágenes. [Exportar una sesión de YouTube](docs/guides/aws-deployment.md#exportar-la-sesión-de-youtube) · [Configurar las cookies en EC2](docs/guides/aws-deployment.md#activar-la-sesión-de-youtube-en-la-api)
