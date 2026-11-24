# Documentación de YT Chat

**Estado actual:** React usa el [backend FastAPI](../apps/api/README.md) para iniciar sesión con Google, guardar el historial en PostgreSQL y generar respuestas con subtítulos. Las pruebas de integración locales usan proveedores simulados. El despliegue sigue pendiente.

## Por dónde empezar

[Comandos para ejecutar YT Chat en local](../README.md#ejecutar-en-local).

[Probar YT Chat desde el móvil con ngrok](guides/ngrok-mobile-access.md).

[Desplegar YT Chat en una EC2 con Docker Compose y Cloudflare](guides/aws-deployment.md).

Guías archivadas del despliegue con Lambda y API Gateway mediante [SAM](guides/old/aws-deployment.md) y desde la [consola](guides/old/aws-console-deployment.md).

1. [Especificación del producto](planning/APP_SPEC.md): objetivo, alcance y decisiones abiertas.
2. [Pantalla de vídeo y chat](planning/pages/video-chat.md): distribución, acciones y estados.
3. [Reglas de transcripciones](planning/features/transcript-ingestion.md) y [respuestas fundamentadas](planning/features/grounded-chat.md).
4. [Rango de contexto](planning/features/context-range.md), [cuenta e historial](planning/features/account-history.md) y [guardrails](planning/features/usage-guardrails.md).
5. [Arquitectura C4](architecture/overview.md). Cuatro niveles, desde el contexto hasta las llamadas de código.
6. [Roadmap](planning/ROADMAP.md): orden de trabajo y criterios de cierre.
7. [Inicio de sesión con Google en local](guides/google-sign-in-local.md): registro del cliente OAuth y comprobaciones previstas para la integración.
8. [PostgreSQL con Docker Compose y migraciones con Alembic](guides/postgresql-connection.md). Puertos, volumen de datos y significado de `DATABASE_URL`.
9. [Backend en local y EC2](architecture/backend.md).
10. [OpenRouter y presupuesto de generación](planning/features/llm-provider.md).
11. [Cómo funciona el inicio de sesión con Google](architecture/google-authentication.md). Flujo explicado paso a paso con diagramas Mermaid.

## Estructura disponible

```text
docs/
├── README.md
├── architecture/
│   ├── overview.md
│   ├── 01-system-context.md
│   ├── 02-containers.md
│   ├── 03-components.md
│   ├── 04-code-flows.md
│   ├── backend.md
│   ├── google-authentication.md
│   ├── video-question-flow.md
│   ├── aws-deployment.md
│   ├── relational-data.md
│   ├── canvas-guide.md
│   └── diagrams/
│       └── yt-chat-architecture.tldraw
├── guides/
│   ├── aws-deployment.md
│   ├── google-sign-in-local.md
│   ├── ngrok-mobile-access.md
│   ├── old/
│   │   ├── aws-console-deployment.md
│   │   └── aws-deployment.md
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

Todavía no existen fichas de servicios, Q&A ni capturas de la app. La evaluación previa de almacenamiento se conserva como material histórico. Las áreas restantes se añadirán cuando haya contenido real. Las vistas C4 se editan en los bloques Mermaid del Markdown. El [lienzo original](architecture/canvas-guide.md) queda como referencia histórica.
