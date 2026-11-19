# Cuenta con Google e historial

**Estado:** login con Google y chats por cuenta acordados; persistencia SQL acordada, diseño de sesión pendiente, sin implementar.

## Flujo

1. Ofrecer «Continuar con Google» y autenticar la identidad en el backend.
2. Mostrar las conversaciones de esa cuenta y permitir crear una para un vídeo.
3. Guardar preguntas, respuestas, referencias y rangos, con su estado de operación.
4. Tras volver a entrar, cargar un chat propio y restaurar su vídeo, mensajes y selección.

Se propone exigir login para crear chats y generar respuestas. No se incorpora generación anónima en este alcance; la reproducción pública sin cuenta queda por decidir.

## Identidad y autorización

Propuesta: Google Identity Services en React y verificación del ID token en FastAPI mediante biblioteca mantenida. Validar firma, emisor, audiencia y caducidad, además de las protecciones del flujo de login elegido. Google documenta el uso de `sub` como identidad estable; no usar el email ni un identificador enviado libremente por el cliente como propietario. Fuente: [verificación del ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).

Para el primer hito se propone una sesión propia en PostgreSQL y una cookie de sesión del navegador. El flujo, los atributos de la cookie, la validación de origen y las rutas propuestas se detallan en [cómo funciona el inicio de sesión con Google](../../architecture/google-authentication.md). La identidad de Google es suficiente para este flujo.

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

Usar SQL para chats, turnos, prompts personales y contadores. Cada turno conserva las instrucciones efectivamente utilizadas según [prompts guardados](saved-prompts.md). PostgreSQL es la propuesta; motor definitivo y alojamiento pendientes. El [modelo relacional y las migraciones](../../architecture/relational-data.md) describen la evolución del esquema sin fijar todavía tablas físicas. Consultar el historial de forma paginada. El almacenamiento de la transcripción puede ser independiente, pero cualquier acceso desde un chat requiere autorización.

La persistencia entre sesiones es un requisito. La eliminación de chats y consulta/exportación de transcripciones se definen en [gestión del historial](history-management.md). Retención, borrado de cuenta, exportación del historial y conservación de fuentes aún están pendientes; no se promete almacenamiento indefinido. No guardar tokens de Google en mensajes ni enviarlos al modelo.

## Aceptación

Verificar login válido, token caducado o de otra audiencia, recuperación tras recarga y vuelta a entrar, dos cuentas aisladas y acceso directo con ID de chat ajeno. Guardar un turno con su rango y recuperarlo sin modificar el alcance original. Probar cierre de sesión y cambio de cuenta sin mostrar contenido de la anterior.
