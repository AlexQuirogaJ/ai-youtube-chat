# Recorrido de vídeo y pregunta

> Referencia histórica. La documentación vigente está en [flujo de código de una pregunta](04-code-flows.md#enviar-una-pregunta).

**Estado:** flujo definido para implementar; sin llamadas o despliegue validados.

Diagrama editable: [yt-chat-architecture.tldraw](diagrams/yt-chat-architecture.tldraw), página **«Flujo de vídeo y pregunta»**. Abrir con tldraw office.

Los bloques y las conexiones son formas nativas editables. Consulta la [guía del lienzo](canvas-guide.md) para navegar y mantener estas vistas.

## Flujo

1. La persona entra con Google. React muestra sus chats y permite cargar un vídeo.
2. FastAPI en Lambda autoriza el acceso y obtiene subtítulos mediante yt-dlp; el frontend reproduce el vídeo en un iframe de YouTube.
3. La barra bajo el vídeo selecciona todo el vídeo por defecto o un tramo. Cada pregunta queda asociada al rango efectivo.
4. El backend construye la entrada solo desde la fuente permitida, valida tamaño y reserva cuota persistente antes de llamar al modelo.
5. Se guardan estado, respuesta, citas y rango en SQL, asociados a la cuenta y se devuelve el resultado. Al volver, se recupera ese historial.

## Responsabilidades

| Área | Documento responsable |
| --- | --- |
| Vídeo, fuente y fallos de subtítulos | [Transcripciones](../planning/features/transcript-ingestion.md) |
| Rango e aislamiento de contexto previo | [Rango](../planning/features/context-range.md) |
| Evidencia, citas y respuesta | [Chat](../planning/features/grounded-chat.md) |
| Propiedad e historial | [Cuenta](../planning/features/account-history.md) |
| Tokens, reserva diaria e idempotencia | [Guardrails](../planning/features/usage-guardrails.md) |

Las flechas muestran recorrido lógico de datos, no unidades independientes de despliegue. En la [vista AWS](aws-deployment.md) se sitúan los componentes acordados y propuestos. SQL está acordado; motor, alojamiento, esquema físico, modelo, cifras de límites y sesión siguen abiertos. Ver [persistencia SQL](relational-data.md).
