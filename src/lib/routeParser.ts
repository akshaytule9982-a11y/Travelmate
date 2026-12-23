export interface ParsedRouteStop {
  id: string
  name: string
  stopType: 'destination' | 'sightseeing'
  stayDays?: number
}

export interface ParsedRouteResult {
  origin?: string
  roundTrip?: boolean
  stops: ParsedRouteStop[]
}

const KNOWN_SPELLING_FIXES: Array<[RegExp, string]> = [
  [/\bjagn+an+ath(\s+temple)?\b/i, 'Jagannath Temple, Puri'],
  [/\bjagannath(\s+temple)?(\s*,?\s*puri)?\b/i, 'Jagannath Temple, Puri'],
  [/\bdargl+e?ing\b/i, 'Darjeeling'],
  [/\bdarjeling\b/i, 'Darjeeling'],
  [/\bkolkat+a\b/i, 'Kolkata'],
  [/\bram\s*mandir\b/i, 'Ram Mandir, Ayodhya'],
  [/\bayodh+ya\b/i, 'Ayodhya'],
  [/\bnepal\b/i, 'Nepal (Kathmandu)'],
  [/\bpune\b/i, 'Pune'],
]

function cleanPlaceToken(raw: string): string {
  let s = raw
    .replace(/\b(i want to|want to|would like to|plan a trip to|plan to|take a situation where|start from|starting from|depart from|move to|go to|travel to|head to|visit|seeing|sight\s*seeing|sightseeing|weight\s*seeing|weigh\s*seeing|return back|return|come back|back|then|after that|finally|lastly|through|via)\b/gi, ' ')
    .replace(/^(to|and|the|a|an|at|in|on|from)\s+/i, '')
    .replace(/\s+(to|and|from)$/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\-–—\s]+|[,.\-–—\s]+$/g, '')
    .trim()

  if (!s) return ''

  for (const [pattern, replacement] of KNOWN_SPELLING_FIXES) {
    if (pattern.test(s) && s.length <= replacement.length + 12) {
      return replacement
    }
  }

  return s
    .split(/\s+/)
    .map(w => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(' ')
}

export function parseNaturalRouteText(rawInput: string, currentOrigin = 'Pune'): ParsedRouteResult {
  const input = String(rawInput || '').trim()
  if (!input) {
    return { origin: currentOrigin, roundTrip: true, stops: [] }
  }

  let working = input
  let detectedOrigin: string | undefined
  let roundTrip: boolean | undefined

  // Simple delimited list check: "A -> B -> C" or "A, B, C"
  const hasExplicitArrows = /->|→/.test(working)
  const isSimpleCommaList =
    !hasExplicitArrows &&
    working.includes(',') &&
    !/\b(via|then|return|move to|visit|through)\b/i.test(working)

  if (hasExplicitArrows || isSimpleCommaList) {
    const parts = working
      .split(hasExplicitArrows ? /->|→/ : /[,;]+/)
      .map(part => {
        const isSightseeing = /\((sightseeing|stop|via)\)/i.test(part)
        const name = cleanPlaceToken(part.replace(/\((sightseeing|stop|via|main)\)/gi, ''))
        return { name, isSightseeing }
      })
      .filter(p => p.name.length >= 2)

    if (parts.length >= 2 && parts[0].name.toLowerCase() === parts[parts.length - 1].name.toLowerCase()) {
      detectedOrigin = parts[0].name
      roundTrip = true
      parts.pop()
      parts.shift()
    } else if (parts.length >= 2 && currentOrigin && parts[parts.length - 1].name.toLowerCase() === currentOrigin.toLowerCase()) {
      roundTrip = true
      parts.pop()
    }

    return {
      origin: detectedOrigin || currentOrigin,
      roundTrip: roundTrip ?? true,
      stops: parts.map((p, idx) => ({
        id: `stop_${Date.now()}_${idx}`,
        name: p.name,
        stopType: p.isSightseeing ? 'sightseeing' : 'destination',
      })),
    }
  }

  // Extract leading origin ("from Pune ...")
  const fromMatch = working.match(/\bfrom\s+([a-zA-Z][a-zA-Z\s]{1,25}?)(?=\s+(?:to|and|then|visit|via|,|$))/i)
  if (fromMatch?.[1]) {
    const candidateOrigin = cleanPlaceToken(fromMatch[1])
    if (candidateOrigin) {
      detectedOrigin = candidateOrigin
      working = working.replace(fromMatch[0], ' ').trim()
    }
  }

  // Extract return clause ("return through Ram Mandir to Pune" or "return to Pune via Ram Mandir")
  const returnStops: Array<{ name: string; stopType: 'destination' | 'sightseeing' }> = []
  const returnToMatch = working.match(
    /\b(?:and\s+)?(?:return|come back|back)(?:\s+(?:through|via)\s+(.+?))?\s+(?:to|back to)\s+([a-zA-Z][a-zA-Z\s,]{1,30})$/i
  )
  if (returnToMatch) {
    roundTrip = true
    const viaChunk = returnToMatch[1]
    const returnDest = cleanPlaceToken(returnToMatch[2])
    if (returnDest) {
      detectedOrigin = returnDest
    }
    if (viaChunk) {
      viaChunk
        .split(/\s+(?:and|&)\s+|[,;]+/i)
        .map(cleanPlaceToken)
        .filter(Boolean)
        .forEach(name => returnStops.push({ name, stopType: 'sightseeing' }))
    }
    working = working.slice(0, returnToMatch.index).trim()
  } else {
    const returnViaOnly = working.match(/\b(?:and\s+)?(?:return|come back)\s+(?:through|via)\s+(.+)$/i)
    if (returnViaOnly) {
      roundTrip = true
      returnViaOnly[1]
        .split(/\s+(?:and|&)\s+|[,;]+/i)
        .map(cleanPlaceToken)
        .filter(Boolean)
        .forEach(name => returnStops.push({ name, stopType: 'sightseeing' }))
      working = working.slice(0, returnViaOnly.index).trim()
    }
  }

  // Split sequential clauses by "and then" / "then" / "after that"
  const clauses = working
    .split(/\b(?:and\s+then|then|after\s+that|followed\s+by)\b|->|→/i)
    .map(c => c.trim())
    .filter(Boolean)

  const parsedStops: Array<{ name: string; stopType: 'destination' | 'sightseeing' }> = []

  for (const clause of clauses) {
    // Handle "... to <Target> via [sightseeing] <Stop A> and <Stop B>"
    const viaMatch = clause.match(/^(.*?)\bvia\b(.+)$/i)
    if (viaMatch) {
      const targetPart = cleanPlaceToken(viaMatch[1])
      const viaRaw = viaMatch[2]
      const isSightseeingClause = /(sight\s*seeing|sightseeing|weight\s*seeing|weigh\s*seeing)/i.test(viaRaw)
      const viaPlaces = viaRaw
        .split(/\s+(?:and|&)\s+|[,;]+/i)
        .map(cleanPlaceToken)
        .filter(Boolean)

      for (const vp of viaPlaces) {
        parsedStops.push({
          name: vp,
          stopType: isSightseeingClause ? 'sightseeing' : 'sightseeing',
        })
      }
      if (targetPart) {
        parsedStops.push({ name: targetPart, stopType: 'destination' })
      }
      continue
    }

    // Standard clause with one or multiple "and" / "," places
    const subParts = clause
      .split(/\s+(?:and|&)\s+|[,;]+/i)
      .map(p => ({
        isSightseeing: /(sight\s*seeing|sightseeing|weight\s*seeing|weigh\s*seeing)/i.test(p),
        name: cleanPlaceToken(p),
      }))
      .filter(p => p.name.length >= 2)

    for (const sp of subParts) {
      parsedStops.push({
        name: sp.name,
        stopType: sp.isSightseeing ? 'sightseeing' : 'destination',
      })
    }
  }

  for (const rs of returnStops) {
    parsedStops.push(rs)
  }

  // Deduplicate adjacent identical names cleanly
  const deduped: ParsedRouteStop[] = []
  for (const s of parsedStops) {
    if (detectedOrigin && s.name.toLowerCase() === detectedOrigin.toLowerCase() && deduped.length > 0) {
      roundTrip = true
      continue
    }
    if (!deduped.some(existing => existing.name.toLowerCase() === s.name.toLowerCase())) {
      deduped.push({
        id: `stop_${Date.now()}_${deduped.length}`,
        name: s.name,
        stopType: s.stopType,
      })
    }
  }

  return {
    origin: detectedOrigin || currentOrigin,
    roundTrip: roundTrip ?? true,
    stops: deduped,
  }
}
