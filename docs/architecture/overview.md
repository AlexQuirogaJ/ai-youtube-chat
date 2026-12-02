# Arquitectura de YT Chat

YT Chat usa React, FastAPI y PostgreSQL. Las vistas C4 recorren el sistema desde la experiencia de quien lo usa hasta las funciones que atienden sus peticiones. Los bloques Mermaid se editan en el mismo Markdown que los explica.

| Nivel | Vista | Qué explica |
| --- | --- | --- |
| 1 | [Contexto del sistema](c4/01-system-context.md) | Qué hace YT Chat y cómo participa cada sistema externo. |
| 2 | [Contenedores](c4/02-containers.md) | Qué se ejecuta en el navegador y en el servidor, y cómo viajan las peticiones en cada entorno. |
| 3 | [Componentes](c4/03-components.md) | Cómo colaboran React y FastAPI para gestionar la cuenta, recuperar evidencia y mostrar las respuestas. |
| 4 | [Flujos de código](c4/04-code-flows.md) | Acciones de React, rutas HTTP, argumentos, respuestas, ramas paralelas y enlaces a las funciones. |

Sigue los flujos de [enviar una pregunta](c4/04-code-flows.md#enviar-una-pregunta) y [eliminar la cuenta](c4/04-code-flows.md#5-eliminar-la-cuenta). Para ejecutar la app o resolver problemas de conexión, consulta el [README](../../README.md#ejecutar-en-local) y la [guía de PostgreSQL](../guides/postgresql-connection.md).

## Referencias

- [Backend en local y AWS](backend.md)
- [Inicio de sesión con Google](google-authentication.md)
- [Despliegue en EC2 con Docker Compose y Cloudflare](../guides/aws-deployment.md)
- [Entidades SQL vigentes](../../apps/api/app/models.py) y [migraciones](../../apps/api/migrations/versions/)
- Material histórico de diseño. [Modelo lógico inicial](relational-data.md) · [Primer recorrido de vídeo y pregunta](video-question-flow.md) · [Propuesta de AWS con Lambda](archive/aws-lambda-proposal.md) · [Notas del lienzo archivado](archive/canvas-guide.md)
