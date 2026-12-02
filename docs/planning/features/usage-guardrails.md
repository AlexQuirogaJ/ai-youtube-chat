# Guardrails de contexto y consumo diario

**Estado:** límites en backend y constantes fáciles de editar acordados; valores numéricos pendientes. Se propone combinar cuota diaria por usuario y global para controlar el consumo conjunto.

## Configuración centralizada

Definir estas constantes en un único módulo del backend. Los nombres son propuestas de código futuro, no configuración ya existente. Mantener contexto generoso, acotado por el modelo y el presupuesto elegido; sin valores no se debe habilitar generación en producción.

| Constante propuesta | Función |
| --- | --- |
| `MAX_CONTEXT_TOKENS` | Máximo de entrada total al modelo: instrucciones, evidencia, pregunta y conversación admitida |
| `MAX_OUTPUT_TOKENS` | Tope de salida reservado por generación |
| `MAX_DAILY_REQUESTS_PER_USER` | Máximo de intentos de generación por cuenta y día |
| `MAX_DAILY_REQUESTS_GLOBAL` | Máximo de intentos de generación de toda la app por día |
| `DAILY_QUOTA_TIMEZONE` | Propuesta: UTC para un reinicio diario común y explícito |

Editar constantes requiere publicar una nueva versión del backend. La interfaz puede consultar los límites y el consumo, pero no modificarlos. Rechazar configuraciones sin límites válidos o cuya suma entrada/salida exceda la capacidad del modelo.

## Admisión en backend

1. Autenticar y autorizar; validar tamaño de petición, pregunta, vídeo, rango e identificador de operación.
2. Construir el contexto permitido y calcular tokens con el método adecuado al modelo. No confiar en el cálculo del navegador.
3. La [recuperación de subtítulos](transcript-rag.md) selecciona evidencia dentro del presupuesto cuando el botón de RAG está activado. Validar la entrada final en ambos modos. Si la entrada directa o el historial y las instrucciones sin evidencia exceden `MAX_CONTEXT_TOKENS`, devolver `context_too_large` y conservar la pregunta.
4. Reservar de forma atómica una unidad en los contadores diarios del usuario y global, junto con el registro idempotente de operación.
5. Solo con reserva confirmada, llamar al modelo con salida acotada y persistir el resultado/estado del turno.

Además, limitar bytes de entrada, duración de extracción de subtítulos y concurrencia de generación. No son peticiones diarias al modelo, pero también consumen recursos; concretar sus constantes al implementar. Los controles se aplican a llamadas directas a la API igual que a React.

## Periodo, concurrencia y reintentos

Propuesta: contar intentos de generación admitidos, no todas las lecturas del historial o reproducciones. El día lo determina el servidor en UTC y se usa una clave por fecha; informar al cliente del instante de reinicio. La limpieza de contadores antiguos no controla el reinicio.

Contadores y operaciones se guardan en almacenamiento compartido persistente, nunca solo en memoria de Lambda. Usar una transacción SQL corta para registrar la operación y reservar ambas cuotas juntas. La implementación debe serializar las actualizaciones de los contadores mediante bloqueos o actualizaciones condicionales, con orden consistente y restricciones únicas para evitar carreras al crear un contador u operación. Si cualquiera de las cuotas está agotada, revertir toda la reserva. Una lectura y un incremento en transacciones separadas permitirían exceder el límite por concurrencia. Confirmar la reserva antes de llamar al modelo; no mantener conexiones o bloqueos transaccionales durante su generación. El [modelo relacional](../../architecture/relational-data.md) es responsable de relaciones, restricciones y migraciones.

Una operación repetida con el mismo ID y payload devuelve su estado o resultado sin volver a reservar ni generar. Reutilizar el ID con otro contenido es un conflicto. Una operación nueva consume una unidad nueva si se admite; las reservas ya efectuadas cuentan aunque falle el proveedor. Si se desconoce si el proveedor ejecutó tras un timeout, no reenviar automáticamente ni liberar esa reserva. Un proceso de recuperación podrá marcar la operación fallida sin provocar doble gasto.

Si no se puede comprobar o reservar cuota, bloquear generación. Una cuota agotada devuelve HTTP 429 con motivo de usuario o global y reinicio; el historial y el vídeo siguen accesibles. El exceso de contexto usa una respuesta de validación distinta y no consume cuota.

## Alcance del control de coste

[OpenRouter y presupuesto de generación](llm-provider.md) define la gestión de créditos y la respuesta cuando se agotan. Las cuotas de este documento se reservan antes de llamar al proveedor.

Peticiones máximas, entrada y salida acotadas limitan el consumo del modelo elegido, pero no equivalen por sí solas a un tope monetario exacto de toda la cuenta AWS. Antes de producción, elegir cifras a partir de precios y capacidad del proveedor, considerar múltiples cuentas y limitar extracción y concurrencia. Alertas de gasto son un complemento, no la reserva diaria de la aplicación.

## Aceptación

Probar el último cupo disponible con peticiones simultáneas de varias Lambdas y varios usuarios: no superar ningún contador. Verificar reinicio de día, duplicados, operación pendiente tras timeout, almacén de cuotas caído y configuración inválida. Validar entrada justo por debajo y por encima del límite incluyendo instrucciones e historial, además del cambio de rango para reducirla.
