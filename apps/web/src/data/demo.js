export const sampleQuestion = 'Hazme un resumen de los libros de ciencia ficción que recomienda en este tramo y por qué los recomienda.';
export const evidence = [
  { time: 378, quote: 'La ciudad de las dos lunas me gustó por su ambientación y esa sociedad que vive entre dos mundos' },
  { time: 582, quote: 'En El archivo de las estrellas, el misterio une los viajes espaciales con los recuerdos' },
  { time: 668, quote: 'Después del último sol es breve y se centra mucho en sus personajes' },
];
export const initialChats = [
  { id: 'scifi', title: 'Mis recomendaciones de lectura: fantasía, ciencia ficción y clásicos', channel: 'Entre páginas', duration: 1476, start: 300, end: 750, tag: 'Literatura', messages: [{ id: 'example', text: sampleQuestion, start: 300, end: 750, time: '10:46', example: true }], demo: true },
  { id: 'odisea', title: 'La Odisea: qué edición elegir y en qué se diferencian', channel: 'Entre páginas', duration: 1120, start: 0, end: 1120, tag: 'Literatura', messages: [], demo: true },
  { id: 'autumn', title: 'Lecturas para el otoño: 10 libros para escoger con lluvia', channel: 'Entre páginas', duration: 1200, start: 135, end: 1200, tag: 'Otoño', messages: [], demo: true },
];
export const initialPrompts = [
  { id: 'vocabulary', title: 'Vocabulario de inglés', instructions: 'Extrae términos de los subtítulos con traducción, ejemplo y marca de tiempo. No inventes información que no aparezca en el tramo.' },
  { id: 'recipe', title: 'Sacar receta', instructions: 'Organiza ingredientes y pasos con cantidades, tiempos y temperaturas. Si un dato no aparece en los subtítulos, indica «No se especifica».' },
];
