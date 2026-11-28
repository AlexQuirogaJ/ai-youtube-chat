# C4 · Nivel 1 · Contexto del sistema

YT Chat permite abrir un vídeo de YouTube, seleccionar un tramo y conversar sobre su contenido. Guarda las conversaciones y los prompts por cuenta de Google. Cada turno conserva el rango y la versión de los subtítulos que se usaron para responder.

```mermaid
flowchart LR
    User["Persona · Usuario de YT Chat"]
    App["YT Chat · Conversa sobre vídeos y guarda el historial"]
    Google["Google Identity · Inicio de sesión"]
    Youtube["YouTube · Vídeos, metadatos y subtítulos"]
    Router["OpenRouter · Generación de respuestas y búsqueda web opcional"]

    User -->|"Abre vídeos,<br/>ajusta el rango<br/>y envía preguntas"| App
    App -->|"Solicita y verifica<br/>la identidad"| Google
    App -->|"Reproduce el vídeo<br/>y obtiene subtítulos"| Youtube
    App -->|"Envía contexto<br/>y recibe respuestas<br/>con citas"| Router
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
  - **YT Chat** prepara la pregunta con los segmentos completos del tramo seleccionado.
  - **OpenRouter** genera la respuesta. Si hay subtítulos en el tramo y la búsqueda web está activada, las dos consultas se ejecutan en paralelo.
    - **Vídeo.** Usa los subtítulos del tramo para responder y citar los fragmentos relevantes.
    - **Web.** Cuando está activada, busca información externa y aporta sus propias fuentes.
  - **YT Chat** muestra y guarda el turno con sus citas, el rango y la versión de los subtítulos.
- **Volver a un chat guardado**
  - **YT Chat** recupera los turnos y vuelve a mostrar el vídeo con el rango guardado.
  - Si la persona pulsa una cita del vídeo, el reproductor de **YouTube** salta al instante citado.

[Índice de arquitectura](../overview.md) · [Nivel 2 · Contenedores](02-containers.md)
