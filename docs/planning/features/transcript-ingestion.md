# Preparación de transcripciones

**Estado:** la API usa yt-dlp para convertir la URL de un vídeo en subtítulos temporizados consultables. Queda pendiente verificar el flujo desde AWS.

## Flujo

1. Validar en backend que la URL identifica un único vídeo de YouTube admitido.
2. Resolver identificador y duración; informar de la preparación.
3. Usar yt-dlp para obtener subtítulos sin descargar vídeo ni audio.
4. Normalizar segmentos con identificador, inicio, fin y texto, conservando idioma y procedencia. Habilitar el chat cuando la fuente sea válida.

## Reglas

| Tema | Comportamiento |
| --- | --- |
| Identidad | Asociar la fuente al vídeo y a una versión/pista; no confiar en transcripciones enviadas por el navegador |
| Pistas | Preferir la pista manual del idioma original, luego una pista en inglés y, en su defecto, otra disponible. El selector del chat permite cambiar entre las pistas manuales y automáticas de origen |
| Tiempos | Conservar marcas y duración para el [selector de contexto](context-range.md); sin temporización fiable no habilitar este flujo |
| Fallos | Distinguir URL inválida, vídeo inaccesible, subtítulos ausentes y fallo temporal cuando se conozca la causa; reintentos limitados |
| Alcance | Rechazar playlists y entradas ajenas a YouTube; no ejecutar URLs como comandos de shell ni aceptar argumentos arbitrarios de yt-dlp |

Los subtítulos automáticos pueden contener errores y segmentos repetidos o solapados. La normalización debe conservar la trazabilidad sin fabricar precisión temporal. La caché por vídeo/pista es una propuesta; su almacenamiento y caducidad están pendientes y no sustituyen la autorización de chats.

## Viabilidad y aceptación

La documentación de [yt-dlp](https://github.com/yt-dlp/yt-dlp#subtitle-options) describe opciones para subtítulos manuales y automáticos; `--skip-download` evita descargar el vídeo. Esto no demuestra que cualquier vídeo sea accesible ni que funcione desde la red de AWS.

Antes de cerrar la integración, probar desde Lambda subtítulos manuales y automáticos, ausencia de pista, restricciones de acceso, rate limiting y timeout. Limitar duración de extracción, tamaño de archivos y concurrencia; si excede el tiempo disponible de la API, evaluar preparación asíncrona según la [arquitectura AWS](../../architecture/archive/aws-lambda-proposal.md).

La aceptación exige segmentos del vídeo correcto, error recuperable sin fuente disponible y ausencia de descarga de audio/vídeo. Ver el [roadmap](../ROADMAP.md).
