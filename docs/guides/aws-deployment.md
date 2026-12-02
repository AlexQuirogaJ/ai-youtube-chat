# Desplegar YT Chat en una EC2 con Docker Compose y Cloudflare

Una EC2 ejecuta Caddy y FastAPI. Caddy sirve React y reenvía `/api/*` a FastAPI. Cloudflare publica un único subdominio y filtra el tráfico con su firewall de aplicaciones web (WAF). PostgreSQL sigue en RDS privado. El despliegue es manual desde Session Manager y se actualiza con `git pull`.

## Arquitectura del despliegue

### Tráfico de la aplicación

En `eu-north-1`, la VPC aloja EC2 con una IP elástica en una subred pública y RDS en subredes privadas. El Internet Gateway conecta EC2 con Cloudflare y con los servicios externos de la API. El navegador se comunica con Google para iniciar sesión.

```mermaid
flowchart TB
    User["Navegador"] -->|"HTTPS · chat.tudominio.com"| CF["Cloudflare<br/>DNS, HTTPS y WAF"]
    CF --> EC2

    subgraph EC2["EC2 · Docker Compose"]
        Caddy["Caddy · puerto 443"] -->|"Sirve los archivos"| Web["React · dist/"]
        Caddy -->|"HTTP interno · /api/*"| API["FastAPI + Uvicorn<br/>Puerto interno 8000"]
        Env["/etc/yt-chat/api.env"] -->|"Variables de entorno"| API
    end

    API -->|"TLS · 5432"| DB["RDS · PostgreSQL 17"]
    API -->|"HTTPS"| External["Google · autenticación<br/>YouTube · subtítulos<br/>OpenRouter · generación"]
    API -->|"HTTPS · Filtro inteligente"| Gemini["Gemini · embeddings"]
```

### Despliegue y administración

Publicas los cambios en GitHub y entras en EC2 por Session Manager. Puedes consultar el gasto en Cost Explorer con la etiqueta `Project=yt-chat`.

```mermaid
flowchart TB
    Admin["Tu equipo"] --> SSM["Systems Manager<br/>Session Manager"]
    SSM -->|"Terminal"| CLI["EC2<br/>Git, Docker y Alembic"]
    CLI -->|"git pull"| GitHub["GitHub"]
    CLI -->|"Descarga"| Images["Registros de<br/>imágenes base"]
    CLI -->|"Migraciones con TLS"| DB["RDS · PostgreSQL 17"]
```

## Servicios y componentes utilizados

| Servicio o componente | Para qué sirve en YT Chat |
| --- | --- |
| Cloudflare DNS y proxy | Publica `chat.tudominio.com` y recibe el tráfico antes de enviarlo a EC2. |
| Cloudflare WAF | Inspecciona y filtra peticiones a la web y a la API. |
| Cloudflare Universal SSL / Origin CA | Universal SSL proporciona el certificado que ve el navegador. Origin CA emite el certificado que instala Caddy para el tramo hacia EC2. |
| Amazon EC2 y Amazon EBS | La instancia aloja los contenedores y el código. EBS proporciona su disco. |
| Docker Compose | Construye y ejecuta los contenedores de Caddy y FastAPI en la misma instancia. |
| Caddy | Acepta HTTPS, sirve React y reenvía `/api/*` a FastAPI. |
| FastAPI y Uvicorn | Ejecutan la API de sesiones, chats, subtítulos y preguntas. |
| Amazon VPC, Internet Gateway e IP elástica | Conectan EC2 a internet y a la red privada de RDS. La IP elástica da una dirección estable a Cloudflare. |
| Amazon RDS | Aloja PostgreSQL en subredes privadas. Alembic aplica las migraciones desde EC2. |
| IAM y Systems Manager | Dan a EC2 los permisos necesarios para administrarla con Session Manager. |
| AWS Billing, Cost Explorer y AWS Budgets | Permiten activar la etiqueta del proyecto, desglosar el gasto y configurar un aviso de presupuesto opcional. |
| GitHub y registros de imágenes base | GitHub aloja el código fuente. Docker descarga las imágenes base en EC2 y construye las dos imágenes del proyecto allí. |
| Google, YouTube y OpenRouter | Proporcionan el inicio de sesión, los subtítulos y la generación de respuestas. |
| Gemini y LanceDB | Gemini calcula los embeddings. LanceDB busca los fragmentos relevantes en memoria dentro de FastAPI. |

## Qué hace Caddy y cómo funciona HTTPS

Caddy es el servidor web que recibe las peticiones en la EC2. Si le llega `GET /`, responde con el HTML de React y sirve también los archivos CSS y JavaScript que pide el navegador. Si le llega `GET /api/chats`, actúa como **proxy inverso** al pasar la petición a FastAPI y devolver su respuesta. [Proxy inverso en Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

En Cloudflare, **el origen** es Caddy, que escucha en el puerto `443` de la EC2. Cloudflare termina la conexión TLS del navegador para poder inspeccionar la petición con el WAF y establece otra conexión TLS con Caddy. Cada conexión tiene su propio certificado de servidor, y ambos cubren `chat.tudominio.com`. [Conexiones TLS en Cloudflare](https://developers.cloudflare.com/ssl/get-started/)

| Conexión | Quién presenta el certificado | Quién lo firma | Quién lo verifica |
| --- | --- | --- | --- |
| Navegador → Cloudflare | Cloudflare presenta el certificado público de **Universal SSL**. | Una CA pública, como Let’s Encrypt o Google Trust Services. [Autoridades certificadoras de Cloudflare](https://developers.cloudflare.com/ssl/faq/#certificate-authorities-cas) | El navegador. |
| Cloudflare → Caddy | Caddy presenta `origin.pem`. | **Cloudflare Origin CA**. [Certificados de origen de Cloudflare](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/) | Cloudflare, en modo **Full (strict)**. |

Si el navegador se conectara directamente a Caddy, habría una sola conexión TLS. En esa configuración, Caddy tendría que presentar un certificado público de confianza para el navegador. [Certificados TLS en Caddy](https://caddyserver.com/docs/caddyfile/directives/tls)

```mermaid
flowchart LR
    N["Navegador · chat.tudominio.com"] -->|"HTTPS · certificado público de Cloudflare"| CF["Cloudflare · WAF"]
    CF -->|"HTTPS · Full (strict) · certificado Origin CA"| C
    subgraph EC2["Una sola EC2"]
        C["Caddy · puerto 443"]
        C -->|"Lee archivos"| F["React · dist/"]
        C -->|"HTTP interno · /api/*"| A["FastAPI · puerto 8000"]
    end
```

### Cómo se publica el dominio y se emiten los certificados

- **DNS y destino de la conexión.** El registro `A` de `chat.tudominio.com` guarda la IPv4 elástica de EC2 como destino del proxy. Con **Proxied** activado, el DNS responde al navegador con direcciones de Cloudflare. El navegador abre HTTPS con Cloudflare y Cloudflare se conecta al origen en EC2. La consulta DNS y las conexiones HTTPS son intercambios separados. [Estado del proxy DNS](https://developers.cloudflare.com/dns/proxy-status/)
- **Certificado público y prueba de control del dominio.** En un flujo como ACME, la autoridad certificadora (CA) entrega un token al cliente que solicita el certificado público. Según el método, el cliente usa ese token para preparar una prueba que la CA comprueba en un registro DNS o en una ruta HTTP del dominio. En esta guía, Cloudflare gestiona **Universal SSL**. Si Cloudflare opera los servidores DNS autoritativos del dominio, publica automáticamente el registro `TXT` de validación. En ese caso, tu tarea es comprobar que el certificado público esté activo en el paso 8. [Validación del dominio en Cloudflare](https://developers.cloudflare.com/ssl/edge-certificates/changing-dcv-method/) · [Retos de validación de Let’s Encrypt](https://letsencrypt.org/docs/challenge-types/)
- **Certificado de origen.** En el paso 6 solicitas **Origin CA** desde el panel de Cloudflare y copias el certificado y su clave privada a la EC2. Caddy usa ese par en la conexión entre Cloudflare y EC2. [Crear un certificado Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

### Qué contiene un certificado y de dónde viene la confianza

- **HTTPS, TLS y handshake.** HTTP define peticiones como `GET /api/chats`. El *handshake* es el intercambio inicial de TLS en el que el cliente verifica la identidad del servidor y ambos preparan el canal que protege esas peticiones y sus respuestas frente a lecturas o modificaciones en tránsito.
- **Certificado TLS.** Es un documento digital que asocia un nombre, como `chat.tudominio.com`, con la **clave pública del servidor que presenta el certificado**. Para esta URL, la identidad que se valida es el nombre DNS que figura en el campo **SAN** (*Subject Alternative Name*). El certificado también contiene el nombre de la autoridad que lo emitió, un número de serie, las fechas de validez y la firma digital del emisor. En EC2, ese documento está en `origin.pem`. [Contenido de un certificado X.509](https://www.rfc-editor.org/rfc/rfc5280.html#section-4.1) · [Nombres de servidor en TLS](https://www.rfc-editor.org/rfc/rfc9525.html#section-4)
- **Clave pública y clave privada.** Son dos partes de un mismo par. El servidor comparte la pública en su certificado y guarda la privada en secreto. Por ejemplo, Caddy lee la privada de `origin.key` y puede usarla para firmar una prueba durante la conexión. Cloudflare comprueba esa prueba con la clave pública de `origin.pem`. [Prueba de posesión de la clave en TLS](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.3)
- **Autoridad certificadora (CA) y firma del certificado.** La CA firma el certificado con su propia clave privada y avala así la asociación entre los nombres y la clave pública del servidor. El cliente usa la clave pública de la CA, que figura en el certificado del emisor, para verificar esa firma. [Firma del certificado X.509](https://www.rfc-editor.org/rfc/rfc5280.html#section-4.1.1.3)
- **Cadena de confianza y CA raíz.** El certificado del sitio suele estar firmado por una **CA intermedia**. El cliente verifica su firma usando el certificado de esa intermedia y sigue comprobando quién avala a cada emisor hasta llegar a una **CA raíz** que ya tiene configurada como confiable. La raíz es el punto de partida de la confianza del cliente. En el primer tramo, el navegador usa las autoridades de confianza de su navegador o sistema. En el segundo, Cloudflare confía en su propia **Origin CA** para verificar a Caddy. [Cadena de certificación](https://www.rfc-editor.org/rfc/rfc5280.html#section-6) · [Cloudflare Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
- **SNI (*Server Name Indication*).** Es el nombre de servidor que el cliente indica al iniciar TLS para que el servidor sepa qué certificado presentar. En este ejemplo es `chat.tudominio.com`. La ruta `/api/chats` y las cookies forman parte de la petición HTTP que se envía después por el canal cifrado. [Cómo funciona SNI](https://www.cloudflare.com/learning/ssl/what-is-sni/)
- **Claves de sesión.** Son las claves que ambos extremos derivan durante el intercambio inicial de TLS y usan para proteger el tráfico HTTP. El tramo navegador → Cloudflare y el tramo Cloudflare → Caddy tienen sus propias claves de sesión. [Intercambio de claves en TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html#section-7.1)

### Cómo se verifica la identidad al pedir los chats

1. **El navegador encuentra a Cloudflare.** Con el registro DNS en **Proxied**, la consulta de `chat.tudominio.com` devuelve direcciones de Cloudflare. El navegador se conecta a una de ellas por el puerto `443`. [Estado del proxy DNS](https://developers.cloudflare.com/dns/proxy-status/)
2. **El navegador indica el nombre y Cloudflare presenta su certificado público.** El navegador envía `chat.tudominio.com` en SNI. Cloudflare responde con el certificado del sitio y los certificados intermedios que el navegador necesita para construir la cadena. [Universal SSL](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/) · [Certificados en el intercambio TLS](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.2)
3. **El navegador verifica el certificado y al servidor que lo presenta.** Realiza estas comprobaciones antes de enviar la petición de la aplicación.

   - **Validez del certificado.** Comprueba que cubre `chat.tudominio.com`, que está vigente y que las firmas de la cadena llevan a una CA raíz de confianza. Para cada firma de la cadena usa la clave pública del emisor correspondiente. [Validación de la cadena](https://www.rfc-editor.org/rfc/rfc5280.html#section-6)
   - **Posesión de la clave privada.** En TLS 1.3, Cloudflare firma con la clave privada del sitio una prueba que incorpora el resumen de los mensajes intercambiados hasta ese momento. El navegador verifica esa firma con la clave pública del sitio. Los mensajes de ese *handshake* sirven de reto, por lo que copiar el certificado público por sí solo no permite completar esta comprobación. [Mensaje CertificateVerify de TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446.html#section-4.4.3)

   Si falla una comprobación, el navegador interrumpe el acceso normal y puede mostrar un aviso de certificado.

4. **El navegador envía la petición cifrada y Cloudflare aplica el WAF.** Ahora sí viajan el método `GET`, la ruta `/api/chats` y las cookies. Cloudflare puede leerlos porque es el servidor en este primer tramo. Si el WAF permite la petición, Cloudflare la reenvía al origen. [Cloudflare WAF](https://developers.cloudflare.com/waf/)
5. **Cloudflare repite el proceso con Caddy.** Esta vez Cloudflare es el cliente. Se conecta a la IP elástica de EC2 e indica `chat.tudominio.com` en SNI. Caddy presenta `origin.pem` y firma parte del intercambio con la clave de `origin.key`. En **Full (strict)**, Cloudflare valida el nombre, las fechas y la firma del certificado con la confianza configurada para el origen. También comprueba la prueba de posesión de la clave privada. Después envía `GET /api/chats` y las cabeceras por este segundo canal cifrado. [Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)
6. **Caddy entrega la petición a FastAPI.** Reenvía `GET /api/chats` por HTTP a `api:8000` dentro de la red de Docker. El puerto `8000` queda sin publicar en EC2. La respuesta vuelve por Caddy y Cloudflare hasta el navegador.

Estos intercambios de certificados ocurren al establecer cada conexión autenticada con certificado. Las peticiones posteriores pueden reutilizar una conexión TLS que ya esté abierta.

**Renovar** un certificado significa reemplazarlo por uno válido para el mismo nombre antes de que caduque. Cloudflare gestiona el certificado público. Esta guía instala el certificado Origin CA como archivo en Caddy. Guarda su fecha de caducidad y reemplaza el certificado y su clave antes de esa fecha. Si caduca, Cloudflare puede devolver un error `526`. [Certificados de origen](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

## 1. Preparar la cuenta y las etiquetas

- Necesitas acceso a AWS, a la zona DNS de tu dominio en Cloudflare y al repositorio de GitHub. Instala AWS CLI v2 en tu equipo si vas a gestionar recursos desde la terminal.
- Usa la misma región para EC2 y RDS. Los ejemplos usan Estocolmo, `eu-north-1`. Si trabajas con un perfil de IAM Identity Center, inicia sesión con `aws sso login --profile ytchat`. Ajusta el perfil o elimina esa línea si usas las credenciales predeterminadas.

  ```sh
  export AWS_PROFILE=ytchat
  export AWS_REGION=eu-north-1
  export AWS_DEFAULT_REGION="$AWS_REGION"
  aws sts get-caller-identity
  ```

  - `export AWS_PROFILE=ytchat` selecciona el perfil que usará AWS CLI.
  - `export AWS_REGION=eu-north-1` selecciona la región de Estocolmo.
  - `export AWS_DEFAULT_REGION="$AWS_REGION"` usa la misma región como valor predeterminado.
  - `aws sts get-caller-identity` muestra la cuenta y la identidad activas de AWS.

- Aplica `Project=yt-chat` en **Tags** de los recursos de la demo, con clave `Project` y valor `yt-chat`. [Activar la etiqueta y consultar costes](#10-consultar-costes-y-retirar-la-demo)

## 2. Crear la red y los grupos de seguridad

1. En **VPC → Create VPC → VPC and more**, configura **IPv4 CIDR block** como `10.0.0.0/16` y deja DNS habilitado. Selecciona dos zonas de disponibilidad, dos subredes públicas, dos privadas y **NAT gateways → None**. Selecciona **VPC endpoints → None** porque la aplicación no accede a S3. Deja **Name tag auto-generation** activado con el prefijo `ytchat` y en **Additional tags → Add new tag** añade la clave `Project` con el valor `yt-chat`. [Crear una VPC](https://docs.aws.amazon.com/vpc/latest/userguide/create-vpc.html)

   - **Localiza las cuatro subredes.** En la región donde creaste la VPC (`eu-north-1` en esta guía), abre **VPC → Your VPCs → ytchat-vpc → Resource map**. También puedes copiar su **VPC ID** (`vpc-…`) y usarlo para filtrar **VPC → Subnets**. La columna **VPC** indica a qué VPC pertenece cada subred, incluso si **Name** está vacío. Si solo ves subredes con rangos como `172.31.32.0/20`, actualiza la lista y comprueba la región y el ID. Ese rango está dentro del bloque habitual de la VPC predeterminada (`172.31.0.0/16`). [Mapa de recursos](https://docs.aws.amazon.com/vpc/latest/userguide/view-vpc-resource-map.html) · [VPC predeterminada](https://docs.aws.amazon.com/vpc/latest/userguide/default-vpc-components.html)
   - **Comprueba las rutas.** En **VPC → Subnets**, selecciona cada subred y abre **Route table**. En las dos públicas debe aparecer **Destination** `0.0.0.0/0` con **Target** `igw-…` (el Internet Gateway). Las dos públicas pueden compartir tabla. Para RDS, usa las dos privadas y comprueba que sus tablas carecen de esa ruta hacia el Internet Gateway. [Consultar la tabla de rutas de una subred](https://docs.aws.amazon.com/vpc/latest/userguide/WorkWithRouteTables.html)
   - **Revisa las etiquetas.** En **Subnets**, **Route tables** e **Internet gateways**, selecciona el recurso de `ytchat-vpc` y abre **Tags**. Comprueba el `Name` generado y añade `Project=yt-chat` si falta, según el etiquetado de la demo.
2. En **VPC → Security groups**, pulsa **Create security group** y crea **dos grupos nuevos** en `ytchat-vpc`. Confirma el **VPC ID** en **Your VPCs** antes de elegirlo. Si aparecen `default` o `launch-wizard-1`, puedes dejarlos tal cual. Un grupo de seguridad controla qué tráfico puede entrar y salir del recurso al que lo asignas.

   ### 1. `ytchat-ec2` para el servidor

   Este grupo se asigna a EC2 y permite que Cloudflare se conecte por HTTPS a Caddy.

   - **Security group name** → `ytchat-ec2`
   - **Description** → `HTTPS from Cloudflare`
   - **VPC** → `ytchat-vpc`
   - **Inbound rules → Add rule** → selecciona **HTTPS** (`443`), **Source → Custom** y pega un rango IPv4 de Cloudflare, incluido el sufijo CIDR, por ejemplo `173.245.48.0/20`. Añade **una regla por cada rango** de la lista oficial. [Rangos IPv4 de Cloudflare](https://www.cloudflare.com/ips-v4/)

   Los rangos son públicos y compartidos por Cloudflare. Puedes crear las reglas antes de configurar el subdominio y revisarlas si Cloudflare actualiza su lista. Cuando tengas la IPv4 elástica de EC2, crea el registro `A` con **Proxied** (nube naranja) en el [paso 6](#6-crear-el-certificado-de-origen-y-configurar-la-aplicación).

   - **Puertos de entrada de EC2.** Mantén cerrados `80` (HTTP), `22` (SSH) y `8000` (API). Administra EC2 con Session Manager. [Proteger el origen](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/)

   ### 2. `ytchat-db` para PostgreSQL

   Este grupo se asigna a RDS. Créalo después de `ytchat-ec2`, porque vas a seleccionar ese grupo como origen.

   - **Security group name** → `ytchat-db`
   - **Description** → `PostgreSQL from ytchat EC2`
   - **VPC** → `ytchat-vpc`
   - **Inbound rules → Add rule** → selecciona **PostgreSQL** (`5432`), **Source → Custom** y busca `ytchat-ec2` o pega su ID `sg-…`. Así PostgreSQL acepta conexiones por la red privada desde la instancia que tenga ese grupo. [Crear grupos de seguridad en AWS](https://docs.aws.amazon.com/vpc/latest/userguide/creating-security-groups.html)

   **En ambos grupos**

   - **Outbound rules.** En ambos grupos, conserva la regla predeterminada **All traffic → `0.0.0.0/0`**. EC2 usa esa salida para conectarse a RDS, usar Session Manager, descargar código e imágenes y llamar a servicios externos. Las respuestas de RDS a conexiones permitidas se autorizan automáticamente. [Comportamiento de los grupos de seguridad](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)
   - **Tags.** En ambos grupos, pulsa **Add new tag** y añade **Key** `Project` y **Value** `yt-chat`.

## 3. Crear PostgreSQL en RDS

### Crear el grupo de subredes

En la sección anterior creaste dos **grupos de seguridad** para controlar las conexiones. `ytchat-ec2` permite que Cloudflare se conecte a EC2 por HTTPS y `ytchat-db` permite que EC2 se conecte a PostgreSQL en RDS.

En este paso creas el **grupo de subredes de RDS** `ytchat-db-subnets`. Este grupo reúne las dos subredes privadas que ya creaste en la VPC y le indica a RDS dónde puede ubicar PostgreSQL. Al crear la instancia, selecciona `ytchat-db-subnets` en **DB subnet group** y `ytchat-db` en **VPC security group**.

En **RDS → Subnet groups**, comprueba la columna **VPC** si ya aparece un grupo como `default-vpc-…`. El estado **Complete** indica que el grupo está listo para su propia VPC. Si el `vpc-…` es distinto del de `ytchat-vpc`, crea un grupo en `ytchat-vpc`.

Pulsa **Create DB subnet group** en la misma región que la VPC (`eu-north-1` en esta guía).

- **Name** → `ytchat-db-subnets`
- **Description** → `Private subnets for YT Chat RDS`
- **VPC** → `ytchat-vpc`. Confirma el `vpc-…`.
- **Availability Zones** → Las dos zonas donde están las subredes privadas.
- **Subnets** → Los dos IDs `subnet-…` de las privadas, uno por zona.

Puedes consultar los IDs en **VPC → Your VPCs → ytchat-vpc → Resource map**. El grupo debe cubrir dos zonas de disponibilidad aunque la instancia de esta guía sea **Single-AZ**. El aviso de tres subredes en tres zonas aplica a **Multi-AZ DB cluster**. Pulsa **Create** y aplica la etiqueta `Project=yt-chat` al grupo. [Crear un grupo de subredes en RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html) · [Etiquetar recursos de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_Tagging.html)

### Crear la instancia PostgreSQL

Abre **RDS → Databases → Create database → Full configuration**. Este formulario te permite elegir PostgreSQL y configurar la red manualmente. **Express configuration** es el asistente rápido para Aurora PostgreSQL Serverless. [Configuración exprés de Aurora](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/CHAP_GettingStartedAurora.AuroraPostgreSQL.ExpressConfig.html)

Configura estos campos para la demo. [Ajustes de una instancia RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateDBInstance.Settings.html)

- **Creation method** → **Standard create**, si aparece en el formulario.
- **Engine options** → **PostgreSQL**, versión **17.x**
- **Availability and durability** → **Single DB instance** o **Single-AZ DB instance**
- **Settings** → **DB instance identifier** `ytchat-postgres` como ejemplo y **Master username** `ytchat_admin`
- **Credentials management** → selecciona **Self managed** y marca **Auto generate password** para que RDS genere la contraseña de `ytchat_admin` y tú la guardes.
- **Database authentication options** → **Password authentication**.
- **Instance configuration** → **Burstable classes** → `db.t4g.micro`
- **Storage** → **General Purpose SSD (gp3)** → **Allocated storage** `20 GiB`
- **Connectivity** → Si aparece **Compute resource**, elige **Don’t connect to an EC2 compute resource** para seleccionar manualmente la red y el grupo de seguridad.
- **VPC / DB subnet group** → `ytchat-vpc` / `ytchat-db-subnets`
- **Public access** → **No**
- **VPC security group** → **Choose existing** → selecciona solo `ytchat-db`. Si aparece `default` preseleccionado, quítalo.
- **Additional configuration** → **Initial database name** `ytchat`. Habilita cifrado, copias de seguridad y **Copy tags to snapshots**.
- **Tags** → `Project=yt-chat`

Pulsa **Create database**. Si marcaste **Auto generate password**, busca **View credential details** en el aviso de confirmación de **RDS → Databases**, encima de la lista de instancias. Pulsa el botón y guarda la contraseña de `ytchat_admin` en tu gestor de contraseñas personal, como Bitwarden o 1Password. AWS muestra esa contraseña una sola vez. Si el aviso ya desapareció y no la guardaste, selecciona `ytchat-postgres` → **Modify** y establece una nueva contraseña de administrador. [Consultar las credenciales generadas en RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateDBInstance.html)

Si ya creaste RDS con **Managed in AWS Secrets Manager**, puedes conservar esa configuración. Para consultar la contraseña de `ytchat_admin`, abre **RDS → Databases → `ytchat-postgres` → Configuration → Master Credentials ARN → Manage in Secrets Manager** y pulsa **Retrieve secret value** con un usuario o rol de AWS que tenga acceso al secreto. Etiquétalo con `Project=yt-chat` para localizar su cargo en Cost Explorer. [Consultar el secreto administrado por RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-secrets-manager.html)

Cuando la instancia esté **Available**, abre **Connectivity & security** y copia el **Endpoint** privado para usarlo al configurar la aplicación.

## 4. Preparar EC2 y las credenciales

1. En **IAM → Roles → Create role**, crea el rol que asumirá la instancia EC2 para conectarse con Session Manager.

   - **Select trusted entity** → selecciona **AWS service** en **Trusted entity type**. En **Service or use case**, elige **EC2** y marca **EC2** en **Use case**. Pulsa **Next**.
   - **Add permissions** → busca y selecciona `AmazonSSMManagedInstanceCore` para poder administrar la instancia mediante Session Manager. Pulsa **Next**.
   - **Name, review, and create** → usa `ytchat-ec2-role` como **Role name**, añade la etiqueta `Project=yt-chat` y pulsa **Create role**.

2. En **EC2 → Launch instances**, configura `ytchat-backend` en la misma región que `ytchat-vpc`.

   - **Name and tags** → escribe `ytchat-backend` en **Name**. En **Add additional tags**, aplica `Project=yt-chat` a **Instances** y **Volumes**.
   - **Application and OS Images / Instance type** → elige **Ubuntu Server 24.04 LTS (x86_64)** y una clase con al menos 2 GiB de RAM, por ejemplo `t3.small`. Si la compilación de React se queda sin memoria con la API en marcha, usa una clase mayor.
   - **Key pair (login)** → en **Key pair name**, selecciona **Proceed without a key pair (not recommended)**. Esta opción cuenta como selección aunque el campo indique **required**. La conexión se hará mediante Session Manager, que usa IAM y no requiere una clave SSH. [Asistente de lanzamiento de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-launch-instance-wizard.html) · [Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html)
   - **Network settings → Edit** → selecciona `ytchat-vpc` y una de sus dos subredes públicas. Si necesitas comprobar cuál es pública, abre **VPC → Subnets → Route table** y busca `0.0.0.0/0` con destino al Internet Gateway (`igw-…`). En **Auto-assign public IP**, elige **Disable**. La IP elástica del paso siguiente dará conectividad a la instancia. En **Firewall (security groups)**, elige **Select existing security group** y asigna solo `ytchat-ec2`. Ese grupo permite HTTPS desde Cloudflare y mantiene el puerto SSH cerrado. [Opciones de red de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-launch-parameters.html#network-settings)
   - **Configure storage** → configura un solo **Root volume** EBS `gp3` con `20 GiB` y `3000` IOPS. EBS es el disco virtual de EC2, donde se guardan Ubuntu, Docker y la caché de compilación. Los `20 GiB` dan margen frente a los `8 GiB` iniciales. PostgreSQL usa el almacenamiento de RDS. En **Advanced**, selecciona **Encrypted → Yes** y la clave predeterminada de EBS (`aws/ebs`). En **File systems**, deja **None**. [Opciones de almacenamiento de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-launch-parameters.html#configure-storage)
   - **Advanced details** → selecciona `ytchat-ec2-role` en **IAM instance profile**. Ajusta **Metadata accessible → Enabled** y **Metadata version → V2 only (token required)**. El agente de Systems Manager usa las credenciales temporales del rol desde la instancia. [Campos del asistente de EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-launch-parameters.html#advanced-details)

   Pulsa **Launch instance**.

3. **Reserva una IPv4 pública y asóciala a `ytchat-backend`.** Usa la misma región que la instancia. Esta guía usa Estocolmo (`eu-north-1`). [Abrir Elastic IPs en Estocolmo](https://eu-north-1.console.aws.amazon.com/ec2/home?region=eu-north-1#Addresses:)

   1. En el menú lateral de EC2, abre **Network & Security → Elastic IPs** y pulsa **Allocate Elastic IP address**. En **Public IPv4 address pool**, selecciona **Amazon’s pool of IPv4 addresses**. En **Network border group**, deja `eu-north-1` si estás usando una de las subredes públicas de esta guía.
   2. En **Tags → Add new tag**, añade `Name=ytchat-backend-eip` y `Project=yt-chat`. Pulsa **Allocate** y localiza la dirección en la columna **Allocated IPv4 address**.
   3. Selecciona esa dirección y abre **Actions → Associate Elastic IP address**. En **Resource type**, elige **Instance**. En **Instance**, selecciona `ytchat-backend`. Si hay nombres duplicados, comprueba el ID `i-…` en **EC2 → Instances**. Deja **Private IP address** vacío para usar la IPv4 privada principal o selecciónala en el desplegable. Pulsa **Associate**. [Reservar y asociar una IP elástica](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/working-with-eips.html)
   4. En **EC2 → Instances → ytchat-backend → Details**, comprueba que **Public IPv4 address** coincide con la IP reservada. Copia esa dirección para el registro `A` del [paso 6](#6-crear-el-certificado-de-origen-y-configurar-la-aplicación).

   AWS cobra 0,005 USD por hora por esta IPv4 pública, tanto asociada como reservada sin usar. [Precios de IPv4 pública](https://aws.amazon.com/vpc/pricing/)

4. En **EC2 → Instances**, selecciona `ytchat-backend` y pulsa **Connect → Session Manager → Connect**. El perfil de EC2 proporciona las credenciales a AWS CLI y al SDK. [Abrir una sesión desde EC2](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)

   Si aparece **SSM Agent is not online** justo después de asociar la IP, espera unos minutos y actualiza. Si persiste, comprueba que la instancia tiene el perfil `ytchat-ec2-role` con `AmazonSSMManagedInstanceCore`, que la subred tiene una ruta `0.0.0.0/0` al Internet Gateway y que el grupo de seguridad permite la salida HTTPS por el puerto `443`.

   Al abrir una sesión nueva de Session Manager, ejecuta este comando por separado y espera al prompt de `root`. Si ya estás como `root`, continúa con el siguiente bloque. Cuando termines, ejecuta `exit` para volver al usuario de la sesión.

   ```sh
   sudo -i
   ```

   - `sudo -i` abre una sesión como `root` para instalar paquetes y acceder a los directorios del despliegue.

   Prepara los directorios y los paquetes auxiliares.

   ```sh
   apt-get update
   apt-get install -y git openssh-client postgresql-client ca-certificates curl openssl micro
   install -d -m 700 /opt/yt-chat /etc/yt-chat
   cd /etc/yt-chat
   umask 077
   ```

   - `apt-get update` actualiza el índice de paquetes de Ubuntu.
   - `apt-get install -y …` instala Git, el cliente SSH, `psql`, los certificados de confianza, `curl`, OpenSSL y `micro`, y confirma la instalación automáticamente.
   - `install -d -m 700 …` crea `/opt/yt-chat` y `/etc/yt-chat` con acceso exclusivo para su propietario, `root`.
   - `cd /etc/yt-chat` entra en el directorio de configuración.
   - `umask 077` impide que el grupo y otros usuarios tengan permisos en los archivos nuevos de esta sesión.

   Si ya habías preparado EC2 y te falta `micro`, instala el editor como `root` con `apt-get update && apt-get install -y micro`. En `micro`, pulsa **Ctrl+S** para guardar y **Ctrl+Q** para salir. [Paquete de Ubuntu](https://packages.ubuntu.com/noble/micro) · [Atajos de micro](https://github.com/micro-editor/micro/blob/master/runtime/help/defaultkeys.md)

   Instala Docker Engine y el plugin Compose desde el repositorio de Docker. Comprueba el resultado con `docker compose version`. Crea los archivos de configuración y los certificados en `/etc/yt-chat`. [Instalar Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

5. **Conéctate a RDS desde la terminal de `ytchat-backend` abierta con Session Manager** en el punto anterior. En otra pestaña, ve a **RDS → Databases → `ytchat-postgres` → Connectivity & security** y copia el campo **Endpoint**. En el comando de abajo, reemplaza `ENDPOINT_RDS` por ese nombre DNS. Puedes conservar las comillas simples. Pega solo el nombre DNS original, sin `https://` ni `:5432`, para que `psql` pueda verificar el certificado. Si el error menciona literalmente `ENDPOINT_RDS`, todavía tienes que sustituir el marcador. [Certificados de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)

   Si abriste una sesión nueva de Session Manager, ejecuta primero este comando.

   ```sh
   sudo -i
   ```

   - `sudo -i` abre una sesión como `root` para acceder a `/etc/yt-chat`.

   ```sh
   cd /etc/yt-chat
   curl -fsSLo rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
   PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/rds-ca.pem" psql -h 'ENDPOINT_RDS' -U ytchat_admin -d ytchat -W
   ```

   - `cd /etc/yt-chat` entra en el directorio donde se guardará la CA de RDS.
   - `curl -fsSLo rds-ca.pem …` descarga el paquete de certificados de RDS y lo guarda como `rds-ca.pem`.
   - `PGSSLMODE=verify-full … psql …` abre `ytchat` como `ytchat_admin`, pide su contraseña y verifica el certificado de RDS y el nombre del servidor.

   En `Password:`, introduce la contraseña de **`ytchat_admin`**. Si RDS la gestiona en Secrets Manager, recupérala desde **Configuration → Master Credentials ARN → Manage in Secrets Manager → Retrieve secret value**, como se indica en [la sección de RDS](#3-crear-postgresql-en-rds).

   Cuando veas `ytchat=>`, ejecuta este comando para crear el rol de la aplicación. Si `psql` indica que `ytchat_app` ya existe, continúa con su contraseña o con los permisos pendientes.

   ```sql
   CREATE ROLE ytchat_app LOGIN;
   ```

   - `CREATE ROLE ytchat_app LOGIN` crea el usuario con el que se conectará la aplicación a PostgreSQL.

   Ejecuta el siguiente comando en su propia línea para fijar la contraseña del rol de la aplicación. Si ya la configuraste y la guardaste, pasa a los permisos.

   ```text
   \password ytchat_app
   ```

   - `\password ytchat_app` pide la nueva contraseña del usuario de la aplicación sin mostrarla al escribirla.

   Comprueba que el aviso diga `Enter new password for user "ytchat_app":`. Genera una contraseña larga y aleatoria, distinta de la de `ytchat_admin`, introdúcela dos veces y guárdala en tu gestor de contraseñas. `psql` oculta los caracteres al escribir. Si el aviso menciona `ytchat_admin`, pulsa **Ctrl+C** antes de introducir una contraseña. `\password` sin nombre selecciona el usuario de la sesión. Si vuelves al prompt de EC2 (`root@…#`), conéctate de nuevo. Si ves `ytchat->`, pulsa **Ctrl+C** para descartar la entrada SQL pendiente y volver a `ytchat=>`. [Comandos de `psql`](https://www.postgresql.org/docs/current/app-psql.html)

   Cuando vuelva `ytchat=>`, ejecuta los dos permisos, uno por línea. Pulsa Intro después de cada `;` y evita añadir barras invertidas al final. Cada comando debe devolver `GRANT`. Si ves `\password: extra argument … ignored`, vuelve a ejecutar los `GRANT` en líneas separadas.

   ```sql
   GRANT CONNECT ON DATABASE ytchat TO ytchat_app;
   GRANT USAGE, CREATE ON SCHEMA public TO ytchat_app;
   ```

   - `GRANT CONNECT ON DATABASE …` permite a `ytchat_app` conectarse a la base de datos `ytchat`.
   - `GRANT USAGE, CREATE ON SCHEMA …` permite usar el esquema `public` y crear allí las tablas de Alembic y de la aplicación.

   Escribe `\q` en su propia línea para volver a la terminal de EC2.

## 5. Preparar el repositorio para desplegar con Compose

Cada archivo de Compose se ejecuta por separado desde la raíz del repositorio. En EC2, usa `-f compose.yaml` con `/etc/yt-chat/deploy.env`, como en el paso 7. Este archivo arranca `api` y `caddy`, publica HTTPS en el puerto `443` y conecta FastAPI a RDS. [Compose de EC2](../../compose.yaml)

Para desarrollo local, usa `-f compose.local.yaml`. Ese archivo arranca `api`, `caddy` y su propio PostgreSQL, y sirve la aplicación en `http://localhost:5173`. [Compose local](../../compose.local.yaml) · [Arranque en local](../../README.md#aplicación-completa-con-docker-compose)

La imagen de la API incluye Node para yt-dlp y las migraciones de Alembic. La imagen de Caddy compila React y sirve la web por HTTPS. [Dockerfile de la API](../../apps/api/Dockerfile.api.ec2) · [Dockerfile de la web](../../apps/web/Dockerfile.ec2) · [Caddyfile de EC2](../../apps/web/Caddyfile.ec2)

Desde Session Manager, entra como administrador y clona una rama que incluya estos archivos. Para un repositorio privado, crea en esa cuenta de EC2 una clave con `ssh-keygen -t ed25519` y añade la **clave pública** en **GitHub → Settings → Deploy keys** con acceso de lectura. Verifica la huella de GitHub la primera vez que te conectes por SSH. Este SSH es una conexión saliente de EC2 hacia GitHub. Para un repositorio público puedes usar la URL HTTPS. [Claves de despliegue](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) · [Huellas SSH de GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)

Si abriste una sesión nueva, ejecuta este comando antes de preparar la clave o clonar el repositorio.

```sh
sudo -i
```

- `sudo -i` abre una sesión como `root` para trabajar en `/opt/yt-chat` y usar la clave de despliegue de ese usuario.

```sh
cd /opt/yt-chat
git clone --branch main git@github.com:ORGANIZACION/REPOSITORIO.git repo
cd repo
```

- `cd /opt/yt-chat` entra en el directorio de despliegue.
- `git clone --branch main … repo` descarga el repositorio por SSH en `repo` y selecciona la rama `main`.
- `cd repo` entra en la copia recién clonada.

## 6. Crear el certificado de origen y configurar la aplicación

1. **Crea el subdominio `chat.tudominio.com`.** En la zona de tu dominio en Cloudflare, abre **DNS → Records → Add record** y escribe `chat` en **Name**. Elige uno de estos tipos de registro.

   - **`A` con la IP elástica.** En AWS, abre **EC2 → Instances → `ytchat-backend` → Networking** y copia **Public IPv4 address**. Comprueba que coincide con **Allocated IPv4 address** en **EC2 → Network & Security → Elastic IPs**, en la fila `ytchat-backend-eip`. En Cloudflare, selecciona `A` en **Type** y pega la dirección en **IPv4 address**. [Abrir Instances en Estocolmo](https://eu-north-1.console.aws.amazon.com/ec2/home?region=eu-north-1#Instances:) · [Consultar la IPv4 de una instancia](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/working-with-ip-addresses.html)
   - **`CNAME` con el DNS público de EC2.** En AWS, abre **EC2 → Instances → `ytchat-backend` → Details** y copia **Public DNS** (también llamado **Public IPv4 DNS** en la documentación de AWS). Si ese nombre resuelve a la IP elástica, selecciona `CNAME` en **Type** y pégalo en **Target**. Si el campo está vacío, usa la opción `A`. [Consultar el DNS público en EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/connection-prereqs-general.html)

   Selecciona **Proxied** (nube naranja), deja **TTL** en **Auto** y pulsa **Save**. [Crear un registro para un subdominio](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-subdomain/)

2. En la misma zona de Cloudflare, abre **SSL/TLS → Origin Server → Create Certificate** y elige **Generate private key and CSR with Cloudflare**.

   - **Hostnames.** Deja como única entrada `chat.tudominio.com`. Si Cloudflare añadió por defecto el dominio raíz (`tudominio.com`) y el comodín (`*.tudominio.com`), elimina ambas entradas para limitar el certificado al subdominio del chat.
   - **Certificate Validity.** Elige el periodo de validez y pulsa **Create**. Selecciona **PEM**, copia el certificado y la clave privada que muestra el panel y anota la fecha de expiración. [Emitir un certificado Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

3. **Conéctate a la instancia EC2 `ytchat-backend` desde la consola de AWS.** Abre **EC2 → Instances**, selecciona `ytchat-backend` y pulsa **Connect → Session Manager → Connect**. Si abriste una sesión nueva, ejecuta primero este comando.

   ```sh
   sudo -i
   ```

   - `sudo -i` abre una sesión como `root` para acceder al directorio de certificados.

   Pega los bloques PEM completos en los archivos correspondientes. Guarda estos archivos solo en el servidor o en tu copia segura. [Configurar certificado y clave en Caddy](https://caddyserver.com/docs/caddyfile/directives/tls)

   ```sh
   umask 077
   install -d -m 700 /etc/yt-chat/tls
   cd /etc/yt-chat/tls
   micro origin.pem
   micro origin.key
   chmod 600 origin.pem origin.key
   openssl x509 -in origin.pem -noout -issuer -dates -ext subjectAltName
   ```

   - `umask 077` restringe los permisos de los archivos nuevos al usuario actual.
   - `install -d -m 700 /etc/yt-chat/tls` crea el directorio TLS con acceso exclusivo para su propietario.
   - `cd /etc/yt-chat/tls` entra en ese directorio.
   - `micro origin.pem` abre el archivo donde pegarás el certificado.
   - `micro origin.key` abre el archivo donde pegarás la clave privada.
   - `chmod 600 origin.pem origin.key` deja ambos archivos con lectura y escritura solo para su propietario.
   - `openssl x509 …` muestra el emisor, las fechas de validez y los nombres que cubre el certificado.

4. En **Google Auth Platform → Clientes**, crea o selecciona un cliente **Aplicación web**. Añade `https://chat.tudominio.com` como **Origen de JavaScript autorizado**, sin barra final, y guarda el ID del cliente. [Configurar el cliente web de Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
5. Desde Session Manager, como administrador, abre los archivos en EC2. Sustituye los ejemplos de abajo por tus valores y guarda los archivos en `/etc/yt-chat`, fuera del repositorio.

   Si abriste una sesión nueva, ejecuta primero este comando.

   ```sh
   sudo -i
   ```

   - `sudo -i` abre una sesión como `root` para editar los archivos protegidos de configuración.

   ```sh
   cd /etc/yt-chat
   umask 077
   micro deploy.env
   micro api.env
   chmod 600 deploy.env api.env
   ```

   - `cd /etc/yt-chat` entra en el directorio de configuración.
   - `umask 077` restringe los permisos de los archivos nuevos al usuario actual.
   - `micro deploy.env` abre la configuración que Compose usa para pasar el hostname a Caddy.
   - `micro api.env` abre la configuración y las credenciales de la API.
   - `chmod 600 deploy.env api.env` deja ambos archivos con lectura y escritura solo para su propietario.

   Compose lee `YTCHAT_HOST` de `deploy.env` y se lo pasa a Caddy. Usa solo el nombre de host en `YTCHAT_HOST`, sin `https://` ni barra final. Debe coincidir con el certificado de origen. En `api.env`, `WEB_ORIGIN` incluye `https://`, va sin barra final y debe coincidir con el origen autorizado en Google. Compose carga `api.env` en el contenedor `api` y monta la CA de RDS en `/app/certs/rds-ca.pem`.

   `deploy.env`

   ```dotenv
   YTCHAT_HOST=chat.tudominio.com
   ```

   `api.env`

   ```dotenv
   WEB_ORIGIN=https://chat.tudominio.com
   GOOGLE_CLIENT_ID=ID_DE_CLIENTE.apps.googleusercontent.com
   GOOGLE_ALLOWED_EMAILS=["ana@gmail.com"]
   GOOGLE_ALLOWED_SUBJECTS=[]
   DATABASE_URL='postgresql+psycopg://ytchat_app:CLAVE_CODIFICADA@ENDPOINT_RDS:5432/ytchat?sslmode=verify-full&sslrootcert=/app/certs/rds-ca.pem'
   OPENROUTER_API_KEY='TU_CLAVE_DE_OPENROUTER'
   OPENROUTER_MODEL=proveedor/modelo
   OPENROUTER_PROVIDER=
   MODEL_CONTEXT_WINDOW=VENTANA_DOCUMENTADA_DEL_MODELO
   MAX_CONTEXT_TOKENS=150000
   MAX_OUTPUT_TOKENS=3500
   DAILY_USER_REQUESTS=15
   DAILY_GLOBAL_REQUESTS=100

   # Filtro inteligente (opcional). Rellena la clave para habilitarlo.
   GEMINI_API_KEY=
   GEMINI_EMBEDDING_MODEL=gemini-embedding-001
   RAG_CACHE_MAX_BYTES=1000000000
   RAG_TIMEOUT=45
   RAG_CHUNK_SECONDS=15
   RAG_MAX_RESULTS=20
   ```

   - **Modelo y límites.** `MODEL_CONTEXT_WINDOW` debe ser el tamaño de contexto documentado para `OPENROUTER_MODEL`. La suma de `MAX_CONTEXT_TOKENS` y `MAX_OUTPUT_TOKENS` debe caber en esa ventana. Los cuatro límites del ejemplo son los valores predeterminados de la API. Puedes copiar los de `apps/api/.env` si quieres mantener los mismos límites de tokens y las mismas cuotas diarias por usuario y global en EC2. [Configuración de la API](../../apps/api/app/config.py)
   - **Filtro inteligente (opcional).** Rellena `GEMINI_API_KEY` para habilitarlo. El ejemplo muestra los valores predeterminados del modelo de embeddings, la caché, el tiempo máximo de recuperación en segundos, la duración objetivo de cada fragmento en segundos y el máximo de fragmentos por pregunta. Puedes omitir esas cinco líneas para usar sus valores predeterminados. Si la API ya está en marcha, recrea su contenedor siguiendo el paso 9 para cargar los cambios. [Configuración de la API](../../apps/api/README.md#ejecutar-en-local)
   - **Cuentas autorizadas.** Copia `GOOGLE_ALLOWED_EMAILS` de local como un array JSON si quieres autorizar las mismas cuentas en EC2. Autoriza al menos una cuenta mediante un correo Gmail verificado o un identificador `sub` en `GOOGLE_ALLOWED_SUBJECTS`. Si rellenas ambas listas, basta con que la cuenta aparezca en una de ellas.
   - **Base de datos.** En EC2, `DATABASE_URL` apunta a RDS. `YTCHAT_DB_VOLUME` selecciona el volumen de PostgreSQL en `compose.db.yaml` para desarrollo local. [Compose de PostgreSQL local](../../apps/api/compose.db.yaml)

   El Filtro inteligente usa LanceDB en memoria dentro del proceso de FastAPI. Los índices se reconstruyen cuando vuelven a necesitarse después de un reinicio. `RAG_CACHE_MAX_BYTES` limita el tamaño estimado de los índices en caché por proceso y su valor predeterminado es `1000000000` (1 GB). En una EC2 de 2 GiB, ajusta ese valor dejando margen para FastAPI, la creación de índices, Docker y el sistema. [Implementación de la caché](../../apps/api/app/rag.py)

   En `DATABASE_URL`, sustituye `ENDPOINT_RDS` por el mismo nombre DNS que usaste con `psql -h`, sin `https://` ni puerto. Sustituye `CLAVE_CODIFICADA` por la contraseña de `ytchat_app` codificada para la URL. Por ejemplo, una contraseña ficticia `Demo@2026%` se escribe `Demo%402026%25` en la URL. Codifica solo la contraseña. Si tienes `python3`, puedes obtener el valor codificado con este comando, que oculta la entrada al escribir.

   ```sh
   python3 -c 'from getpass import getpass; from urllib.parse import quote; print(quote(getpass("Contraseña de ytchat_app: "), safe=""))'
   ```

   - `python3 -c …` pide la contraseña sin mostrarla al escribir y muestra su versión codificada para `DATABASE_URL`.

   Copia la clave de OpenRouter tal como la generaste. Si tu `api.env` venía de una versión anterior de la guía, borra `DB_SECRET_ARN` y `OPENROUTER_SECRET_ARN` para que la API use los valores del archivo. Las credenciales quedan en texto plano en EC2 y las personas con acceso a Docker pueden verlas en el entorno del contenedor.

6. **Configura las cookies de YouTube si quieres usar una sesión autenticada para obtener subtítulos.** En EC2, crea la carpeta `secrets/` junto a `compose.yaml` y guarda el archivo Netscape exportado como `secrets/youtube.cookies.txt`. Con la ruta de esta guía, el archivo queda en `/opt/yt-chat/repo/secrets/youtube.cookies.txt`. Compose monta la carpeta y configura `YOUTUBE_COOKIES_FILE` automáticamente. Si omites el archivo, la extracción es anónima. [Exportar la sesión](#exportar-la-sesión-de-youtube) · [Guardar las cookies en EC2](#activar-la-sesión-de-youtube-en-la-api)

## 7. Arrancar la aplicación en EC2

Si abriste una sesión nueva de Session Manager, ejecuta primero este comando.

```sh
sudo -i
```

- `sudo -i` abre una sesión como `root` para acceder al repositorio y ejecutar Docker.

Entra en el repositorio desde la terminal de EC2. Repite este paso si vuelves desde otra sesión.

```sh
cd /opt/yt-chat/repo
```

- `cd /opt/yt-chat/repo` entra en el directorio que contiene `compose.yaml`.

Ejecuta los comandos de uno en uno, en orden, y detente si alguno falla. Cada comando de Compose incluye `-f compose.yaml` para seleccionar la configuración de EC2 y `--env-file /etc/yt-chat/deploy.env` para cargar las variables del despliegue.

```sh
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env config --quiet
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env build
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic upgrade head
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic current
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic heads
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --wait --no-build
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env ps
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env logs --tail=80 api caddy
```

- `config --quiet` valida la configuración de Compose y muestra solo los diagnósticos.
- `build` construye las imágenes de la API y de Caddy.
- `run … alembic upgrade head` aplica a RDS las migraciones pendientes desde un contenedor temporal de la API.
- `run … alembic current` muestra la revisión aplicada en RDS.
- `run … alembic heads` muestra las revisiones más recientes incluidas en la imagen de la API.
- `up -d --wait --no-build` arranca los servicios en segundo plano con las imágenes ya construidas y espera a que estén en ejecución o saludables, según su configuración.
- `ps` muestra el estado de los contenedores.
- `logs --tail=80 api caddy` muestra las últimas 80 líneas de registro de cada servicio.

Si Alembic muestra `The configured input and output must fit MODEL_CONTEXT_WINDOW`, la API se ha detenido al validar `api.env` antes de conectarse a RDS. En `/etc/yt-chat/api.env`, comprueba que `MODEL_CONTEXT_WINDOW` esté definido con la ventana documentada del modelo configurado en `OPENROUTER_MODEL`. Por ejemplo, `MAX_CONTEXT_TOKENS=150000` y `MAX_OUTPUT_TOKENS=10000` requieren al menos `160000` tokens de ventana. Si el modelo tiene una ventana menor, reduce uno de los límites para que la suma quepa. Guarda el archivo y repite `alembic upgrade head` con el comando completo del bloque anterior. Compose leerá `api.env` al crear el contenedor de la migración.

Comprueba que `current` coincide con `heads`. La comprobación de salud de `api` ya consulta `/api/ready`, que verifica la conexión a RDS. Para probar la URL pública desde tu portátil, usa el `curl` del [paso 8](#8-activar-cloudflare-y-verificar-el-despliegue).

**Comprobación interna opcional.** Si Cloudflare aún no está configurado o la URL pública falla, ejecuta este comando en EC2 para probar la API dentro del contenedor. La respuesta esperada es `{"status":"ok"}`.

```sh
docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env exec -T api python -c 'from urllib.request import urlopen; print(urlopen("http://127.0.0.1:8000/api/ready").read().decode())'
```

- `exec -T api …` ejecuta Python dentro del contenedor. Allí `127.0.0.1:8000` apunta a la API.

## 8. Activar Cloudflare y verificar el despliegue

1. En **DNS → Records**, comprueba que el registro de `chat.tudominio.com` creado en el [paso 6](#6-crear-el-certificado-de-origen-y-configurar-la-aplicación) figura como **Proxied** (nube naranja). [Configurar el proxy DNS](https://developers.cloudflare.com/dns/proxy-status/)

   - **`A`** apunta a la IP elástica de `ytchat-backend`.
   - **`CNAME`** apunta al nombre DNS público de EC2, que resuelve a esa IP.

   En **SSL/TLS → Edge Certificates**, comprueba que el certificado público está **Active** y cubre `chat.tudominio.com`, por ejemplo mediante `*.tudominio.com`. Si está pendiente de validación y Cloudflare gestiona el DNS autoritativo, comprueba primero que la zona esté activa y que el registrador tenga configurados los servidores de nombres asignados por Cloudflare. [Activar Universal SSL](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/enable-universal-ssl/)

   Para identificar quién firmó el certificado público que recibes, abre `https://chat.tudominio.com` en el navegador, consulta los detalles del certificado del sitio y busca el campo **Emisor** (*Issuer*). Ese campo muestra la CA que lo firmó, normalmente una intermedia. El comando del paso 6 muestra el emisor del certificado que usa Caddy.

2. En **SSL/TLS → Overview**, usa **Full (strict)**. Si la zona contiene otros sitios con una configuración TLS diferente, aplica **Full (strict)** solo a `chat.tudominio.com` mediante una **Configuration Rule**. Activa **Always Use HTTPS** si toda la zona admite HTTPS o crea una redirección a HTTPS solo para ese hostname. La redirección se ejecuta en Cloudflare, con el puerto `80` de EC2 cerrado. [Modos de cifrado](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/) · [Redirigir a HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/)
3. En **Security**, revisa las reglas del **WAF** y los eventos para este hostname. En el plan Free, el conjunto **Cloudflare Free Managed Ruleset** se aplica por defecto. Si añades reglas, prueba el inicio de sesión y las peticiones del chat para comprobar que pasan. La lista de IP de Cloudflare del grupo de seguridad impide el acceso directo desde otras redes. Esos rangos son compartidos por cuentas de Cloudflare. Para exigir además una autenticación específica de tu zona en el origen, Cloudflare admite **Authenticated Origin Pulls** con un certificado de cliente propio. [Puesta en marcha del WAF](https://developers.cloudflare.com/waf/get-started/) · [Autenticación de Cloudflare ante el origen](https://developers.cloudflare.com/ssl/origin-configuration/authenticated-origin-pull/)
4. En **Caching → Cache Rules**, crea una regla **Bypass cache** para el hostname y las rutas de API. Si existe una regla de caché más general, comprueba que esta excepción tiene precedencia para la API.

   ```text
   (http.host eq "chat.tudominio.com" and
     (http.request.uri.path eq "/api" or starts_with(http.request.uri.path, "/api/")))
   ```

   Así Cloudflare consulta al backend en cada petición al chat, incluidas las que llevan cookies. [Reglas de caché](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)

5. **Verifica el acceso público desde tu equipo.** Ejecuta este comando para `ytchat.alex-quiroga.com`. Si desplegaste el chat en otro subdominio, sustituye el nombre en la URL.

   ```sh
   curl -fsS https://ytchat.alex-quiroga.com/api/ready
   ```

   - `curl -fsS …/api/ready` comprueba que la API responde a través de Cloudflare y puede conectarse a RDS. La respuesta esperada es `{"status":"ok"}`.

   Comprueba también la página principal y `/api/health`. Usa tu URL pública en `YTCHAT_WEB_ORIGIN`.

   ```sh
   export YTCHAT_WEB_ORIGIN='https://chat.tudominio.com'
   curl -fsSI "$YTCHAT_WEB_ORIGIN/"
   curl -fsS "$YTCHAT_WEB_ORIGIN/api/health"
   ```

   - `export YTCHAT_WEB_ORIGIN=…` guarda la URL pública para reutilizarla en las comprobaciones.
   - `curl -fsSI "$YTCHAT_WEB_ORIGIN/"` solicita las cabeceras de la página principal para comprobar la respuesta HTTP.
   - `curl -fsS "$YTCHAT_WEB_ORIGIN/api/health"` comprueba que la API responde a través de Cloudflare con `{"status":"ok"}`.

   Comprueba también el inicio de sesión con una cuenta autorizada, la importación de un vídeo público con subtítulos y el envío de una pregunta. Recarga la página y verifica que se conserva el chat.

   Si configuraste `GEMINI_API_KEY`, selecciona un tramo con subtítulos, activa **Filtro inteligente** y envía una pregunta sobre ese tramo. Comprueba que se genera la respuesta y abre **Fragmentos seleccionados** para verificar que contiene subtítulos del tramo elegido. `/api/ready` comprueba la conexión a RDS. La pregunta con el filtro verifica también la recuperación de subtítulos con Gemini y LanceDB.

   Comprueba desde fuera de AWS que el grupo de seguridad aplica la restricción. Sustituye la IP de ejemplo por la IP elástica de EC2 y ejecuta `curl --connect-timeout 5 --resolve chat.tudominio.com:443:203.0.113.10 https://chat.tudominio.com/`. La conexión directa debe quedar bloqueada. La URL pública del bloque anterior debe seguir respondiendo a través de Cloudflare.

   | Síntoma | Qué revisar |
   | --- | --- |
   | Cloudflare devuelve `521` o `522` | IP elástica, reglas del grupo de seguridad y estado del contenedor Caddy. |
   | Cloudflare devuelve `525` o `526` | Puerto `443`, nombre y vigencia del certificado del origen, archivos montados y registros de Caddy. |
   | Cloudflare bloquea una petición | Busca su Ray ID en **Security Events** y revisa la regla que se aplicó. |
   | `/api/health` funciona y `/api/ready` falla | `DATABASE_URL` en `api.env`, contraseña codificada, endpoint, CA de RDS y grupo de seguridad de PostgreSQL. |
   | Google rechaza el origen o se pierde la sesión | URL exacta en Google y `WEB_ORIGIN`, cuenta autorizada y regla de caché de la API. |
   | Fallan los subtítulos | Revisa los logs con `docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env logs --tail=100 api`. Si la web muestra «YouTube no permite obtener los subtítulos en este momento», consulta la [prueba de subtítulos con una cuenta de Google](#probar-la-descarga-de-subtítulos-con-una-cuenta-de-google). |
   | Falla la generación | Revisa los logs de `api`, el acceso desde EC2 a OpenRouter y la configuración del modelo. |
   | Falla el Filtro inteligente | Revisa los logs de `api`, `GEMINI_API_KEY`, `GEMINI_EMBEDDING_MODEL` y el acceso HTTPS desde EC2 a `generativelanguage.googleapis.com`. |

### Probar la descarga de subtítulos con una cuenta de Google

Si obtienes `Sign in to confirm you’re not a bot` desde EC2, puedes comprobar si `yt-dlp` descarga los subtítulos con una sesión de YouTube autenticada. Inicia sesión en YouTube desde tu ordenador y pasa las cookies de esa sesión a `yt-dlp` dentro del contenedor `api`. Esta prueba es independiente del inicio de sesión de los usuarios en YT Chat y de `GOOGLE_CLIENT_ID`. Usa una cuenta dedicada a la demo. `yt-dlp` advierte de que YouTube puede restringir la cuenta. [Autenticación de YouTube en yt-dlp](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)

#### Exportar la sesión de YouTube

1. Abre una ventana privada e inicia sesión en YouTube con la cuenta de Google que vas a usar para la prueba. Completa la verificación de Google si te la pide.
2. En esa misma pestaña, abre `https://www.youtube.com/robots.txt`. Deja esa pestaña como la única abierta en la ventana privada.
3. Usa una de las extensiones de exportación enlazadas en la FAQ de `yt-dlp` y habilítala para ventanas privadas si el navegador lo requiere. Exporta solo las cookies de `youtube.com` en formato Netscape a `youtube.cookies.txt`. La primera línea debe ser `# Netscape HTTP Cookie File` o `# HTTP Cookie File`. [Formato y extensiones compatibles](https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp)
4. Cierra la ventana privada tras exportar el archivo. Guarda el archivo fuera del repositorio y trátalo como una contraseña. La sesión puede caducar o ser revocada por Google.

#### Transferir el archivo a EC2

Abre Session Manager en `ytchat-backend` y ejecuta `sudo -i` para usar Bash como `root`. Si instalaste WARP para una prueba anterior, ejecuta `warp-cli disconnect` y confirma con `warp-cli status` que está desconectado. Entra en el directorio del despliegue que contiene `compose.yaml`. La guía usa `/opt/yt-chat/repo`. Adapta la ruta si tu copia está en otro directorio.

- **Pegar el contenido directamente.** Abre el archivo exportado como texto plano y copia todo su contenido, incluidos el encabezado y los tabuladores. Ejecuta el bloque de la sección siguiente y pulsa **Intro** en el primer aviso. Cuando el bloque te pida las cookies, pega el contenido, pulsa **Intro** para cerrar la última línea y luego **Ctrl+D** para guardar y continuar. El terminal oculta lo que pegas y `cat` lo escribe en un archivo privado. Espera al aviso antes de pegar. [Introducir datos sensibles en Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-logging.html)
- **Transferir mediante S3.** Sube el archivo a un bucket privado de uso general con **Block Public Access** activado. Selecciona el objeto y elige **Object actions → Share with a presigned URL**. Crea una URL con 5 minutos de validez. En el primer aviso del bloque, escribe `s` y pulsa **Intro**. Pega la URL cuando se solicite. Quien tenga ese enlace podrá descargar el objeto mientras siga siendo válido. [Compartir un objeto con una URL prefirmada](https://docs.aws.amazon.com/AmazonS3/latest/userguide/ShareObjectPreSignedURL.html)

#### Descargar la pista desde el contenedor

Ejecuta el bloque y sigue los avisos del método de transferencia que elijas. El archivo de cookies y el JSON de prueba se guardan en directorios temporales que se eliminan al terminar. El vídeo de ejemplo usa la pista automática original en árabe `ar-orig`.

```bash
(
  set +x
  set -euo pipefail
  umask 077
  test_dir=$(mktemp -d)
  trap 'rm -rf -- "$test_dir"' EXIT

  IFS= read -r -p 'Pulsa Intro para pegar las cookies, o s para usar S3: ' transfer_method
  if [[ "$transfer_method" == s ]]; then
    IFS= read -rs -p 'Pega la URL prefirmada de S3 y pulsa Intro: ' s3_download_url
    printf '\n'
    printf 'url = "%s"\n' "$s3_download_url" |
      curl --config - --proto '=https' --fail --silent --show-error \
        --max-time 30 --output "$test_dir/youtube.cookies.txt"
    unset s3_download_url
  else
    (
      terminal_state=$(stty -g)
      trap 'stty "$terminal_state"' EXIT
      trap 'exit 130' INT
      trap 'exit 143' TERM
      stty -echo
      printf '%s\n' 'Pega las cookies. Luego pulsa Intro y Ctrl+D.'
      cat > "$test_dir/youtube.cookies.txt"
    )
  fi

  if ! grep -Eq '^# (Netscape HTTP|HTTP) Cookie File[[:space:]]*$' \
    "$test_dir/youtube.cookies.txt"; then
    printf '%s\n' 'El archivo descargado no parece un archivo de cookies Netscape.' >&2
    exit 1
  fi

  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env exec -T api \
    sh -ec '
      umask 077
      test_dir=$(mktemp -d)
      trap "rm -rf -- \"$test_dir\"" EXIT
      cd "$test_dir"
      cat > youtube.cookies.txt

      python -m yt_dlp --ignore-config --cookies youtube.cookies.txt \
        --no-playlist --skip-download --no-js-runtimes --js-runtimes node \
        --socket-timeout 5 --retries 0 --extractor-retries 0 \
        --write-auto-subs --sub-langs ar-orig --sub-format json3 \
        -o "%(id)s.%(ext)s" "https://www.youtube.com/watch?v=tiUDqfeMX-c"

      test -s tiUDqfeMX-c.ar-orig.json3
      printf "%s\n" "Subtítulos descargados con la sesión de YouTube"
    ' < "$test_dir/youtube.cookies.txt"
)
```

| Resultado | Interpretación |
| --- | --- |
| `Subtítulos descargados con la sesión de YouTube` | La cuenta ha permitido descargar un archivo con contenido desde EC2 para este vídeo. Puedes activar la sesión en la API y comprobar la importación desde la web. |
| `Sign in to confirm you’re not a bot` | YouTube sigue pidiendo verificación. Comprueba que exportaste la sesión autenticada de la cuenta dedicada. Si la sesión caducó, repite la exportación. |
| `HTTP Error 429` | YouTube está limitando la petición. Si `yt-dlp` había listado la pista, la limitación apareció durante la descarga. [FAQ de yt-dlp sobre el 429](https://github.com/yt-dlp/yt-dlp/wiki/FAQ#http-error-429-too-many-requests-or-402-payment-required) |
| `curl` devuelve `403` antes de que arranque `yt-dlp` | Comprueba la caducidad del enlace y los permisos de lectura de la identidad que lo generó. Es un fallo en la transferencia desde S3. |

Si usaste S3, elimina el objeto temporal cuando termines. Si el bucket tiene versionado, elimina la versión concreta que subiste. Borra la copia exportada de tu ordenador cuando dejes de necesitarla. [Eliminar versiones de objetos de S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/DeletingObjectVersions.html)

#### Activar la sesión de YouTube en la API

Desde la raíz del repositorio desplegado, guarda la sesión en `secrets/youtube.cookies.txt`. El directorio está excluido de Git y Compose lo monta en modo de solo lectura en `api`. Con el archivo presente, la API obtiene los metadatos y descarga la pista con `yt-dlp` usando una copia temporal por extracción. El acceso autenticado admite vídeos públicos y no listados. Cuando falta el archivo, la API usa la extracción anónima. [Código de extracción y descarga](../../apps/api/app/transcripts.py)

Puedes guardar el archivo desde Session Manager pegando su contenido cuando el bloque te lo pida. Pulsa **Intro** y luego **Ctrl+D** después de pegarlo. Ejecuta el bloque como `root` desde el directorio que contiene `compose.yaml`.

```bash
install -d -m 700 secrets
(
  set -eu
  umask 077
  terminal_state=$(stty -g)
  cookie_tmp=$(mktemp secrets/.youtube.cookies.XXXXXX)
  trap 'stty "$terminal_state"; rm -f -- "$cookie_tmp"' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  stty -echo
  printf '%s\n' 'Pega las cookies. Luego pulsa Intro y Ctrl+D.'
  cat > "$cookie_tmp"
  stty "$terminal_state"
  if ! grep -Eq '^# (Netscape HTTP|HTTP) Cookie File[[:space:]]*$' "$cookie_tmp"; then
    printf '%s\n' 'El archivo no parece un archivo de cookies Netscape.' >&2
    exit 1
  fi
  mv -f -- "$cookie_tmp" secrets/youtube.cookies.txt
)
```

Si acabas de actualizar el código, sigue el paso 9 para construir y recrear el servicio `api`. Después, pega la URL de un vídeo público en la web y abre su transcripción para comprobar que el chat tiene segmentos. Para renovar la sesión, repite el bloque con una exportación nueva. Para volver a la extracción anónima, retira `secrets/youtube.cookies.txt` del directorio montado. La API lee el archivo en cada extracción y esos dos cambios se aplican al siguiente intento.

## 9. Actualizar, volver atrás y renovar el certificado

Antes de ejecutar cualquiera de las tareas de esta sección, entra en `ytchat-backend` por Session Manager. Si abriste una sesión nueva, ejecuta primero este comando.

```sh
sudo -i
```

- `sudo -i` abre una sesión como `root` para trabajar con Docker y los archivos del despliegue.

Entra en el repositorio desde esa terminal.

```sh
cd /opt/yt-chat/repo
```

- `cd /opt/yt-chat/repo` entra en la copia del repositorio desplegada en EC2.

- **Actualizar.** Sube los cambios a GitHub y ejecuta el bloque de abajo. Si cambia un solo servicio y el esquema ya está al día, usa el bloque de ese servicio. Para actualizar ambos servicios o aplicar migraciones, sigue el bloque de actualización conjunta más abajo.

  ```sh
  git rev-parse HEAD && git pull --ff-only
  ```

  - `git rev-parse HEAD && git pull --ff-only` muestra el SHA anterior y actualiza la rama solo si puede avanzar sin crear un commit de fusión.

  Para publicar cambios de React o del Caddyfile, ejecuta estos comandos de uno en uno después del `git pull`. Continúa con el segundo si el primero termina correctamente.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env build caddy
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --no-deps --no-build caddy
  ```

  - `build caddy` construye la imagen de Caddy con el frontend.
  - `up … caddy` actualiza solo Caddy con la imagen recién construida.

  Para publicar cambios del backend cuando la base ya tiene el esquema requerido, ejecuta estos comandos de uno en uno. Continúa con el segundo si el primero termina correctamente.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env build api
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --wait --no-deps --no-build api
  ```

  - `build api` construye la imagen de la API.
  - `up … api` actualiza solo la API y espera a que pase su comprobación de salud.

- **Aplicar cambios de `api.env`.** Guarda el archivo y ejecuta este comando.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --wait --force-recreate --no-deps --no-build api
  ```

  - `up … --force-recreate … api` recrea la API para cargar los valores nuevos y espera a que pase la comprobación de salud.

- **Actualizar la API y el frontend con migraciones.** Usa este bloque para publicar la versión que incorpora el Filtro inteligente y la eliminación de cuentas. Esa versión cambia ambos servicios e incluye las revisiones `0007` y `0008`. Después del `git pull`, conserva el SHA anterior y crea una copia o instantánea de RDS antes de migrar. Si el esquema nuevo es incompatible con el backend en servicio, programa una ventana y detén la API antes de ejecutar `alembic upgrade head`.

  Ejecuta los comandos de uno en uno y detente si alguno falla.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env build api caddy
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic upgrade head
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic current
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env run --rm --no-deps api alembic heads
  ```

  Cuando `current` coincida con `heads` (`0008` en esa versión), recrea ambos servicios con las imágenes nuevas.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --wait --no-build api caddy
  ```

  Si la actualización afecta solo a la API, usa `api` como único servicio en `build` y `up`. Si el esquema ya está al día, puedes pasar de `build` a `up`. Después del arranque, repite las comprobaciones del paso 8.

- **Volver atrás.** Guarda el SHA que imprimió `git rev-parse HEAD`. Si el esquema sigue siendo compatible, ejecuta `git switch --detach SHA_ANTERIOR`, reconstruye los servicios afectados y levántalos con Compose. Si el esquema cambió de forma incompatible, sigue el procedimiento de recuperación de esa migración. Vuelve a la rama de despliegue con `git switch main` cuando estés listo para publicar otra versión.
- **Renovar el certificado del origen.** Antes de su vencimiento, emite otro certificado para el mismo hostname en Cloudflare. Conserva una copia segura del par anterior y sustituye los dos archivos PEM en `/etc/yt-chat/tls`.

  ```sh
  docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env up -d --force-recreate --no-deps --no-build caddy
  ```

  - `up … --force-recreate … caddy` recrea Caddy para cargar el certificado nuevo.

  Comprueba que Cloudflare sirve la web y la API. La renovación del certificado público que ve el navegador la administra Cloudflare. [Certificados de origen](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

## 10. Consultar costes y retirar la demo

1. En **Billing and Cost Management → Cost allocation tags**, selecciona la clave `Project` y pulsa **Activate**. Si usas AWS Organizations, hazlo desde la cuenta de administración. La clave puede tardar hasta 24 horas en aparecer tras aplicarla y hasta otras 24 horas en activarse. [Activar etiquetas de asignación de costes](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html)
2. En **Cost Explorer → Filters → Tag**, selecciona `Project` y el valor `yt-chat`. Usa **Group by → Service**. Revisa EC2, EBS, IPv4 y RDS aunque la app tenga poco tráfico. Si RDS ya gestionaba su contraseña de administrador en Secrets Manager, revisa también ese cargo. Puedes crear un aviso de gasto en AWS Budgets. Si tu plan de Cloudflare es de pago, su coste aparece en Cloudflare. [Filtros de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-filtering.html) · [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)
3. Para recursos existentes, encuéntralos por nombre o ID en **Resource Groups → Tag Editor** y añade `Project=yt-chat`. Si algún recurso queda fuera de Tag Editor, usa los controles del servicio. Para periodos anteriores a la activación puedes solicitar **Backfill tags**, que recupera datos de fechas en las que el recurso ya tenía la etiqueta. [Tag Editor](https://docs.aws.amazon.com/tag-editor/latest/userguide/find-resources-to-tag.html) · [Datos históricos de etiquetas](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-allocation-backfill.html)
4. Si retiras la demo, guarda los datos o una instantánea antes de eliminar RDS. Quita el registro de la demo de Cloudflare, revoca la clave de despliegue si la creaste y revisa EC2, EBS y su IP elástica. Una IP elástica reservada y los volúmenes EBS siguen generando cargos al parar EC2. [Precios de IPv4 pública](https://aws.amazon.com/vpc/pricing/)
