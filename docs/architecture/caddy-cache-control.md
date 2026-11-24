# Caché HTTP en Caddy

`Cache-Control` es una cabecera HTTP que indica al navegador y a las cachés intermedias si pueden guardar una respuesta y cuándo pueden reutilizarla. [Estándar de caché HTTP](https://www.rfc-editor.org/rfc/rfc9111#section-5.2.2)

En [la configuración de Caddy](../../apps/web/routes.caddy), la política depende de la ruta.

| Rutas | `Cache-Control` | Comportamiento |
| --- | --- | --- |
| `/api` y `/api/*` | `no-store` | Las cachés no deben guardar la respuesta. |
| `/assets/*` | `public, max-age=31536000, immutable` | El navegador y las cachés compartidas pueden guardar la respuesta. Durante su período de vigencia de un año, pueden reutilizarla sin consultar al servidor. |
| Resto del sitio, incluido `index.html` | `no-cache` | Las cachés pueden guardar la respuesta, pero deben validarla con el servidor antes de reutilizarla. Si el archivo sigue igual y la petición incluye un validador, el servidor puede responder `304 Not Modified` y el navegador usa su copia. |

En la API, el prefijo `>` de `header >Cache-Control "no-store"` hace que Caddy aplique la cabecera al enviar la respuesta al cliente, después de que el backend haya enviado las suyas. Así prevalece `no-store` aunque el backend defina otro valor. [Directiva `header` de Caddy](https://caddyserver.com/docs/caddyfile/directives/header)

La caché de un año funciona con archivos versionados en la URL, como `app.a1b2.js`. Cuando cambia el contenido y se publica con un nombre nuevo, el navegador solicita esa nueva URL. [Directiva `immutable`](https://www.rfc-editor.org/rfc/rfc8246.html)
