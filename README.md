# YT Chat

Conversa sobre vídeos de YouTube usando los subtítulos del tramo que selecciones. Inicia sesión con Google para recuperar tus chats, etiquetas y prompts guardados.

## Ejecutar en local

Necesitas Docker con Compose, Python 3.13, `uv` y Node.js 22.12 o posterior con npm.

### Backend · FastAPI y PostgreSQL

En una terminal, desde la raíz del repositorio, prepara el archivo de configuración y arranca PostgreSQL.

```sh
cd apps/api
cp -n .env.example .env
docker compose up -d --wait
```

En `apps/api/.env`, configura `GOOGLE_CLIENT_ID` y conserva `WEB_ORIGIN=http://localhost:5173`. Para generar respuestas, configura también `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` y `MODEL_CONTEXT_WINDOW`. [Configurar el cliente web de Google](docs/guides/google-sign-in-local.md) · [Configurar OpenRouter](apps/api/README.md#ejecutar-en-local)

En la misma terminal, instala las dependencias, aplica las migraciones y arranca FastAPI.

```sh
uv sync --locked
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Consulta la [guía de PostgreSQL y Alembic](docs/guides/postgresql-connection.md) para entender la URL de conexión, el volumen de Docker y las migraciones.

### Frontend · React y Vite

En una segunda terminal, desde la raíz del repositorio, arranca React.

```sh
cd apps/web
npm ci
npm run dev
```

Abre [http://localhost:5173](http://localhost:5173). Para comprobar que la API tiene acceso a PostgreSQL a través de Vite, abre [http://localhost:5173/api/ready](http://localhost:5173/api/ready).

### Acceder desde otro dispositivo de la red local

Mantén FastAPI en `127.0.0.1:8001`. Vite reenvía las peticiones a `/api` desde el mismo equipo. Arranca el frontend desde `apps/web` con este comando en lugar de `npm run dev`.

```sh
npm exec -- vite --host 0.0.0.0 --port 5173 --strictPort
```

Desde un móvil u otro equipo de la misma red, abre `http://IP-DEL-ORDENADOR:5173`, por ejemplo `http://192.168.1.50:5173`. Añade `/api/health` a la URL para comprobar que el frontend también llega a FastAPI.

Para iniciar sesión con Google desde la red local, sirve el frontend y `/api` bajo un mismo nombre de dominio con HTTPS. Configura ese origen exacto, con el puerto si corresponde, en `WEB_ORIGIN` en `apps/api/.env` y en **Orígenes autorizados de JavaScript** del cliente de Google. La IP de la red por HTTP sirve para comprobar la conexión. [Reglas de Google para los orígenes](https://developers.google.com/identity/protocols/oauth2/javascript-implicit-flow#javascript-origin-validation-rules)

También puedes usar un túnel HTTPS para probar el inicio de sesión desde el móvil. [Guía de ngrok](docs/guides/ngrok-mobile-access.md)

Consulta el [índice de documentación](docs/README.md) para conocer la arquitectura y el plan de despliegue.
