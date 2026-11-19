# YT Chat · Frontend

Interfaz React con Vite para abrir vídeos de YouTube, conversar sobre un tramo y guardar el historial, las etiquetas y los prompts en tu cuenta de YT Chat.

## Desarrollo

Requiere Node.js 22.12 o posterior y npm. Arranca primero [FastAPI y PostgreSQL](../api/README.md#ejecutar-en-local) y configura [el cliente de Google](../../docs/guides/google-sign-in-local.md). Desde esta carpeta:

```sh
npm ci
npm run dev
```

Abre http://localhost:5173. Vite reenvía `/api` a `http://127.0.0.1:8001`; la API proporciona a React el ID público de Google al preparar el intento de login.

```sh
npm test
npm run build
npm run preview
```

`build` genera archivos estáticos en `dist/`. Para servirlos en otro entorno, enruta `/api` a FastAPI desde el mismo origen HTTPS y configura ese origen en Google y en `WEB_ORIGIN`. Si el servidor aplica `Cross-Origin-Opener-Policy`, usa `same-origin-allow-popups` para el acceso de Google en navegadores que usan popup. [Configuración de Google Identity Services](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid#cross_origin_opener_policy)

## Uso

Carga un vídeo público con subtítulos. Puedes preguntar por el vídeo completo o ajustar el tramo. Debajo del tramo, **Subtítulos del chat** permite cambiar entre las pistas manuales y automáticas de origen que ofrece YouTube. Pulsa una cita para abrir el vídeo en ese momento. **Obtener transcripción** abre el mismo diálogo desde el vídeo y el menú del historial. Puedes copiar o descargar en TXT la transcripción completa, con marcas de tiempo o como texto, y volver a descargar la pista activa de YouTube.
