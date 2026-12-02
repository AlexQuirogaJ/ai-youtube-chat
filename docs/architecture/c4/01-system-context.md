# C4 · Nivel 1 · Contexto del sistema

YT Chat permite abrir un vídeo de YouTube, seleccionar un tramo y conversar sobre su contenido. Guarda las conversaciones y los prompts por cuenta de Google. Cada turno conserva el rango y la versión de los subtítulos que se usaron para responder.

```mermaid
flowchart LR
    User["Persona · Usuario de YT Chat"]
    App["YT Chat · Chat sobre vídeos con citas e historial"]
    Google["Google Identity · Inicio de sesión"]
    Youtube["YouTube · Vídeos, metadatos y subtítulos"]
    Gemini["Gemini API · Embeddings para RAG"]
    Router["OpenRouter · Reformulación, generación y búsqueda web"]

    User -->|"Selecciona un tramo, pregunta<br/>y gestiona su cuenta"| App
    App -->|"Autentica con Google"| Google
    App -->|"Reproduce vídeos y obtiene<br/>metadatos y subtítulos"| Youtube
    App -->|"Con RAG activo, pide<br/>embeddings de la consulta<br/>y de los subtítulos"| Gemini
    App -->|"Solicita respuestas,<br/>reformula con RAG y pide<br/>búsqueda web opcional"| Router
```

## Qué ocurre con cada acción

- **Iniciar sesión con Google**
  - **Google** autentica a la persona.
  - **YT Chat** verifica su identidad, abre una sesión y recupera los chats y prompts guardados de su cuenta.
- **Abrir un vídeo de YouTube**
  - **YT Chat** obtiene los datos del vídeo y sus subtítulos desde **YouTube** y prepara la transcripción.
  - **YT Chat** crea el chat con el vídeo completo como rango inicial y muestra el reproductor de **YouTube**.
- **Seleccionar un tramo**
  - **YT Chat** guarda los límites del tramo para determinar qué partes de la transcripción entran en las siguientes preguntas.
- **Enviar una pregunta o usar un prompt guardado**
  - Con RAG desactivado, **YT Chat** prepara la pregunta con todos los subtítulos elegibles del tramo. Con RAG activado y subtítulos disponibles, pide a **OpenRouter** que reformule la consulta y a **Gemini** que genere los embeddings.
  - El backend de Python usa **LanceDB** como librería para combinar la búsqueda semántica y la búsqueda por texto dentro del tramo. La búsqueda se ejecuta en el mismo proceso que atiende la petición de FastAPI. Cada proceso mantiene su propio índice en memoria y lo reconstruye cuando hace falta tras un reinicio. PostgreSQL conserva los subtítulos originales y los turnos del chat. [Recuperación de subtítulos](../../planning/features/transcript-rag.md)
  - **OpenRouter** responde con citas a los subtítulos enviados y, si la búsqueda web está activada, aporta una respuesta con fuentes externas. Cuando se solicitan ambas respuestas, las consultas se ejecutan en paralelo.
  - **YT Chat** muestra y guarda el turno con sus citas, el rango y la versión de los subtítulos. Cuando se realiza la búsqueda RAG, el chat también muestra la consulta utilizada y permite revisar los subtítulos seleccionados.
- **Volver a un chat guardado**
  - **YT Chat** recupera los turnos y vuelve a mostrar el vídeo con el rango guardado.
  - Si la persona pulsa una cita del vídeo, el reproductor de **YouTube** salta al instante citado.
- **Eliminar la cuenta**
  - Tras confirmar, **YT Chat** elimina la cuenta de YT Chat, sus conversaciones y sus prompts guardados, y cierra todas sus sesiones.

[Índice de arquitectura](../overview.md) · [Nivel 2 · Contenedores](02-containers.md)
