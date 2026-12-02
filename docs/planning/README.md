# Planificación

**Estado:** requisitos de producto y stack acordados. Primera implementación local de React basada en los [diseños de Stitch](../stitch/). Backend e integración pendientes. Ver [frontend](../../apps/web/README.md).

## Lectura y responsabilidades

| Documento | Qué decide |
| --- | --- |
| [APP_SPEC](APP_SPEC.md) | Problema, alcance y decisiones de producto pendientes |
| [DESIGN](DESIGN.md) | Dirección visual compartida, componentes y accesibilidad |
| [Página de vídeo y chat](pages/video-chat.md) | Distribución, acciones y estados de la pantalla |
| [Transcripciones](features/transcript-ingestion.md) | Entrada del vídeo, disponibilidad e identidad de la fuente |
| [Rango de contexto](features/context-range.md) | Selección temporal y aislamiento entre rangos |
| [Cuenta e historial](features/account-history.md) | Identidad Google, propiedad y persistencia |
| [Gestión del historial](features/history-management.md) | Sidebar, tags, filtros, eliminación y consulta de transcripción |
| [Prompts personales](features/saved-prompts.md) | Instrucciones reutilizables por cuenta y complemento opcional |
| [Guardrails](features/usage-guardrails.md) | Constantes, tamaño y cuotas de generación |
| [Chat fundamentado](features/grounded-chat.md) | Evidencia, citas, contexto y fallos al responder |
| [Recuperación de subtítulos (RAG)](features/transcript-rag.md) | Activación manual, búsqueda híbrida en LanceDB y caché |
| [ROADMAP](ROADMAP.md) | Secuencia, dependencias y evidencia de implementación |
| [Prompts de diseño](prompts/README.md) | Preparación y revisión de exploraciones visuales |

La decisión SQL y la evolución del esquema se documentan en [persistencia relacional](../architecture/relational-data.md). La [evaluación inicial de DynamoDB](archive/storage-options.md) es histórica y no representa la decisión vigente.

## Cómo actualizar

Mantener especificaciones breves con resultado, flujo, reglas y aceptación. Los contratos o ejemplos extensos irán a referencias enlazadas solo si el volumen lo justifica. Evitar duplicar reglas entre documentos.

Una decisión de producto se incorpora primero a su documento responsable. Si modifica comportamiento visible, actualizar APP_SPEC y la página afectada; si cambia estilos compartidos, actualizar DESIGN. Registrar el trabajo y su evidencia en ROADMAP.

Los prompts de esta carpeta sirven para explorar interfaces, no para ejecutar el modelo de la app. Cuando existan resultados, guardarlos en `images/` con su procedencia y revisión. Crear `archive/` al sustituir planes que deban conservarse.
