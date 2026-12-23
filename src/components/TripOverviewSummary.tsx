import {
  BookmarkCheck,
  BookmarkPlus,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  CloudSun,
  Compass,
  Luggage,
  MapPin,
  Navigation,
  NotebookPen,
  Route,
  Wallet,
} from 'lucide-react'
import { EXPENSE_CATEGORIES, ExpenseCategoryKey, TripExpenseItem } from '../types/tripExpense'

export interface OverviewStop {
  name: string
  day?: number
  km?: number
  lat?: number
  lng?: number
}

export interface OverviewHourlyStep {
  time: string
  endTime?: string
  title: string
  location?: string
  checkpoint?: string
  guidance: string
  costInr?: number
}

export interface OverviewDay {
  day: number
  title?: string
  route: string
  distanceKm?: number
  cost?: number
  activities?: string[]
  hourlySchedule?: OverviewHourlyStep[]
  tip?: string
  temp?: string
  cond?: string
  wear?: string
}

export interface VisitorAuthorInfo {
  uid?: string
  name: string
  handle?: string
  avatar?: string
  sharedAt?: string
}

export interface TripOverviewSummaryProps {
  tripId: string
  title: string
  destination: string
  country: string
  stateOrRegion?: string
  flag?: string
  isInternational?: boolean
  routeSummary: string
  description: string
  pace?: string
  elevation?: string
  startDate?: string
  endDate?: string
  daysCount: number
  totalDistanceKm: number
  totalBudgetInr: number
  totalSpentInr: number
  localCurrency?: string
  localCurrencySymbol?: string
  localBudget?: number
  tags?: string[]
  stops: OverviewStop[]
  days: OverviewDay[]
  expenses: TripExpenseItem[]
  isOngoing?: boolean
  completedDays?: number[]
  completedHours?: string[]
  onToggleHourDone?: (dayNum: number, hourIdx: number) => void
  notesText?: string
  isVisitorView?: boolean
  visitorAuthor?: VisitorAuthorInfo
  onSaveTripCopy?: () => void
  tripCopySaved?: boolean
  onNavigateTab: (tabId: string) => void
  onExportPDF?: () => void
  onMarkTripDone?: () => void
  canMarkTripDone?: boolean
}

function formatShortDate(raw?: string): string {
  if (!raw) return ''
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function loadPackingCounts(tripId: string, fallbackCount: number): { packed: number; total: number } {
  try {
    const raw =
      localStorage.getItem(`travelmate_packing_${tripId}`) ||
      localStorage.getItem(`packing_${tripId}`)
    if (!raw) return { packed: 0, total: fallbackCount }
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length > 0) {
      const packed = parsed.filter((item: any) => Boolean(item?.packed || item?.checked)).length
      return { packed, total: parsed.length }
    }
  } catch {}
  return { packed: 0, total: fallbackCount }
}

export default function TripOverviewSummary({
  tripId,
  title,
  destination,
  country,
  stateOrRegion,
  flag = '🌍',
  isInternational = false,
  routeSummary,
  description,
  pace,
  elevation,
  startDate,
  endDate,
  daysCount,
  totalDistanceKm,
  totalBudgetInr,
  totalSpentInr,
  localCurrency = 'INR',
  localCurrencySymbol = '₹',
  localBudget,
  tags = [],
  stops,
  days,
  expenses,
  isOngoing = false,
  completedDays = [],
  completedHours = [],
  onToggleHourDone,
  notesText = '',
  isVisitorView = false,
  visitorAuthor,
  onSaveTripCopy,
  tripCopySaved = false,
  onNavigateTab,
  onExportPDF,
  onMarkTripDone,
  canMarkTripDone = false,
}: TripOverviewSummaryProps) {
  const remainingInr = totalBudgetInr - totalSpentInr
  const pctUsed = totalBudgetInr > 0 ? Math.min(100, Math.round((totalSpentInr / totalBudgetInr) * 100)) : 0
  const isOverBudget = totalSpentInr > totalBudgetInr

  const allHourlyItems = days.flatMap((d) =>
    Array.isArray(d.hourlySchedule)
      ? d.hourlySchedule.map((step, hourIdx) => ({
          day: d.day,
          hourIdx,
          key: `d${d.day}_h${hourIdx}`,
          step,
        }))
      : []
  )
  const hasHourlyPlan = allHourlyItems.length > 0
  const doneHoursCount = allHourlyItems.filter((item) => completedHours.includes(item.key)).length
  const nextHourlyItem = allHourlyItems.find((item) => !completedHours.includes(item.key)) || null

  // Aggregate expenses by category sorted highest first
  const categoryTotals = expenses.reduce<Partial<Record<ExpenseCategoryKey, number>>>((acc, item) => {
    acc[item.category] = (acc[item.category] || 0) + item.amount
    return acc
  }, {})

  const sortedCategories = (Object.keys(categoryTotals) as ExpenseCategoryKey[])
    .map((key) => ({
      key,
      amount: categoryTotals[key] || 0,
      meta: EXPENSE_CATEGORIES[key] || EXPENSE_CATEGORIES.other,
    }))
    .filter((entry) => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount)

  const packingStats = loadPackingCounts(tripId, Math.max(4, daysCount + 2))

  // Compute weather highlights from days if available
  const weatherSummaryDays = days.filter((d) => Boolean(d.temp || d.cond))
  const dateRangeLabel =
    startDate && endDate
      ? `${formatShortDate(startDate)} – ${formatShortDate(endDate)}`
      : startDate
        ? `Starts ${formatShortDate(startDate)}`
        : `${daysCount} ${daysCount === 1 ? 'Day' : 'Days'} Journey`

  const cleanRouteLabel =
    routeSummary ||
    (stops.length > 1 ? stops.map((s) => s.name).join(' → ') : destination)

  const firstName = (visitorAuthor?.name || '').trim().split(' ')[0] || 'Traveler'

  return (
    <div className="space-y-4">
      {/* VISITOR SHOWCASE ATTRIBUTION BAR */}
      {isVisitorView && visitorAuthor && (
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {visitorAuthor.avatar ? (
              <img
                src={visitorAuthor.avatar}
                alt={visitorAuthor.name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-sm font-extrabold flex items-center justify-center shrink-0">
                {visitorAuthor.name
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-[#0072FF] dark:text-sky-400">
                Exploring {firstName}&apos;s completed journey
              </div>
              <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {visitorAuthor.name}
                {visitorAuthor.handle && (
                  <span className="ml-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    {visitorAuthor.handle.startsWith('@') ? visitorAuthor.handle : `@${visitorAuthor.handle}`}
                  </span>
                )}
              </div>
            </div>
          </div>

          {onSaveTripCopy && (
            <button
              type="button"
              onClick={onSaveTripCopy}
              disabled={tripCopySaved}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
                tripCopySaved
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 cursor-default'
                  : 'bg-[#0072FF] hover:bg-[#005FD6] text-white shadow-sm'
              }`}
            >
              {tripCopySaved ? (
                <>
                  <BookmarkCheck className="w-4 h-4" />
                  <span>Saved to My Trips</span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-4 h-4" />
                  <span>Save Copy to My Trips</span>
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* HERO OVERVIEW CARD: Story, Context & Core KPIs */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>{flag}</span>
              <span>{stateOrRegion ? `${stateOrRegion}, ${country}` : country}</span>
              <span aria-hidden="true">·</span>
              <span>{isInternational ? 'International' : 'Domestic'}</span>
              {pace && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{pace}</span>
                </>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              {isVisitorView ? title : `${title} — Complete Overview`}
            </h2>
          </div>

          {onExportPDF && (
            <button
              type="button"
              onClick={onExportPDF}
              className="min-h-[36px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors shrink-0"
            >
              Export PDF
            </button>
          )}
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {description}
        </p>

        {tags.length > 0 && (
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {tags.join(' · ')}
          </div>
        )}

        {/* 4-Column Glanceable Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Calendar className="w-3.5 h-3.5 text-[#0072FF]" />
              <span>Duration</span>
            </div>
            <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {daysCount} {daysCount === 1 ? 'Day' : 'Days'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
              {dateRangeLabel}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Navigation className="w-3.5 h-3.5 text-[#0072FF]" />
              <span>Distance</span>
            </div>
            <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              {totalDistanceKm > 0 ? `${totalDistanceKm.toLocaleString('en-IN')} km` : 'Local'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {elevation || `${Math.max(1, stops.length)} key stops`}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{isVisitorView ? 'Trip Budget' : 'Total Budget'}</span>
            </div>
            <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              ₹{totalBudgetInr.toLocaleString('en-IN')}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
              {isInternational && localBudget
                ? `≈ ${localCurrencySymbol}${localBudget.toLocaleString('en-US')} ${localCurrency}`
                : `${localCurrency} budget`}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Compass className="w-3.5 h-3.5 text-[#0072FF]" />
              <span>{isVisitorView ? `${firstName} Spent` : 'Spent So Far'}</span>
            </div>
            <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tabular-nums mt-1">
              ₹{totalSpentInr.toLocaleString('en-IN')}
            </div>
            <div
              className={`text-[11px] font-semibold truncate mt-0.5 tabular-nums ${
                isVisitorView
                  ? 'text-slate-500 dark:text-slate-400'
                  : isOverBudget
                    ? 'text-red-500'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {isVisitorView
                ? `${pctUsed}% of planned budget`
                : isOverBudget
                  ? `₹${Math.abs(remainingInr).toLocaleString('en-IN')} over`
                  : `${pctUsed}% used · ₹${remainingInr.toLocaleString('en-IN')} left`}
            </div>
          </div>
        </div>

        {/* Ongoing Progress Banner if applicable */}
        {isOngoing && !isVisitorView && (
          <div className="rounded-2xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900/60 p-3.5 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums">
              <span>Live Journey Progress</span>
              <span className="text-[#0072FF]">
                {hasHourlyPlan
                  ? `${doneHoursCount} / ${allHourlyItems.length} hourly steps completed`
                  : `${completedDays.length} / ${daysCount} days completed`}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0072FF] transition-all duration-300"
                style={{
                  width: `${
                    hasHourlyPlan
                      ? Math.min(100, Math.round((doneHoursCount / Math.max(1, allHourlyItems.length)) * 100))
                      : daysCount > 0
                        ? Math.min(100, Math.round((completedDays.length / daysCount) * 100))
                        : 0
                  }%`,
                }}
              />
            </div>

            {hasHourlyPlan && nextHourlyItem && (
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-sky-200/70 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#0072FF] dark:text-sky-400 tabular-nums">
                  <span>
                    Up Next · {nextHourlyItem.step.time}
                    {nextHourlyItem.step.endTime ? `–${nextHourlyItem.step.endTime}` : ''}
                  </span>
                  {nextHourlyItem.step.checkpoint && (
                    <span className="text-slate-500 dark:text-slate-400">
                      {nextHourlyItem.step.checkpoint}
                    </span>
                  )}
                </div>
                <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                  {nextHourlyItem.step.title}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {nextHourlyItem.step.guidance}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {onToggleHourDone && (
                    <button
                      type="button"
                      onClick={() => onToggleHourDone(nextHourlyItem.day, nextHourlyItem.hourIdx)}
                      className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-black dark:bg-sky-500 dark:hover:bg-sky-600 text-white text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>Mark Step Done</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigateTab('itinerary')}
                    className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                  >
                    Full Hourly Guide
                  </button>
                </div>
              </div>
            )}

            {hasHourlyPlan && !nextHourlyItem && (
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                All {allHourlyItems.length} hourly checkpoints completed! Ready to wrap up your journey.
              </div>
            )}

            {canMarkTripDone && onMarkTripDone && (
              <button
                type="button"
                onClick={onMarkTripDone}
                className="w-full min-h-[44px] mt-1 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                ✓ Complete Journey & Save to Completed Trips
              </button>
            )}
          </div>
        )}
      </section>

      {/* ROUTE & KEY STOPS SUMMARY */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Route className="w-4 h-4 text-[#0072FF] shrink-0" />
            <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white truncate">
              Route & Destinations
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('map')}
            className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer shrink-0"
          >
            Open Map
          </button>
        </div>

        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {cleanRouteLabel}
        </p>

        {stops.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {stops.map((stop, idx) => (
              <div
                key={`${stop.name}-${idx}`}
                className="flex items-center gap-2.5 p-2.5 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800"
              >
                <div className="w-7 h-7 rounded-full bg-[#0072FF] text-white text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                  {idx + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {stop.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Day {stop.day || idx + 1}
                    {typeof stop.km === 'number' && stop.km > 0 ? ` · ${stop.km.toLocaleString('en-IN')} km` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-600 dark:text-slate-300">
            <MapPin className="w-4 h-4 text-[#0072FF] shrink-0" />
            <span>{destination}</span>
          </div>
        )}
      </section>

      {/* HOUR-BY-HOUR OR DAY-BY-DAY PLAN SUMMARY */}
      <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {days.length === 1 && hasHourlyPlan ? (
              <Clock className="w-4 h-4 text-[#0072FF] shrink-0" />
            ) : (
              <Calendar className="w-4 h-4 text-[#0072FF] shrink-0" />
            )}
            <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
              {days.length === 1 && hasHourlyPlan
                ? `Hour-by-Hour Schedule (${allHourlyItems.length})`
                : `Day-by-Day Summary (${days.length})`}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('itinerary')}
            className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer shrink-0"
          >
            Full Itinerary
          </button>
        </div>

        {days.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Day-by-day plan details will appear here once added.
          </p>
        ) : days.length === 1 && hasHourlyPlan ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {allHourlyItems.map(({ day, hourIdx, key, step }) => {
              const isDone = completedHours.includes(key)
              const isCurrent = nextHourlyItem?.key === key && isOngoing && !isVisitorView
              return (
                <div
                  key={key}
                  className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {isOngoing && !isVisitorView && onToggleHourDone ? (
                      <button
                        type="button"
                        onClick={() => onToggleHourDone(day, hourIdx)}
                        aria-label={isDone ? `Unmark ${step.title}` : `Mark ${step.title} completed`}
                        className={`min-w-[44px] min-h-[44px] -ml-1.5 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          isDone
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isCurrent
                              ? 'text-[#0072FF]'
                              : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                        }`}
                      >
                        <div
                          className={`w-6 h-6 rounded-full border flex items-center justify-center ${
                            isDone
                              ? 'bg-emerald-500 border-emerald-500 text-white'
                              : isCurrent
                                ? 'border-[#0072FF] bg-sky-50 dark:bg-sky-950/40'
                                : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {isDone && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </button>
                    ) : (
                      <div className="w-2 h-2 rounded-full bg-[#0072FF] shrink-0 mt-2" />
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-semibold tabular-nums">
                        <span className={isCurrent ? 'text-[#0072FF]' : 'text-slate-500 dark:text-slate-400'}>
                          {step.time}
                          {step.endTime ? `–${step.endTime}` : ''}
                        </span>
                        {(step.checkpoint || step.location) && (
                          <span className="text-slate-400 dark:text-slate-500">
                            · {[step.checkpoint, step.location].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-xs sm:text-sm font-bold mt-0.5 ${
                          isDone
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {step.title}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                        {step.guidance}
                      </p>
                    </div>
                  </div>

                  {typeof step.costInr === 'number' && step.costInr > 0 && (
                    <div className="text-xs font-bold text-slate-900 dark:text-white shrink-0 tabular-nums pt-0.5">
                      ₹{step.costInr.toLocaleString('en-IN')}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {days.map((d) => {
              const isDone = isOngoing && completedDays.includes(d.day)
              return (
                <div
                  key={d.day}
                  className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 mt-0.5 tabular-nums ${
                        isDone
                          ? 'bg-emerald-500 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {isDone ? <CheckCircle2 className="w-4 h-4" /> : `D${d.day}`}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                        {d.title ? `Day ${d.day}: ${d.title}` : `Day ${d.day} — ${d.route}`}
                      </div>
                      {d.title && d.route && d.route !== d.title && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {d.route}
                        </div>
                      )}
                      {Array.isArray(d.activities) && d.activities.length > 0 && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                          {d.activities.slice(0, 3).join(' · ')}
                        </div>
                      )}
                      {d.wear && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          Recommended wear: {d.wear}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-0.5 tabular-nums">
                    {d.temp && (
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {d.temp}
                      </div>
                    )}
                    {d.cond && (
                      <div className="text-[11px] text-[#0072FF] font-medium">
                        {d.cond}
                      </div>
                    )}
                    {!d.temp && typeof d.cost === 'number' && d.cost > 0 && (
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        ₹{d.cost.toLocaleString('en-IN')}
                      </div>
                    )}
                    {typeof d.distanceKm === 'number' && d.distanceKm > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {d.distanceKm} km
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* SPEND BREAKDOWN + TRIP ESSENTIALS BENTO */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Expense Category Breakdown */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                {isVisitorView ? `${firstName}'s Spending Breakdown` : 'Spending Breakdown'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('expenses')}
              className="text-xs font-semibold text-[#0072FF] hover:underline cursor-pointer shrink-0"
            >
              {isVisitorView ? `View (${expenses.length})` : `Manage (${expenses.length})`}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
              <span>Budget utilization</span>
              <span>{pctUsed}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full ${
                  isOverBudget ? 'bg-red-500' : pctUsed > 85 ? 'bg-amber-500' : 'bg-[#0072FF]'
                }`}
                style={{ width: `${pctUsed}%` }}
              />
            </div>
          </div>

          {sortedCategories.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-1">
              No expenses recorded yet for this trip.
            </p>
          ) : (
            <div className="space-y-2 pt-1">
              {sortedCategories.slice(0, 4).map(({ key, amount, meta }) => {
                const share = totalSpentInr > 0 ? Math.round((amount / totalSpentInr) * 100) : 0
                return (
                  <div key={key} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span>{meta.icon}</span>
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                        {meta.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-slate-400">{share}%</span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        ₹{amount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Weather, Packing/Highlights & Notes/Photos Snapshot */}
        <section className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3">
          <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
            {isVisitorView ? 'Explore Highlights' : 'Trip Essentials'}
          </h3>

          <button
            type="button"
            onClick={() => onNavigateTab('weather')}
            className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CloudSun className="w-4 h-4 text-amber-500 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Weather Outlook
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {weatherSummaryDays.length > 0
                    ? `${weatherSummaryDays[0].temp} · ${weatherSummaryDays[0].cond}`
                    : `Forecast & best seasons for ${destination}`}
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#0072FF] shrink-0">View</span>
          </button>

          {isVisitorView ? (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('photos')}
                className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Camera className="w-4 h-4 text-[#0072FF] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {firstName}&apos;s Photo Gallery
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Browse shared moments from {destination}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0072FF] shrink-0">View</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('nearby')}
                className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Nearby Gems
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Discover stops along {cleanRouteLabel}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0072FF] shrink-0">Explore</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onNavigateTab('packing')}
                className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Luggage className="w-4 h-4 text-[#0072FF] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Packing Checklist
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {packingStats.packed > 0
                        ? `${packingStats.packed} of ${packingStats.total} items packed`
                        : `${packingStats.total}+ checklist essentials ready`}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0072FF] shrink-0">Open</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('notes')}
                className="w-full p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <NotebookPen className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Personal Notes
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {notesText.trim() ? notesText.trim() : 'Add reminders, confirmations, or ideas'}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#0072FF] shrink-0">Edit</span>
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
