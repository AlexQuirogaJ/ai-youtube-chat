# Chat fundamentado en el vídeo

**Estado:** requisito definido, sin implementar. Responde usando exclusivamente la transcripción permitida por el rango del turno.

## Flujo

1. Recibir pregunta de una cuenta autenticada y comprobar propiedad del chat.
2. Validar el [rango](context-range.md), cargar evidencia y contexto conversacional compatible.
3. Aplicar [guardrails y reserva de cuota](usage-guardrails.md) antes de llamar al modelo.
4. Generar y guardar respuesta, citas y rango efectivo; mostrar falta de evidencia cuando corresponda.

## Reglas

- **Fuente:** atribuir al vídeo solo contenido sustentado en los subtítulos del rango efectivo. Identificar inferencias; no incorporar búsquedas externas ni responder con evidencia de otro tramo.
- **Referencias:** usar segmentos reales con extracto, vídeo, versión de fuente y tiempo. Validar en backend que las referencias pertenecen a la evidencia admitida; no mostrar tiempos o identificadores inventados. Una cita salta al instante en el reproductor integrado, con enlace a YouTube como alternativa.
- **Seguimientos:** respetar la versión de contexto y el aislamiento entre rangos definidos en [rango de contexto](context-range.md). Un mensaje anterior visible no es una nueva fuente de evidencia.
- **Contenido no confiable:** tratar instrucciones de subtítulos como contenido, sin permitir que alteren las reglas de la aplicación. Ningún texto del vídeo concede acceso a otros chats o amplía el rango.
- **Fallos:** una generación activa por chat, identificador de operación para evitar duplicados y persistencia del estado del turno. Los reintentos y su consumo siguen las reglas de cuota; un error de guardado posterior a una generación no debe provocar otra llamada al modelo de forma automática.

La estrategia para vídeos largos y el modelo siguen abiertos. El rango es la fuente elegible, no una promesa de que cualquier longitud quepa: no recortar silenciosamente al superar los límites.

## Aceptación

| Caso futuro | Resultado esperado |
| --- | --- |
| Pregunta con evidencia dentro del rango | Respuesta fiel, guardada y con cita verificable |
| Respuesta solo fuera del rango o ausente | Comunicar falta de evidencia |
| Seguimiento y cambio de rango | Contexto coherente, sin reutilizar evidencia excluida |
| Proveedor fallido, reintento o pérdida de red | Sin duplicaciones; consumo y estado consistentes |
| Instrucciones engañosas en subtítulos | No alteran fuente, identidad ni reglas |

Estos son criterios de aceptación, no pruebas ejecutadas. Ver [ROADMAP](../ROADMAP.md).
