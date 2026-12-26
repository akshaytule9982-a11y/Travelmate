import crypto from 'node:crypto'
import {
  SAFE_REPORT_ID_PATTERN,
  type EnforcementStatus,
  type ReportContextType,
} from '../src/lib/safetyConstants.ts'
import { loadFirebaseAppletConfig } from './firebaseAuth.ts'

const FIRESTORE_ADMIN_TIMEOUT_MS = 6_000
const METADATA_TOKEN_URL =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token'

export type EnforcementSupportedType = 'post' | 'reel' | 'comment' | 'story'

export interface ResolvedContentTarget {
  supported: true
  targetType: EnforcementSupportedType
  documentPath: string
  ownerFields: ReadonlyArray<string>
  expectedItemTypes?: ReadonlyArray<string>
}

export interface UnsupportedContentTarget {
  supported: false
  code: 'UNSUPPORTED_TARGET_TYPE' | 'INVALID_TARGET_ID' | 'PRIVATE_CONTENT_BLOCKED'
  message: string
}

export interface ContentRemovalRequest {
  reportId: string
  caseRef: string
  actionId: string
  actorUid: string
  targetUid: string
  targetType: ReportContextType
  targetId: string
  contextId: string
  reason: string
}

export interface ContentRemovalResult {
  status: EnforcementStatus
  executed: boolean
  alreadyRemoved?: boolean
  upstreamPath: string | null
  errorCode: string | null
  errorMessage: string | null
  executedAtIso: string | null
}

export interface ContentRemovalExecutor {
  readonly kind: 'unconfigured' | 'firestore-adc-rest' | 'custom'
  removeContent(request: ContentRemovalRequest): Promise<ContentRemovalResult>
}

const ENFORCEMENT_ID_PATTERN = SAFE_REPORT_ID_PATTERN

function isSafeDocId(value: string): boolean {
  if (!value || !ENFORCEMENT_ID_PATTERN.test(value)) return false
  if (value.includes('..') || value.includes('/') || value.includes('\\')) return false
  return true
}

/**
 * Resolves a moderation target to its exact canonical Firestore document path
 * matching firestore.rules. Explicitly forbids private message body access or
 * arbitrary collection paths.
 */
export function resolveEnforcementTarget(params: {
  targetType: ReportContextType
  targetId: string
  contextId: string
}): ResolvedContentTarget | UnsupportedContentTarget {
  const { targetType } = params
  const targetId = String(params.targetId || '').trim()
  const contextId = String(params.contextId || '').trim()

  if (targetType === 'message') {
    return {
      supported: false,
      code: 'PRIVATE_CONTENT_BLOCKED',
      message:
        'Private direct messages are never fetched or deleted automatically by this enforcement executor.',
    }
  }

  if (targetType === 'user' || targetType === 'call') {
    return {
      supported: false,
      code: 'UNSUPPORTED_TARGET_TYPE',
      message: `Content removal is not supported for target type "${targetType}".`,
    }
  }

  if (!isSafeDocId(targetId)) {
    return {
      supported: false,
      code: 'INVALID_TARGET_ID',
      message: 'Target content identifier failed safety validation.',
    }
  }

  if (targetType === 'post') {
    return {
      supported: true,
      targetType: 'post',
      documentPath: `sharedFeed/${targetId}`,
      ownerFields: ['authorUid', 'authorId'],
      expectedItemTypes: ['post', 'completed_trip'],
    }
  }

  if (targetType === 'reel') {
    return {
      supported: true,
      targetType: 'reel',
      documentPath: `sharedFeed/${targetId}`,
      ownerFields: ['authorUid', 'authorId'],
      expectedItemTypes: ['reel'],
    }
  }

  if (targetType === 'comment') {
    if (!isSafeDocId(contextId)) {
      return {
        supported: false,
        code: 'INVALID_TARGET_ID',
        message: 'Valid parent feed item ID is required to remove a comment.',
      }
    }
    return {
      supported: true,
      targetType: 'comment',
      documentPath: `sharedFeed/${contextId}/comments/${targetId}`,
      ownerFields: ['authorUid', 'authorId'],
    }
  }

  if (targetType === 'story') {
    return {
      supported: true,
      targetType: 'story',
      documentPath: `stories/${targetId}`,
      ownerFields: ['ownerUid'],
    }
  }

  return {
    supported: false,
    code: 'UNSUPPORTED_TARGET_TYPE',
    message: `Unsupported content type "${String(targetType)}".`,
  }
}

export function computeEnforcementIdempotencyKey(params: {
  reportId: string
  targetType: ReportContextType
  targetId: string
  contextId: string
}): string {
  return crypto
    .createHash('sha256')
    .update(`remove_content|${params.reportId}|${params.targetType}|${params.targetId}|${params.contextId}`)
    .digest('hex')
}

function readStringField(fields: Record<string, any> | undefined, key: string): string {
  const val = fields?.[key]?.stringValue
  return typeof val === 'string' ? val.trim() : ''
}

function sanitizeUpstreamMessage(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 220)
}

/**
 * Truthful default executor used when privileged Firestore Admin IAM enforcement
 * is not explicitly enabled on a user-owned IAM-configured GCP project.
 * Never claims content deletion succeeded.
 */
export class UnconfiguredContentRemovalExecutor implements ContentRemovalExecutor {
  readonly kind = 'unconfigured' as const

  async removeContent(request: ContentRemovalRequest): Promise<ContentRemovalResult> {
    const resolved = resolveEnforcementTarget({
      targetType: request.targetType,
      targetId: request.targetId,
      contextId: request.contextId,
    })

    if (!resolved.supported) {
      return {
        status: 'failed',
        executed: false,
        upstreamPath: null,
        errorCode: resolved.code,
        errorMessage: resolved.message,
        executedAtIso: null,
      }
    }

    return {
      status: 'pending',
      executed: false,
      upstreamPath: resolved.documentPath,
      errorCode: 'IAM_UNAVAILABLE',
      errorMessage:
        'Upstream Firestore deletion is pending: enable ENABLE_FIRESTORE_CONTENT_ENFORCEMENT=true on a user-owned IAM-configured project with Cloud Run/ADC Firestore datastore permissions.',
      executedAtIso: null,
    }
  }
}

export type AccessTokenProvider = () => Promise<string | null>

async function fetchMetadataAccessToken(): Promise<string | null> {
  // Check explicit server-injected short-lived token (e.g., CI/workload identity), never static JSON keys.
  const explicitToken = String(process.env.FIRESTORE_ADMIN_ACCESS_TOKEN || '').trim()
  if (explicitToken) {
    return explicitToken
  }
  try {
    const res = await fetch(METADATA_TOKEN_URL, {
      method: 'GET',
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(2_000),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => null)) as { access_token?: unknown } | null
    return typeof data?.access_token === 'string' && data.access_token.trim()
      ? data.access_token.trim()
      : null
  } catch {
    return null
  }
}

/**
 * Authorized backend Firestore REST enforcement executor using Application Default
 * Credentials (GCP Metadata server / workload identity token).
 *
 * Safety invariants:
 * 1. Only resolves canonical paths (`sharedFeed/{id}`, `sharedFeed/{id}/comments/{cid}`, `stories/{id}`).
 * 2. Reads target document first and verifies owner UID strictly matches `request.targetUid`
 *    and `itemType` matches when applicable — never deletes unrelated content.
 * 3. Idempotent: if document already absent (404), reports `executed` with `alreadyRemoved: true`.
 * 4. Uses `currentDocument.updateTime` precondition on DELETE so concurrent mutations cannot
 *    accidentally delete a mismatched replacement document.
 * 5. Never fabricates success on HTTP 401/403/5xx/network failures.
 */
export class FirestoreAdminRestContentRemovalExecutor implements ContentRemovalExecutor {
  readonly kind = 'firestore-adc-rest' as const
  private readonly projectId: string
  private readonly databaseId: string
  private readonly getAccessToken: AccessTokenProvider
  private readonly apiBaseUrl: string

  constructor(options?: {
    projectId?: string
    databaseId?: string
    getAccessToken?: AccessTokenProvider
    apiBaseUrl?: string
  }) {
    const cfg = loadFirebaseAppletConfig()
    this.projectId = (options?.projectId || cfg.projectId || '').trim()
    this.databaseId = (options?.databaseId || cfg.firestoreDatabaseId || '(default)').trim()
    this.getAccessToken = options?.getAccessToken || fetchMetadataAccessToken
    this.apiBaseUrl = (options?.apiBaseUrl || 'https://firestore.googleapis.com').replace(/\/+$/, '')
  }

  private buildDocUrl(documentPath: string): string {
    const safeSegments = documentPath
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/')
    return (
      `${this.apiBaseUrl}/v1/projects/${encodeURIComponent(this.projectId)}` +
      `/databases/${encodeURIComponent(this.databaseId)}/documents/${safeSegments}`
    )
  }

  async removeContent(request: ContentRemovalRequest): Promise<ContentRemovalResult> {
    const resolved = resolveEnforcementTarget({
      targetType: request.targetType,
      targetId: request.targetId,
      contextId: request.contextId,
    })

    if (!resolved.supported) {
      return {
        status: 'failed',
        executed: false,
        upstreamPath: null,
        errorCode: resolved.code,
        errorMessage: resolved.message,
        executedAtIso: null,
      }
    }

    if (!this.projectId) {
      return {
        status: 'pending',
        executed: false,
        upstreamPath: resolved.documentPath,
        errorCode: 'PROJECT_NOT_CONFIGURED',
        errorMessage: 'Firebase project ID is not configured for backend content enforcement.',
        executedAtIso: null,
      }
    }

    let accessToken: string | null = null
    try {
      accessToken = await this.getAccessToken()
    } catch {
      accessToken = null
    }
    if (!accessToken) {
      return {
        status: 'pending',
        executed: false,
        upstreamPath: resolved.documentPath,
        errorCode: 'IAM_UNAVAILABLE',
        errorMessage:
          'Workload Identity / Application Default Credentials access token is unavailable in this environment.',
        executedAtIso: null,
      }
    }

    const docUrl = this.buildDocUrl(resolved.documentPath)
    const authHeaders = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    }

    try {
      // Step 1: Fetch target document to confirm existence, type, and exact ownership.
      const getRes = await fetch(docUrl, {
        method: 'GET',
        headers: authHeaders,
        signal: AbortSignal.timeout(FIRESTORE_ADMIN_TIMEOUT_MS),
      })

      if (getRes.status === 404) {
        return {
          status: 'executed',
          executed: true,
          alreadyRemoved: true,
          upstreamPath: resolved.documentPath,
          errorCode: null,
          errorMessage: null,
          executedAtIso: new Date().toISOString(),
        }
      }

      if (getRes.status === 401 || getRes.status === 403) {
        return {
          status: 'pending',
          executed: false,
          upstreamPath: resolved.documentPath,
          errorCode: 'IAM_PERMISSION_DENIED',
          errorMessage: `Backend credential lacks Firestore permission (HTTP ${getRes.status}).`,
          executedAtIso: null,
        }
      }

      if (!getRes.ok) {
        return {
          status: 'failed',
          executed: false,
          upstreamPath: resolved.documentPath,
          errorCode: `UPSTREAM_HTTP_${getRes.status}`,
          errorMessage: sanitizeUpstreamMessage(`Failed to inspect target content (HTTP ${getRes.status}).`),
          executedAtIso: null,
        }
      }

      const docJson = (await getRes.json().catch(() => null)) as {
        fields?: Record<string, any>
        updateTime?: string
      } | null
      const fields = docJson?.fields

      let docOwner = ''
      for (const field of resolved.ownerFields) {
        const candidate = readStringField(fields, field)
        if (candidate) {
          docOwner = candidate
          break
        }
      }

      if (!docOwner || docOwner !== request.targetUid) {
        return {
          status: 'failed',
          executed: false,
          upstreamPath: resolved.documentPath,
          errorCode: 'OWNERSHIP_MISMATCH',
          errorMessage:
            'Refused to delete content because target document owner does not match the reported user.',
          executedAtIso: null,
        }
      }

      if (resolved.expectedItemTypes && resolved.expectedItemTypes.length > 0) {
        const actualItemType = readStringField(fields, 'itemType')
        if (actualItemType && !resolved.expectedItemTypes.includes(actualItemType)) {
          return {
            status: 'failed',
            executed: false,
            upstreamPath: resolved.documentPath,
            errorCode: 'TARGET_TYPE_MISMATCH',
            errorMessage: `Refused to delete content because item type "${sanitizeUpstreamMessage(actualItemType)}" does not match report type "${resolved.targetType}".`,
            executedAtIso: null,
          }
        }
      }

      // Step 2: Execute idempotent conditional DELETE using updateTime precondition when available.
      const deleteUrl =
        typeof docJson?.updateTime === 'string' && docJson.updateTime
          ? `${docUrl}?currentDocument.updateTime=${encodeURIComponent(docJson.updateTime)}`
          : docUrl

      const delRes = await fetch(deleteUrl, {
        method: 'DELETE',
        headers: authHeaders,
        signal: AbortSignal.timeout(FIRESTORE_ADMIN_TIMEOUT_MS),
      })

      if (delRes.status === 404) {
        return {
          status: 'executed',
          executed: true,
          alreadyRemoved: true,
          upstreamPath: resolved.documentPath,
          errorCode: null,
          errorMessage: null,
          executedAtIso: new Date().toISOString(),
        }
      }

      if (delRes.status === 401 || delRes.status === 403) {
        return {
          status: 'pending',
          executed: false,
          upstreamPath: resolved.documentPath,
          errorCode: 'IAM_PERMISSION_DENIED',
          errorMessage: `Backend credential lacks Firestore delete permission (HTTP ${delRes.status}).`,
          executedAtIso: null,
        }
      }

      if (!delRes.ok) {
        return {
          status: 'failed',
          executed: false,
          upstreamPath: resolved.documentPath,
          errorCode: `DELETE_HTTP_${delRes.status}`,
          errorMessage: sanitizeUpstreamMessage(`Upstream content deletion failed (HTTP ${delRes.status}).`),
          executedAtIso: null,
        }
      }

      return {
        status: 'executed',
        executed: true,
        alreadyRemoved: false,
        upstreamPath: resolved.documentPath,
        errorCode: null,
        errorMessage: null,
        executedAtIso: new Date().toISOString(),
      }
    } catch (err: any) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError'
      return {
        status: 'failed',
        executed: false,
        upstreamPath: resolved.documentPath,
        errorCode: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK_ERROR',
        errorMessage: isTimeout
          ? 'Upstream Firestore request timed out during enforcement.'
          : 'Network error communicating with Firestore during enforcement.',
        executedAtIso: null,
      }
    }
  }
}

export function createDefaultContentRemovalExecutor(): ContentRemovalExecutor {
  const enabled = String(process.env.ENABLE_FIRESTORE_CONTENT_ENFORCEMENT || '').trim().toLowerCase() === 'true'
  if (enabled) {
    return new FirestoreAdminRestContentRemovalExecutor()
  }
  return new UnconfiguredContentRemovalExecutor()
}
