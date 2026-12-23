import React, { useState } from 'react';
import { 
  DollarSign, 
  Plus, 
  Trash2, 
  PieChart, 
  Users, 
  CreditCard, 
  Banknote, 
  Smartphone,
  Bed,
  Utensils,
  Plane,
  Ticket,
  ShoppingBag,
  ShieldAlert,
  HelpCircle,
  TrendingUp,
  AlertCircle
} from 'lucide-react';
import { Trip, Expense, ExpenseCategory } from '../types/travel';
import { formatCurrency } from '../utils/currencies';
import { getTripDurationDays } from '../utils/storage';

interface BudgetTabProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
}

const CATEGORY_ICONS: Record<ExpenseCategory, { label: string; icon: any; color: string; bg: string }> = {
  transport: { label: 'Transit & Flights', icon: Plane, color: 'text-blue-600', bg: 'bg-blue-50 text-blue-700' },
  lodging: { label: 'Accommodation', icon: Bed, color: 'text-purple-600', bg: 'bg-purple-50 text-purple-700' },
  food: { label: 'Food & Dining', icon: Utensils, color: 'text-amber-600', bg: 'bg-amber-50 text-amber-700' },
  activities: { label: 'Activities & Tours', icon: Ticket, color: 'text-emerald-600', bg: 'bg-emerald-50 text-emerald-700' },
  shopping: { label: 'Shopping & Gifts', icon: ShoppingBag, color: 'text-rose-600', bg: 'bg-rose-50 text-rose-700' },
  emergency: { label: 'Emergency / Medical', icon: ShieldAlert, color: 'text-red-600', bg: 'bg-red-50 text-red-700' },
  other: { label: 'Miscellaneous', icon: HelpCircle, color: 'text-slate-600', bg: 'bg-slate-50 text-slate-700' }
};

export const BudgetTab: React.FC<BudgetTabProps> = ({ trip, onUpdateTrip }) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [splitGroupCount, setSplitGroupCount] = useState<number>(1);

  // Add expense form
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [paymentMethod, setPaymentMethod] = useState<'Card' | 'Cash' | 'Mobile'>('Card');
  const [notes, setNotes] = useState('');
  const [splitCount, setSplitCount] = useState<number>(1);

  const totalSpent = trip.expenses.reduce((acc, exp) => acc + exp.amount, 0);
  const totalBudget = trip.budgetTotal || 1;
  const remainingBudget = totalBudget - totalSpent;
  const percentUsed = Math.min(100, Math.round((totalSpent / totalBudget) * 100));
  const isOverBudget = totalSpent > totalBudget;

  const totalDays = getTripDurationDays(trip.startDate, trip.endDate);
  const dailyAverageSpend = Math.round(totalSpent / totalDays);
  const dailyRemainingAllowance = remainingBudget > 0 ? Math.round(remainingBudget / totalDays) : 0;

  // Category breakdown
  const categoryTotals = trip.expenses.reduce((acc, exp) => {
    acc[exp.category] = (acc[exp.category] || 0) + exp.amount;
    return acc;
  }, {} as Record<string, number>);

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !amount) return;

    const newExpense: Expense = {
      id: `exp-${Date.now()}`,
      title: title.trim(),
      amount: Number(amount),
      currency: trip.currency,
      category,
      date,
      paymentMethod,
      notes: notes.trim(),
      splitCount: splitCount > 1 ? splitCount : undefined
    };

    onUpdateTrip({
      ...trip,
      expenses: [newExpense, ...trip.expenses]
    });

    setIsAddModalOpen(false);
    setTitle('');
    setAmount(0);
    setNotes('');
  };

  const handleDeleteExpense = (id: string) => {
    onUpdateTrip({
      ...trip,
      expenses: trip.expenses.filter(e => e.id !== id)
    });
  };

  const filteredExpenses = trip.expenses.filter(exp => 
    filterCategory === 'all' ? true : exp.category === filterCategory
  );

  return (
    <div className="space-y-6">
      {/* Top Financial Dashboard */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Total Budget Card */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Total Budget</span>
            <DollarSign className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-extrabold text-slate-900 font-heading">
            {formatCurrency(totalBudget, trip.currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            For {totalDays} days ({trip.travelStyle} trip)
          </div>
        </div>

        {/* Total Spent */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Total Spent</span>
            <TrendingUp className="w-4 h-4 text-teal-600" />
          </div>
          <div className={`text-2xl font-extrabold font-heading ${isOverBudget ? 'text-rose-600' : 'text-teal-700'}`}>
            {formatCurrency(totalSpent, trip.currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            Avg {formatCurrency(dailyAverageSpend, trip.currency)} / day
          </div>
        </div>

        {/* Remaining Budget */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
            <span>Remaining Funds</span>
            {isOverBudget ? (
              <AlertCircle className="w-4 h-4 text-rose-500" />
            ) : (
              <DollarSign className="w-4 h-4 text-emerald-500" />
            )}
          </div>
          <div className={`text-2xl font-extrabold font-heading ${isOverBudget ? 'text-rose-600' : 'text-emerald-700'}`}>
            {isOverBudget ? '-' : ''}{formatCurrency(Math.abs(remainingBudget), trip.currency)}
          </div>
          <div className="text-[11px] text-slate-500">
            {isOverBudget ? 'Exceeded by ' + formatCurrency(totalSpent - totalBudget, trip.currency) : `~${formatCurrency(dailyRemainingAllowance, trip.currency)} daily budget left`}
          </div>
        </div>

        {/* Group Split Quick Calculator */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white p-5 rounded-2xl shadow-xs space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 uppercase tracking-wider">
            <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5 text-teal-400" /> Group Split</span>
            <select
              value={splitGroupCount}
              onChange={(e) => setSplitGroupCount(Number(e.target.value))}
              aria-label="Split travelers count"
              className="bg-slate-700 text-white text-xs px-2 py-0.5 rounded-md border-0 focus:ring-1 focus:ring-teal-400 font-bold"
            >
              {[1, 2, 3, 4, 5, 6, 8, 10].map(n => (
                <option key={n} value={n}>{n} {n === 1 ? 'Traveler' : 'Travelers'}</option>
              ))}
            </select>
          </div>
          <div className="text-2xl font-extrabold font-heading text-teal-300">
            {formatCurrency(Math.round(totalSpent / splitGroupCount), trip.currency)}
          </div>
          <div className="text-[11px] text-slate-400">
            Per person current expenditure
          </div>
        </div>
      </div>

      {/* Visual Budget Progress Bar */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            Budget Consumption
          </span>
          <span className={`text-xs font-extrabold ${isOverBudget ? 'text-rose-600' : 'text-teal-700'}`}>
            {percentUsed}% Used ({formatCurrency(totalSpent, trip.currency)} of {formatCurrency(totalBudget, trip.currency)})
          </span>
        </div>
        <div className="w-full h-3.5 bg-slate-100 rounded-full overflow-hidden p-0.5">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              isOverBudget
                ? 'bg-rose-500'
                : percentUsed > 80
                ? 'bg-amber-500'
                : 'bg-gradient-to-r from-teal-500 to-emerald-500'
            }`}
            style={{ width: `${Math.min(100, (totalSpent / totalBudget) * 100)}%` }}
          />
        </div>
      </div>

      {/* Category Breakdown Badges */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 flex items-center gap-1.5">
          <PieChart className="w-4 h-4 text-teal-600" /> Spending by Category
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {Object.entries(CATEGORY_ICONS).map(([catKey, info]) => {
            const spentInCat = categoryTotals[catKey] || 0;
            const Icon = info.icon;
            const percentage = totalSpent > 0 ? Math.round((spentInCat / totalSpent) * 100) : 0;

            return (
              <div
                key={catKey}
                onClick={() => setFilterCategory(filterCategory === catKey ? 'all' : catKey)}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  filterCategory === catKey
                    ? 'border-teal-500 bg-teal-50/50 ring-2 ring-teal-500/20'
                    : 'border-slate-100 bg-slate-50/70 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center space-x-1.5 mb-1.5">
                  <div className={`p-1 rounded-lg ${info.bg}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 truncate">{info.label.split(' ')[0]}</span>
                </div>
                <div className="text-sm font-extrabold text-slate-900">
                  {formatCurrency(spentInCat, trip.currency)}
                </div>
                <div className="text-[10px] text-slate-400 font-medium">
                  {percentage}% of total
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Expense List Section */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {/* Table header bar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center space-x-2">
            <h3 className="text-base font-bold text-slate-900 font-heading">Logged Expenses</h3>
            <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">
              {filteredExpenses.length}
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              aria-label="Filter expenses by category"
              className="text-xs px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-700 focus:outline-none"
            >
              <option value="all">All Categories</option>
              {Object.entries(CATEGORY_ICONS).map(([key, item]) => (
                <option key={key} value={key}>{item.label}</option>
              ))}
            </select>

            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Log Expense</span>
            </button>
          </div>
        </div>

        {/* Expenses List */}
        {filteredExpenses.length === 0 ? (
          <div className="text-center py-14 p-6">
            <p className="text-sm font-medium text-slate-500">No expenses recorded yet in this category.</p>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="mt-3 text-xs font-bold text-teal-600 hover:text-teal-700"
            >
              + Record first expense
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredExpenses.map((exp) => {
              const catInfo = CATEGORY_ICONS[exp.category] || CATEGORY_ICONS.other;
              const Icon = catInfo.icon;

              return (
                <div
                  key={exp.id}
                  className="p-4 sm:px-6 hover:bg-slate-50/70 transition-colors flex items-center justify-between gap-4"
                >
                  <div className="flex items-center space-x-3.5">
                    <div className={`p-2.5 rounded-xl ${catInfo.bg} shrink-0`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">{exp.title}</h4>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-0.5">
                        <span>{new Date(exp.date).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          {exp.paymentMethod === 'Card' && <CreditCard className="w-3 h-3 text-slate-400" />}
                          {exp.paymentMethod === 'Cash' && <Banknote className="w-3 h-3 text-slate-400" />}
                          {exp.paymentMethod === 'Mobile' && <Smartphone className="w-3 h-3 text-slate-400" />}
                          {exp.paymentMethod}
                        </span>
                        {exp.splitCount && exp.splitCount > 1 && (
                          <span className="bg-teal-50 text-teal-700 px-1.5 py-0.2 rounded text-[10px] font-bold">
                            Split {exp.splitCount}x ({formatCurrency(Math.round(exp.amount / exp.splitCount), trip.currency)} each)
                          </span>
                        )}
                        {exp.notes && (
                          <span className="text-slate-400 italic">“{exp.notes}”</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-4">
                    <span className="text-base font-extrabold text-slate-900 font-heading">
                      {formatCurrency(exp.amount, trip.currency)}
                    </span>
                    <button
                      onClick={() => handleDeleteExpense(exp.id)}
                      title="Delete expense"
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Expense Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-100 overflow-hidden">
            <div className="bg-gradient-to-r from-teal-600 to-emerald-600 p-5 text-white flex items-center justify-between">
              <h3 className="text-lg font-bold font-heading">Log Travel Expense</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddExpense} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Expense Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Dinner at Gion Teppanyaki"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Amount ({trip.currency}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={amount || ''}
                    onChange={(e) => setAmount(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                  >
                    {Object.entries(CATEGORY_ICONS).map(([key, item]) => (
                      <option key={key} value={key}>{item.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="Card">Credit / Debit Card</option>
                    <option value="Cash">Cash</option>
                    <option value="Mobile">Mobile Pay / Apple Pay</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Split between travelers (Optional)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={splitCount}
                    onChange={(e) => setSplitCount(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-20 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-center"
                  />
                  <span className="text-xs text-slate-500">
                    {splitCount > 1 ? `Split: ${formatCurrency(Math.round(amount / splitCount), trip.currency)} each` : 'No split'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Notes / Tag</label>
                <input
                  type="text"
                  placeholder="e.g. Receipt saved, tip included"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-sm"
                >
                  Record Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
