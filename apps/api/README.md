# Backend de YT Chat

FastAPI usa PostgreSQL con SQLAlchemy y psycopg. La aplicación se ejecuta con Uvicorn en local y en EC2.

## Ejecutar en local

Requisitos: Python 3.13, uv, Docker Compose y Node.js 22 para el extractor de YouTube. Desde la raíz del repositorio:

```sh
cd apps/api
docker compose -f compose.db.yaml up -d --wait
cp -n .env.example .env
uv sync --locked
uv run alembic upgrade head
uv run uvicorn app.main:app --host 127.0.0.1 --port 8001
```

Consulta `http://127.0.0.1:8001/api/docs` para explorar la API, o pide `/api/health` para comprobar FastAPI y `/api/ready` para comprobar la conexión a PostgreSQL. Vite reenvía `/api` desde el navegador. Si sirves la web en otro origen, ajusta `WEB_ORIGIN` al origen exacto.

Para probar el login, configura `GOOGLE_CLIENT_ID` y abre el frontend en `http://localhost:5173`. La API entrega el ID público y el nonce al preparar el botón de Google. Las peticiones que modifican datos requieren el encabezado `Origin` configurado. Para limitar el inicio de sesión, configura `GOOGLE_ALLOWED_EMAILS` con un array JSON de direcciones `@gmail.com` o `GOOGLE_ALLOWED_SUBJECTS` con un array JSON de identificadores `sub` de Google. Si configuras ambas listas, basta con que coincida el `sub` o el correo verificado. Con ambas listas vacías, se admite cualquier cuenta de Google que complete el inicio de sesión. [Flujo de login](../../docs/architecture/google-authentication.md)

La generación se habilita con `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` y `MODEL_CONTEXT_WINDOW`. Escoge un modelo con salida estructurada JSON y un proveedor compatible con `data_collection=deny`. El presupuesto de entrada por defecto (`MAX_CONTEXT_TOKENS=150000`) está dimensionado para unas 10.000 palabras de subtítulos. Se estima a partir de los bytes UTF-8 de la solicitud completa más un margen para el formato del modelo. La cantidad de palabras que cabe depende del idioma, la segmentación y el historial. Con la reserva de salida por defecto, `MODEL_CONTEXT_WINDOW` debe ser de al menos 153.500 tokens. El backend rechaza el contexto excesivo y conserva el turno cuando el proveedor falla. Las cuotas se reinician a medianoche UTC. [Configuración de ejemplo](.env.example)

OpenRouter selecciona automáticamente un proveedor compatible. En un workspace con **BYOK-only routing**, la selección automática se limita a las claves propias elegibles. Para fijar un proveedor concreto, rellena `OPENROUTER_PROVIDER` (por ejemplo, `google-ai-studio`). Si el modelo o las políticas del workspace impiden encontrar un proveedor, el turno se guarda como fallido con el código `generation_route_unavailable`. [Claves de proveedor por workspace](https://openrouter.ai/docs/guides/features/workspaces/overview)

Al activar «Búsqueda web», el chat genera la respuesta del vídeo y el complemento externo en dos peticiones en paralelo, con una búsqueda web por turno. Solo la respuesta del vídeo admite citas a los subtítulos. La búsqueda usa Parallel en modo `basic` (predeterminado), que admite consultas en varios idiomas. Para seleccionar el modo de menor coste, añade `OPENROUTER_PARALLEL_MODE=fast` al entorno del backend. El modelo debe admitir llamadas a herramientas y el workspace debe permitir Parallel. Las referencias externas se guardan con el turno y aparecen bajo «Fuentes web». [Búsqueda web de OpenRouter](https://openrouter.ai/docs/guides/features/server-tools/web-search#parallel)

El interruptor «Filtro inteligente» usa Gemini para los embeddings y LanceDB para la búsqueda híbrida, con una ponderación del 60 % para la similitud vectorial y del 40 % para BM25. Configura `GEMINI_API_KEY` en el `.env` de la API. `GEMINI_EMBEDDING_MODEL` permite cambiar el modelo y usa `gemini-embedding-001` por defecto. `RAG_CHUNK_SECONDS` fija la duración objetivo de cada fragmento (15 segundos) y `RAG_MAX_RESULTS` fija el máximo recuperado por pregunta (20 fragmentos). `RAG_CACHE_MAX_BYTES` limita la caché por proceso a 1 GB y `RAG_TIMEOUT` fija en 45 segundos el presupuesto de recuperación. La primera indexación envía a Gemini los fragmentos del vídeo completo. La búsqueda y las citas se restringen al tramo de cada turno. [Especificación de RAG](../../docs/planning/features/transcript-rag.md)

Antes de recuperar subtítulos, el modelo de OpenRouter reformula la pregunta o el prompt guardado en una consulta breve en el idioma de la pista, usando únicamente la petición y el idioma. Si la reformulación falla o supera cinco segundos, la búsqueda usa la entrada original. El turno devuelve `rag_search` con la consulta utilizada y los subtítulos que pasaron el filtro de contexto. El chat muestra la consulta debajo de la pregunta y permite desplegar esos subtítulos.

La pista inicial es la manual del idioma original cuando se puede identificar. Después se prefiere una pista en inglés, primero manual y luego automática. Si tampoco hay una pista en inglés, se elige otra disponible. Las transcripciones versionadas se guardan en PostgreSQL una vez por vídeo y versión. Cambiar la pista del chat actualiza el contexto para las siguientes preguntas y conserva la fuente de cada respuesta anterior. Los chats pueden descargar la transcripción activa en TXT. Al borrar un chat se conservan la fuente compartida, el registro idempotente y los contadores. La caducidad de fuentes queda pendiente de definir.

## Contrato HTTP

Los errores funcionales usan `{"detail":{"code":"..."}}`. Para listas, usa `limit` y `offset`. El resultado incluye `items` y `next_offset`.

| Operación | Rutas y datos |
| --- | --- |
| Sesión | `POST /api/auth/google/challenge`, `POST /api/auth/google` con `credential`, `GET /api/auth/me` y `POST /api/auth/logout` |
| Eliminar cuenta | `DELETE /api/auth/me` borra la cuenta autenticada, sus chats y sus datos asociados. Cierra todas sus sesiones y devuelve `204` |
| Chats | `POST /api/chats` con `url`, `GET /api/chats`, `GET /api/chats/{id}` y `DELETE /api/chats/{id}` |
| Rango | `PATCH /api/chats/{id}/range` con `start` y `end` en segundos. Devuelve el chat con su `context_version` vigente |
| Subtítulos | `GET /api/chats/{id}/subtitles` lista las pistas manuales y automáticas de origen. `PATCH /api/chats/{id}/subtitles` con `language` y `kind` cambia la pista activa. `POST /api/chats/{id}/subtitles/refresh` vuelve a descargar la pista activa de YouTube y actualiza la lista de pistas |
| Tags | `GET /api/tags`, `PUT /api/chats/{id}/tags` con `tags` como lista de nombres, y filtro `tag_id` repetible en `GET /api/chats` |
| Transcripción | `GET /api/chats/{id}/transcript` devuelve la fuente completa. Añade `download=true` para descargarla |
| Prompts | `GET /api/prompts?q=...`, `POST /api/prompts`, y `GET`, `PUT` y `DELETE` en `/api/prompts/{id}`. Crear y editar reciben `title` e `instructions` |
| Turnos | `GET`, `POST` y `DELETE` en `/api/chats/{id}/turns`. El envío lleva `operation_id` (UUID), `context_version` y `question`, `prompt_id` o ambos. `use_rag: true` activa RAG para ese turno. Por defecto está desactivado |
| Recuperación | `GET /api/chats/{id}/operations/{operation_id}`. Devuelve `202` mientras el turno está pendiente y `200` cuando termina |
| Consumo | `GET /api/usage` incluye límites, consumo y hora de reinicio |

El primer envío espera el resultado y devuelve `201` con estado `completed` o `failed`. Si se pierde la respuesta, conserva el UUID y consulta el estado. Repetir el mismo envío recupera el turno existente con `200` o `202`. Reutilizar el UUID con otro contenido da `409`. La API puede marcar un turno interrumpido como fallido al consultar el estado tras su vencimiento. Los fallos del proveedor conservan la cuota reservada.

## Verificar

```sh
uv run pytest -q
```

Para incluir la prueba de persistencia y concurrencia, inicia PostgreSQL de prueba en otro puerto y ejecuta las pruebas con esa conexión. `YTCHAT_DB_VOLUME=` hace que Compose use el volumen propio del proyecto de pruebas, incluso si tu `.env` indica otro volumen.

```sh
YTCHAT_DB_VOLUME= YTCHAT_DB_PORT=55432 docker compose -f compose.db.yaml -p yt-chat-api-check up -d --wait
YTCHAT_TEST_DATABASE_URL=postgresql+psycopg://ytchat:ytchat-local@127.0.0.1:55432/ytchat uv run pytest -q
```

La prueba usa un esquema temporal y simula Google, YouTube, Gemini y OpenRouter. Las pruebas de RAG usan una instancia real de LanceDB en memoria.

## Preparar la demo en AWS

La [guía de despliegue en AWS](../../docs/guides/aws-deployment.md) explica cómo ejecutar la API en EC2 con Docker Compose, conectar PostgreSQL en RDS y aplicar las migraciones.
