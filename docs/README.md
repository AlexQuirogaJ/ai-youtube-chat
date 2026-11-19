# Documentación de YT Chat

**Estado actual:** React usa datos de ejemplo y almacenamiento del navegador. El [backend FastAPI](../apps/api/README.md) implementa sesión de Google, persistencia PostgreSQL y adaptadores de subtítulos y generación. Las pruebas de integración locales usan proveedores simulados. El despliegue y la conexión del frontend siguen pendientes.

## Por dónde empezar

1. [Especificación del producto](planning/APP_SPEC.md): objetivo, alcance y decisiones abiertas.
2. [Pantalla de vídeo y chat](planning/pages/video-chat.md): distribución, acciones y estados.
3. [Reglas de transcripciones](planning/features/transcript-ingestion.md) y [respuestas fundamentadas](planning/features/grounded-chat.md).
4. [Rango de contexto](planning/features/context-range.md), [cuenta e historial](planning/features/account-history.md) y [guardrails](planning/features/usage-guardrails.md).
5. [Arquitectura propuesta](architecture/overview.md): responsabilidades y recorrido de datos.
6. [Roadmap](planning/ROADMAP.md): orden de trabajo y criterios de cierre.
7. [Inicio de sesión con Google en local](guides/google-sign-in-local.md): registro del cliente OAuth y comprobaciones previstas para la integración.
8. [Conexión de FastAPI a PostgreSQL](guides/postgresql-connection.md). Variables de entorno, resolución del host y credenciales en local y AWS.
9. [Backend en local y AWS](architecture/backend.md) y [enrutamiento con API Gateway](architecture/aws-deployment.md#enrutamiento-http-en-aws).
10. [OpenRouter y presupuesto de generación](planning/features/llm-provider.md).
11. [Cómo funciona el inicio de sesión con Google](architecture/google-authentication.md). Flujo explicado paso a paso con diagramas Mermaid.

## Estructura disponible

```text
docs/
├── README.md
├── architecture/
│   ├── overview.md
│   ├── backend.md
│   ├── google-authentication.md
│   ├── video-question-flow.md
│   ├── aws-deployment.md
│   ├── relational-data.md
│   ├── canvas-guide.md
│   └── diagrams/
│       └── yt-chat-architecture.tldraw
├── guides/
│   ├── google-sign-in-local.md
│   └── postgresql-connection.md
└── planning/
    ├── README.md
    ├── APP_SPEC.md
    ├── DESIGN.md
    ├── ROADMAP.md
    ├── pages/video-chat.md
    ├── features/
    │   ├── transcript-ingestion.md
    │   ├── grounded-chat.md
    │   ├── context-range.md
    │   ├── account-history.md
    │   ├── llm-provider.md
    │   └── usage-guardrails.md
    ├── archive/storage-options.md
    └── prompts/
        ├── README.md
        └── templates/
            ├── brief.md
            ├── prompt.md
            └── review.md
```

## Criterios de mantenimiento

Los nombres de archivos están en inglés y el contenido en español. Cada regla tiene un documento responsable; los demás enlazan a él. Se distinguen los estados **propuesto**, **implementado**, **validado** y **abierto**. Un plan o una imagen no demuestra implementación.

Todavía no existen fichas de servicios, Q&A ni capturas de la app. La evaluación previa de almacenamiento se conserva como material histórico. Las áreas restantes se añadirán cuando haya contenido real. Los diagramas se editan en tldraw office y se guardan como `.tldraw`, sin generar SVG ni PNG. Las copias anteriores se conservan en `architecture/diagrams/backups/`, ignorado por Git. Ver la [guía del lienzo](architecture/canvas-guide.md).
