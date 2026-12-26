import type express from 'express'

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  resetAt: number
  retryAfterSec: number
  degraded?: boolean
  serviceUnavailable?: boolean
}

export interface RateLimitStore {
  readonly kind: 'memory' | 'redis-rest'
  increment(key: string, windowMs: number, limit: number): Promise<RateLimitResult>
  peek?(key: string, limit: number, windowMs?: number): Promise<RateLimitResult>
  delete?(key: string, windowMs?: number): Promise<void>
  clear?(): Promise<void>
}

interface MemoryBucket {
  count: number
  resetAt: number
}

/**
 * Bounded in-memory fixed-window store with automatic expiry pruning.
 * Safe default for single-instance runtimes.
 */
export class InMemoryRateLimitStore implements RateLimitStore {
  readonly kind = 'memory' as const
  private readonly buckets = new Map<string, MemoryBucket>()
  private readonly maxKeys: number

  constructor(maxKeys = 10_000) {
    this.maxKeys = Math.max(100, maxKeys)
  }

  private prune(now: number): void {
    if (this.buckets.size < this.maxKeys) return
    for (const [k, v] of this.buckets.entries()) {
      if (v.resetAt <= now) this.buckets.delete(k)
    }
    while (this.buckets.size >= this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value
      if (oldestKey === undefined) break
      this.buckets.delete(oldestKey)
    }
  }

  async increment(key: string, windowMs: number, limit: number): Promise<RateLimitResult> {
    const now = Date.now()
    const existing = this.buckets.get(key)
    if (!existing || existing.resetAt <= now) {
      this.prune(now)
      const resetAt = now + windowMs
      this.buckets.set(key, { count: 1, resetAt })
      const allowed = 1 <= limit
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - 1),
        resetAt,
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil(windowMs / 1000)),
      }
    }
    existing.count += 1
    const allowed = existing.count <= limit
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    }
  }

  async peek(key: string, limit: number): Promise<RateLimitResult> {
    const now = Date.now()
    const existing = this.buckets.get(key)
    if (!existing || existing.resetAt <= now) {
      return { allowed: true, limit, remaining: limit, resetAt: now, retryAfterSec: 0 }
    }
    const allowed = existing.count < limit
    return {
      allowed,
      limit,
      remaining: Math.max(0, limit - existing.count),
      resetAt: existing.resetAt,
      retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    }
  }

  async delete(key: string): Promise<void> {
    this.buckets.delete(key)
  }

  async clear(): Promise<void> {
    this.buckets.clear()
  }
}

const CRITICAL_DEGRADED_PREFIXES = [
  'auth_fail_',
  'live_ticket_',
  'live_session_',
  'ai_user',
  'ai_ip',
  'ai_guest_ip',
  'reports_user_',
  'admin_mod',
]

function isCriticalRateLimitKey(key: string): boolean {
  return CRITICAL_DEGRADED_PREFIXES.some((prefix) => key.startsWith(prefix))
}

/**
 * Optional Redis-compatible HTTP REST store (e.g. Upstash Redis) for multi-instance deployments.
 * On Redis failure, enforces a stricter degraded local cap (default 50% for critical auth/live/AI routes)
 * instead of silently weakening abuse protection to full per-instance quotas.
 */
export class RedisRestRateLimitStore implements RateLimitStore {
  readonly kind = 'redis-rest' as const
  private readonly baseUrl: string
  private readonly token: string
  private readonly fallback: InMemoryRateLimitStore
  private readonly degradedFactor: number
  private readonly failClosedInProduction: boolean
  private lastWarnAtMs = 0
  private degradedCalls = 0
  private totalCalls = 0

  constructor(
    baseUrl: string,
    token: string,
    fallback = new InMemoryRateLimitStore(),
    options?: { degradedFactor?: number; failClosedInProduction?: boolean }
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '')
    this.token = token
    this.fallback = fallback
    const rawFactor = options?.degradedFactor ?? 0.5
    this.degradedFactor = Math.min(1, Math.max(0.1, rawFactor))
    this.failClosedInProduction =
      options?.failClosedInProduction ??
      (process.env.NODE_ENV === 'production' ||
        String(process.env.REQUIRE_PRODUCTION_READINESS || '').toLowerCase() === 'true')
  }

  getStats(): {
    totalCalls: number
    degradedCalls: number
    degradedFactor: number
    failClosedInProduction: boolean
  } {
    return {
      totalCalls: this.totalCalls,
      degradedCalls: this.degradedCalls,
      degradedFactor: this.degradedFactor,
      failClosedInProduction: this.failClosedInProduction,
    }
  }

  private effectiveFallbackLimit(key: string, limit: number): number {
    if (!isCriticalRateLimitKey(key)) return limit
    return Math.max(1, Math.floor(limit * this.degradedFactor))
  }

  private logDegraded(failClosed: boolean): void {
    this.degradedCalls += 1
    const now = Date.now()
    if (now - this.lastWarnAtMs >= 30_000) {
      this.lastWarnAtMs = now
      console.warn(
        failClosed
          ? '[rate-limit] Redis REST unavailable in production; failing closed (503) for critical routes.'
          : '[rate-limit] Redis REST unavailable; enforcing stricter local fallback quotas.'
      )
    }
  }

  private async pipeline(commands: Array<Array<string | number>>): Promise<any[]> {
    const res = await fetch(`${this.baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(1500),
    })
    if (!res.ok) throw new Error(`Redis REST HTTP ${res.status}`)
    const data = await res.json()
    if (!Array.isArray(data) || data.length !== commands.length) {
      throw new Error('Invalid Redis REST response shape')
    }
    for (const entry of data) {
      if (!entry || typeof entry !== 'object' || 'error' in entry) {
        throw new Error('Redis REST command-level error')
      }
    }
    return data
  }

  private async command(args: Array<string | number>): Promise<any> {
    const data = await this.pipeline([args])
    return data[0]?.result
  }

  async increment(key: string, windowMs: number, limit: number): Promise<RateLimitResult> {
    this.totalCalls += 1
    const now = Date.now()
    const windowId = Math.floor(now / windowMs)
    const bucketKey = `tm:rl:${key}:${windowId}`
    const ttlSec = Math.max(2, Math.ceil(windowMs / 1000) + 1)
    try {
      const payload = await this.pipeline([
        ['INCR', bucketKey],
        ['EXPIRE', bucketKey, ttlSec, 'NX'],
      ])
      const rawCount = Number(payload?.[0]?.result)
      if (!Number.isFinite(rawCount) || rawCount < 1) {
        throw new Error('Invalid Redis INCR count')
      }
      const count = Math.floor(rawCount)
      const resetAt = (windowId + 1) * windowMs
      const allowed = count <= limit
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - count),
        resetAt,
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)),
        degraded: false,
      }
    } catch {
      const shouldFailClosed = this.failClosedInProduction && isCriticalRateLimitKey(key)
      this.logDegraded(shouldFailClosed)
      if (shouldFailClosed) {
        return {
          allowed: false,
          limit,
          remaining: 0,
          resetAt: now + 15_000,
          retryAfterSec: 15,
          degraded: true,
          serviceUnavailable: true,
        }
      }
      const strictLimit = this.effectiveFallbackLimit(key, limit)
      const res = await this.fallback.increment(key, windowMs, strictLimit)
      return { ...res, degraded: true }
    }
  }

  async peek(key: string, limit: number, windowMs = 60_000): Promise<RateLimitResult> {
    this.totalCalls += 1
    const now = Date.now()
    const windowId = Math.floor(now / windowMs)
    const bucketKey = `tm:rl:${key}:${windowId}`
    try {
      const raw = await this.command(['GET', bucketKey])
      const count = raw === null || raw === undefined ? 0 : Number(raw)
      if (!Number.isFinite(count) || count < 0) {
        throw new Error('Invalid Redis GET count')
      }
      const resetAt = (windowId + 1) * windowMs
      const allowed = count < limit
      return {
        allowed,
        limit,
        remaining: Math.max(0, limit - count),
        resetAt,
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((resetAt - now) / 1000)),
        degraded: false,
      }
    } catch {
      const shouldFailClosed = this.failClosedInProduction && isCriticalRateLimitKey(key)
      this.logDegraded(shouldFailClosed)
      if (shouldFailClosed) {
        return {
          allowed: false,
          limit,
          remaining: 0,
          resetAt: now + 15_000,
          retryAfterSec: 15,
          degraded: true,
          serviceUnavailable: true,
        }
      }
      const strictLimit = this.effectiveFallbackLimit(key, limit)
      const res = await this.fallback.peek(key, strictLimit)
      return { ...res, degraded: true }
    }
  }

  async delete(key: string, windowMs = 60_000): Promise<void> {
    const windowId = Math.floor(Date.now() / windowMs)
    await this.command(['DEL', `tm:rl:${key}:${windowId}`]).catch(() => {})
    await this.fallback.delete(key)
  }
}

function readEnvInt(name: string, fallback: number, min = 1, max = 100_000): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.round(parsed)))
}

export interface RateLimitPolicy {
  name: string
  limit: number
  windowMs: number
}

export const RATE_LIMIT_POLICIES = {
  aiAuthUser: (): RateLimitPolicy => ({
    name: 'ai_user',
    limit: readEnvInt('RATE_LIMIT_AI_USER_PER_MIN', 40, 5, 500),
    windowMs: 60_000,
  }),
  aiAuthIp: (): RateLimitPolicy => ({
    name: 'ai_ip',
    limit: readEnvInt('RATE_LIMIT_AI_IP_PER_MIN', 80, 10, 1000),
    windowMs: 60_000,
  }),
  aiGuestIp: (): RateLimitPolicy => ({
    name: 'ai_guest_ip',
    limit: readEnvInt('RATE_LIMIT_AI_GUEST_PER_MIN', 10, 1, 120),
    windowMs: 60_000,
  }),
  liveTicketUser: (): RateLimitPolicy => ({
    name: 'live_ticket_user',
    limit: readEnvInt('RATE_LIMIT_LIVE_TICKET_PER_HOUR', 30, 2, 500),
    windowMs: 60 * 60_000,
  }),
  liveTicketIp: (): RateLimitPolicy => ({
    name: 'live_ticket_ip',
    limit: readEnvInt('RATE_LIMIT_LIVE_TICKET_IP_PER_HOUR', 60, 5, 1000),
    windowMs: 60 * 60_000,
  }),
  liveSessionsPerHour: (): RateLimitPolicy => ({
    name: 'live_session_user',
    limit: readEnvInt('RATE_LIMIT_LIVE_SESSIONS_PER_HOUR', 20, 1, 200),
    windowMs: 60 * 60_000,
  }),
  liveMessagesPerMin: (): RateLimitPolicy => ({
    name: 'live_msg_user',
    limit: readEnvInt('RATE_LIMIT_LIVE_MSGS_PER_MIN', 1800, 30, 10_000),
    windowMs: 60_000,
  }),
  chatEventsPerMin: (): RateLimitPolicy => ({
    name: 'chat_event_user',
    limit: readEnvInt('RATE_LIMIT_CHAT_EVENTS_PER_MIN', 120, 10, 2000),
    windowMs: 60_000,
  }),
  musicProxy: (): RateLimitPolicy => ({
    name: 'music_proxy',
    limit: readEnvInt('RATE_LIMIT_MUSIC_PER_MIN', 120, 10, 1000),
    windowMs: 60_000,
  }),
  musicStream: (): RateLimitPolicy => ({
    name: 'music_stream',
    limit: readEnvInt('RATE_LIMIT_MUSIC_STREAM_PER_MIN', 180, 20, 2000),
    windowMs: 60_000,
  }),
  searchProxy: (): RateLimitPolicy => ({
    name: 'search_proxy',
    limit: readEnvInt('RATE_LIMIT_SEARCH_PER_MIN', 90, 10, 1000),
    windowMs: 60_000,
  }),
  navRoute: (): RateLimitPolicy => ({
    name: 'nav_route',
    limit: readEnvInt('RATE_LIMIT_NAV_ROUTE_PER_MIN', 90, 10, 1000),
    windowMs: 60_000,
  }),
  navGeo: (): RateLimitPolicy => ({
    name: 'nav_geo',
    limit: readEnvInt('RATE_LIMIT_NAV_GEO_PER_MIN', 120, 10, 1000),
    windowMs: 60_000,
  }),
  authAttemptUser: (): RateLimitPolicy => ({
    name: 'auth_fail_user',
    limit: readEnvInt('RATE_LIMIT_AUTH_FAIL_USER', 10, 3, 100),
    windowMs: readEnvInt('RATE_LIMIT_AUTH_WINDOW_MS', 5 * 60_000, 30_000, 3600_000),
  }),
  authAttemptIp: (): RateLimitPolicy => ({
    name: 'auth_fail_ip',
    limit: readEnvInt('RATE_LIMIT_AUTH_FAIL_IP', 40, 5, 500),
    windowMs: readEnvInt('RATE_LIMIT_AUTH_WINDOW_MS', 5 * 60_000, 30_000, 3600_000),
  }),
  reportsPerHour: (): RateLimitPolicy => ({
    name: 'reports_user_hour',
    limit: readEnvInt('RATE_LIMIT_REPORTS_PER_HOUR', 10, 1, 200),
    windowMs: 60 * 60_000,
  }),
  reportsPerDay: (): RateLimitPolicy => ({
    name: 'reports_user_day',
    limit: readEnvInt('RATE_LIMIT_REPORTS_PER_DAY', 30, 3, 500),
    windowMs: 24 * 60 * 60_000,
  }),
  adminModeration: (): RateLimitPolicy => ({
    name: 'admin_mod_user',
    limit: readEnvInt('RATE_LIMIT_ADMIN_MOD_PER_MIN', 120, 10, 1000),
    windowMs: 60_000,
  }),
}

function buildDefaultStore(): RateLimitStore {
  const redisUrl = String(process.env.RATE_LIMIT_REDIS_URL || '').trim()
  const redisToken = String(process.env.RATE_LIMIT_REDIS_TOKEN || '').trim()
  if (redisUrl && redisToken && redisUrl.startsWith('https://')) {
    return new RedisRestRateLimitStore(redisUrl, redisToken)
  }
  return new InMemoryRateLimitStore()
}

let activeStore: RateLimitStore = buildDefaultStore()

export function getRateLimitStore(): RateLimitStore {
  return activeStore
}

export function setRateLimitStore(store: RateLimitStore): void {
  activeStore = store
}

export function resetDefaultRateLimitStore(): void {
  activeStore = new InMemoryRateLimitStore()
}

export function getClientIp(req: express.Request): string {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown').trim()
  return ip.slice(0, 128) || 'unknown'
}

export async function consumeRateLimit(
  policy: RateLimitPolicy,
  subjectKey: string
): Promise<RateLimitResult> {
  const safeKey = `${policy.name}:${String(subjectKey || 'unknown').slice(0, 180)}`
  return activeStore.increment(safeKey, policy.windowMs, policy.limit)
}

export function applyRateLimitHeaders(res: express.Response, result: RateLimitResult): void {
  res.setHeader('X-RateLimit-Limit', String(result.limit))
  res.setHeader('X-RateLimit-Remaining', String(result.remaining))
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)))
  if (!result.allowed) {
    res.setHeader('Retry-After', String(result.retryAfterSec))
  }
}

export async function enforceHttpRateLimit(
  req: express.Request,
  res: express.Response,
  checks: Array<{ policy: RateLimitPolicy; key: string }>,
  errorPrefix = 'Too many requests.'
): Promise<boolean> {
  for (const check of checks) {
    const result = await consumeRateLimit(check.policy, check.key)
    applyRateLimitHeaders(res, result)
    if (!result.allowed) {
      if (result.serviceUnavailable) {
        res.status(503).json({
          code: 'RATE_LIMIT_UNAVAILABLE',
          error: 'Rate-limiting service is temporarily unavailable. Please retry shortly.',
          retryAfterSec: result.retryAfterSec,
          retryable: true,
        })
        return false
      }
      res.status(429).json({
        code: 'RATE_LIMITED',
        error: `${errorPrefix} Please wait ${result.retryAfterSec}s and try again.`,
        retryAfterSec: result.retryAfterSec,
      })
      return false
    }
  }
  return true
}
