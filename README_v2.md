# YT Chat

Conversa sobre vídeos de YouTube usando los subtítulos del tramo que selecciones. Inicia sesión con Google para recuperar tus chats, etiquetas y prompts guardados.

[Documentación del proyecto](docs/README.md) · [Arquitectura C4](docs/architecture/overview.md)

## Ejecutar en local

Los dos modos necesitan Docker en ejecución y usan `apps/api/.env`. Desde la raíz del repositorio, crea el archivo si aún no existe.

```sh
test -f apps/api/.env || cp apps/api/.env.example apps/api/.env
```

**Para acceder por localhost**, pon `WEB_ORIGIN=http://localhost:5173` en `apps/api/.env` y abre la app en esa misma URL. Si el origen del navegador difiere de `WEB_ORIGIN`, acciones como cerrar sesión devuelven `403 invalid_origin`.

Configura `GOOGLE_CLIENT_ID` para iniciar sesión y `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` y `MODEL_CONTEXT_WINDOW` para generar respuestas. [Configurar Google en local](docs/guides/google-sign-in-local.md) · [Configurar OpenRouter](apps/api/README.md#ejecutar-en-local)

### Cookies de YouTube opcionales

Para que la API consulte YouTube con una sesión autenticada, exporta las cookies de `youtube.com` en formato Netscape. Desde la raíz del repositorio, crea la carpeta `secrets/` y guarda el archivo con el nombre exacto `youtube.cookies.txt`.

```sh
install -d -m 700 secrets
install -m 600 /ruta/al/archivo-exportado.txt secrets/youtube.cookies.txt
```

Docker Compose monta la carpeta automáticamente en modo de solo lectura, tanto en local como en EC2. Si ejecutas FastAPI directamente desde `apps/api`, añade `YOUTUBE_COOKIES_FILE=../../secrets/youtube.cookies.txt` a `apps/api/.env`. Cuando falta el archivo, la API consulta YouTube de forma anónima. `secrets/` está excluida de Git y de la imagen de Docker. [Exportar la sesión de YouTube](docs/guides/aws-deployment.md#exportar-la-sesión-de-youtube) · [Guardar y renovar las cookies en EC2](docs/guides/aws-deployment.md#activar-la-sesión-de-youtube-en-la-api)

### API y frontend en tu equipo, PostgreSQL en Docker

Necesitas Docker Compose, Python 3.13, `uv` y Node.js 22.12 o posterior con npm. FastAPI y Vite se ejecutan directamente en tu equipo.

#### Backend · FastAPI y PostgreSQL

Desde la raíz del repositorio, entra en `apps/api` y arranca PostgreSQL.

```sh
cd apps/api
docker compose -f compose.db.yaml up -d --wait
```

FastAPI lee `DATABASE_URL` de `apps/api/.env` y se conecta a `localhost:5432` por defecto. En la misma terminal, instala las dependencias, aplica las migraciones y arranca FastAPI.

```sh
uv sync --locked
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Consulta la [guía de PostgreSQL y Alembic](docs/guides/postgresql-connection.md) para entender la URL de conexión, el volumen de Docker y las migraciones.

#### Frontend · React y Vite

En una segunda terminal, desde la raíz del repositorio, arranca React.

```sh
cd apps/web
npm ci
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173). Para comprobar que la API tiene acceso a PostgreSQL a través de Vite, abre [http://localhost:5173/api/ready](http://localhost:5173/api/ready).

#### Acceder desde otro dispositivo de la red local

Mantén FastAPI en `127.0.0.1:8001`. Vite reenvía las peticiones a `/api` desde el mismo equipo. Arranca el frontend desde `apps/web` con este comando en lugar de `npm run dev`.

```sh
npm exec -- vite --host 0.0.0.0 --port 5173 --strictPort
```

Desde un móvil u otro equipo de la misma red, abre `http://IP-DEL-ORDENADOR:5173`, por ejemplo `http://192.168.1.50:5173`. Añade `/api/health` a la URL para comprobar que el frontend también llega a FastAPI.

Para iniciar sesión con Google desde la red local, sirve el frontend y `/api` bajo un mismo nombre de dominio con HTTPS. Configura ese origen exacto, con el puerto si corresponde, en `WEB_ORIGIN` en `apps/api/.env` y en **Orígenes autorizados de JavaScript** del cliente de Google. La IP de la red por HTTP sirve para comprobar la conexión. [Reglas de Google para los orígenes](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow#javascript-origin-validation-rules)

### Aplicación completa con Docker Compose

El archivo `compose.local.yaml` ejecuta FastAPI, Caddy y PostgreSQL. Caddy sirve el frontend y la API se conecta a PostgreSQL en `db:5432` dentro de la red de Docker.

PostgreSQL guarda sus datos en `.data/postgres` dentro del repositorio. Para elegir otra carpeta, configura `POSTGRES_DATA_DIR` en el `.env` de la raíz a partir de [.env.example](.env.example). Puedes usar una ruta absoluta o una ruta relativa a `compose.local.yaml`.

Si ya usabas este Compose con el volumen `ytchat-local_db`, los datos existentes siguen en ese volumen. Para seguir usándolos, exporta la base antes de arrancar con la nueva carpeta y restaura la copia en el nuevo contenedor.

Si tienes Vite abierto en el puerto `5173`, páralo antes de iniciar Caddy. Desde la raíz del repositorio, ejecuta estos comandos en orden. Si alguno falla, corrige el error antes de continuar.

1. Construye las imágenes.

   ```sh
   docker compose -f compose.local.yaml build
   ```

2. Arranca PostgreSQL.

   ```sh
   docker compose -f compose.local.yaml up -d --wait db
   ```

3. Aplica las migraciones.

   ```sh
   docker compose -f compose.local.yaml run --rm api alembic upgrade head
   ```

4. Levanta todos los servicios.

   ```sh
   docker compose -f compose.local.yaml up -d --wait --no-build
   ```

Abre [http://localhost:5173](http://localhost:5173). El endpoint [`/api/ready`](http://localhost:5173/api/ready) devuelve `{"status":"ok"}` si FastAPI se conecta a PostgreSQL.

Desde la raíz, puedes consultar el estado y los logs, o parar los contenedores conservando los datos.

```sh
docker compose -f compose.local.yaml ps
docker compose -f compose.local.yaml logs --tail=100 api caddy db
docker compose -f compose.local.yaml down
```

Cada modo almacena los datos de PostgreSQL por separado.

### Ejecutar en local con ngrok

Ngrok da a la app local una URL pública HTTPS para probarla desde el móvil, incluido el inicio de sesión con Google. El túnel apunta al puerto `5173`, donde Vite o Caddy sirven el frontend y reenvían `/api` a FastAPI. Instala ngrok y configura el token de tu cuenta si aún no lo has hecho. [Instalación y configuración de ngrok](docs/guides/ngrok-mobile-access.md#1-instalar-ngrok-y-localizar-tu-dominio)

#### Con Vite

Abre el túnel en otra terminal y déjalo en marcha.

```sh
ngrok http http://127.0.0.1:5173
```

Copia la URL HTTPS de **Forwarding**, ponla en `WEB_ORIGIN` en `apps/api/.env` sin barra final y añade el mismo origen a **Orígenes de JavaScript autorizados** del cliente OAuth de Google. Arranca o reinicia FastAPI. Luego, desde `apps/web`, usa este comando en lugar de `npm run dev`, sustituyendo el ejemplo por el dominio del túnel sin `https://`.

```sh
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=mi-app.ngrok-free.dev \
  npm exec -- vite --host 127.0.0.1 --port 5173 --strictPort
```

#### Con Docker Compose

Desde la raíz del repositorio, abre el túnel con el encabezado `Host` que espera Caddy.

```sh
ngrok http http://127.0.0.1:5173 --host-header=localhost
```

Configura `WEB_ORIGIN` y el origen de Google con la URL HTTPS de **Forwarding**, igual que con Vite. Si Compose ya está en marcha, aplica el cambio de `apps/api/.env` desde la raíz.

```sh
docker compose -f compose.local.yaml up -d --wait api
```

Abre la URL de **Forwarding** en el navegador. Puedes añadir `/api/ready` para comprobar la conexión con la API y PostgreSQL. Para volver a localhost, detén ngrok con `Ctrl+C`, restaura `WEB_ORIGIN=http://localhost:5173` y reinicia FastAPI o ejecuta de nuevo el comando de Compose.

## Desplegar en un servidor local con Cloudflare Tunnel

Combina `compose.local.yaml` con `compose.cloudflare.yaml`. El segundo archivo añade `cloudflared` a la misma red de Docker y configura FastAPI para el dominio público. Cloudflare sirve HTTPS y el conector reenvía el tráfico a Caddy por la red interna. Caddy sirve la web y `/api` bajo el mismo dominio. El túnel usa conexiones salientes, así que puedes mantener cerrados los puertos entrantes del router. [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/)

1. Con el dominio gestionado en Cloudflare, abre **Networking → Tunnels**, crea un túnel y selecciona **Docker**. Copia el valor que aparece después de `--token` en el comando de **Install and Run**. Puedes obtenerlo mientras Cloudflare muestra **No connection detected yet**. Docker Compose arrancará el conector en el paso 4.
2. En el `.env` de la raíz del repositorio, guarda el token y escribe el origen HTTPS que vas a publicar. Puedes elegir el hostname ahora y crear su ruta después de conectar el túnel. Escribe el origen sin barra final.

   ```dotenv
   YTCHAT_PUBLIC_ORIGIN=https://chat.midominio.es
   CLOUDFLARE_TUNNEL_TOKEN=pega_aquí_el_token
   ```

3. Añade el mismo origen HTTPS en **Orígenes autorizados de JavaScript** del cliente OAuth que corresponde a `GOOGLE_CLIENT_ID`. En este modo, Compose toma `WEB_ORIGIN` de `YTCHAT_PUBLIC_ORIGIN`, por lo que puedes conservar el valor para localhost en `apps/api/.env`. [Configurar el inicio de sesión con Google](docs/guides/google-sign-in-local.md)
4. Desde la raíz, prepara `apps/api/.env` y ejecuta los pasos de construcción y migración de [Aplicación completa con Docker Compose](#aplicación-completa-con-docker-compose). Usa este comando para el último paso, el arranque de todos los servicios.

   ```sh
   docker compose -f compose.local.yaml -f compose.cloudflare.yaml up -d --wait --no-build
   ```

5. Cuando Cloudflare detecte el conector, pulsa **Continue**. En **Routes**, añade una ruta **Published application** con el hostname del paso 2, por ejemplo `chat.midominio.es`, y el servicio `http://caddy:80`. En **Additional application settings → HTTP**, configura **HTTP Host Header** como `localhost`, que es el hostname que espera Caddy. [Configuración de la ruta y sus opciones de origen](https://developers.cloudflare.com/tunnel/platform/changelog/#2026-08-18)
6. Abre `https://chat.midominio.es/api/ready` y comprueba que devuelve `{"status":"ok"}`. Después, abre la web e inicia sesión con Google. Si Cloudflare sigue esperando al conector o el dominio no responde, consulta los logs del conector.

   ```sh
   docker compose -f compose.local.yaml -f compose.cloudflare.yaml logs --tail=100 cloudflared
   ```

Para volver al modo localhost, retira el contenedor del túnel y arranca con el archivo base. Ambas configuraciones usan el mismo directorio de datos de PostgreSQL.

```sh
docker compose -f compose.local.yaml -f compose.cloudflare.yaml rm --stop --force cloudflared
docker compose -f compose.local.yaml up -d --wait
```

## Desplegar en AWS

En EC2, usa `docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env`. Este archivo levanta FastAPI y Caddy, usa PostgreSQL en RDS y carga la configuración de la API desde `/etc/yt-chat/api.env`. [Guía de despliegue en AWS](docs/guides/aws-deployment.md)
