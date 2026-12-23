import { useState } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts'
import { EXPENSE_CATEGORIES, ExpenseCategoryKey } from '../types/tripExpense'

interface ExpenseSlice {
  name: string
  key: string
  amount: number
  color: string
  icon: string
}

interface TripExpensesChartProps {
  categoryTotals?: Partial<Record<ExpenseCategoryKey, number>>
  totalSpent?: number
  totalBudget?: number
  onOpenAddExpense?: () => void
}

export default function TripExpensesChart({
  categoryTotals = {},
  totalSpent,
  totalBudget = 24000
}: TripExpensesChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const [viewMode, setViewMode] = useState<'spent' | 'budget'>('spent')

  const allSlices: ExpenseSlice[] = (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategoryKey[])
    .map((catKey) => {
      const meta = EXPENSE_CATEGORIES[catKey]
      const amt = categoryTotals[catKey] || 0
      return {
        name: meta.name,
        key: catKey,
        amount: amt,
        color: meta.color,
        icon: meta.icon
      }
    })
    .filter((item) => item.amount > 0)

  const calculatedSpent =
    totalSpent !== undefined
      ? totalSpent
      : allSlices.reduce((sum, item) => sum + item.amount, 0)

  const remainingBuffer = Math.max(0, totalBudget - calculatedSpent)

  const chartData: ExpenseSlice[] =
    viewMode === 'spent'
      ? allSlices
      : [
          ...allSlices,
          {
            name: 'Remaining',
            key: 'buffer',
            amount: remainingBuffer,
            color: '#CBD5E1',
            icon: '💰'
          }
        ]

  const currentTotal = viewMode === 'spent' ? calculatedSpent : totalBudget
  const safeTotal = currentTotal > 0 ? currentTotal : 1
  const selectedCategory = activeIndex !== null ? chartData[activeIndex] : null

  return (
    <div className="rounded-[1.5rem] bg-white border border-[#E6EAF2] p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold text-sm sm:text-base text-[#1A1D29]">Expenses Chart</h3>

        <div className="flex items-center bg-[#F8FAFF] border border-[#E6EAF2] rounded-full p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setViewMode('spent')
              setActiveIndex(null)
            }}
            className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
              viewMode === 'spent' ? 'bg-[#1A1D29] text-white' : 'text-[#8B93A5]'
            }`}
          >
            Spent
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('budget')
              setActiveIndex(null)
            }}
            className={`px-2.5 py-1 rounded-full transition-all cursor-pointer ${
              viewMode === 'budget' ? 'bg-[#1A1D29] text-white' : 'text-[#8B93A5]'
            }`}
          >
            Budget
          </button>
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#8B93A5]">
          No expense data yet
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-6 h-52 relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={80}
                  paddingAngle={chartData.length > 1 ? 3 : 0}
                  dataKey="amount"
                  onClick={(_, index) => setActiveIndex(activeIndex === index ? null : index)}
                  cursor="pointer"
                >
                  {chartData.map((entry, index) => (
                    <Cell
                      key={`cell-${entry.key}`}
                      fill={entry.color}
                      stroke={activeIndex === index ? '#38BDF8' : 'rgba(148, 163, 184, 0.35)'}
                      strokeWidth={activeIndex === index ? 2.5 : 1}
                      style={{ outline: 'none' }}
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload as ExpenseSlice
                      const pct = ((data.amount / safeTotal) * 100).toFixed(0)
                      return (
                        <div className="bg-[#0B0E1A] text-white px-3 py-1.5 rounded-xl text-xs shadow-lg">
                          <span className="font-semibold">{data.name}: </span>
                          <span className="font-bold text-[#00C6FF]">
                            ₹{data.amount.toLocaleString('en-IN')} ({pct}%)
                          </span>
                        </div>
                      )
                    }
                    return null
                  }}
                />
              </PieChart>
            </ResponsiveContainer>

            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              {selectedCategory ? (
                <>
                  <span className="text-base leading-none">{selectedCategory.icon}</span>
                  <span className="text-xs font-bold text-[#1A1D29] mt-0.5">
                    ₹{selectedCategory.amount.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[10px] text-[#8B93A5]">
                    {((selectedCategory.amount / safeTotal) * 100).toFixed(0)}%
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[10px] uppercase font-semibold text-[#8B93A5]">Total</span>
                  <span className="text-sm font-bold text-[#1A1D29]">
                    ₹{calculatedSpent.toLocaleString('en-IN')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="sm:col-span-6 space-y-2">
            {chartData.map((cat, idx) => {
              const isSelected = activeIndex === idx
              const percentage = ((cat.amount / safeTotal) * 100).toFixed(0)

              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setActiveIndex(isSelected ? null : idx)}
                  className={`w-full p-2.5 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? 'border-[#1A1D29] bg-[#F8FAFF]'
                      : 'border-[#E6EAF2] bg-white hover:bg-[#F8FAFF]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="text-xs font-semibold text-[#1A1D29] truncate">
                      {cat.icon} {cat.name}
                    </span>
                  </div>

                  <div className="text-right shrink-0 ml-2 flex items-center gap-2">
                    <span className="text-xs font-bold text-[#1A1D29]">
                      ₹{cat.amount.toLocaleString('en-IN')}
                    </span>
                    <span className="text-[11px] text-[#8B93A5]">{percentage}%</span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
