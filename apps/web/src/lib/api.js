const messages = {
  account_not_allowed: 'Esta cuenta de Google no tiene acceso a YT Chat.',
  google_unavailable: 'El acceso con Google no está disponible. Comprueba la configuración de la API y vuelve a intentarlo.',
  google_script_failed: 'No se pudo cargar el botón de Google. Vuelve a intentarlo.',
  invalid_google_attempt: 'El intento de acceso ha caducado. Vuelve a intentarlo.',
  invalid_google_credential: 'No se pudo verificar la cuenta de Google. Vuelve a intentarlo.',
  invalid_origin: 'Abre la app en el origen configurado en WEB_ORIGIN.',
  session_required: 'La sesión ha caducado. Vuelve a entrar con Google.',
  service_unavailable: 'El servicio no está disponible. Comprueba que la API y PostgreSQL estén en marcha.',
  invalid_video_url: 'Introduce una URL de un vídeo individual de YouTube.',
  video_unavailable: 'El vídeo no está disponible, es privado o aún está en directo.',
  video_provider_unavailable: 'YouTube no permite obtener los subtítulos en este momento.',
  video_too_long: 'El vídeo supera la duración admitida.',
  subtitles_unavailable: 'No hay subtítulos disponibles para este vídeo.',
  subtitle_track_unavailable: 'Esta pista de subtítulos ya no está disponible en YouTube.',
  subtitle_api_unavailable: 'La API en ejecución no tiene esta función. Si acabas de actualizar la app, reinicia el backend.',
  transcript_busy: 'Ya hay varias búsquedas de subtítulos en curso. Vuelve a intentarlo en unos segundos.',
  transcript_timeout: 'YouTube tardó demasiado en responder. Vuelve a intentarlo.',
  transcript_unavailable: 'No se pudo obtener la transcripción. Prueba de nuevo o elige otro vídeo.',
  transcript_too_large: 'La transcripción supera el tamaño admitido.',
  invalid_request: 'Revisa los datos introducidos y vuelve a intentarlo.',
  invalid_range: 'El tramo debe quedar dentro del vídeo y el final debe ser posterior al inicio.',
  context_changed: 'El tramo o los subtítulos han cambiado. Revisa la selección y vuelve a enviar.',
  range_has_no_subtitles: 'El tramo no contiene segmentos completos de subtítulos. Amplía el intervalo.',
  context_too_large: 'El contexto supera el límite. Acorta el tramo o la pregunta.',
  rag_unavailable: 'El filtro inteligente de subtítulos no está disponible. Vuelve a intentarlo.',
  rag_timeout: 'El filtro inteligente de subtítulos tardó demasiado. Vuelve a intentarlo.',
  rag_context_too_large: 'Los subtítulos recuperados no caben en el contexto. Acorta la pregunta o inicia un chat nuevo.',
  generation_pending: 'Ya hay una respuesta en curso para este chat.',
  generation_busy: 'Hay demasiadas respuestas en curso. Vuelve a intentarlo en unos segundos.',
  generation_unavailable: 'No se pudo generar la respuesta. Comprueba la configuración de OpenRouter o vuelve a intentarlo.',
  generation_route_unavailable: 'OpenRouter no encuentra un proveedor habilitado para este modelo. Revisa el modelo y las claves de proveedor (BYOK) del workspace.',
  generation_timeout: 'El modelo tardó demasiado en responder.',
  generation_interrupted: 'Se interrumpió la generación. Puedes volver a enviar la pregunta.',
  invalid_model_citations: 'El modelo devolvió citas que no se pudieron verificar.',
  invalid_model_response: 'El modelo devolvió una respuesta que no se pudo procesar.',
  global_quota_exhausted: 'Se alcanzó el límite diario de respuestas de la app.',
  user_quota_exhausted: 'Se alcanzó el límite diario de respuestas de tu cuenta.',
  chat_not_found: 'Esta conversación ya no está disponible.',
  turn_removed: 'La pregunta y su respuesta ya se eliminaron.',
  prompt_not_found: 'Este prompt ya no está disponible.',
};

export function errorMessage(error) {
  return messages[error.code] || 'No se pudo completar la petición. Vuelve a intentarlo.';
}

export async function request(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    const missingSubtitleRoute = response.status === 404 && data?.detail === 'Not Found'
      && /^\/chats\/[^/]+\/subtitles(?:\/refresh)?$/.test(path.split('?')[0]);
    throw Object.assign(new Error('API request failed'), {
      status: response.status,
      code: missingSubtitleRoute ? 'subtitle_api_unavailable' : data?.detail?.code,
    });
  }
  return data;
}

export async function list(api, path, signal) {
  const items = [];
  let offset = 0;
  do {
    const page = await api(`${path}?limit=100&offset=${offset}`, { signal });
    items.push(...page.items);
    offset = page.next_offset;
  } while (offset !== null);
  return items;
}

export function chatFromApi(chat) {
  return {
    id: chat.id, videoId: chat.video_id, title: chat.title, duration: chat.duration,
    channelName: chat.channel_name, videoDescription: chat.video_description,
    publishedOn: chat.published_on, updatedAt: chat.updated_at,
    start: chat.range.start, end: chat.range.end, contextVersion: chat.context_version,
    tags: chat.tags.map(tag => tag.name), language: chat.language, subtitleKind: chat.subtitle_kind,
    sourceVersion: chat.source_version,
    subtitleTracks: chat.subtitle_tracks,
  };
}

export async function sendTurn(api, chatPath, body) {
  const turns = `${chatPath}/turns`;
  try {
    return await api(turns, { method: 'POST', body });
  } catch (error) {
    if ((error.code && error.code !== 'service_unavailable') || (error.status && error.status < 500)) throw error;
    try {
      return await api(`${chatPath}/operations/${body.operation_id}`);
    } catch (lookupError) {
      if (lookupError.code !== 'operation_not_found') throw lookupError;
      return api(turns, { method: 'POST', body });
    }
  }
}
