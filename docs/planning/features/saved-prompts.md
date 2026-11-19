# Prompts personales guardados

**Estado:** capacidad solicitada, sin implementar. Se propone el flujo siguiente para reutilizar instrucciones en cualquier chat propio sin escribirlas de nuevo.

## Flujo

1. Acceder a «Mis prompts» junto al campo de pregunta incluso con el sidebar cerrado. Crear desde allí o mediante «Guardar como prompt» en un mensaje propio ya enviado o en el borrador que se está escribiendo.
2. Al guardar desde mensaje o borrador, copiar su texto a instrucciones editables y pedir un título obligatorio. El título será el nombre mostrado en la lista y la búsqueda; guardar no envía, modifica ni borra el texto original.
3. Seleccionarlo en otro vídeo o conversación de la misma cuenta y revisar sus instrucciones antes de enviar.
4. Añadir, si se desea, una indicación corta; sin indicación adicional, las instrucciones guardadas son suficientes para habilitar «Enviar» si el resto de condiciones se cumple.
5. Al enviar, registrar una instantánea de las instrucciones y del complemento, junto al rango efectivo del turno. Seleccionar un prompt nunca genera por sí solo.

## Reglas propuestas

| Área | Comportamiento |
| --- | --- |
| Propiedad y guardado | Prompts privados asociados a la cuenta, persistidos en SQL y recuperables tras volver a entrar; verificar propietario en cada lectura y escritura |
| Búsqueda | Filtrar prompts propios por el título solicitado al guardar; mostrar estados de lista vacía y búsqueda sin resultados |
| Gestión | Crear, consultar, editar y eliminar nombre e instrucciones; no guardar prompts sin nombre o instrucciones. Mostrar errores sin perder el borrador |
| Composición | Instrucciones guardadas más complemento opcional, diferenciados visualmente y revisables. Sin prompt seleccionado, el campo funciona como pregunta libre |
| Independencia | El prompt no guarda un vídeo ni un rango. Se aplica al vídeo y rango efectivos del envío; cambiarlo no modifica esos valores |
| Historial | Guardar nombre e instrucciones usados y complemento por turno. Editar o eliminar el prompt no reescribe mensajes anteriores |
| Límites | Las instrucciones cuentan en el contexto de entrada. Crear, seleccionar o editar no genera ni consume cuota diaria del modelo; enviar sigue las reglas de admisión y consumo |

Un prompt personal es una instrucción del usuario y no amplía las fuentes permitidas. Respeta [rango](context-range.md), [chat fundamentado](grounded-chat.md) y [guardrails](usage-guardrails.md). Durante una generación, el turno enviado permanece inmutable.

## Ejemplos

- **Vocabulario de inglés:** «Extrae vocabulario y expresiones en inglés presentes en los subtítulos del tramo seleccionado. Para cada elemento, muestra traducción al español, un ejemplo tomado del vídeo y una referencia temporal. No inventes ejemplos ni completes palabras que la fuente no permita identificar». Complemento opcional: «Prioriza phrasal verbs».
- **Sacar receta:** «Organiza la receta explicada en el tramo seleccionado en ingredientes y pasos. Conserva cantidades, tiempos y temperaturas cuando se mencionen; si faltan, indica “No se especifica”. Añade referencias temporales y no completes datos con conocimiento externo». Puede enviarse sin complemento.

Son ejemplos de contenido personal, no una biblioteca pública ni prompts creados automáticamente para todas las cuentas. La elección del idioma de subtítulos sigue pendiente; no se promete vocabulario inglés si la fuente disponible no lo contiene.

## Aceptación

Guardar desde un mensaje enviado y desde un borrador sin modificar sus textos originales, pedir título y encontrarlo al buscar por él. Guardar un prompt, recuperarlo en otra sesión y utilizarlo en dos chats con rangos distintos. Enviar con y sin complemento, deseleccionar para preguntar libremente y comprobar que seleccionar no genera. Verificar aislamiento entre cuentas, fallo de carga/guardado, instrucciones incluidas en el límite y conservación de turnos tras editar o eliminar el prompt. Sin fuente válida, con cuota agotada o durante una generación, la selección no evita los bloqueos.
