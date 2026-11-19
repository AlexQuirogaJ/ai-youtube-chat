# Backend de YT Chat en local y en AWS

**Estado:** FastAPI está implementado en `apps/api`. Uvicorn ejecuta la aplicación en local y Mangum la adapta a los eventos de API Gateway en una sola Lambda. El despliegue en AWS sigue pendiente. [Arranque, configuración y contrato](../../apps/api/README.md)

## Recorrido de una petición

React pide `fetch('/api/chats')` en ambos entornos. El navegador usa el dominio y el puerto desde los que se cargó la página.

```text
Local   Navegador → Vite :5173 → Uvicorn :8000 → FastAPI → PostgreSQL local
AWS     Navegador → CloudFront → API Gateway → Lambda con FastAPI → PostgreSQL
```

- **En local**, Vite reenvía `/api` al proceso de Uvicorn conservando la ruta. PostgreSQL puede ejecutarse en Docker Compose. [Proxy de Vite](https://vite.dev/config/server-options.html#server-proxy)
- **En AWS**, el *behavior* `/api/*` de CloudFront apunta a API Gateway. El *behavior* predeterminado sirve React desde S3. FastAPI recibe la misma ruta `GET /api/chats`. [Enrutamiento y protecciones en AWS](aws-deployment.md#enrutamiento-http-en-aws)
- **Para consultar los chats**, FastAPI valida la sesión y consulta PostgreSQL por el ID interno de la cuenta. El driver abre la conexión SQL con la configuración de su entorno. [Conexión a PostgreSQL](../guides/postgresql-connection.md) · [Cuenta e historial](../planning/features/account-history.md)

## Entrada de la aplicación

```text
apps/api/
├── app/
│   ├── main.py            # Crea la aplicación FastAPI
│   ├── lambda_handler.py  # Envuelve la misma app con Mangum
│   ├── config.py          # Carga la configuración del entorno
│   ├── routes/            # Sesión, vídeos, chats y turnos
│   ├── db.py              # Conexiones PostgreSQL
│   ├── transcripts.py     # yt-dlp y subtítulos temporizados
│   └── generation.py      # Contexto y OpenRouter
├── migrations/            # Migraciones versionadas de Alembic
└── tests/                 # Pruebas de API y persistencia
```

FastAPI autoriza cada operación y aplica el rango seleccionado al construir el contexto de la pregunta. Antes de llamar al modelo, reserva cuota en una transacción corta de PostgreSQL. Al completar la generación, guarda el turno con su rango y sus citas. Las migraciones se ejecutan en un paso explícito de desarrollo o despliegue, fuera de la atención de peticiones. [Recorrido de vídeo y pregunta](video-question-flow.md) · [Persistencia SQL](relational-data.md)

Empezaría con **una Lambda para toda la API**. Si la extracción con yt-dlp o la generación necesitan más tiempo del que permite una petición HTTP, movería esa operación a un trabajador asíncrono. La API devolvería un identificador de operación y React consultaría su estado. Una segunda Lambda sería una opción para ese trabajador.

## Orden para comprobarlo

1. **Conectar React con FastAPI.** Comprobar que `/api/health` responde desde Vite y desde una Lambda de desarrollo.
2. **Probar la persistencia.** Iniciar sesión, crear un chat y recuperarlo tras recargar. Ejecutar en local con PostgreSQL y dobles de Google, yt-dlp y el modelo para las pruebas automatizadas. [Prueba con Google real en local](../guides/google-sign-in-local.md)
3. **Probar el despliegue.** Usar `sam local start-api` para comprobar el empaquetado y el handler. En AWS, verificar la conexión real a PostgreSQL, la salida a Internet y cuánto tardan yt-dlp y la generación. [Pruebas locales con AWS SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/using-sam-cli-local-start-api.html)
