# Cómo funciona el inicio de sesión con Google

**Estado:** React usa Google Identity Services y FastAPI guarda su propia sesión en PostgreSQL. Las pruebas automatizadas simulan la verificación de Google. [Backend](../../apps/api/README.md) · [Configurar el cliente de Google para localhost](../guides/google-sign-in-local.md)

## Índice

- [Qué recibe cada parte](#qué-recibe-cada-parte)
- [Qué contiene el ID token](#qué-contiene-el-id-token)
- [Qué significa que el token esté firmado](#qué-significa-que-el-token-esté-firmado)
- [Abrir una sesión](#1-abrir-una-sesión)
- [Ejemplo del intercambio de login](#ejemplo-del-intercambio-de-login)
- [Recuperar la sesión y cerrarla](#2-recuperar-la-sesión-y-cerrarla)
- [Contrato propuesto de FastAPI](#3-contrato-propuesto-de-fastapi)
- [Qué cambia entre local y AWS](#4-qué-cambia-entre-local-y-aws)
- [Qué comprobar antes de dar el login por listo](#5-qué-comprobar-antes-de-dar-el-login-por-listo)

## Qué recibe cada parte

Google confirma quién es la persona cuando entra. FastAPI abre una sesión propia de YT Chat para reconocerla al recargar, listar chats o enviar una pregunta.

| Pieza | Qué es y para qué sirve |
| --- | --- |
| `nonce` | Valor aleatorio que crea FastAPI para un intento de login. Google lo incluye en el token firmado para que FastAPI pueda vincularlo con ese intento. |
| `credential` o ID token | Cadena completa en formato JWT que Google devuelve al frontend. Tiene tres segmentos separados por puntos: cabecera, contenido y firma. React la entrega entera a FastAPI. |
| Cookie de intento | Identificador temporal que envía FastAPI al navegador para vincular el `nonce` a ese navegador. Se usa solo en el intercambio de login. |
| Cookie de sesión | Identificador aleatorio que emite FastAPI después de validar el login. El navegador lo guarda y lo adjunta a las peticiones de la API. En PostgreSQL se guarda su hash junto a la cuenta y la caducidad. |

### Qué contiene el ID token

La cabecera incluye el algoritmo de firma (`alg`) y el identificador de la clave (`kid`). El contenido incluye los campos de identidad y del intento:

| Campo | Qué significa | Cómo lo usa YT Chat |
| --- | --- | --- |
| `sub` (*subject*) | Identificador estable de la cuenta en Google. | Busca o vincula la cuenta de YT Chat aunque el correo cambie. |
| `iss` (*issuer*) | Emisor del token, por ejemplo `https://accounts.google.com`. | Comprueba que el emisor es Google. |
| `aud` (*audience*) | ID del cliente OAuth para el que se emitió el token. | Exige que coincida con el ID de cliente configurado para YT Chat en ese entorno. |
| `exp` (*expiration*) | Fecha de caducidad expresada en segundos Unix. | Rechaza un token que ya caducó. |
| `nonce` | Valor que el SDK recibió al preparar ese inicio de sesión. | Comprueba que coincide con el intento que FastAPI recupera mediante la cookie temporal. |

La cabecera y el contenido usan Base64URL, una codificación reversible. Cualquiera que tenga el token puede leer esos campos. FastAPI confía en ellos después de verificar el token. El token se transmite por HTTPS fuera del desarrollo local. [Verificación del ID token](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

### Qué significa que el token esté firmado

Google tiene un par de claves relacionadas matemáticamente. Conserva la **clave privada** para generar la firma y publica la **clave pública** para que otros puedan verificarla. La firma es el tercer segmento del ID token y cubre los dos primeros segmentos exactos, `cabecera.contenido`. Si alguien cambia el `sub` de `12345` a `67890`, la firma original deja de ser válida para el contenido modificado. Esa comprobación protege la integridad del token y permite confirmar su origen cuando se usa una clave pública obtenida de Google.

#### De dónde sale la clave pública

La cabecera del JWT que React envía dentro de `credential` indica el algoritmo y el identificador de la clave. Por ejemplo:

```json
{"alg": "RS256", "kid": "clave-42"}
```

Desde FastAPI, `google-auth` consulta por HTTPS el [endpoint de certificados de Google](https://www.googleapis.com/oauth2/v1/certs). El **cuerpo de esa respuesta HTTP separada** contiene un objeto que asocia cada identificador con su certificado. Google publica varios porque rota sus claves. Este ejemplo muestra un certificado abreviado:

```json
{
  "clave-42": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
}
```

La librería busca el `kid` de la cabecera en ese objeto, extrae la **clave pública** del certificado correspondiente y verifica con ella la **firma** del tercer segmento del JWT. Con `RS256`, calcula el hash SHA-256 de los segmentos originales `cabecera.contenido` y usa la operación RSA con la clave pública para comprobar que la firma corresponde a ese hash. [Código de google-auth](https://googleapis.dev/python/google-auth/latest/_modules/google/oauth2/id_token.html) · [Especificación de RS256](https://www.rfc-editor.org/rfc/rfc7518#section-3.3)

FastAPI llamaría a `verify_oauth2_token` con el ID de cliente configurado en el backend. Además de la firma, la librería valida la audiencia, el emisor y la caducidad.

```python
from google.auth.transport.requests import Request
from google.oauth2 import id_token

claims = id_token.verify_oauth2_token(
    credential, Request(), audience=GOOGLE_CLIENT_ID
)
```

Tras esa llamada, FastAPI compara `claims["nonce"]` con el valor del intento que guardó. La firma acredita el contenido y el emisor. La comparación del `nonce` y el consumo atómico del intento vinculan el token a ese navegador e impiden repetir el login con el mismo intento. [Documentación de google-auth](https://googleapis.dev/python/google-auth/latest/reference/google.oauth2.id_token.html)

## 1. Abrir una sesión

En los diagramas, **React y navegador** representa la página de YT Chat y el navegador que almacena y envía sus cookies. **Google** representa la interfaz y el servicio de identidad de Google.

```mermaid
sequenceDiagram
    actor U as Persona
    participant R as React y navegador
    participant F as FastAPI
    participant G as Google
    participant D as PostgreSQL

    R->>F: GET /api/auth/me
    F-->>R: 401 si falta una sesión válida
    R->>F: POST /api/auth/google/challenge
    F->>D: Guarda el intento, el nonce y la caducidad
    F-->>R: 200 con nonce y Set-Cookie de intento
    R->>G: Inicializa el botón con el ID de cliente y el nonce
    U->>G: Pulsa el botón y elige su cuenta
    G-->>R: Devuelve credential en el callback de JavaScript
    R->>F: POST /api/auth/google con credential y la cookie de intento
    F->>F: Verifica firma, emisor, audiencia y caducidad
    F->>D: Si el token es válido, comprueba el intento
    alt Credencial e intento válidos
        F->>D: Borra el intento (login_attempts)<br/>y vincula la cuenta (accounts)
        F->>D: Si llega la cookie de sesión,<br/>borra la anterior (sessions)
        F->>D: Guarda el hash<br/>de la nueva sesión (sessions)
        F-->>R: 200 con perfil y Set-Cookie de sesión
    else Credencial o intento inválido
        F-->>R: 401 y solicitud de iniciar un nuevo intento
    end
```

1. **Preparar el botón.** Si `/api/auth/me` indica que falta una sesión, React solicita un intento a FastAPI. El backend genera un `nonce` y un identificador de intento, guarda su asociación y devuelve el `nonce` en JSON y el identificador en una cookie `HttpOnly`. Se propone que el intento caduque a los **5 minutos**. React inicializa el botón de Google con el ID de cliente de ese entorno y el `nonce`.
2. **Entregar el token.** Al elegir la cuenta, el callback recibe `credential`. React lo envía como JSON a `/api/auth/google`. El navegador añade la cookie de intento al llamar a la API del mismo origen. FastAPI comprueba que el encabezado `Origin` coincide con el origen configurado para ese entorno.
3. **Verificar y vincular la identidad.** FastAPI usa `google-auth` para verificar firma, emisor, audiencia y caducidad. Comprueba además que el intento identificado por la cookie sigue vigente y que su `nonce` coincide con el del token. Consume el intento de forma atómica con la creación de la sesión para impedir que dos peticiones reutilicen el mismo código.
4. **Crear la cuenta y la sesión.** FastAPI busca o crea la cuenta con el `sub` verificado y una restricción única en PostgreSQL. Los chats se asocian al ID interno de YT Chat. El correo puede cambiar, así que solo se usa como dato de perfil si la interfaz lo necesita. Tras guardar la sesión, la respuesta incluye el perfil, la nueva cookie de sesión y la eliminación de la cookie de intento. FastAPI descarta el ID token tras verificarlo.

Si el popup se cancela, React mantiene la pantalla de acceso. Si el intento caduca o ya se utilizó, vuelve a preparar el botón con un intento nuevo. Un fallo temporal del verificador de Google debe mostrarse como indisponibilidad, con opción de volver a intentar. [Integración con el callback de Google](https://developers.google.com/identity/gsi/web/guides/integrate)

### Ejemplo del intercambio de login

Los valores y el nombre de la cookie temporal son ilustrativos. Los encabezados muestran un despliegue con HTTPS.

#### FastAPI devuelve el nonce y la cookie temporal

En `POST /api/auth/google/challenge`, FastAPI puede generar ambos valores con el módulo `secrets` de Python. Cada llamada toma 32 bytes de aleatoriedad criptográfica y los convierte en texto apto para enviar. El backend guarda en PostgreSQL el identificador del intento, su `nonce` y su caducidad.

```python
from secrets import token_urlsafe

nonce = token_urlsafe(32)
attempt_id = token_urlsafe(32)
```

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: no-store
Set-Cookie: ytchat_google_attempt=intento_k82m; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=300

{"nonce":"n_7SLfm2Y8","client_id":"123456-ytchat-example.apps.googleusercontent.com"}
```

El navegador procesa `Set-Cookie` y guarda la cookie automáticamente. React lee el `nonce` del cuerpo JSON y se lo pasa al SDK de Google mediante la opción `nonce`. El SDK lleva ese valor a Google durante el inicio de sesión.

```js
const response = await fetch("/api/auth/google/challenge", { method: "POST" });
const { nonce, client_id } = await response.json();

google.accounts.id.initialize({
  client_id,
  nonce,
  callback: handleGoogleCredential,
});
```

Desde JavaScript, `fetch` oculta el encabezado `Set-Cookie` y `HttpOnly` impide leer la cookie guardada mediante `document.cookie`. En DevTools se puede ver el encabezado en **Network → Response Headers** y la cookie en **Application → Cookies**. [Referencia de Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie) · [Opción nonce del SDK de Google](https://developers.google.com/identity/gsi/web/reference/js-reference#nonce)

#### Google devuelve el ID token y React lo reenvía

El callback recibe un objeto como el siguiente, con los tres segmentos representados por marcadores:

```json
{
  "credential": "CABECERA_BASE64URL.CONTENIDO_BASE64URL.FIRMA_BASE64URL"
}
```

Al decodificar el segmento central de un token de ejemplo, el contenido se vería así:

```json
{
  "sub": "12345",
  "iss": "https://accounts.google.com",
  "aud": "123456-ytchat-example.apps.googleusercontent.com",
  "exp": 1795000000,
  "nonce": "n_7SLfm2Y8"
}
```

React envía `credential` tal como la recibió. El navegador adjunta `Cookie: ytchat_google_attempt=intento_k82m` porque la petición va a la API del mismo origen y coincide con `Path=/api/auth/google`.

```js
async function handleGoogleCredential({ credential }) {
  return fetch("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential }),
  });
}
```

#### FastAPI establece la cookie de sesión

Tras validar el token y consumir el intento, FastAPI responde con el perfil. Un encabezado `Set-Cookie` establece la sesión y el otro elimina la cookie temporal con el mismo nombre y ruta.

```http
HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: no-store
Set-Cookie: ytchat_session=sesion_f47q; Path=/api; HttpOnly; Secure; SameSite=Lax
Set-Cookie: ytchat_google_attempt=; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0

{"id":"usuario_42","display_name":"Alex"}
```

## 2. Recuperar la sesión y cerrarla

Al recargar, React llama a `fetch("/api/auth/me")`. El navegador genera el encabezado de petición `Cookie` con la cookie de sesión que guardó al recibir `Set-Cookie`.

```http
GET /api/auth/me
Cookie: ytchat_session=sesion_f47q
```

FastAPI calcula el hash del valor recibido y busca una sesión vigente en PostgreSQL. Si la encuentra, devuelve el perfil desde su propia base de datos. Solo vuelve a mostrar el botón de Google cuando falta una sesión válida.

```mermaid
sequenceDiagram
    actor U as Persona
    participant R as React y navegador
    participant F as FastAPI
    participant D as PostgreSQL

    U->>R: Recarga la página
    R->>F: GET /api/auth/me con cookie de sesión
    F->>D: Busca el hash y comprueba vigencia y revocación
    alt Sesión válida
        F-->>R: 200 con perfil
        R->>F: GET /api/chats con la misma cookie
        F->>D: Valida sesión y consulta chats de esa cuenta
        F-->>R: 200 con sus chats
        U->>R: Pulsa Cerrar sesión
        R->>F: POST /api/auth/logout<br/>con ytchat_session si existe
        opt Llega la cookie ytchat_session
            F->>F: Calcula el SHA-256<br/>del valor de ytchat_session
            F->>D: Borra la fila por<br/>token_hash (sessions)
        end
        F-->>R: 204 · Set-Cookie<br/>borra ytchat_session
        R->>R: Limpia perfil e historial mostrados
    else Sesión ausente, caducada o revocada
        F-->>R: 401
        R->>R: Muestra el botón de Google
    end
```

Para el primer hito se propone una **cookie de sesión del navegador**, sin `Max-Age` ni `Expires` al crearla. FastAPI aplica además un máximo de **7 días desde el login** en PostgreSQL. Algunos navegadores restauran las cookies de sesión al restaurar pestañas, por lo que cerrar sesión en YT Chat es la forma explícita de revocarla. `HttpOnly` impide leer el valor desde JavaScript, `Secure` exige HTTPS en AWS y `SameSite=Lax` limita el envío en solicitudes entre sitios. Al borrar la cookie, FastAPI usa el mismo nombre y `Path=/api`, con `Max-Age=0`. [Atributos y restauración de cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie)

## 3. Contrato propuesto de FastAPI

| Ruta | Qué recibe | Qué devuelve |
| --- | --- | --- |
| `POST /api/auth/google/challenge` | Petición sin cuerpo y `Origin` permitido | `200` con `{ "nonce": "…", "client_id": "…" }` y la cookie temporal. |
| `POST /api/auth/google` | `{ "credential": "…" }` y la cookie de intento | `200` con el perfil y la cookie de sesión. `401` si falla la credencial o el intento. |
| `GET /api/auth/me` | Cookie de sesión, si existe | `200` con el perfil o `401` si falta una sesión válida. |
| `POST /api/auth/logout` | Cookie de sesión, si existe, y `Origin` permitido | `204` sin cuerpo y eliminación de la cookie. Si ya estaba cerrada, también devuelve `204`. |
| `DELETE /api/auth/me` | Cookie de sesión válida y `Origin` permitido | `204` sin cuerpo y eliminación de la cookie tras borrar la cuenta de YT Chat y todas sus sesiones. [Flujo de borrado](c4/04-code-flows.md#5-eliminar-la-cuenta) |

El perfil de respuesta usa un esquema Pydantic `UserResponse`. La propuesta es un `id` interno y un `display_name` opcional. Se incluiría `email` solo si la interfaz lo necesita. Los `POST` rechazan un origen inesperado con `403`. Las respuestas de autenticación se sirven con `Cache-Control: no-store`. Para abrir un chat concreto, FastAPI consulta por ID de chat **y** por ID de cuenta. [Cuenta e historial](../planning/features/account-history.md)

## 4. Qué cambia entre local y AWS

| Entorno | Camino de `/api` | Configuración del login |
| --- | --- | --- |
| Local | Navegador → Vite → FastAPI en Uvicorn | Cliente Google de desarrollo, origen `http://localhost:5173` y PostgreSQL local. |
| AWS | Navegador → Cloudflare → Caddy → FastAPI en EC2 | Cliente Google del entorno desplegado, dominio HTTPS y PostgreSQL en RDS. Caddy reenvía `/api/*` a la API. |

React usa rutas relativas `/api/...` en los dos entornos. El navegador ve el mismo origen para la web y la API, y Vite o Caddy reenvían las peticiones a FastAPI. [Backend en local y AWS](backend.md) · [Despliegue en EC2](../guides/aws-deployment.md)

## 5. Qué comprobar antes de dar el login por listo

1. Entrar con Google, recargar y recuperar el perfil y los chats propios.
2. Rechazar un token caducado o de otro cliente, un `nonce` reutilizado y un intento iniciado en otro navegador.
3. Cerrar sesión, comprobar que se elimina la cookie y verificar que la cookie anterior ya no permite consultar `/api/auth/me`.
4. Entrar con una segunda cuenta y verificar que un ID de chat de la primera cuenta no concede acceso.

La demo inicial se plantea para uso privado. La revisión de protección de datos queda como última tarea antes de abrir el registro o permitir un uso público con cuentas reales. [Roadmap](../planning/ROADMAP.md)
