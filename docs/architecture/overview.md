# Arquitectura

**Estado:** frontend [React](../../apps/web/README.md) conectado a [FastAPI](../../apps/api/README.md) con sesión de Google y PostgreSQL en local. El despliegue en AWS está pendiente. Destino acordado: frontend en S3 y FastAPI en Lambda; yt-dlp para subtítulos y base de datos SQL para persistencia. Los componentes adicionales son propuestas.

## Vistas

| Vista | Explicación | Página en tldraw |
| --- | --- | --- |
| Recorrido de vídeo y pregunta | [Flujo y responsabilidades](video-question-flow.md) | Flujo de vídeo y pregunta |
| Despliegue y datos | [AWS](aws-deployment.md) | Despliegue AWS |

Ambas páginas están en [yt-chat-architecture.tldraw](diagrams/yt-chat-architecture.tldraw), con bloques y flechas nativos editables. La [guía del lienzo](canvas-guide.md) explica su mantenimiento.

La primera vista explica preparación, rango y admisión de generación. La segunda sitúa interfaz, backend, persistencia y dependencias externas. El [alcance](../planning/APP_SPEC.md) distingue decisiones acordadas de cuestiones abiertas; los diagramas no representan infraestructura ya desplegada.

## Datos y decisiones

[Backend en local y AWS](backend.md) describe la aplicación FastAPI compartida, el recorrido HTTP y las primeras pruebas de integración.

[Persistencia SQL y migraciones](relational-data.md) define el modelo lógico propuesto y cómo evolucionarlo. SQL está acordado; PostgreSQL y el alojamiento están pendientes de confirmar. La [evaluación anterior de DynamoDB](../planning/archive/storage-options.md) se conserva como referencia histórica.

## Mantenimiento

Usar tldraw office como herramienta y el archivo `.tldraw` como fuente de los diagramas. Mantener las explicaciones enlazadas al actualizar una página. Por decisión del usuario, no se mantienen SVG ni PNG como diagramas publicados. Las versiones anteriores se conservan como copias locales en `diagrams/backups/legacy-exports/`, ignoradas por Git.
