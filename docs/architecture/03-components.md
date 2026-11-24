# C4 · Nivel 3 · Componentes

El inicio de sesión con Google pasa por `App` y `GoogleLogin` en React, las rutas de autenticación de FastAPI y PostgreSQL. Las flechas continuas muestran peticiones y pasos del flujo. Las discontinuas muestran respuestas explícitas. El proxy del mismo origen está descrito en el [nivel 2](02-containers.md#cómo-enruta-caddy-cada-petición).

## 1. Abrir la app o recuperar una sesión

```mermaid
flowchart LR
    App["React · App<br/>Comprueba la sesión al abrir"]
    Me["FastAPI · require_account<br/>Resuelve la cuenta de la sesión"]
    DB[("PostgreSQL<br/>Sesión y cuenta")]
    Result{"React · App<br/>Resultado de la consulta"}
    Work["Workspace"]
    Login["GoogleLogin"]
    Error["Error de conexión<br/>con opción de reintentar"]

    App -->|"GET /api/auth/me<br/>Cookie de sesión, si existe"| Me
    Me -->|"Si hay cookie, busca<br/>su hash y comprueba la vigencia"| DB
    Me -.-> Result
    Result -->|"200 · Perfil"| Work
    Result -->|"401 · Sin sesión válida"| Login
    Result -->|"Otro error"| Error
    linkStyle default stroke-width:2.5px
```

`App` muestra «Comprobando la sesión…» durante la consulta. Si recupera la cuenta, monta `Workspace` con el perfil. Si falla la conexión, «Reintentar conexión» vuelve a consultar `/api/auth/me`. [App](../../apps/web/src/App.jsx#L15) · [Resolución de la cuenta](../../apps/api/app/routes/auth.py#L33)

## 2. Preparar el botón y el intento

```mermaid
flowchart LR
    Login["React · GoogleLogin<br/>Prepara el acceso"]
    SDK["Google Identity<br/>SDK del botón"]
    Challenge["FastAPI · challenge<br/>Genera el intento"]
    DB[("PostgreSQL<br/>LoginAttempt")]
    Button["Navegador y React<br/>Guardan la cookie y muestran el botón"]

    Login -->|"1 · Carga el SDK"| SDK
    Login -->|"2 · POST /api/auth/google/challenge<br/>Cuando el SDK está listo"| Challenge
    Challenge -->|"Guarda hash del identificador,<br/>nonce y caducidad de 5 minutos"| DB
    Challenge -.->|"3 · Client ID, nonce<br/>y cookie del intento"| Button
    linkStyle default stroke-width:2.5px
```

`GoogleLogin` inicializa el SDK con el Client ID y el nonce. El navegador guarda la cookie temporal `ytchat_google_attempt`, cuyo valor identifica el intento en la API. Si falla la carga del SDK, el desafío o el envío de la credencial, «Reintentar acceso» vuelve a preparar el botón y solicita un intento nuevo cuando el SDK está disponible. [Preparación del botón](../../apps/web/src/components/GoogleLogin.jsx#L47) · [Creación del intento](../../apps/api/app/routes/auth.py#L77)

## 3. Elegir la cuenta de Google y enviar la credencial

```mermaid
flowchart LR
    User["Persona"]
    Popup["Google Identity<br/>Popup en el navegador"]
    Callback["React · GoogleLogin<br/>Callback del SDK"]
    API["FastAPI<br/>routes/auth"]

    User -->|"Pulsa Continuar con Google"| Popup
    Popup -.->|"ID token como credential<br/>Incluye el nonce firmado"| Callback
    Callback -->|"POST /api/auth/google<br/>JSON con credential y cookie del intento"| API
    linkStyle default stroke-width:2.5px
```

Si Google pide elegir o confirmar la cuenta, la persona lo hace en el popup. `GoogleLogin` pasa el ID token a `request` en `lib/api.js`. El navegador adjunta automáticamente la cookie del intento porque la petición a la API usa el mismo origen. [Callback del SDK](../../apps/web/src/components/GoogleLogin.jsx#L56) · [Cliente HTTP](../../apps/web/src/lib/api.js#L45)

## 4. Verificar la identidad y crear la sesión de YT Chat

```mermaid
flowchart LR
    In["Navegador<br/>Credencial y cookie del intento"]
    Verify["FastAPI · login<br/>Verifica el ID token"]
    Google["Google<br/>Certificados públicos"]
    Save["FastAPI · login<br/>Vincula intento y cuenta"]
    DB[("PostgreSQL<br/>Intento, cuenta y sesión")]
    Web["Navegador y React<br/>Guardan cookie y perfil"]

    In --> Verify
    Verify -->|"google-auth obtiene<br/>los certificados"| Google
    Verify -->|"Token válido y<br/>cuenta autorizada"| Save
    Save -->|"Consume el intento, actualiza<br/>la cuenta y guarda la sesión"| DB
    Save -.->|"200 · Perfil y cookie de sesión<br/>Borra la cookie del intento"| Web
    linkStyle default stroke-width:2.5px
```

El middleware valida el origen de los `POST` antes del handler. `google-auth` verifica firma, emisor, vigencia y audiencia. FastAPI comprueba los campos de identidad y aplica la lista de cuentas permitidas si está configurada. Un token o intento inválido devuelve `401`. Una cuenta fuera de la lista devuelve `403`. [Middleware](../../apps/api/app/main.py#L19) · [Verificación de Google](../../apps/api/app/routes/auth.py#L67) · [Validación del login](../../apps/api/app/routes/auth.py#L92)

En una sola transacción, FastAPI consume el intento si coinciden el hash de su cookie y el nonce del token y sigue vigente. Crea o actualiza la cuenta mediante `sub` y guarda el hash de una nueva sesión con vigencia de siete días. Al recibir el perfil, `GoogleLogin` llama a `onLogin` y `App` monta `Workspace`. [Transacción del login](../../apps/api/app/routes/auth.py#L118) · [Cambio de pantalla](../../apps/web/src/App.jsx#L28)

## 5. Cerrar la sesión o volver al login si deja de ser válida

```mermaid
flowchart LR
    Work["React · Workspace"]
    Logout["FastAPI · logout"]
    Protected["FastAPI · require_account"]
    DB[("PostgreSQL<br/>Registros de sesión")]
    App["React · App<br/>Limpia el perfil y<br/>monta GoogleLogin"]

    Work -->|"Al pulsar Cerrar sesión<br/>POST /api/auth/logout"| Logout
    Logout -->|"Borra la sesión<br/>si llega su cookie"| DB
    Logout -.->|"204 · Borra cookie<br/>Workspace llama a onSessionEnd"| App
    Work -->|"Petición protegida<br/>por ejemplo, GET /api/chats"| Protected
    Protected -->|"Busca sesión vigente<br/>si llega su cookie"| DB
    Protected -.->|"401 · session_required<br/>Workspace llama a onSessionEnd"| App
    linkStyle default stroke-width:2.5px
```

Las peticiones protegidas usan `ytchat_session`, la cookie HttpOnly de YT Chat. Si la sesión falta, ha caducado o se ha eliminado, FastAPI devuelve `session_required`. Después de cerrar sesión o perderla, React vuelve a preparar el botón de Google. [Cliente de Workspace](../../apps/web/src/components/Workspace.jsx#L69) · [Acción «Cerrar sesión»](../../apps/web/src/components/Workspace.jsx#L423) · [Ruta de cierre](../../apps/api/app/routes/auth.py#L152)

<details>
<summary>Componentes de React y FastAPI</summary>

### SPA React

| Componente | Responsabilidad |
| --- | --- |
| [App](../../apps/web/src/App.jsx#L6) y [GoogleLogin](../../apps/web/src/components/GoogleLogin.jsx#L35) | Comprueban la sesión y completan el inicio de sesión. |
| [Workspace](../../apps/web/src/components/Workspace.jsx#L18) | Coordina la carga del historial, el chat activo, el borrador de rango y las mutaciones. |
| [ChatPanel](../../apps/web/src/components/ChatPanel.jsx#L75), [Sidebar](../../apps/web/src/components/Sidebar.jsx#L6), [PromptsDialog](../../apps/web/src/components/PromptsDialog.jsx#L5) y [TranscriptDialog](../../apps/web/src/components/TranscriptDialog.jsx#L7) | Capturan acciones y presentan turnos, historial, prompts y transcripciones. |
| [VideoPanel](../../apps/web/src/components/VideoPanel.jsx#L246) y [YouTubePlayer](../../apps/web/src/components/YouTubePlayer.jsx#L24) | Presentan metadatos, pistas y rango. Conectan las marcas de tiempo de las citas con el reproductor. |
| [lib/api.js](../../apps/web/src/lib/api.js#L45) | Envía JSON, convierte la representación del chat, pagina listas y recupera operaciones. |

### API FastAPI

| Componente | Responsabilidad |
| --- | --- |
| [main](../../apps/api/app/main.py#L19) | Comprueba el origen y el tamaño de las mutaciones HTTP. Registra rutas y formatea errores comunes. |
| [routes/auth](../../apps/api/app/routes/auth.py#L22) | Verifica la identidad de Google, emite cookies y resuelve la cuenta de cada petición protegida. |
| [routes/chats](../../apps/api/app/routes/chats.py#L137) | Gestiona chats, rangos, pistas, transcripciones, etiquetas y prompts. |
| [routes/turns](../../apps/api/app/routes/turns.py#L120) | Comprueba versión y propiedad, reserva cuota, registra operaciones y guarda el resultado de cada turno. |
| [extraction](../../apps/api/app/extraction.py#L15) y [transcripts](../../apps/api/app/transcripts.py#L293) | Reservan capacidad en PostgreSQL, consultan YouTube y normalizan los subtítulos. |
| [generation](../../apps/api/app/generation.py#L112) | Construye mensajes, invoca OpenRouter y valida las citas. |
| [db](../../apps/api/app/db.py#L16), [models](../../apps/api/app/models.py#L11) y [config](../../apps/api/app/config.py#L13) | Abren sesiones SQL, definen entidades y cargan la configuración. |

</details>

[Índice de arquitectura](overview.md) · [Nivel 2 · Contenedores](02-containers.md) · [Nivel 4 · Flujo de sesión](04-code-flows.md#sesión)
