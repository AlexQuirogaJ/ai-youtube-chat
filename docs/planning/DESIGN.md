# Diseño compartido

**Estado:** modo oscuro exclusivo acordado; resto de dirección visual propuesto. No hay interfaz implementada ni mockups aprobados.

## Dirección

Usar **modo oscuro únicamente** en escritorio y móvil, en todas las pantallas, componentes y estados. No ofrecer tema claro, selector de tema ni adaptación al tema del sistema.

Priorizar lectura y comprensión: fondo grafito, superficies oscuras diferenciadas, texto principal claro, una acción principal clara y espacio suficiente entre mensajes. La respuesta y su evidencia deben poder distinguirse a simple vista. Paleta exacta, tipografía, iconos y valores de espaciado quedan abiertos hasta la exploración visual.

## Componentes compartidos

| Componente | Criterio propuesto |
| --- | --- |
| Campo y botón de acción | Etiqueta visible, foco reconocible y explicación cuando se deshabilita |
| Mensaje | Diferenciar pregunta, respuesta y error con texto y estructura, además del color |
| Referencia temporal | Mostrar tiempo y extracto; apariencia reconocible de enlace |
| Estado de preparación | Texto explícito de progreso o fallo, sin inventar porcentajes |
| Selector de rango | Dos extremos con foco independiente, tiempos visibles y edición numérica accesible; situado bajo el vídeo |
| Historial de cuenta | Sidebar izquierdo ocultable con reapertura visible, títulos de vídeo, menú por fila, tags y filtros; estados de carga, vacío y sin coincidencias; acceso compacto en móvil |
| Guardar como prompt | Acción en mensajes propios y borrador; diálogo con título obligatorio e instrucciones editables, sin perder el texto original |
| Selector de prompt personal | Acceso junto al campo de pregunta, nombre seleccionado y vista previa de instrucciones; complemento opcional claramente etiquetado y opción para quitar selección |
| Consumo | Mostrar límite, uso disponible y reinicio; explicar bloqueos sin ocultar vídeo o historial |
| Aviso recuperable | Explicar qué ocurrió y ofrecer una acción aplicable |

## Adaptación y accesibilidad

En escritorio, permitir consultar el vídeo y la conversación en paralelo; en móvil, apilar el contenido sin bloquear el acceso al campo de pregunta. El orden y las acciones concretas pertenecen a la [página](pages/video-chat.md).

Usar jerarquía de títulos, etiquetas de formulario y navegación por teclado. El selector admite teclado y edición de inicio/fin sin arrastrar; sus controles no se confunden con los del reproductor. Mantener contraste legible y estados que no dependan solo del color. Anunciar cambios de carga y error sin desplazar el foco inesperadamente. Las respuestas extensas y los enlaces deben ajustarse al ancho disponible.

## Próxima decisión

Validar una composición con contenido realista, incluyendo respuesta extensa, referencia y error. Preparar la exploración mediante el [flujo de prompts](prompts/README.md); cualquier selección futura deberá actualizar este documento.
