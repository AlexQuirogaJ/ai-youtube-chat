# Especificación del producto

**Estado:** React está conectado al [backend FastAPI](../../apps/api/README.md) y a la sesión de Google. Quedan la validación con proveedores reales y el despliegue.

## Objetivo

Preguntar sobre un vídeo de YouTube a partir de sus subtítulos, poder verlo en la misma web y limitar las respuestas a un tramo elegido. El usuario accede con Google, recupera sus chats y reutiliza prompts personales guardados desde su cuenta.

## Decisiones acordadas

| Área | Decisión |
| --- | --- |
| Apariencia | Modo oscuro exclusivo en escritorio y móvil; sin selector de tema ni adaptación al sistema |
| Plataforma | Frontend React y backend FastAPI, desplegados en AWS con S3 y Lambda respectivamente |
| Fuente y reproducción | Obtener subtítulos con yt-dlp y mostrar el vídeo de YouTube integrado en la web |
| Contexto | Barra bajo el vídeo para elegir inicio y fin; por defecto, todo el vídeo |
| Cuenta e historial | Login con Google y almacenamiento de chats asociados a la cuenta |
| Gestión del historial | Sidebar izquierdo ocultable con títulos de vídeo, menú por chat, eliminación, consulta de transcripción y tags para filtrar; limpieza de mensajes del chat abierto conservando vídeo y tags |
| Prompts personales | Guardar instrucciones por cuenta y seleccionarlas al preguntar, con complemento breve opcional |
| Persistencia | Base de datos SQL para facilitar la evolución del esquema durante el desarrollo; migraciones versionadas propuestas |
| Control de consumo | Límites en backend para tamaño de contexto y peticiones diarias; constantes centralizadas y fáciles de editar, con contexto generoso pero acotado |
| Proveedor del modelo | OpenRouter para la generación de respuestas |

## Capacidades y documentos responsables

| Capacidad | Especificación |
| --- | --- |
| Obtener y normalizar subtítulos | [Transcripciones](features/transcript-ingestion.md) |
| Seleccionar el tramo permitido | [Rango de contexto](features/context-range.md) |
| Organizar y gestionar conversaciones | [Historial, tags y transcripción](features/history-management.md) |
| Reutilizar instrucciones personales entre vídeos | [Prompts guardados](features/saved-prompts.md) |
| Responder con evidencia y referencias | [Chat fundamentado](features/grounded-chat.md) |
| Activar la recuperación de subtítulos desde el chat | [Recuperación de subtítulos (RAG)](features/transcript-rag.md) |
| Identificarse y recuperar conversaciones propias | [Cuenta e historial](features/account-history.md) |
| Eliminar la cuenta de YT Chat | [Eliminar la cuenta](features/account-history.md#eliminar-la-cuenta) |
| Validar contexto y reservar cuota antes de generar | [Guardrails y cuotas](features/usage-guardrails.md) |
| Generar con OpenRouter y gestionar créditos agotados | [Proveedor y presupuesto](features/llm-provider.md) |
| Composición, acciones y estados de la web | [Página de vídeo y chat](pages/video-chat.md) y [diseño](DESIGN.md) |

Se propone una única pantalla principal con un vídeo por conversación y acceso al historial. Pagos, chat multivídeo, descarga de vídeo y análisis visual o del audio quedan fuera de este primer alcance propuesto. No se añade transcripción de audio cuando falten subtítulos.

## Aceptación del flujo completo

Una persona entra con Google, carga un vídeo, lo ve y pregunta sobre todo el vídeo o un rango. Puede guardar instrucciones y enviarlas desde otros chats, con o sin una indicación adicional. Cada respuesta usa solo la evidencia permitida y permite localizarla. Al volver a entrar recupera sus chats, mensajes y rangos. No puede acceder a los de otra cuenta ni superar los límites mediante llamadas directas a la API.

Si la fuente no contiene la respuesta o no hay cuota, la app lo explica y no simula una generación correcta. La selección completa es el valor inicial, pero no exime de cumplir los límites del backend.

## Decisiones abiertas

| Tema | Pendiente |
| --- | --- |
| Modelo | Modelo inicial de OpenRouter, capacidad y salida máxima |
| Constantes de límites | Valores numéricos de contexto generoso y cuotas diarias; ver [guardrails](features/usage-guardrails.md) |
| AWS | Región, infraestructura como código, adaptador FastAPI/Lambda y empaquetado; CloudFront y API Gateway son propuestas en la [arquitectura](../architecture/archive/aws-lambda-proposal.md) |
| Base de datos | PostgreSQL implementado en local; alojamiento en AWS pendiente. Ver [modelo relacional y migraciones](../architecture/relational-data.md) |
| Identidad y datos | Quedan la política de retención y la revisión de datos enviados al proveedor |
| Fuente | Español e inglés como valores configurables. Quedan confirmar los límites de extracción y comprobar yt-dlp desde Lambda |

La [secuencia de implementación](ROADMAP.md) debe resolver estas decisiones sin presentar como probada una integración todavía inexistente.
