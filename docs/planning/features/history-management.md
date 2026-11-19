# Organización y gestión del historial

**Estado:** funcionalidades solicitadas, sin implementar. El sidebar se interpreta como el panel izquierdo del historial; detalles de interacción propuestos.

## Historial y navegación

Mostrar conversaciones por título del vídeo en un sidebar izquierdo ocultable y recuperable mediante un botón siempre accesible. Ocultarlo amplía el área de trabajo sin cerrar el chat ni perder su borrador, rango o filtros. En móvil se propone un panel superpuesto con cierre y devolución del foco al botón de apertura.

Cada fila tiene un menú desplegable de acciones, accesible también por teclado y tacto: «Editar tags», «Obtener transcripción» y «Eliminar chat». El acceso «Mis prompts» permanece fácilmente disponible junto al campo de pregunta aunque se oculte el sidebar.

## Tags y filtros

Permitir asignar y quitar varios tags propios a cada conversación, por ejemplo «Literatura», «Ciencia ficción», «Inglés» o «Cocina». Se propone crear un tag escribiendo su nombre y reutilizar los de la cuenta desde un selector. Asociarlos al chat del vídeo, no a un catálogo global: dos conversaciones del mismo vídeo pueden tener tags distintos.

En el sidebar mostrar tags seleccionables para filtrar y una acción «Quitar filtros». Propuesta inicial: varios tags muestran chats que tengan al menos uno de ellos. Filtrar no modifica ni elimina conversaciones y no cambia el chat abierto si queda fuera de la lista. Distinguir historial vacío de «No hay chats con estos tags». Persistir tags y asociaciones por cuenta, con autorización en backend.

## Obtener transcripción

Desde el menú del chat, permitir consultar los subtítulos disponibles con sus tiempos y copiarlos o descargarlos como texto. Se propone mostrar por defecto la transcripción completa, con etiqueta explícita «Todo el vídeo», aunque el chat tenga un rango parcial; esta consulta no cambia el rango ni añade evidencia a la generación. Identificar idioma y procedencia cuando se conozcan. Sin subtítulos, mostrar el motivo sin fabricar texto ni transcribir audio. La consulta no llama al modelo ni consume cuota de generación y verifica la propiedad del chat. Formato final de exportación pendiente; TXT es la propuesta inicial.

## Eliminación y limpieza

«Eliminar chat» elimina únicamente la conversación elegida y sus mensajes de la cuenta, previa confirmación que identifica el título del vídeo. Cancelar conserva el estado; un fallo no se muestra como borrado correcto. Si se elimina el chat abierto, volver al estado de nuevo chat. Los prompts personales se conservan. No eliminar una fuente compartida con otros chats; su retención se define aparte. Se propone impedir borrar un chat mientras tenga una generación pendiente.

Incluir un botón «Limpiar historial» que borra únicamente los mensajes del chat abierto, conservando la conversación, vídeo, tags y rango seleccionado. Pedir confirmación identificando el chat y explicando lo que se conserva. No borra otras conversaciones ni prompts personales, no restablece cuota y no modifica la transcripción. Tras confirmar y completar la operación, mostrar el chat sin mensajes y excluir los turnos borrados del contexto de siguientes preguntas. Cancelar o fallar conserva el historial visible; se propone bloquear la limpieza mientras exista una generación pendiente. No confundir esta acción con «Eliminar chat» ni «Quitar filtros».

## Aceptación

Ocultar y abrir el panel conservando borrador y selección. Añadir varios tags, recuperarlos en otra sesión, combinar filtros y distinguir lista vacía de lista filtrada sin resultados. Guardar prompts y abrirlos con el sidebar cerrado. Consultar la transcripción de un chat con rango parcial sin cambiarlo. Verificar eliminación cancelada, exitosa y fallida, chat activo, generación pendiente y aislamiento entre cuentas. Verificar limpieza de mensajes con conservación de vídeo, tags y rango, sin reutilizar los turnos borrados como contexto ni restablecer cuota.
