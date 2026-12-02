# Roadmap

**Base actual:** React usa la API para la sesión de Google, subtítulos, respuestas e historial. El [backend FastAPI](../../apps/api/README.md) usa PostgreSQL y cuenta con una plantilla SAM para una Lambda. Las pruebas locales verifican persistencia y concurrencia con Google, YouTube y OpenRouter simulados.

## Secuencia propuesta

| Paso | Resultado | Dependencias | Criterio de cierre |
| --- | --- | --- | --- |
| 1. Cerrar integración y límites | Modelo, cifras de constantes, sesión, motor/alojamiento SQL, migraciones, región y despliegue definidos | Ninguna | Registrar decisiones en APP_SPEC y comprobar yt-dlp desde Lambda |
| 2. Preparar base AWS y cuentas | React servido por HTTPS, API FastAPI en Lambda y Google verificado | 1 | Peticiones autenticadas, CORS, conexión SQL y aislamiento entre dos cuentas verificados |
| 3. Preparar fuente y rango | Subtítulos temporizados, reproductor y barra bajo el vídeo | 1; 2 para integración | Probar ausencia de subtítulos, límites de segmentos, rango inválido y datos externos al tramo |
| 4. Implementar admisión de consumo | Constantes centralizadas, cálculo de contexto y reserva diaria persistente | 1 y 2 | Probar concurrencia, idempotencia, reinicio y bloqueo ante fallos sin llamar al proveedor |
| 5. Integrar chat e historial | Respuestas con citas y persistencia por usuario y rango | 2, 3 y 4 | Verificar seguimiento, cambio de rango, recarga, aislamiento y migración desde una base vacía y otra con datos |
| 5b. Integrar prompts personales | Guardado por cuenta, selector y envío con complemento opcional | 5 | Verificar recuperación entre sesiones, aislamiento, gestión, envío sin complemento y conservación de instrucciones en turnos previos |
| 5c. Organizar historial y accesos | Sidebar ocultable, tags y filtros, menú de chat, transcripción y guardado de prompts desde mensaje/borrador con búsqueda por título | 5 y 5b | Verificar persistencia, aislamiento, filtros, exportación sin alterar rango y eliminación y limpieza de mensajes conservando vídeo, tags y rango |
| 5d. Activar RAG desde el chat | [RAG con LanceDB](features/transcript-rag.md), implementado localmente | 3, 4 y 5 | Medir precisión de citas y latencia con y sin caché usando los proveedores reales |
| 5e. Eliminar cuenta | [Borrado desde el perfil](features/account-history.md#eliminar-la-cuenta), implementado | 2 y 5 | Verificar confirmación y vuelta al acceso en el entorno desplegado |
| 6. Preparar entrega operable | Configuración, despliegue reproducible y diagnóstico | 5, 5b y 5c | Recorrido completo en AWS, pruebas de recuperación y guías basadas en comandos reales |
| 7. Revisar protección de datos para la apertura pública | Evaluación del tratamiento de cuentas, chats, cookies y proveedores con usuarios reales | 6 | Revisión completada antes de habilitar el registro público o abrir el uso a terceros con sus datos reales |

Pasos 1–5: prioridad alta propuesta. Pasos 5b y 5c: capacidades integradas localmente y pendientes de validar en el entorno desplegado. El paso 6 habilita una demo privada en AWS con datos de prueba. El paso 7 queda como última tarea antes de una apertura pública con datos reales. No hay fechas comprometidas. La exploración visual puede avanzar con estas especificaciones sin bloquear la investigación de la fuente.

## Evidencia pendiente

La API, las migraciones y la concurrencia de cuotas se han probado localmente con PostgreSQL. La imagen de Lambda arranca y responde a un evento de HTTP API en local. Desde esa imagen, yt-dlp obtuvo subtítulos manuales de dos vídeos públicos en 4,3 y 5,8 segundos. Queda verificar las pistas automáticas, el login real, OpenRouter y la ejecución desde AWS.

La evolución del esquema pertenece a [persistencia SQL](../architecture/relational-data.md). Los criterios de producto pertenecen a [transcripciones](features/transcript-ingestion.md), [rango](features/context-range.md), [guardrails](features/usage-guardrails.md), [historial](features/account-history.md), [chat](features/grounded-chat.md), [prompts personales](features/saved-prompts.md) y [pantalla](pages/video-chat.md).

Crear `docs/services/` cuando haya módulos reales; añadir guías de ejecución y despliegue cuando existan configuración y comandos verificables. Mantener sincronizada la [arquitectura](../architecture/overview.md), distinguiendo decisiones acordadas de propuestas.
