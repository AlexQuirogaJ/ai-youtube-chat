# Conectar FastAPI a PostgreSQL en local y en AWS

**Propuesta pendiente de implementar.** FastAPI usará el mismo código para conectarse a PostgreSQL y ejecutar consultas en ambos entornos. En local, el proceso recibe `DATABASE_URL` como variable de entorno. En AWS, Lambda recibe `DB_SECRET_ARN` y la configuración del backend obtiene de Secrets Manager la URL equivalente. Los nombres de variables y los valores de esta guía son ejemplos para la implementación. [Modelo de persistencia](../architecture/relational-data.md)

```text
Local  React → Vite → FastAPI en Uvicorn ──────────────────────→ PostgreSQL en Docker
AWS    React → CloudFront → API Gateway → FastAPI en Lambda ──→ PostgreSQL en RDS
```

API Gateway entrega la petición HTTP a Lambda. Al atenderla, el driver de PostgreSQL abre una conexión independiente desde FastAPI al host y puerto de la URL. El DNS traduce el nombre del host a una IP y la red permite que la conexión llegue a la base.

## 1. Configurar la conexión local

La URL con SQLAlchemy y psycopg tiene este formato. `app` es el usuario, `clave_local` es una contraseña de ejemplo, `db` es el host, `5432` es el puerto y `ytchat` es el nombre de la base.

```dotenv
DATABASE_URL=postgresql+psycopg://app:clave_local@db:5432/ytchat
```

- **FastAPI dentro de Compose.** El servicio de FastAPI declara `env_file: .env.local` en `compose.yaml`. Compose inyecta `DATABASE_URL` en el contenedor. Si PostgreSQL se llama `db` y ambos servicios comparten la red, el DNS interno de Docker resuelve `db` a la IP del contenedor de PostgreSQL. [Variables en Compose](https://docs.docker.com/compose/how-tos/environment-variables/set-environment-variables/) · [Redes de Compose](https://docs.docker.com/compose/how-tos/networking/)
- **FastAPI en tu equipo.** Exporta `DATABASE_URL` en la terminal que arranca Uvicorn, con `localhost:5432` como host y puerto. Docker debe publicar ese puerto hacia tu equipo, por ejemplo con `127.0.0.1:5432:5432` en `ports` del servicio PostgreSQL. Mantén `.env.local` fuera de Git si contiene credenciales. [Publicación de puertos en Compose](https://docs.docker.com/compose/how-tos/networking/)

## 2. Configurar la conexión en AWS si se elige RDS

1. Copia el **Endpoint** de RDS desde **Conectividad y seguridad**. Ese nombre sustituye a `db` en la URL. Dentro de la VPC, el DNS de AWS lo resuelve a la IP privada de la instancia. [Endpoint de RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ConnectToPostgreSQLInstance.html) · [DNS de la VPC](https://docs.aws.amazon.com/vpc/latest/userguide/AmazonDNS-concepts.html)
2. Guarda la URL de conexión de producción en **Secrets Manager**. Configura `DB_SECRET_ARN` en las variables de entorno de Lambda con el ARN del secreto. Lambda entrega el ARN al proceso como texto. El código de configuración recupera el secreto con el rol de ejecución de Lambda y pasa su valor al mismo código de conexión que se usa en local. [Variables de entorno de Lambda](https://docs.aws.amazon.com/lambda/latest/dg/configuration-envvars.html) · [Secrets Manager en Lambda](https://docs.aws.amazon.com/lambda/latest/dg/with-secrets-manager.html)
3. Conecta Lambda a la VPC de RDS y permite que su grupo de seguridad llegue al grupo de RDS por TCP `5432`. Configura TLS para la conexión de producción y asegúrate de que Lambda también puede acceder a Secrets Manager. [Conexión de Lambda a RDS](https://docs.aws.amazon.com/lambda/latest/dg/services-rds.html) · [TLS en RDS para PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html)

Ejemplo del valor que se guardaría en Secrets Manager, con un endpoint y una contraseña ficticios.

```text
postgresql+psycopg://app:clave_ejemplo@ytchat.abc123.eu-west-1.rds.amazonaws.com:5432/ytchat?sslmode=verify-full&sslrootcert=/ruta/al/certificado-rds.pem
```

## 3. Comprobar la conexión cuando exista el backend

Ejecuta `SELECT 1` desde el proceso de FastAPI en local y luego desde la Lambda de desarrollo. Un error de resolución apunta al nombre del host o al DNS. Un tiempo de espera apunta a la conectividad, los puertos o las reglas de red. Si PostgreSQL rechaza la autenticación, revisa el usuario, la contraseña y la base configurada. Registra el tipo de fallo sin imprimir la URL completa.
