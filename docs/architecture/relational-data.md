# Persistencia SQL y evolución del esquema

**Estado:** la implementación local usa PostgreSQL, SQLAlchemy, psycopg y Alembic. La migración inicial crea el esquema de la API. Queda por elegir el alojamiento en AWS y definir la caducidad de fuentes. [Backend](../../apps/api/README.md)

## Motivo y alcance

El producto puede cambiar con frecuencia durante el desarrollo. Se elige un modelo relacional para expresar relaciones y restricciones y evolucionarlo mediante migraciones versionadas. SQL también exige planificar y validar los cambios: no se propone sincronizar el esquema automáticamente al arrancar cada Lambda.

## Modelo lógico propuesto

| Entidad | Responsabilidad y relaciones |
| --- | --- |
| Cuenta | Identidad interna y asociación única al `sub` de Google verificado |
| Chat | Propietario, vídeo, título, fechas y último rango; pertenece a una cuenta |
| Tag y asociación chat-tag | Tags por cuenta y relación múltiple con chats propios; filtrar el historial sin duplicar chats |
| Turno | Pregunta, respuesta/error, estado, rango y versión de contexto; pertenece a un chat |
| Prompt personal | Nombre e instrucciones reutilizables; pertenece a una cuenta |
| Fuente y referencia | Fuente por vídeo/pista/versión; citas de cada turno con segmentos y tiempos verificables |
| Operación y cuota diaria | Identidad idempotente de generación y contadores por día/ámbito, tanto usuario como global |

Son entidades conceptuales, no un contrato físico cerrado. Definir claves primarias, foráneas e índices según consultas reales: listar chats por cuenta y fecha, paginar turnos de un chat y localizar operaciones o cuotas por su clave. Mantener unicidad de la identidad Google, de la operación por cuenta y de cada contador por periodo/ámbito.

Guardar los mensajes o turnos por separado, sin reescribir toda la conversación con cada pregunta. La primera implementación guarda los segmentos temporizados en PostgreSQL una vez por vídeo y versión. S3 privado sigue siendo una opción futura si el volumen de transcripciones lo justifica. Guardar el rango efectivo y la versión de fuente permite reconstruir el alcance de cada respuesta.

Cada turno que use un prompt personal conserva una instantánea del nombre, instrucciones y complemento opcional. El vínculo al prompt original es opcional: editarlo o eliminarlo no debe alterar los turnos. Las reglas funcionales están en [prompts guardados](../planning/features/saved-prompts.md).

La organización por tags, la eliminación de conversaciones y el acceso a transcripciones se definen en [gestión del historial](../planning/features/history-management.md). Al eliminar un chat, conservar prompts personales y fuentes compartidas con otros chats; resolver el tratamiento de operaciones y cuota sin permitir que el borrado reinicie el consumo.

Las reglas de propiedad y acceso están en [cuenta e historial](../planning/features/account-history.md), las de rango en [contexto](../planning/features/context-range.md) y las de reserva e idempotencia en [guardrails](../planning/features/usage-guardrails.md).

## Migraciones propuestas

1. Mantener cambios de esquema ordenados y versionados junto al código; cada cambio identifica el esquema de origen y el esperado.
2. Aplicar migraciones como paso explícito de desarrollo o despliegue, una vez por entorno, separado de la atención de peticiones Lambda.
3. Probar tanto la creación desde cero como la actualización de una base con datos existentes. Revisar restricciones, valores iniciales e índices.
4. Para renombrar o eliminar datos, definir compatibilidad con la versión de backend aún desplegada y una recuperación verificable. No asumir que una migración destructiva se puede deshacer sin pérdida.

Elegir una herramienta de migraciones junto con la librería de acceso antes de escribir comandos operativos. El roadmap recoge las comprobaciones necesarias; aquí no se presentan comandos futuros como ejecutables.

## Alojamiento y conexión pendientes

Comparar PostgreSQL en RDS con una opción gestionada que pueda pausarse según uso y presupuesto; si se contempla un proveedor externo, registrar esa dependencia explícitamente. AWS sigue siendo el destino acordado del frontend y el backend; la ubicación de la base de datos no está decidida.

Concretar TLS, secretos, conectividad y límites de conexiones bajo concurrencia de Lambda. Los contadores requieren almacenamiento compartido y una transacción corta; el proceso no mantiene bloqueos mientras espera al proveedor del modelo. No se añade DynamoDB como segundo almacén de cuotas.

## Aceptación

Comprobar relaciones e identidad única, aislamiento entre cuentas, paginación y recuperación de chats. Ejecutar migraciones desde una base vacía y desde un esquema anterior con datos. Probar reservas de cuota concurrentes y reintentos sin duplicar operaciones antes de habilitar generación.
