# Rango de contexto

**Estado:** requisito acordado; semántica de límites propuesta para implementar. Afecta al selector bajo el vídeo, a la generación y al historial.

## Flujo

1. Al cargar un vídeo nuevo, seleccionar por defecto desde cero hasta su duración completa.
2. Permitir ajustar inicio y fin en una barra de dos extremos bajo el reproductor, con valores temporales visibles y editables.
3. Al enviar una pregunta, registrar una instantánea del rango y la versión de la fuente.
4. Validar el rango en backend y construir el contexto exclusivamente con subtítulos permitidos.

## Semántica propuesta

| Regla | Comportamiento |
| --- | --- |
| Intervalo | Segundos desde el inicio; `0 ≤ inicio < fin ≤ duración`. Rechazar valores no finitos, invertidos o fuera de duración |
| Segmentos de borde | Admitir solo segmentos íntegramente contenidos: `segmento.inicio ≥ inicio` y `segmento.fin ≤ fin`. No incluir texto exterior por solapamiento |
| Precisión | Un subtítulo no suele temporizar cada palabra. Si el corte excluye un segmento de borde, indicarlo y permitir ampliar el rango; no atribuir precisión que la fuente no ofrece |
| Sin contenido | Si no quedan segmentos utilizables, explicar el motivo y no llamar al modelo |
| Cambio | Aplicar el nuevo rango a futuras preguntas; las respuestas anteriores mantienen su rango original y siguen visibles |

Cambiar el rango crea una nueva versión de contexto. Para impedir filtraciones desde otras partes del vídeo, se propone iniciar el contexto conversacional del modelo para esa versión sin reutilizar mensajes previos de rangos diferentes. El historial visible se conserva, pero no se reenvía completo. Dentro de la misma versión, cualquier seguimiento también debe respetar los [límites de contexto](usage-guardrails.md).

El backend obtiene los segmentos desde su fuente, no desde el texto suministrado por el cliente. Cualquier selección o recuperación posterior trabaja solo sobre esos segmentos. Las citas pertenecen al mismo rango y a la versión de fuente registrada. No introducir resúmenes globales del vídeo como contexto adicional.

## Reproducción y guardado

Mover el cabezal de reproducción no cambia el rango. La barra controla el contexto del chat, no recorta ni limita por sí misma la reproducción. Ofrecer «Todo el vídeo» para restablecer la selección. Propuesta: bloquear cambios de rango durante una generación para evitar ambigüedad.

Guardar el último rango seleccionado en el chat y el rango efectivo en cada turno según [cuenta e historial](account-history.md). Un chat nuevo empieza con todo el vídeo; uno restaurado recupera su selección guardada.

## Aceptación

Probar selección completa y parcial, límites inválidos, rangos sin segmentos y cortes dentro de un subtítulo. Una pregunta sobre un dato presente solo fuera del rango debe recibir falta de evidencia. Cambiar el rango después de una respuesta no debe introducir en el modelo la evidencia anterior. Probar también llamadas directas a la API y restauración de chats.
