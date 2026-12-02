# Pantalla de vídeo y chat

**Estado:** primera interfaz React implementada en [`apps/web`](../../../apps/web/README.md), ruta `/`, basada en los diseños de Stitch para [escritorio](../../stitch/desktop.html) y [móvil](../../stitch/mobile.html). Interacciones conectadas a FastAPI, con sesión de Google y respuestas mediante OpenRouter. Queda pendiente la validación con una cuenta real y en el entorno desplegado.

## Distribución

1. Cabecera con nombre, «Continuar con Google» o perfil/cierre de sesión, y acceso al historial propio.
2. Campo de URL y acción «Cargar vídeo» para iniciar una conversación.
3. Reproductor YouTube integrado, identidad del vídeo y, justo debajo, barra de rango con inicio/fin y «Todo el vídeo».
4. Conversación con mensajes, citas y rango aplicado a cada respuesta; campo de pregunta, acceso a «Mis prompts», prompt seleccionado con vista previa y complemento opcional, y «Enviar».
5. Estado de la fuente, errores y uso diario restante con reinicio cuando estén disponibles.

En escritorio, historial izquierdo ocultable con títulos de vídeo, tags y filtros, y vídeo/chat en paralelo si hay espacio. Un botón visible permite reabrirlo sin perder el chat. Cada fila tiene un menú desplegable para tags, transcripción y eliminación según [gestión del historial](../features/history-management.md). Incluir «Limpiar historial» en el chat abierto para borrar sus mensajes conservando vídeo, tags y rango. En móvil, historial desplegable y vídeo, selector y chat apilados. Mantener el selector unido visualmente al vídeo, separado de sus controles de reproducción. Aplicar [DESIGN](../DESIGN.md): modo oscuro exclusivo, también en paneles, menús, diálogos y estados; sin selector de tema.

## Acciones

| Acción | Efecto |
| --- | --- |
| Entrar con Google | Autenticar y cargar chats propios según [cuenta e historial](../features/account-history.md) |
| Cargar vídeo nuevo | Crear contexto separado y preparar subtítulos con [yt-dlp](../features/transcript-ingestion.md) |
| Ajustar la barra | Mostrar inicio, fin y duración del [rango](../features/context-range.md), aplicado a siguientes preguntas |
| Seleccionar prompt | Elegir instrucciones personales sin generar; revisar, añadir complemento opcional o quitar la selección según [prompts guardados](../features/saved-prompts.md) |
| Gestionar prompts | Acceso permanente junto al campo; buscar por título, crear, editar y eliminar; «Guardar como prompt» en mensajes propios y borrador pide un título antes de guardar |
| Gestionar historial | Ocultar/abrir sidebar, asignar tags y filtrar; menú por chat para obtener transcripción o eliminar esa conversación |
| Limpiar historial | Confirmar y borrar solo los mensajes del chat abierto, conservando vídeo, tags y rango; sin afectar otros chats ni reiniciar cuota |
| Ajustar las fuentes de la respuesta | «Búsqueda web» y «Filtro inteligente» aparecen junto al campo de pregunta en escritorio cuando el chat supera los 530 px de ancho. En móvil y en chats más estrechos, «Opciones de fuentes» abre un panel flotante hacia arriba con ambos interruptores. El filtro empieza desactivado y, al activarlo, aplica [recuperación de subtítulos](../features/transcript-rag.md) incluso si el rango cabe completo |
| Enviar | Mostrar pregunta y rango efectivo; pedir respuesta con [guardrails](../features/usage-guardrails.md) |
| Abrir cita | Saltar a su tiempo en el reproductor; ofrecer enlace a YouTube |
| Abrir chat guardado | Restaurar vídeo, mensajes y rango de esa conversación |
| Cerrar sesión | Limpiar contenido de la cuenta en la interfaz; conservarlo en su cuenta |
| Eliminar cuenta | Desde el perfil, pedir confirmación y volver a la pantalla de acceso tras el borrado. [Datos que se eliminan](../features/account-history.md#eliminar-la-cuenta) |

La integración propuesta usa la [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference) para reproducir y saltar a referencias. El selector no sigue automáticamente el cabezal de reproducción. Mientras se genera, se propone bloquear cambios de rango y envíos adicionales; cambiar de chat permite consultar otro historial, sin trasladar allí el resultado pendiente.

## Estados

| Estado | Qué se muestra y permite |
| --- | --- |
| Sin sesión o sesión caducada | Login; pedir reautenticación antes de llamadas protegidas, sin borrar chats guardados |
| Filtros sin resultados / transcripción | Distinguir ausencia de coincidencias; mostrar carga, texto temporizado o fallo de transcripción sin cambiar el rango |
| Historial cargando, vacío o fallido | Estado independiente del reproductor, nuevo chat o reintento aplicable |
| Prompts cargando, vacíos o fallidos | Estado independiente; crear el primero o reintentar, conservando la pregunta libre |
| Prompt seleccionado / error al guardar | Vista previa y complemento opcional; enviar sin complemento si es válido; conservar borrador ante error |
| Sin vídeo / URL inválida | Instrucción o error junto al campo; no enviar preguntas |
| Preparando / fuente no disponible | Motivo conocido, reintento limitado o cambio de vídeo; no generar sin fuente |
| Vídeo no reproducible | Aviso y enlace a YouTube; el fallo de embed no implica por sí mismo fallo de subtítulos |
| Listo / rango vacío o inválido | Selector y pregunta disponibles solo con contexto válido; explicar bordes sin segmentos |
| Respondiendo / respuesta lista | Espera y rango efectivo, o respuesta con citas; rangos anteriores identificables |
| Contexto demasiado grande | Conservar la pregunta y pedir reducir el rango o iniciar un contexto nuevo. Si el filtro inteligente está desactivado, ofrecer activarlo para el próximo envío |
| Cuota diaria agotada | Motivo y próximo reinicio; permitir ver vídeo e historial |
| Error de respuesta o guardado | Mostrar estado real, conservar pregunta y evitar reenvío automático de una generación ya iniciada |

La recarga y el retorno a la cuenta restauran chats persistidos según [historial](../features/account-history.md). Ante una petición pendiente, consultar su estado en lugar de lanzar otra.

## Aceptación

Recorrer login, vídeo nuevo, selección completa y parcial, pregunta libre, prompt guardado con y sin complemento, cita y restauración de chat. Comprobar gestión y recuperación de prompts personales entre sesiones sin modificar turnos anteriores. Verificar teclado y edición temporal alternativa a arrastrar, estados de error, cuota y tamaño; no perder la identidad de la fuente ni el alcance de cada respuesta al cambiar de chat o rango.

Referencias: [APP_SPEC](../APP_SPEC.md) y [ROADMAP](../ROADMAP.md). El alcance implementado y sus límites están en el [README del frontend](../../../apps/web/README.md).
