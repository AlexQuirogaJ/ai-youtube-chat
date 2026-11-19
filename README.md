# YT Chat

App en definición para conversar sobre vídeos de YouTube usando sus subtítulos, ver el vídeo y acotar el tramo que sirve de contexto.

**Estado:** el frontend React usa datos de ejemplo. El [backend FastAPI](apps/api/README.md) incluye sesión con Google, historial en PostgreSQL, extracción de subtítulos con yt-dlp y generación con OpenRouter. Hay una plantilla para desplegar la API en AWS Lambda.

Para ejecutar la interfaz con Node.js 22.12 o posterior:

```sh
cd apps/web
npm ci
npm run dev
```

Consulta el [índice de documentación](docs/README.md) para conocer el alcance, la arquitectura y las decisiones pendientes.
