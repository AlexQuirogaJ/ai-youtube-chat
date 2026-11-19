# PostgreSQL con Docker Compose y migraciones con Alembic

En el entorno local de YT Chat, Docker Compose ejecuta PostgreSQL 17. FastAPI y Alembic se ejecutan en tu equipo y se conectan a PostgreSQL por el puerto publicado por Docker. PostgreSQL escribe los datos en su volumen.

```text
FastAPI o Alembic → localhost:5432 → PostgreSQL en Docker → volumen db
```

## 1. Arrancar PostgreSQL

Desde la raíz del repositorio, entra en `apps/api`, prepara el archivo local de configuración y arranca la base de datos.

```sh
cd apps/api
cp -n .env.example .env
docker compose up -d --wait
```

La opción `-n` de `cp` conserva un `.env` existente. En Compose, `-d` deja el servicio en segundo plano y `--wait` espera a que la comprobación con `pg_isready` indique que PostgreSQL acepta conexiones.

| Configuración | Qué hace |
| --- | --- |
| Servicio `db` con imagen `postgres:17` | Ejecuta PostgreSQL 17. |
| `POSTGRES_DB`, `POSTGRES_USER` y `POSTGRES_PASSWORD` | Crean la base y el usuario con las credenciales locales al inicializar un volumen vacío. |
| `127.0.0.1:${YTCHAT_DB_PORT:-5432}:5432` | Publica el puerto en tu equipo, limitado a conexiones locales. El primer puerto es el del equipo y el segundo es el del contenedor. |
| `db:/var/lib/postgresql/data` | Monta el volumen nombrado `db` en el directorio donde PostgreSQL 17 guarda sus datos dentro del contenedor. |

Docker gestiona el volumen fuera del repositorio. El nombre efectivo incluye el nombre del proyecto de Compose y suele ser `api_db`. Si ejecutas `docker compose down`, Compose elimina el contenedor y conserva el volumen. La opción `--volumes` de ese comando también elimina el volumen y sus datos. [Configuración de Compose](../../apps/api/compose.yaml)

## 2. Entender `DATABASE_URL`

FastAPI y Alembic usan esta URL desde el `.env` de `apps/api`. Los valores de ejemplo coinciden con la configuración local de Compose. [Configuración de ejemplo](../../apps/api/.env.example) · [Carga de la configuración](../../apps/api/app/config.py)

```dotenv
DATABASE_URL=postgresql+psycopg://ytchat:ytchat-local@localhost:5432/ytchat
```

| Parte | Significado |
| --- | --- |
| `DATABASE_URL=` | Nombre de la variable de configuración. |
| `postgresql+psycopg://` | Indica a SQLAlchemy que use PostgreSQL con el controlador de Python Psycopg. |
| `ytchat:ytchat-local@` | Usuario `ytchat` y contraseña local `ytchat-local`, separados por `:`. El signo `@` marca el final de las credenciales. |
| `localhost:5432` | Dirección y puerto publicado en tu equipo, donde se ejecutan FastAPI y Alembic. |
| `/ytchat` | Nombre de la base de datos. En este ejemplo coincide con el usuario. |

Si el puerto `5432` de tu equipo está ocupado, añade `YTCHAT_DB_PORT=55432` a `apps/api/.env`, cambia la URL a `localhost:55432` en ese mismo archivo y ejecuta de nuevo `docker compose up -d --wait`. PostgreSQL sigue escuchando en `5432` dentro del contenedor.

## 3. Aplicar y comprobar las migraciones

Con PostgreSQL en marcha, ejecuta estos comandos desde `apps/api`.

```sh
uv sync --locked
uv run alembic upgrade head
```

`uv sync --locked` instala las dependencias de Python según el archivo de bloqueo. `uv run alembic upgrade head` conecta con PostgreSQL usando el mismo código de conexión que FastAPI y aplica las revisiones pendientes hasta la última del repositorio. [Conexión de Alembic](../../apps/api/migrations/env.py) · [Configuración de la conexión](../../apps/api/app/db.py)

Compose inicializa la base `ytchat` al arrancar por primera vez. Alembic crea sus tablas de aplicación mediante la [migración inicial](../../apps/api/migrations/versions/0001_initial.py). En arranques posteriores, Alembic consulta la revisión registrada en la tabla `alembic_version` y vuelve a ejecutar cambios solo cuando hay migraciones pendientes. Una migración puede modificar el esquema y, si su código lo indica, transformar datos existentes. Alembic envía las operaciones por la conexión SQL. PostgreSQL las ejecuta y guarda los cambios en el volumen.

Para verificar la revisión aplicada, ejecuta `uv run alembic current` y compárala con la que muestra `uv run alembic heads`. Si falla la conexión, usa `docker compose ps` para comprobar el estado del servicio y el puerto publicado. Si PostgreSQL rechaza la contraseña, comprueba que la URL coincide con las credenciales con las que se inicializó el volumen. Cambiar `POSTGRES_PASSWORD` en Compose solo afecta a la inicialización de un volumen vacío.

## 4. Configurar la conexión en AWS si se elige RDS

El código del backend ya admite `DB_SECRET_ARN` para recuperar la URL de Secrets Manager. El despliegue en AWS sigue pendiente. [Preparar la demo en AWS](../../apps/api/README.md#preparar-la-demo-en-aws)

1. Copia el **Endpoint** de RDS desde **Conectividad y seguridad**. Ese nombre sustituye a `localhost` en la URL. Para una instancia privada, el DNS de AWS resuelve el endpoint a su IP privada dentro de la VPC. [Endpoint de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ConnectToPostgreSQLInstance.html) · [DNS de la VPC](https://docs.aws.amazon.com/vpc/latest/userguide/AmazonDNS-concepts.html)
2. Guarda la URL de conexión de producción en **Secrets Manager**. Configura `DB_SECRET_ARN` en las variables de entorno de Lambda con el ARN del secreto. Lambda entrega el ARN al proceso como texto. El código de configuración recupera el secreto con el rol de ejecución de Lambda y pasa su valor al mismo código de conexión que se usa en local. [Variables de entorno de Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html) · [Secrets Manager en Lambda](https://docs.aws.amazon.com/lambda/latest/dg/with-secrets-manager.html)
3. Conecta Lambda a la VPC de RDS y permite que su grupo de seguridad llegue al grupo de RDS por TCP `5432`. Configura TLS para la conexión de producción y asegúrate de que Lambda también puede acceder a Secrets Manager. [Conexión de Lambda a RDS](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html) · [TLS en RDS para PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html)

Ejemplo del valor que se guardaría en Secrets Manager, con un endpoint y una contraseña ficticios.

```text
postgresql+psycopg://app:clave_ejemplo@ytchat.abc123.eu-west-1.rds.amazonaws.com:5432/ytchat?sslmode=verify-full&sslrootcert=/ruta/al/certificado-rds.pem
```

## 5. Comprobar la conexión de FastAPI

Con FastAPI en marcha, abre `http://127.0.0.1:8001/api/ready`. La ruta ejecuta `SELECT 1` para comprobar que la API puede consultar la base de datos. Tras desplegar, puedes consultar esa misma ruta en el entorno de AWS. Un error de resolución apunta al nombre del host o al DNS. Un tiempo de espera apunta a la conectividad, los puertos o las reglas de red. Registra el tipo de fallo sin imprimir la URL completa. [Arranque de FastAPI](../../apps/api/README.md#ejecutar-en-local)
