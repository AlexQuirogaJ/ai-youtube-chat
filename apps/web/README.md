# YT Chat · Frontend

Interfaz React con Vite, basada en los prototipos de [`ui/`](../../ui/). Modo oscuro fijo y un único árbol de componentes adaptable a escritorio y móvil.

## Desarrollo

Requiere Node.js 22.12 o posterior y npm. Desde esta carpeta:

```sh
npm ci
npm run dev
```

Abrir la dirección local que imprime Vite (por defecto `http://127.0.0.1:5173`). Si usas nvm, `nvm use` selecciona Node 22.

```sh
npm test
npm run build
npm run preview
```

`build` genera `dist/`, preparado para servir como archivos estáticos. No se ha configurado ni realizado ningún despliegue en AWS.

## Qué funciona

- Historial con selección, filtros por etiqueta, cambio de etiqueta, eliminación y limpieza de mensajes con confirmación.
- Panel de historial desplegable en móvil y conversación ocultable en escritorio.
- Tramo con dos deslizadores, edición `mm:ss`, validación y selección del vídeo completo.
- Citas del ejemplo que cambian la posición visual del reproductor, independientemente del tramo.
- Prompts con búsqueda por título, creación desde borrador o mensaje, edición, eliminación, selección y vista previa.
- Envío local de preguntas con una copia del prompt y del tramo utilizados.
- Persistencia de chats y prompts en `localStorage`; no se guardan credenciales ni existe sincronización entre dispositivos.
- Validación de URLs de YouTube y reproductor incrustado para vídeos reales.

## Límites de esta fase

La sesión de Elena y los tres vídeos iniciales son datos de ejemplo del diseño. Los títulos, citas y respuesta inicial no proceden de una extracción real. No hay login con Google, API, SQL, extracción de subtítulos ni llamadas a modelos. Al enviar en un chat de ejemplo se registra la pregunta y se muestra que la generación está pendiente de integración; no se fabrica una respuesta.

Un vídeo real se abre en el reproductor, pero sus metadatos, duración y subtítulos quedan pendientes y no permite preguntar. El navegador solicita el reproductor a YouTube y las fuentes a Google Fonts; no hay otras integraciones externas.

Los datos locales usan las claves `yt-chat.chats.v1` y `yt-chat.prompts.v1`. Para recuperar los ejemplos iniciales, borrar esas dos claves desde las herramientas de desarrollo del navegador y recargar.

## Estructura

- `src/components/`: paneles de vídeo, conversación, historial y diálogos.
- `src/data/demo.js`: datos iniciales del diseño, separados de la interfaz.
- `src/lib/`: almacenamiento local y validación de tiempos/URLs.
- `src/App.jsx`: composición y estado local. La futura integración con FastAPI debe sustituir las operaciones locales por una capa de acceso a datos.
- `src/styles.css`: estilos compartidos y adaptación móvil.
