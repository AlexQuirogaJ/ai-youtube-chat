# Desplegar YT Chat desde la consola de AWS

**Guía archivada.** Los comandos corresponden a la revisión `b32968b1ca84`, que conserva el Dockerfile de Lambda. [Guía de despliegue vigente](../aws-deployment.md)

Esta guía crea una demo con acceso limitado a cuentas de Google autorizadas. La infraestructura se configura desde la consola de AWS.

**CodeBuild construye la imagen Docker del backend** y la publica en Amazon ECR. AWS Lambda usa esa imagen para ejecutar la API. La imagen incluye el código Python, sus dependencias, Node.js y el certificado público que Lambda usa para verificar la conexión TLS con RDS.

**PostgreSQL se ejecuta por separado en Amazon RDS**, donde se guardan los datos. Lambda obtiene la URL de conexión desde Secrets Manager. Para cambiar el esquema de la base de datos, aplica las migraciones de Alembic desde una instancia EC2 dentro de la VPC, a través de una sesión en el navegador.

La compilación de React y la preparación del ZIP se hacen en tu equipo. Puedes seguir el recorrido sin instalar AWS CLI, SAM CLI ni Docker en tu equipo para el despliegue. Para automatizar la creación de Lambda y API Gateway sigue la [guía con SAM](aws-deployment.md).

## Servicios utilizados

### Publicación de la web y ejecución de la API

| Sigla o nombre corto | Nombre completo | Para qué sirve en YT Chat |
| --- | --- | --- |
| S3 | Amazon Simple Storage Service | Guarda el build de React en un bucket privado y el ZIP del backend en otro bucket privado. |
| CloudFront | Amazon CloudFront | Sirve React por HTTPS y dirige las peticiones a `/api/*` hacia API Gateway bajo el mismo dominio. |
| OAC | Origin Access Control | Permite que CloudFront lea los archivos del bucket web privado mediante peticiones firmadas. Es una configuración de CloudFront. |
| API Gateway | Amazon API Gateway | Recibe las peticiones HTTP de la API, aplica los límites de tráfico e invoca Lambda. |
| Lambda | AWS Lambda | Ejecuta FastAPI para gestionar sesiones, chats, subtítulos y preguntas. |
| ACM | AWS Certificate Manager | Proporciona el certificado HTTPS de CloudFront si configuras un dominio propio. |

### Construcción y publicación de la imagen

| Sigla o nombre corto | Nombre completo | Para qué sirve en YT Chat |
| --- | --- | --- |
| CodeBuild | AWS CodeBuild | Construye la imagen Docker del backend a partir del ZIP y la publica en ECR. |
| ECR | Amazon Elastic Container Registry | Almacena las versiones de la imagen Docker que Lambda usa para ejecutar el backend. |

### Datos, red y operación

| Sigla o nombre corto | Nombre completo | Para qué sirve en YT Chat |
| --- | --- | --- |
| RDS | Amazon Relational Database Service | Aloja PostgreSQL y guarda las cuentas, sesiones, chats y transcripciones. |
| VPC | Amazon Virtual Private Cloud | Aloja RDS y los componentes que necesitan acceder a la base desde subredes privadas. |
| NAT Gateway | Network Address Translation Gateway | Da salida a Internet a Lambda y al equipo de migraciones desde las subredes privadas. |
| EC2 | Amazon Elastic Compute Cloud | Proporciona la instancia temporal desde la que se ejecuta Alembic contra RDS. |
| SSM / Session Manager | AWS Systems Manager Session Manager | Abre una sesión de terminal en la instancia EC2 desde el navegador, sin IP pública ni SSH. |
| IAM | AWS Identity and Access Management | Define qué recursos pueden usar Lambda, CodeBuild y la instancia EC2 mediante roles y políticas. |
| Secrets Manager | AWS Secrets Manager | Guarda la URL de PostgreSQL y la clave de OpenRouter que lee Lambda. |
| KMS | AWS Key Management Service | Gestiona las claves de cifrado. La guía contempla permisos adicionales si cifras los secretos con una clave propia. |
| CloudWatch Logs | Amazon CloudWatch Logs | Centraliza los registros de CodeBuild y Lambda para comprobar el despliegue y diagnosticar errores. |

### Servicios externos

| Sigla o nombre corto | Nombre completo | Para qué sirve en YT Chat |
| --- | --- | --- |
| GIS | Google Identity Services | Permite iniciar sesión con una cuenta de Google. La aplicación usa el identificador de esa cuenta para controlar el acceso a la demo. |
| YouTube | YouTube | Aloja los vídeos. El navegador los reproduce y el backend obtiene los subtítulos disponibles. |
| OpenRouter | OpenRouter | Recibe la pregunta y su contexto, y la envía al modelo configurado para generar la respuesta. |

## 1. Elegir región y preparar RDS

En los campos **Tags** de AWS, usa la clave `Project` y el valor `yt-chat`. Activa la clave en facturación en cuanto hayas etiquetado el primer recurso. [Activar la etiqueta y consultar el gasto](aws-deployment.md#consultar-el-gasto-de-yt-chat-en-cost-explorer)

1. Entra en la consola de AWS con la cuenta que alojará la demo. Elige una región, por ejemplo `eu-west-1`. Usa esa región en VPC, RDS, EC2, CodeBuild, ECR, Lambda, API Gateway y Secrets Manager. Ten a mano Node.js 22.12 o posterior, npm, curl y zip para preparar los archivos en tu equipo.
2. Crea y etiqueta la VPC, las subredes, el NAT gateway y su IP elástica, si se asignó una, los grupos de seguridad y RDS siguiendo [Crear la red y PostgreSQL](aws-deployment.md#2-crear-la-red-y-postgresql). Anota los IDs de las subredes privadas, el grupo `ytchat-lambda`, el endpoint de RDS y el usuario administrador.
3. En **S3 → Create bucket**, crea un bucket privado para el código de CodeBuild y de la tarea de migración. En **Tags → Add new tag**, añade `Project=yt-chat`. Usa un nombre único, habilita **Block all public access** y conserva el cifrado predeterminado con claves de S3. Este bucket es independiente del que servirá el frontend.

## 2. Preparar y subir el ZIP del backend

Desde la raíz del repositorio, prepara una copia de los archivos que necesita la imagen y de las migraciones. La instrucción `COPY` incorpora el certificado público de RDS al Dockerfile de esa copia. [Certificados de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)

```sh
export YTCHAT_PACKAGE_DIR="$(mktemp -d)"
mkdir -p "$YTCHAT_PACKAGE_DIR/src/certs"
cp apps/api/Dockerfile apps/api/.dockerignore apps/api/pyproject.toml \
  apps/api/uv.lock apps/api/alembic.ini "$YTCHAT_PACKAGE_DIR/src/"
cp -R apps/api/app apps/api/migrations "$YTCHAT_PACKAGE_DIR/src/"
curl -fsSL https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
  -o "$YTCHAT_PACKAGE_DIR/src/certs/global-bundle.pem"
printf '\nCOPY certs/global-bundle.pem /var/task/certs/global-bundle.pem\n' \
  >> "$YTCHAT_PACKAGE_DIR/src/Dockerfile"
```

Guarda el siguiente bloque como `buildspec.yml` en `$YTCHAT_PACKAGE_DIR/src/`. Las variables `ECR_REGISTRY`, `ECR_REPOSITORY` e `IMAGE_TAG` se rellenarán en la consola de CodeBuild.

```yaml
version: 0.2

phases:
  pre_build:
    commands:
      - aws ecr get-login-password --region "$AWS_DEFAULT_REGION" | docker login --username AWS --password-stdin "$ECR_REGISTRY"
      - export IMAGE_URI="$ECR_REGISTRY/$ECR_REPOSITORY:$IMAGE_TAG"
  build:
    commands:
      - docker buildx build --platform linux/amd64 --provenance=false --sbom=false --load --tag "$IMAGE_URI" .
      - docker run --rm --entrypoint /bin/sh "$IMAGE_URI" -c 'node --version && test -s /var/task/certs/global-bundle.pem'
      - docker push "$IMAGE_URI"
```

Empaqueta el contenido de `src` para que `buildspec.yml` y `Dockerfile` queden en la raíz del ZIP. El paquete se prepara a partir de los archivos enumerados arriba. Mantén las credenciales en Secrets Manager.

```sh
(
  cd "$YTCHAT_PACKAGE_DIR/src" || exit
  zip -qr ../yt-chat-backend-v1.zip . \
    -x '*/__pycache__/*' '*.pyc' '.env*' '*/.env*'
)
printf '%s\n' "$YTCHAT_PACKAGE_DIR/yt-chat-backend-v1.zip"
```

En el bucket privado de código, selecciona **Upload → Add files** y sube `yt-chat-backend-v1.zip` en la raíz. Anota el nombre del bucket y la clave del objeto. [Origen S3 para CodeBuild](https://docs.aws.amazon.com/codebuild/latest/userguide/sample-docker.html)

## 3. Aplicar las migraciones desde el navegador

1. En **IAM → Roles → Create role**, elige **EC2** como servicio de confianza y adjunta la política administrada `AmazonSSMManagedInstanceCore`. En **Tags**, añade `Project=yt-chat`. Añade al rol una política con permiso `s3:GetObject` sobre `arn:aws:s3:::NOMBRE_BUCKET/yt-chat-backend-*.zip` para descargar los ZIP versionados.
2. En **EC2 → Launch instances**, elige una AMI estándar y reciente de Amazon Linux 2023. Selecciona una subred privada con salida a Internet, el grupo de seguridad `ytchat-migrations` del paso 1 y **Disable** para la IP pública. En **Advanced details → IAM instance profile**, selecciona el rol de EC2. Puedes prescindir del par de claves, ya que la conexión se establece con Session Manager. Espera a que la instancia aparezca como nodo disponible en Systems Manager.

   En **Name and tags → Add additional tags**, añade `Project=yt-chat` y selecciona **Instances** y **Volumes** en **Resource types** para etiquetar la instancia y sus volúmenes EBS.

3. En la instancia, selecciona **Connect → Session Manager → Connect**. Ejecuta estos comandos en el terminal del navegador y sustituye el bucket y el endpoint.

   ```sh
   bash
   ```

   ```sh
   export YTCHAT_SOURCE_BUCKET='nombre-del-bucket-de-codigo'
   export YTCHAT_SOURCE_KEY='yt-chat-backend-v1.zip'
   export YTCHAT_DB_HOST='endpoint-de-rds'
   export YTCHAT_MIGRATIONS_DIR="$(mktemp -d)"
   cd "$YTCHAT_MIGRATIONS_DIR" || exit
   sudo dnf install -y postgresql17 unzip
   aws s3 cp "s3://$YTCHAT_SOURCE_BUCKET/$YTCHAT_SOURCE_KEY" backend.zip
   unzip -q backend.zip
   export PGSSLROOTCERT="$YTCHAT_MIGRATIONS_DIR/certs/global-bundle.pem"
   PGSSLMODE=verify-full \
     psql -h "$YTCHAT_DB_HOST" -p 5432 -U ytchat_admin -d ytchat -W
   ```

   Usa la contraseña del administrador de RDS en la solicitud de `psql`. Dentro de `psql`, ejecuta las [sentencias para crear `ytchat_app` y concederle permisos](aws-deployment.md#3-crear-el-usuario-de-la-app-y-aplicar-alembic) del punto 3 de esa sección. Sal con `\q`. [Conexión mediante Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)
4. En la misma sesión del navegador, ejecuta Alembic con `ytchat_app`. Usa una URL como la siguiente, con el endpoint privado y la contraseña codificada para URL si contiene caracteres reservados. El certificado se toma de `PGSSLROOTCERT`.

   ```text
   postgresql+psycopg://ytchat_app:CLAVE_CODIFICADA@ENDPOINT_RDS:5432/ytchat?sslmode=verify-full
   ```

   ```sh
   curl -fsSL https://astral.sh/uv/0.9.4/install.sh -o "$YTCHAT_MIGRATIONS_DIR/install-uv.sh"
   sh "$YTCHAT_MIGRATIONS_DIR/install-uv.sh"
   export PATH="$HOME/.local/bin:$PATH"
   uv sync --locked --python 3.13
   printf 'URL PostgreSQL con el usuario ytchat_app: '
   read -rs YTCHAT_MIGRATION_URL
   printf '\n'
   DATABASE_URL="$YTCHAT_MIGRATION_URL" uv run alembic upgrade head
   DATABASE_URL="$YTCHAT_MIGRATION_URL" uv run alembic current
   uv run alembic heads
   unset YTCHAT_MIGRATION_URL
   ```

   Comprueba que `current` coincide con `heads`. Cierra la sesión y detén la instancia EC2 si has terminado con las migraciones. [Instalación de uv](https://docs.astral.sh/uv/getting-started/installation/)

## 4. Crear los secretos y publicar la web

1. En **Secrets Manager**, crea y etiqueta los secretos de texto para PostgreSQL y OpenRouter siguiendo [Crear los secretos de Lambda](aws-deployment.md#4-crear-los-secretos-de-lambda). Guarda los ARN completos. La URL del secreto usa `sslrootcert=/var/task/certs/global-bundle.pem`, la ruta de la CA que incorpora la imagen.
2. En **S3 → Create bucket**, crea el bucket privado para la web. En **Tags → Add new tag**, añade `Project=yt-chat`. Conserva **Block all public access** y **Bucket owner enforced**. Desde `apps/web`, en tu equipo, ejecuta `npm ci` y `npm run build`.
3. En el bucket web, elige **Upload → Add folder** y selecciona `apps/web/dist/assets` para dejar la carpeta `assets/` en la raíz. En **Properties → Metadata**, añade el encabezado de sistema `Cache-Control` con el valor `public,max-age=31536000,immutable`. En otra subida, elige **Add files** y selecciona `apps/web/dist/index.html`. Usa `Cache-Control: no-cache` para ese objeto. Comprueba que la raíz del bucket contiene `index.html` y `assets/`. [Subir archivos y carpetas desde S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/upload-objects.html)
4. Crea y etiqueta la distribución CloudFront con S3 como origen privado y `index.html` como objeto raíz. Autoriza el origen HTTPS en Google y guarda el ID del cliente web. Sigue los puntos 2 a 4 de [Publicar la web y registrar su origen en Google](aws-deployment.md#5-publicar-la-web-y-registrar-su-origen-en-google). Si vas a autorizar cuentas por `sub`, sigue también el punto 5. Abre la URL HTTPS en el navegador para comprobar que carga el HTML.

## 5. Crear ECR y construir la imagen con CodeBuild

1. En **Elastic Container Registry → Private repositories → Create repository**, crea `yt-chat-backend`. En **Tags**, añade `Project=yt-chat` al repositorio. Usa etiquetas de imagen inmutables para identificar cada build, como `v1`, `v2` o una revisión de Git. Copia el ARN del repositorio y su URI. El registro es la parte de la URI anterior a `/yt-chat-backend`.
2. En **CodeBuild → Build projects → Create build project**, crea `yt-chat-backend` con estos valores.

   | Campo | Valor |
   | --- | --- |
   | **Source provider** | Amazon S3. Selecciona el bucket de código y el objeto `yt-chat-backend-v1.zip`. |
   | **Environment** | Selecciona **EC2** como tipo de cómputo del proyecto. Usa una imagen administrada Linux **x86_64** con Docker y Buildx, por ejemplo una versión actual de Ubuntu **Standard**. Habilita **Privileged** para construir con Docker. |
   | **VPC** | Deja el proyecto fuera de tu VPC. El build lee S3, obtiene las imágenes base y publica en ECR. |
   | **Service role** | Crea un rol de servicio para este proyecto y anota su nombre. |
   | **Environment variables** | `ECR_REGISTRY` con el hostname del registro, `ECR_REPOSITORY=yt-chat-backend`, `IMAGE_TAG=v1`. |
   | **Buildspec** | **Use a buildspec file** y conserva el archivo raíz `buildspec.yml`. |
   | **Artifacts y logs** | **No artifacts**. Habilita CloudWatch Logs. |
   | **Tags** | Añade `Project=yt-chat` al proyecto de CodeBuild. |

   [Crear un proyecto CodeBuild](https://docs.aws.amazon.com/codebuild/latest/userguide/create-project.html)
3. En **IAM → Roles → rol de CodeBuild**, añade `Project=yt-chat` desde **Tags**. En **Add permissions → Create inline policy**, abre la pestaña **JSON** y añade esta política. Sustituye `ARN_REPOSITORIO_ECR` por el del repositorio.

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": "ecr:GetAuthorizationToken",
         "Resource": "*"
       },
       {
         "Effect": "Allow",
         "Action": [
           "ecr:BatchCheckLayerAvailability",
           "ecr:InitiateLayerUpload",
           "ecr:UploadLayerPart",
           "ecr:CompleteLayerUpload",
           "ecr:PutImage",
           "ecr:BatchGetImage"
         ],
         "Resource": "ARN_REPOSITORIO_ECR"
       }
     ]
   }
   ```

   Comprueba también que el rol tiene `s3:GetObject` sobre el ZIP y los permisos para escribir los logs del proyecto. [Permisos para publicar en ECR](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-push-iam.html)
4. Pulsa **Start build**. Comprueba que termina en **Succeeded** y que ECR muestra la etiqueta `v1`. Copia la URI de la imagen. El build construye explícitamente para `linux/amd64` y verifica que Node y el certificado de RDS están disponibles. [Construir y publicar una imagen con CodeBuild](https://docs.aws.amazon.com/codebuild/latest/userguide/sample-docker.html)

## 6. Crear la función Lambda

1. En **IAM → Roles → Create role**, selecciona **Lambda** como servicio de confianza. Adjunta `AWSLambdaVPCAccessExecutionRole`, que incluye permisos para las interfaces de red y los logs. En **Tags**, añade `Project=yt-chat`. Añade una política en línea con `secretsmanager:GetSecretValue` sobre los dos ARN del paso 4. Si usaste una clave KMS propia para cifrar los secretos, concede también `kms:Decrypt` sobre esa clave. [Permisos de Lambda en una VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)
2. En **ECR → yt-chat-backend → Permissions**, permite que el principal de servicio `lambda.amazonaws.com` lea la imagen. Para la función y el repositorio en la misma cuenta, usa los permisos `ecr:BatchGetImage` y `ecr:GetDownloadUrlForLayer`. [Política de repositorio de ECR para Lambda](https://docs.aws.amazon.com/lambda/latest/dg/images-create.html)
3. En **Lambda → Create function → Container image**, escribe `yt-chat-backend` como nombre, elige la imagen de ECR con etiqueta `v1` y selecciona arquitectura **x86_64**. Usa el rol del punto 1. El comando de arranque viene del Dockerfile. [Crear una Lambda desde una imagen](https://docs.aws.amazon.com/prescriptive-guidance/latest/patterns/deploy-lambda-functions-with-container-images.html)

   En la función creada, abre **Configuration → Tags**, selecciona **Manage tags** y añade `Project=yt-chat`. [Etiquetar funciones Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-tags.html)

4. En **Configuration → General configuration → Edit**, fija **1024 MB** de memoria y **29 segundos** de timeout. En **Configuration → VPC → Edit**, elige la VPC de RDS, las subredes privadas con salida por NAT y el grupo `ytchat-lambda`.
5. En **Configuration → Environment variables → Edit**, añade los valores de la tabla. Para mantener la demo privada, rellena al menos una de las dos listas de Google. Si rellenas ambas, se admite cualquier cuenta cuyo `sub` o correo verificado figure en ellas. [Configuración de la aplicación](../../../apps/api/app/config.py)

   | Variable | Valor |
   | --- | --- |
   | `WEB_ORIGIN` | URL HTTPS de CloudFront o del dominio propio, sin barra final |
   | `GOOGLE_CLIENT_ID` | ID del cliente web de Google |
   | `GOOGLE_ALLOWED_EMAILS` | Array JSON de direcciones Gmail autorizadas, por ejemplo `["ana@gmail.com"]` |
   | `GOOGLE_ALLOWED_SUBJECTS` | Array JSON de identificadores `sub` autorizados, por ejemplo `["123456789012345678901"]` |
   | `DB_SECRET_ARN` | ARN del secreto con la URL PostgreSQL |
   | `OPENROUTER_SECRET_ARN` | ARN del secreto con la clave de OpenRouter |
   | `OPENROUTER_MODEL` | ID del modelo de OpenRouter que probaste en local |
   | `OPENROUTER_PROVIDER` | Proveedor probado, o vacío para selección automática |
   | `MODEL_CONTEXT_WINDOW` | Ventana documentada del modelo, al menos `153500` para los límites actuales |

## 7. Crear API Gateway y conectar CloudFront

1. En **API Gateway → Create API → HTTP API → Build**, crea `yt-chat-api` y añade una integración **Lambda** con `yt-chat-backend`. En **Routes**, configura el método **ANY** y la ruta `/api/{proxy+}` con esa integración. Si el asistente crea una ruta de ejemplo, puedes quitarla tras guardar la ruta de YT Chat. Usa la etapa `$default` con despliegue automático. [Crear una HTTP API desde la consola](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop.html)
2. En **Integrations**, verifica **Payload format version 2.0**. En **Stages → $default**, configura el límite predeterminado de **10 solicitudes por segundo** y ráfaga de **20** para reproducir la plantilla. La consola de API Gateway concede a la integración permiso para invocar Lambda. Deja el autorizador de la ruta en **NONE**, ya que FastAPI comprueba la sesión en las rutas privadas. El navegador accede a la API bajo el mismo origen de la web a través de CloudFront. [Formato de payload para Lambda](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-develop-integrations-lambda.html) · [Límites de HTTP API](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)

   Aplica `Project=yt-chat` a la HTTP API y directamente a su etapa `$default` para la asignación de costes. Desde **AWS CloudShell** o tu terminal con AWS CLI, sustituye la región y el ID que aparecen en API Gateway y ejecuta estos comandos. [Recursos etiquetables de API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-tagging-supported-resources.html) · [Referencia de `apigatewayv2 tag-resource`](https://docs.aws.amazon.com/cli/latest/reference/apigatewayv2/tag-resource.html)

   ```sh
   YTCHAT_API_REGION='eu-west-1'
   YTCHAT_API_ID='id-de-tu-http-api'
   YTCHAT_API_ARN="arn:aws:apigateway:${YTCHAT_API_REGION}::/apis/${YTCHAT_API_ID}"
   aws apigatewayv2 tag-resource --region "$YTCHAT_API_REGION" \
     --resource-arn "$YTCHAT_API_ARN" --tags Project=yt-chat
   aws apigatewayv2 tag-resource --region "$YTCHAT_API_REGION" \
     --resource-arn "${YTCHAT_API_ARN}/stages/\$default" --tags Project=yt-chat
   ```

3. Copia la **Invoke URL** de la etapa y abre en el navegador esa URL con `/api/health` y después con `/api/ready`. Ambas deben mostrar `{"status":"ok"}`. La segunda comprueba el acceso a PostgreSQL.
4. En la distribución CloudFront, crea el origen de la API con el hostname de la **Invoke URL** y añade el comportamiento `/api/*`. Sigue los dos primeros puntos de [Enrutar la API por CloudFront](aws-deployment.md#7-enrutar-la-api-por-cloudfront) para conservar las cookies, reenvíar `Origin` y desactivar la caché. Cuando termine la actualización, abre `/api/health` y `/api/ready` en el dominio de la web.

## 8. Validar y actualizar la demo

- **Validación.** Abre el dominio HTTPS, entra con una cuenta autorizada, importa un vídeo público con subtítulos, envía una pregunta y recarga la página para comprobar que persiste. Si falla, consulta **CloudWatch → Log groups → /aws/lambda/yt-chat-backend** y la [tabla de diagnóstico de la demo](aws-deployment.md#8-validar-la-demo).
- **Etiquetas de logs.** En **CloudWatch → Log groups**, localiza los grupos creados tras el primer build y la primera invocación, normalmente `/aws/codebuild/yt-chat-backend` y `/aws/lambda/yt-chat-backend`. Copia el ARN de cada grupo sin el sufijo `:*` y ejecuta este comando para cada uno desde **AWS CloudShell** en la región del despliegue o desde tu terminal con AWS CLI configurada para esa región. Repite el paso si configuras un grupo de acceso para API Gateway. [Etiquetar grupos de logs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/Working-with-log-groups-and-streams.html#tag-log-groups)

  ```sh
  aws logs tag-resource --resource-arn 'ARN_DEL_GRUPO_SIN_COMODIN' --tags Project=yt-chat
  ```

- **Backend.** Genera un ZIP con la nueva versión y actualiza el objeto fuente de CodeBuild. Si hay migraciones, indica la nueva clave en `YTCHAT_SOURCE_KEY` y aplícalas desde Session Manager. Comprueba la revisión antes de actualizar Lambda. En CodeBuild, usa **Start build with overrides** para indicar una etiqueta `IMAGE_TAG` nueva. En **Lambda → Code → Deploy new image**, elige esa etiqueta y vuelve a probar la API. Cada despliegue de Lambda usa el digest de la imagen seleccionada. [Actualizar código de Lambda basado en imagen](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html)
- **Frontend.** Compila React y sube los recursos antes que el HTML. Si CloudFront sigue sirviendo la versión anterior, entra en **CloudFront → Distributions → tu distribución → Invalidations**, crea una invalidación y añade `/` y `/index.html`.
- **Costes y retirada.** Sigue [Consultar el gasto de YT Chat en Cost Explorer](aws-deployment.md#consultar-el-gasto-de-yt-chat-en-cost-explorer) para activar `Project`, filtrar por `yt-chat` y revisar el gasto por servicio. Los recursos de este recorrido se administran individualmente en la consola. Conserva una instantánea de RDS si necesitas recuperar los datos antes de retirar el entorno.
