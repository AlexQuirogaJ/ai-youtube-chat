# Backend de YT Chat en local y en AWS

Uvicorn ejecuta FastAPI desde `apps/api` en local y en EC2. [Arranque, configuración y contrato](../../apps/api/README.md)

## Recorrido de una petición

React pide `fetch('/api/chats')` en ambos entornos. El navegador usa el dominio y el puerto desde los que se cargó la página.

```text
Local   Navegador → Vite :5173 → Uvicorn :8001 → FastAPI → PostgreSQL local
AWS     Navegador → Cloudflare → Caddy en EC2 → Uvicorn con FastAPI → PostgreSQL en RDS
```

- **En local**, Vite reenvía `/api` al proceso de Uvicorn conservando la ruta. PostgreSQL puede ejecutarse en Docker Compose. [Proxy de Vite](https://vite.dev/config/server-options.html#server-proxy)
- **En AWS**, Caddy sirve React y reenvía `/api/*` a Uvicorn. FastAPI recibe la misma ruta `GET /api/chats`. [Guía de despliegue en AWS](../guides/aws-deployment.md)
- **Para consultar los chats**, FastAPI valida la sesión y consulta PostgreSQL por el ID interno de la cuenta. El driver abre la conexión SQL con la configuración de su entorno. [Conexión a PostgreSQL](../guides/postgresql-connection.md) · [Cuenta e historial](../planning/features/account-history.md)

## Entrada de la aplicación

```text
apps/api/
├── app/
│   ├── main.py            # Crea la aplicación FastAPI
│   ├── config.py          # Carga la configuración del entorno
│   ├── routes/            # Sesión, vídeos, chats y turnos
│   ├── db.py              # Conexiones PostgreSQL
│   ├── transcripts.py     # yt-dlp y subtítulos temporizados
│   ├── rag.py             # Gemini y búsqueda híbrida en LanceDB
│   └── generation.py      # Contexto y OpenRouter
├── migrations/            # Migraciones versionadas de Alembic
└── tests/                 # Pruebas de API y persistencia
```

FastAPI autoriza cada operación y aplica el rango seleccionado al construir el contexto de la pregunta. Antes de llamar al modelo, reserva cuota en una transacción corta de PostgreSQL. Al completar la generación, guarda el turno con su rango y sus citas. Las migraciones se ejecutan en un paso explícito de desarrollo o despliegue, fuera de la atención de peticiones. [Recorrido de vídeo y pregunta](video-question-flow.md) · [Persistencia SQL](relational-data.md)

Con RAG activo, FastAPI selecciona la evidencia fuera de la transacción de admisión con Gemini y LanceDB. El límite de 1 GB de la caché se comparte entre las peticiones del mismo proceso. [RAG](../planning/features/transcript-rag.md)

## Orden para comprobarlo

1. **Conectar React con FastAPI.** Comprobar que `/api/health` responde desde Vite y Caddy.
2. **Probar la persistencia.** Iniciar sesión, crear un chat y recuperarlo tras recargar. Ejecutar en local con PostgreSQL y dobles de Google, yt-dlp y el modelo para las pruebas automatizadas. [Prueba con Google real en local](../guides/google-sign-in-local.md)
3. **Probar el despliegue.** Usar Docker Compose para comprobar el arranque. En EC2, verificar la conexión real a PostgreSQL, la salida a Internet y cuánto tardan yt-dlp y la generación. [Arranque con Docker Compose](../../README.md#aplicación-completa-con-docker-compose)
