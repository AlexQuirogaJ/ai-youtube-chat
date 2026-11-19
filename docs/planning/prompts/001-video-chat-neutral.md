# Prompt de diseño UI · YT Chat

Diseña la interfaz de «YT Chat», nombre provisional de una aplicación web para ver un vídeo de YouTube y hacer preguntas respondidas exclusivamente a partir de sus subtítulos, dentro de un tramo elegido por el usuario.

## Contexto completo y modo de trabajo

Este prompt contiene toda la información necesaria. Trabaja directamente con estas instrucciones, sin requerir documentos externos, acceso a un repositorio, referencias visuales ni conversaciones previas. Produce la interfaz con las capacidades de tu herramienta. Resuelve los detalles visuales no fijados manteniendo los requisitos funcionales; no detengas la propuesta para pedir paleta, tipografía o datos adicionales. Usa los ejemplos ficticios incluidos para que el resultado pueda revisarse sin servicios reales.

## Objetivo y alcance

La tarea principal es cargar un vídeo, seleccionar todo el vídeo o un intervalo, preguntar y comprobar la respuesta mediante citas temporales. El usuario entra con Google, recupera sus conversaciones al volver y puede guardar instrucciones personales para reutilizarlas en distintos vídeos, con una indicación breve opcional o sin escribir nada más. Diseña una pantalla de trabajo centrada en leer, ver y preguntar. **Todo el texto de la interfaz debe estar en español. La aplicación debe usar exclusivamente modo oscuro, tanto en escritorio como en móvil, en todas las pantallas y estados. No incluyas tema claro, selector de tema ni adaptación al tema del sistema.**

Los requisitos funcionales siguientes están definidos. El estilo visual es una propuesta por explorar; no existe un diseño aprobado. Prioriza la pantalla de trabajo con un chat activo y contenido realista. No conviertas la propuesta en una landing comercial.

## Composición de escritorio

Usa como referencia un viewport de 1440 × 1024 px. Organiza la aplicación en cabecera compacta, historial lateral izquierdo ocultable y área principal con vídeo y chat en paralelo. Como punto de partida, reserva unos 240 px al historial y reparte el espacio restante de manera equilibrada entre vídeo y conversación. Ajusta estas medidas si mejora la legibilidad.

1. **Cabecera:** nombre de la aplicación, estado de cuenta y menú de perfil con «Cerrar sesión». En el estado sin sesión, muestra «Continuar con Google» y una explicación breve del propósito de la aplicación.
2. **Historial:** sidebar izquierdo con «Nuevo chat», botón para ocultarlo y lista de conversaciones identificadas por título del vídeo y fecha, con selección activa clara. Incluye tags, filtros y menú desplegable por fila. Al ocultarlo, amplía el espacio de trabajo y conserva un botón siempre accesible para reabrirlo sin perder conversación, borrador ni rango. Incluye estados independientes de carga, historial vacío, filtros sin coincidencias y error con reintento. El acceso a «Mis prompts» junto al campo de pregunta permanece disponible con el sidebar cerrado.
3. **Entrada de vídeo:** campo con etiqueta visible «URL de YouTube», ejemplo de formato y botón «Cargar vídeo». Cada vídeo nuevo abre una conversación separada. Distingue esta acción del envío de una pregunta mediante posición y contexto.
4. **Panel de vídeo:** reproductor integrado en proporción 16:9, título, canal y duración. Muestra la preparación o disponibilidad de subtítulos con texto comprensible.
5. **Justo debajo del reproductor:** bloque «Tramo para las próximas preguntas» con barra de dos extremos, campos editables «Inicio» y «Fin», duración seleccionada y acción «Todo el vídeo». Mantén este bloque unido visualmente al vídeo y separado de sus controles de reproducción.
6. **Panel de conversación:** encabezado, rango actual visible, mensajes y campo de pregunta con botón «Enviar». Junto al campo, incluye «Mis prompts», selección personal con vista previa y complemento opcional según el apartado de prompts guardados. Conserva el acceso al campo al recorrer una conversación larga y permite respuestas que ocupen varios párrafos. Usa desplazamiento predecible y evita barras horizontales.
7. **Indicador discreto de consumo:** peticiones disponibles, límite y próximo reinicio cuando esos datos estén disponibles. Usa información de demostración identificada como tal; no fijes una cuota de producto ni prometas uso ilimitado. El consumo no debe competir visualmente con la respuesta.

## Jerarquía y estilo propuestos

Busca una herramienta de lectura tranquila en **modo oscuro únicamente**: fondo grafito, superficies gris oscuro con niveles distinguibles, texto principal blanco suave, texto secundario gris claro y acento azul luminoso para acciones, enlaces y selección. Como punto de partida visual, usa fondo `#111318`, superficies `#1B1F27`, superficies elevadas `#252B36`, texto principal `#F2F4F8`, texto secundario `#B8C0CC` y acento `#8AB4FF`. Estos valores son una propuesta ajustable; el tema oscuro es un requisito fijo. Reserva los colores de aviso para sus estados correspondientes y comprueba contraste de texto, enlaces, foco, bordes y controles deshabilitados. Aplica superficies oscuras también a campos, menús, diálogos, historial, selector de prompts, estados vacíos y errores.

Usa una sans serif legible, cuerpo de texto cercano a 16 px, interlineado holgado, títulos contenidos, bordes sutiles y radios moderados. Espaciado coherente, por ejemplo sobre una base de 8 px. Evita exceso de tarjetas, sombras intensas y decoración que reste espacio al vídeo o a las respuestas. Los iconos deben ser sencillos y acompañar etiquetas cuando su significado no sea evidente.

Diferencia pregunta, respuesta, evidencia y error mediante estructura, etiquetas y espaciado, además del color. Las citas deben parecer enlaces accionables. Una respuesta extensa debe seguir siendo fácil de leer.

## Contenido de demostración

**Todos estos datos son ficticios para el diseño**; no representan un vídeo o una transcripción verificados. Mantén coherencia entre duración, intervalos y citas.

### Caso principal · Resumir recomendaciones de ciencia ficción

Una persona está viendo un canal de booktube que recomienda libros de varios géneros. Selecciona únicamente el tramo dedicado a ciencia ficción y pide un resumen para recordar los títulos y por qué se recomiendan. Usa este caso para la pantalla principal de escritorio y móvil.

- **Vídeo:** «Mis recomendaciones de lectura: fantasía, ciencia ficción y clásicos».
- **Canal:** «Entre páginas». **Duración:** 24:36.
- **Historial de ejemplo:** «Recomendaciones de ciencia ficción», «Ediciones de La Odisea» y «Lecturas para el otoño».
- **Estado de fuente:** «Subtítulos preparados».
- **Rango actual:** 05:00–12:30, duración 07:30. Corresponde al bloque de ciencia ficción.
- **Imagen del vídeo:** composición de booktube con una persona y libros; no uses portadas como fuente de información para responder.

#### Pregunta y respuesta de muestra

**Pregunta:** «Hazme un resumen de los libros de ciencia ficción que recomienda en este tramo y por qué los recomienda».

**Respuesta:**

> En el tramo seleccionado recomienda tres libros:
>
> - **La ciudad de las dos lunas:** lo destaca por su ambientación y por cómo presenta una sociedad que vive en dos mundos.
> - **El archivo de las estrellas:** lo recomienda por el misterio que conecta los viajes espaciales y los recuerdos de sus protagonistas.
> - **Después del último sol:** lo propone para quienes buscan una historia breve y centrada en los personajes.
>
> En conjunto, las recomendaciones del canal combinan exploración de mundos, misterio y una lectura más íntima. Este resumen recoge únicamente el bloque de ciencia ficción seleccionado.

Los títulos y sus descripciones son inventados para esta demostración. En el producto real, solo deben aparecer libros y razones presentes en los subtítulos permitidos. No añadas recomendaciones propias, valoraciones, autores ni datos editoriales ausentes de la fuente.

#### Evidencia y campo de pregunta

Debajo, muestra **«Respondido con el tramo 05:00–12:30»** y referencias temporales con extracto:

- **06:18** — «La ciudad de las dos lunas me gustó por su ambientación y esa sociedad entre dos mundos».
- **09:42** — «En El archivo de las estrellas, el misterio une los viajes espaciales con los recuerdos».
- **11:08** — «Después del último sol es breve y se centra mucho en sus personajes».

**Campo de pregunta:** etiqueta «Tu pregunta» y placeholder «Pregunta sobre el tramo seleccionado…».

### Caso secundario · Comparar ediciones de La Odisea

Una persona está viendo un vídeo que compara ediciones de *La Odisea* y quiere entender cuál se presenta como más fiel al original. Usa este caso como otra conversación del historial y, en un prototipo, permite abrirla restaurando su vídeo, mensajes y rango. Mantén los dos vídeos en conversaciones separadas.

- **Vídeo:** «La Odisea: qué edición elegir y en qué se diferencian».
- **Canal:** «Entre páginas». **Duración:** 18:40.
- **Rango guardado:** todo el vídeo, 00:00–18:40.
- **Pregunta:** «¿Cuál es la edición más fiel al original y por qué?».

**Respuesta de muestra cuando el vídeo sí aporta esa comparación:**

> Según la comparación del vídeo, la **Edición Aurora** es la que el presentador considera más fiel al texto original: señala que mantiene la estructura del poema y explica sus decisiones de traducción en notas. La **Edición Brisa** se presenta como una adaptación que prioriza una lectura más sencilla.
>
> Esa valoración pertenece al vídeo; aquí no se ha comprobado mediante una comparación independiente con el original.

**Etiqueta del turno:** «Respondido con el tramo 00:00–18:40».

**Citas de muestra:**

- **07:15** — «De estas dos, considero Aurora más fiel: conserva la estructura del poema y justifica la traducción en notas».
- **10:32** — «Brisa es una adaptación pensada para facilitar la lectura».

«Edición Aurora» y «Edición Brisa» son nombres ficticios para el diseño; no constituyen recomendaciones de ediciones reales.

**Variante cuando falta evidencia:** si el vídeo solo menciona las ediciones y no compara su fidelidad, muestra: «No encuentro en los subtítulos una comparación suficiente para determinar cuál es más fiel al original». No conviertas una preferencia del presentador, una portada o la popularidad de una edición en una conclusión sobre fidelidad.

### Qué deben comunicar ambos casos

La aplicación permite **resumir y comparar lo que explica el vídeo**, con evidencia localizable y alcance temporal visible. Conserva la interfaz general para cualquier vídeo de YouTube; estos ejemplos literarios aportan contenido realista y no requieren convertir la aplicación en un catálogo de libros.

## Prompts personales guardados

### Acceso y uso en la conversación

Incluye **«Mis prompts» junto al campo de pregunta**, accesible también en móvil. Abre un selector compacto con nombres y descripción breve de las instrucciones guardadas por esa cuenta. Mantén la conversación visible cuando el espacio lo permita. Los prompts se pueden reutilizar entre vídeos y no están ligados a un rango concreto.

Al seleccionar uno, muestra su nombre, una vista previa desplegable de las instrucciones y **«Quitar selección»**. La selección no envía nada automáticamente. El campo pasa a tener la etiqueta **«Indicación adicional (opcional)»** y el placeholder «Añade un detalle o envía directamente…». Con instrucciones seleccionadas, permite «Enviar» aunque ese campo esté vacío, siempre que haya fuente, rango, sesión y cuota válidos y no exista una generación activa. Al quitar la selección, vuelve al modo de pregunta libre sin perder el borrador adicional.

Antes de enviar, debe poder revisarse qué instrucciones se usarán. En el mensaje enviado, identifica el nombre del prompt, permite consultar la copia de sus instrucciones y muestra el complemento si existe, junto con el rango efectivo. Elegir otro prompt no cambia el vídeo ni el rango.

### Crear, guardar y buscar

Desde el selector ofrece **«Crear prompt»** y **«Gestionar mis prompts»**, con búsqueda por título. Muestra el título como identificador principal de cada resultado y una vista previa de las instrucciones. Distingue no tener prompts guardados de no encontrar coincidencias.

Permite guardar instrucciones de tres formas:

1. Desde **«Crear prompt»**, escribiéndolas directamente.
2. Desde **«Guardar como prompt» en un mensaje propio ya enviado**, copiando el texto de ese mensaje.
3. Desde **«Guardar como prompt» junto al borrador**, mientras la persona escribe y antes de enviar.

En los tres casos abre un diálogo con **«Título» obligatorio**, «Instrucciones» editables y acciones «Guardar» y «Cancelar». Para un mensaje o borrador, precarga las instrucciones con su texto. El título será el que se muestre y se busque en «Mis prompts»; no exijas escribir las instrucciones de nuevo. Impide guardar títulos o instrucciones vacíos. Guardar no envía una pregunta ni borra o modifica el mensaje o borrador original. Cancelar o un fallo de guardado conserva el texto.

Permite editar y eliminar prompts propios. Los prompts son privados por cuenta y se recuperan al volver a entrar. No muestres los de otra cuenta. Conserva una copia de las instrucciones usadas en cada turno: editar o eliminar un prompt no cambia respuestas ni mensajes anteriores. Durante una generación, el contenido enviado no se modifica.

Diseña estados de carga, lista vacía con «Crea tu primer prompt», búsqueda sin resultados, error con reintento y fallo de guardado que conserve el borrador. Un error al cargar prompts debe permitir seguir con una pregunta libre si las condiciones de envío lo permiten.

### Ejemplos de prompts del usuario

Estos ejemplos representan prompts que la persona ha creado; no son una biblioteca pública ni una selección obligatoria para todas las cuentas.

**Nombre: «Vocabulario de inglés».**

> Extrae vocabulario y expresiones en inglés presentes en los subtítulos del tramo seleccionado. Para cada elemento, muestra traducción al español, un ejemplo tomado del vídeo y una referencia temporal. No inventes ejemplos ni completes palabras que la fuente no permita identificar.

**Indicación adicional de ejemplo:** «Prioriza phrasal verbs». También puede enviarse sin complemento. Si los subtítulos disponibles no contienen vocabulario inglés identificable, explica esa limitación; no inventes el texto inglés a partir de una traducción.

**Nombre: «Sacar receta».**

> Organiza la receta explicada en el tramo seleccionado en ingredientes y pasos. Conserva cantidades, tiempos y temperaturas cuando se mencionen; si faltan, indica «No se especifica». Añade referencias temporales y no completes datos con conocimiento externo.

**Ejemplo de uso:** seleccionar «Sacar receta» y pulsar «Enviar» con el complemento vacío. No debe exigirse una frase de relleno.

### Evidencia, límites y variantes

Un prompt guardado sigue usando exclusivamente los subtítulos del vídeo y rango actuales. No amplía la fuente ni evita los límites de contexto o cuota; sus instrucciones forman parte de la entrada. Guardar, editar o seleccionar no consume peticiones de generación; enviar sí sigue el flujo habitual de admisión.

En el estado principal de booktube conserva la pregunta y respuesta de muestra. Representa el selector y el estado de prompt seleccionado como variantes adicionales, sin reemplazar el contenido del caso principal. En un prototipo, permite demostrar selección, vista previa, complemento opcional, creación y uso entre conversaciones con datos simulados.

## Historial lateral, tags y acciones del vídeo

### Organización y filtros

En el sidebar izquierdo, muestra cada conversación con **el título de su vídeo**. Permite añadir y quitar varios tags, por ejemplo **«Literatura»**, «Ciencia ficción», «Inglés» y «Cocina». Sitúa la edición de tags en el menú del chat y permite seleccionar tags existentes o crear uno escribiendo su nombre. Los tags son privados de la cuenta y se asocian a esa conversación; no etiquetan globalmente el vídeo para otros usuarios.

Incluye filtros por tags en el sidebar y **«Quitar filtros»**. Como comportamiento propuesto, seleccionar varios tags muestra conversaciones que tengan al menos uno de ellos. Muestra los filtros activos y distingue «Todavía no tienes conversaciones» de «No hay chats con estos tags». Filtrar no borra chats ni cierra el chat activo aunque quede fuera de los resultados.

En el ejemplo de booktube, asigna «Literatura» y «Ciencia ficción» al chat principal, y «Literatura» al de *La Odisea*. Demuestra el filtro «Literatura» y una variante sin resultados.

### Menú desplegable por conversación

Cada fila incluye un botón **«Más opciones»** que abre acciones «Editar tags», **«Obtener transcripción»** y **«Eliminar chat»**. Debe poder usarse con teclado y tacto, sin depender de pasar el cursor.

«Obtener transcripción» abre una vista con subtítulos y marcas de tiempo, con acciones para copiar o descargar como texto. Propón TXT como formato inicial. Muestra por defecto la transcripción completa con la etiqueta **«Todo el vídeo»**, además de idioma y procedencia cuando estén disponibles. Consultarla no cambia el rango de las próximas preguntas ni amplía la evidencia de una respuesta. No la conviertas en un panel obligatorio permanente. Muestra carga, error o ausencia de subtítulos sin fabricar contenido. Esta consulta no genera respuestas ni consume cuota del modelo.

«Eliminar chat» pide confirmación identificando el título del vídeo. Afecta únicamente a esa conversación y sus mensajes, conserva los prompts personales y no elimina fuentes utilizadas por otros chats. Si es el chat abierto, vuelve al estado de nuevo chat tras borrarlo correctamente. Cancelar o un error no debe aparentar que se ha borrado. Propón deshabilitar esta acción mientras el chat tenga una generación pendiente, con explicación visible.

### Botón de limpieza

Incluye un botón **«Limpiar historial» en el chat abierto**, claramente distinguible de «Quitar filtros» y «Eliminar chat». Borra únicamente los mensajes de esa conversación y conserva el vídeo, los tags y el rango seleccionado. Pide confirmación: «¿Borrar los mensajes de este chat? Se conservarán el vídeo, los tags y el tramo seleccionado». Ofrece «Cancelar» y «Borrar mensajes». Tras completarse, muestra la conversación vacía lista para preguntar de nuevo; los turnos eliminados dejan de formar parte del contexto de siguientes preguntas. No borres otras conversaciones, prompts personales ni transcripciones y no restablezcas la cuota. Cancelar o un fallo conserva el historial. Propón bloquear la acción con explicación mientras haya una generación pendiente.

### Sidebar en móvil y estados

En móvil, usa un panel de historial superpuesto que pueda abrirse y cerrarse; devuelve el foco al botón de apertura al cerrarlo. El botón para «Mis prompts» continúa accesible desde el campo de pregunta. Demuestra sidebar abierto y cerrado, filtros activos, menú por fila abierto y vista de transcripción, manteniendo el modo oscuro en todos ellos.

## Reglas de interacción que el diseño debe preservar

### Cuenta e historial

El login es necesario para crear chats y generar respuestas. Restaurar una conversación recupera su vídeo, mensajes y último rango. Cerrar sesión limpia de la interfaz el contenido de esa cuenta y conserva sus chats guardados.

### Selección y alcance temporal

Un vídeo nuevo empieza con todo su intervalo seleccionado, desde 00:00 hasta el final. El ejemplo principal representa un ajuste posterior a 05:00–12:30. «Todo el vídeo» restablece la selección completa.

Mover el cabezal de reproducción no cambia el rango. El selector determina los subtítulos que pueden usarse en las siguientes preguntas; no recorta la reproducción. El inicio debe ser menor que el fin y ambos deben estar dentro de la duración.

Cada respuesta conserva la etiqueta de su rango original aunque se cambie la selección después. El historial anterior sigue visible, pero no permite usar evidencia de otro tramo para responder una pregunta nueva. Si ilustras ese caso, distingue claramente «Rango actual» y «Tramo de esta respuesta».

### Citas y evidencia

Una cita salta a su tiempo en el reproductor; ofrece también «Abrir en YouTube». Las referencias deben quedar dentro del rango de su respuesta y mostrar un extracto, además del tiempo. En el producto real provendrán de subtítulos verificados.

Si no hay evidencia suficiente, muestra «No encuentro esa información en los subtítulos del tramo seleccionado». No completes la respuesta con conocimiento externo. No sugieras analizar imágenes o audio cuando falten subtítulos.

### Generación y recuperación

Mientras se genera una respuesta, muestra progreso textual sin porcentajes inventados, conserva el rango efectivo y deshabilita nuevos envíos y cambios de rango con motivo visible. Se puede consultar otro chat; el resultado pendiente pertenece siempre a su conversación original.

En errores conserva la pregunta. No representes un reenvío automático cuando una operación pueda seguir pendiente. Distingue un fallo de respuesta de un fallo al guardar una respuesta ya generada.

## Estados a representar como variantes

Mantén la misma estructura y componentes. Presenta las variantes separadas del estado principal:

- Sin sesión; sesión caducada con reautenticación; historial cargando, vacío o fallido.
- Sin vídeo: orientación breve para pegar una URL; campo de pregunta deshabilitado con explicación.
- URL inválida: error junto al campo. Preparando subtítulos: progreso textual. Vídeo inaccesible, sin subtítulos o fallo temporal: motivo conocido y acción aplicable, como cambiar vídeo o reintentar cuando proceda.
- Reproductor no disponible: aviso y enlace a YouTube. No presupongas que los subtítulos también han fallado.
- Rango inválido o sin subtítulos utilizables: mensaje junto al selector y envío bloqueado. Si un corte excluye un subtítulo de borde, explica que se puede ampliar el tramo; no prometas precisión por palabra.
- Respondiendo, respuesta con citas y falta de evidencia.
- Contexto demasiado grande: «Reduce el tramo seleccionado o inicia un contexto nuevo para continuar», conservando la pregunta. No recortes contenido en silencio.
- Cuota diaria de cuenta o global agotada: explica el motivo y muestra el próximo reinicio disponible. Vídeo e historial siguen accesibles.
- Error de respuesta, operación pendiente o error de guardado: estado explícito, pregunta conservada y recuperación sin duplicar la generación.

## Adaptación móvil y accesibilidad

Diseña también a 390 × 844 px. Convierte el historial en un panel desplegable con apertura y cierre claros. Apila entrada de vídeo, reproductor, selector y conversación. Conserva la relación visual entre vídeo y selector. Mantén accesible el campo de pregunta y evita que elementos fijos oculten controles o mensajes; contempla el espacio del teclado virtual.

Usa etiquetas visibles, orden de lectura y tabulación lógico, foco perceptible y controles táctiles cómodos. El selector debe admitir teclado y edición de inicio/fin sin arrastrar. Permite que textos, enlaces y respuestas extensas se ajusten al ancho. No dependas solo del color para comunicar estados. En un prototipo, anuncia carga y errores sin mover el foco inesperadamente.

## Límites de alcance

No añadas pagos, planes, chat multivídeo, descarga de vídeo, análisis visual, transcripción de audio, búsqueda web ni panel de administración. No añadas una transcripción completa como panel obligatorio. Las tecnologías internas y la configuración de límites no necesitan aparecer en la interfaz de usuario.

## Entrega según tu capacidad

### Herramientas de diseño o prototipado

Si eres una herramienta de diseño o prototipado: entrega una propuesta editable con el estado principal en escritorio y móvil, componentes coherentes y variantes de los estados indicados. Si puedes prototipar interacciones, conecta selección de rango, apertura de cita, historial y envío mediante datos simulados; identifica la simulación. No necesitas servicios reales.

### Herramientas que generan código

Si eres una herramienta que produce código: aplica la misma entrega como prototipo React responsive con datos ficticios y estados demostrables. Evita dependencias de credenciales, backend o proveedor de IA para revisar la interfaz.

### Herramientas que generan imágenes

Si solo generas imágenes: genera primero una única imagen de alta fidelidad del estado principal de escritorio, frontal, con texto legible, sin dispositivos decorativos ni collage de estados. Usa el resto del brief para conservar coherencia funcional; la adaptación móvil y las variantes se pedirán como imágenes separadas. Una imagen no demuestra que las interacciones funcionen.

## Criterios de evaluación

Evalúa el resultado por la claridad de la tarea, legibilidad de una respuesta larga, visibilidad del rango activo, identificación del rango de cada respuesta, facilidad para abrir evidencia, reutilización de prompts con o sin complemento acceso móvil a la pregunta y al selector de prompts, reapertura del sidebar, búsqueda de prompts por título y claridad de filtros y acciones por chat. Explica brevemente cualquier decisión visual propuesta que deba validarse después.
