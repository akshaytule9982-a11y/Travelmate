import { useState, useEffect } from 'react'
import { ArrowRightLeft } from 'lucide-react'
import { WORLD_CURRENCIES, getCurrencyInfo } from '../utils/currencies'

interface TripCurrencyConverterProps {
  totalBudgetInr: number
  spentInr: number
  remainingInr: number
  isInternational?: boolean
  destinationCountry?: string
  destinationState?: string
  localCurrency?: string
  localCurrencySymbol?: string
  localBudget?: number
}

interface RatesMap {
  [currencyCode: string]: number
}

export default function TripCurrencyConverter({
  totalBudgetInr = 24000,
  spentInr = 18450,
  isInternational = false,
  localCurrency = 'INR'
}: TripCurrencyConverterProps) {
  const defaultTarget = isInternational && localCurrency !== 'INR' ? localCurrency : 'USD'
  const [targetCurrency, setTargetCurrency] = useState<string>(defaultTarget)
  const [convertDirection, setConvertDirection] = useState<'INR_TO_TARGET' | 'TARGET_TO_INR'>(
    'INR_TO_TARGET'
  )
  const [rates, setRates] = useState<RatesMap>(() => {
    const initial: RatesMap = {}
    WORLD_CURRENCIES.forEach(c => {
      initial[c.code] = c.rateToINR
    })
    return initial
  })
  const [customAmountStr, setCustomAmountStr] = useState<string>('')

  useEffect(() => {
    setTargetCurrency(isInternational && localCurrency !== 'INR' ? localCurrency : 'USD')
  }, [isInternational, localCurrency])

  useEffect(() => {
    const fetchLiveRates = async () => {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/INR')
        if (!res.ok) return
        const data = await res.json()
        if (data.result === 'success' && data.rates) {
          setRates(data.rates)
        }
      } catch {}
    }
    fetchLiveRates()
  }, [])

  const targetInfo = getCurrencyInfo(targetCurrency)
  const rateInrToTarget = rates[targetCurrency] || targetInfo.rateToINR || 0.01188
  const rateTargetToInr = rateInrToTarget > 0 ? 1 / rateInrToTarget : 84.15

  const formatTarget = (val: number) => {
    if (['JPY', 'KRW', 'VND', 'IDR'].includes(targetCurrency)) {
      return `${targetInfo.symbol}${Math.round(val).toLocaleString('en-IN')}`
    }
    return `${targetInfo.symbol}${val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`
  }

  const customAmount = parseFloat(customAmountStr)
  let customResult: string | null = null
  if (!isNaN(customAmount) && customAmount > 0) {
    if (convertDirection === 'INR_TO_TARGET') {
      customResult = `${formatTarget(customAmount * rateInrToTarget)} ${targetCurrency}`
    } else {
      customResult = `₹${Math.round(customAmount * rateTargetToInr).toLocaleString('en-IN')} INR`
    }
  }

  return (
    <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-sm sm:text-base text-[#1A1D29]">Currency Converter</h3>
        <span className="text-xs font-semibold text-[#0072FF]">
          1 {targetInfo.code} = ₹{rateTargetToInr.toFixed(2)}
        </span>
      </div>

      {isInternational && (
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] p-2.5">
            <div className="text-[11px] text-[#8B93A5]">Budget ({targetInfo.code})</div>
            <div className="font-bold text-sm text-[#1A1D29] mt-0.5">
              {formatTarget(totalBudgetInr * rateInrToTarget)}
            </div>
          </div>
          <div className="rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] p-2.5">
            <div className="text-[11px] text-[#8B93A5]">Spent ({targetInfo.code})</div>
            <div className="font-bold text-sm text-[#1A1D29] mt-0.5">
              {formatTarget(spentInr * rateInrToTarget)}
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={targetCurrency}
          onChange={e => setTargetCurrency(e.target.value)}
          className="px-3 py-2 text-xs rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-[#1A1D29] font-semibold focus:outline-none focus:ring-1 focus:ring-[#0072FF] cursor-pointer"
        >
          {WORLD_CURRENCIES.map(c => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.code}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() =>
            setConvertDirection(prev => (prev === 'INR_TO_TARGET' ? 'TARGET_TO_INR' : 'INR_TO_TARGET'))
          }
          className="px-3 py-2 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs font-semibold text-[#1A1D29] flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowRightLeft className="w-3.5 h-3.5 text-[#0072FF]" />
          <span>
            {convertDirection === 'INR_TO_TARGET'
              ? `INR → ${targetInfo.code}`
              : `${targetInfo.code} → INR`}
          </span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <span className="absolute left-3.5 top-2.5 text-sm font-bold text-[#0072FF]">
            {convertDirection === 'INR_TO_TARGET' ? '₹' : targetInfo.symbol}
          </span>
          <input
            type="number"
            step="any"
            min="0"
            placeholder={
              convertDirection === 'INR_TO_TARGET'
                ? 'Amount in INR'
                : `Amount in ${targetInfo.code}`
            }
            value={customAmountStr}
            onChange={e => setCustomAmountStr(e.target.value)}
            className="w-full pl-8 pr-3 py-2 text-xs sm:text-sm rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-[#1A1D29] font-medium focus:outline-none focus:ring-2 focus:ring-[#0072FF]"
          />
        </div>

        {customResult && (
          <div className="px-4 py-2 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
            <span className="text-sm font-bold text-[#0072FF]">{customResult}</span>
          </div>
        )}
      </div>
    </div>
  )
}
