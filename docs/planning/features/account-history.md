# Cuenta con Google e historial

**Estado** — Inicio de sesión con Google, persistencia en PostgreSQL y eliminación de cuenta implementados.

## Flujo

1. Ofrecer «Continuar con Google» y autenticar la identidad en el backend.
2. Mostrar las conversaciones de esa cuenta y permitir crear una para un vídeo.
3. Guardar preguntas, respuestas, referencias y rangos, con su estado de operación.
4. Tras volver a entrar, cargar un chat propio y restaurar su vídeo, mensajes y selección.

Crear chats y generar respuestas requiere iniciar sesión.

## Identidad y autorización

React usa Google Identity Services y FastAPI verifica la firma, el emisor, la audiencia y la caducidad del ID token. Google documenta el uso de `sub` como identidad estable; no usar el email ni un identificador enviado libremente por el cliente como propietario. Fuente: [verificación del ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

YT Chat guarda sus sesiones en PostgreSQL y usa una cookie de sesión en el navegador. El flujo, los atributos de la cookie y la validación de origen se detallan en [cómo funciona el inicio de sesión con Google](../../architecture/google-authentication.md). La identidad de Google es suficiente para este flujo.

Cada operación de lectura y escritura, incluidas referencias, cambios de rango y generación, verifica el propietario en backend. No confiar en ocultar enlaces ni en filtrar solo desde React. Cerrar sesión elimina el estado local de esa cuenta sin borrar los chats persistidos.

## Datos mínimos propuestos

| Entidad | Datos |
| --- | --- |
| Cuenta | Identificador interno asociado al `sub` verificado; perfil mínimo necesario |
| Chat | ID, propietario, vídeo, título, fechas, pista/versión de fuente y último rango seleccionado |
| Tag y asociación | Tags propios de una cuenta y relaciones con sus chats; ver [gestión del historial](history-management.md) |
| Turno | ID/operación, pregunta, respuesta o error, estado, rango efectivo, versión de contexto y citas |
| Prompt personal | ID, propietario, nombre, instrucciones y fechas; reglas en [prompts guardados](saved-prompts.md) |
| Consumo | Cuenta, periodo diario y operaciones según [guardrails](usage-guardrails.md) |

Usar SQL para chats, turnos, prompts personales y contadores. Cada turno conserva las instrucciones efectivamente utilizadas según [prompts guardados](saved-prompts.md). El historial se consulta de forma paginada. Las transcripciones se guardan por separado en PostgreSQL y el acceso desde un chat requiere autorización. [Entidades SQL](../../../apps/api/app/models.py)

La eliminación de chats y la consulta y exportación de transcripciones se definen en [gestión del historial](history-management.md). Quedan pendientes la política de retención, la exportación del historial completo y la caducidad de las fuentes.

## Eliminar la cuenta

En el menú de perfil, «Eliminar cuenta» abre un diálogo de confirmación. Al confirmar, YT Chat borra la cuenta, sus sesiones, chats, turnos, etiquetas, prompts, operaciones y cuotas individuales. También borra las versiones de subtítulos que pierden su última referencia. Las versiones que siguen en uso por un chat o un turno se conservan, igual que la cuenta de Google y los contadores globales de uso. Los índices de RAG siguen el ciclo de vida de la caché en memoria. Si la persona vuelve a iniciar sesión con Google y sigue autorizada, YT Chat crea un perfil vacío. [Flujo de borrado](../../architecture/c4/04-code-flows.md#5-eliminar-la-cuenta)

## Aceptación

Verificar login válido, token caducado o de otra audiencia, recuperación tras recarga y vuelta a entrar, dos cuentas aisladas y acceso directo con ID de chat ajeno. Guardar un turno con su rango y recuperarlo sin modificar el alcance original. Probar cierre de sesión y cambio de cuenta sin mostrar contenido de la anterior.

Al eliminar una cuenta, comprobar que las demás sesiones quedan invalidadas y que los datos de otras cuentas se conservan. [Prueba de integración](../../../apps/api/tests/test_backend.py#L496)
