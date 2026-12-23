import 'dotenv/config';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const apiKey = process.env.GEMINI_API_KEY || '';

export const hasGeminiKey = Boolean(apiKey && apiKey.trim().length > 15 && !apiKey.includes('MY_GEMINI_API_KEY'));

export const ai = new GoogleGenAI({
  apiKey: hasGeminiKey ? apiKey : undefined,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Live API (BidiGenerateContent) requires v1beta
export const liveAi = new GoogleGenAI({
  apiKey: hasGeminiKey ? apiKey : undefined,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export const DEFAULT_TEXT_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_TEXT_MODEL = 'gemini-3.5-flash-lite';
export const TERTIARY_TEXT_MODEL = 'gemini-3-flash-preview';
export const DEFAULT_LIVE_MODEL = 'gemini-4-live';

export function extractGeminiError(err: any): { status: number; message: string; retryable: boolean } {
  const raw = String(err?.message || err || 'Gemini request failed');
  const lower = raw.toLowerCase();
  const explicitStatus = Number(err?.status || err?.code);

  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('timed out')) {
    return {
      status: 504,
      message: 'TravelAI took too long to respond. Please try again.',
      retryable: true,
    };
  }
  if (explicitStatus === 429 || lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('rate limit') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'TravelAI rate limit reached. Please wait a moment and try again.',
      retryable: true,
    };
  }
  if (explicitStatus === 503 || lower.includes('503') || lower.includes('unavailable') || lower.includes('overloaded') || lower.includes('high demand')) {
    return {
      status: 503,
      message: 'TravelAI service is temporarily busy. Please try again in a moment.',
      retryable: true,
    };
  }
  if (explicitStatus === 403 || lower.includes('api key') || lower.includes('permission_denied') || lower.includes('leaked')) {
    return {
      status: 403,
      message: 'Gemini API key authentication failed on the server.',
      retryable: false,
    };
  }
  if (explicitStatus === 400 || lower.includes('invalid_argument')) {
    return {
      status: 400,
      message: `Invalid AI request: ${raw.slice(0, 220)}`,
      retryable: false,
    };
  }
  return {
    status: explicitStatus >= 400 && explicitStatus < 600 ? explicitStatus : 502,
    message: raw.slice(0, 260) || 'TravelAI request failed',
    retryable: false,
  };
}

export async function withGeminiRetry<T>(
  fn: (attempt: number) => Promise<T>,
  maxRetries: number = 1
): Promise<T> {
  let lastErr: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn(attempt);
    } catch (err: any) {
      lastErr = err;
      const parsed = extractGeminiError(err);
      if (!parsed.retryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = Math.min(2500, 650 * Math.pow(2, attempt));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

export function parseCleanGeminiJson(raw: string): any | null {
  const text = String(raw || '').trim();
  if (!text) return null;
  const cleaned = text.replace(/```json\s*|```/gi, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const sliced = cleaned
        .slice(firstBrace, lastBrace + 1)
        .replace(/,\s*([}\]])/g, '$1');
      try {
        return JSON.parse(sliced);
      } catch {
        return null;
      }
    }
    return null;
  }
}

const modelCooldownUntil = new Map<string, number>();

export function markModelCooldown(model: string, durationMs: number = 120_000) {
  modelCooldownUntil.set(model, Date.now() + durationMs);
}

export function clearModelCooldown(model: string) {
  modelCooldownUntil.delete(model);
}

export function buildOrderedModelCandidates(primaryModel?: string): string[] {
  const base = Array.from(
    new Set([primaryModel || DEFAULT_TEXT_MODEL, TERTIARY_TEXT_MODEL, FALLBACK_TEXT_MODEL])
  );
  const now = Date.now();
  const healthy = base.filter((m) => (modelCooldownUntil.get(m) || 0) <= now);
  const cooling = base.filter((m) => (modelCooldownUntil.get(m) || 0) > now);
  return [...healthy, ...cooling];
}

export async function generateContentWithModelFallback(options: {
  primaryModel?: string;
  contents: any;
  config: Record<string, any>;
  primaryTimeoutMs: number;
  fallbackTimeoutMs?: number;
  maxTotalMs?: number;
}): Promise<{ response: any; model: string }> {
  const requestedPrimary = options.primaryModel || DEFAULT_TEXT_MODEL;
  const maxTotalMs = Math.max(12_000, options.maxTotalMs ?? 36_000);
  const startedAt = Date.now();
  let lastErr: any = null;

  for (let pass = 0; pass < 2; pass++) {
    const candidates = buildOrderedModelCandidates(requestedPrimary);
    let sawRetryable = false;

    for (let i = 0; i < candidates.length; i++) {
      const elapsed = Date.now() - startedAt;
      const remaining = maxTotalMs - elapsed;
      if (remaining < 2500) break;

      const model = candidates[i];
      const baseTimeout =
        model === requestedPrimary && pass === 0
          ? options.primaryTimeoutMs
          : Math.max(options.primaryTimeoutMs, options.fallbackTimeoutMs || 22000);
      const timeoutMs = Math.min(baseTimeout, Math.max(2500, remaining - 250));

      const cfg: Record<string, any> = { ...options.config };
      if (model.startsWith('gemini-3-flash')) {
        cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
      } else if (!model.startsWith('gemini-4')) {
        delete cfg.thinkingConfig;
      }

      try {
        const response = await ai.models.generateContent({
          model,
          contents: options.contents,
          config: {
            ...cfg,
            abortSignal: AbortSignal.timeout(timeoutMs),
          },
        });
        if (response?.text) {
          clearModelCooldown(model);
          return { response, model };
        }
        lastErr = new Error(`${model} returned an empty response.`);
      } catch (err: any) {
        lastErr = err;
        const parsed = extractGeminiError(err);
        const isNotFound = Number(err?.status || err?.code) === 404 || String(err?.message || '').includes('404');
        if (!parsed.retryable && !isNotFound) {
          throw err;
        }
        if (parsed.retryable) {
          sawRetryable = true;
          const isTimeoutAbort = parsed.status === 504;
          // Cool down stalled primary models or 503/429-overloaded models, but do not ban gemini-3-flash-preview after a single long-itinerary timeout
          if (!isTimeoutAbort || model === requestedPrimary) {
            markModelCooldown(model, isTimeoutAbort ? 120_000 : 90_000);
          }
        }
      }
    }

    if (!sawRetryable || Date.now() - startedAt > maxTotalMs - 8000) {
      break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  throw lastErr || new Error('Gemini request failed');
}
