import React, { useState } from 'react';
import { 
  Calendar, 
  Clock, 
  MapPin, 
  Plus, 
  CheckCircle2, 
  Circle, 
  Trash2, 
  ExternalLink, 
  Tag, 
  Utensils, 
  Camera, 
  Train, 
  Hotel, 
  Compass, 
  Sparkles,
  ShoppingBag,
  Heart
} from 'lucide-react';
import { Trip, Activity, ActivityCategory, ItineraryDay } from '../types/travel';
import { formatCurrency } from '../utils/currencies';

interface ItineraryTabProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
}

const CATEGORY_CONFIG: Record<ActivityCategory, { label: string; icon: any; color: string; bg: string }> = {
  sightseeing: { label: 'Sightseeing', icon: Camera, color: 'text-indigo-600', bg: 'bg-indigo-50 border-indigo-200' },
  food: { label: 'Food & Drink', icon: Utensils, color: 'text-amber-600', bg: 'bg-amber-50 border-amber-200' },
  transport: { label: 'Transport', icon: Train, color: 'text-blue-600', bg: 'bg-blue-50 border-blue-200' },
  lodging: { label: 'Stay / Hotel', icon: Hotel, color: 'text-purple-600', bg: 'bg-purple-50 border-purple-200' },
  adventure: { label: 'Adventure', icon: Compass, color: 'text-emerald-600', bg: 'bg-emerald-50 border-emerald-200' },
  culture: { label: 'Culture & Arts', icon: Sparkles, color: 'text-rose-600', bg: 'bg-rose-50 border-rose-200' },
  shopping: { label: 'Shopping', icon: ShoppingBag, color: 'text-teal-600', bg: 'bg-teal-50 border-teal-200' },
  relaxation: { label: 'Relaxation', icon: Heart, color: 'text-pink-600', bg: 'bg-pink-50 border-pink-200' },
};

export const ItineraryTab: React.FC<ItineraryTabProps> = ({ trip, onUpdateTrip }) => {
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // New activity form state
  const [newTime, setNewTime] = useState('10:00 AM');
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ActivityCategory>('sightseeing');
  const [newLocation, setNewLocation] = useState('');
  const [newCost, setNewCost] = useState<number>(0);
  const [newNotes, setNewNotes] = useState('');
  const [newBookingRef, setNewBookingRef] = useState('');

  const currentDay: ItineraryDay | undefined = trip.days[selectedDayIndex] || trip.days[0];

  const handleToggleComplete = (actId: string) => {
    const updatedDays = trip.days.map((day, idx) => {
      if (idx !== selectedDayIndex) return day;
      return {
        ...day,
        activities: day.activities.map((a) =>
          a.id === actId ? { ...a, completed: !a.completed } : a
        )
      };
    });
    onUpdateTrip({ ...trip, days: updatedDays });
  };

  const handleDeleteActivity = (actId: string) => {
    const updatedDays = trip.days.map((day, idx) => {
      if (idx !== selectedDayIndex) return day;
      return {
        ...day,
        activities: day.activities.filter((a) => a.id !== actId)
      };
    });
    onUpdateTrip({ ...trip, days: updatedDays });
  };

  const handleAddDay = () => {
    const nextDayNum = trip.days.length + 1;
    let nextDateStr = '';
    if (trip.days.length > 0) {
      const lastDate = new Date(trip.days[trip.days.length - 1].date);
      lastDate.setDate(lastDate.getDate() + 1);
      nextDateStr = lastDate.toISOString().split('T')[0];
    } else {
      nextDateStr = trip.startDate;
    }

    const newDay: ItineraryDay = {
      dayNumber: nextDayNum,
      date: nextDateStr,
      title: `Day ${nextDayNum}: Exploring ${trip.destination}`,
      summary: '',
      activities: []
    };

    onUpdateTrip({
      ...trip,
      days: [...trip.days, newDay]
    });
    setSelectedDayIndex(trip.days.length);
  };

  const handleCreateActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !currentDay) return;

    const newActivity: Activity = {
      id: `act-${Date.now()}`,
      time: newTime || '10:00 AM',
      title: newTitle.trim(),
      category: newCategory,
      location: newLocation.trim() || trip.destination,
      cost: Number(newCost) || 0,
      notes: newNotes.trim(),
      bookingRef: newBookingRef.trim(),
      completed: false
    };

    const updatedDays = trip.days.map((day, idx) => {
      if (idx !== selectedDayIndex) return day;
      return {
        ...day,
        activities: [...day.activities, newActivity]
      };
    });

    onUpdateTrip({ ...trip, days: updatedDays });
    setIsAddModalOpen(false);
    // Reset form
    setNewTitle('');
    setNewNotes('');
    setNewCost(0);
    setNewBookingRef('');
    setNewLocation('');
  };

  const totalDaySpend = currentDay?.activities.reduce((acc, a) => acc + (a.cost || 0), 0) || 0;
  const completedCount = currentDay?.activities.filter(a => a.completed).length || 0;

  return (
    <div className="space-y-6">
      {/* Day Selector Ribbon */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-2 scrollbar-none">
        {trip.days.map((day, idx) => {
          const isSelected = idx === selectedDayIndex;
          const actsCount = day.activities.length;
          const dayDate = new Date(day.date);
          const dateLabel = isNaN(dayDate.getTime()) 
            ? `Day ${day.dayNumber}` 
            : dayDate.toLocaleDateString([], { month: 'short', day: 'numeric', weekday: 'short' });

          return (
            <button
              key={day.dayNumber}
              onClick={() => setSelectedDayIndex(idx)}
              className={`flex-shrink-0 px-4 py-3 rounded-2xl border text-left transition-all ${
                isSelected
                  ? 'bg-teal-600 border-teal-600 text-white shadow-md shadow-teal-600/25 ring-2 ring-teal-600/30'
                  : 'bg-white border-slate-200/80 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold text-xs">
                <span>Day {day.dayNumber}</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-teal-700/80 text-teal-100' : 'bg-slate-100 text-slate-500'}`}>
                  {actsCount}
                </span>
              </div>
              <div className={`text-xs mt-0.5 ${isSelected ? 'text-teal-100' : 'text-slate-500'}`}>
                {dateLabel}
              </div>
            </button>
          );
        })}

        <button
          onClick={handleAddDay}
          title="Add another day"
          className="flex-shrink-0 flex items-center space-x-1.5 px-4 py-3 rounded-2xl border border-dashed border-slate-300 bg-white/60 hover:bg-white text-slate-600 hover:text-teal-600 hover:border-teal-400 text-xs font-semibold transition-all"
        >
          <Plus className="w-4 h-4" />
          <span>Add Day</span>
        </button>
      </div>

      {/* Selected Day Header */}
      {currentDay && (
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-teal-600 uppercase tracking-wider">
              <Calendar className="w-3.5 h-3.5" />
              <span>Day {currentDay.dayNumber} • {new Date(currentDay.date).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1 font-heading">{currentDay.title}</h2>
            {currentDay.summary && (
              <p className="text-sm text-slate-600 mt-1">{currentDay.summary}</p>
            )}
          </div>

          <div className="flex items-center space-x-3 self-start md:self-center">
            <div className="bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-100 text-xs">
              <span className="text-slate-500">Day Spend: </span>
              <span className="font-bold text-slate-800">{formatCurrency(totalDaySpend, trip.currency)}</span>
            </div>
            <div className="bg-slate-50 px-3.5 py-2 rounded-xl border border-slate-100 text-xs">
              <span className="text-slate-500">Completed: </span>
              <span className="font-bold text-emerald-600">{completedCount}/{currentDay.activities.length}</span>
            </div>
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold flex items-center space-x-1.5 shadow-sm active:scale-95 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Add Activity</span>
            </button>
          </div>
        </div>
      )}

      {/* Day Timeline */}
      {currentDay && currentDay.activities.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-slate-200 p-8">
          <div className="w-14 h-14 bg-teal-50 text-teal-600 rounded-full flex items-center justify-center mx-auto mb-3">
            <Compass className="w-7 h-7" />
          </div>
          <h3 className="font-bold text-slate-800 text-base">No activities planned yet</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
            Build your perfect schedule! Add sightseeing spots, reservations, food stops, or transit details.
          </p>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="mt-4 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold inline-flex items-center space-x-1.5 shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add First Activity</span>
          </button>
        </div>
      ) : (
        <div className="relative pl-6 sm:pl-8 space-y-4 before:absolute before:left-3 sm:before:left-4 before:top-3 before:bottom-3 before:w-0.5 before:bg-slate-200">
          {currentDay?.activities.map((act) => {
            const config = CATEGORY_CONFIG[act.category] || CATEGORY_CONFIG.sightseeing;
            const CategoryIcon = config.icon;

            return (
              <div
                key={act.id}
                className={`relative group bg-white rounded-2xl border transition-all p-4 sm:p-5 ${
                  act.completed 
                    ? 'border-emerald-200/80 bg-emerald-50/20' 
                    : 'border-slate-200/80 hover:border-slate-300 hover:shadow-xs'
                }`}
              >
                {/* Timeline Node */}
                <button
                  type="button"
                  onClick={() => handleToggleComplete(act.id)}
                  title={act.completed ? "Mark incomplete" : "Mark completed"}
                  className={`absolute -left-6 sm:-left-8 top-5 w-6 h-6 rounded-full flex items-center justify-center bg-white border-2 transition-colors ${
                    act.completed
                      ? 'border-emerald-500 text-emerald-600'
                      : 'border-slate-300 text-slate-300 hover:border-teal-500 hover:text-teal-500'
                  }`}
                >
                  {act.completed ? (
                    <CheckCircle2 className="w-4 h-4 fill-emerald-500 text-white" />
                  ) : (
                    <Circle className="w-3.5 h-3.5" />
                  )}
                </button>

                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-md">
                        <Clock className="w-3 h-3 text-slate-500" />
                        {act.time}
                      </span>
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${config.bg} ${config.color}`}>
                        <CategoryIcon className="w-3 h-3" />
                        {config.label}
                      </span>
                      {act.bookingRef && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-medium px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                          <Tag className="w-2.5 h-2.5" /> {act.bookingRef}
                        </span>
                      )}
                    </div>

                    <h4 className={`text-base font-bold transition-all ${
                      act.completed ? 'text-slate-400 line-through' : 'text-slate-900'
                    }`}>
                      {act.title}
                    </h4>

                    {act.location && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-500">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{act.location}</span>
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(act.location)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open in Google Maps"
                          className="inline-flex items-center text-teal-600 hover:text-teal-700 hover:underline font-medium ml-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}

                    {act.notes && (
                      <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-xl border border-slate-100/80 mt-2">
                        {act.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-start gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    {act.cost ? (
                      <span className="text-sm font-extrabold text-slate-800">
                        {formatCurrency(act.cost, trip.currency)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 font-medium">Free</span>
                    )}

                    <div className="flex items-center space-x-1 opacity-80 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => handleDeleteActivity(act.id)}
                        title="Delete activity"
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Activity Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-100 overflow-hidden">
            <div className="bg-gradient-to-r from-teal-600 to-emerald-600 p-5 text-white flex items-center justify-between">
              <h3 className="text-lg font-bold font-heading">Add Activity — Day {currentDay?.dayNumber}</h3>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 rounded-lg hover:bg-white/20 text-white"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateActivity} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Time</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 09:30 AM"
                    value={newTime}
                    onChange={(e) => setNewTime(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Category</label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ActivityCategory)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    {Object.entries(CATEGORY_CONFIG).map(([key, item]) => (
                      <option key={key} value={key}>{item.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Activity Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Visit Senso-ji Temple"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-medium"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Location / Address</label>
                <input
                  type="text"
                  placeholder="e.g. 2-3-1 Asakusa, Taito City, Tokyo"
                  value={newLocation}
                  onChange={(e) => setNewLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Cost ({trip.currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={newCost}
                    onChange={(e) => setNewCost(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Booking Ref / Ticket</label>
                  <input
                    type="text"
                    placeholder="e.g. TKT-9821"
                    value={newBookingRef}
                    onChange={(e) => setNewBookingRef(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Notes / Tips</label>
                <textarea
                  rows={2}
                  placeholder="e.g. Wear shoes without laces, cash-only for souvenir shops"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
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
                  Save Activity
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
