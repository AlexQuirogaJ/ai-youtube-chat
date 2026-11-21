# Desplegar YT Chat en una EC2 con Docker Compose y Cloudflare

Una EC2 ejecuta Caddy y FastAPI. Caddy sirve React y reenvía `/api/*` a FastAPI. Cloudflare publica un único subdominio y filtra el tráfico con su firewall de aplicaciones web (WAF). PostgreSQL sigue en RDS privado. El despliegue es manual desde Session Manager y se actualiza con `git pull`.

## Arquitectura del despliegue

```mermaid
flowchart LR
    User["Navegador"]
    Admin["Tu equipo"]
    GitHub["GitHub · código"]
    Images["Registros de imágenes base"]
    CF["Cloudflare · DNS, HTTPS y WAF"]
    Google["Google · inicio de sesión"]
    YouTube["YouTube · subtítulos"]
    OpenRouter["OpenRouter · generación"]

    subgraph AWS["AWS · eu-north-1"]
        SSM["Systems Manager · Session Manager"]
        Secrets["Secrets Manager"]
        Billing["Cost Explorer"]
        subgraph VPC["VPC de YT Chat"]
            IGW["Internet Gateway"]
            subgraph Public["Subred pública"]
                subgraph EC2["EC2 · IP elástica y Docker Compose"]
                    Caddy["Caddy · puerto 443"]
                    Web["Archivos de React · dist/"]
                    API["FastAPI + Uvicorn · puerto interno 8000"]
                    CLI["Git, Docker y Alembic"]
                end
            end
            subgraph Private["Subredes privadas"]
                DB["RDS · PostgreSQL 17"]
            end
        end
    end

    User -->|"HTTPS · chat.tudominio.com"| CF
    CF -->|"HTTPS · 443 vía Internet Gateway"| Caddy
    Caddy -->|"Sirve los archivos"| Web
    Caddy -->|"HTTP interno · /api/*"| API
    API -->|"PostgreSQL con TLS · 5432"| DB
    CLI -->|"Migraciones con TLS"| DB
    API --> IGW
    IGW -->|"HTTPS"| Google
    IGW -->|"HTTPS"| YouTube
    IGW -->|"HTTPS"| OpenRouter
    API -->|"HTTPS · rol IAM de EC2"| Secrets
    User -->|"Inicio de sesión"| Google
    Admin -->|"Publica cambios"| GitHub
    Admin -->|"Abre una sesión"| SSM
    SSM -->|"Terminal"| CLI
    CLI -->|"git pull"| GitHub
    CLI -->|"Descarga imágenes base"| Images
    Admin -->|"Consulta Project=yt-chat"| Billing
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
| IAM, Systems Manager y Secrets Manager | Dan acceso a los secretos mediante el rol de la instancia y permiten administrar EC2 con Session Manager. |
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
- **Certificado público y prueba de control del dominio.** En un flujo como ACME, la autoridad certificadora (CA) entrega un token al cliente que solicita el certificado público. Según el método, el cliente usa ese token para preparar una prueba que la CA comprueba en un registro DNS o en una ruta HTTP del dominio. En esta guía, Cloudflare gestiona **Universal SSL**. Si Cloudflare opera los servidores DNS autoritativos del dominio, publica automáticamente el registro `TXT` de validación. En ese caso, tu tarea es comprobar que el certificado público esté activo en el paso 7. [Validación del dominio en Cloudflare](https://developers.cloudflare.com/ssl/edge-certificates/changing-dcv-method/) · [Retos de validación de Let’s Encrypt](https://letsencrypt.org/docs/challenge-types/)
- **Certificado de origen.** En el paso 5 solicitas **Origin CA** desde el panel de Cloudflare y copias el certificado y su clave privada a la EC2. Caddy usa ese par en la conexión entre Cloudflare y EC2. [Crear un certificado Origin CA](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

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
- Usa una región para EC2, RDS y Secrets Manager. Los ejemplos usan Estocolmo, `eu-north-1`. Si trabajas con un perfil de IAM Identity Center, inicia sesión con `aws sso login --profile ytchat`. Ajusta el perfil o elimina esa línea si usas las credenciales predeterminadas.

  ```sh
  export AWS_PROFILE=ytchat
  export AWS_REGION=eu-north-1
  export AWS_DEFAULT_REGION="$AWS_REGION"
  aws sts get-caller-identity
  ```

- Aplica `Project=yt-chat` en **Tags** de los recursos de la demo, con clave `Project` y valor `yt-chat`. [Activar la etiqueta y consultar costes](#9-consultar-costes-y-retirar-la-demo)

## 2. Crear la red y RDS

1. En **VPC → Create VPC → VPC and more**, crea una VPC con DNS habilitado, dos zonas de disponibilidad, dos subredes públicas, dos privadas y **NAT gateways → None**. Comprueba que las tablas de las subredes públicas tienen `0.0.0.0/0` hacia el Internet Gateway. RDS irá en las privadas. Etiqueta la VPC y, en **Tags**, comprueba las subredes, tablas e Internet Gateway. [Subredes públicas y acceso a internet](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)
2. En **VPC → Security groups**, crea y etiqueta estos dos grupos en esa VPC.

   | Grupo | Reglas de entrada |
   | --- | --- |
   | `ytchat-ec2` | TCP `443` desde cada rango IPv4 publicado por Cloudflare. Administra EC2 con Session Manager. |
   | `ytchat-db` | TCP `5432` con `ytchat-ec2` como origen. |

   En **Edit inbound rules**, añade una regla **HTTPS** por cada rango en la lista IPv4 oficial. Usa esta guía con un registro `A` y conserva IPv4 como única entrada. Deja el puerto `80` cerrado, igual que SSH y `8000`. Conserva la salida de EC2 para descargar código e imágenes, usar Session Manager y llamar a los servicios externos. Revisa los cambios en los rangos de Cloudflare con el tiempo. [Rangos IP de Cloudflare](https://www.cloudflare.com/ips/) · [Proteger el origen](https://developers.cloudflare.com/fundamentals/security/protect-your-origin-server/)

3. En **RDS → Subnet groups**, crea y etiqueta un grupo con las dos subredes privadas. En **RDS → Databases → Create database**, elige **Standard create → PostgreSQL 17 → Single DB instance**. Para una demo pequeña puedes empezar con `db.t4g.micro` y 20 GiB gp3. Selecciona la VPC, el grupo de subredes y solo `ytchat-db`. Deja **Public access → No**.
4. Define el usuario administrador `ytchat_admin` y en **Additional configuration** pon `ytchat` como **Initial database name**. Habilita cifrado, copias y **Copy tags to snapshots**. Etiqueta la instancia en **Tags**. Si RDS guarda la contraseña de administrador en Secrets Manager, etiqueta ese secreto también. Guarda el endpoint privado cuando el estado sea **Available**. [Crear una instancia RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateDBInstance.html) · [Etiquetas de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_Tagging.html)

## 3. Preparar EC2 y las credenciales

1. En **IAM → Roles → Create role**, selecciona **EC2** como servicio de confianza, añade `AmazonSSMManagedInstanceCore` y etiqueta el rol. Después de crear los secretos del punto 6, añade una política en línea con `secretsmanager:GetSecretValue` sobre los dos ARN completos de la aplicación. Si cifras los secretos con una clave KMS propia, concede `kms:Decrypt` sobre esa clave. La contraseña de administrador de RDS se usa desde la sesión de administración. [Controlar el acceso a secretos](https://docs.aws.amazon.com/secretsmanager/latest/userguide/auth-and-access.html)
2. En **EC2 → Launch instances**, crea `ytchat-backend` con **Ubuntu Server 24.04 LTS (x86_64)** y una clase con al menos 2 GiB de RAM, por ejemplo `t3.small`. Si la compilación de React se queda sin memoria con la API en marcha, usa una clase mayor. Selecciona un volumen EBS gp3 cifrado, una subred pública y el grupo `ytchat-ec2`. En **Advanced details**, selecciona el perfil del rol, exige **IMDSv2** y fija **Metadata response hop limit** en `2` para que el SDK dentro del contenedor obtenga las credenciales del rol. En **Name and tags → Add additional tags**, aplica la etiqueta a **Instances** y **Volumes**. [Metadatos EC2 en contenedores](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instancedata-data-retrieval.html)
3. En **EC2 → Elastic IPs**, asigna una IPv4, etiquétala y asóciala a la instancia. Guarda la dirección para configurar Cloudflare. [IP elástica](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-eip-overview.html)
4. En **EC2 → Connect → Session Manager → Connect**, abre una terminal en la instancia y prepara el directorio y los paquetes auxiliares como administrador. El perfil de EC2 proporciona las credenciales a AWS CLI y al SDK. [Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html)

   ```sh
   sudo -i
   apt-get update
   apt-get install -y git openssh-client postgresql-client ca-certificates curl openssl
   install -d -m 700 /opt/yt-chat /etc/yt-chat
   cd /etc/yt-chat
   umask 077
   ```

   Instala Docker Engine y el plugin Compose desde el repositorio de Docker. Comprueba el resultado con `docker compose version`. Crea los archivos de configuración y los certificados en `/etc/yt-chat`. [Instalar Docker en Ubuntu](https://docs.docker.com/engine/install/ubuntu/)

5. Desde EC2, conéctate a RDS con el usuario administrador. Sustituye el endpoint y escribe la contraseña cuando `psql` la solicite. Usa el nombre DNS original para que se verifique el certificado. [Certificados de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)

   ```sh
   curl -fsSLo rds-ca.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
   PGSSLMODE=verify-full PGSSLROOTCERT="$PWD/rds-ca.pem" \
     psql -h 'ENDPOINT_RDS' -U ytchat_admin -d ytchat -W
   ```

   Dentro de `psql`, crea el usuario de la app. El permiso sobre el esquema permite que Alembic cree sus tablas.

   ```sql
   CREATE ROLE ytchat_app LOGIN;
   \password ytchat_app
   GRANT CONNECT ON DATABASE ytchat TO ytchat_app;
   GRANT USAGE, CREATE ON SCHEMA public TO ytchat_app;
   \q
   ```

6. En **Secrets Manager → Store a new secret → Other type of secret → Plaintext**, crea `yt-chat/demo/database-url` y `yt-chat/demo/openrouter-key`. Guarda la URL que aparece debajo en el primero y la clave de OpenRouter como texto en el segundo. Codifica para URL los caracteres reservados de la contraseña. Añade `Project=yt-chat` en **Configure secret → Tags** y copia los ARN completos para la política y `api.env`. [Etiquetas en Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/managing-secrets_tagging.html)

   ```text
   postgresql+psycopg://ytchat_app:CLAVE_CODIFICADA@ENDPOINT_RDS:5432/ytchat?sslmode=verify-full&sslrootcert=/app/certs/rds-ca.pem
   ```

## 4. Preparar el repositorio para desplegar con Compose

En EC2, selecciona el `compose.yaml` de la raíz con `-f compose.yaml`. Compose arranca los servicios `api` y `caddy` en la misma red y publica el puerto `443` de Caddy. FastAPI se conecta a RDS. Para desarrollo local, `compose.local.yaml` define su propio entorno con FastAPI, Caddy y PostgreSQL. [Compose de EC2](../../compose.yaml) · [Arranque en local](../../README.md#aplicación-completa-con-docker-compose)

La imagen de la API incluye Node para yt-dlp y las migraciones de Alembic. La imagen de Caddy compila React y sirve la web por HTTPS. [Dockerfile de la API](../../apps/api/Dockerfile.api.ec2) · [Dockerfile de la web](../../apps/web/Dockerfile.ec2) · [Caddyfile de EC2](../../apps/web/Caddyfile.ec2)

Desde Session Manager, entra como administrador y clona una rama que incluya estos archivos. Para un repositorio privado, crea en esa cuenta de EC2 una clave con `ssh-keygen -t ed25519` y añade la **clave pública** en **GitHub → Settings → Deploy keys** con acceso de lectura. Verifica la huella de GitHub la primera vez que te conectes por SSH. Este SSH es una conexión saliente de EC2 hacia GitHub. Para un repositorio público puedes usar la URL HTTPS. [Claves de despliegue](https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys) · [Huellas SSH de GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints)

```sh
cd /opt/yt-chat
git clone --branch main git@github.com:ORGANIZACION/REPOSITORIO.git repo
cd repo
```

## 5. Crear el certificado de origen y configurar la aplicación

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
4. Crea `/etc/yt-chat/deploy.env` y `/etc/yt-chat/api.env` con permisos `600`. Compose lee `YTCHAT_HOST` de `deploy.env` y se lo pasa a Caddy. FastAPI recibe las variables de `api.env`. Sustituye los ejemplos por tus valores. `YTCHAT_HOST` debe coincidir con el certificado de origen y `WEB_ORIGIN` con el origen autorizado en Google. El Compose monta `/etc/yt-chat/tls` en Caddy y la CA de RDS en `/app/certs/rds-ca.pem` dentro de la API.

   `deploy.env`

   ```dotenv
   YTCHAT_HOST=chat.tudominio.com
   ```

   `api.env`

   ```dotenv
   AWS_DEFAULT_REGION=eu-north-1
   WEB_ORIGIN=https://chat.tudominio.com
   GOOGLE_CLIENT_ID=ID_DE_CLIENTE.apps.googleusercontent.com
   GOOGLE_ALLOWED_EMAILS=["ana@gmail.com"]
   GOOGLE_ALLOWED_SUBJECTS=[]
   DB_SECRET_ARN=arn:aws:secretsmanager:eu-north-1:123456789012:secret:yt-chat/demo/database-url-SUFIJO
   OPENROUTER_SECRET_ARN=arn:aws:secretsmanager:eu-north-1:123456789012:secret:yt-chat/demo/openrouter-key-SUFIJO
   OPENROUTER_MODEL=proveedor/modelo
   OPENROUTER_PROVIDER=
   MODEL_CONTEXT_WINDOW=153500
   ```

   Autoriza al menos una cuenta de Google por correo Gmail verificado o por identificador `sub`. Si rellenas ambas listas, la aplicación concede acceso a una cuenta que aparezca en cualquiera de ellas. Usa un modelo cuya ventana de contexto admita los límites configurados. [Configuración de la API](../../apps/api/app/config.py)

## 6. Arrancar la aplicación en EC2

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

## 7. Activar Cloudflare y verificar el despliegue

1. En **DNS → Records**, crea un registro **A** para `chat` con la IPv4 elástica de EC2. Selecciona **Proxied** (nube naranja). En **SSL/TLS → Edge Certificates**, comprueba que el certificado público está **Active** y cubre `chat.tudominio.com`, por ejemplo mediante `*.tudominio.com`. Si está pendiente de validación y Cloudflare gestiona el DNS autoritativo, comprueba primero que la zona esté activa y que el registrador tenga configurados los servidores de nombres asignados por Cloudflare. [Configurar el proxy DNS](https://developers.cloudflare.com/dns/proxy-status/) · [Activar Universal SSL](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/enable-universal-ssl/)

   Para identificar quién firmó el certificado público que recibes, abre `https://chat.tudominio.com` en el navegador, consulta los detalles del certificado del sitio y busca el campo **Emisor** (*Issuer*). Ese campo muestra la CA que lo firmó, normalmente una intermedia. El comando del paso 5 muestra el emisor del certificado que usa Caddy.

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
   | `/api/health` funciona y `/api/ready` falla | ARN y región del secreto, rol IAM, salto IMDSv2, CA de RDS y grupo de seguridad de PostgreSQL. |
   | Google rechaza el origen o se pierde la sesión | URL exacta en Google y `WEB_ORIGIN`, cuenta autorizada y regla de caché de la API. |
   | Fallan subtítulos o generación | Consulta `dc logs --tail=100 api`. Comprueba el acceso desde EC2 a YouTube y OpenRouter y la configuración del modelo. |

## 8. Actualizar, volver atrás y renovar el certificado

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

- **Con migraciones.** Guarda el SHA anterior y crea una copia o instantánea. Construye con `dc build api` y aplica los comandos de Alembic del paso 6 con la nueva imagen. Si el esquema nuevo es incompatible con el backend en servicio, programa una ventana y detén la API antes de migrar. Ejecuta `dc up -d --wait --no-deps --no-build api` después de comprobar la revisión.
- **Volver atrás.** Guarda el SHA que imprimió `git rev-parse HEAD`. Si el esquema sigue siendo compatible, ejecuta `git switch --detach SHA_ANTERIOR`, reconstruye los servicios afectados y levántalos con Compose. Si el esquema cambió de forma incompatible, sigue el procedimiento de recuperación de esa migración. Vuelve a la rama de despliegue con `git switch main` cuando estés listo para publicar otra versión.
- **Renovar el certificado del origen.** Antes de su vencimiento, emite otro certificado para el mismo hostname en Cloudflare. Conserva una copia segura del par anterior, sustituye los dos archivos PEM en `/etc/yt-chat/tls` y recrea Caddy con `dc up -d --force-recreate --no-deps --no-build caddy`. Comprueba que Cloudflare sirve la web y la API. La renovación del certificado público que ve el navegador la administra Cloudflare. [Certificados de origen](https://developers.cloudflare.com/ssl/origin-configuration/origin-ca/)

## 9. Consultar costes y retirar la demo

1. En **Billing and Cost Management → Cost allocation tags**, selecciona la clave `Project` y pulsa **Activate**. Si usas AWS Organizations, hazlo desde la cuenta de administración. La clave puede tardar hasta 24 horas en aparecer tras aplicarla y hasta otras 24 horas en activarse. [Activar etiquetas de asignación de costes](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/activating-tags.html)
2. En **Cost Explorer → Filters → Tag**, selecciona `Project` y el valor `yt-chat`. Usa **Group by → Service**. EC2, EBS, IPv4, RDS y los secretos son los cargos a revisar aunque la app tenga poco tráfico. Puedes crear un aviso de gasto en AWS Budgets. Si tu plan de Cloudflare es de pago, su coste aparece en Cloudflare. [Filtros de Cost Explorer](https://docs.aws.amazon.com/cost-management/latest/userguide/ce-filtering.html) · [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html)
3. Para recursos existentes, encuéntralos por nombre o ID en **Resource Groups → Tag Editor** y añade `Project=yt-chat`. Si algún recurso queda fuera de Tag Editor, usa los controles del servicio. Para periodos anteriores a la activación puedes solicitar **Backfill tags**, que recupera datos de fechas en las que el recurso ya tenía la etiqueta. [Tag Editor](https://docs.aws.amazon.com/tag-editor/latest/userguide/find-resources-to-tag.html) · [Datos históricos de etiquetas](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/cost-allocation-backfill.html)
4. Si retiras la demo, guarda los datos o una instantánea antes de eliminar RDS. Quita el registro de la demo de Cloudflare, revoca la clave de despliegue si la creaste y revisa EC2, EBS, su IP elástica y los secretos. Una IP elástica reservada y los volúmenes EBS siguen generando cargos al parar EC2. [Precios de IPv4 pública](https://aws.amazon.com/vpc/pricing/)
