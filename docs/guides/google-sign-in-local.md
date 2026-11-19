# Probar el inicio de sesión con Google en local

Puedes registrar el cliente OAuth de desarrollo ahora. La prueba de extremo a extremo queda pendiente hasta que YT Chat integre Google Identity Services en React y la sesión en FastAPI. El frontend actual usa una sesión de ejemplo. El flujo real requiere conexión a Google y se puede probar con React, FastAPI y PostgreSQL ejecutándose en tu equipo, sin desplegar en AWS. [Estado y arranque del frontend](../../apps/web/README.md)

## 1. Registrar el cliente en Google Cloud

1. Crea o selecciona un proyecto de desarrollo en Google Cloud Console. En **Google Auth Platform → Marca**, configura el nombre de la app y el correo de asistencia. En **Público**, selecciona **Externo** si vas a probar con una cuenta personal de Gmail.
2. Ve a **Google Auth Platform → Clientes → Crear cliente**. Elige **Aplicación web** y ponle un nombre, por ejemplo `YT Chat local`.
3. En **Orígenes de JavaScript autorizados**, añade `http://localhost` y `http://localhost:5173`. El segundo debe coincidir con el esquema, el host y el puerto que vas a abrir en el navegador. Si Vite usa otro puerto, registra ese origen. Usa `localhost` al abrir la app, ya que `127.0.0.1` es otro origen.
4. Deja vacías las **URI de redireccionamiento autorizadas** para el flujo propuesto con el botón en modo popup y callback de JavaScript. Guarda y copia el ID de cliente que termina en `.apps.googleusercontent.com`. Ese flujo utiliza el ID de cliente y prescinde del secreto de cliente.

Los permisos básicos de identidad (`openid`, `email` y `profile`) bastan para este flujo. Google exime a «Iniciar sesión con Google» del requisito de añadir usuarios de prueba cuando solo se solicitan esos permisos. [Configurar Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Configurar el público de la app](https://support.google.com/cloud/answer/15549945?hl=es)

## 2. Conectar la app local cuando se implemente el login

1. Configura **el mismo ID de cliente de desarrollo** en React y FastAPI. React lo usa para inicializar el botón y FastAPI como audiencia esperada al verificar el token.
2. Configura Vite para reenviar `/api` a FastAPI. El navegador seguirá hablando con `http://localhost:5173` y la cookie de sesión se enviará al mismo origen. Google recomienda servir `Referrer-Policy: no-referrer-when-downgrade` al probar con HTTP en `localhost`.
3. Arranca PostgreSQL y FastAPI cuando estén disponibles. Desde `apps/web`, ejecuta `npm run dev -- --host localhost --port 5173 --strictPort` y abre `http://localhost:5173`. Este comando arranca el frontend actual. El botón real estará disponible tras conectar la integración.

El flujo previsto envía el ID token del popup a FastAPI para verificarlo y crear la sesión de YT Chat. [Configuración para localhost](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Flujo de autenticación y contrato de la API](../architecture/google-authentication.md)

## 3. Comprobar el resultado

1. Pulsa **Continuar con Google**, elige una cuenta y comprueba que se abre el historial de esa cuenta.
2. Recarga la página. Comprueba que la sesión sigue activa y que, al cerrar sesión y recargar, vuelve a aparecer el botón de Google.
3. Entra con otra cuenta y comprueba que su historial está separado. Una petición directa para abrir un chat de la primera cuenta debe fallar.

Si Google rechaza el origen, compara la URL de la barra del navegador con el esquema, host y puerto registrados. Si FastAPI rechaza la audiencia del token, comprueba que ambos procesos usan el mismo ID de cliente. Si puedes entrar pero pierdes la sesión al recargar, comprueba en las herramientas del navegador que el login devuelve la cookie y que la siguiente petición a `/api` la envía.
