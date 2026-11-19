# Probar el inicio de sesión con Google en local

Puedes probar el acceso con Google con React, FastAPI y PostgreSQL ejecutándose en tu equipo. Necesitas un cliente OAuth de tipo aplicación web y acceso a Google desde el navegador y la API.

## 1. Registrar el cliente en Google Cloud

1. Crea o selecciona un proyecto de desarrollo en Google Cloud Console. En **Google Auth Platform → Marca**, configura el nombre de la app y el correo de asistencia. En **Público**, selecciona **Externo** si vas a probar con una cuenta personal de Gmail.
2. Ve a **Google Auth Platform → Clientes → Crear cliente**. Elige **Aplicación web** y ponle un nombre, por ejemplo `YT Chat local`.
3. En **Orígenes de JavaScript autorizados**, añade `http://localhost` y `http://localhost:5173`. El segundo debe coincidir con el esquema, el host y el puerto que vas a abrir en el navegador. Si Vite usa otro puerto, registra ese origen. Usa `localhost` al abrir la app, ya que `127.0.0.1` es otro origen.
4. Deja vacías las **URI de redireccionamiento autorizadas** para el flujo propuesto con el botón en modo popup y callback de JavaScript. Guarda y copia el ID de cliente que termina en `.apps.googleusercontent.com`. Ese flujo utiliza el ID de cliente y prescinde del secreto de cliente.

Los permisos básicos de identidad (`openid`, `email` y `profile`) bastan para este flujo. Google exime a «Iniciar sesión con Google» del requisito de añadir usuarios de prueba cuando solo se solicitan esos permisos. [Configurar Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Configurar el público de la app](https://support.google.com/cloud/answer/15549945?hl=es)

## 2. Arrancar la app

1. Copia el ID de cliente en `GOOGLE_CLIENT_ID` en `apps/api/.env` y configura `WEB_ORIGIN=http://localhost:5173`. FastAPI usa el ID para verificar el token y lo proporciona al botón de React.
2. [Arranca PostgreSQL y FastAPI](../../apps/api/README.md#ejecutar-en-local). Comprueba `http://127.0.0.1:8001/api/ready` para confirmar que la API tiene acceso a PostgreSQL.
3. Ejecuta `npm ci` y `npm run dev` desde `apps/web` y abre http://localhost:5173. Vite reenvía `/api` a FastAPI para que el navegador use la cookie de sesión en el mismo origen.

## 3. Comprobar el resultado

1. Pulsa **Continuar con Google**, elige una cuenta y comprueba que se abre el historial de esa cuenta.
2. Recarga la página. Comprueba que la sesión sigue activa y que, al cerrar sesión y recargar, vuelve a aparecer el botón de Google.
3. Entra con otra cuenta y comprueba que su historial está separado. Una petición directa para abrir un chat de la primera cuenta debe fallar.

Si Google rechaza el origen, compara la URL de la barra del navegador con el esquema, host y puerto registrados. Si FastAPI rechaza la audiencia del token, comprueba el ID en la configuración de FastAPI y reinicia la API si lo cambiaste. Si puedes entrar pero pierdes la sesión al recargar, comprueba en las herramientas del navegador que el login devuelve la cookie y que la siguiente petición a `/api` la envía.
