// TravelAI Client Service
// All Gemini 4 Hydrogen & Gemini 4 Live calls run server-side via /api/gemini/*, /api/travelai, and /live
import { auth } from '../lib/firebase';

export interface GroundingSource {
  title: string;
  url: string;
}

export async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  try {
    const user = auth.currentUser;
    if (!user) return {};
    const idToken = await user.getIdToken();
    return idToken ? { Authorization: `Bearer ${idToken}` } : {};
  } catch {
    return {};
  }
}

function looksLikeHtml(raw: string): boolean {
  const t = raw.trimStart().toLowerCase();
  return t.startsWith('<!doctype') || t.startsWith('<html') || t.startsWith('<head') || t.startsWith('<body');
}

function parseSafeJson(raw: string): any | null {
  if (!raw || looksLikeHtml(raw)) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  const errText = await res.text().catch(() => '');
  if (!errText) return fallback;
  const parsed = parseSafeJson(errText);
  if (parsed?.error) return String(parsed.error);
  if (looksLikeHtml(errText)) return fallback;
  return errText.slice(0, 240);
}

export async function askTravelAI(
  question: string,
  history: { role: 'user' | 'assistant'; text: string }[] = [],
  options?: { mode?: 'itinerary' | 'chat'; jsonMode?: boolean; tripMeta?: Record<string, any> }
) {
  const mode = options?.mode;
  const jsonMode = Boolean(options?.jsonMode || mode === 'itinerary');
  const timeoutMs = jsonMode ? 50000 : 28000;
  const authHeaders = await getOptionalAuthHeaders();

  // 1. Primary: Server-side TravelAI proxy (Gemini + routeEngine + Search grounding)
  try {
    const res = await fetch('/api/travelai', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        message: question,
        history,
        mode,
        jsonMode,
        ...(options?.tripMeta ? { tripMeta: options.tripMeta } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const rawText = await res.text().catch(() => '');
    const data = parseSafeJson(rawText);
    if (res.ok && data) {
      if (data.reply) return data.reply;
      if (data.error) throw new Error(data.error);
    } else if (res.ok && looksLikeHtml(rawText)) {
      // Fall through to /api/gemini/generate
    } else if (res.status !== 404 && res.status !== 502 && res.status !== 504 && !looksLikeHtml(rawText)) {
      const msg = data?.error ? String(data.error) : rawText.slice(0, 240) || `Request failed (${res.status})`;
      throw new Error(msg);
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError' && err?.name !== 'TimeoutError' && !String(err?.message || '').includes('Failed to fetch')) {
      const msg = String(err?.message || '');
      if (msg && !msg.includes('404')) {
        throw err;
      }
    }
  }

  // 2. Direct server-side Gemini generate endpoint
  return callServerGemini(question, history, mode, jsonMode, authHeaders);
}

async function callServerGemini(
  q: string,
  h: any[],
  mode?: string,
  jsonMode?: boolean,
  authHeaders?: Record<string, string>
) {
  const headers = authHeaders || (await getOptionalAuthHeaders());
  const r = await fetch('/api/gemini/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...headers,
    },
    body: JSON.stringify({
      prompt: q,
      history: h,
      mode,
      jsonMode,
    }),
    signal: AbortSignal.timeout(jsonMode ? 50000 : 28000),
  });
  const rawText = await r.text().catch(() => '');
  const d = parseSafeJson(rawText);
  if (!r.ok) {
    const msg = d?.error ? String(d.error) : looksLikeHtml(rawText) ? `Server busy (${r.status}). Please try again.` : rawText.slice(0, 220) || `Server Gemini call failed (${r.status})`;
    throw new Error(msg);
  }
  if (!d) {
    throw new Error('TravelAI server returned an unexpected response. Please try again.');
  }
  if (d.error) throw new Error(d.error);
  return d.text || d.reply;
}

// Server-side streaming helper for Gemini 4 Hydrogen with first-byte timeout protection
export async function streamTravelAI(
  question: string,
  history: { role: 'user' | 'assistant'; text: string }[] = [],
  onChunk: (text: string) => void,
  onSources?: (sources: GroundingSource[]) => void
) {
  const controller = new AbortController();
  let receivedFirstChunk = false;
  const firstChunkTimeout = setTimeout(() => {
    if (!receivedFirstChunk) controller.abort();
  }, 18000);
  const overallTimeout = setTimeout(() => controller.abort(), 45000);

  try {
    const authHeaders = await getOptionalAuthHeaders();
    const response = await fetch('/api/gemini/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({ prompt: question, history }),
      signal: controller.signal,
    });

    if (!response.ok || !response.body) {
      const msg = await parseErrorMessage(response, 'Streaming request failed');
      throw new Error(msg);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('data: ')) {
          const payload = trimmed.slice(6);
          if (payload === '[DONE]') return;
          try {
            const parsed = JSON.parse(payload);
            if (parsed.error && !receivedFirstChunk) {
              throw new Error(parsed.error);
            }
            if (parsed.text) {
              if (!receivedFirstChunk) {
                receivedFirstChunk = true;
                clearTimeout(firstChunkTimeout);
              }
              onChunk(parsed.text);
            }
            if (Array.isArray(parsed.sources) && parsed.sources.length > 0 && onSources) {
              onSources(parsed.sources);
            }
          } catch (e: any) {
            if (!receivedFirstChunk && e?.message) throw e;
          }
        }
      }
    }
  } catch (err) {
    if (receivedFirstChunk) return;
    throw err;
  } finally {
    clearTimeout(firstChunkTimeout);
    clearTimeout(overallTimeout);
  }
}

async function requestLiveSessionTicket(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const idToken = await user.getIdToken();
    const res = await fetch('/api/live/ticket', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return typeof data?.ticket === 'string' && data.ticket ? data.ticket : null;
  } catch {
    return null;
  }
}

// Authenticated Server-side Live API WebSocket connection helper
// Uses a short-lived single-use ticket sent post-open (never in query strings).
export function connectLiveAI(callbacks: {
  onAudio?: (base64Audio: string) => void;
  onInterrupted?: () => void;
  onError?: (err: any) => void;
  onOpen?: () => void;
  onClose?: () => void;
}) {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${protocol}//${window.location.host}/live`);
  let isAuthenticated = false;

  ws.onopen = async () => {
    const user = auth.currentUser;
    if (!user) {
      callbacks.onError?.('Sign in with a verified account to use Live Voice.');
      ws.close();
      return;
    }
    const ticket = await requestLiveSessionTicket();
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ticket) {
      ws.send(JSON.stringify({ type: 'auth', ticket }));
    } else {
      try {
        const idToken = await user.getIdToken();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', idToken }));
        }
      } catch {
        callbacks.onError?.('Unable to authenticate Live Voice session.');
        ws.close();
      }
    }
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'auth:ok') {
        isAuthenticated = true;
        callbacks.onOpen?.();
        return;
      }
      if (msg.type === 'auth:error') {
        callbacks.onError?.(msg.error || 'Live voice authentication failed.');
        return;
      }
      if (msg.audio && callbacks.onAudio) callbacks.onAudio(msg.audio);
      if (msg.interrupted && callbacks.onInterrupted) callbacks.onInterrupted();
      if (msg.error && callbacks.onError) callbacks.onError(msg.error);
    } catch (e) {
      if (callbacks.onError) callbacks.onError(e);
    }
  };

  ws.onerror = (e) => {
    if (callbacks.onError) callbacks.onError(e);
  };

  ws.onclose = () => {
    isAuthenticated = false;
    if (callbacks.onClose) callbacks.onClose();
  };

  return {
    ws,
    sendAudio: (base64Audio: string) => {
      if (isAuthenticated && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ audio: base64Audio }));
      }
    },
    sendText: (text: string) => {
      if (isAuthenticated && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ text }));
      }
    },
    close: () => ws.close(),
  };
}
