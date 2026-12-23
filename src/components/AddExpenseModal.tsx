import React, { useState } from 'react'
import { Plus, X, Check, IndianRupee } from 'lucide-react'
import {
  TripExpenseItem,
  ExpenseCategoryKey,
  EXPENSE_CATEGORIES
} from '../types/tripExpense'

interface AddExpenseModalProps {
  isOpen: boolean
  onClose: () => void
  onAddExpense: (expense: Omit<TripExpenseItem, 'id' | 'createdAt'>) => void
  tripDestination?: string
  days?: { day: number; title?: string }[]
}

const QUICK_PRESETS = [100, 250, 500, 1000, 2000, 5000]

const getQuickSuggestions = (dest: string): { label: string; cat: ExpenseCategoryKey }[] => {
  const lower = (dest || '').toLowerCase()
  if (lower.includes('kedar')) {
    return [
      { label: 'Local Taxi / Shared Cab', cat: 'transport' },
      { label: 'Garhwali Thali / Lunch', cat: 'food' },
      { label: 'Hot Mountain Chai & Snacks', cat: 'food' },
      { label: 'GMVN Camp / Hotel Night', cat: 'stay' },
      { label: 'Temple Special Pooja Token', cat: 'activities' },
      { label: 'Trek Walking Pole / Poncho', cat: 'activities' },
      { label: 'Pony / Mule Ride (Gaurikund)', cat: 'transport' },
      { label: 'Prasad & Souvenirs', cat: 'other' }
    ]
  }
  return [
    { label: 'Cab / Airport & Local Transit', cat: 'transport' },
    { label: 'Hotel / Resort Stay Night', cat: 'stay' },
    { label: 'Restaurant Lunch / Dinner', cat: 'food' },
    { label: 'Cafe, Drinks & Street Snacks', cat: 'food' },
    { label: 'Attraction Entry / Tour Ticket', cat: 'activities' },
    { label: 'Fuel / Metro & Transit Pass', cat: 'transport' },
    { label: 'Local Shopping & Souvenirs', cat: 'other' }
  ]
}

export default function AddExpenseModal({
  isOpen,
  onClose,
  onAddExpense,
  tripDestination = 'Trip',
  days
}: AddExpenseModalProps) {
  const [title, setTitle] = useState('')
  const [amountStr, setAmountStr] = useState('')
  const [category, setCategory] = useState<ExpenseCategoryKey>('food')
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'Cash' | 'Card'>('UPI')
  const [dayNumber, setDayNumber] = useState<number>(1)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const quickSuggestions = getQuickSuggestions(tripDestination)

  if (!isOpen) return null

  const handleQuickAddAmount = (addValue: number) => {
    const current = parseFloat(amountStr) || 0
    setAmountStr(String(current + addValue))
    setError(null)
  }

  const handleSelectSuggestion = (s: { label: string; cat: ExpenseCategoryKey }) => {
    setTitle(s.label)
    setCategory(s.cat)
    setError(null)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const numericAmount = parseFloat(amountStr)

    if (!title.trim()) {
      setError('Please enter a title or description for this expense.')
      return
    }

    if (isNaN(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than ₹0.')
      return
    }

    onAddExpense({
      title: title.trim(),
      amount: Math.round(numericAmount),
      category,
      paymentMethod,
      dayNumber,
      date: `Day ${dayNumber} • ${new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}`,
      notes: notes.trim() ? notes.trim() : undefined
    })

    // Reset form
    setTitle('')
    setAmountStr('')
    setCategory('food')
    setPaymentMethod('UPI')
    setNotes('')
    setError(null)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div 
        className="w-full sm:max-w-md bg-white rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl border border-[#E6EAF2] overflow-hidden max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-[#F0F3F8] flex items-center justify-between bg-gradient-to-r from-[#F8FAFF] to-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white flex items-center justify-center font-bold text-sm shadow-xs">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="font-bold text-base text-[#1A1D29]">Add Trip Expense</h3>
              <p className="text-[11px] text-[#8B93A5]">{tripDestination} • Live Tracker</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F8FAFF] hover:bg-[#E6EAF2] text-[#8B93A5] hover:text-[#1A1D29] flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Scrollable Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs font-medium">
              ⚠️ {error}
            </div>
          )}

          {/* Amount Input */}
          <div>
            <label className="block text-xs font-semibold text-[#1A1D29] uppercase tracking-wider mb-1.5">
              Expense Amount
            </label>
            <div className="relative flex items-center">
              <div className="absolute left-3.5 text-[#0072FF] font-bold text-lg flex items-center">
                <IndianRupee className="w-5 h-5" />
              </div>
              <input
                type="number"
                step="any"
                min="1"
                placeholder="0"
                value={amountStr}
                onChange={(e) => {
                  setAmountStr(e.target.value)
                  setError(null)
                }}
                className="w-full pl-10 pr-4 py-3 bg-[#F8FAFF] border border-[#E6EAF2] rounded-2xl text-xl font-bold text-[#1A1D29] focus:outline-none focus:ring-2 focus:ring-[#0072FF] focus:bg-white transition-all"
                autoFocus
              />
            </div>

            {/* Quick add chips */}
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[10px] font-semibold text-[#8B93A5] mr-1">Quick Add:</span>
              {QUICK_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleQuickAddAmount(val)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#F0F3F8] text-[#1A1D29] hover:bg-[#0072FF]/10 hover:text-[#0072FF] transition-colors cursor-pointer"
                >
                  +₹{val}
                </button>
              ))}
            </div>
          </div>

          {/* Title / Description */}
          <div>
            <label className="block text-xs font-semibold text-[#1A1D29] uppercase tracking-wider mb-1.5">
              Expense Name / Description
            </label>
            <input
              type="text"
              placeholder={`e.g. Local cab, ${tripDestination} meal, hotel stay...`}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                setError(null)
              }}
              className="w-full px-3.5 py-2.5 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:ring-2 focus:ring-[#0072FF] focus:bg-white transition-all"
            />

            {/* Quick suggestions */}
            <div className="mt-2">
              <div className="text-[10px] font-semibold text-[#8B93A5] mb-1">Common {tripDestination} expenses:</div>
              <div className="flex flex-wrap gap-1.5">
                {quickSuggestions.slice(0, 4).map((item, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="text-[10px] px-2.5 py-1 rounded-lg bg-[#F8FAFF] border border-[#E6EAF2] text-[#4A5568] hover:border-[#0072FF] hover:text-[#0072FF] transition-colors cursor-pointer text-left"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Category Picker */}
          <div>
            <label className="block text-xs font-semibold text-[#1A1D29] uppercase tracking-wider mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryKey[]).map((catKey) => {
                const cat = EXPENSE_CATEGORIES[catKey]
                const isSelected = category === catKey
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => setCategory(catKey)}
                    className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2 cursor-pointer ${
                      isSelected
                        ? 'border-[#1A1D29] bg-[#1A1D29] text-white shadow-xs'
                        : 'border-[#E6EAF2] bg-[#F8FAFF] text-[#1A1D29] hover:bg-white'
                    }`}
                  >
                    <span className="text-base">{cat.icon}</span>
                    <span className="text-xs font-medium truncate">{cat.name}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Payment Method & Trip Day in 2 columns */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#1A1D29] uppercase tracking-wider mb-1.5">
                Payment Mode
              </label>
              <div className="flex bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl p-1">
                {(['UPI', 'Cash', 'Card'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMethod(mode)}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                      paymentMethod === mode
                        ? 'bg-white text-[#1A1D29] shadow-xs'
                        : 'text-[#8B93A5] hover:text-[#1A1D29]'
                    }`}
                  >
                    {mode === 'UPI' ? '📱 UPI' : mode === 'Cash' ? '💵 Cash' : '💳 Card'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1A1D29] uppercase tracking-wider mb-1.5">
                Itinerary Day
              </label>
              <select
                value={dayNumber}
                onChange={(e) => setDayNumber(parseInt(e.target.value))}
                className="w-full px-3 py-2 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-xs font-semibold text-[#1A1D29] focus:outline-none focus:ring-2 focus:ring-[#0072FF]"
              >
                {((Array.isArray(days) && days.length > 0
                  ? days
                  : [1, 2, 3, 4, 5, 6, 7].map(n => ({ day: n }))) as {
                  day: number
                  title?: string
                }[]).map(d => (
                  <option key={d.day} value={d.day}>
                    Day {d.day}{d.title ? ` • ${d.title}` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Optional Notes */}
          <div>
            <label className="block text-xs font-semibold text-[#8B93A5] mb-1">
              Notes / Receipt memo (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Paid via GPay, shared between 2 friends"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl text-xs text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:ring-1 focus:ring-[#0072FF]"
            />
          </div>

          {/* Submit and Cancel Actions */}
          <div className="pt-2 flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 rounded-full border border-[#E6EAF2] bg-[#F8FAFF] text-[#1A1D29] text-xs font-semibold hover:bg-[#E6EAF2] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-2 py-3 rounded-full bg-gradient-to-br from-[#00C6FF] to-[#0072FF] text-white text-xs font-bold shadow-md hover:brightness-105 active:scale-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Save Expense
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
