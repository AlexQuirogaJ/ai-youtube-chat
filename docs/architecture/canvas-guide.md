# Guía del lienzo de arquitectura

> Referencia histórica. La documentación vigente está en [vistas C4 en Mermaid](overview.md).

**Estado:** archivo nativo creado y guardado con tldraw office. Representa la arquitectura prevista; no demuestra un despliegue existente.

## Abrir y navegar

Abrir [yt-chat-architecture.tldraw](diagrams/yt-chat-architecture.tldraw) en tldraw office. Usar el selector de páginas para cambiar entre:

| Página | Contenido | Explicación |
| --- | --- | --- |
| Flujo de vídeo y pregunta | Preparación de fuente, rango, admisión, modelo e historial SQL | [Recorrido](video-question-flow.md) |
| Despliegue AWS | React, S3/CloudFront, API Gateway, Lambda, SQL y dependencias externas | [Despliegue](aws-deployment.md) |

Usar el zoom para ajustar la página y acercarse a los bloques. Las etiquetas forman parte de las formas; las conexiones están vinculadas a sus extremos y siguen a los bloques al moverlos. Las páginas se generaron desde una descripción estructural, convertida a formas nativas; no son imágenes insertadas.

## Editar y mantener

Editar etiquetas, bloques y conexiones en tldraw, conservando la distinción textual entre decisiones acordadas, propuestas y pendientes. Añadir conexiones vinculadas a las formas. Comprobar legibilidad, extremos y ausencia de solapamientos; guardar el archivo y actualizar la explicación de la vista afectada.

La app es responsable de guardar el formato nativo. No modificar directamente los archivos internos del documento mientras esté abierto.

## Formato y copias

La fuente compartida en el proyecto es `.tldraw`. Por preferencia del usuario, no crear ni regenerar SVG o PNG para estos diagramas. Las explicaciones Markdown enlazan al archivo y nombran la página, en lugar de incrustar una imagen estática.

Los SVG y PNG anteriores quedan conservados únicamente en `diagrams/backups/legacy-exports/`, excluido de Git por la regla de backups. No son las fuentes vigentes ni se actualizan con el lienzo.
