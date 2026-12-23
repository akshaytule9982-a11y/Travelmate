import React, { useState, useEffect } from 'react';
import { Activity, ActivityCategory } from '../../types/travel';

interface ActivityEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (activity: Omit<Activity, 'id'>) => void;
  dayNumber: number;
  initialActivity?: Activity | null;
  currency?: string;
}

const CATEGORIES: { key: ActivityCategory; label: string; icon: string; color: string }[] = [
  { key: 'sightseeing', label: 'Sightseeing', icon: '🏛️', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { key: 'adventure', label: 'Adventure / Trek', icon: '🧗', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { key: 'food', label: 'Food & Dining', icon: '🍜', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  { key: 'culture', label: 'Culture & Temple', icon: '🎭', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { key: 'transport', label: 'Transport & Flight', icon: '🚆', color: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
  { key: 'lodging', label: 'Hotel & Stay', icon: '🏨', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { key: 'relaxation', label: 'Relaxation & Spa', icon: '🏖️', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  { key: 'shopping', label: 'Shopping', icon: '🛍️', color: 'bg-pink-50 text-pink-700 border-pink-200' },
];

export default function ActivityEditorModal({
  isOpen,
  onClose,
  onSave,
  dayNumber,
  initialActivity,
  currency = 'INR',
}: ActivityEditorModalProps) {
  const isEditing = Boolean(initialActivity);

  const [title, setTitle] = useState('');
  const [time, setTime] = useState('09:00 AM');
  const [category, setCategory] = useState<ActivityCategory>('sightseeing');
  const [location, setLocation] = useState('');
  const [cost, setCost] = useState<number>(0);
  const [notes, setNotes] = useState('');
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (initialActivity) {
      setTitle(initialActivity.title);
      setTime(initialActivity.time || '09:00 AM');
      setCategory(initialActivity.category || 'sightseeing');
      setLocation(initialActivity.location || '');
      setCost(initialActivity.cost || 0);
      setNotes(initialActivity.notes || '');
      setCompleted(Boolean(initialActivity.completed));
    } else {
      setTitle('');
      setTime('10:00 AM');
      setCategory('sightseeing');
      setLocation('');
      setCost(0);
      setNotes('');
      setCompleted(false);
    }
  }, [initialActivity, isOpen]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      alert('Please enter an activity title.');
      return;
    }

    onSave({
      title: title.trim(),
      time: time.trim() || 'Flexible',
      category,
      location: location.trim() || 'Local Area',
      cost: Number(cost) || 0,
      notes: notes.trim(),
      completed,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl border border-[#E6EAF2] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-[#E6EAF2] flex items-center justify-between bg-white">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#0072FF] text-white text-[11px] font-bold">
                Day {dayNumber}
              </span>
              <h2 className="text-lg font-bold text-[#1A1D29]">
                {isEditing ? 'Edit Planned Activity' : 'Add Activity to Itinerary'}
              </h2>
            </div>
            <p className="text-xs text-[#8B93A5] mt-0.5">
              Specify what you're doing, the scheduled time, place, and notes.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#F8FAFF] hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {/* Title */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Activity Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Shibuya Sky Observatory, Louvre Museum Tour"
              className="w-full px-4 py-2.5 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF] font-medium"
            />
          </div>

          {/* Time & Location */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Time / Slot
              </label>
              <input
                type="text"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="09:30 AM or Morning"
                className="w-full px-4 py-2.5 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] font-medium focus:outline-none focus:border-[#0072FF]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Location / Venue
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Temple Square, Central Market"
                className="w-full px-4 py-2.5 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] font-medium focus:outline-none focus:border-[#0072FF]"
              />
            </div>
          </div>

          {/* Category Picker */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setCategory(cat.key)}
                  className={`p-2 rounded-xl border text-left flex items-center gap-1.5 transition-all ${
                    category === cat.key
                      ? 'border-[#0072FF] bg-[#0072FF]/10 text-[#0072FF] font-bold shadow-sm'
                      : 'border-[#E6EAF2] bg-[#F8FAFF] text-[#1A1D29] hover:bg-gray-100 font-medium'
                  }`}
                >
                  <span className="text-base">{cat.icon}</span>
                  <span className="text-[11px] truncate">{cat.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Estimated Cost */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Estimated Cost ({currency})
            </label>
            <input
              type="number"
              min="0"
              step="50"
              value={cost}
              onChange={(e) => setCost(Number(e.target.value))}
              placeholder="0"
              className="w-full px-4 py-2.5 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] font-bold focus:outline-none focus:border-[#0072FF]"
            />
          </div>

          {/* Notes / Tips */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Notes & Helpful Tips
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Arrive 20 mins early for security check, wear comfortable hiking shoes..."
              className="w-full px-4 py-2 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF] resize-none"
            />
          </div>

          {/* Status completed */}
          {isEditing && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="activity-completed"
                checked={completed}
                onChange={(e) => setCompleted(e.target.checked)}
                className="w-4 h-4 rounded text-[#0072FF] focus:ring-[#0072FF]"
              />
              <label htmlFor="activity-completed" className="text-xs font-semibold text-[#1A1D29] cursor-pointer">
                Mark as completed
              </label>
            </div>
          )}

          {/* Action Buttons */}
          <div className="pt-3 border-t border-[#E6EAF2] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-full border border-[#E6EAF2] text-xs font-semibold text-[#8B93A5] hover:text-[#1A1D29]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-xs font-bold shadow-md hover:brightness-110 active:scale-95 transition-all"
            >
              {isEditing ? 'Save Activity' : '+ Add to Day ' + dayNumber}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
