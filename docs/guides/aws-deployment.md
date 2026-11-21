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

   Los rangos son públicos y compartidos por Cloudflare. Puedes crear las reglas antes de configurar el subdominio y revisarlas si Cloudflare actualiza su lista. Cuando tengas la IPv4 elástica de EC2, crea el registro `A` con **Proxied** (nube naranja) en el [paso 8](#8-activar-cloudflare-y-verificar-el-despliegue).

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
   4. En **EC2 → Instances → ytchat-backend → Details**, comprueba que **Public IPv4 address** coincide con la IP reservada. Copia esa dirección para el registro `A` del [paso 8](#8-activar-cloudflare-y-verificar-el-despliegue).

   AWS cobra 0,005 USD por hora por esta IPv4 pública, tanto asociada como reservada sin usar. [Precios de IPv4 pública](https://aws.amazon.com/vpc/pricing/)

4. En **EC2 → Instances**, selecciona `ytchat-backend` y pulsa **Connect → Session Manager → Connect**. El perfil de EC2 proporciona las credenciales a AWS CLI y al SDK. [Abrir una sesión desde EC2](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-working-with-sessions-start.html)

   Si aparece **SSM Agent is not online** justo después de asociar la IP, espera unos minutos y actualiza. Si persiste, comprueba que la instancia tiene el perfil `ytchat-ec2-role` con `AmazonSSMManagedInstanceCore`, que la subred tiene una ruta `0.0.0.0/0` al Internet Gateway y que el grupo de seguridad permite la salida HTTPS por el puerto `443`.

   En la terminal de Session Manager, prepara el directorio y los paquetes auxiliares como administrador.

   ```sh
   sudo -i
   apt-get update
   apt-get install -y git openssh-client postgresql-client ca-certificates curl openssl
   install -d -m 700 /opt/yt-chat /etc/yt-chat
   cd /etc/yt-chat
   umask 077
   ```

   Instala Docker Engine y el plugin Compose desde el repositorio de Docker. Comprueba el resultado con `docker compose version`. Crea los archivos de configuración y los certificados en `/etc/yt-chat`. [Instalar Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

5. **Conéctate a RDS desde la terminal de `ytchat-backend` abierta con Session Manager** en el punto anterior. En otra pestaña, ve a **RDS → Databases → `ytchat-postgres` → Connectivity & security** y copia el campo **Endpoint**. En el comando de abajo, reemplaza `ENDPOINT_RDS` por ese nombre DNS. Puedes conservar las comillas simples. Pega solo el nombre DNS original, sin `https://` ni `:5432`, para que `psql` pueda verificar el certificado. Si el error menciona literalmente `ENDPOINT_RDS`, todavía tienes que sustituir el marcador. [Certificados de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)

   ```sh
   cd /etc/yt-chat
   curl -fsSLo rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
   PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/rds-ca.pem" psql -h 'ENDPOINT_RDS' -U ytchat_admin -d ytchat -W
   ```

   En `Password:`, introduce la contraseña de **`ytchat_admin`**. Si RDS la gestiona en Secrets Manager, recupérala desde **Configuration → Master Credentials ARN → Manage in Secrets Manager → Retrieve secret value**, como se indica en [la sección de RDS](#3-crear-postgresql-en-rds).

   Cuando veas `ytchat=>`, ejecuta este comando para crear el rol de la aplicación. Si `psql` indica que `ytchat_app` ya existe, continúa con su contraseña o con los permisos pendientes.

   ```sql
   CREATE ROLE ytchat_app LOGIN;
   ```

   Ejecuta el siguiente comando en su propia línea para fijar la contraseña del rol de la aplicación. Si ya la configuraste y la guardaste, pasa a los permisos.

   ```text
   \password ytchat_app
   ```

   Comprueba que el aviso diga `Enter new password for user "ytchat_app":`. Genera una contraseña larga y aleatoria, distinta de la de `ytchat_admin`, introdúcela dos veces y guárdala en tu gestor de contraseñas. `psql` oculta los caracteres al escribir. Si el aviso menciona `ytchat_admin`, pulsa **Ctrl+C** antes de introducir una contraseña. `\password` sin nombre selecciona el usuario de la sesión. Si vuelves al prompt de EC2 (`root@…#`), conéctate de nuevo. Si ves `ytchat->`, pulsa **Ctrl+C** para descartar la entrada SQL pendiente y volver a `ytchat=>`. [Comandos de `psql`](https://www.postgresql.org/docs/current/app-psql.html)

   Cuando vuelva `ytchat=>`, ejecuta los dos permisos, uno por línea. Pulsa Intro después de cada `;` y evita añadir barras invertidas al final. Cada comando debe devolver `GRANT`. El permiso sobre el esquema permite que Alembic cree sus tablas. Si ves `\password: extra argument … ignored`, vuelve a ejecutar los `GRANT` en líneas separadas.

   ```sql
   GRANT CONNECT ON DATABASE ytchat TO ytchat_app;
   GRANT USAGE, CREATE ON SCHEMA public TO ytchat_app;
   ```

   Escribe `\q` en su propia línea para volver a la terminal de EC2.

## 5. Preparar el repositorio para desplegar con Compose

Cada archivo de Compose se ejecuta por separado desde la raíz del repositorio. En EC2, usa `-f compose.yaml` con `/etc/yt-chat/deploy.env`, como en el paso 7. Este archivo arranca `api` y `caddy`, publica HTTPS en el puerto `443` y conecta FastAPI a RDS. [Compose de EC2](../../compose.yaml)

Para desarrollo local, usa `-f compose.local.yaml`. Ese archivo arranca `api`, `caddy` y su propio PostgreSQL, y sirve la aplicación en `http://localhost:5173`. [Compose local](../../compose.local.yaml) · [Arranque en local](../../README.md#aplicación-completa-con-docker-compose)

La imagen de la API incluye Node para yt-dlp y las migraciones de Alembic. La imagen de Caddy compila React y sirve la web por HTTPS. [Dockerfile de la API](../../apps/api/Dockerfile.api.ec2) · [Dockerfile de la web](../../apps/web/Dockerfile.ec2) · [Caddyfile de EC2](../../apps/web/Caddyfile.ec2)

Desde Session Manager, entra como administrador y clona una rama que incluya estos archivos. Para un repositorio privado, crea en esa cuenta de EC2 una clave con `ssh-keygen -t ed25519` y añade la **clave pública** en **GitHub → Settings → Deploy keys** con acceso de lectura. Verifica la huella de GitHub la primera vez que te conectes por SSH. Este SSH es una conexión saliente de EC2 hacia GitHub. Para un repositorio público puedes usar la URL HTTPS. [Claves de despliegue](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) · [Huellas SSH de GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)

```sh
cd /opt/yt-chat
git clone --branch main git@github.com:ORGANIZACION/REPOSITORIO.git repo
cd repo
```

## 6. Crear el certificado de origen y configurar la aplicación

1. En la zona de tu dominio en Cloudflare, abre **SSL/TLS → Origin Server → Create Certificate**. Elige **Generate private key and CSR with Cloudflare**, incluye `chat.tudominio.com` entre los nombres y elige el periodo de validez. Al pulsar **Create**, selecciona **PEM** y copia el certificado y la clave privada que muestra el panel. Anota la fecha de expiración. [Emitir un certificado Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)
2. Desde Session Manager, como administrador, crea el directorio del certificado. Guarda los bloques PEM completos del certificado en `origin.pem` y de la clave en `origin.key` con un editor en la sesión. Guarda estos archivos solo en el servidor o en tu copia segura. [Configurar certificado y clave en Caddy](https://caddyserver.com/docs/caddyfile/directives/tls)

   ```sh
   umask 077
   install -d -m 700 /etc/yt-chat/tls
   cd /etc/yt-chat/tls
   vi origin.pem
   vi origin.key
   chmod 600 origin.pem origin.key
   openssl x509 -in origin.pem -noout -issuer -dates -ext subjectAltName
   ```

3. En **Google Auth Platform → Clientes**, crea o selecciona un cliente **Aplicación web**. Añade `https://chat.tudominio.com` como **Origen de JavaScript autorizado**, sin barra final, y guarda el ID del cliente. [Configurar el cliente web de Google](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
4. Desde Session Manager, como administrador, abre los archivos en EC2. Sustituye los ejemplos de abajo por tus valores y guarda los archivos en `/etc/yt-chat`, fuera del repositorio.

   ```sh
   cd /etc/yt-chat
   umask 077
   vi deploy.env
   vi api.env
   chmod 600 deploy.env api.env
   ```

   Compose lee `YTCHAT_HOST` de `deploy.env` y se lo pasa a Caddy. `YTCHAT_HOST` debe coincidir con el certificado de origen y `WEB_ORIGIN` con el origen autorizado en Google. Compose carga `api.env` como variables de entorno del contenedor `api` y monta la CA de RDS en `/app/certs/rds-ca.pem`.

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
   MODEL_CONTEXT_WINDOW=153500
   ```

   En `DATABASE_URL`, sustituye `ENDPOINT_RDS` por el mismo nombre DNS que usaste con `psql -h`, sin `https://` ni puerto. Sustituye `CLAVE_CODIFICADA` por la contraseña de `ytchat_app` codificada para la URL. Por ejemplo, una contraseña ficticia `Demo@2026%` se escribe `Demo%402026%25` en la URL. Codifica solo la contraseña. Si tienes `python3`, puedes obtener el valor codificado con este comando, que oculta la entrada al escribir.

   ```sh
   python3 -c 'from getpass import getpass; from urllib.parse import quote; print(quote(getpass("Contraseña de ytchat_app: "), safe=""))'
   ```

   Copia la clave de OpenRouter tal como la generaste. Si tu `api.env` venía de una versión anterior de la guía, borra `DB_SECRET_ARN` y `OPENROUTER_SECRET_ARN` para que la API use los valores del archivo. Las credenciales quedan en texto plano en EC2 y las personas con acceso a Docker pueden verlas en el entorno del contenedor.

   Autoriza al menos una cuenta de Google por correo Gmail verificado o por identificador `sub`. Si rellenas ambas listas, la aplicación concede acceso a una cuenta que aparezca en cualquiera de ellas. Usa un modelo cuya ventana de contexto admita los límites configurados. [Configuración de la API](../../apps/api/app/config.py)

## 7. Arrancar la aplicación en EC2

Desde Session Manager, como administrador, ejecuta los comandos en orden y detente si alguno falla. `dc` es una función de la terminal para pasarle el archivo de entorno a Compose. Si abres otra sesión, vuelve a definirla.

```sh
cd /opt/yt-chat/repo
dc() { docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env "$@"; }

dc config --quiet
dc build
dc run --rm --no-deps api alembic upgrade head
dc run --rm --no-deps api alembic current
dc run --rm --no-deps api alembic heads
dc up -d --wait --no-build
dc ps
dc logs --tail=80 api caddy
```

Comprueba que `current` coincide con `heads`. La comprobación de salud de `api` consulta `/api/ready`, que verifica la conexión a RDS. Desde EC2 puedes consultar ese endpoint dentro del contenedor antes de habilitar Cloudflare. La respuesta esperada es `{"status":"ok"}`.

```sh
dc exec -T api python -c 'from urllib.request import urlopen; print(urlopen("http://127.0.0.1:8000/api/ready").read().decode())'
```

## 8. Activar Cloudflare y verificar el despliegue

1. En la zona de tu dominio en Cloudflare, abre **DNS → Records → Add record**. Elige **Type** `A` y escribe `chat` en **Name** para crear `chat.tudominio.com`. En **IPv4 address**, pega la IP elástica pública de `ytchat-backend`. Activa **Proxied** (nube naranja) y pulsa **Save**. [Configurar el proxy DNS](https://developers.cloudflare.com/dns/proxy-status/)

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

5. Desde tu equipo, prueba el hostname público. Los endpoints de salud deben devolver `{"status":"ok"}`. Comprueba también el inicio de sesión con una cuenta autorizada, la importación de un vídeo público con subtítulos y el envío de una pregunta. Recarga la página y verifica que se conserva el chat.

   ```sh
   export YTCHAT_WEB_ORIGIN='https://chat.tudominio.com'
   curl -fsSI "$YTCHAT_WEB_ORIGIN/"
   curl -fsS "$YTCHAT_WEB_ORIGIN/api/health"
   curl -fsS "$YTCHAT_WEB_ORIGIN/api/ready"
   ```

   Comprueba desde fuera de AWS que el grupo de seguridad aplica la restricción. Sustituye la IP de ejemplo por la IP elástica de EC2 y ejecuta `curl --connect-timeout 5 --resolve chat.tudominio.com:443:203.0.113.10 https://chat.tudominio.com/`. La conexión directa debe quedar bloqueada. La URL pública del bloque anterior debe seguir respondiendo a través de Cloudflare.

   | Síntoma | Qué revisar |
   | --- | --- |
   | Cloudflare devuelve `521` o `522` | IP elástica, reglas del grupo de seguridad y estado del contenedor Caddy. |
   | Cloudflare devuelve `525` o `526` | Puerto `443`, nombre y vigencia del certificado del origen, archivos montados y registros de Caddy. |
   | Cloudflare bloquea una petición | Busca su Ray ID en **Security Events** y revisa la regla que se aplicó. |
   | `/api/health` funciona y `/api/ready` falla | `DATABASE_URL` en `api.env`, contraseña codificada, endpoint, CA de RDS y grupo de seguridad de PostgreSQL. |
   | Google rechaza el origen o se pierde la sesión | URL exacta en Google y `WEB_ORIGIN`, cuenta autorizada y regla de caché de la API. |
   | Fallan subtítulos o generación | Consulta `dc logs --tail=100 api`. Comprueba el acceso desde EC2 a YouTube y OpenRouter y la configuración del modelo. |

## 9. Actualizar, volver atrás y renovar el certificado

- **Actualizar.** Sube los cambios a GitHub. Entra por Session Manager y ejecuta el bloque de abajo. Si cambió solo React, construye y recrea `caddy`. Si cambió solo Python, construye y recrea `api`. Si cambian ambos, construye los dos y aplica las migraciones antes de recrearlos. Comprueba los endpoints públicos y el flujo que cambió.

  ```sh
  sudo -i
  cd /opt/yt-chat/repo
  dc() { docker compose -f compose.yaml --env-file /etc/yt-chat/deploy.env "$@"; }

  git rev-parse HEAD && git pull --ff-only
  ```

  Para publicar cambios de React o del Caddyfile, ejecuta este bloque después del `git pull`.

  ```sh
  dc build caddy && dc up -d --no-deps --no-build caddy
  ```

  Para publicar cambios del backend cuando la base ya tiene el esquema requerido, ejecuta este bloque.

  ```sh
  dc build api && dc up -d --wait --no-deps --no-build api
  ```

- **Aplicar cambios de `api.env`.** Tras guardar el archivo, ejecuta `dc up -d --wait --force-recreate --no-deps --no-build api` para que el contenedor reciba los valores nuevos.
- **Con migraciones.** Guarda el SHA anterior y crea una copia o instantánea. Construye con `dc build api` y aplica los comandos de Alembic del paso 7 con la nueva imagen. Si el esquema nuevo es incompatible con el backend en servicio, programa una ventana y detén la API antes de migrar. Ejecuta `dc up -d --wait --no-deps --no-build api` después de comprobar la revisión.
- **Volver atrás.** Guarda el SHA que imprimió `git rev-parse HEAD`. Si el esquema sigue siendo compatible, ejecuta `git switch --detach SHA_ANTERIOR`, reconstruye los servicios afectados y levántalos con Compose. Si el esquema cambió de forma incompatible, sigue el procedimiento de recuperación de esa migración. Vuelve a la rama de despliegue con `git switch main` cuando estés listo para publicar otra versión.
- **Renovar el certificado del origen.** Antes de su vencimiento, emite otro certificado para el mismo hostname en Cloudflare. Conserva una copia segura del par anterior, sustituye los dos archivos PEM en `/etc/yt-chat/tls` y recrea Caddy con `dc up -d --force-recreate --no-deps --no-build caddy`. Comprueba que Cloudflare sirve la web y la API. La renovación del certificado público que ve el navegador la administra Cloudflare. [Certificados de origen](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

## 10. Consultar costes y retirar la demo

1. En **Billing and Cost Management → Cost allocation tags**, selecciona la clave `Project` y pulsa **Activate**. Si usas AWS Organizations, hazlo desde la cuenta de administración. La clave puede tardar hasta 24 horas en aparecer tras aplicarla y hasta otras 24 horas en activarse. [Activar etiquetas de asignación de costes](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html)
2. En **Cost Explorer → Filters → Tag**, selecciona `Project` y el valor `yt-chat`. Usa **Group by → Service**. Revisa EC2, EBS, IPv4 y RDS aunque la app tenga poco tráfico. Si RDS ya gestionaba su contraseña de administrador en Secrets Manager, revisa también ese cargo. Puedes crear un aviso de gasto en AWS Budgets. Si tu plan de Cloudflare es de pago, su coste aparece en Cloudflare. [Filtros de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-filtering.html) · [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)
3. Para recursos existentes, encuéntralos por nombre o ID en **Resource Groups → Tag Editor** y añade `Project=yt-chat`. Si algún recurso queda fuera de Tag Editor, usa los controles del servicio. Para periodos anteriores a la activación puedes solicitar **Backfill tags**, que recupera datos de fechas en las que el recurso ya tenía la etiqueta. [Tag Editor](https://docs.aws.amazon.com/tag-editor/latest/userguide/find-resources-to-tag.html) · [Datos históricos de etiquetas](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-allocation-backfill.html)
4. Si retiras la demo, guarda los datos o una instantánea antes de eliminar RDS. Quita el registro de la demo de Cloudflare, revoca la clave de despliegue si la creaste y revisa EC2, EBS y su IP elástica. Una IP elástica reservada y los volúmenes EBS siguen generando cargos al parar EC2. [Precios de IPv4 pública](https://aws.amazon.com/vpc/pricing/)
