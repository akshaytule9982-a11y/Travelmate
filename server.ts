import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { Modality, LiveServerMessage, Type, ThinkingLevel } from '@google/genai';
import { attachWebSocketUpgradeBridge } from './server/realtimeSignaling.ts';
import {
  ai,
  liveAi,
  hasGeminiKey,
  DEFAULT_TEXT_MODEL,
  FALLBACK_TEXT_MODEL,
  DEFAULT_LIVE_MODEL,
  extractGeminiError,
  buildOrderedModelCandidates,
  generateContentWithModelFallback,
  parseCleanGeminiJson,
  markModelCooldown,
  clearModelCooldown,
} from './server/gemini.ts';
import {
  computeMultiStopRouteFacts,
  computeRealRouteFacts,
  formatMultiStopRouteFactsForPrompt,
  formatRouteFactsForPrompt,
  type MultiStopRouteFacts,
  type RouteFacts,
  type WaypointInput,
} from './server/routeEngine.ts';
import { createCredentialsAuthRouter } from './server/credentialsAuth.ts';
import {
  issueLiveTicket,
  optionalFirebaseAuth,
  requireVerifiedFirebaseAuth,
} from './server/firebaseAuth.ts';
import {
  enforceHttpRateLimit,
  getClientIp,
  RATE_LIMIT_POLICIES,
  type RateLimitPolicy,
} from './server/rateLimit.ts';
import { invalidateBlockEdgeCache } from './server/firestoreAuthz.ts';
import {
  evaluateProductionReadiness,
  isAuthorizedReadinessRequest,
  toPublicReadinessSummary,
} from './server/readiness.ts';
import { createReportingRouter } from './server/reporting.ts';
import { createAdminModerationRouter } from './server/adminModeration.ts';

type ResolvedRouteContext = {
  singleFacts?: RouteFacts;
  multiFacts?: MultiStopRouteFacts;
  requestedDays: number;
  requestedBudget: number;
  roundTrip: boolean;
};

async function resolveRouteFactsFromRequest(
  text: string,
  tripMeta?: {
    origin?: string;
    destination?: string;
    waypoints?: WaypointInput[];
    roundTrip?: boolean;
    tripScope?: 'single' | 'multi';
    mode?: string;
    days?: number;
    travelers?: number;
    budget?: number;
  },
  timeoutMs: number = 2200
): Promise<ResolvedRouteContext | null> {
  try {
    let origin = tripMeta?.origin?.trim() || '';
    let destination = tripMeta?.destination?.trim() || '';
    let mode = tripMeta?.mode?.trim() || '';
    let requestedDays = Number(tripMeta?.days) || 0;
    const travelers = Number(tripMeta?.travelers) || 2;
    let requestedBudget = Number(tripMeta?.budget) || 0;
    const roundTrip = tripMeta?.roundTrip !== false;

    if (!mode) {
      const mMatch = text.match(/MODE\s*=\s*(CAR|TRAIN|FLIGHT|BUS)/i)
        || text.match(/\bby\s+(car|road|drive|driving|train|rail|flight|air|bus)\b/i);
      if (mMatch) {
        const rawM = mMatch[1].toLowerCase();
        if (rawM === 'road' || rawM === 'drive' || rawM === 'driving') mode = 'Car';
        else if (rawM === 'rail') mode = 'Train';
        else if (rawM === 'air') mode = 'Flight';
        else mode = rawM[0].toUpperCase() + rawM.slice(1);
      } else {
        mode = 'Car';
      }
    }
    if (!requestedDays) {
      const daysMatch = text.match(/(?:REQUESTED\s*DAYS|DAYS|Duration)\s*:\s*(\d+)/i)
        || text.match(/(\d+)\s*[- ]?days?\b/i);
      requestedDays = daysMatch ? Math.max(1, parseInt(daysMatch[1], 10)) : 5;
    }
    if (!requestedBudget) {
      const bMatch = text.match(/BUDGET\s*:\s*₹?\s*([\d,]+)/i);
      if (bMatch) requestedBudget = parseInt(bMatch[1].replace(/,/g, ''), 10) || 0;
    }

    // Multi-stop path when explicit waypoints (>= 2 stops, or one-way multi-stop) are provided
    const explicitWaypoints: WaypointInput[] = Array.isArray(tripMeta?.waypoints)
      ? tripMeta!.waypoints
          .map((w) => ({
            name: String(w?.name || '').trim(),
            stopType: w?.stopType === 'sightseeing' ? ('sightseeing' as const) : ('destination' as const),
            stayDays: typeof w?.stayDays === 'number' && w.stayDays > 0 ? w.stayDays : undefined,
          }))
          .filter((w) => w.name.length > 0)
      : [];

    if (explicitWaypoints.length >= 2 || (explicitWaypoints.length === 1 && !roundTrip)) {
      const multiFacts = await Promise.race([
        computeMultiStopRouteFacts(
          origin || 'Pune',
          explicitWaypoints,
          mode,
          requestedDays,
          travelers,
          roundTrip
        ),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(timeoutMs, 4200)))
      ]);
      if (!multiFacts) return null;
      return { multiFacts, requestedDays, requestedBudget, roundTrip };
    }

    if (!origin || !destination) {
      const oMatch = text.match(/ORIGIN\s*:\s*([^,\n]+)/i);
      const dMatch = text.match(/DESTINATION\s*:\s*([^\n]+)/i);
      if (oMatch) origin = oMatch[1].trim();
      if (dMatch) destination = dMatch[1].trim();
    }
    if (!origin || !destination) {
      const toFromMatch = text.match(/\b(?:trip|travel|plan|drive|fly|go|journey|itinerary|route)?\s*to\s+([A-Za-z][A-Za-z\s]{1,24}?)\s+from\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:by|via|for|in|with|under|on|\d|$|[.,?!]))/i);
      const fromToMatch = text.match(/\bfrom\s+([A-Za-z][A-Za-z\s]{1,24}?)\s+to\s+([A-Za-z][A-Za-z\s]{1,24}?)(?=\s+(?:by|via|for|in|with|under|on|\d|$|[.,?!]))/i);
      const arrowMatch = text.match(/\b([A-Za-z]{3,20})\s+(?:to|->|→)\s+([A-Za-z]{3,20})\b/i);
      const STOP_WORDS = new Set(['trip', 'plan', 'travel', 'go', 'visit', 'drive', 'fly', 'ride', 'day', 'days', 'way', 'back', 'guide', 'route', 'budget', 'cost', 'how', 'best', 'itinerary', 'want', 'need', 'get', 'going', 'coming']);

      if (toFromMatch) {
        const candDest = toFromMatch[1].trim();
        const candOrig = toFromMatch[2].trim();
        if (!STOP_WORDS.has(candOrig.toLowerCase()) && !STOP_WORDS.has(candDest.toLowerCase())) {
          origin = origin || candOrig;
          destination = destination || candDest;
        }
      }
      if ((!origin || !destination) && fromToMatch) {
        const candOrig = fromToMatch[1].trim();
        const candDest = fromToMatch[2].trim();
        if (!STOP_WORDS.has(candOrig.toLowerCase()) && !STOP_WORDS.has(candDest.toLowerCase())) {
          origin = origin || candOrig;
          destination = destination || candDest;
        }
      }
      if ((!origin || !destination) && arrowMatch) {
        const candOrig = arrowMatch[1].trim();
        const candDest = arrowMatch[2].trim();
        if (!STOP_WORDS.has(candOrig.toLowerCase()) && !STOP_WORDS.has(candDest.toLowerCase())) {
          origin = origin || candOrig;
          destination = destination || candDest;
        }
      }
    }

    if (!origin || !destination || origin.toLowerCase() === destination.toLowerCase()) {
      return null;
    }

    const singleFacts = await Promise.race([
      computeRealRouteFacts(origin, destination, mode, requestedDays, travelers),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs))
    ]);

    if (!singleFacts) return null;
    return { singleFacts, requestedDays, requestedBudget, roundTrip };
  } catch {
    return null;
  }
}

function toNumericAmount(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val || '').replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return cleaned ? Number(cleaned[0]) || 0 : 0;
}

type HourlyScheduleStep = {
  time: string;
  endTime?: string;
  title: string;
  location?: string;
  checkpoint?: string;
  guidance: string;
  costInr?: number;
};

function normalizeHourlySchedule(
  rawList: unknown,
  fallbackDay: any,
  isSingleDayTrip: boolean
): HourlyScheduleStep[] {
  const cleaned: HourlyScheduleStep[] = Array.isArray(rawList)
    ? rawList
        .map((item: any): HourlyScheduleStep | null => {
          const title = String(item?.title || item?.activity || '').trim();
          const time = String(item?.time || item?.startTime || '').trim();
          if (!title && !time) return null;
          const endTime = String(item?.endTime || '').trim();
          const location = String(item?.location || item?.place || '').trim();
          const checkpoint = String(item?.checkpoint || item?.phase || '').trim();
          const guidance = String(
            item?.guidance || item?.tip || item?.notes || item?.description || ''
          ).trim();
          const costNum = Math.max(0, Math.round(toNumericAmount(item?.costInr ?? item?.cost)));
          return {
            time: time || '08:00 AM',
            ...(endTime ? { endTime } : {}),
            title: title || 'Scheduled Stop',
            ...(location ? { location } : {}),
            ...(checkpoint ? { checkpoint } : {}),
            guidance:
              guidance ||
              'Follow this step comfortably, keep water & ID handy, and check local timing before moving on.',
            ...(costNum > 0 ? { costInr: costNum } : {}),
          };
        })
        .filter((x): x is HourlyScheduleStep => Boolean(x))
    : [];

  if (cleaned.length >= 4 || !isSingleDayTrip) {
    return cleaned;
  }

  // Deterministic fallback for 1-day trips when model omits hourlySchedule
  const activities: string[] = Array.isArray(fallbackDay?.activities)
    ? fallbackDay.activities.map((a: any) => String(a || '').trim()).filter(Boolean)
    : [];
  const routeStr = String(fallbackDay?.route || '').trim();
  const routeParts = routeStr
    .split(/→|->/)
    .map((p) => p.trim())
    .filter(Boolean);
  const originLabel = routeParts[0] || 'Starting Point';
  const destLabel = routeParts[routeParts.length - 1] || String(fallbackDay?.title || 'Destination').trim();
  const tipText = String(fallbackDay?.tip || '').trim();
  const totalCost = Math.max(0, Math.round(toNumericAmount(fallbackDay?.cost)));

  const synthesized: HourlyScheduleStep[] = [
    {
      time: '05:30 AM',
      endTime: '06:30 AM',
      title: `Early Start from ${originLabel}`,
      location: originLabel,
      checkpoint: 'Departure',
      guidance:
        tipText ||
        'Leave early to beat city traffic, carry at least 2-3L of water, light snacks, offline maps, and ID.',
      ...(totalCost > 0 ? { costInr: Math.round(totalCost * 0.25) } : {}),
    },
    {
      time: '07:30 AM',
      endTime: '08:30 AM',
      title: activities[0] || `Reach ${destLabel} Base & Breakfast`,
      location: destLabel,
      checkpoint: 'Transit & Fuel',
      guidance:
        'Have a light energy-rich breakfast before starting core activities, and confirm return transport timings.',
      ...(totalCost > 0 ? { costInr: Math.round(totalCost * 0.15) } : {}),
    },
    {
      time: '09:00 AM',
      endTime: '11:30 AM',
      title: activities[1] || `Morning Exploration at ${destLabel}`,
      location: destLabel,
      checkpoint: 'Sightseeing',
      guidance:
        'Cover the primary attraction while morning weather is cooler and crowds are thinner; pace yourself steadily.',
    },
    {
      time: '12:00 PM',
      endTime: '01:30 PM',
      title: activities[2] || `Local Lunch & Midday Break`,
      location: destLabel,
      checkpoint: 'Meal Break',
      guidance:
        'Pause during peak sun hours for an authentic local meal, hydrate well, and recharge phone/power bank.',
      ...(totalCost > 0 ? { costInr: Math.round(totalCost * 0.2) } : {}),
    },
    {
      time: '02:00 PM',
      endTime: '04:00 PM',
      title: activities[3] || `Afternoon Scenic Points & Wrap-up`,
      location: destLabel,
      checkpoint: 'Sightseeing',
      guidance:
        'Keep a strict turnaround cutoff around 4:00 PM so you descend/exit comfortably before dusk.',
    },
    {
      time: '04:30 PM',
      endTime: '05:30 PM',
      title: `Evening Tea, Rest & Return Prep`,
      location: destLabel,
      checkpoint: 'Rest & Buffer',
      guidance:
        'Refuel with hot tea and snacks near the base/station, check belongings, and board your return ride.',
      ...(totalCost > 0 ? { costInr: Math.round(totalCost * 0.15) } : {}),
    },
    {
      time: '06:00 PM',
      endTime: '08:30 PM',
      title: `Safe Return Journey to ${originLabel}`,
      location: originLabel,
      checkpoint: 'Return',
      guidance:
        'Keep buffer time for evening traffic and message family/companions once you reach home safely.',
      ...(totalCost > 0 ? { costInr: Math.round(totalCost * 0.25) } : {}),
    },
  ];

  return synthesized;
}

function enforceRealRouteOnItinerary(
  rawJsonStr: string,
  facts: RouteFacts,
  requestedDays: number,
  requestedBudget: number,
  roundTrip: boolean = true
): string {
  try {
    const data = parseCleanGeminiJson(rawJsonStr);
    if (!data || !Array.isArray(data.days) || data.days.length === 0) return rawJsonStr;

    const notices: string[] = [];
    if (typeof data.mismatchNotice === 'string' && data.mismatchNotice.trim()) {
      notices.push(data.mismatchNotice.trim());
    }

    if (!facts.modePossible) {
      data.feasible = false;
      if (!notices.some(n => n.toLowerCase().includes('not possible') || n.toLowerCase().includes('no continuous') || n.toLowerCase().includes('requires flight'))) {
        notices.unshift(facts.modeInfeasibleReason);
      }
    }

    const isFlightMode = facts.mode.toLowerCase() === 'flight';

    // Enforce real multi-day outbound & return transit ONLY for overland modes (Car/Train/Bus) when transitDaysOneWay >= 2
    if (facts.modePossible && !isFlightMode && facts.transitDaysOneWay >= 2) {
      const legDays = facts.transitDaysOneWay;
      const legKm = Math.round(facts.oneWayKm / legDays);
      const destShort = facts.destination.name.split('(')[0].trim().toLowerCase();
      const origShort = facts.origin.name.split('(')[0].trim().toLowerCase();

      // Ensure total days is at least minRoundTripDays so outbound + stay + return is physically possible
      if (data.days.length < facts.minRoundTripDays) {
        data.feasible = false;
        data.recommendedDays = facts.minRoundTripDays;
        const needNotice = `Travelling ${facts.oneWayKm.toLocaleString('en-IN')} km one-way by ${facts.mode} takes ${legDays} days each way (${facts.minRoundTripDays} days minimum round trip). Extended from ${data.days.length} to ${facts.minRoundTripDays} real days.`;
        if (!notices.some(n => n.includes(String(facts.minRoundTripDays)))) notices.unshift(needNotice);

        const rebuilt: any[] = [];
        const perDayCost = Math.round(facts.estimatedMinBudget / facts.minRoundTripDays);
        let prevName = facts.origin.name;
        let prevLat = facts.origin.lat;
        let prevLng = facts.origin.lng;

        for (let i = 0; i < legDays; i++) {
          const isFinalOutbound = i === legDays - 1;
          const nextStop = isFinalOutbound
            ? { name: facts.destination.name, lat: facts.destination.lat, lng: facts.destination.lng }
            : (facts.stopoverCities[i] || { name: `En-route Stop ${i + 1}`, lat: facts.origin.lat, lng: facts.origin.lng });
          rebuilt.push({
            day: i + 1,
            title: isFinalOutbound
              ? `Arrive in ${facts.destination.name} (${facts.mode} Leg ${i + 1})`
              : `${facts.mode} Transit: ${prevName} → ${nextStop.name}`,
            route: `${prevName} → ${nextStop.name}`,
            distanceKm: legKm,
            cost: perDayCost,
            activities: isFinalOutbound
              ? [`Final ${facts.mode} stretch from ${prevName}`, `Reach ${facts.destination.name} & hotel check-in`, 'Evening rest & local walk']
              : [`Morning ${facts.mode} departure from ${prevName}`, `Highway transit (~${legKm} km)`, `Overnight halt in ${nextStop.name}`],
            tip: isFinalOutbound ? `Arrive by evening and rest before sightseeing.` : `Start early (~6 AM) to comfortably cover ~${legKm} km.`,
            stops: [
              { name: prevName, lat: prevLat, lng: prevLng, day: i + 1, km: i * legKm },
              { name: nextStop.name, lat: nextStop.lat, lng: nextStop.lng, day: i + 1, km: (i + 1) * legKm }
            ]
          });
          prevName = nextStop.name;
          prevLat = nextStop.lat;
          prevLng = nextStop.lng;
        }

        const midDay = data.days[Math.min(data.days.length - 1, Math.floor(data.days.length / 2))];
        rebuilt.push({
          ...midDay,
          day: legDays + 1,
          title: midDay?.title && !String(midDay.title).toLowerCase().includes(origShort) ? midDay.title : `Explore ${facts.destination.name}`,
          route: `${facts.destination.name} Local Circuit`,
          distanceKm: Math.min(80, Math.max(25, Number(midDay?.distanceKm) || 45)),
          cost: Math.max(perDayCost, Number(midDay?.cost) || perDayCost),
          stops: [{ name: facts.destination.name, lat: facts.destination.lat, lng: facts.destination.lng, day: legDays + 1, km: facts.oneWayKm + 40 }]
        });

        const revStops = [...facts.stopoverCities].reverse();
        let retPrev = facts.destination.name;
        let retLat = facts.destination.lat;
        let retLng = facts.destination.lng;
        for (let r = 0; r < legDays; r++) {
          const isFinalRet = r === legDays - 1;
          const nextRet = isFinalRet
            ? { name: facts.origin.name, lat: facts.origin.lat, lng: facts.origin.lng }
            : (revStops[r] || { name: `Return Stop ${r + 1}`, lat: facts.origin.lat, lng: facts.origin.lng });
          const dayNum = legDays + 2 + r;
          rebuilt.push({
            day: dayNum,
            title: isFinalRet ? `Return to ${facts.origin.name}` : `Return ${facts.mode}: ${retPrev} → ${nextRet.name}`,
            route: `${retPrev} → ${nextRet.name}`,
            distanceKm: legKm,
            cost: perDayCost,
            activities: isFinalRet
              ? [`Final return leg from ${retPrev}`, `Reach ${facts.origin.name} safely`, 'Trip wrap-up']
              : [`Depart ${retPrev} early`, `Cover ~${legKm} km return stretch`, `Overnight halt in ${nextRet.name}`],
            tip: 'Keep emergency kit and highway fuel stops planned.',
            stops: [
              { name: retPrev, lat: retLat, lng: retLng, day: dayNum, km: facts.oneWayKm + 45 + r * legKm },
              { name: nextRet.name, lat: nextRet.lat, lng: nextRet.lng, day: dayNum, km: facts.oneWayKm + 45 + (r + 1) * legKm }
            ]
          });
          retPrev = nextRet.name;
          retLat = nextRet.lat;
          retLng = nextRet.lng;
        }
        data.days = rebuilt;
      } else {
        // Fix any hallucinated Day 1 teleportation to destination or wrong leg distances!
        let prevName = facts.origin.name;
        let prevLat = facts.origin.lat;
        let prevLng = facts.origin.lng;
        for (let i = 0; i < legDays; i++) {
          const dayObj = data.days[i];
          if (!dayObj) continue;
          const isFinalOutbound = i === legDays - 1;
          const target = isFinalOutbound
            ? { name: facts.destination.name, lat: facts.destination.lat, lng: facts.destination.lng }
            : (facts.stopoverCities[i] || { name: `Highway Halt ${i + 1}`, lat: facts.origin.lat, lng: facts.origin.lng });

          const routeLower = `${dayObj.title || ''} ${dayObj.route || ''}`.toLowerCase();
          const claimedDestinationEarly = !isFinalOutbound && routeLower.includes(destShort);
          const badDist = !Number.isFinite(Number(dayObj.distanceKm)) || Number(dayObj.distanceKm) < legKm * 0.7 || Number(dayObj.distanceKm) > legKm * 1.45;

          if (claimedDestinationEarly || badDist) {
            dayObj.title = isFinalOutbound
              ? `Arrive in ${facts.destination.name}`
              : `${facts.mode} Transit Day ${i + 1}: ${prevName} → ${target.name}`;
            dayObj.route = `${prevName} → ${target.name}`;
            dayObj.distanceKm = legKm;
            dayObj.activities = isFinalOutbound
              ? [`Depart ${prevName}`, `Drive to ${facts.destination.name} (~${legKm} km)`, 'Hotel check-in & rest']
              : [`Morning ${facts.mode} from ${prevName}`, `Cover ~${legKm} km toward ${target.name}`, `Overnight stay at ${target.name}`];
            dayObj.stops = [
              { name: prevName, lat: prevLat, lng: prevLng, day: dayObj.day || i + 1, km: i * legKm },
              { name: target.name, lat: target.lat, lng: target.lng, day: dayObj.day || i + 1, km: (i + 1) * legKm }
            ];
          }
          prevName = target.name;
          prevLat = target.lat;
          prevLng = target.lng;
        }

        // Also ensure return legs (last legDays days) reflect real distance & origin arrival
        const revStops = [...facts.stopoverCities].reverse();
        let retPrev = facts.destination.name;
        let retLat = facts.destination.lat;
        let retLng = facts.destination.lng;
        const startRetIdx = data.days.length - legDays;
        for (let r = 0; r < legDays; r++) {
          const dayObj = data.days[startRetIdx + r];
          if (!dayObj) continue;
          const isFinalRet = r === legDays - 1;
          const target = isFinalRet
            ? { name: facts.origin.name, lat: facts.origin.lat, lng: facts.origin.lng }
            : (revStops[r] || { name: `Return Halt ${r + 1}`, lat: facts.origin.lat, lng: facts.origin.lng });
          const badDist = !Number.isFinite(Number(dayObj.distanceKm)) || Number(dayObj.distanceKm) < legKm * 0.7 || Number(dayObj.distanceKm) > legKm * 1.45;
          const routeLower = `${dayObj.title || ''} ${dayObj.route || ''}`.toLowerCase();
          const claimedOriginEarly = !isFinalRet && routeLower.includes(origShort);
          if (claimedOriginEarly || badDist) {
            dayObj.title = isFinalRet
              ? `Return Arrival in ${facts.origin.name}`
              : `Return ${facts.mode}: ${retPrev} → ${target.name}`;
            dayObj.route = `${retPrev} → ${target.name}`;
            dayObj.distanceKm = legKm;
            dayObj.stops = [
              { name: retPrev, lat: retLat, lng: retLng, day: dayObj.day || startRetIdx + r + 1, km: facts.oneWayKm + r * legKm },
              { name: target.name, lat: target.lat, lng: target.lng, day: dayObj.day || startRetIdx + r + 1, km: facts.oneWayKm + (r + 1) * legKm }
            ];
          }
          retPrev = target.name;
          retLat = target.lat;
          retLng = target.lng;
        }
      }
    } else if (facts.oneWayKm > 320 && (facts.modePossible || !roundTrip)) {
      // Single-day or long-haul flight transit (>320 km, e.g., Pune -> Switzerland or Pune -> Dubai)
      if (toNumericAmount(data.days[0]?.distanceKm) < facts.oneWayKm * 0.55) {
        data.days[0].distanceKm = facts.oneWayKm;
      }
      const last = data.days[data.days.length - 1];
      if (roundTrip && last && data.days.length > 1 && toNumericAmount(last.distanceKm) < facts.oneWayKm * 0.55) {
        last.distanceKm = facts.oneWayKm;
      }
    }

    if (requestedDays < facts.minRoundTripDays) {
      data.feasible = false;
      data.recommendedDays = Math.max(toNumericAmount(data.recommendedDays) || 0, facts.minRoundTripDays);
      if (!notices.some(n => n.toLowerCase().includes('day'))) {
        notices.unshift(
          `Requested ${requestedDays} day(s) is not enough for a ${facts.oneWayKm.toLocaleString('en-IN')} km ${facts.mode} round trip (${facts.transitDaysOneWay} day(s) each way). Built with ${data.days.length} real days.`
        );
      }
    }

    if (requestedBudget > 0 && facts.estimatedMinBudget > requestedBudget * 1.15) {
      data.feasible = false;
      data.recommendedBudget = Math.max(toNumericAmount(data.recommendedBudget) || 0, facts.estimatedMinBudget);
      const sumCost = data.days.reduce((s: number, d: any) => s + toNumericAmount(d.cost), 0);
      if (sumCost < facts.estimatedMinBudget * 0.9) {
        const ratio = facts.estimatedMinBudget / Math.max(1, sumCost);
        data.days.forEach((d: any) => {
          d.cost = Math.max(800, Math.round((toNumericAmount(d.cost) || 2000) * ratio));
        });
      }
      if (!notices.some(n => n.includes(facts.estimatedMinBudget.toLocaleString('en-IN')) || n.includes('budget'))) {
        notices.push(
          `Your ₹${requestedBudget.toLocaleString('en-IN')} budget does not cover realistic ${facts.modePossible ? facts.mode : 'flight'}, stay, and food expenses (~₹${facts.estimatedMinBudget.toLocaleString('en-IN')} minimum).`
        );
      }
    }

    // Deduplicate any repeated day numbers, normalize numeric fields, and strip redundant "Day N:" prefixes
    const seenDays = new Set<number>();
    const filteredDays = data.days.filter((d: any, idx: number) => {
      const num = toNumericAmount(d?.day) || idx + 1;
      if (seenDays.has(num)) return false;
      seenDays.add(num);
      return true;
    });
    const isSingleDayResult = filteredDays.length === 1;
    data.days = filteredDays.map((d: any, idx: number) => {
      const distNum = Math.max(0, Math.round(toNumericAmount(d?.distanceKm)));
      const costNum = Math.max(0, Math.round(toNumericAmount(d?.cost)));
      const cleanStops = Array.isArray(d?.stops)
        ? d.stops
            .filter((s: any) => s?.name && Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng)))
            .map((s: any) => ({
              name: String(s.name).trim(),
              lat: Number(s.lat),
              lng: Number(s.lng),
              day: idx + 1,
              km: Math.max(0, Math.round(toNumericAmount(s.km))),
              ...(s.image ? { image: String(s.image) } : {}),
            }))
        : [];
      const hourlySchedule = normalizeHourlySchedule(d?.hourlySchedule, d, isSingleDayResult);
      return {
        ...d,
        day: idx + 1,
        title: String(d?.title || `Step ${idx + 1}`).replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '').trim() || `Day ${idx + 1} Plan`,
        distanceKm: distNum,
        cost: costNum,
        activities: Array.isArray(d?.activities)
          ? d.activities.map((a: any) => String(a || '').trim()).filter(Boolean)
          : [],
        tip: String(d?.tip || 'Start early to explore major sights comfortably.').trim(),
        stops: cleanStops,
        ...(hourlySchedule.length > 0 ? { hourlySchedule } : {}),
      };
    });

    const reconciledCost = data.days.reduce((s: number, d: any) => s + toNumericAmount(d.cost), 0);
    data.recommendedDays = data.days.length;
    if (reconciledCost > 0) {
      data.recommendedBudget = reconciledCost;
    }
    if (!data.destinationCountry && facts.destination.country) {
      data.destinationCountry = facts.destination.country;
    }
    if (!data.destinationCountryCode && facts.destination.countryCode) {
      data.destinationCountryCode = facts.destination.countryCode;
    }
    data.mismatchNotice = notices.join(' ');
    data.routeSummary = roundTrip
      ? `${facts.origin.name} → ${facts.destination.name} → ${facts.origin.name} (${facts.oneWayKm.toLocaleString('en-IN')} km one-way)`
      : `${facts.origin.name} → ${facts.destination.name} (${facts.oneWayKm.toLocaleString('en-IN')} km one-way)`;
    return JSON.stringify(data);
  } catch {
    return rawJsonStr;
  }
}

function enforceMultiStopRouteOnItinerary(
  rawJsonStr: string,
  facts: MultiStopRouteFacts,
  requestedDays: number,
  requestedBudget: number
): string {
  try {
    const cleaned = rawJsonStr.replace(/```json|```/gi, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/)?.[0] || cleaned;
    const data = JSON.parse(match);
    if (!data || !Array.isArray(data.days) || data.days.length === 0) return rawJsonStr;

    const notices: string[] = [];
    if (typeof data.mismatchNotice === 'string' && data.mismatchNotice.trim()) {
      notices.push(data.mismatchNotice.trim());
    }

    if (!facts.modePossible) {
      data.feasible = false;
      if (!notices.some((n) => n.toLowerCase().includes('not possible') || n.toLowerCase().includes('requires flight'))) {
        notices.unshift(facts.modeInfeasibleReason);
      }
    }

    if (requestedDays > 0 && requestedDays < facts.minTotalDays) {
      data.feasible = false;
      data.recommendedDays = Math.max(Number(data.recommendedDays) || 0, facts.minTotalDays);
      if (!notices.some((n) => n.toLowerCase().includes('day'))) {
        notices.unshift(
          `Requested ${requestedDays} day(s) is not enough to cover ${facts.chainLabels.join(' → ')} (~${facts.estimatedTotalKm.toLocaleString('en-IN')} km across ${facts.legs.length} legs via ${facts.mode}). Needs at least ${facts.minTotalDays} days.`
        );
      }
    }

    if (requestedBudget > 0 && facts.estimatedMinBudget > requestedBudget * 1.15) {
      data.feasible = false;
      data.recommendedBudget = Math.max(Number(data.recommendedBudget) || 0, facts.estimatedMinBudget);
      const sumCost = data.days.reduce((s: number, d: any) => s + (Number(d.cost) || 0), 0);
      if (sumCost < facts.estimatedMinBudget * 0.9) {
        const ratio = facts.estimatedMinBudget / Math.max(1, sumCost);
        data.days.forEach((d: any) => {
          d.cost = Math.max(1000, Math.round((Number(d.cost) || 2500) * ratio));
        });
      }
      if (!notices.some((n) => n.toLowerCase().includes('budget') || n.includes(facts.estimatedMinBudget.toLocaleString('en-IN')))) {
        notices.push(
          `Your ₹${requestedBudget.toLocaleString('en-IN')} budget does not cover this ${facts.legs.length}-leg multi-stop circuit (~₹${facts.estimatedMinBudget.toLocaleString('en-IN')} realistic minimum).`
        );
      }
    }

    const seenDays = new Set<number>();
    const filteredDays = data.days.filter((d: any, idx: number) => {
      const num = Number(d?.day) || idx + 1;
      if (seenDays.has(num)) return false;
      seenDays.add(num);
      return true;
    });
    const isSingleDayResult = filteredDays.length === 1;
    data.days = filteredDays.map((d: any, idx: number) => {
      const distNum = Math.max(0, Math.round(Number(d?.distanceKm) || 0));
      const costNum = Math.max(0, Math.round(Number(d?.cost) || 0));
      const cleanStops = Array.isArray(d?.stops)
        ? d.stops
            .filter((s: any) => s?.name && Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng)))
            .map((s: any) => ({
              name: String(s.name).trim(),
              lat: Number(s.lat),
              lng: Number(s.lng),
              day: idx + 1,
              km: Math.max(0, Math.round(Number(s.km) || 0)),
              ...(s.image ? { image: String(s.image) } : {}),
            }))
        : [];
      const hourlySchedule = normalizeHourlySchedule(d?.hourlySchedule, d, isSingleDayResult);
      return {
        ...d,
        day: idx + 1,
        title: String(d?.title || `Step ${idx + 1}`).replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '').trim() || `Day ${idx + 1} Plan`,
        distanceKm: distNum,
        cost: costNum,
        activities: Array.isArray(d?.activities)
          ? d.activities.map((a: any) => String(a || '').trim()).filter(Boolean)
          : [],
        tip: String(d?.tip || 'Start early to cover transit and sightseeing smoothly.').trim(),
        stops: cleanStops,
        ...(hourlySchedule.length > 0 ? { hourlySchedule } : {}),
      };
    });

    // Ensure cumulative distance across days isn't wildly below real multi-leg total
    const rawTotalDist = data.days.reduce((s: number, d: any) => s + (Number(d.distanceKm) || 0), 0);
    if (facts.modePossible && rawTotalDist < facts.estimatedTotalKm * 0.72 && data.days.length > 0) {
      const scale = facts.estimatedTotalKm / Math.max(1, rawTotalDist);
      data.days.forEach((d: any) => {
        d.distanceKm = Math.max(25, Math.round((Number(d.distanceKm) || 50) * scale));
      });
    }

    const reconciledCost = data.days.reduce((s: number, d: any) => s + (Number(d.cost) || 0), 0);
    data.recommendedDays = data.days.length;
    if (reconciledCost > 0) {
      data.recommendedBudget = reconciledCost;
    }
    data.mismatchNotice = notices.join(' ');
    data.routeSummary = `${facts.chainLabels.join(' → ')} (~${facts.estimatedTotalKm.toLocaleString('en-IN')} km ${facts.roundTrip ? 'circuit' : 'route'})`;
    return JSON.stringify(data);
  } catch {
    return rawJsonStr;
  }
}

function normalizeGenericItinerary(rawJsonStr: string, tripMeta?: any): string {
  const data = parseCleanGeminiJson(rawJsonStr);
  if (!data || !Array.isArray(data.days) || data.days.length === 0) return rawJsonStr;
  const seenDays = new Set<number>();
  const filteredDays = data.days.filter((d: any, idx: number) => {
    const num = toNumericAmount(d?.day) || idx + 1;
    if (seenDays.has(num)) return false;
    seenDays.add(num);
    return true;
  });
  const isSingleDayResult = filteredDays.length === 1;
  data.days = filteredDays.map((d: any, idx: number) => {
    const cleanStops = Array.isArray(d?.stops)
      ? d.stops
          .filter((s: any) => s?.name && Number.isFinite(Number(s?.lat)) && Number.isFinite(Number(s?.lng)))
          .map((s: any) => ({
            name: String(s.name).trim(),
            lat: Number(s.lat),
            lng: Number(s.lng),
            day: idx + 1,
            km: Math.max(0, Math.round(toNumericAmount(s.km))),
            ...(s.image ? { image: String(s.image) } : {}),
          }))
      : [];
    const hourlySchedule = normalizeHourlySchedule(d?.hourlySchedule, d, isSingleDayResult);
    return {
      ...d,
      day: idx + 1,
      title: String(d?.title || `Step ${idx + 1}`).replace(/^day\s*\d+\s*[:\-–—]?\s*/i, '').trim() || `Day ${idx + 1} Plan`,
      route: String(d?.route || tripMeta?.destination || 'Route').trim(),
      distanceKm: Math.max(0, Math.round(toNumericAmount(d?.distanceKm))),
      cost: Math.max(0, Math.round(toNumericAmount(d?.cost))),
      activities: Array.isArray(d?.activities)
        ? d.activities.map((a: any) => String(a || '').trim()).filter(Boolean)
        : [],
      tip: String(d?.tip || 'Start early to explore major sights comfortably.').trim(),
      stops: cleanStops,
      ...(hourlySchedule.length > 0 ? { hourlySchedule } : {}),
    };
  });
  const totalCost = data.days.reduce((s: number, d: any) => s + toNumericAmount(d.cost), 0);
  data.recommendedDays = data.days.length;
  if (totalCost > 0) data.recommendedBudget = totalCost;
  data.feasible = typeof data.feasible === 'boolean' ? data.feasible : !String(data.mismatchNotice || '').trim();
  data.mismatchNotice = String(data.mismatchNotice || '').trim();
  data.routeSummary = String(data.routeSummary || `${tripMeta?.origin || ''} → ${tripMeta?.destination || ''}`.trim()).trim();
  return JSON.stringify(data);
}

const ITINERARY_SYSTEM_INSTRUCTION =
  'You are TravelAI, a world-class global travel planner covering EVERY country, island, city, mountain, and region on Earth.\n' +
  'Output ONLY a single valid JSON object (no markdown fences, no commentary) with this exact shape:\n' +
  '{"feasible":boolean,"mismatchNotice":string,"recommendedDays":number,"recommendedBudget":number,"routeSummary":string,"destinationCountry":string,"destinationFlag":string,"permitsRequired":string,"bestTimeTip":string,"localGuideTips":string[],"localFoodsToTry":string[],"days":[{"day":number,"title":string,"route":string,"distanceKm":number,"cost":number,"activities":string[],"tip":string,"hourlySchedule":[{"time":string,"endTime":string,"title":string,"location":string,"checkpoint":string,"guidance":string,"costInr":number}],"stops":[{"name":string,"lat":number,"lng":number,"day":number,"km":number}]}]}\n' +
  'CRITICAL RULES:\n' +
  '1. GLOBAL REALISM & MODE FIDELITY: Plan accurately from ANY origin to ANY destination worldwide. If land/rail/bus crossing is physically impossible (e.g. India to Switzerland, USA to Japan, islands), set feasible=false, explain clearly in mismatchNotice, and use realistic Flight legs + local rail/road/ferry transit. If continental land travel is requested (e.g. Paris to Switzerland, Delhi to Manali, LA to Vegas), strictly use requested mode without planes/airports.\n' +
  '2. GEOGRAPHIC CLUSTERING & WAYPOINT ORDER: Follow the exact ordered sequence of stops requested without skipping or backtracking. Group each day within ONE cohesive local zone with accurate real-world lat/lng coordinates.\n' +
  '3. HONESTY & FEASIBILITY: Verify whether Days, Travelers, and INR Budget are realistically achievable across transit, hotels, local passes/visas, and food. If infeasible, set feasible=false, explain the exact shortfall in mismatchNotice, set recommendedDays & recommendedBudget to realistic totals, and generate ALL days.\n' +
  '4. ALL REQUESTED DAYS & EXACT MATH: Generate EVERY day from Day 1 to recommendedDays cleanly (never stop at Day 1 or skip days!). recommendedDays MUST equal days.length. recommendedBudget MUST equal exact sum of days[].cost. Keep activities concise (<=8 words) and tip 1 crisp sentence; for >=12 days use 2 activities/day and 1–2 stops/day so all days stay crisp and complete.\n' +
  '5. LOCAL GUIDE ESSENTIALS: Populate destinationCountry, destinationFlag emoji, permitsRequired (visas/passes like Schengen/Swiss Travel Pass/ILP), bestTimeTip, 3 practical localGuideTips, and 2–3 localFoodsToTry.\n' +
  '6. ONE-DAY HOUR-BY-HOUR GUIDE: Whenever the trip is a 1-day trip (or days.length === 1), populate days[0].hourlySchedule with 6–10 chronological checkpoints from early departure through safe evening return. Each item MUST include "time" (e.g. "05:30 AM"), optional "endTime", crisp "title", "location", "checkpoint" ("Departure"|"Transit"|"Sightseeing"|"Meal Break"|"Rest & Buffer"|"Return"), actionable step-by-step "guidance" (safety, water, tickets, cut-off times, transport cues) so the traveler finishes smoothly, and optional "costInr".';

const ITINERARY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    feasible: { type: Type.BOOLEAN },
    mismatchNotice: { type: Type.STRING },
    recommendedDays: { type: Type.NUMBER },
    recommendedBudget: { type: Type.NUMBER },
    routeSummary: { type: Type.STRING },
    permitsRequired: { type: Type.STRING },
    bestTimeTip: { type: Type.STRING },
    localGuideTips: { type: Type.ARRAY, items: { type: Type.STRING } },
    localFoodsToTry: { type: Type.ARRAY, items: { type: Type.STRING } },
    days: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          day: { type: Type.NUMBER },
          title: { type: Type.STRING },
          route: { type: Type.STRING },
          distanceKm: { type: Type.NUMBER },
          cost: { type: Type.NUMBER },
          activities: { type: Type.ARRAY, items: { type: Type.STRING } },
          tip: { type: Type.STRING },
          hourlySchedule: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                time: { type: Type.STRING },
                endTime: { type: Type.STRING },
                title: { type: Type.STRING },
                location: { type: Type.STRING },
                checkpoint: { type: Type.STRING },
                guidance: { type: Type.STRING },
                costInr: { type: Type.NUMBER },
              },
              required: ['time', 'title', 'guidance'],
            },
          },
          stops: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                lat: { type: Type.NUMBER },
                lng: { type: Type.NUMBER },
                day: { type: Type.NUMBER },
                km: { type: Type.NUMBER },
                image: { type: Type.STRING }
              },
              required: ['name', 'lat', 'lng', 'day', 'km']
            }
          }
        },
        required: ['day', 'title', 'route', 'distanceKm', 'cost', 'activities', 'tip', 'stops']
      }
    }
  },
  required: ['feasible', 'mismatchNotice', 'recommendedDays', 'recommendedBudget', 'routeSummary', 'days']
};

const LOCAL_GUIDE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    destination: { type: Type.STRING },
    headline: { type: Type.STRING },
    experienceSummary: { type: Type.STRING },
    idealDaysRange: { type: Type.STRING },
    bestMonths: { type: Type.STRING },
    permitsAndDocs: { type: Type.STRING },
    beginnerTips: { type: Type.ARRAY, items: { type: Type.STRING } },
    localFoods: { type: Type.ARRAY, items: { type: Type.STRING } },
    recommendedCorridors: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING },
          summary: { type: Type.STRING },
          stops: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                stopType: { type: Type.STRING },
                stayDays: { type: Type.NUMBER },
              },
              required: ['name', 'stopType', 'stayDays'],
            },
          },
        },
        required: ['id', 'label', 'summary', 'stops'],
      },
    },
    suggestedStops: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          name: { type: Type.STRING },
          role: { type: Type.STRING },
          stopType: { type: Type.STRING },
          stayDays: { type: Type.NUMBER },
          whyVisit: { type: Type.STRING },
          distanceHint: { type: Type.STRING },
        },
        required: ['id', 'name', 'role', 'stopType', 'stayDays', 'whyVisit'],
      },
    },
  },
  required: [
    'destination',
    'headline',
    'experienceSummary',
    'idealDaysRange',
    'bestMonths',
    'permitsAndDocs',
    'beginnerTips',
    'localFoods',
    'recommendedCorridors',
    'suggestedStops',
  ],
};

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const PORT = 3000; // Dev server must run on port 3000 per AI Studio runtime environment

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err: any) => {
  console.error('Uncaught exception:', err);
  if (err?.code === 'EADDRINUSE') {
    process.exit(1);
  }
});

server.on('error', (err: any) => {
  console.error('Server error:', err);
  if (err?.code === 'EADDRINUSE') {
    process.exit(1);
  }
});

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)');
  next();
});
app.use(express.json({ limit: '1mb' }));

// Lightweight liveness health endpoint (never exposes internal backend types, warnings, or config)
app.get('/api/health', async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    status: 'ok',
    name: 'TravelMate',
    serverGemini: hasGeminiKey,
  });
});

// Safe production readiness check endpoint:
// - Public callers receive minimal status only ({ status, productionMode, ready }) with accurate 200/503.
// - Detailed diagnostics and external probes (?probe=true) require authorized operational token (READINESS_ADMIN_TOKEN) and are rate-limited.
app.get('/api/ready', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const probeExternal = String(req.query.probe || '').toLowerCase() === 'true';
  const authorizedOps = isAuthorizedReadinessRequest({
    authorizationHeader: req.headers.authorization,
    tokenHeader: req.headers['x-readiness-token'],
  });

  if (probeExternal) {
    const ok = await enforceHttpRateLimit(
      req,
      res,
      [{ policy: RATE_LIMIT_POLICIES.searchProxy(), key: `ready_probe:${getClientIp(req)}` }],
      'Readiness probe rate limit exceeded.'
    );
    if (!ok) return;

    if (!authorizedOps) {
      res.status(403).json({
        error: 'External readiness probes require operational authorization.',
      });
      return;
    }
  }

  const report = await evaluateProductionReadiness({ probeExternal });
  res
    .status(report.ready ? 200 : 503)
    .json(authorizedOps ? report : toPublicReadinessSummary(report));
});

app.use('/api/auth', createCredentialsAuthRouter());

const ALLOWED_GEMINI_MODELS = new Set<string>([
  DEFAULT_TEXT_MODEL,
  FALLBACK_TEXT_MODEL,
  'gemini-3-flash-preview',
]);

function resolveAllowedModel(requestedModel: unknown): string {
  const m = typeof requestedModel === 'string' ? requestedModel.trim() : '';
  return ALLOWED_GEMINI_MODELS.has(m) ? m : DEFAULT_TEXT_MODEL;
}

function sanitizeBoundedText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.slice(0, maxLen);
}

async function checkAiRateLimit(req: express.Request, res: express.Response): Promise<boolean> {
  const ip = getClientIp(req);
  const requireAuthForAi = String(process.env.REQUIRE_AUTH_FOR_AI || '').toLowerCase() === 'true';
  if (requireAuthForAi && !req.authUser) {
    res.status(401).json({
      code: 'TOKEN_MISSING',
      error: 'Please sign in to use TravelAI.',
    });
    return false;
  }
  if (req.authUser) {
    return enforceHttpRateLimit(
      req,
      res,
      [
        { policy: RATE_LIMIT_POLICIES.aiAuthUser(), key: `uid:${req.authUser.uid}` },
        { policy: RATE_LIMIT_POLICIES.aiAuthIp(), key: `ip:${ip}` },
      ],
      'TravelAI rate limit exceeded.'
    );
  }
  return enforceHttpRateLimit(
    req,
    res,
    [{ policy: RATE_LIMIT_POLICIES.aiGuestIp(), key: `guest:${ip}` }],
    'Guest TravelAI limit reached. Sign in for higher limits.'
  );
}

async function checkProxyRateLimit(
  req: express.Request,
  res: express.Response,
  policy: RateLimitPolicy
): Promise<boolean> {
  const ip = getClientIp(req);
  const checks: Array<{ policy: RateLimitPolicy; key: string }> = [
    { policy, key: `ip:${ip}` },
  ];
  if (req.authUser) {
    checks.unshift({ policy, key: `uid:${req.authUser.uid}` });
  }
  return enforceHttpRateLimit(req, res, checks, 'Too many requests.');
}

// Strict authenticated endpoint issuing short-lived single-use tickets for /live WebSocket
app.post('/api/live/ticket', requireVerifiedFirebaseAuth, async (req, res) => {
  const user = req.authUser!;
  const ip = getClientIp(req);
  const ok = await enforceHttpRateLimit(
    req,
    res,
    [
      { policy: RATE_LIMIT_POLICIES.liveTicketUser(), key: `uid:${user.uid}` },
      { policy: RATE_LIMIT_POLICIES.liveTicketIp(), key: `ip:${ip}` },
    ],
    'Live voice ticket limit reached.'
  );
  if (!ok) return;
  const issued = issueLiveTicket(user);
  res.setHeader('Cache-Control', 'no-store');
  return res.json(issued);
});

// Immediately flush server-side block-edge cache when a verified user blocks/unblocks someone
app.post('/api/safety/invalidate-block', requireVerifiedFirebaseAuth, async (req, res) => {
  const user = req.authUser!;
  const targetUid = typeof req.body?.targetUid === 'string' ? req.body.targetUid.trim() : '';
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid) || targetUid === user.uid) {
    return res.status(400).json({ code: 'INVALID_PAYLOAD', error: 'Valid targetUid is required.' });
  }
  const ok = await enforceHttpRateLimit(
    req,
    res,
    [{ policy: RATE_LIMIT_POLICIES.chatEventsPerMin(), key: `block_inv:${user.uid}` }],
    'Too many safety updates.'
  );
  if (!ok) return;
  invalidateBlockEdgeCache(user.uid, targetUid);
  return res.json({ ok: true });
});

// Phase 3.1: Trust, Safety & Reporting endpoints (/api/reports, /api/admin/reports/*)
app.use('/api', createReportingRouter());

// Phase 3.2: Protected Human Moderator Dashboard API (/api/admin/moderation/*)
app.use('/api/admin/moderation', createAdminModerationRouter());

// Apply optional Bearer auth verification across AI and proxy routes:
// - Malformed/invalid/expired tokens are rejected immediately with 401.
// - Valid tokens attach req.authUser for per-user rate limits & authorization.
// - Unauthenticated requests remain allowed only under stricter guest/IP quotas.
app.use(
  [
    '/api/gemini',
    '/api/travelai',
    '/api/travel-ai',
    '/api/music',
    '/api/search',
    '/api/nav',
  ],
  optionalFirebaseAuth
);

const SYSTEM_PROMPT = `You are TravelAI, an expert, high-precision AI travel advisor.

Guidelines:
- Start with a clear 1-sentence intro tailored to the traveler's request.
- Organize answers with clean Markdown headers (## / ###), **bold** place names, transport timings, and INR (₹) costs (or local currency + INR equivalent for international trips).
- Geographic Accuracy: Group sights by real geographic zones (e.g., North vs South Goa, Kyoto vs Tokyo districts) and respect real transit durations—never place attractions in the wrong region or suggest impossible single-day hops.
- One-Day Trips (Hour-by-Hour Guidance): Whenever a user asks for a 1-day or same-day trip, split the ENTIRE day chronologically hour-by-hour (e.g. **05:30 AM – 06:30 AM**, **07:30 AM – 09:00 AM**, ..., evening return) with exact boarding/route cues, food/hydration pauses, cutoff times, and return safety guidance so they complete the journey comfortably.
- Sequential Days: For multi-day itineraries, write each day ONLY ONCE in strict sequential order (Day 1, Day 2, ...). Never duplicate Day 1 or mix overview and detail day headings. Use Morning / Afternoon / Evening bullets.
- Budget Table & Reality Check: Include a compact Markdown budget breakdown table whose itemized lines add up cleanly to the total, and call out any unrealistic timeline/budget upfront.
- End with a single > 💡 **Pro Tip:** with specific local insight (best season, permit, booking window, or scam/crowd avoidance).`;

function extractGroundingSources(response: any): Array<{ title: string; url: string }> {
  const chunks = response?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const sources: Array<{ title: string; url: string }> = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri || chunk?.maps?.uri;
    const title = chunk?.web?.title || chunk?.maps?.title;
    if (typeof uri === 'string' && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
      seen.add(uri);
      sources.push({
        title: String(title || new URL(uri).hostname).trim(),
        url: uri,
      });
    }
  }
  return sources.slice(0, 6);
}

function isJsonOnlyPrompt(systemInstruction?: string, promptText?: string): boolean {
  const combined = `${systemInstruction || ''}\n${promptText || ''}`;
  return /return\s+(?:only\s+)?valid\s+json|output\s+only\s+json|response_format/i.test(combined);
}

// Server-side Gemini 4 Hydrogen generate endpoint
app.post('/api/gemini/generate', async (req, res) => {
  try {
    if (!(await checkAiRateLimit(req, res))) return;
    if (!hasGeminiKey) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }

    const { prompt, contents, systemInstruction, history = [] } = req.body;
    const model = resolveAllowedModel(req.body?.model);
    const safeSystemInstruction = sanitizeBoundedText(systemInstruction, 4000);
    const safePrompt = sanitizeBoundedText(prompt || req.body?.message, 12000).trim();
    const safeContents = typeof contents === 'string' ? contents.slice(0, 16000).trim() : '';
    const safeHistory = Array.isArray(history) ? history.slice(-10) : [];

    if (!safePrompt && !safeContents) {
      return res.status(400).json({ error: 'A prompt or message is required.' });
    }

    let formattedContents: any;
    if (safeContents) {
      formattedContents = safeContents;
    } else if (safeHistory.length > 0) {
      formattedContents = [
        ...safeHistory.map((h: any) => ({
          role: h?.role === 'user' ? 'user' : 'model',
          parts: [{ text: sanitizeBoundedText(h?.text || h?.content, 8000) }],
        })),
        { role: 'user', parts: [{ text: safePrompt }] },
      ];
    } else {
      formattedContents = safePrompt;
    }

    const rawPromptStr = safePrompt;
    const isItinerary = req.body.mode === 'itinerary' || Boolean(req.body.jsonMode);
    const jsonOnlyChat = !isItinerary && isJsonOnlyPrompt(safeSystemInstruction, rawPromptStr);
    const isGemini4 = model.startsWith('gemini-4') || model.startsWith('gemini-3');

    const config: any = {
      ...(isGemini4
        ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
        : {}),
    };

    if (isItinerary) {
      config.systemInstruction = ITINERARY_SYSTEM_INSTRUCTION;
      config.responseMimeType = 'application/json';
    } else if (jsonOnlyChat) {
      config.systemInstruction = safeSystemInstruction || SYSTEM_PROMPT;
      config.responseMimeType = 'application/json';
    } else {
      config.systemInstruction = safeSystemInstruction || SYSTEM_PROMPT;
      if (req.body.enableSearch === true) {
        config.tools = [{ googleSearch: {} }];
      }
    }

    const { response, model: usedModel } = await generateContentWithModelFallback({
      primaryModel: model,
      contents: formattedContents,
      config,
      primaryTimeoutMs: 4500,
      fallbackTimeoutMs: isItinerary ? 26000 : 16000,
      maxTotalMs: isItinerary ? 36000 : 28000,
    });

    const reply = response?.text || '';
    if (!reply) {
      return res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
    }

    const sources = extractGroundingSources(response);
    return res.json({
      text: reply,
      reply,
      model: usedModel,
      ...(sources.length > 0 ? { sources } : {}),
    });
  } catch (err: any) {
    const { status, message } = extractGeminiError(err);
    console.warn(`Server generate error (${status}):`, message);
    return res.status(status).json({ error: message });
  }
});

// Server-side Gemini 4 Hydrogen streaming endpoint (Server-Sent Events)
app.post('/api/gemini/stream', async (req, res) => {
  try {
    if (!(await checkAiRateLimit(req, res))) return;
    if (!hasGeminiKey) {
      return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid request body.' });
    }

    const { prompt, contents, systemInstruction, history = [] } = req.body;
    const model = resolveAllowedModel(req.body?.model);
    const safeSystemInstruction = sanitizeBoundedText(systemInstruction, 4000);
    const safePrompt = sanitizeBoundedText(prompt || req.body?.message, 12000).trim();
    const safeContents = typeof contents === 'string' ? contents.slice(0, 16000).trim() : '';
    const safeHistory = Array.isArray(history) ? history.slice(-10) : [];

    if (!safePrompt && !safeContents) {
      return res.status(400).json({ error: 'A prompt or message is required.' });
    }

    let formattedContents: any;
    if (safeContents) {
      formattedContents = safeContents;
    } else if (safeHistory.length > 0) {
      formattedContents = [
        ...safeHistory.map((h: any) => ({
          role: h?.role === 'user' ? 'user' : 'model',
          parts: [{ text: sanitizeBoundedText(h?.text || h?.content, 8000) }],
        })),
        { role: 'user', parts: [{ text: safePrompt }] },
      ];
    } else {
      formattedContents = safePrompt;
    }

    const rawPromptStr = safePrompt;
    const routeResolved = await resolveRouteFactsFromRequest(rawPromptStr, req.body.tripMeta, 2500);
    const effectiveSystemPrompt = routeResolved?.multiFacts
      ? `${safeSystemInstruction || SYSTEM_PROMPT}\n\n${formatMultiStopRouteFactsForPrompt(routeResolved.multiFacts, routeResolved.requestedDays)}`
      : routeResolved?.singleFacts
        ? `${safeSystemInstruction || SYSTEM_PROMPT}\n\n${formatRouteFactsForPrompt(routeResolved.singleFacts, routeResolved.requestedDays)}`
        : (safeSystemInstruction || SYSTEM_PROMPT);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const controller = new AbortController();
    const overallTimer = setTimeout(() => controller.abort(), 38000);
    req.on('close', () => {
      clearTimeout(overallTimer);
      try { controller.abort(); } catch {}
    });

    let wroteAnyChunk = false;
    let collectedSources: Array<{ title: string; url: string }> = [];
    const useSearch = req.body.enableSearch === true && !isJsonOnlyPrompt(safeSystemInstruction, rawPromptStr);
    const streamCandidates = buildOrderedModelCandidates(model);
    let lastStreamErr: any = null;

    for (let idx = 0; idx < streamCandidates.length; idx++) {
      const candidateModel = streamCandidates[idx];
      const useThinking = candidateModel.startsWith('gemini-4') || candidateModel.startsWith('gemini-3-flash');
      const attemptController = new AbortController();
      // Guard only time-to-first-chunk; once streaming begins, clear this timer so long replies never abort mid-stream
      let firstByteTimer: ReturnType<typeof setTimeout> | null = setTimeout(
        () => attemptController.abort(),
        idx === 0 ? 5000 : 14000
      );
      const onParentAbort = () => attemptController.abort();
      controller.signal.addEventListener('abort', onParentAbort, { once: true });

      try {
        const responseStream = await ai.models.generateContentStream({
          model: candidateModel,
          contents: formattedContents,
          config: {
            systemInstruction: effectiveSystemPrompt,
            ...(useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
            abortSignal: attemptController.signal,
          },
        });

        for await (const chunk of responseStream) {
          if (chunk.text) {
            if (!wroteAnyChunk) {
              wroteAnyChunk = true;
              clearModelCooldown(candidateModel);
              if (firstByteTimer) {
                clearTimeout(firstByteTimer);
                firstByteTimer = null;
              }
            }
            res.write(`data: ${JSON.stringify({ text: chunk.text, model: candidateModel })}\n\n`);
          }
          const chunkSources = extractGroundingSources(chunk);
          if (chunkSources.length > 0) {
            collectedSources = chunkSources;
          }
        }

        if (firstByteTimer) clearTimeout(firstByteTimer);
        controller.signal.removeEventListener('abort', onParentAbort);
        if (wroteAnyChunk) break;
      } catch (geminiErr: any) {
        if (firstByteTimer) clearTimeout(firstByteTimer);
        controller.signal.removeEventListener('abort', onParentAbort);
        lastStreamErr = geminiErr;
        const parsed = extractGeminiError(geminiErr);
        if (parsed.retryable && !wroteAnyChunk) {
          markModelCooldown(candidateModel, parsed.status === 504 ? 120_000 : 90_000);
        }
        if (wroteAnyChunk || controller.signal.aborted) break;
      }
    }

    clearTimeout(overallTimer);
    if (!wroteAnyChunk) {
      const msg = lastStreamErr
        ? extractGeminiError(lastStreamErr).message
        : 'Gemini returned an empty stream.';
      res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
    } else if (collectedSources.length > 0) {
      res.write(`data: ${JSON.stringify({ sources: collectedSources, model })}\n\n`);
    }
    res.write('data: [DONE]\n\n');
    return res.end();
  } catch (err: any) {
    const { status, message } = extractGeminiError(err);
    if (!res.headersSent) {
      return res.status(status).json({ error: message });
    } else {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      res.write('data: [DONE]\n\n');
      return res.end();
    }
  }
});

// TravelAI unified server proxy powered directly by Gemini 4 Hydrogen
async function handleTravelAIRequest(req: express.Request, res: express.Response) {
  if (!(await checkAiRateLimit(req, res))) return;
  if (!hasGeminiKey) {
    return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const { message, messages, systemPrompt, history = [] } = req.body;
  const safeSystemPrompt = sanitizeBoundedText(systemPrompt, 4000);
  const isItinerary = req.body.mode === 'itinerary' || Boolean(req.body.jsonMode);

  const normalizedIncoming: Array<{ role: 'user' | 'assistant'; text: string }> =
    Array.isArray(messages) && messages.length > 0
      ? messages
          .slice(-12)
          .map((m: any) => ({
            role: (m?.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
            text: String(
              (Array.isArray(m?.parts) ? m.parts.map((p: any) => p?.text || '').join('\n') : '') ||
                m?.text ||
                m?.content ||
                ''
            ).trim().slice(0, 12000),
          }))
          .filter(m => m.text.length > 0)
      : [
          ...(Array.isArray(history) ? history.slice(-8) : []).map((m: any) => ({
            role: (m?.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant',
            text: String(m?.text || m?.content || '').trim().slice(0, 8000),
          })),
          ...(typeof message === 'string' && message.trim()
            ? [{ role: 'user' as const, text: message.trim().slice(0, 12000) }]
            : []),
        ].filter(m => m.text.length > 0);

  if (normalizedIncoming.length === 0) {
    return res.status(400).json({ error: 'Message is required' });
  }

  try {
    const latestUserText = normalizedIncoming[normalizedIncoming.length - 1]?.text || '';
    const routeResolved = await resolveRouteFactsFromRequest(
      latestUserText,
      req.body.tripMeta,
      isItinerary ? 2500 : 2000
    );
    const routeFactsText = routeResolved?.multiFacts
      ? `\n\n${formatMultiStopRouteFactsForPrompt(routeResolved.multiFacts, routeResolved.requestedDays)}`
      : routeResolved?.singleFacts
        ? `\n\n${formatRouteFactsForPrompt(routeResolved.singleFacts, routeResolved.requestedDays)}`
        : '';

    const formattedContents = normalizedIncoming.map((m, idx) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: idx === normalizedIncoming.length - 1 && routeFactsText ? `${m.text}${routeFactsText}` : m.text }],
    }));

    const jsonOnlyChat = !isItinerary && isJsonOnlyPrompt(safeSystemPrompt, latestUserText);
    const experienceLevel = req.body?.tripMeta?.experienceLevel === 'experienced' ? 'experienced' : 'beginner';
    const isOneDayRequest =
      Number(req.body?.tripMeta?.days) === 1 ||
      routeResolved?.requestedDays === 1 ||
      /\b(1[\s-]?day|one[\s-]?day|single[\s-]?day|day\s+trip)\b/i.test(latestUserText);
    const beginnerGuideInstruction =
      isItinerary && experienceLevel === 'beginner'
        ? '\n\nBEGINNER LOCAL GUIDE CO-PILOT MODE: The traveler is visiting for the first time and does not know this region. Act like a knowledgeable, caring local friend: mention practical highway/altitude acclimatization halts, permit counters, best early-morning arrival times, safe local transport conventions, and authentic regional dishes in day tips and localGuideTips.'
        : '';
    const oneDayGuideInstruction =
      isItinerary && isOneDayRequest
        ? '\n\nONE-DAY HOUR-BY-HOUR GUIDE MODE: This is a 1-day trip! Split the full day into 7–10 chronological hourly blocks in days[0].hourlySchedule from early morning departure until evening return home. Include practical step-by-step guidance at every hour (when to depart, where to board/park, ticket/water/footwear cues, lunch/rest break, sunset/return cutoff time, and safe arrival back home) so the traveler completes the journey smoothly and with satisfaction.'
        : '';

    const geminiConfig: any = isItinerary
      ? {
          systemInstruction: `${ITINERARY_SYSTEM_INSTRUCTION}${beginnerGuideInstruction}${oneDayGuideInstruction}${routeFactsText}`,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        }
      : jsonOnlyChat
        ? {
            systemInstruction: `${safeSystemPrompt || SYSTEM_PROMPT}${routeFactsText}`,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          }
        : {
            systemInstruction: `${safeSystemPrompt || SYSTEM_PROMPT}${routeFactsText}`,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...(req.body.enableSearch === true ? { tools: [{ googleSearch: {} }] } : {}),
          };

    const { response, model: usedModel } = await generateContentWithModelFallback({
      primaryModel: DEFAULT_TEXT_MODEL,
      contents: formattedContents,
      config: geminiConfig,
      primaryTimeoutMs: 4500,
      fallbackTimeoutMs: isItinerary ? 26000 : 16000,
      maxTotalMs: isItinerary ? 36000 : 28000,
    });

    const rawReply = response?.text || '';
    if (!rawReply) {
      return res.status(502).json({ error: 'TravelAI returned an empty response. Please try again.' });
    }

    const finalReply = isItinerary && routeResolved?.multiFacts
      ? enforceMultiStopRouteOnItinerary(
          rawReply,
          routeResolved.multiFacts,
          routeResolved.requestedDays,
          routeResolved.requestedBudget
        )
      : isItinerary && routeResolved?.singleFacts
        ? enforceRealRouteOnItinerary(
            rawReply,
            routeResolved.singleFacts,
            routeResolved.requestedDays,
            routeResolved.requestedBudget,
            routeResolved.roundTrip
          )
        : isItinerary
          ? normalizeGenericItinerary(rawReply, req.body?.tripMeta)
          : rawReply;

    const sources = extractGroundingSources(response);

    return res.json({
      text: finalReply,
      reply: finalReply,
      model: usedModel,
      ...(sources.length > 0 ? { sources } : {}),
      ...(routeResolved?.singleFacts ? { routeFacts: routeResolved.singleFacts } : {}),
      ...(routeResolved?.multiFacts ? { multiRouteFacts: routeResolved.multiFacts } : {}),
    });
  } catch (err: any) {
    const { status, message } = extractGeminiError(err);
    console.warn(`TravelAI request failed (${status}):`, message);
    return res.status(status).json({ error: message });
  }
}

app.post('/api/travelai', handleTravelAIRequest);
app.post('/api/travel-ai', handleTravelAIRequest);

const localGuideCache = new Map<string, { expiresAt: number; guide: any }>();

app.post('/api/travel-ai/local-guide', async (req, res) => {
  if (!(await checkAiRateLimit(req, res))) return;
  if (!hasGeminiKey) {
    return res.status(503).json({ error: 'Gemini API key is not configured on the server.' });
  }
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Invalid request body.' });
  }

  const origin = sanitizeBoundedText(req.body?.origin || 'Pune', 80).trim() || 'Pune';
  const destination = sanitizeBoundedText(req.body?.destination || '', 120).trim();
  const mode = sanitizeBoundedText(req.body?.mode || 'Car', 32).trim() || 'Car';

  if (destination.length < 3) {
    return res.status(400).json({ error: 'Destination must be at least 3 characters.' });
  }

  const cacheKey = `${origin.toLowerCase()}::${destination.toLowerCase()}::${mode.toLowerCase()}`;
  const cached = localGuideCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({ guide: cached.guide, cached: true });
  }

  try {
    const guidePrompt =
      `Act as an experienced, warm local travel guide helping a FIRST-TIME / BEGINNER traveler who knows nothing about ${destination}.\n` +
      `They are starting from ${origin} and travelling by ${mode}.\n` +
      `Provide practical, geographically accurate route mentoring:\n` +
      `1. "suggestedStops" (4 to 5 items): mix of:\n` +
      `   - role="nearby_region" or "enroute": Iconic neighboring regions or en-route cities worth exploring along the way from ${origin} to ${destination} (for example, if travelling from Pune/Mumbai to Leh Ladakh, suggest Rajasthan/Udaipur/Jaipur stopover, Chandigarh/Manali, Jispa acclimatization halt, or Srinagar return loop; for other destinations suggest real scenic corridor detours/gateways along that exact corridor!).\n` +
      `   - role="sightseeing": Essential must-see local sights or acclimatization stops inside/near ${destination}.\n` +
      `   - Set stopType="destination" for overnight hub cities and "sightseeing" for scenic passes/lakes/en-route stopovers.\n` +
      `2. "recommendedCorridors" (1 to 2 items): Complete logical multi-stop routes in exact geographic order (e.g. "Rajasthan + Manali + Leh Explorer" or classic valley circuit) with realistic stayDays per stop.\n` +
      `3. Concise "idealDaysRange", "bestMonths", "permitsAndDocs", 3 specific "beginnerTips" (safety, acclimatization/timing, local transport), and 3 authentic "localFoods".`;

    const { response, model: usedModel } = await generateContentWithModelFallback({
      primaryModel: DEFAULT_TEXT_MODEL,
      contents: guidePrompt,
      config: {
        systemInstruction:
          'You are TravelMate Local Guide AI covering any destination worldwide. Return ONLY valid JSON (no markdown fences) with keys: {"destination":string,"headline":string,"experienceSummary":string,"idealDaysRange":string,"bestMonths":string,"permitsAndDocs":string,"beginnerTips":string[],"localFoods":string[],"recommendedCorridors":[{"id":string,"label":string,"summary":string,"stops":[{"name":string,"stopType":"destination"|"sightseeing","stayDays":number}]}],"suggestedStops":[{"id":string,"name":string,"role":"nearby_region"|"enroute"|"sightseeing","stopType":"destination"|"sightseeing","stayDays":number,"whyVisit":string,"distanceHint":string}]}. Never suggest off-route detours that make no geographic sense.',
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
      primaryTimeoutMs: 5500,
      fallbackTimeoutMs: 14000,
      maxTotalMs: 22000,
    });

    const raw = response?.text || '';
    const guide = parseCleanGeminiJson(raw);
    if (!guide) {
      return res.status(502).json({ error: 'Local guide returned an incomplete response.' });
    }

    if (localGuideCache.size >= 200) {
      const oldest = localGuideCache.keys().next().value;
      if (oldest) localGuideCache.delete(oldest);
    }
    localGuideCache.set(cacheKey, { expiresAt: Date.now() + 30 * 60 * 1000, guide });

    return res.json({ guide, model: usedModel });
  } catch (err: any) {
    const { status, message } = extractGeminiError(err);
    return res.status(status).json({ error: message });
  }
});

function decodeHtmlEntities(str: string): string {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function normalizeSaavnSong(r: any): any | null {
  const downloads = Array.isArray(r?.downloadUrl) ? r.downloadUrl : [];
  const picked =
    downloads.find((d: any) => d?.quality === '160kbps') ||
    downloads.find((d: any) => d?.quality === '96kbps') ||
    downloads[downloads.length - 1];
  if (!picked?.url || !r?.name) return null;

  const title = decodeHtmlEntities(r.name);
  const isKaraoke =
    /\b(karaoke|8d audio|slowed|reverb)\b/i.test(title) &&
    String(r?.language || '').toLowerCase() === 'instrumental';
  if (isKaraoke) return null;

  const artists = Array.isArray(r?.artists?.primary)
    ? r.artists.primary
        .map((a: any) => decodeHtmlEntities(a?.name || ''))
        .filter(Boolean)
        .join(', ')
    : '';
  const imgs = Array.isArray(r?.image) ? r.image : [];
  const art = imgs[imgs.length - 1]?.url || imgs[0]?.url || '';
  const durSec = Number(r?.duration) || 180;
  if (durSec < 35 || durSec > 600) return null;

  return {
    id: `saavn-${r.id}`,
    title,
    artist: artists || 'Featured Artist',
    album: decodeHtmlEntities(r?.album?.name || ''),
    genre: String(r?.language || 'Music').replace(/^./, (c: string) => c.toUpperCase()),
    year: String(r?.year || ''),
    artworkUrl: art,
    previewUrl: picked.url,
    durationMs: durSec * 1000,
    isFullTrack: true
  };
}

function normalizeAudiusTrack(t: any): any | null {
  if (!t?.id || !t?.title) return null;
  if (t?.is_streamable === false) return null;
  const title = String(t.title).trim();
  if (/^au_[a-z0-9_]+$/i.test(title)) return null;
  const durSec = Number(t?.duration);
  if (!Number.isFinite(durSec) || durSec < 35 || durSec > 600) return null;
  if (durSec > 390 && /\b(playlist|nonstop|jukebox|megamix|mixtape|radio\s*show|greatest\s*hits)\b/i.test(title)) {
    return null;
  }
  const art = t?.artwork?.['480x480'] || t?.artwork?.['150x150'] || '';
  const yr = t?.release_date ? String(t.release_date).slice(0, 4) : '';
  return {
    id: `audius-${t.id}`,
    title,
    artist: String(t?.user?.name || 'Indie Artist'),
    album: String(t?.mood || ''),
    genre: String(t?.genre || 'Global'),
    year: yr,
    artworkUrl: art,
    previewUrl: `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(String(t.id))}/stream?app_name=TravelMate`,
    durationMs: durSec * 1000,
    isFullTrack: true
  };
}

function normalizeItunesTrack(r: any): any | null {
  if (!r?.previewUrl || !r?.trackName) return null;
  return {
    id: `itunes-${r.trackId}`,
    title: String(r.trackName || ''),
    artist: String(r.artistName || 'Artist'),
    album: String(r.collectionName || ''),
    genre: String(r.primaryGenreName || 'Music'),
    year: r.releaseDate ? String(r.releaseDate).slice(0, 4) : '',
    artworkUrl: String(r.artworkUrl100 || r.artworkUrl60 || '').replace('100x100bb', '300x300bb'),
    previewUrl: String(r.previewUrl || ''),
    durationMs: 30000,
    isFullTrack: false
  };
}

function normalizeDeezerTrack(t: any): any | null {
  if (!t?.id || !t?.title || !t?.preview) return null;
  return {
    id: `deezer-${t.id}`,
    title: String(t.title_short || t.title || ''),
    artist: String(t?.artist?.name || 'Artist'),
    album: String(t?.album?.title || ''),
    genre: 'Popular',
    year: '',
    artworkUrl: String(t?.album?.cover_medium || t?.album?.cover || ''),
    previewUrl: String(t.preview),
    durationMs: 30000,
    isFullTrack: false
  };
}

const TRENDING_PLAYLIST_MAP: Record<
  string,
  {
    playlistIds: string[];
    saavnQueries: string[];
    itunesQueries?: { term: string; country: string }[];
    deezerQueries?: string[];
    audiusQuery?: string;
    rssCountry?: string;
    globalMode?: boolean;
  }
> = {
  trending: {
    playlistIds: ['1134548194', '47599074', '1134543272'],
    saavnQueries: ['trending hindi hits', 'bollywood travel songs', 'top viral india'],
    itunesQueries: [{ term: 'top hits india', country: 'IN' }],
    deezerQueries: ['top hits 2026'],
    rssCountry: 'IN'
  },
  all: {
    playlistIds: ['1134548194', '63116930', '47599074'],
    saavnQueries: ['viral hits', 'top travel songs'],
    itunesQueries: [{ term: 'top pop hits', country: 'US' }, { term: 'indie road trip', country: 'US' }],
    deezerQueries: ['global viral hits'],
    rssCountry: 'IN',
    globalMode: true
  },
  roadtrip: {
    playlistIds: [],
    saavnQueries: ['safarnama ilahi', 'hindi road trip songs', 'highway drive bollywood'],
    itunesQueries: [{ term: 'road trip indie folk', country: 'US' }, { term: 'acoustic travel', country: 'US' }],
    audiusQuery: 'road trip acoustic indie',
    globalMode: false
  },
  devotional: {
    playlistIds: [],
    saavnQueries: ['kedarnath namo namo shiv tandav', 'shiva ambient bhajan', 'har har shambhu'],
    itunesQueries: [{ term: 'shiv tandav kedarnath', country: 'IN' }, { term: 'peaceful bansuri flute', country: 'IN' }],
    audiusQuery: 'himalayan flute meditation'
  },
  lofi: {
    playlistIds: [],
    saavnQueries: ['hindi lofi chill travel', 'bollywood lofi'],
    itunesQueries: [{ term: 'lofi chill beats travel', country: 'US' }, { term: 'ambient guitar relax', country: 'US' }],
    audiusQuery: 'lofi chill beats ambient',
    globalMode: true
  },
  hindi: {
    playlistIds: ['1134543272', '47599074'],
    saavnQueries: ['latest hindi hits', 'arijit singh travel hits', 'new bollywood romantic'],
    itunesQueries: [{ term: 'latest hindi bollywood', country: 'IN' }],
    rssCountry: 'IN'
  },
  punjabi: {
    playlistIds: ['4144832', '3958470'],
    saavnQueries: ['latest punjabi hits', 'diljit dosanjh ap dhillon'],
    itunesQueries: [{ term: 'punjabi hits', country: 'IN' }],
    rssCountry: 'IN'
  },
  tamil: {
    playlistIds: ['1266069738'],
    saavnQueries: ['latest tamil hits', 'anirudh tamil hits'],
    itunesQueries: [{ term: 'tamil hits', country: 'IN' }],
    rssCountry: 'IN'
  },
  telugu: {
    playlistIds: ['1266094331', '1134643225'],
    saavnQueries: ['latest telugu hits', 'tollywood hits'],
    itunesQueries: [{ term: 'telugu hits', country: 'IN' }],
    rssCountry: 'IN'
  },
  marathi: {
    playlistIds: ['1170578819', '3722761'],
    saavnQueries: ['latest marathi songs', 'ajay atul marathi hits'],
    itunesQueries: [{ term: 'marathi hits', country: 'IN' }]
  },
  english: {
    playlistIds: ['63116930'],
    saavnQueries: ['english pop hits', 'indie travel english'],
    itunesQueries: [{ term: 'pop hits 2026', country: 'US' }, { term: 'road trip indie', country: 'US' }],
    deezerQueries: ['english pop hits'],
    audiusQuery: 'indie pop road trip',
    globalMode: true
  },
  korean: {
    playlistIds: [],
    saavnQueries: ['bts blackpink'],
    itunesQueries: [{ term: 'kpop hits', country: 'US' }, { term: 'korean pop', country: 'KR' }],
    deezerQueries: ['kpop hits'],
    audiusQuery: 'kpop',
    globalMode: true
  },
  japanese: {
    playlistIds: [],
    saavnQueries: ['anime opening', 'studio ghibli'],
    itunesQueries: [{ term: 'jpop hits', country: 'JP' }, { term: 'city pop japan', country: 'JP' }],
    deezerQueries: ['jpop hits'],
    audiusQuery: 'city pop japan',
    globalMode: true
  },
  spanish: {
    playlistIds: [],
    saavnQueries: ['latin hits'],
    itunesQueries: [{ term: 'latin pop hits', country: 'ES' }, { term: 'reggaeton hits', country: 'ES' }],
    deezerQueries: ['latin pop hits'],
    audiusQuery: 'latin reggaeton',
    globalMode: true
  },
  french: {
    playlistIds: [],
    saavnQueries: [],
    itunesQueries: [{ term: 'french pop hits', country: 'FR' }, { term: 'chanson francaise', country: 'FR' }],
    deezerQueries: ['french pop'],
    audiusQuery: 'french chill',
    globalMode: true
  },
  arabic: {
    playlistIds: [],
    saavnQueries: [],
    itunesQueries: [{ term: 'arabic pop hits', country: 'AE' }, { term: 'arabic chill', country: 'AE' }],
    deezerQueries: ['arabic pop'],
    audiusQuery: 'arabic oud',
    globalMode: true
  }
};

const trendingResponseCache = new Map<string, { expiresAt: number; tracks: any[] }>();
const searchResponseCache = new Map<string, { expiresAt: number; tracks: any[] }>();
const MAX_TRENDING_CACHE_ENTRIES = 120;
const MAX_SEARCH_CACHE_ENTRIES = 250;

function setBoundedResponseCache(
  map: Map<string, { expiresAt: number; tracks: any[] }>,
  key: string,
  value: { expiresAt: number; tracks: any[] },
  maxEntries: number
) {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
  map.set(key, value);
}

// Live Latest & Trending Full-Track Songs Endpoint (2025-2026 Charts + Playlists)
app.get('/api/music/trending', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.musicProxy()))) return;
  try {
    const lang = String(req.query.lang || 'trending').toLowerCase().slice(0, 32);
    const limit = Math.min(24, Math.max(1, Number(req.query.limit) || 18));
    const cacheKey = `${lang}:${limit}`;
    const cached = trendingResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.tracks.length > 0) {
      return res.json({ tracks: cached.tracks });
    }

    const cfg = TRENDING_PLAYLIST_MAP[lang] || TRENDING_PLAYLIST_MAP.trending;
    const tasks: Promise<{ type: string; items: any[] }>[] = [];

    // 1. Live editorial Top playlists from Saavn
    for (const pid of cfg.playlistIds) {
      tasks.push(
        fetch(`https://saavn.sumit.co/api/playlists?id=${encodeURIComponent(pid)}&limit=18`, {
          signal: AbortSignal.timeout(4500)
        })
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'saavn-list', items: d?.data?.songs || [] }))
          .catch(() => ({ type: 'saavn-list', items: [] }))
      );
    }

    // 2. Targeted Saavn queries
    for (const q of cfg.saavnQueries) {
      tasks.push(
        fetch(`https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=12`, {
          signal: AbortSignal.timeout(4500)
        })
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'saavn-list', items: d?.data?.results || [] }))
          .catch(() => ({ type: 'saavn-list', items: [] }))
      );
    }

    // 3. Weekly Trending or language search on Audius (full-length <=10m tracks)
    if (lang === 'trending' || lang === 'all') {
      tasks.push(
        fetch('https://discoveryprovider.audius.co/v1/tracks/trending?time=week&limit=14&app_name=TravelMate', {
          signal: AbortSignal.timeout(4500)
        })
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'audius-list', items: d?.data || [] }))
          .catch(() => ({ type: 'audius-list', items: [] }))
      );
    } else if (cfg.audiusQuery) {
      tasks.push(
        fetch(
          `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(cfg.audiusQuery)}&app_name=TravelMate`,
          { signal: AbortSignal.timeout(4500) }
        )
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'audius-list', items: d?.data || [] }))
          .catch(() => ({ type: 'audius-list', items: [] }))
      );
    }

    // 4. iTunes catalog search for regional & global hits
    for (const iq of cfg.itunesQueries || []) {
      tasks.push(
        fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(iq.term)}&country=${iq.country}&media=music&entity=song&limit=10`,
          { signal: AbortSignal.timeout(4500) }
        )
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'itunes-list', items: d?.results || [] }))
          .catch(() => ({ type: 'itunes-list', items: [] }))
      );
    }

    // 5. Deezer search / charts for fast global MP3 catalog resilience
    for (const dq of cfg.deezerQueries || []) {
      tasks.push(
        fetch(`https://api.deezer.com/search?q=${encodeURIComponent(dq)}&limit=10`, {
          signal: AbortSignal.timeout(4500)
        })
          .then(r => (r.ok ? r.json() : null))
          .then(d => ({ type: 'deezer-list', items: d?.data || [] }))
          .catch(() => ({ type: 'deezer-list', items: [] }))
      );
    }

    // 6. Apple RSS Live Top Charts for Indian regional / trending feeds -> resolve to Saavn full tracks
    if (cfg.rssCountry && !cfg.globalMode) {
      tasks.push(
        fetch(`https://itunes.apple.com/${cfg.rssCountry.toLowerCase()}/rss/topsongs/limit=6/json`, {
          signal: AbortSignal.timeout(4000)
        })
          .then(r => (r.ok ? r.json() : null))
          .then(async feed => {
            const entries = Array.isArray(feed?.feed?.entry) ? feed.feed.entry.slice(0, 4) : [];
            const resolved = await Promise.all(
              entries.map(async (e: any) => {
                const title = String(e?.['im:name']?.label || '').replace(/\s*\(From.*\)/i, '').trim();
                const artist = String(e?.['im:artist']?.label || '').split(/[,&]/)[0].trim();
                if (!title) return null;
                const q = `${title} ${artist}`.trim();
                const r = await fetch(
                  `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=1`,
                  { signal: AbortSignal.timeout(3500) }
                )
                  .then(x => (x.ok ? x.json() : null))
                  .catch(() => null);
                return r?.data?.results?.[0] || null;
              })
            );
            return { type: 'saavn-list', items: resolved.filter(Boolean) };
          })
          .catch(() => ({ type: 'saavn-list', items: [] }))
      );
    }

    const settled = await Promise.all(tasks);
    const saavnPool: any[] = [];
    const audiusPool: any[] = [];
    const itunesPool: any[] = [];
    const deezerPool: any[] = [];

    for (const block of settled) {
      if (block.type === 'saavn-list') {
        for (const r of block.items) {
          const norm = normalizeSaavnSong(r);
          if (norm) saavnPool.push(norm);
        }
      } else if (block.type === 'audius-list') {
        for (const t of block.items) {
          const norm = normalizeAudiusTrack(t);
          if (norm) audiusPool.push(norm);
        }
      } else if (block.type === 'itunes-list') {
        for (const r of block.items) {
          const norm = normalizeItunesTrack(r);
          if (norm) itunesPool.push(norm);
        }
      } else if (block.type === 'deezer-list') {
        for (const t of block.items) {
          const norm = normalizeDeezerTrack(t);
          if (norm) deezerPool.push(norm);
        }
      }
    }

    const merged: any[] = [];
    const seen = new Set<string>();
    const pools = cfg.globalMode
      ? [audiusPool, itunesPool, deezerPool, saavnPool]
      : [saavnPool, audiusPool, deezerPool, itunesPool];
    const maxLen = Math.max(...pools.map(p => p.length), 0);

    for (let i = 0; i < maxLen; i++) {
      for (const list of pools) {
        const item = list[i];
        if (!item) continue;
        const key = `${item.title.toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^a-z0-9\u00C0-\uFFFF]/g, '').slice(0, 24)}-${item.artist.toLowerCase().split(/[,&]/)[0].replace(/[^a-z0-9\u00C0-\uFFFF]/g, '').slice(0, 16)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
    }

    const resultTracks = merged.slice(0, limit);
    if (resultTracks.length > 0) {
      setBoundedResponseCache(
        trendingResponseCache,
        cacheKey,
        {
          expiresAt: Date.now() + 5 * 60 * 1000,
          tracks: resultTracks
        },
        MAX_TRENDING_CACHE_ENTRIES
      );
    }
    return res.json({ tracks: resultTracks });
  } catch (err: any) {
    console.error('Trending feed error:', err);
    return res.status(500).json({ error: 'Trending feed failed', tracks: [] });
  }
});

// Multilingual Music Search & CORS-safe Audio Proxy for Digital Travel Journals
app.get('/api/music/search', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.musicProxy()))) return;
  try {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) {
      return res.json({ tracks: [] });
    }
    const rawCountry = String(req.query.country || 'IN').toUpperCase().replace(/[^A-Z]/g, '');
    const country = rawCountry.length === 2 ? rawCountry : 'IN';
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 24));
    const qLower = q.toLowerCase();

    const cacheKey = `${qLower}:${country}:${limit}`;
    const cached = searchResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now() && cached.tracks.length > 0) {
      return res.json({ tracks: cached.tracks });
    }

    const [saavnRes, saavnArtistsRes, audiusRes, itunesRes, deezerRes] = await Promise.allSettled([
      fetch(`https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(q)}&limit=16`, {
        signal: AbortSignal.timeout(5000)
      }).then(r => (r.ok ? r.json() : null)),
      fetch(`https://saavn.sumit.co/api/search/artists?query=${encodeURIComponent(q)}&limit=2`, {
        signal: AbortSignal.timeout(4500)
      }).then(async r => {
        if (!r.ok) return null;
        const d = await r.json();
        const topArtist = Array.isArray(d?.data?.results) ? d.data.results[0] : null;
        if (!topArtist?.id || !topArtist?.name) return null;
        const artistName = String(topArtist.name).toLowerCase();
        if (!artistName.includes(qLower) && !qLower.includes(artistName)) return null;
        const songsRes = await fetch(
          `https://saavn.sumit.co/api/artists/${encodeURIComponent(String(topArtist.id))}/songs?page=0`,
          { signal: AbortSignal.timeout(4500) }
        );
        return songsRes.ok ? songsRes.json() : null;
      }),
      fetch(
        `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(q)}&app_name=TravelMate`,
        { signal: AbortSignal.timeout(5000) }
      ).then(r => (r.ok ? r.json() : null)),
      fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&country=${country}&media=music&entity=song&limit=12`,
        { signal: AbortSignal.timeout(5000) }
      ).then(r => (r.ok ? r.json() : null)),
      fetch(
        `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=12`,
        { signal: AbortSignal.timeout(4500) }
      ).then(r => (r.ok ? r.json() : null))
    ]);

    const saavnTracks: any[] = [];
    if (saavnRes.status === 'fulfilled' && Array.isArray(saavnRes.value?.data?.results)) {
      for (const r of saavnRes.value.data.results) {
        const norm = normalizeSaavnSong(r);
        if (norm) saavnTracks.push(norm);
      }
    }

    const saavnArtistTracks: any[] = [];
    if (saavnArtistsRes.status === 'fulfilled' && Array.isArray(saavnArtistsRes.value?.data?.songs)) {
      for (const r of saavnArtistsRes.value.data.songs.slice(0, 10)) {
        const norm = normalizeSaavnSong(r);
        if (norm) saavnArtistTracks.push(norm);
      }
    }

    const audiusTracks: any[] = [];
    if (audiusRes.status === 'fulfilled' && Array.isArray(audiusRes.value?.data)) {
      for (const t of audiusRes.value.data.slice(0, limit)) {
        const norm = normalizeAudiusTrack(t);
        if (norm) audiusTracks.push(norm);
      }
    }

    const itunesTracks: any[] = [];
    if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
      for (const r of itunesRes.value.results) {
        const norm = normalizeItunesTrack(r);
        if (norm) itunesTracks.push(norm);
      }
    }

    const deezerTracks: any[] = [];
    if (deezerRes.status === 'fulfilled' && Array.isArray(deezerRes.value?.data)) {
      for (const t of deezerRes.value.data) {
        const norm = normalizeDeezerTrack(t);
        if (norm) deezerTracks.push(norm);
      }
    }

    const merged: any[] = [];
    const seenKeys = new Set<string>();
    const makeKey = (item: any) =>
      `${String(item.title || '')
        .toLowerCase()
        .replace(/\([^)]*\)/g, '')
        .replace(/[^a-z0-9\u00C0-\uFFFF]/g, '')
        .slice(0, 24)}-${String(item.artist || '')
        .split(/[,&]/)[0]
        .toLowerCase()
        .replace(/[^a-z0-9\u00C0-\uFFFF]/g, '')
        .slice(0, 16)}`;

    const orderedPools =
      country === 'IN'
        ? [saavnTracks, saavnArtistTracks, audiusTracks, itunesTracks, deezerTracks]
        : [audiusTracks, saavnTracks, saavnArtistTracks, itunesTracks, deezerTracks];

    const maxLen = Math.max(...orderedPools.map(p => p.length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const pool of orderedPools) {
        const item = pool[i];
        if (!item) continue;
        const key = makeKey(item);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        merged.push(item);
      }
    }

    const resultTracks = merged.slice(0, limit);
    if (resultTracks.length > 0) {
      setBoundedResponseCache(
        searchResponseCache,
        cacheKey,
        {
          expiresAt: Date.now() + 2 * 60 * 1000,
          tracks: resultTracks
        },
        MAX_SEARCH_CACHE_ENTRIES
      );
    }
    return res.json({ tracks: resultTracks });
  } catch (err: any) {
    console.error('Music search error:', err);
    return res.status(500).json({ error: 'Music search failed', tracks: [] });
  }
});

// Public Figures & Big Personalities Search (strictly pinned to en.wikipedia.org + cached)
const publicFiguresCache = new Map<string, { expiresAt: number; figures: any[] }>();
app.get('/api/search/public-figures', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.searchProxy()))) return;
  try {
    const rawQ = String(req.query.q || '').trim().replace(/^@+/, '').slice(0, 80);
    if (rawQ.length < 2) {
      return res.json({ figures: [] });
    }
    const cacheKey = rawQ.toLowerCase();
    const cached = publicFiguresCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ figures: cached.figures });
    }

    const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrsearch=${encodeURIComponent(
      rawQ
    )}&gsrlimit=6&prop=pageimages|pageterms|extracts&piprop=thumbnail&pithumbsize=240&exintro=1&explaintext=1&exsentences=2`;

    const wikiRes = await fetch(wikiUrl, {
      headers: { 'User-Agent': 'TravelMate/1.0 (https://travelmate.app)' },
      signal: AbortSignal.timeout(3000),
    });

    if (!wikiRes.ok) {
      return res.json({ figures: [] });
    }
    const wikiData = await wikiRes.json();
    const pagesObj = wikiData?.query?.pages;
    if (!pagesObj || typeof pagesObj !== 'object') {
      return res.json({ figures: [] });
    }

    const pages = Object.values(pagesObj as Record<string, any>).sort(
      (a: any, b: any) => Number(a?.index || 99) - Number(b?.index || 99)
    );

    const figures = pages
      .filter((p: any) => {
        const desc = String(p?.terms?.description?.[0] || p?.extract || '').toLowerCase();
        if (!p?.title || desc.includes('disambiguation')) return false;
        return true;
      })
      .slice(0, 5)
      .map((p: any) => {
        const title = String(p.title).trim();
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '.')
          .replace(/^\.+|\.+$/g, '')
          .slice(0, 32) || 'public_figure';
        const desc = String(p?.terms?.description?.[0] || '').trim();
        const extract = String(p?.extract || '').trim().slice(0, 220);
        const rawThumb = String(p?.thumbnail?.source || '');
        const safeThumb = rawThumb.startsWith('https://upload.wikimedia.org/') ? rawThumb : '';
        return {
          uid: `pf_${slug}`,
          fullName: title,
          username: slug,
          category: desc ? `Public Figure · ${desc.charAt(0).toUpperCase()}${desc.slice(1, 44)}` : 'Public Figure',
          followersLabel: 'Verified',
          location: 'Public Figure',
          bio: extract || `${title} — Verified Public Figure on TravelMate.`,
          avatarUrl: safeThumb,
          coverUrl: safeThumb,
          isVerified: true,
          isPublicFigure: true,
        };
      });

    if (publicFiguresCache.size > 300) {
      publicFiguresCache.clear();
    }
    publicFiguresCache.set(cacheKey, {
      expiresAt: Date.now() + 10 * 60 * 1000,
      figures,
    });
    return res.json({ figures });
  } catch (err) {
    console.error('Public figures search error:', err);
    return res.json({ figures: [] });
  }
});

// In-memory LRU Audio Cache + In-Flight Deduplication for instant <audio> preview & decode
const audioStreamCache = new Map<string, { buffer: Buffer; contentType: string; ts: number }>();
const audioInFlight = new Map<string, Promise<{ buffer: Buffer; contentType: string }>>();
const MAX_AUDIO_CACHE_ITEMS = 14;
const MAX_SINGLE_AUDIO_BYTES = 20 * 1024 * 1024;

function normalizeAudioMime(rawType: string, host: string): string {
  const lower = (rawType || '').toLowerCase().split(';')[0].trim();
  if (!lower || lower.includes('x-m4p') || lower.includes('x-m4a') || lower.includes('octet-stream')) {
    return host.includes('audius') || host.includes('dzcdn') ? 'audio/mpeg' : 'audio/mp4';
  }
  return lower;
}

function setCachedAudio(key: string, buffer: Buffer, contentType: string) {
  if (buffer.length > MAX_SINGLE_AUDIO_BYTES) return;
  if (audioStreamCache.has(key)) audioStreamCache.delete(key);
  audioStreamCache.set(key, { buffer, contentType, ts: Date.now() });
  while (audioStreamCache.size > MAX_AUDIO_CACHE_ITEMS) {
    const oldestKey = audioStreamCache.keys().next().value;
    if (oldestKey) audioStreamCache.delete(oldestKey);
    else break;
  }
}

function isAllowedAudioUrl(urlObj: URL): boolean {
  if (urlObj.protocol !== 'https:' || urlObj.username || urlObj.password) return false;
  const host = urlObj.hostname.toLowerCase();
  return (
    host === 'aac.saavncdn.com' ||
    host.endsWith('.saavncdn.com') ||
    host === 'discoveryprovider.audius.co' ||
    host.endsWith('.audius.co') ||
    host === 'audio-ssl.itunes.apple.com' ||
    host.endsWith('.itunes.apple.com') ||
    host.endsWith('.mzstatic.com') ||
    host.endsWith('.dzcdn.net')
  );
}

async function fetchAudioWithAllowedRedirects(
  initialUrl: string,
  init: RequestInit,
  maxRedirects: number = 3
): Promise<{ response: Response; finalHost: string }> {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = new URL(currentUrl);
    if (!isAllowedAudioUrl(parsed)) {
      throw new Error('Blocked disallowed audio redirect host');
    }
    const res = await fetch(currentUrl, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('Invalid redirect without Location header');
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    return { response: res, finalHost: parsed.hostname.toLowerCase() };
  }
  throw new Error('Too many audio redirects');
}

app.get('/api/music/stream', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.musicStream()))) return;
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).json({ error: 'Missing or invalid audio URL' });
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid URL' });
    }

    const host = parsed.hostname.toLowerCase();
    if (!isAllowedAudioUrl(parsed)) {
      return res.status(403).json({ error: 'Unsupported audio host' });
    }

    const cacheKey = parsed.toString();
    const cached = audioStreamCache.get(cacheKey);
    const rangeHeader = req.headers.range;

    const sendFromBuffer = (buffer: Buffer, contentType: string) => {
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');

      if (rangeHeader && buffer.length > 0) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
        if (m) {
          const start = m[1] ? Number(m[1]) : 0;
          const end = m[2] ? Math.min(buffer.length - 1, Number(m[2])) : buffer.length - 1;
          if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < buffer.length) {
            const chunk = buffer.subarray(start, end + 1);
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${buffer.length}`);
            res.setHeader('Content-Length', String(chunk.length));
            return res.send(chunk);
          }
        }
      }

      res.setHeader('Content-Length', String(buffer.length));
      return res.send(buffer);
    };

    if (cached) {
      return sendFromBuffer(cached.buffer, cached.contentType);
    }

    // Fast path for <audio> Range requests before full file is cached: stream Range chunks immediately!
    if (rangeHeader) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      req.on('close', () => {
        clearTimeout(timeout);
        controller.abort();
      });

      const { response: upstreamRange, finalHost } = await fetchAudioWithAllowedRedirects(cacheKey, {
        headers: {
          Range: String(rangeHeader).slice(0, 64),
          'User-Agent': 'Mozilla/5.0 (compatible; TravelMate/1.0)',
        },
        signal: controller.signal
      });
      if (!upstreamRange.ok && upstreamRange.status !== 206) {
        clearTimeout(timeout);
        return res.status(502).json({ error: 'Failed to stream audio range' });
      }
      const contentType = normalizeAudioMime(upstreamRange.headers.get('content-type') || '', finalHost);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      const cr = upstreamRange.headers.get('content-range');
      const cl = upstreamRange.headers.get('content-length');
      if (upstreamRange.status === 206 && cr) {
        res.status(206);
        res.setHeader('Content-Range', cr);
      }
      if (cl && Number(cl) <= MAX_SINGLE_AUDIO_BYTES) {
        res.setHeader('Content-Length', cl);
      }

      if (upstreamRange.body) {
        const reader = upstreamRange.body.getReader();
        let streamedBytes = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done || res.writableEnded || res.destroyed) break;
            if (value) {
              streamedBytes += value.byteLength;
              if (streamedBytes > MAX_SINGLE_AUDIO_BYTES) {
                await reader.cancel().catch(() => {});
                break;
              }
              res.write(value);
            }
          }
        } catch {
          // Client aborted seek/preview cleanly
        } finally {
          clearTimeout(timeout);
          if (!res.writableEnded) res.end();
        }
        return;
      }

      clearTimeout(timeout);
      const chunk = Buffer.from(await upstreamRange.arrayBuffer());
      res.setHeader('Content-Length', String(chunk.length));
      return res.send(chunk);
    }

    // Full download with in-flight deduplication + bounded LRU caching
    let pending = audioInFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const { response: upstream, finalHost } = await fetchAudioWithAllowedRedirects(cacheKey, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; TravelMate/1.0)' },
          signal: AbortSignal.timeout(22000)
        });
        if (!upstream.ok) {
          throw new Error(`Upstream HTTP ${upstream.status}`);
        }
        const declaredLen = Number(upstream.headers.get('content-length') || 0);
        if (declaredLen > MAX_SINGLE_AUDIO_BYTES) {
          throw new Error('Upstream audio exceeds maximum size');
        }
        const contentType = normalizeAudioMime(upstream.headers.get('content-type') || '', finalHost);
        const chunks: Uint8Array[] = [];
        let total = 0;
        if (upstream.body) {
          const reader = upstream.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              total += value.byteLength;
              if (total > MAX_SINGLE_AUDIO_BYTES) {
                await reader.cancel().catch(() => {});
                throw new Error('Upstream audio exceeds maximum size');
              }
              chunks.push(value);
            }
          }
        }
        const buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
        setCachedAudio(cacheKey, buffer, contentType);
        return { buffer, contentType };
      })();
      audioInFlight.set(cacheKey, pending);
      pending.finally(() => {
        audioInFlight.delete(cacheKey);
      });
    }

    const result = await pending;
    return sendFromBuffer(result.buffer, result.contentType);
  } catch (err: any) {
    console.error('Audio proxy error:', err);
    return res.status(502).json({ error: 'Audio stream unavailable' });
  }
});

// Unified WebSocket Upgrade Bridge (Authenticated /live + Authorized /ws/chat)
attachWebSocketUpgradeBridge(server, async (clientWs, liveContext) => {
  const safeSend = (payload: unknown) => {
    try {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    } catch {}
  };
  const safeClose = () => {
    try {
      if (clientWs.readyState === 0 || clientWs.readyState === 1) {
        clientWs.close();
      }
    } catch {}
  };

  if (!hasGeminiKey) {
    safeSend({ error: 'Gemini API key is not configured on the server.' });
    safeClose();
    return;
  }
  let session: any = null;
  const cleanupSession = () => {
    try {
      if (session) {
        session.close();
        session = null;
      }
    } catch {}
  };
  clientWs.once('close', cleanupSession);
  clientWs.once('error', cleanupSession);

  try {
    session = await liveAi.live.connect({
      model: DEFAULT_LIVE_MODEL,
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
        },
        systemInstruction: 'You are TravelMate Live, a helpful real-time voice travel assistant.',
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          for (const part of message.serverContent?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({ audio: part.inlineData.data });
            }
          }
          if (message.serverContent?.interrupted) {
            safeSend({ interrupted: true });
          }
        },
        onerror: (err) => {
          console.error('Live API session error:', err?.message || 'error');
          safeSend({ error: extractGeminiError(err).message });
        },
        onclose: () => {
          cleanupSession();
          safeClose();
        }
      },
    });

    if (clientWs.readyState !== 1) {
      cleanupSession();
      return;
    }

    clientWs.on('message', async (data) => {
      try {
        const parsed = JSON.parse(data.toString());
        if (!parsed || typeof parsed !== 'object') return;
        const allowed = await liveContext.checkMessageQuota();
        if (!allowed || !session) return;
        if (typeof parsed.audio === 'string' && parsed.audio.length > 0 && parsed.audio.length <= 262144) {
          session.sendRealtimeInput({
            audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (typeof parsed.text === 'string' && parsed.text.trim().length > 0) {
          session.sendRealtimeInput({
            text: parsed.text.slice(0, 4000),
          });
        }
      } catch {
        safeSend({ error: 'Invalid live voice message.' });
      }
    });
  } catch (err: any) {
    console.error('Live connect initialization error:', err?.message || 'error');
    safeSend({ error: extractGeminiError(err).message });
    cleanupSession();
    safeClose();
  }
});

// --- Fast TravelMate Navigation Routing & Geocoding Proxy ---
type NavCacheEntry<T> = { data: T; expiresAt: number };
const navRouteCache = new Map<string, NavCacheEntry<any>>();
const navSearchCache = new Map<string, NavCacheEntry<any>>();
const navReverseCache = new Map<string, NavCacheEntry<any>>();
const NAV_ROUTE_TTL_MS = 15 * 60 * 1000;
const NAV_GEO_TTL_MS = 30 * 60 * 1000;

function setLruCache<T>(map: Map<string, NavCacheEntry<T>>, key: string, data: T, ttlMs: number, maxEntries = 400) {
  if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function getLruCache<T>(map: Map<string, NavCacheEntry<T>>, key: string): T | null {
  const hit = map.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    map.delete(key);
    return null;
  }
  return hit.data;
}

function navHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function buildNavStepInstruction(step: any): string {
  const type = String(step?.maneuver?.type || 'continue').toLowerCase();
  const mod = String(step?.maneuver?.modifier || '').toLowerCase();
  const road = String(step?.name || '').trim();
  const ref = String(step?.ref || '').trim();
  const roadLabel = road || ref ? `onto ${road || ref}` : '';

  if (type === 'depart') return roadLabel ? `Head ${mod || 'out'} ${roadLabel}` : 'Start your route';
  if (type === 'arrive') return 'Arrive at your destination';
  if (type === 'roundabout' || type === 'rotary') {
    const exitNum = step?.maneuver?.exit;
    const exitText = exitNum ? `take exit ${exitNum}` : 'enter the roundabout';
    return roadLabel ? `At roundabout, ${exitText} ${roadLabel}` : `At roundabout, ${exitText}`;
  }
  if (type === 'fork') {
    return mod ? `Keep ${mod} at the fork ${roadLabel}`.trim() : `Take the fork ${roadLabel}`.trim();
  }
  if (type === 'merge') {
    return roadLabel ? `Merge ${mod || ''} ${roadLabel}`.replace(/\s+/g, ' ').trim() : 'Merge ahead';
  }
  if (
    type === 'turn' ||
    type === 'end of road' ||
    type === 'new name' ||
    type === 'off ramp' ||
    type === 'on ramp'
  ) {
    if (mod === 'straight') return roadLabel ? `Continue ${roadLabel}` : 'Continue straight';
    const dir = mod ? mod.replace(/-/g, ' ') : 'ahead';
    return `Turn ${dir} ${roadLabel}`.trim();
  }
  return roadLabel ? `Continue ${roadLabel}` : 'Continue along route';
}

function downsampleLatLng(coords: [number, number][], maxPoints = 2400): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const stride = (coords.length - 1) / (maxPoints - 1);
  const out: [number, number][] = [];
  for (let i = 0; i < maxPoints - 1; i++) {
    out.push(coords[Math.round(i * stride)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
}

type ExtractedRoadLabel = {
  label: string;
  ref?: string;
  lat: number;
  lng: number;
  distanceMeters: number;
};

type ExtractedRoadSegment = {
  id: string;
  name: string;
  ref?: string;
  roadType: string;
  distanceMeters: number;
  durationSeconds: number;
  avgSpeedKmh: number;
  classes: string[];
  destinations?: string;
  exits?: string;
  lat: number;
  lng: number;
};

type RouteAdvisories = {
  hasTolls: boolean;
  hasHighways: boolean;
  hasFerries: boolean;
  hasTunnels: boolean;
  hasUnpaved: boolean;
};

function isUsableRoadName(name: string): boolean {
  const clean = name.trim();
  if (!clean) return false;
  const lower = clean.toLowerCase();
  if (lower === 'unnamed road' || lower === 'unpaved road' || lower === 'track' || lower === 'path') {
    return false;
  }
  return true;
}

function inferRoadType(
  classes: string[],
  roadName: string,
  ref: string,
  avgSpeedKmh: number,
  mode: string,
  osrmMode: string
): string {
  if (osrmMode === 'ferry' || classes.includes('ferry')) return 'Ferry';
  if (mode === 'WALKING') return 'Walkway';
  if (classes.includes('tunnel') || /\btunnel\b/i.test(roadName)) return 'Tunnel';
  if (classes.includes('bridge') || /\b(flyover|bridge|viaduct|overpass|brücke)\b/i.test(roadName)) {
    return 'Flyover / Bridge';
  }
  if (classes.includes('unpaved')) return 'Unpaved Road';
  if (
    classes.includes('motorway') ||
    /\b(expressway|expy|autobahn|motorway|freeway)\b/i.test(roadName) ||
    /^(E\d+|M\d+|I-\d+|A\d+W?)/i.test(ref)
  ) {
    return 'Expressway';
  }
  if (/^(NH|AH|US-|SR-|A\d)/i.test(ref) || /\bhighway\b/i.test(roadName) || avgSpeedKmh >= 58) {
    return 'Highway';
  }
  if (/^(SH|MD)/i.test(ref) || avgSpeedKmh >= 36 || /\b(road|marg|avenue|boulevard|strasse|ave|blvd|rd)\b/i.test(roadName)) {
    return 'Major Road';
  }
  return 'Local Street';
}

function getStepMidpoint(s: any): [number, number] | null {
  const stepCoords: any[] = Array.isArray(s?.geometry?.coordinates) ? s.geometry.coordinates : [];
  if (stepCoords.length >= 2) {
    const mid = stepCoords[Math.floor(stepCoords.length / 2)];
    if (Array.isArray(mid) && mid.length >= 2) {
      const lat = Number(mid[1]);
      const lng = Number(mid[0]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
      }
    }
  }
  const loc = s?.maneuver?.location;
  if (Array.isArray(loc) && loc.length >= 2) {
    const lat = Number(loc[1]);
    const lng = Number(loc[0]);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      return [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
    }
  }
  return null;
}

function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += (result & 1) ? ~(result >> 1) : (result >> 1);

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += (result & 1) ? ~(result >> 1) : (result >> 1);

    coords.push([Number((lat * 1e-6).toFixed(5)), Number((lng * 1e-6).toFixed(5))]);
  }
  return coords;
}

function buildRoadMetadataFromSteps(
  rawSteps: any[],
  totalDistanceMeters: number,
  mode: string
): {
  majorRoads: string[];
  roadLabels: ExtractedRoadLabel[];
  roadSegments: ExtractedRoadSegment[];
  advisories: RouteAdvisories;
} {
  const roadTotals = new Map<string, { display: string; meters: number }>();
  const candidates: (ExtractedRoadLabel & { seqIdx: number; isExplicitName: boolean })[] = [];
  const roadSegments: ExtractedRoadSegment[] = [];
  const advisories: RouteAdvisories = {
    hasTolls: false,
    hasHighways: false,
    hasFerries: false,
    hasTunnels: false,
    hasUnpaved: false,
  };

  for (let idx = 0; idx < rawSteps.length; idx++) {
    const s = rawSteps[idx];
    const rawName = String(s?.name || '').trim();
    const rawRef = String(s?.ref || '').trim();
    const dist = Math.round(Number(s?.distance) || 0);
    const baseDur = Number(s?.duration) || 0;
    const dur = mode === 'TWO_WHEELER' ? Math.max(1, Math.round(baseDur * 0.88)) : Math.max(1, Math.round(baseDur));
    const avgSpeedKmh = dist > 0 && dur > 0 ? Math.min(140, Math.round((dist / dur) * 3.6)) : 0;

    const intersections: any[] = Array.isArray(s?.intersections) ? s.intersections : [];
    const classes = Array.from(
      new Set(
        intersections.flatMap((ix: any) =>
          Array.isArray(ix?.classes) ? ix.classes.map((c: any) => String(c).toLowerCase()) : []
        )
      )
    );

    if (classes.includes('toll')) advisories.hasTolls = true;
    if (classes.includes('ferry') || s?.mode === 'ferry') advisories.hasFerries = true;
    if (classes.includes('tunnel')) advisories.hasTunnels = true;
    if (classes.includes('unpaved')) advisories.hasUnpaved = true;

    const hasName = isUsableRoadName(rawName);
    const hasRef = isUsableRoadName(rawRef);
    const primaryRef = hasRef ? rawRef.split(';')[0].trim() : '';
    const roadType = inferRoadType(classes, rawName, primaryRef, avgSpeedKmh, mode, String(s?.mode || 'driving'));
    if (roadType === 'Expressway' || roadType === 'Highway') advisories.hasHighways = true;

    const midpoint = getStepMidpoint(s);
    const destinationsRaw = String(s?.destinations || '').trim();
    const destinations = destinationsRaw
      ? destinationsRaw
          .split(/[;,]/)
          .map((d: string) => d.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' / ')
      : undefined;
    const exits = String(s?.exits || '').trim() || undefined;
    const rotaryName = String(s?.rotary_name || '').trim() || undefined;

    const fallbackName =
      rotaryName ||
      (destinations ? `Towards ${destinations}` : exits ? `Exit ${exits}` : dist >= 250 ? roadType : '');

    if ((hasName || hasRef || fallbackName) && midpoint) {
      const displayName = hasName ? rawName : primaryRef || fallbackName;
      const segKey = `${primaryRef.toLowerCase()}|${displayName.toLowerCase()}`;
      const prevSeg = roadSegments[roadSegments.length - 1];

      if (prevSeg && `${(prevSeg.ref || '').toLowerCase()}|${prevSeg.name.toLowerCase()}` === segKey) {
        prevSeg.distanceMeters += dist;
        prevSeg.durationSeconds += dur;
        prevSeg.avgSpeedKmh =
          prevSeg.durationSeconds > 0
            ? Math.min(140, Math.round((prevSeg.distanceMeters / prevSeg.durationSeconds) * 3.6))
            : prevSeg.avgSpeedKmh;
        classes.forEach((c) => {
          if (!prevSeg.classes.includes(c)) prevSeg.classes.push(c);
        });
        if (!prevSeg.destinations && destinations) prevSeg.destinations = destinations;
        if (!prevSeg.exits && exits) prevSeg.exits = exits;
      } else if (dist >= 35 || hasName || hasRef || roadSegments.length === 0) {
        roadSegments.push({
          id: `seg-${roadSegments.length}-${idx}`,
          name: displayName,
          ref: primaryRef || undefined,
          roadType,
          distanceMeters: dist,
          durationSeconds: dur,
          avgSpeedKmh,
          classes,
          destinations,
          exits,
          lat: midpoint[0],
          lng: midpoint[1],
        });
      }
    }

    if (!hasName && !hasRef && !destinations && dist < 800) continue;

    const display =
      primaryRef && hasName && !rawName.toLowerCase().includes(primaryRef.toLowerCase())
        ? `${primaryRef} · ${rawName}`
        : hasName
          ? rawName
          : primaryRef || (destinations ? `Towards ${destinations}` : roadType);

    const mapLabel =
      primaryRef && hasName
        ? rawName.length <= 24
          ? `${primaryRef} · ${rawName}`
          : primaryRef
        : hasName
          ? rawName
          : primaryRef || (destinations ? `→ ${destinations}` : roadType);

    if (hasName || hasRef) {
      const normKey = (primaryRef || rawName).toLowerCase().replace(/[\s-]+/g, '');
      const existing = roadTotals.get(normKey);
      if (existing) {
        existing.meters += dist;
        if (hasName && !existing.display.includes(rawName) && rawName.length < 36) {
          existing.display = primaryRef ? `${primaryRef} · ${rawName}` : rawName;
        }
      } else {
        roadTotals.set(normKey, { display, meters: dist });
      }
    }

    if (midpoint && (dist >= 120 || candidates.length === 0)) {
      const stepCoords: any[] = Array.isArray(s?.geometry?.coordinates) ? s.geometry.coordinates : [];
      if (dist >= 18000 && stepCoords.length >= 6) {
        const chunks = Math.min(6, Math.max(2, Math.round(dist / 28000)));
        for (let c = 1; c <= chunks; c++) {
          const frac = c / (chunks + 1);
          const pt = stepCoords[Math.min(stepCoords.length - 1, Math.floor(frac * (stepCoords.length - 1)))];
          if (Array.isArray(pt) && pt.length >= 2) {
            const lat = Number(pt[1]);
            const lng = Number(pt[0]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              candidates.push({
                label: mapLabel,
                ref: primaryRef || undefined,
                lat: Number(lat.toFixed(5)),
                lng: Number(lng.toFixed(5)),
                distanceMeters: Math.round(dist / chunks),
                seqIdx: idx,
                isExplicitName: hasName || hasRef,
              });
            }
          }
        }
      } else {
        candidates.push({
          label: mapLabel,
          ref: primaryRef || undefined,
          lat: midpoint[0],
          lng: midpoint[1],
          distanceMeters: dist,
          seqIdx: idx,
          isExplicitName: hasName || hasRef,
        });
      }
    }
  }

  const majorRoads = Array.from(roadTotals.values())
    .sort((a, b) => b.meters - a.meters)
    .map((v) => v.display)
    .slice(0, 5);

  const routeKm = Math.max(0.5, totalDistanceMeters / 1000);
  const minGapKm = Math.max(0.2, Math.min(26, routeKm / 48));
  const repeatSameRoadKm = Math.max(12, Math.min(85, routeKm / 12));
  const roadLabels: ExtractedRoadLabel[] = [];
  const lastPlacedByName = new Map<string, { lat: number; lng: number }>();

  // First pass: place major named/numbered road labels sequentially along the route from start to destination
  const explicitOrdered = candidates.filter((c) => c.isExplicitName);
  const fallbackOrdered = candidates.filter((c) => !c.isExplicitName);

  for (const list of [explicitOrdered, fallbackOrdered]) {
    for (const cand of list) {
      if (roadLabels.length >= 72) break;
      const nameKey = cand.label.toLowerCase();
      const prevSame = lastPlacedByName.get(nameKey);
      if (prevSame && navHaversineKm(prevSame.lat, prevSame.lng, cand.lat, cand.lng) < repeatSameRoadKm) {
        continue;
      }
      const tooClose = roadLabels.some(
        (placed) => navHaversineKm(placed.lat, placed.lng, cand.lat, cand.lng) < minGapKm
      );
      if (tooClose) continue;
      roadLabels.push({
        label: cand.label,
        ref: cand.ref,
        lat: cand.lat,
        lng: cand.lng,
        distanceMeters: cand.distanceMeters,
      });
      lastPlacedByName.set(nameKey, { lat: cand.lat, lng: cand.lng });
    }
  }

  return { majorRoads, roadLabels, roadSegments, advisories };
}

async function fetchSingleOsrmProvider(url: string, mode: string, timeoutMs = 11000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'TravelMate/1.0 (https://travelmate.app)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const route = data?.routes?.[0];
  if (!route || !Array.isArray(route.geometry?.coordinates)) {
    throw new Error('No road route');
  }

  const rawGeometry: [number, number][] = route.geometry.coordinates.map((c: [number, number]) => [
    Number(c[1].toFixed(5)),
    Number(c[0].toFixed(5)),
  ]);
  const geometry = downsampleLatLng(rawGeometry, 2400);

  const steps: any[] = [];
  const rawSteps: any[] = [];
  if (Array.isArray(route.legs)) {
    for (const leg of route.legs) {
      if (!Array.isArray(leg?.steps)) continue;
      for (const s of leg.steps) {
        rawSteps.push(s);
        const loc = s?.maneuver?.location;
        if (!Array.isArray(loc) || loc.length < 2) continue;
        const dist = Math.round(Number(s?.distance) || 0);
        const baseDur = Number(s?.duration) || 0;
        const adjustedDur = mode === 'TWO_WHEELER' ? Math.round(baseDur * 0.88) : Math.round(baseDur);
        const avgSpeedKmh = dist > 0 && adjustedDur > 0 ? Math.min(140, Math.round((dist / adjustedDur) * 3.6)) : 0;
        const roadName = String(s?.name || '').trim();
        const ref = String(s?.ref || '').trim().split(';')[0].trim();
        const intersections: any[] = Array.isArray(s?.intersections) ? s.intersections : [];
        const classes = Array.from(
          new Set(
            intersections.flatMap((ix: any) =>
              Array.isArray(ix?.classes) ? ix.classes.map((c: any) => String(c).toLowerCase()) : []
            )
          )
        );
        const firstLanes: any[] = Array.isArray(intersections[0]?.lanes) ? intersections[0].lanes : [];
        const lanes =
          firstLanes.length > 0
            ? firstLanes.slice(0, 6).map((ln: any) => ({
                indications: Array.isArray(ln?.indications) ? ln.indications.map(String) : ['straight'],
                valid: Boolean(ln?.valid),
              }))
            : undefined;
        const destinationsRaw = String(s?.destinations || '').trim();
        const destinations = destinationsRaw
          ? destinationsRaw
              .split(/[;,]/)
              .map((d: string) => d.trim())
              .filter(Boolean)
              .slice(0, 2)
              .join(' / ')
          : undefined;
        const exits = String(s?.exits || '').trim() || undefined;
        const rotaryName = String(s?.rotary_name || '').trim() || undefined;
        const roadType = inferRoadType(
          classes,
          roadName,
          ref,
          avgSpeedKmh,
          mode,
          String(s?.mode || 'driving')
        );
        const midpoint = getStepMidpoint(s) || [
          Number(Number(loc[1]).toFixed(5)),
          Number(Number(loc[0]).toFixed(5)),
        ];
        const effectiveRoadName = isUsableRoadName(roadName)
          ? roadName
          : rotaryName || (destinations ? `Towards ${destinations}` : undefined);

        steps.push({
          instruction: buildNavStepInstruction(s),
          distanceMeters: dist,
          durationSeconds: adjustedDur,
          avgSpeedKmh,
          maneuver: String(s?.maneuver?.type || 'continue'),
          modifier: String(s?.maneuver?.modifier || ''),
          roadName: effectiveRoadName,
          ref: isUsableRoadName(ref) ? ref : undefined,
          roadType,
          destinations,
          exits,
          rotaryName,
          classes: classes.length > 0 ? classes : undefined,
          lanes,
          location: [Number(Number(loc[1]).toFixed(5)), Number(Number(loc[0]).toFixed(5))],
          midpoint,
        });
      }
    }
  }

  const distanceMeters = Math.round(Number(route.distance) || 0);
  const { majorRoads, roadLabels, roadSegments, advisories } = buildRoadMetadataFromSteps(
    rawSteps,
    distanceMeters,
    mode
  );

  const rawDuration = Number(route.duration) || 0;
  const adjustedDuration =
    mode === 'TWO_WHEELER' ? Math.round(rawDuration * 0.88) : Math.round(rawDuration);

  return {
    distanceMeters,
    durationSeconds: adjustedDuration,
    geometry,
    steps,
    majorRoads,
    roadLabels,
    roadSegments,
    advisories,
    source: 'osrm' as const,
  };
}

async function fetchValhallaRoute(
  waypoints: Array<{ lat: number; lng: number; name?: string }>,
  mode: string,
  timeoutMs = 11000
) {
  const costing = mode === 'WALKING' ? 'pedestrian' : mode === 'TWO_WHEELER' ? 'motorcycle' : 'auto';
  const res = await fetch('https://valhalla1.openstreetmap.de/route', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'TravelMate/1.0 (https://travelmate.app)',
    },
    body: JSON.stringify({
      locations: waypoints.map((w) => ({ lat: w.lat, lon: w.lng, radius: 3000 })),
      costing,
      directions_options: { units: 'km', language: 'en-US' },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Valhalla HTTP ${res.status}`);
  const data = await res.json();
  const trip = data?.trip;
  const legs: any[] = Array.isArray(trip?.legs) ? trip.legs : [];
  if (legs.length === 0) throw new Error('Valhalla empty');

  const rawGeometry: [number, number][] = [];
  const rawSteps: any[] = [];
  const steps: any[] = [];

  for (const leg of legs) {
    const legShape = typeof leg?.shape === 'string' ? decodePolyline6(leg.shape) : [];
    legShape.forEach((pt, idx) => {
      if (idx === 0 && rawGeometry.length > 0) return;
      rawGeometry.push(pt);
    });
    const maneuvers: any[] = Array.isArray(leg?.maneuvers) ? leg.maneuvers : [];
    for (const m of maneuvers) {
      const dist = Math.round((Number(m?.length) || 0) * 1000);
      const dur = Math.max(1, Math.round(Number(m?.time) || 0));
      const avgSpeedKmh = dist > 0 && dur > 0 ? Math.min(140, Math.round((dist / dur) * 3.6)) : 0;
      const streets: string[] = Array.isArray(m?.street_names)
        ? m.street_names.map((x: any) => String(x || '').trim()).filter(Boolean)
        : [];
      const refCandidate = streets.find((s) => /^(NH|SH|NE|ME|AH|E\d|M\d|I-\d|US-)/i.test(s)) || '';
      const nameCandidate = streets.find((s) => s !== refCandidate) || streets[0] || '';
      const beginIdx = Number(m?.begin_shape_index) || 0;
      const endIdx = Math.min(legShape.length - 1, Math.max(beginIdx, Number(m?.end_shape_index) || beginIdx));
      const locPt = legShape[beginIdx] || [waypoints[0].lat, waypoints[0].lng];
      const midPt = legShape[Math.floor((beginIdx + endIdx) / 2)] || locPt;

      const classes: string[] = [];
      if (m?.toll) classes.push('toll');
      if (m?.ferry) classes.push('ferry');
      if (m?.highway) classes.push('motorway');
      if (m?.rough) classes.push('unpaved');

      const destText = Array.isArray(m?.sign?.exit_toward_elements)
        ? m.sign.exit_toward_elements.map((e: any) => e?.text).filter(Boolean).slice(0, 2).join(' / ')
        : undefined;
      const roadType = inferRoadType(
        classes,
        nameCandidate,
        refCandidate,
        avgSpeedKmh,
        mode,
        m?.ferry ? 'ferry' : 'driving'
      );

      const stepShapeCoords = legShape
        .slice(beginIdx, endIdx + 1)
        .map((pt) => [pt[1], pt[0]]);

      rawSteps.push({
        name: nameCandidate,
        ref: refCandidate,
        distance: dist,
        duration: dur,
        destinations: destText,
        mode: m?.ferry ? 'ferry' : 'driving',
        intersections: [{ classes }],
        maneuver: { location: [locPt[1], locPt[0]] },
        geometry: {
          coordinates:
            stepShapeCoords.length >= 2
              ? stepShapeCoords
              : [[midPt[1], midPt[0]], [locPt[1], locPt[0]]],
        },
      });

      const mType = Number(m?.type);
      const maneuverStr =
        mType === 1 || mType === 2 || mType === 3
          ? 'depart'
          : mType === 4 || mType === 5 || mType === 6
            ? 'arrive'
            : mType === 26 || mType === 27
              ? 'roundabout'
              : 'turn';

      steps.push({
        instruction: String(m?.instruction || 'Continue along route').trim(),
        distanceMeters: dist,
        durationSeconds: dur,
        avgSpeedKmh,
        maneuver: maneuverStr,
        modifier: '',
        roadName: nameCandidate || (destText ? `Towards ${destText}` : undefined),
        ref: refCandidate || undefined,
        roadType,
        destinations: destText,
        classes: classes.length > 0 ? classes : undefined,
        location: locPt,
        midpoint: midPt,
      });
    }
  }

  if (rawGeometry.length < 2) throw new Error('Valhalla no geometry');
  const distanceMeters = Math.round((Number(trip?.summary?.length) || 0) * 1000);
  const durationSeconds = Math.max(60, Math.round(Number(trip?.summary?.time) || 0));
  const { majorRoads, roadLabels, roadSegments, advisories } = buildRoadMetadataFromSteps(
    rawSteps,
    distanceMeters,
    mode
  );

  return {
    distanceMeters,
    durationSeconds,
    geometry: downsampleLatLng(rawGeometry, 2400),
    steps,
    majorRoads,
    roadLabels,
    roadSegments,
    advisories,
    source: 'osrm' as const,
  };
}

async function fetchOsrmSegmentWithFallback(
  waypoints: Array<{ lat: number; lng: number; name?: string }>,
  mode: string
) {
  const osrmProfile = mode === 'WALKING' ? 'foot' : 'driving';
  const fossgisPath =
    mode === 'WALKING'
      ? 'routed-foot/route/v1/driving'
      : 'routed-car/route/v1/driving';

  const coordPath = waypoints.map((w) => `${w.lng},${w.lat}`).join(';');
  const radiusesParam = waypoints.map(() => '5000').join(';');
  const osrmUrl = `https://router.project-osrm.org/route/v1/${osrmProfile}/${coordPath}?overview=full&geometries=geojson&steps=true&radiuses=${radiusesParam}`;
  const fossgisUrl = `https://routing.openstreetmap.de/${fossgisPath}/${coordPath}?overview=full&geometries=geojson&steps=true&radiuses=${radiusesParam}`;

  try {
    return await Promise.any([
      fetchSingleOsrmProvider(osrmUrl, mode, 7500),
      fetchSingleOsrmProvider(fossgisUrl, mode, 7500),
    ]);
  } catch {
    try {
      return await fetchValhallaRoute(waypoints, mode, 9500);
    } catch {
      // Unlimited snap fallback for remote hills/coastal spots where nearest motorable road > 5km
      const unlimParam = waypoints.map(() => 'unlimited').join(';');
      const osrmUnlim = `https://router.project-osrm.org/route/v1/${osrmProfile}/${coordPath}?overview=full&geometries=geojson&steps=true&radiuses=${unlimParam}`;
      const fossUnlim = `https://routing.openstreetmap.de/${fossgisPath}/${coordPath}?overview=full&geometries=geojson&steps=true&radiuses=${unlimParam}`;
      return Promise.any([
        fetchSingleOsrmProvider(osrmUnlim, mode, 8500),
        fetchSingleOsrmProvider(fossUnlim, mode, 8500),
      ]);
    }
  }
}

app.post('/api/nav/route', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.navRoute()))) return;
  try {
    const rawWaypoints = Array.isArray(req.body?.waypoints) ? req.body.waypoints : [];
    const mode = String(req.body?.mode || 'DRIVING').toUpperCase();
    const waypoints = rawWaypoints
      .map((w: any) => ({
        lat: Number(w?.lat),
        lng: Number(w?.lng),
        name: String(w?.name || ''),
      }))
      .filter(
        (w: any) =>
          Number.isFinite(w.lat) &&
          Number.isFinite(w.lng) &&
          w.lat >= -90 &&
          w.lat <= 90 &&
          w.lng >= -180 &&
          w.lng <= 180
      )
      .slice(0, 25);

    if (waypoints.length < 2) {
      return res.status(400).json({ error: 'At least 2 valid waypoints are required.' });
    }

    let totalAirKm = 0;
    for (let i = 1; i < waypoints.length; i++) {
      totalAirKm += navHaversineKm(
        waypoints[i - 1].lat,
        waypoints[i - 1].lng,
        waypoints[i].lat,
        waypoints[i].lng
      );
    }

    if (totalAirKm > 4500 || (mode === 'WALKING' && totalAirKm > 450)) {
      return res.json({ fallbackDirect: true, isAirOrLongHaul: totalAirKm > 1500 });
    }

    const coordKey = waypoints
      .map((w: any) => `${w.lng.toFixed(4)},${w.lat.toFixed(4)}`)
      .join(';');
    const cacheKey = `v4|${mode}|${coordKey}`;
    const cached = getLruCache(navRouteCache, cacheKey);
    if (cached) {
      return res.json(cached);
    }

    try {
      const fastest = await fetchOsrmSegmentWithFallback(waypoints, mode);
      setLruCache(navRouteCache, cacheKey, fastest, NAV_ROUTE_TTL_MS);
      return res.json(fastest);
    } catch {
      // Multi-waypoint fallback: stitch per-leg road routes so a single disconnected leg doesn't flatten the entire trip
      if (waypoints.length > 2) {
        const legPairs: Array<[{ lat: number; lng: number; name?: string }, { lat: number; lng: number; name?: string }]> = [];
        for (let i = 1; i < waypoints.length; i++) {
          legPairs.push([waypoints[i - 1], waypoints[i]]);
        }
        const legResults = await Promise.allSettled(
          legPairs.map(([a, b]) => fetchOsrmSegmentWithFallback([a, b], mode))
        );
        const mergedGeometry: [number, number][] = [];
        const mergedSteps: any[] = [];
        const mergedMajorRoads: string[] = [];
        const mergedRoadLabels: ExtractedRoadLabel[] = [];
        const mergedRoadSegments: ExtractedRoadSegment[] = [];
        const mergedAdvisories: RouteAdvisories = {
          hasTolls: false,
          hasHighways: false,
          hasFerries: false,
          hasTunnels: false,
          hasUnpaved: false,
        };
        let totalDistanceMeters = 0;
        let totalDurationSeconds = 0;
        let hasAnyRoadLeg = false;

        legResults.forEach((lr, idx) => {
          const [a, b] = legPairs[idx];
          if (lr.status === 'fulfilled') {
            hasAnyRoadLeg = true;
            const leg = lr.value;
            totalDistanceMeters += leg.distanceMeters;
            totalDurationSeconds += leg.durationSeconds;
            leg.geometry.forEach((pt, pIdx) => {
              if (pIdx === 0 && mergedGeometry.length > 0) return;
              mergedGeometry.push(pt);
            });
            mergedSteps.push(...leg.steps);
            leg.majorRoads.forEach((r) => {
              if (!mergedMajorRoads.includes(r)) mergedMajorRoads.push(r);
            });
            mergedRoadLabels.push(...leg.roadLabels);
            mergedRoadSegments.push(...(leg.roadSegments || []));
            if (leg.advisories?.hasTolls) mergedAdvisories.hasTolls = true;
            if (leg.advisories?.hasHighways) mergedAdvisories.hasHighways = true;
            if (leg.advisories?.hasFerries) mergedAdvisories.hasFerries = true;
            if (leg.advisories?.hasTunnels) mergedAdvisories.hasTunnels = true;
            if (leg.advisories?.hasUnpaved) mergedAdvisories.hasUnpaved = true;
          } else {
            const distM = Math.round(navHaversineKm(a.lat, a.lng, b.lat, b.lng) * 1000);
            totalDistanceMeters += distM;
            totalDurationSeconds += Math.max(60, Math.round(distM / 15));
            if (mergedGeometry.length === 0) mergedGeometry.push([a.lat, a.lng]);
            mergedGeometry.push([b.lat, b.lng]);
            mergedSteps.push({
              instruction: `Continue toward ${b.name || 'next stop'}`,
              distanceMeters: distM,
              durationSeconds: Math.max(60, Math.round(distM / 15)),
              maneuver: 'continue',
              location: [b.lat, b.lng],
              midpoint: [b.lat, b.lng],
            });
          }
        });

        if (hasAnyRoadLeg && mergedGeometry.length >= 2) {
          const stitched = {
            distanceMeters: totalDistanceMeters,
            durationSeconds: totalDurationSeconds,
            geometry: downsampleLatLng(mergedGeometry, 2400),
            steps: mergedSteps,
            majorRoads: mergedMajorRoads.slice(0, 5),
            roadLabels: mergedRoadLabels.slice(0, 72),
            roadSegments: mergedRoadSegments,
            advisories: mergedAdvisories,
            source: 'osrm' as const,
          };
          setLruCache(navRouteCache, cacheKey, stitched, NAV_ROUTE_TTL_MS);
          return res.json(stitched);
        }
      }
      return res.json({ fallbackDirect: true });
    }
  } catch {
    return res.json({ fallbackDirect: true });
  }
});

app.get('/api/nav/search', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.navGeo()))) return;
  try {
    const q = String(req.query?.q || '').trim().slice(0, 160);
    if (q.length < 2) return res.json({ items: [] });

    const left = req.query?.left ? String(req.query.left) : '';
    const top = req.query?.top ? String(req.query.top) : '';
    const right = req.query?.right ? String(req.query.right) : '';
    const bottom = req.query?.bottom ? String(req.query.bottom) : '';
    const centerLat = Number(req.query?.lat);
    const centerLng = Number(req.query?.lng);
    const hasBounds = Boolean(left && top && right && bottom);
    const combineAll = String(req.query?.all || '') === '1';
    const rawLimit = Number(req.query?.limit);
    const defaultLimit = hasBounds ? 8 : 6;
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(20, Math.max(1, Math.round(rawLimit)))
        : defaultLimit;

    const coordKey =
      Number.isFinite(centerLat) && Number.isFinite(centerLng)
        ? `${centerLat.toFixed(2)},${centerLng.toFixed(2)}`
        : '';
    const cacheKey = `${q.toLowerCase()}|${left}|${top}|${right}|${bottom}|${coordKey}|${limit}|${combineAll ? 'all' : 'fast'}`;
    const cached = getLruCache(navSearchCache, cacheKey);
    if (cached) return res.json({ items: cached });

    const providerLimit = String(limit);
    const nomUrl = hasBounds
      ? `https://nominatim.openstreetmap.org/search?format=json&limit=${providerLimit}&q=${encodeURIComponent(q)}&viewbox=${encodeURIComponent(left)},${encodeURIComponent(top)},${encodeURIComponent(right)},${encodeURIComponent(bottom)}&bounded=1`
      : `https://nominatim.openstreetmap.org/search?format=json&limit=${providerLimit}&q=${encodeURIComponent(q)}`;

    const photonParams = new URLSearchParams({ q, limit: providerLimit });
    if (Number.isFinite(centerLat) && Number.isFinite(centerLng)) {
      photonParams.set('lat', String(centerLat));
      photonParams.set('lon', String(centerLng));
    }
    const photonUrl = `https://photon.komoot.io/api/?${photonParams.toString()}`;
    const timeoutMs = combineAll ? 3800 : 2600;

    const dedupeItems = (list: any[]) => {
      const seenText = new Set<string>();
      const out: any[] = [];
      for (const it of list) {
        if (!it || !Number.isFinite(it.lat) || !Number.isFinite(it.lng)) continue;
        const nameKey = String(it.name || '').trim().toLowerCase();
        const subKey = String(it.subtitle || '').trim().toLowerCase();
        if (!nameKey) continue;
        const textKey = `${nameKey}|${subKey}`;
        if (seenText.has(textKey)) continue;
        const nearDuplicate = out.some(
          (prev) =>
            String(prev.name || '').trim().toLowerCase() === nameKey &&
            Math.abs(prev.lat - it.lat) < 0.01 &&
            Math.abs(prev.lng - it.lng) < 0.01
        );
        if (nearDuplicate) continue;
        seenText.add(textKey);
        out.push(it);
        if (out.length >= limit) break;
      }
      return out;
    };

    const fetchNom = async () => {
      const r = await fetch(nomUrl, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'TravelMate/1.0 (https://travelmate.app)',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`Nominatim ${r.status}`);
      const arr = await r.json();
      if (!Array.isArray(arr) || arr.length === 0) throw new Error('Empty');
      return arr.map((item: any, idx: number) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        const parts = String(item.display_name || '')
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean);
        const name = parts[0] || q;
        const subParts: string[] = [];
        const addSub = (val?: string) => {
          const clean = String(val || '').trim();
          if (!clean) return;
          if (clean.toLowerCase() === name.toLowerCase()) return;
          if (subParts.some((p) => p.toLowerCase() === clean.toLowerCase())) return;
          subParts.push(clean);
        };
        if (parts.length > 2) {
          addSub(parts[1]);
          addSub(parts[parts.length - 1]);
        } else if (parts.length === 2) {
          addSub(parts[1]);
        }
        return {
          id: `nom-${item.place_id || idx}`,
          name,
          subtitle: subParts.join(', ') || 'Map Place',
          lat,
          lng,
        };
      });
    };

    const fetchPhoton = async () => {
      const r = await fetch(photonUrl, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) throw new Error(`Photon ${r.status}`);
      const data = await r.json();
      const features = Array.isArray(data?.features) ? data.features : [];
      if (features.length === 0) throw new Error('Empty');
      return features
        .map((f: any, idx: number) => {
          const coords = f?.geometry?.coordinates;
          if (!Array.isArray(coords) || coords.length < 2) return null;
          const p = f?.properties || {};
          const name = String(p.name || p.city || p.town || p.village || p.state || q).trim();
          const subParts: string[] = [];
          for (const raw of [p.city || p.town || p.county, p.state, p.country]) {
            const clean = String(raw || '').trim();
            if (!clean) continue;
            if (clean.toLowerCase() === name.toLowerCase()) continue;
            if (subParts.some((v) => v.toLowerCase() === clean.toLowerCase())) continue;
            subParts.push(clean);
          }
          return {
            id: `pho-${p.osm_id || idx}`,
            name,
            subtitle: subParts.slice(0, 3).join(', ') || 'Map Place',
            lat: Number(coords[1]),
            lng: Number(coords[0]),
          };
        })
        .filter(Boolean);
    };

    let items: any[] = [];
    if (combineAll) {
      const settled = await Promise.allSettled([fetchPhoton(), fetchNom()]);
      const combined: any[] = [];
      for (const s of settled) {
        if (s.status === 'fulfilled' && Array.isArray(s.value)) {
          combined.push(...s.value);
        }
      }
      items = combined;
    } else {
      items = await Promise.any([fetchPhoton(), fetchNom()]).catch(() => []);
    }

    const valid = dedupeItems(items);
    if (valid.length > 0) {
      setLruCache(navSearchCache, cacheKey, valid, NAV_GEO_TTL_MS);
    }
    return res.json({ items: valid });
  } catch {
    return res.json({ items: [] });
  }
});

app.get('/api/nav/reverse', async (req, res) => {
  if (!(await checkProxyRateLimit(req, res, RATE_LIMIT_POLICIES.navGeo()))) return;
  try {
    const lat = Number(req.query?.lat);
    const lng = Number(req.query?.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({ error: 'Invalid coordinates' });
    }
    const cacheKey = `v2|${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = getLruCache(navReverseCache, cacheKey);
    if (cached) return res.json(cached);

    const fetchNomRev = async () => {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18`,
        {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'TravelMate/1.0 (https://travelmate.app)',
          },
          signal: AbortSignal.timeout(2500),
        }
      );
      if (!r.ok) throw new Error(`Nominatim ${r.status}`);
      const data = await r.json();
      const addr = data?.address || {};
      const road = String(
        addr.road || addr.pedestrian || addr.footway || addr.path || addr.residential || addr.highway || ''
      ).trim();
      const locality = String(
        addr.neighbourhood ||
          addr.suburb ||
          addr.hamlet ||
          addr.village ||
          addr.quarter ||
          addr.city_district ||
          ''
      ).trim();
      const city = String(addr.town || addr.city || addr.state_district || addr.state || '').trim();
      const primary = road || data?.name || locality || city || 'Current Road';
      const subtitle =
        [locality && locality !== primary ? locality : '', city && city !== primary ? city : '', addr.country || '']
          .filter(Boolean)
          .join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      return {
        name: String(primary).trim(),
        subtitle,
        road: road || undefined,
        locality: locality || undefined,
        city: city || undefined,
      };
    };

    const fetchPhotonRev = async () => {
      const r = await fetch(
        `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
        { signal: AbortSignal.timeout(2500) }
      );
      if (!r.ok) throw new Error(`Photon ${r.status}`);
      const data = await r.json();
      const p = data?.features?.[0]?.properties;
      if (!p) throw new Error('Empty');
      const road = String(p.street || (p.osm_key === 'highway' ? p.name : '') || '').trim();
      const locality = String(p.district || p.locality || p.suburb || '').trim();
      const city = String(p.city || p.town || p.village || p.state || '').trim();
      const primary = road || p.name || locality || city || 'Current Road';
      const subtitle = [
        locality && locality !== primary ? locality : '',
        city && city !== primary ? city : '',
        p.country || '',
      ]
        .filter(Boolean)
        .join(', ');
      return {
        name: String(primary).trim(),
        subtitle: subtitle || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        road: road || undefined,
        locality: locality || undefined,
        city: city || undefined,
      };
    };

    const resolved = await Promise.any([fetchNomRev(), fetchPhotonRev()]).catch(() => null);
    if (resolved) {
      setLruCache(navReverseCache, cacheKey, resolved, NAV_GEO_TTL_MS);
      return res.json(resolved);
    }
    return res.json({
      name: 'Dropped Pin',
      subtitle: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    });
  } catch {
    return res.json({ name: 'Dropped Pin', subtitle: '' });
  }
});

// Ensure unmatched /api/* routes and /api/* middleware errors ALWAYS return JSON (never SPA HTML)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith('/api/')) {
    const status = Number(err?.status || err?.statusCode) || 500;
    return res.status(status).json({ error: String(err?.message || 'Server request failed') });
  }
  return next(err);
});

// Mount Vite in dev mode or serve static files in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  let viteServer: any = null;

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const viteReady = import('vite')
      .then(async ({ createServer: createViteServer }) => {
        const vite = await createViteServer({
          server: { middlewareMode: true, hmr: false, ws: false, watch: null },
          appType: 'spa',
        });
        viteServer = vite;
        console.log('Vite middleware mounted in development mode');
        return vite;
      })
      .catch((viteErr) => {
        console.error('Failed to mount Vite middleware:', viteErr);
        return null;
      });

    app.use(async (req, res, next) => {
      try {
        const vite = await viteReady;
        if (!vite) return next();
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', async () => {
    console.log(`🚀 TravelMate Server running on http://0.0.0.0:${PORT} (Node: ${process.version})`);
    const report = await evaluateProductionReadiness({ probeExternal: false });
    console.log(
      `[readiness] status=${report.status} mode=${report.productionMode ? 'production' : 'development'} rateLimit=${report.checks.rateLimitStore.backend} credentials=${report.checks.credentialStore.backend} geminiConfigured=${report.checks.serverSecrets.ready}`
    );
    for (const blocker of report.blockers) {
      console.error(`[readiness:blocker] ${blocker}`);
    }
    for (const warning of report.warnings) {
      console.warn(`[readiness:warning] ${warning}`);
    }
  });

  const shutdown = () => {
    Promise.resolve(viteServer?.close?.()).catch(() => {}).finally(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 500).unref();
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer();
