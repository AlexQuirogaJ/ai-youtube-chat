# OpenRouter y presupuesto de generación

**Acordado:** YT Chat usará OpenRouter para generar respuestas. La integración sigue pendiente. El modelo inicial, los importes en USD y los límites de tokens se concretarán antes de habilitar la generación.

## Integración prevista

1. FastAPI aplica el rango, construye el contexto permitido y reserva cuota en PostgreSQL antes de llamar a OpenRouter. El historial y las citas se guardan en YT Chat. [Guardrails y cuotas](usage-guardrails.md) · [Chat fundamentado](grounded-chat.md)
2. El adaptador del backend usa el modelo configurado para el entorno. La clave de OpenRouter vive en FastAPI. En local se carga desde la configuración privada de desarrollo y en Lambda se obtiene de Secrets Manager. [Backend en local y AWS](../../architecture/backend.md)
3. Las pruebas automatizadas usan un adaptador simulado. Una prueba manual con la clave de desarrollo llama a OpenRouter desde FastAPI local y consume créditos reales.

## Saldo y límites

- **Créditos de la cuenta.** Con recarga manual, OpenRouter rechaza nuevas peticiones de pago cuando el saldo es insuficiente. La recarga automática compra créditos al bajar del umbral, así que la configuración propuesta es dejarla desactivada. [Créditos y recargas](https://openrouter.ai/support/) · [Errores de crédito](https://openrouter.ai/blog/llm-api-rate-limits/)
- **Límite por clave.** La propuesta es usar claves distintas en desarrollo y producción, cada una con su límite en USD, aunque compartan el saldo de la cuenta. Los importes y el periodo de reinicio, si se configura, quedan pendientes. [Límites por clave](https://openrouter.ai/docs/api/api-reference/api-keys/create-keys)
- **Cuota de YT Chat.** FastAPI y PostgreSQL aplican los límites de contexto y las cuotas diarias por usuario y global. El saldo de OpenRouter cubre la inferencia y los cargos de AWS se facturan aparte. [Guardrails y cuotas](usage-guardrails.md)

## Qué ocurre si se agota el presupuesto

Si OpenRouter informa de saldo o límite de clave agotado, FastAPI registra el turno como fallido, detiene los reintentos para esa operación y muestra **«La generación está temporalmente indisponible»**. El historial y el vídeo siguen accesibles. Para identificar el motivo, consultar `error.metadata.limit_source`: `openrouter_credits` indica un problema de saldo y `openrouter_key_limit` identifica un bloqueo por el límite de la clave. Un `402` también puede corresponder a un límite transitorio de gasto en curso. La reserva diaria ya confirmada se conserva según las reglas de cuota. [Errores y límites de OpenRouter](https://openrouter.ai/blog/llm-api-rate-limits/) · [Reglas de reserva](usage-guardrails.md#periodo-concurrencia-y-reintentos)

## Aceptación

Simular saldo agotado y límite de clave agotado. Comprobar que cada caso persiste el fallo, devuelve el mensaje previsto y que repetir el mismo identificador de operación no vuelve a llamar al proveedor. Comprobar que el historial y el vídeo siguen accesibles. En una prueba real de desarrollo, verificar que la respuesta usa el modelo configurado y que el consumo se registra en la clave de ese entorno.
