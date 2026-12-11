import { getServerUrl } from './net';

export type ServerAvailability = 'available' | 'maintenance' | 'offline';
/** Интервал запуска проверок, а не гарантия таймеров свёрнутой вкладки. */
export const SERVER_CHECK_INTERVAL = 10_000;

/**
 * Проверяем не только открытие сокета: нужен ответ hello игрового сервера с
 * поддержкой аккаунтов. Проверка не отправляет ни ник, ни пароль и не входит
 * в аккаунт. Закрытие экрана отменяет сокет и таймер.
 */
export async function probeGameServer(url = getServerUrl(), signal?: AbortSignal, timeout = 5_000): Promise<ServerAvailability> {
  if (signal?.aborted) return 'offline';
  const hello = await new Promise<{ maintenance?: boolean } | null>((resolve) => {
    let ws: WebSocket | null = null;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (value: { maintenance?: boolean } | null) => {
      if (done) return;
      done = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (ws) {
        ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null;
        try { ws.close(); } catch { /* сокет мог не открыться */ }
      }
      resolve(value);
    };
    const abort = () => finish(null);
    signal?.addEventListener('abort', abort, { once: true });
    try { ws = new WebSocket(url); } catch { finish(null); return; }
    timer = setTimeout(() => finish(null), timeout);
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      try {
        const m: unknown = JSON.parse(event.data);
        if (!m || typeof m !== 'object') return;
        const msg = m as { type?: unknown; accounts?: unknown; maintenance?: unknown };
        if (msg.type === 'hello' && msg.accounts === 1) {
          finish(typeof msg.maintenance === 'boolean' ? { maintenance: msg.maintenance } : {});
        }
      } catch { /* чужой ответ не подтверждает сервер */ }
    };
    ws.onerror = () => finish(null);
    ws.onclose = () => finish(null);
  });
  if (!hello || signal?.aborted) return 'offline';
  if (hello.maintenance !== undefined) return hello.maintenance ? 'maintenance' : 'available';

  // Серверы до добавления флага в hello сообщают его в /version. Если HTTP
  // недоступен (например, фильтруется ngrok), вход всё равно проверит сервер.
  if (typeof fetch !== 'function') return 'available';
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) ctrl.abort();
  const timer = setTimeout(() => ctrl.abort(), 2_000);
  try {
    const http = url.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://');
    // /version lives at the server root even if the WebSocket uses a path or query.
    const endpoint = new URL('/version', http);
    const response = await fetch(endpoint, { cache: 'no-store', signal: ctrl.signal, headers: { 'ngrok-skip-browser-warning': '1' } });
    if (signal?.aborted) return 'offline';
    if (!response.ok || !(response.headers.get('content-type') || '').includes('json')) return 'available';
    const data = await response.json() as { server?: unknown; maintenance?: unknown };
    if (signal?.aborted) return 'offline';
    return data?.server === 'los-gorod' && data.maintenance === true ? 'maintenance' : 'available';
  } catch {
    return signal?.aborted ? 'offline' : 'available';
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** Один запрос за раз; результат после закрытия экрана никогда не применяется. */
export function watchGameServer(options: {
  probe?: (signal: AbortSignal) => Promise<ServerAvailability>;
  onCheck?: () => void;
  onResult: (result: ServerAvailability) => void;
  interval?: number;
}) {
  let active = true;
  let flight: AbortController | null = null;
  const probe = options.probe ?? ((signal) => probeGameServer(undefined, signal));
  const check = () => {
    if (!active || flight) return false;
    const controller = new AbortController();
    flight = controller;
    options.onCheck?.();
    void Promise.resolve().then(() => probe(controller.signal)).then(
      result => { if (active && !controller.signal.aborted) options.onResult(result); },
      () => { if (active && !controller.signal.aborted) options.onResult('offline'); },
    ).finally(() => { if (flight === controller) flight = null; });
    return true;
  };
  const timer = setInterval(check, options.interval ?? SERVER_CHECK_INTERVAL);
  return {
    check,
    stop() { if (!active) return; active = false; clearInterval(timer); flight?.abort(); flight = null; },
  };
}
