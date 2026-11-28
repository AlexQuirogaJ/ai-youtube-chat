# Desplegar YT Chat en AWS

**Guía archivada.** Los comandos corresponden a la revisión `b32968b1ca84`, que conserva la plantilla SAM y el Dockerfile de Lambda. [Guía de despliegue vigente](../aws-deployment.md)

Esta guía lleva una demo de acceso restringido a una URL HTTPS. CloudFront sirve React desde S3 y envía `/api/*` a API Gateway y Lambda. Lambda guarda los datos en RDS PostgreSQL y lee las credenciales desde Secrets Manager. [Arquitectura y enrutamiento](../../architecture/archive/aws-lambda-proposal.md#enrutamiento-http-en-aws)

La plantilla SAM (`apps/api/template.yaml` en esa revisión) crea Lambda y HTTP API. La guía configura los demás recursos por separado y arranca con una base de datos vacía. Los chats y las cuentas se crean en AWS a medida que se usa la demo.

## 1. Preparar herramientas y elegir región

1. Instala AWS CLI v2, SAM CLI, Docker, Node.js 22.12 o posterior, Python 3.13, `uv`, `psql` y el plugin de Session Manager para AWS CLI. Arranca Docker. [Instalar SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) · [Plugin de Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-install-plugin.html)
2. Usa un perfil de AWS con permisos en los servicios de esta guía, incluido IAM para crear los roles del stack y de EC2. Si el perfil usa IAM Identity Center, inicia sesión con `aws sso login --profile ytchat`. Sustituye `ytchat` y la región de ejemplo por tus valores. Comprueba la cuenta antes de crear recursos.

   ```sh
   export AWS_PROFILE=ytchat
   export AWS_REGION=eu-west-1
   export AWS_DEFAULT_REGION="$AWS_REGION"
   export YTCHAT_STACK=yt-chat-demo
   aws sts get-caller-identity
   sam --version
   docker info --format '{{.ServerVersion}} {{.Architecture}}'
   node --version
   uv --version
   psql --version
   ```

3. Mantén RDS, VPC, EC2, secretos, Lambda, API Gateway y ECR en la región elegida. RDS, la salida por NAT y la instancia EC2 tienen coste mientras estén activos. Puedes crear un aviso de gasto en AWS Budgets antes de aprovisionarlos. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)

Conserva las variables de esta guía en la terminal de trabajo. Si abres otra, vuelve a exportar las que necesites. Cuando un paso indica `apps/api` o `apps/web`, son rutas relativas a la raíz del repositorio.

Usa la clave `Project` y el valor `yt-chat` en los recursos de la demo. Respeta las mayúsculas y activa la clave en facturación en cuanto hayas etiquetado el primer recurso. [Activar la etiqueta y consultar el gasto](#consultar-el-gasto-de-yt-chat-en-cost-explorer)

## 2. Crear la red y PostgreSQL

1. En **VPC → Create VPC**, elige **VPC and more**. Crea una VPC con DNS habilitado, dos zonas de disponibilidad, dos subredes públicas y dos privadas. Configura salida IPv4 desde las subredes privadas mediante un NAT gateway en una subred pública con ruta al internet gateway. Para la demo puedes usar un NAT zonal compartido y comprobar que la tabla de rutas de cada subred privada apunte a él para `0.0.0.0/0`. Anota los dos IDs de subred privada. [Salida a Internet para Lambda en VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)
2. Crea tres grupos de seguridad en esa VPC.

   | Grupo | Entrada | Salida necesaria |
   | --- | --- | --- |
   | `ytchat-lambda` | Ninguna | HTTPS a los servicios externos y TCP `5432` a `ytchat-db` |
   | `ytchat-migrations` | Ninguna | HTTPS para Systems Manager y TCP `5432` a `ytchat-db` |
   | `ytchat-db` | TCP `5432` desde los grupos `ytchat-lambda` y `ytchat-migrations` | Las respuestas a las conexiones permitidas salen automáticamente |

3. En **RDS → Subnet groups**, crea un grupo con las dos subredes privadas. En **RDS → Databases → Create database**, elige **Standard create**, **PostgreSQL 17**, **Single DB instance** para la demo y una clase pequeña disponible. En **Connectivity**, selecciona la VPC, el grupo de subredes y solo el grupo `ytchat-db`. Configura **Public access** como **No**.
4. Define un usuario administrador, por ejemplo `ytchat_admin`, y guarda la contraseña en tu gestor de secretos o elige que RDS la gestione en Secrets Manager. En **Additional configuration**, establece **Initial database name** en `ytchat`. Comprueba que el cifrado y las copias de seguridad están habilitados. Cuando el estado sea **Available**, copia el **Endpoint** de **Connectivity & security** y confirma que el puerto sea `5432`. [Crear RDS PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateDBInstance.html)

   Añade `Project=yt-chat` en **Tags** de la instancia RDS y del grupo de subredes. Si guardas instantáneas, habilita **Copy tags to snapshots** en la instancia. Si RDS crea un secreto para el administrador, abre ese secreto en Secrets Manager y etiquétalo también. [Etiquetas de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_Tagging.html)

En **VPC**, revisa por separado la VPC, las subredes, las tablas de rutas, el internet gateway y los tres grupos de seguridad. Añade `Project=yt-chat` desde **Tags → Manage tags** en cada recurso de la demo. En **NAT gateways**, selecciona el NAT y usa **Actions → Manage tags**. Si tiene una IP elástica dedicada, selecciónala en **Elastic IPs** y añade la misma etiqueta. [Etiquetar el NAT gateway](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-working-with.html#nat-gateway-tagging) · [Costes de IPv4 pública](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-eip-overview.html)

## 3. Crear el usuario de la app y aplicar Alembic

Esta ruta usa un túnel de Session Manager desde tu equipo hasta RDS. Si ya tienes un entorno de administración en la VPC, puedes ejecutar `psql` y Alembic desde él usando el endpoint privado y su puerto `5432`.

1. Crea un rol IAM para **EC2** con la política administrada `AmazonSSMManagedInstanceCore`. Lanza una instancia Amazon Linux 2023 en una subred privada con salida HTTPS, con ese perfil de instancia, sin IP pública y con el grupo `ytchat-migrations`. Espera a que aparezca como nodo disponible en **Systems Manager → Fleet Manager**. El reenvío a un host remoto requiere SSM Agent 3.1.1374.0 o posterior y permisos para iniciar la sesión. [Reenvío de puerto a un host remoto](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)

   Añade `Project=yt-chat` en **Tags** al crear el rol. En **EC2 → Launch instances → Name and tags → Add additional tags**, aplica la misma etiqueta a la instancia y a sus volúmenes EBS seleccionando **Instances** y **Volumes** en **Resource types**. [Etiquetar recursos de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/Using_Tags.html)

2. Abre este túnel y deja la terminal activa. Sustituye el ID de EC2 y el endpoint por los tuyos. Si `15432` está ocupado, cambia ese puerto en todos los comandos de este paso.

   ```sh
   export YTCHAT_DB_HOST='endpoint-de-rds'
   export YTCHAT_SSM_INSTANCE='i-id-de-tu-instancia'
   aws ssm start-session \
     --target "$YTCHAT_SSM_INSTANCE" \
     --document-name AWS-StartPortForwardingSessionToRemoteHost \
     --parameters "host=$YTCHAT_DB_HOST,portNumber=5432,localPortNumber=15432"
   ```

3. En otra terminal, descarga el certificado público de RDS y conecta con el usuario administrador. `PGHOSTADDR` dirige la conexión al túnel local y `PGHOST` conserva el nombre de RDS para la validación TLS. [Certificados de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html) · [Parámetros de conexión de PostgreSQL](https://www.postgresql.org/docs/17/libpq-connect.html)

   ```sh
   export YTCHAT_DB_HOST='endpoint-de-rds'
   export YTCHAT_RDS_CA="$(mktemp -d)/global-bundle.pem"
   curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
     -o "$YTCHAT_RDS_CA"
   PGHOST="$YTCHAT_DB_HOST" PGHOSTADDR=127.0.0.1 PGPORT=15432 \
     PGSSLMODE=verify-full PGSSLROOTCERT="$YTCHAT_RDS_CA" \
     psql -U ytchat_admin -d ytchat -W
   ```

   Dentro de `psql`, crea el usuario de la aplicación, asigna una contraseña nueva con `\password` y concede los permisos que necesita para crear sus tablas.

   ```sql
   CREATE ROLE ytchat_app LOGIN;
   \password ytchat_app
   GRANT CONNECT ON DATABASE ytchat TO ytchat_app;
   GRANT USAGE, CREATE ON SCHEMA public TO ytchat_app;
   \q
   ```

4. Desde `apps/api`, ejecuta las migraciones con ese usuario. Para la solicitud interactiva, prepara la URL con el endpoint real y la contraseña codificada para URL si contiene caracteres reservados. El puerto `15432` y `hostaddr=127.0.0.1` corresponden solo al túnel.

   ```text
   postgresql+psycopg://ytchat_app:CLAVE_CODIFICADA@ENDPOINT_RDS:15432/ytchat?hostaddr=127.0.0.1&sslmode=verify-full
   ```

   ```sh
   uv sync --locked
   printf 'URL de PostgreSQL de AWS a través del túnel: '
   read -rs YTCHAT_MIGRATION_URL
   printf '\n'
   DATABASE_URL="$YTCHAT_MIGRATION_URL" DB_SECRET_ARN= PGSSLROOTCERT="$YTCHAT_RDS_CA" \
     uv run alembic upgrade head
   DATABASE_URL="$YTCHAT_MIGRATION_URL" DB_SECRET_ARN= PGSSLROOTCERT="$YTCHAT_RDS_CA" \
     uv run alembic current
   uv run alembic heads
   unset YTCHAT_MIGRATION_URL
   ```

   Comprueba que `current` coincide con `heads`. La URL se introduce sin eco y las variables por comando prevalecen sobre el `.env` local. Conserva el certificado descargado para construir la imagen en el paso 6. [Migraciones Alembic del proyecto](../postgresql-connection.md#3-aplicar-y-comprobar-las-migraciones)

## 4. Crear los secretos de Lambda

En **Secrets Manager → Store a new secret**, elige **Other type of secret** y usa la pestaña **Plaintext**. Crea estos dos secretos en la región del backend. Usa la clave administrada de Secrets Manager para seguir los permisos de la plantilla tal como están.

| Nombre de ejemplo | Valor exacto |
| --- | --- |
| `yt-chat/demo/database-url` | La URL completa que aparece debajo, con tus valores |
| `yt-chat/demo/openrouter-key` | La clave de API de OpenRouter como una sola línea de texto |

```text
postgresql+psycopg://ytchat_app:CLAVE_CODIFICADA@ENDPOINT_RDS:5432/ytchat?sslmode=verify-full&sslrootcert=/var/task/certs/global-bundle.pem
```

Copia los dos ARN completos para SAM. Guarda los valores directamente en Secrets Manager como texto, sin envoltorio JSON. La URL de Lambda usa el endpoint privado y el puerto real de RDS. El certificado estará en esa ruta dentro de la imagen. [Acceso de Lambda a Secrets Manager](https://docs.aws.amazon.com/lambda/latest/dg/with-secrets-manager.html)

En **Configure secret → Tags**, añade `Project=yt-chat` a cada secreto. Si creaste una clave KMS exclusiva para la demo, aplica la misma etiqueta en **KMS → Customer managed keys → tu clave → Tags**. [Etiquetar secretos](https://docs.aws.amazon.com/secretsmanager/latest/userguide/managing-secrets_tagging.html)

## 5. Publicar la web y registrar su origen en Google

1. En **S3 → Create bucket**, crea un bucket de propósito general con nombre único. Mantén **Block all public access** y **Bucket owner enforced**. Desde la raíz del repositorio, compila React y sube primero los recursos con hash y después el HTML.

   En **Tags → Add new tag**, añade `Project=yt-chat` al bucket antes de crearlo. [Crear un bucket con etiquetas](https://docs.aws.amazon.com/AmazonS3/latest/userguide/bucket-create-tag.html)

   ```sh
   export YTCHAT_WEB_BUCKET='nombre-unico-del-bucket'
   cd apps/web
   npm ci
   npm run build
   aws s3 sync dist/assets/ "s3://$YTCHAT_WEB_BUCKET/assets/" \
     --cache-control 'public,max-age=31536000,immutable'
   aws s3 cp dist/index.html "s3://$YTCHAT_WEB_BUCKET/index.html" \
     --cache-control 'no-cache'
   cd ../..
   ```

2. En **CloudFront → Create distribution**, selecciona el bucket como origen **Amazon S3** y usa el endpoint REST del bucket. Configura **Origin access control (OAC)** para firmar las peticiones. Si la consola ofrece actualizar la política del bucket, aplica el cambio. Si lo haces manualmente, permite `s3:GetObject` al principal `cloudfront.amazonaws.com` y limita `AWS:SourceArn` al ARN de esa distribución. En **Default root object**, introduce `index.html`. En el comportamiento predeterminado, selecciona **Redirect HTTP to HTTPS** y permite `GET, HEAD`. [CloudFront con un origen S3 privado](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html)

   Para respetar el `Cache-Control` de S3, puedes crear una política para este comportamiento en **CloudFront → Policies → Cache**. Usa **Minimum TTL** y **Default TTL** de `0`, **Maximum TTL** de `31536000`, y deja fuera de la clave de caché las cookies, cabeceras y parámetros de consulta. [TTL de las políticas de caché](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-key-understand-cache-policy.html)

   En **CloudFront → Distributions → tu distribución → Tags → Manage tags**, añade `Project=yt-chat`. [Etiquetar distribuciones de CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/tagging.html)

3. Cuando termine el despliegue de CloudFront, abre su URL HTTPS y comprueba que sirve el HTML. Guarda el ID de la distribución y su origen final. Si vas a usar un dominio propio, añade el dominio alternativo a la distribución, asocia un certificado ACM de `us-east-1` y publica el registro DNS que apunta a CloudFront. [Certificados y dominios de CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html)

   Si solicitas un certificado ACM para la demo, añade `Project=yt-chat` en **Tags**. Si creas una zona alojada de Route 53 exclusiva para la demo, selecciónala en **Hosted zones** y añade la etiqueta en **Tags**. [Etiquetas en ACM](https://docs.aws.amazon.com/acm/latest/userguide/tags.html) · [Etiquetas en Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/tagging-resources.html)

   ```sh
   export YTCHAT_WEB_ORIGIN='https://d123ejemplo.cloudfront.net'
   export YTCHAT_DISTRIBUTION='ID_DISTRIBUCION'
   curl -fsSI "$YTCHAT_WEB_ORIGIN/"
   ```

4. En **Google Auth Platform → Clientes**, crea o selecciona un cliente de tipo **Aplicación web**. Si creas uno nuevo, completa primero **Marca** y **Público**. Añade el valor exacto de `YTCHAT_WEB_ORIGIN` a **Orígenes de JavaScript autorizados**, sin barra final. El flujo de ventana emergente usa el ID de cliente público y admite dejar vacías las URI de redireccionamiento. [Configurar el cliente web de Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
5. Si ya entraste en local con las cuentas que quieres autorizar, consulta sus identificadores en tu PostgreSQL local desde `apps/api`, con Docker Compose en marcha. Para incorporar otra cuenta, inicia sesión con ella en local antes de repetir la consulta. Usa los valores de `google_sub` como cadenas en el array JSON de SAM.

   ```sh
   docker compose exec -T db psql -U ytchat -d ytchat \
     -c 'SELECT display_name, google_sub FROM accounts ORDER BY display_name;'
   ```

## 6. Construir y desplegar el backend con SAM

1. Desde `apps/api`, incorpora el certificado público descargado en el paso 3 al contexto de Docker. Si abriste otra terminal, vuelve a asignar `YTCHAT_RDS_CA` a la ruta del archivo descargado.

   ```sh
   mkdir -p certs
   cp "$YTCHAT_RDS_CA" certs/global-bundle.pem
   ```

   Añade esta línea a `apps/api/Dockerfile` en la etapa final, justo antes de `CMD`. La plantilla usa el directorio `apps/api` como contexto. Conserva esta preparación para los siguientes builds.

   ```dockerfile
   COPY certs/global-bundle.pem /var/task/certs/global-bundle.pem
   ```

2. Valida y construye desde `apps/api`. La plantilla declara `x86_64`. El resultado esperado de Docker es `linux/amd64`, también si ejecutas el build en un Mac ARM. Si obtienes otra arquitectura, actualiza SAM CLI y reconstruye. También puedes usar un entorno Docker x86_64 para producir la misma imagen. El último comando comprueba que Node arranca y que la CA está en la ruta configurada.

   ```sh
   sam validate --lint
   sam build
   docker image inspect backend:v1 --format '{{.Os}}/{{.Architecture}}'
   docker run --rm --platform linux/amd64 --entrypoint /bin/sh backend:v1 \
     -c 'node --version && test -s /var/task/certs/global-bundle.pem'
   ```

   [Build de imágenes con SAM](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-using-build.html) · [Requisitos de imágenes Lambda](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html)
3. Ejecuta el despliegue guiado.

   ```sh
   sam deploy --guided --stack-name "$YTCHAT_STACK" --region "$AWS_REGION" \
     --tags "Project=yt-chat"
   ```

   | Parámetro de SAM | Valor |
   | --- | --- |
   | `WebOrigin` | El origen HTTPS del paso 5, sin barra final |
   | `GoogleClientId` | El ID del cliente web de Google |
   | `GoogleAllowedSubjects` | Array JSON con al menos un `sub`. Ejemplo de formato `["123456789012345678901"]` |
   | `DatabaseSecretArn` | ARN del secreto con la URL PostgreSQL |
   | `OpenRouterSecretArn` | ARN del secreto con la clave de OpenRouter |
   | `OpenRouterModel` | ID del modelo que has probado, con su formato `proveedor/modelo` |
   | `OpenRouterProvider` | Déjalo vacío para selección automática o indica el proveedor que hayas probado |
   | `ModelContextWindow` | Ventana documentada del modelo, al menos `153500` para los límites actuales |
   | `SubnetIds` | Los dos IDs de subred privada, separados por coma |
   | `SecurityGroupIds` | El ID del grupo `ytchat-lambda` |

   Permite que SAM cree el repositorio ECR para la imagen y el rol IAM del stack si el asistente lo solicita. Si señala que API Gateway carece de un autorizador, la autenticación de las rutas privadas está implementada en FastAPI. Revisa el conjunto de cambios, confirma el despliegue y guarda la configuración si quieres reutilizarla. [Referencia de `sam deploy`](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html) · [Configuración del modelo](../../../apps/api/README.md#ejecutar-en-local)

   CloudFormation propaga la etiqueta del stack a los recursos compatibles. Después del despliegue, comprueba la función Lambda, la HTTP API y su etapa `$default`. Si falta la etiqueta en la API o en la etapa, usa el [paso de etiquetado de API Gateway](aws-console-deployment.md#7-crear-api-gateway-y-conectar-cloudfront). Abre el repositorio de la imagen en **ECR → Private repositories → tu repositorio → Tags** y añade `Project=yt-chat` si SAM lo creó por separado. [Propagación de etiquetas del stack](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-resource-tags.html)

4. Recupera el dominio de la API desde el stack y prueba el backend antes de conectarlo a CloudFront. Las dos comprobaciones deben devolver HTTP 200 y `{"status":"ok"}`. La segunda confirma conectividad con PostgreSQL. El estado de las migraciones se verifica con Alembic en el paso 3.

   ```sh
   export YTCHAT_API_DOMAIN="$(aws cloudformation describe-stacks \
     --stack-name "$YTCHAT_STACK" \
     --query "Stacks[0].Outputs[?OutputKey=='ApiDomain'].OutputValue | [0]" \
     --output text)"
   curl -fsS "https://$YTCHAT_API_DOMAIN/api/health"
   curl -fsS "https://$YTCHAT_API_DOMAIN/api/ready"
   ```

## 7. Enrutar la API por CloudFront

1. En **CloudFront → Distributions → tu distribución → Origins**, añade un origen con el dominio `ApiDomain`. Introduce solo el nombre del host, deja **Origin path** vacío y configura **HTTPS only** para la conexión al origen. La API usa la etapa `$default` y espera recibir la ruta completa `/api/…`.
2. En **Behaviors → Create behavior**, configura el patrón `/api/*` con ese origen. Usa **Redirect HTTP to HTTPS**, habilita los siete métodos HTTP, elige **CachingDisabled** como política de caché y **AllViewerExceptHostHeader** como política de reenvío. Esta política conserva las cookies de sesión, `Origin` y los parámetros de consulta, y ajusta `Host` para API Gateway. Mantén el comportamiento por defecto apuntando a S3. [Políticas de CloudFront para API Gateway](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/template-preconfigured-origin-settings.html)
3. Espera a que CloudFront termine de desplegar el cambio. Comprueba que las mismas rutas responden desde el dominio web.

   ```sh
   curl -fsS "$YTCHAT_WEB_ORIGIN/api/health"
   curl -fsS "$YTCHAT_WEB_ORIGIN/api/ready"
   ```

## 8. Validar la demo

1. Abre la URL HTTPS en el navegador. Inicia sesión con una cuenta autorizada, recarga la página y comprueba que sigues dentro. Cierra sesión y confirma que vuelve el botón de Google. Si tienes una segunda cuenta fuera de la lista, comprueba que recibe un rechazo.
2. Crea un chat con un vídeo público conocido que tenga subtítulos. Comprueba que se ven la transcripción y el rango de contexto. Envía una pregunta y verifica que la respuesta se guarda. Recarga y vuelve a abrir el chat.
3. Revisa el registro de Lambda en **CloudWatch → Log groups** durante las pruebas o consulta los últimos eventos desde la terminal.

   ```sh
   sam logs --stack-name "$YTCHAT_STACK" --name Backend --tail
   ```

   | Síntoma | Primera comprobación |
   | --- | --- |
   | CloudFront devuelve 403 en `/` | Revisa el OAC, la política del bucket y que `index.html` exista en la raíz de S3. |
   | Funciona `/api/health` pero `/api/ready` devuelve 503 | Revisa el ARN del secreto, el acceso HTTPS a Secrets Manager, el puerto `5432`, el DNS de RDS y la CA dentro de la imagen. |
   | La API devuelve HTML o falla solo por CloudFront | Revisa el patrón `/api/*`, el origen seleccionado y que **Origin path** esté vacío. |
   | Google rechaza el origen, aparece `invalid_origin` o se pierde la sesión | Compara la URL del navegador, el origen permitido en Google y `WebOrigin`. Revisa el reenvío de `Origin` y que el navegador reciba y reenvíe la cookie. |
   | La importación devuelve `video_provider_unavailable` o tarda demasiado | Prueba otro vídeo público con subtítulos y comprueba la salida HTTPS y los fallos de YouTube desde la región de Lambda. |
   | Una pregunta devuelve `generation_route_unavailable` o un 504 | Comprueba el modelo, la clave y el proveedor de OpenRouter. Revisa la duración de Lambda en CloudWatch. La función tiene 29 segundos y HTTP API admite hasta 30 segundos de integración. |

   [Contrato y errores del backend](../../../apps/api/README.md#contrato-http) · [Cuotas de HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)

   Cuando aparezca el grupo `/aws/lambda/<nombre-físico-de-la-función>`, copia su ARN desde **CloudWatch → Log groups** y aplica `Project=yt-chat` con el comando del [paso de validación de la consola](aws-console-deployment.md#8-validar-y-actualizar-la-demo). Aplica el mismo procedimiento a cualquier grupo de logs que crees para la API.

## 9. Actualizar la demo y gestionar los recursos

- **Backend.** Aplica las migraciones pendientes con el procedimiento del paso 3 y revisa su compatibilidad con la versión en servicio. Desde `apps/api`, ejecuta `sam build` y `sam deploy --tags "Project=yt-chat"` si guardaste la configuración guiada. Vuelve a comprobar `/api/health`, `/api/ready` y el flujo que cambió.
- **Frontend.** Repite el build y la subida del paso 5, en el mismo orden. Si CloudFront conserva HTML anterior, invalida `/` e `/index.html` con `aws cloudfront create-invalidation --distribution-id "$YTCHAT_DISTRIBUTION" --paths "/" "/index.html"`. Los recursos de Vite tienen nombres con hash.
- **Entorno.** Cierra el túnel al terminar. Puedes parar la instancia de migraciones si la reutilizarás o retirarla si ya tienes otro acceso administrativo. Ajusta la retención de logs en CloudWatch y revisa el coste de RDS, NAT y los recursos de apoyo.
- **Retirada.** Si dejas de usar la demo, planifica la copia o instantánea de los datos que quieras conservar. El stack y los recursos creados manualmente se gestionan por separado. Revisa CloudFront, S3, RDS, EC2, NAT y su IP elástica si se asignó una, además de los secretos, ECR y los logs.

## Consultar el gasto de YT Chat en Cost Explorer

1. Si ya desplegaste la demo, abre **Resource Groups → Tag Editor**, elige la región del despliegue y busca los tipos de recursos compatibles sin filtrar aún por `Project`. Identifica los recursos por nombre o ID y aplica `Project=yt-chat`. Usa las instrucciones de cada servicio para los recursos que no aparezcan en Tag Editor. [Buscar recursos en Tag Editor](https://docs.aws.amazon.com/tag-editor/latest/userguide/find-resources-to-tag.html)
2. En **Billing and Cost Management → Cost allocation tags**, selecciona la clave `Project` y pulsa **Activate**. Si usas AWS Organizations, hazlo desde la cuenta de administración. La clave puede tardar hasta 24 horas en aparecer después de aplicarla y hasta otras 24 horas en activarse. [Activar etiquetas de asignación de costes](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html)
3. Abre **Cost Explorer**, selecciona el periodo y en **Filters → Tag** elige la clave `Project` y el valor `yt-chat`. En **Group by**, selecciona **Service** para ver cuánto aporta cada servicio al gasto etiquetado. [Filtros de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-filtering.html)
4. Si necesitas revisar un periodo anterior a la activación, en **Cost allocation tags → Backfill tags** puedes solicitar hasta 12 meses de datos. AWS solo puede atribuir gastos de fechas en las que el recurso ya tenía la etiqueta. [Recuperar datos históricos de etiquetas](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-allocation-backfill.html)
