# Exploración visual

**Estado:** primera iteración preparada para copiar en otra herramienta; sin imágenes generadas ni propuestas seleccionadas.

## Flujo

1. Completar el [brief](templates/brief.md) con objetivo, contenido y decisiones visuales.
2. Crear una iteración `NNN-screen-direction.md` usando la [plantilla de prompt](templates/prompt.md). El prompt debe entenderse sin acceso al repositorio.
3. Si se autoriza una generación, guardar sus variantes reales en `planning/images/` con el mismo nombre y sufijos `-a`, `-b`.
4. Revisar con la [plantilla de evaluación](templates/review.md), preservando el prompt exacto, procedencia, comentarios y decisiones.
5. Incorporar las decisiones seleccionadas a DESIGN, la página y el roadmap; seleccionar una imagen no equivale a implementar la pantalla.

## Registro de iteraciones

| Prompt | Objetivo | Estado | Resultados |
| --- | --- | --- | --- |
| [001 · Vídeo y chat: lectura y evidencia](001-video-chat-neutral.md) | Explorar escritorio, móvil y estados con vídeo, rango y citas | Preparado | Pendientes; sin generación |

Estados: borrador, preparado, generado, revisado, seleccionado o descartado. No enlazar archivos futuros.

Los prompts de ejecución del modelo de la app no pertenecen a esta carpeta.

## Uso y procedencia de la iteración 001

El archivo [001-video-chat-neutral.md](001-video-chat-neutral.md) contiene únicamente el prompt completo. Se puede copiar o adjuntar entero a otra herramienta, sin añadir documentos ni contexto de esta conversación. La entrega se adapta a diseño editable, prototipo React o imagen según las capacidades de destino.

Preparado el 17 de noviembre de 2026, sin iteración anterior. El modo oscuro exclusivo es un requisito acordado, sin tema claro ni selector. Nombre «YT Chat», valores exactos de la paleta oscura, acento azul, sans serif y tamaños de referencia son supuestos de exploración, no decisiones seleccionadas. Los ejemplos son ficticios.

Fuentes: [producto](../APP_SPEC.md), [diseño](../DESIGN.md), [pantalla](../pages/video-chat.md), [rango](../features/context-range.md), [chat](../features/grounded-chat.md), [fuente](../features/transcript-ingestion.md), [cuenta](../features/account-history.md) y [consumo](../features/usage-guardrails.md). Sus requisitos relevantes están incluidos en el prompt; estos enlaces son solo trazabilidad local.

Herramienta/modelo de destino, modificaciones en destino, resultados y feedback: pendientes. No se ha ejecutado el prompt. Tras revisar una propuesta, registrar aquí qué conservar, cambiar o descartar y trasladar las decisiones seleccionadas a DESIGN y a la página.
