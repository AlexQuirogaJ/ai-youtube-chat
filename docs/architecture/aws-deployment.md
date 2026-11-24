# Despliegue AWS y datos

> Referencia histórica. La documentación vigente está en [guía de EC2 con Docker Compose y Cloudflare](../guides/aws-deployment.md).

**Propuesta archivada.** El despliegue actual usa EC2, Caddy y Cloudflare. [Guía de despliegue vigente](../guides/aws-deployment.md)

Diagrama editable: [yt-chat-architecture.tldraw](diagrams/yt-chat-architecture.tldraw), página **«Despliegue AWS»**. Abrir con tldraw office.

Los bloques y las conexiones son formas nativas editables. Consulta la [guía del lienzo](canvas-guide.md) para navegar y mantener estas vistas.

## Componentes

| Componente | Responsabilidad y estado |
| --- | --- |
| React / S3 | Build estático de la interfaz; acordado. Se propone bucket privado y CloudFront con HTTPS y control de acceso al origen |
| API Gateway HTTP API | Recibe las rutas `/api/*` desde CloudFront e invoca Lambda. Permite configurar límites de peticiones por ruta. Propuesto |
| FastAPI / Lambda | Autorización, chats, fuente con yt-dlp, rango, guardrails y orquestación del modelo; acordado. Adaptador ASGI/Lambda y empaquetado pendientes |
| Base de datos SQL | Persistencia relacional y transacciones para cuotas; acordado. PostgreSQL propuesto; proveedor, esquema físico y retención pendientes |
| Google, YouTube y OpenRouter | Identidad y reproductor externos, subtítulos por yt-dlp desde el backend e inferencia vía OpenRouter. [Proveedor y presupuesto](../planning/features/llm-provider.md) |

Los buckets de frontend no almacenan los chats públicamente. Si se guardan subtítulos en S3, usar almacenamiento privado independiente con política de acceso definida. La memoria de Lambda no conserva el historial ni los contadores entre invocaciones.

## Decisión de almacenamiento

**Acordado:** usar una base de datos SQL en esta app de prueba, priorizando la evolución del esquema durante el desarrollo. Se propone PostgreSQL; motor definitivo y alojamiento siguen pendientes. No se ha contratado ni desplegado ninguna base de datos.

El [modelo relacional y las migraciones](relational-data.md) son responsables de la estructura de datos, relaciones y evolución del esquema. Las reglas de admisión de consumo pertenecen a [guardrails](../planning/features/usage-guardrails.md).

La evaluación de DynamoDB se conserva como [material histórico](../planning/archive/storage-options.md); ya no es la propuesta vigente. S3 privado para subtítulos completos sigue siendo una opción separada del almacenamiento SQL.

## Solicitudes y fronteras

El navegador carga React, inicia el flujo de Google y usa el iframe de YouTube para reproducir. La API valida la identidad y el propietario antes de acceder a chats o generar. Desde Lambda se obtiene la fuente, se aplica el rango y se reserva cuota antes de enviar al modelo la entrada permitida. Solo el backend tiene credenciales del proveedor.

La propuesta verifica Google directamente en FastAPI y mantiene la sesión en PostgreSQL. El [flujo de autenticación](google-authentication.md) explica cómo llega la cookie a Lambda. El almacenamiento y la reserva siguen [guardrails](../planning/features/usage-guardrails.md); la reserva se realiza en una transacción SQL corta antes de llamar al modelo, sin mantener la transacción abierta durante la generación.

## Enrutamiento HTTP en AWS

CloudFront recibe primero las peticiones al dominio público. Para servir React y la API bajo ese dominio, la distribución tendría dos reglas (*behaviors*). [Configuración de los behaviors de CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/DownloadDistValuesCacheBehavior.html)

| Ruta | Origen | Configuración propuesta |
| --- | --- | --- |
| `/api/*` | API Gateway HTTP API | Desactivar la caché, habilitar los métodos de la API y reenviar la cookie de sesión, `Origin` y los parámetros de consulta. |
| Predeterminada (`*`) | Bucket S3 privado | Servir el build de React y aplicar la política de caché de los archivos estáticos. |

La política de origen `AllViewerExceptHostHeader` es un punto de partida para la API. Reenvía las cookies y los encabezados del navegador excepto `Host`, que CloudFront sustituye por el del origen. API Gateway conserva la ruta para que FastAPI pueda resolver, por ejemplo, `GET /api/chats`. [Políticas de origen de CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html)

### API Gateway o Lambda Function URL

| | API Gateway HTTP API | Lambda Function URL |
| --- | --- | --- |
| Tráfico | Puede limitar peticiones por ruta antes de invocar Lambda. | Se puede limitar la concurrencia de toda la función. |
| Coste | Añade cargos por llamadas y transferencia aplicable. | La URL no tiene cargo adicional. Se paga el uso de Lambda. |
| Tiempo de espera | La integración tiene un máximo de 30 segundos. | Aplican los tiempos de espera de CloudFront y Lambda. |
| Acceso al origen | El endpoint de API Gateway es accesible directamente por defecto. | Se puede restringir a CloudFront con OAC. En ese caso, el cliente debe enviar un SHA-256 del cuerpo en `POST` y `PUT`. |

La propuesta inicial es **HTTP API** para limitar por separado las peticiones de historial y las de generación, y enviar los JSON del chat con un `fetch` normal. Una Function URL también puede ser el origen de `/api/*` y conserva el mismo código de React y FastAPI. La decisión depende de las latencias medidas en AWS. [Comparación de AWS](https://docs.aws.amazon.com/lambda/latest/dg/apig-http-invoke-decision.html) · [Límites de HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html) · [OAC para Function URL](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html) · [Precios de API Gateway](https://aws.amazon.com/api-gateway/pricing/)

### Protecciones y límites de uso

Para aplicar límites distintos a historial y generación, define esas rutas explícitamente en API Gateway y conéctalas a la misma Lambda. **AWS WAF**, si se habilita, inspecciona el tráfico en CloudFront y aplica reglas de filtrado o límites por IP. La integración directa de WAF en API Gateway está disponible para REST API. En el diseño con HTTP API, cualquier acceso directo al endpoint queda fuera del WAF de CloudFront, por lo que hay que resolver el acceso al origen si se exige ese perímetro. FastAPI sigue validando sesiones, propiedad y cuota diaria por cuenta. [Límites por ruta](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) · [WAF en CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/distribution-web-awswaf.html) · [HTTP API y REST API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html)

## Viabilidad por resolver

- **HTTPS y SPA:** S3 admite archivos estáticos; sus endpoints de website no ofrecen HTTPS. Se propone CloudFront con origen S3 privado y OAC, además de resolver el acceso directo a rutas React si se incorporan. Fuente: [hosting S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/HostingWebsiteOnS3Setup.html).
- **FastAPI y dependencias:** elegir y probar un adaptador para eventos Lambda o una solución equivalente. Se puede evaluar una imagen de contenedor para empaquetar dependencias; es una opción, no una decisión. Fuente: [imágenes Python para Lambda](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html).
- **Tiempo de ejecución:** Lambda tiene límites de ejecución; además, la espera efectiva depende del endpoint de API elegido. Definir timeout conjunto y probar extracción y generación. Si no encajan, proponer trabajo asíncrono con estado y consulta desde React antes de incorporar una cola. Fuente: [cuotas de Lambda](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html).
- **Red y subtítulos:** probar yt-dlp desde la región elegida; no asumir que una prueba local garantiza acceso desde AWS. Acotar reintentos, archivos y concurrencia; no incorporar descarga de medios ni evasión de restricciones como alternativa implícita.
- **Conexiones SQL desde Lambda:** elegir acceso y gestión de conexiones compatibles con el proveedor; limitar conexiones totales según la concurrencia de Lambda. Si se elige una base privada en AWS, resolver red y salida a YouTube, Google y el modelo, evaluando su coste. No se incorpora un proxy ni un NAT de forma automática.
- **Datos y operación:** resolver retención, restauración de fuentes y borrado; definir secretos, IAM con acceso necesario, métricas de bloqueos/consumo y logs sin tokens ni transcripciones completas por defecto. Concretar infraestructura como código y región antes de escribir guías operativas.

La política de producto permanece en [APP_SPEC](../planning/APP_SPEC.md). No se fijan precios ni se afirma que un límite de peticiones sea un tope monetario exacto de AWS.
