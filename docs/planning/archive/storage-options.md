# Evaluación inicial de almacenamiento

**Estado: histórico.** Recomendación de DynamoDB anterior a la decisión de usar SQL para facilitar la evolución del esquema durante el desarrollo. No fue implementada ni adoptada. Los precios y condiciones reflejan la consulta del 17 de noviembre de 2026; comprobarlos antes de presupuestar.

Decisión vigente: [persistencia SQL](../../architecture/relational-data.md).

## Recomendación de almacenamiento por coste

**Estado:** recomendación técnica del 17 de noviembre de 2026, pendiente de adoptar. Para los accesos previstos —chats por cuenta, mensajes por chat y contadores diarios— se recomienda DynamoDB Standard. No se necesita un motor relacional para esos patrones.

| Datos | Almacenamiento propuesto |
| --- | --- |
| Cuenta, metadatos de chat, turnos y operaciones | DynamoDB, con mensajes separados y consultas paginadas |
| Cuotas diarias | DynamoDB con reserva transaccional compartida |
| Subtítulos completos | S3 privado, con una referencia de vídeo/pista/versión en DynamoDB; evitar duplicarlos por chat |

Para un prototipo pequeño que priorice coste mínimo, evaluar capacidad **provisionada** dentro de la franquicia disponible. AWS publica 25 RCU, 25 WCU y 25 GB gratuitos bajo las condiciones de DynamoDB Standard; la franquicia de capacidad no se aplica al modo on-demand y se comparte según cuenta/región. No garantiza coste total cero: influyen índices, tamaño, transacciones y funciones adicionales. Para tráfico irregular con picos, **on-demand** cobra las lecturas/escrituras utilizadas y evita dimensionar capacidad; comparar ambos con carga real y región elegida. Fuente: [precios de DynamoDB](https://aws.amazon.com/dynamodb/pricing/).

No guardar una conversación completa en un único ítem: crece en cada turno y DynamoDB limita el tamaño por ítem a 400 KB. AWS contempla almacenar atributos grandes en S3 y conservar su referencia en DynamoDB; la aplicación debe resolver los fallos entre ambos almacenes. Fuente: [datos grandes y S3](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-use-s3-too.html).

Evitar escaneos completos para listar chats y no añadir índices sin una consulta que los justifique. Las transacciones de cuotas consumen capacidad adicional y deben incluirse en la estimación. No se fija una factura mensual sin conocer región, volumen de preguntas, tamaño de mensajes y retención.

