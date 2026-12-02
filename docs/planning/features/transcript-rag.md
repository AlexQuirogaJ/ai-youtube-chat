# Recuperación de subtítulos para el chat (RAG)

**Estado** — Implementado en FastAPI y React. El botón de RAG permite buscar los fragmentos más relevantes del rango elegido y recibir citas que saltan al subtítulo original. Queda medir el rendimiento y la calidad con Gemini y OpenRouter en el entorno desplegado.

## Resumen de cambios

- **Consulta del filtro inteligente.** Antes de buscar, OpenRouter usa el modelo configurado para reformular la pregunta y las instrucciones guardadas en el idioma de la pista. El título del vídeo queda fuera de esa entrada. Si la llamada falla o supera cinco segundos, se busca con la entrada original. El turno guarda la consulta utilizada y los IDs de los subtítulos seleccionados. Debajo de la pregunta, el chat muestra esa consulta y un desplegable con el texto y los tiempos de la evidencia enviada al modelo. [Generación](../../../apps/api/app/generation.py) · [Panel de chat](../../../apps/web/src/components/ChatPanel.jsx)
- **Relevancia y presupuesto.** LanceDB combina los rankings con RRF ponderado al 60 % para la similitud vectorial y al 40 % para BM25. `RAG_MAX_RESULTS` limita los fragmentos recuperados. Si los subtítulos desbordan el presupuesto de entrada, se prueban por orden de recuperación y se saltan los que no caben. La evidencia admitida llega al modelo en orden cronológico. [Recuperación](../../../apps/api/app/rag.py) · [Ajuste del contexto](../../../apps/api/app/routes/turns.py)
- **Tiempo de recuperación.** `RAG_TIMEOUT` tiene un valor predeterminado de 45 segundos. Si una petición de embeddings agota su plazo, se reintenta una vez dentro de ese presupuesto. Si la recuperación vuelve a agotar el tiempo, el registro identifica si el fallo ocurrió en la indexación, el embedding de la consulta o la búsqueda híbrida. [Configuración de la API](../../../apps/api/README.md) · [Recuperación](../../../apps/api/app/rag.py)
- **Respuesta parcial.** Si los subtítulos solo respaldan parte de la respuesta, el chat muestra un aviso al principio y responde con la evidencia disponible. El modelo identifica las inferencias y el contexto general que aporta. En una lista de libros por continente, puede agrupar las menciones por su origen y distinguir una recomendación explícita de una mención o preferencia literaria. [Chat fundamentado](grounded-chat.md)
- **Citas en seguimientos.** Los IDs son estables dentro de cada versión de la transcripción. Cada pregunta puede recuperar un subconjunto distinto. El modelo recibe el texto de las respuestas anteriores sin sus marcadores de cita, que siguen visibles en el historial del chat. La validación exige que cada ID citado esté en la evidencia del turno actual. Si falla, el reintento comunica el motivo del rechazo al modelo. [Flujo de turnos](../../../apps/api/app/routes/turns.py) · [Validación de citas](../../../apps/api/app/generation.py)

## Flujo de una pregunta

1. Enviar `use_rag` con la pregunta para reflejar el estado del [botón de RAG](../pages/video-chat.md#acciones). FastAPI valida la cuenta, el chat y la versión de contexto del turno, y carga los subtítulos permitidos por el [rango seleccionado](context-range.md).
2. Calcular el presupuesto de evidencia contando también instrucciones, pregunta e historial compatible. Con el botón desactivado, usar el flujo directo con todos los subtítulos elegibles y aplicar el error `context_too_large` si la entrada supera el límite. Si el rango está vacío, aplicar el comportamiento vigente. [Guardrails](usage-guardrails.md)
3. Con el botón activado, buscar en LanceDB siempre que haya subtítulos elegibles, aunque el rango completo quepa. Aplicar el filtro de versión y rango antes del top-k de cada búsqueda. Combinar búsqueda vectorial y BM25 mediante RRF (fusión por posición en ambos rankings). [API de LanceDB](https://lancedb.github.io/lancedb/python/python/)
4. Resolver los resultados a subtítulos originales, eliminar duplicados del solapamiento y escoger evidencia dentro del presupuesto. Ordenar cronológicamente los subtítulos seleccionados al construir el contexto. Mantener las reglas de cuota y validar que cada cita corresponda a un subtítulo enviado al modelo. Si la evidencia es insuficiente, comunicarlo. [Chat fundamentado](grounded-chat.md)

## Fragmentos y rango

- Agrupar subtítulos consecutivos por versión de la transcripción en ventanas de **15 segundos de duración objetivo** por defecto (`RAG_CHUNK_SECONDS`), con un solapamiento de hasta 5 segundos. Priorizar un fin de frase en un límite de subtítulo a 3 segundos o menos del objetivo. En los demás casos, usar el límite de subtítulo más cercano. Mantener completos los subtítulos y conservar sus IDs y tiempos originales.
- Guardar una fila por fragmento con `chunk_id` propio, `video_id`, `source_version`, `start_ms`, `end_ms`, `subtitle_ids`, `text` y `vector`. El ID del fragmento identifica el resultado de búsqueda. Los IDs de subtítulo enlazan con el texto y los tiempos de la fuente que FastAPI usa para construir el contexto y validar las citas.
- En la búsqueda de fragmentos completos, aplicar `start_ms >= inicio AND end_ms <= fin`. Añadir como candidatos de borde los subtítulos elegibles que queden sin cubrir. Si ningún fragmento completo cabe en el rango, construir un índice temporal con solo los subtítulos elegibles y ejecutar la misma búsqueda híbrida. [Rango de contexto](context-range.md)

## Motor, embeddings y caché

Usar LanceDB embebido con `memory://` dentro de FastAPI, sin servicio adicional ni persistencia de vectores en PostgreSQL para esta primera versión. Crear un índice de texto para BM25 y usar kNN exacto por coseno para los vectores. HNSW e IVF son opciones de búsqueda aproximada (ANN). Si una futura búsqueda multivídeo supera el presupuesto de latencia, evaluar HNSW si el índice cabe en memoria e IVF si el volumen o la memoria justifican su entrenamiento y ajuste. [API de LanceDB](https://lancedb.github.io/lancedb/python/python/) · [Guía de índices de Faiss](https://github.com/facebookresearch/faiss/wiki/Guidelines-to-choose-an-index)

Llamar directamente a la API de Gemini con `httpx`. El `.env` del backend usa `GEMINI_API_KEY` para el secreto y `GEMINI_EMBEDDING_MODEL` para elegir el modelo, con `gemini-embedding-001` por defecto. OpenRouter sigue generando las respuestas con su propia clave y modelo. [Configuración de la API](../../../apps/api/README.md) · [Documentación de Gemini](https://ai.google.dev/gemini-api/docs/embeddings)

Usar el modelo configurado tanto para los fragmentos como para las preguntas. Con `gemini-embedding-001`, enviar `RETRIEVAL_DOCUMENT` para los fragmentos y `RETRIEVAL_QUERY` para la pregunta. Usar la misma dimensionalidad en ambos casos y evaluar 768 dimensiones como punto de partida. Si se cambia de modelo, generar los vectores de nuevo y usar los parámetros compatibles con el modelo elegido. [Documentación de embeddings](https://ai.google.dev/gemini-api/docs/embeddings)

Construir la tabla del vídeo completo al enviar la primera pregunta con RAG activado. Agrupar hasta 32 fragmentos por petición síncrona `batchEmbedContents` y generar el vector de la pregunta en una petición individual. La fusión usa RRF con un 60 % de peso para la búsqueda vectorial y un 40 % para BM25 y recupera hasta 20 fragmentos por defecto (`RAG_MAX_RESULTS`). Usar una caché LRU con un límite inicial configurable de **1 GB (1.000.000.000 bytes) por proceso de FastAPI**. Para aplicar el límite, estimar el tamaño de cada tabla incluyendo vectores, texto, metadatos e índice BM25 y expulsar las tablas menos utilizadas recientemente. Medir aparte la memoria total del proceso, incluidos los picos durante la indexación. [API de embeddings de Gemini](https://ai.google.dev/api/embeddings)

La clave de caché incluye la versión de la fuente, el modelo, la dimensionalidad y la configuración de troceado. Cambiar el selector reutiliza la tabla. Las peticiones y cuentas que atiende un mismo proceso comparten su caché. Cada proceso tiene su propio límite y pierde su caché al reiniciarse. Medir el coste de reconstrucción tras una expulsión o reinicio antes de decidir si conviene persistir los vectores. Si falla la recuperación, conservar la pregunta y permitir reintentar en el modo elegido.

### Alternativas evaluadas

| Opción | Consideración |
| --- | --- |
| NumPy + `bm25s` | Permiten coseno exacto y BM25 en memoria. La aplicación tendría que implementar los filtros, la asociación con los metadatos y la fusión de rankings. [NumPy](https://numpy.org/doc/stable/reference/generated/numpy.matmul.html) · [BM25S](https://github.com/xhluca/bm25s) |
| Milvus Lite 3.x | Ofrece BM25 nativo, búsqueda vectorial e híbrida y filtros. El modo local documentado usa un directorio en disco. Tiene sentido si el proyecto prevé migrar a Milvus Standalone para compartir un índice. [Milvus Lite](https://milvus.io/docs/milvus_lite.md) · [BM25 en Milvus Lite](https://github.com/milvus-io/milvus-lite#full-text-and-hybrid-search) |
| Chroma local | Su cliente en memoria admite búsqueda vectorial filtrada e IDs propios. `where_document` filtra por contenido. Para obtener un ranking BM25 y fusionarlo en el modo embebido, habría que añadir esa lógica en la aplicación. [API de Chroma](https://github.com/chroma-core/chroma/blob/main/chromadb/api/models/Collection.py) |

## Estimación de coste y memoria

La transcripción de referencia dura unas 2 h 14 min y contiene 2.191 subtítulos y unas 18.900 palabras. La estimación inicial de **25.000–35.000 tokens** incluía el solapamiento de las ventanas anteriores. Queda medir el total con los fragmentos de 15 segundos. Son cifras orientativas en USD con las tarifas consultadas el 30 de noviembre de 2026.

| Modelo | USD por millón de tokens | USD por transcripción de referencia |
| --- | ---: | ---: |
| Google `gemini-embedding-001` | 0,15 | 0,0038–0,0053 |
| Google `gemini-embedding-001` con tarifa batch | 0,075 | 0,0019–0,0026 |
| OpenAI `text-embedding-3-small` | 0,02 | 0,0005–0,0007 |
| OpenAI `text-embedding-3-large` | 0,13 | 0,0033–0,0046 |

Los lotes síncronos del flujo interactivo se presupuestan con la tarifa estándar de Gemini. Con esa tarifa, 1.000 preguntas de 30 tokens cuestan unos **0,0045 USD** en embeddings. La tarifa batch corresponde a la API asíncrona y sirve como referencia para una posible indexación en segundo plano. La generación de respuestas se calcula aparte. Como referencia de memoria, 300 vectores `float32` de 768 dimensiones ocupan unos **0,92 MB** antes de contar texto, metadatos e índices. [Tarifas de Gemini](https://ai.google.dev/gemini-api/docs/pricing/) · [Batch API de Gemini](https://ai.google.dev/gemini-api/docs/batch-api) · [Tarifas de OpenAI](https://developers.openai.com/api/docs/pricing)

## Aceptación

- Probar un rango que cabe y otro que supera el presupuesto con el botón en ambos estados. Activado, ambos pasan por LanceDB y la evidencia recuperada se ajusta al presupuesto. Desactivado, el rango que cabe usa el flujo directo y el que excede el límite devuelve `context_too_large`.
- Una pregunta sobre contenido exclusivo de otro tramo queda sin evidencia atribuible al vídeo. Probar cortes dentro de un subtítulo, fragmentos que cruzan un borde y cambios de rango o de versión de la transcripción.
- Comprobar los cortes cerca de los 15 segundos con subtítulos que tienen puntuación y con subtítulos que carecen de ella. En ambos casos, el corte respeta los límites de los subtítulos originales.
- Los fragmentos solapados producen un contexto sin subtítulos duplicados. Las citas apuntan al timestamp original y pertenecen a los subtítulos enviados al modelo.
- Comparar kNN exacto, BM25 e híbrida con consultas sobre nombres y siglas, paráfrasis y preguntas sin respuesta. Medir si el subtítulo correcto aparece entre los primeros resultados y, por separado, el error temporal de la cita mostrada.
- Medir latencia en frío y en caliente, tiempo de generación de embeddings y memoria por proceso. Verificar reutilización al mover el selector, expulsión LRU cuando se alcanza el límite, reconstrucción tras un reinicio y comportamiento ante fallos del proveedor. Usar estas mediciones para revisar el límite inicial de 1 GB y ajustar top-k, tolerancia del corte alrededor de los 15 segundos, solapamiento y objetivos de latencia.
