import crypto from 'node:crypto'
import { getActiveCredentialStoreKind } from './credentialsAuth.ts'
import { hasGeminiKey } from './gemini.ts'
import { getRateLimitStore } from './rateLimit.ts'

export type ReadinessStatus = 'ready' | 'degraded' | 'not_ready'

export interface ReadinessCheckItem {
  ready: boolean
  status: 'ok' | 'warning' | 'error'
  detail: string
  backend?: string
  migrationApplied?: boolean
}

export interface ProductionReadinessReport {
  status: ReadinessStatus
  productionMode: boolean
  ready: boolean
  checks: {
    rateLimitStore: ReadinessCheckItem
    credentialStore: ReadinessCheckItem
    serverSecrets: ReadinessCheckItem
  }
  warnings: string[]
  blockers: string[]
}

export interface PublicReadinessSummary {
  status: ReadinessStatus
  productionMode: boolean
  ready: boolean
}

export interface ReadinessOptions {
  productionMode?: boolean
  probeExternal?: boolean
  env?: NodeJS.ProcessEnv
  rateLimitKind?: 'memory' | 'redis-rest'
  credentialKind?: 'file' | 'redis-rest' | 'postgres-rest'
  geminiConfigured?: boolean
  probeTimeoutMs?: number
}

const DEFAULT_PROBE_TIMEOUT_MS = 2_000
const MIN_PROBE_TIMEOUT_MS = 250
const MAX_PROBE_TIMEOUT_MS = 5_000

function clampTimeout(ms: number | undefined): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return DEFAULT_PROBE_TIMEOUT_MS
  return Math.max(MIN_PROBE_TIMEOUT_MS, Math.min(MAX_PROBE_TIMEOUT_MS, Math.round(ms)))
}

function isHttpUrl(val: string): boolean {
  return val.startsWith('https://') || val.startsWith('http://')
}

interface RedisPipelineProbeResult {
  ok: boolean
  detail: string
}

/**
 * Executes a Redis REST pipeline probe with strict response-body & command-level error validation.
 * Never returns URLs, tokens, headers, raw response bodies, or upstream error messages.
 */
async function executeRedisPipelineProbe(params: {
  url: string
  token: string
  commands: Array<Array<string>>
  validateResults: (results: Array<any>) => boolean
  label: string
  timeoutMs: number
}): Promise<RedisPipelineProbeResult> {
  const { url, token, commands, validateResults, label, timeoutMs } = params
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(timeoutMs),
    })

    if (!res.ok) {
      return {
        ok: false,
        detail: `${label} probe returned HTTP ${res.status}.`,
      }
    }

    let body: unknown
    try {
      body = await res.json()
    } catch {
      return {
        ok: false,
        detail: `${label} probe returned non-JSON response.`,
      }
    }

    if (!Array.isArray(body) || body.length !== commands.length) {
      return {
        ok: false,
        detail: `${label} probe returned an unexpected response shape.`,
      }
    }

    for (const entry of body) {
      if (!entry || typeof entry !== 'object' || 'error' in entry) {
        return {
          ok: false,
          detail: `${label} probe failed with a command-level error.`,
        }
      }
    }

    if (!validateResults(body)) {
      return {
        ok: false,
        detail: `${label} probe failed command verification.`,
      }
    }

    return {
      ok: true,
      detail: `${label} reachable and required operations verified.`,
    }
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
    return {
      ok: false,
      detail: isTimeout ? `${label} probe timed out.` : `${label} is unreachable.`,
    }
  }
}

/**
 * Strips detailed diagnostics for unauthenticated public /api/ready callers.
 */
export function toPublicReadinessSummary(report: ProductionReadinessReport): PublicReadinessSummary {
  return {
    status: report.status,
    productionMode: report.productionMode,
    ready: report.ready,
  }
}

/**
 * Constant-time operational token verification for protected readiness diagnostics.
 */
export function isAuthorizedReadinessRequest(params: {
  authorizationHeader?: string | string[]
  tokenHeader?: string | string[]
  expectedToken?: string
}): boolean {
  const expected = String(
    params.expectedToken !== undefined ? params.expectedToken : process.env.READINESS_ADMIN_TOKEN || ''
  ).trim()
  if (!expected) return false

  let provided = ''
  const authHeader = Array.isArray(params.authorizationHeader)
    ? params.authorizationHeader[0]
    : params.authorizationHeader
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    provided = authHeader.slice(7).trim()
  }
  if (!provided) {
    const tokHeader = Array.isArray(params.tokenHeader) ? params.tokenHeader[0] : params.tokenHeader
    if (typeof tokHeader === 'string') {
      provided = tokHeader.trim()
    }
  }
  if (!provided) return false

  const a = Buffer.from(provided, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  if (a.length !== b.length) {
    // Still perform a dummy comparison to keep timing uniform
    crypto.timingSafeEqual(a, a)
    return false
  }
  return crypto.timingSafeEqual(a, b)
}

/**
 * Evaluates production infrastructure readiness without exposing any secrets, URLs, or credentials.
 * Never claims production readiness when using local-file credential storage or per-instance memory rate limiting.
 */
export async function evaluateProductionReadiness(
  options: ReadinessOptions = {}
): Promise<ProductionReadinessReport> {
  const env = options.env || process.env
  const productionMode =
    options.productionMode ??
    (env.NODE_ENV === 'production' ||
      String(env.REQUIRE_PRODUCTION_READINESS || '').toLowerCase() === 'true')
  const probeExternal = Boolean(options.probeExternal)
  const timeoutMs = clampTimeout(options.probeTimeoutMs)

  const rateLimitKind = options.rateLimitKind ?? getRateLimitStore().kind
  const credentialKind = options.credentialKind ?? getActiveCredentialStoreKind()
  const geminiConfigured = options.geminiConfigured ?? hasGeminiKey

  const warnings: string[] = []
  const blockers: string[] = []

  const recordFailure = (msg: string, backend?: string, extra?: Partial<ReadinessCheckItem>): ReadinessCheckItem => {
    if (productionMode) blockers.push(msg)
    else warnings.push(msg)
    return {
      ready: !productionMode,
      status: productionMode ? 'error' : 'warning',
      backend,
      detail: msg,
      ...extra,
    }
  }

  // 1. Redis / Distributed Rate Limit Readiness (verified independently via PING + SET/INCR/GET/DEL)
  let rateLimitStore: ReadinessCheckItem
  if (rateLimitKind === 'redis-rest') {
    const url = String(env.RATE_LIMIT_REDIS_URL || '').trim()
    const token = String(env.RATE_LIMIT_REDIS_TOKEN || '').trim()
    if (!isHttpUrl(url) || !token) {
      rateLimitStore = recordFailure(
        'Distributed Redis REST rate limiter configuration is incomplete.',
        'redis-rest'
      )
    } else if (probeExternal) {
      const probeKey = `tm:probe:rl:${crypto.randomBytes(8).toString('hex')}`
      const probe = await executeRedisPipelineProbe({
        url,
        token,
        label: 'Rate-limiter Redis store',
        timeoutMs,
        commands: [
          ['PING'],
          ['SET', probeKey, '1', 'PX', '5000'],
          ['INCR', probeKey],
          ['GET', probeKey],
          ['DEL', probeKey],
        ],
        validateResults: (out) =>
          out[0]?.result === 'PONG' &&
          out[1]?.result === 'OK' &&
          Number(out[2]?.result) === 2 &&
          String(out[3]?.result) === '2' &&
          Number(out[4]?.result) === 1,
      })
      if (probe.ok) {
        rateLimitStore = {
          ready: true,
          status: 'ok',
          backend: 'redis-rest',
          detail: probe.detail,
        }
      } else {
        rateLimitStore = recordFailure(probe.detail, 'redis-rest')
      }
    } else {
      rateLimitStore = {
        ready: true,
        status: 'ok',
        backend: 'redis-rest',
        detail: 'Distributed Redis REST rate limiter configured.',
      }
    }
  } else {
    rateLimitStore = recordFailure(
      'Per-instance in-memory rate limiting is active. Configure distributed Redis rate limiting for multi-instance production.',
      'memory'
    )
  }

  // 2. Durable Credential Store Readiness (verified independently from rate limiter)
  let credentialStore: ReadinessCheckItem
  if (credentialKind === 'postgres-rest') {
    const pgUrl = String(env.CREDENTIALS_STORE_URL || env.SUPABASE_URL || '').trim()
    const pgKey = String(
      env.CREDENTIALS_SERVICE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || ''
    ).trim()
    if (!isHttpUrl(pgUrl) || !pgKey) {
      credentialStore = recordFailure(
        'Durable Postgres credential store configuration is incomplete.',
        'postgres-rest',
        { migrationApplied: false }
      )
    } else if (probeExternal) {
      try {
        const res = await fetch(
          `${pgUrl.replace(/\/+$/, '')}/rest/v1/username_credentials?select=uid&limit=0`,
          {
            method: 'GET',
            headers: {
              apikey: pgKey,
              Authorization: `Bearer ${pgKey}`,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(timeoutMs),
          }
        )
        if (res.ok) {
          credentialStore = {
            ready: true,
            status: 'ok',
            backend: 'postgres-rest',
            migrationApplied: true,
            detail: 'Durable Postgres credential store reachable and migration verified.',
          }
        } else {
          const msg =
            res.status === 404
              ? 'Postgres credential store migration is missing.'
              : `Postgres credential store check returned HTTP ${res.status}.`
          credentialStore = recordFailure(msg, 'postgres-rest', { migrationApplied: false })
        }
      } catch (err: any) {
        const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
        credentialStore = recordFailure(
          isTimeout ? 'Postgres credential store probe timed out.' : 'Postgres credential store is unreachable.',
          'postgres-rest',
          { migrationApplied: false }
        )
      }
    } else {
      credentialStore = {
        ready: true,
        status: 'ok',
        backend: 'postgres-rest',
        detail: 'Durable Postgres credential store configured.',
      }
    }
  } else if (credentialKind === 'redis-rest') {
    const rUrl = String(env.CREDENTIALS_REDIS_URL || env.RATE_LIMIT_REDIS_URL || '').trim()
    const rTok = String(env.CREDENTIALS_REDIS_TOKEN || env.RATE_LIMIT_REDIS_TOKEN || '').trim()
    if (!isHttpUrl(rUrl) || !rTok) {
      credentialStore = recordFailure(
        'Durable Redis REST credential store configuration is incomplete.',
        'redis-rest'
      )
    } else if (probeExternal) {
      // Independently verify required credential operations (PING + SET/GET/DEL), never relying on PING alone.
      const probeKey = `tm:probe:cred:${crypto.randomBytes(8).toString('hex')}`
      const probeVal = `probe_${crypto.randomBytes(4).toString('hex')}`
      const probe = await executeRedisPipelineProbe({
        url: rUrl,
        token: rTok,
        label: 'Credential-store Redis backend',
        timeoutMs,
        commands: [
          ['PING'],
          ['SET', probeKey, probeVal, 'PX', '5000'],
          ['GET', probeKey],
          ['DEL', probeKey],
        ],
        validateResults: (out) =>
          out[0]?.result === 'PONG' &&
          out[1]?.result === 'OK' &&
          out[2]?.result === probeVal &&
          Number(out[3]?.result) === 1,
      })
      if (probe.ok) {
        credentialStore = {
          ready: true,
          status: 'ok',
          backend: 'redis-rest',
          detail: probe.detail,
        }
      } else {
        credentialStore = recordFailure(probe.detail, 'redis-rest')
      }
    } else {
      credentialStore = {
        ready: true,
        status: 'ok',
        backend: 'redis-rest',
        detail: 'Durable Redis REST credential store configured.',
      }
    }
  } else {
    credentialStore = recordFailure(
      'Ephemeral local-file credential storage is active. Configure durable Postgres or Redis credential storage for production.',
      'file'
    )
  }

  // 3. Required Server Secrets Check (presence boolean only — never logs values)
  let serverSecrets: ReadinessCheckItem
  if (geminiConfigured) {
    serverSecrets = {
      ready: true,
      status: 'ok',
      detail: 'Required server-side AI key is configured.',
    }
  } else {
    serverSecrets = recordFailure(
      'Server-side AI key is missing; AI endpoints will be unavailable.'
    )
  }

  const ready = blockers.length === 0
  const status: ReadinessStatus =
    blockers.length > 0 ? 'not_ready' : warnings.length > 0 ? 'degraded' : 'ready'

  return {
    status,
    productionMode,
    ready,
    checks: {
      rateLimitStore,
      credentialStore,
      serverSecrets,
    },
    warnings,
    blockers,
  }
}
