# Acceder a YT Chat desde otro dispositivo con ngrok

ngrok da a Vite una URL HTTPS que puedes registrar en Google Cloud. Vite y FastAPI siguen escuchando en el propio ordenador, y Vite reenvía `/api` a FastAPI. El túnel tiene una URL pública. Para limitar la prueba a tu Wi‑Fi, arráncalo con la política de IP del paso 3.

## 1. Instalar ngrok y localizar tu dominio

Necesitas YT Chat configurado para funcionar en local y una cuenta de ngrok. En macOS, instala el agente y añade el token de tu cuenta. [Inicio de sesión local de YT Chat](google-sign-in-local.md) · [Instalar ngrok en macOS](https://ngrok.com/download/mac-os)

```sh
brew install ngrok
ngrok config add-authtoken 'TU_AUTHTOKEN'
```

En la sección **Domains** del panel de ngrok, copia el dominio marcado como **Dev Domain** (dominio de desarrollo). Puedes consultarlo con el túnel apagado. Si ya tienes el túnel en marcha, copia la URL `https://…` de la línea **Forwarding** en la terminal. [Domains en el panel de ngrok](https://dashboard.ngrok.com/domains) · [Guía de ngrok](https://ngrok.com/docs/gateway/endpoints/agent-cli-quickstart)

`mi-app.ngrok-free.dev` es un ejemplo. Sustitúyelo por tu dominio en los pasos siguientes.

- **Google Cloud y `WEB_ORIGIN`** → usa la URL completa con `https://` y sin barra final, como `https://mi-app.ngrok-free.dev`.
- **`__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`** → usa solo el dominio, como `mi-app.ngrok-free.dev`.

## 2. Configurar Google Cloud y arrancar YT Chat

1. En **Google Auth Platform → Clientes**, abre el cliente OAuth de tipo **Aplicación web** que usa YT Chat. Añade `https://mi-app.ngrok-free.dev` a **Orígenes de JavaScript autorizados**. Conserva `localhost` si también haces pruebas locales. El botón de YT Chat usa una ventana emergente y recibe el resultado mediante JavaScript, por lo que este paso solo requiere añadir el origen. [Configuración de Google Sign-In](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)
2. En `apps/api/.env`, pon `WEB_ORIGIN=https://mi-app.ngrok-free.dev` sin barra final y conserva el `GOOGLE_CLIENT_ID` del cliente que acabas de editar. Arranca PostgreSQL y reinicia FastAPI en `127.0.0.1:8001` para aplicar el cambio. [Comandos del backend](../../apps/api/README.md#ejecutar-en-local)
3. Desde `apps/web`, ejecuta este comando en lugar de `npm run dev`. La variable de Vite lleva solo el nombre del host. [Hosts permitidos en Vite](https://vite.dev/config/server-options#server-allowedhosts)

   ```sh
   __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=mi-app.ngrok-free.dev \
     npm exec -- vite --host 127.0.0.1 --port 5173 --strictPort
   ```

## 3. Abrir el túnel

### Arranque directo sin YAML

Con Vite y FastAPI en marcha, ejecuta este comando en otra terminal desde la raíz del repositorio. [Referencia de `ngrok http`](https://ngrok.com/docs/gateway/agent/cli#ngrok-http)

```sh
ngrok http http://127.0.0.1:5173
```

Sin la política de IP, el túnel es accesible desde Internet mientras está activo. YT Chat sigue pidiendo iniciar sesión.

### Arranque con acceso restringido por IP

Para limitar el acceso a tu red, obtén su IPv4 pública desde un equipo conectado a esa red. [Consulta de IP pública con ipify](https://www.ipify.org/)

```sh
curl -4 https://api.ipify.org
```

Crea `ngrok-policy.yml` en el directorio desde el que ejecutarás ngrok. Sustituye `203.0.113.42` por la IP pública que obtuviste y conserva `/32` para permitir esa única IPv4. Si el dispositivo llega a ngrok por IPv6, añade también el prefijo IPv6 público de tu red a la lista. La política comprueba la IP de salida que ve ngrok. [Restricciones por IP en ngrok](https://ngrok.com/docs/gateway/traffic-policy/examples/add-authentication#ip-restrictions) · [IPv6 en ngrok](https://ngrok.com/docs/gateway/domains/ip-addresses#ipv6)

```yaml
on_http_request:
  - actions:
      - type: restrict-ips
        config:
          allow:
            - 203.0.113.42/32
```

Arranca el túnel con la política aplicada.

```sh
ngrok http http://127.0.0.1:5173 --traffic-policy-file ngrok-policy.yml
```

Con cualquiera de los dos comandos, deja ngrok en marcha y comprueba que la URL HTTPS de **Forwarding** coincide con la registrada en Google Cloud y en `WEB_ORIGIN`.

## 4. Probar desde otro dispositivo y cerrar el túnel

1. Desde el navegador del dispositivo que quieras usar, abre `https://mi-app.ngrok-free.dev/api/ready` para comprobar que el túnel llega a FastAPI y PostgreSQL. Si aplicaste la política de IP, haz esta prueba desde la red permitida. Luego abre la URL principal y pulsa **Continuar con Google**.
2. Si aplicaste la política de IP, vuelve a abrir la URL desde otra red con una IP pública distinta. ngrok debe rechazar la petición. Si el acceso también falla desde la red permitida, comprueba si ha cambiado su IP pública de salida o si el dispositivo está usando IPv6.
3. Cuando termines, detén ngrok con `Ctrl+C`. Para volver a usar Google Sign-In en `http://localhost:5173`, restaura `WEB_ORIGIN=http://localhost:5173`, reinicia FastAPI y arranca Vite con `npm run dev`.

Si aparece `Blocked request` de Vite, comprueba el host en `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` y reinicia Vite. Si Google muestra `origin_mismatch` o la API devuelve `invalid_origin`, compara la URL HTTPS del navegador con el origen registrado en Google Cloud y con `WEB_ORIGIN`.
