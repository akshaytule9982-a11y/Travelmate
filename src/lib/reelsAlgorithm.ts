import type { CreatedReel, ReelCategory } from './createStore'

const STORAGE_PREFIX = 'travelmate_reels_behavior_v1_'

export type ReelEngagementType =
  | 'like'
  | 'unlike'
  | 'save'
  | 'unsave'
  | 'comment'
  | 'share'
  | 'follow'
  | 'unfollow'
  | 'profile_visit'
  | 'audio_listen'

export interface ReelTelemetry {
  impressions: number
  watchMs: number
  maxProgressPct: number
  completions: number
  replays: number
  liked: boolean
  saved: boolean
  commented: boolean
  shared: boolean
  skippedCount: number
  notInterested: boolean
  lastSeenAt: number
}

export interface ReelsBehaviorProfile {
  categoryAffinity: Record<string, number>
  tagAffinity: Record<string, number>
  creatorAffinity: Record<string, number>
  musicAffinity: Record<string, number>
  reelHistory: Record<string, ReelTelemetry>
  totalInteractions: number
  updatedAt: number
}

export interface RankedReelItem {
  reel: CreatedReel
  score: number
  reason: string
  matchTags: string[]
}

const DEFAULT_PROFILE = (): ReelsBehaviorProfile => ({
  categoryAffinity: {},
  tagAffinity: {},
  creatorAffinity: {},
  musicAffinity: {},
  reelHistory: {},
  totalInteractions: 0,
  updatedAt: Date.now(),
})

function storageKey(userId?: string): string {
  const safe = String(userId || 'guest')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
  return `${STORAGE_PREFIX}${safe || 'guest'}`
}

export function loadBehaviorProfile(userId?: string): ReelsBehaviorProfile {
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return DEFAULT_PROFILE()
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return DEFAULT_PROFILE()
    return {
      categoryAffinity: parsed.categoryAffinity && typeof parsed.categoryAffinity === 'object' ? parsed.categoryAffinity : {},
      tagAffinity: parsed.tagAffinity && typeof parsed.tagAffinity === 'object' ? parsed.tagAffinity : {},
      creatorAffinity: parsed.creatorAffinity && typeof parsed.creatorAffinity === 'object' ? parsed.creatorAffinity : {},
      musicAffinity: parsed.musicAffinity && typeof parsed.musicAffinity === 'object' ? parsed.musicAffinity : {},
      reelHistory: parsed.reelHistory && typeof parsed.reelHistory === 'object' ? parsed.reelHistory : {},
      totalInteractions: typeof parsed.totalInteractions === 'number' ? parsed.totalInteractions : 0,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    }
  } catch {
    return DEFAULT_PROFILE()
  }
}

function saveBehaviorProfile(userId: string | undefined, profile: ReelsBehaviorProfile): void {
  profile.updatedAt = Date.now()
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(profile))
  } catch {
    // Trim oldest history entries if quota is tight
    const entries = Object.entries(profile.reelHistory)
      .sort((a, b) => b[1].lastSeenAt - a[1].lastSeenAt)
      .slice(0, 40)
    profile.reelHistory = Object.fromEntries(entries)
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(profile))
    } catch {}
  }
  window.dispatchEvent(new Event('travelmate_reels_behavior_updated'))
}

function clampAffinity(val: number): number {
  return Math.max(-25, Math.min(60, Number(val.toFixed(2))))
}

function addScore(map: Record<string, number>, key: string | undefined, delta: number): void {
  if (!key) return
  const clean = key.trim().toLowerCase()
  if (!clean) return
  map[clean] = clampAffinity((map[clean] || 0) + delta)
}

function extractReelKeywords(reel: CreatedReel): string[] {
  const tags = (reel.hashtags || []).map((t) => t.replace(/^#/, '').trim().toLowerCase())
  const locTokens = String(reel.location || '')
    .toLowerCase()
    .split(/[\s,/|·-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
  return Array.from(new Set([...tags, ...locTokens]))
}

function getCreatorKey(reel: CreatedReel): string {
  return (reel.authorHandle || reel.authorId || reel.authorName)
    .replace(/^@/, '')
    .trim()
    .toLowerCase()
}

function ensureTelemetry(profile: ReelsBehaviorProfile, reelId: string): ReelTelemetry {
  if (!profile.reelHistory[reelId]) {
    profile.reelHistory[reelId] = {
      impressions: 0,
      watchMs: 0,
      maxProgressPct: 0,
      completions: 0,
      replays: 0,
      liked: false,
      saved: false,
      commented: false,
      shared: false,
      skippedCount: 0,
      notInterested: false,
      lastSeenAt: Date.now(),
    }
  }
  return profile.reelHistory[reelId]
}

export function recordReelImpression(userId: string | undefined, reel: CreatedReel): void {
  const profile = loadBehaviorProfile(userId)
  const hist = ensureTelemetry(profile, reel.id)
  hist.impressions += 1
  hist.lastSeenAt = Date.now()
  saveBehaviorProfile(userId, profile)
}

export function recordReelWatchSession(
  userId: string | undefined,
  reel: CreatedReel,
  elapsedMs: number,
  durationSec: number,
  options?: { completed?: boolean; replayed?: boolean }
): void {
  if (elapsedMs < 250) return
  const profile = loadBehaviorProfile(userId)
  const hist = ensureTelemetry(profile, reel.id)
  const totalMs = Math.max(5000, (durationSec || 20) * 1000)
  const pct = Math.min(100, Math.round((elapsedMs / totalMs) * 100))

  hist.watchMs += Math.round(elapsedMs)
  hist.maxProgressPct = Math.max(hist.maxProgressPct, pct)
  hist.lastSeenAt = Date.now()

  const creatorKey = getCreatorKey(reel)
  const keywords = extractReelKeywords(reel)

  if (options?.replayed) {
    hist.replays += 1
    addScore(profile.categoryAffinity, reel.category, 2.2)
    addScore(profile.creatorAffinity, creatorKey, 1.8)
    for (const kw of keywords) addScore(profile.tagAffinity, kw, 1.1)
    if (reel.music?.genre) addScore(profile.musicAffinity, reel.music.genre, 1.2)
    profile.totalInteractions += 1
  } else if (options?.completed || pct >= 75) {
    hist.completions += 1
    addScore(profile.categoryAffinity, reel.category, 2.0)
    addScore(profile.creatorAffinity, creatorKey, 1.4)
    for (const kw of keywords) addScore(profile.tagAffinity, kw, 0.9)
    if (reel.music?.genre) addScore(profile.musicAffinity, reel.music.genre, 1.0)
    profile.totalInteractions += 1
  } else if (elapsedMs >= 4000) {
    addScore(profile.categoryAffinity, reel.category, 0.85)
    addScore(profile.creatorAffinity, creatorKey, 0.6)
    for (const kw of keywords) addScore(profile.tagAffinity, kw, 0.4)
  } else if (
    elapsedMs < 1800 &&
    !hist.liked &&
    !hist.saved &&
    !hist.commented &&
    hist.completions === 0
  ) {
    // Quick swipe-away skip signal
    hist.skippedCount += 1
    addScore(profile.categoryAffinity, reel.category, -0.7)
    addScore(profile.creatorAffinity, creatorKey, -0.5)
    for (const kw of keywords) addScore(profile.tagAffinity, kw, -0.25)
  }

  saveBehaviorProfile(userId, profile)
}

export function recordReelEngagement(
  userId: string | undefined,
  reel: CreatedReel,
  type: ReelEngagementType
): void {
  const profile = loadBehaviorProfile(userId)
  const hist = ensureTelemetry(profile, reel.id)
  hist.lastSeenAt = Date.now()

  const creatorKey = getCreatorKey(reel)
  const keywords = extractReelKeywords(reel)

  let catDelta = 0
  let creatorDelta = 0
  let tagDelta = 0
  let musicDelta = 0

  switch (type) {
    case 'like':
      hist.liked = true
      catDelta = 3.0
      creatorDelta = 2.4
      tagDelta = 1.5
      musicDelta = 1.2
      break
    case 'unlike':
      hist.liked = false
      catDelta = -2.5
      creatorDelta = -2.0
      tagDelta = -1.2
      musicDelta = -1.0
      break
    case 'save':
      hist.saved = true
      catDelta = 4.5
      creatorDelta = 3.0
      tagDelta = 2.2
      musicDelta = 1.4
      break
    case 'unsave':
      hist.saved = false
      catDelta = -3.8
      creatorDelta = -2.4
      tagDelta = -1.8
      musicDelta = -1.0
      break
    case 'comment':
      hist.commented = true
      catDelta = 4.0
      creatorDelta = 3.2
      tagDelta = 1.8
      break
    case 'share':
      hist.shared = true
      catDelta = 5.0
      creatorDelta = 3.5
      tagDelta = 2.5
      musicDelta = 1.5
      break
    case 'follow':
      catDelta = 3.5
      creatorDelta = 7.0
      tagDelta = 1.6
      break
    case 'unfollow':
      catDelta = -2.0
      creatorDelta = -6.0
      break
    case 'profile_visit':
      catDelta = 1.2
      creatorDelta = 2.8
      tagDelta = 0.6
      break
    case 'audio_listen':
      catDelta = 1.0
      musicDelta = 3.2
      tagDelta = 0.7
      break
  }

  addScore(profile.categoryAffinity, reel.category, catDelta)
  addScore(profile.creatorAffinity, creatorKey, creatorDelta)
  for (const kw of keywords) addScore(profile.tagAffinity, kw, tagDelta)
  if (reel.music?.genre) addScore(profile.musicAffinity, reel.music.genre, musicDelta)
  if (reel.music?.id) addScore(profile.musicAffinity, reel.music.id, musicDelta * 0.7)

  profile.totalInteractions += 1
  saveBehaviorProfile(userId, profile)
}

export function recordCategoryFilterTap(
  userId: string | undefined,
  category: ReelCategory | 'All'
): void {
  if (category === 'All') return
  const profile = loadBehaviorProfile(userId)
  addScore(profile.categoryAffinity, category, 1.4)
  profile.totalInteractions += 1
  saveBehaviorProfile(userId, profile)
}

export function markReelNotInterested(userId: string | undefined, reel: CreatedReel): void {
  const profile = loadBehaviorProfile(userId)
  const hist = ensureTelemetry(profile, reel.id)
  hist.notInterested = true
  hist.lastSeenAt = Date.now()
  addScore(profile.categoryAffinity, reel.category, -4.5)
  addScore(profile.creatorAffinity, getCreatorKey(reel), -5.0)
  for (const kw of extractReelKeywords(reel)) {
    addScore(profile.tagAffinity, kw, -2.5)
  }
  profile.totalInteractions += 1
  saveBehaviorProfile(userId, profile)
}

export function markReelInterested(userId: string | undefined, reel: CreatedReel): void {
  const profile = loadBehaviorProfile(userId)
  const hist = ensureTelemetry(profile, reel.id)
  hist.notInterested = false
  hist.lastSeenAt = Date.now()
  addScore(profile.categoryAffinity, reel.category, 5.0)
  addScore(profile.creatorAffinity, getCreatorKey(reel), 3.5)
  for (const kw of extractReelKeywords(reel)) {
    addScore(profile.tagAffinity, kw, 2.2)
  }
  if (reel.music?.genre) addScore(profile.musicAffinity, reel.music.genre, 1.8)
  profile.totalInteractions += 1
  saveBehaviorProfile(userId, profile)
}

export function resetReelsBehaviorProfile(userId?: string): void {
  saveBehaviorProfile(userId, DEFAULT_PROFILE())
}

export interface TopInterestSummary {
  categories: Array<{ name: string; score: number }>
  tags: Array<{ name: string; score: number }>
  totalSignals: number
  notInterestedCount: number
}

export function getBehaviorInsights(userId?: string): TopInterestSummary {
  const profile = loadBehaviorProfile(userId)
  const categories = Object.entries(profile.categoryAffinity)
    .filter(([, s]) => s > 0.4)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, score]) => ({
      name: name.replace(/\b\w/g, (ch) => ch.toUpperCase()),
      score: Math.round(score * 10) / 10,
    }))

  const tags = Object.entries(profile.tagAffinity)
    .filter(([, s]) => s > 0.6)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, score]) => ({
      name: `#${name}`,
      score: Math.round(score * 10) / 10,
    }))

  const notInterestedCount = Object.values(profile.reelHistory).filter((h) => h.notInterested).length

  return {
    categories,
    tags,
    totalSignals: profile.totalInteractions,
    notInterestedCount,
  }
}

export type ReelsFeedTab = 'For You' | 'Following' | 'Trending' | 'Saved' | 'My Reels'

export function rankReelsForUser(
  reels: CreatedReel[],
  options: {
    userId?: string
    tab: ReelsFeedTab
    category: string
    followingHandles?: Set<string>
  }
): RankedReelItem[] {
  const { userId, tab, category, followingHandles } = options
  const profile = loadBehaviorProfile(userId)
  const now = Date.now()

  const isFollowedCreator = (reel: CreatedReel) => {
    if (reel.followed) return true
    if (!followingHandles) return false
    const handle = getCreatorKey(reel)
    return followingHandles.has(handle) || followingHandles.has(reel.authorId.toLowerCase())
  }

  // Filter base subset by tab and category
  let pool = reels.filter((reel) => {
    const hist = profile.reelHistory[reel.id]
    if (tab === 'For You' && hist?.notInterested) return false
    if (tab === 'Following' && !isFollowedCreator(reel)) return false
    if (tab === 'Saved' && !reel.bookmarked) return false
    if (tab === 'My Reels' && !reel.isUserCreated) return false
    if (category !== 'All' && reel.category !== category) return false
    return true
  })

  // Score every reel
  const scored: RankedReelItem[] = pool.map((reel) => {
    const hist = profile.reelHistory[reel.id]
    const catKey = reel.category.toLowerCase()
    const creatorKey = getCreatorKey(reel)
    const keywords = extractReelKeywords(reel)

    const catAffinity = profile.categoryAffinity[catKey] || 0
    const creatorAffinity = profile.creatorAffinity[creatorKey] || 0
    const followBoost = isFollowedCreator(reel) ? 5.5 : 0

    let tagAffinitySum = 0
    const matchedTags: string[] = []
    for (const kw of keywords) {
      const s = profile.tagAffinity[kw] || 0
      tagAffinitySum += s
      if (s >= 1.2) matchedTags.push(kw)
    }
    const cappedTagScore = Math.max(-8, Math.min(18, tagAffinitySum * 0.65))

    const musicGenreScore = reel.music?.genre
      ? (profile.musicAffinity[reel.music.genre.toLowerCase()] || 0) * 0.7
      : 0
    const musicTrackScore = reel.music?.id
      ? (profile.musicAffinity[reel.music.id.toLowerCase()] || 0) * 0.5
      : 0

    // Quality & engagement prior (log smoothed so small-circle reels aren't buried)
    const engagementValue =
      Math.log10(1 + reel.likesCount) * 2.2 + Math.min(4, (reel.comments?.length || 0) * 0.65)

    // Recency bonus (up to +3 for fresh reels within 48h)
    const ageHours = Math.max(0, (now - new Date(reel.createdAt).getTime()) / 3600_000)
    const recencyScore = Math.max(0, 3.2 - ageHours * 0.06)

    // Unseen / fatigue / skip adjustments
    let noveltyDelta = 0
    if (!hist || hist.impressions === 0) {
      noveltyDelta += 2.6 // Discovery lift for unseen reels
    } else {
      if (hist.completions > 0 && !hist.liked && !hist.saved) {
        noveltyDelta -= 2.2 // Already watched completely
      }
      if (hist.skippedCount > 0) {
        noveltyDelta -= Math.min(9, hist.skippedCount * 3.5)
      }
    }

    // Trending tab weights popularity & recency higher
    if (tab === 'Trending') {
      const trendScore = engagementValue * 2.5 + recencyScore * 1.4 + (reel.isUserCreated ? 2 : 0)
      return {
        reel,
        score: Number(trendScore.toFixed(2)),
        reason: `Trending in ${reel.category}`,
        matchTags: matchedTags.slice(0, 3),
      }
    }

    if (tab === 'Following' || tab === 'Saved' || tab === 'My Reels') {
      const chronoScore =
        -ageHours +
        (reel.likedByMe ? 1 : 0) +
        Math.max(0, catAffinity * 0.2)
      return {
        reel,
        score: Number(chronoScore.toFixed(2)),
        reason:
          tab === 'Following'
            ? `From ${reel.authorHandle}`
            : tab === 'Saved'
              ? 'Saved in your collection'
              : 'Created by you',
        matchTags: matchedTags.slice(0, 3),
      }
    }

    // Personalized 'For You' behavioral score
    const behavioralScore =
      catAffinity * 1.65 +
      creatorAffinity * 1.35 +
      followBoost +
      cappedTagScore +
      musicGenreScore +
      musicTrackScore

    const totalScore =
      behavioralScore +
      engagementValue +
      recencyScore +
      noveltyDelta +
      (reel.isUserCreated ? 4.5 : 0)

    // Build concise human explanation
    let reason = 'Popular in TravelMate'
    if (reel.isUserCreated && ageHours < 6) {
      reason = 'Your recent travel reel'
    } else if (followBoost > 0 && creatorAffinity >= 2) {
      reason = `Because you follow ${reel.authorHandle}`
    } else if (catAffinity >= 2.2 && matchedTags.length > 0) {
      reason = `Matches your ${reel.category} & #${matchedTags[0]} interest`
    } else if (catAffinity >= 1.5) {
      reason = `Based on your interest in ${reel.category}`
    } else if (matchedTags.length > 0) {
      reason = `Similar to ${matchedTags.slice(0, 2).map((t) => `#${t}`).join(' ')}`
    } else if (musicGenreScore >= 1.5 && reel.music?.genre) {
      reason = `Matches your ${reel.music.genre} vibe`
    } else if (followBoost > 0) {
      reason = `From ${reel.authorHandle}`
    } else if (!hist || hist.impressions === 0) {
      reason = `Fresh discovery · ${reel.category}`
    }

    return {
      reel,
      score: Number(totalScore.toFixed(2)),
      reason,
      matchTags: matchedTags.slice(0, 3),
    }
  })

  // Sort primary by score descending
  scored.sort((a, b) => b.score - a.score)

  // Soft category diversity interleaving for 'For You' when All categories selected
  if (tab === 'For You' && category === 'All' && scored.length > 3) {
    const arranged: RankedReelItem[] = []
    const remaining = [...scored]
    while (remaining.length > 0) {
      const prev1 = arranged[arranged.length - 1]?.reel.category
      const prev2 = arranged[arranged.length - 2]?.reel.category
      // Avoid 2 identical categories back-to-back if a strong alternative exists within 5 points
      let pickIdx = 0
      if (prev1) {
        const altIdx = remaining.findIndex(
          (cand, idx) =>
            idx > 0 &&
            cand.reel.category !== prev1 &&
            cand.reel.category !== prev2 &&
            remaining[0].score - cand.score <= 5.5
        )
        if (altIdx !== -1) pickIdx = altIdx
      }
      arranged.push(remaining.splice(pickIdx, 1)[0])
    }
    return arranged
  }

  return scored
}
