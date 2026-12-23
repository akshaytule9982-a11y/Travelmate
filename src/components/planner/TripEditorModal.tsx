import React, { useState, useEffect } from 'react';
import { Trip, TravelStyle } from '../../types/travel';

interface TripEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (tripData: Partial<Trip>) => void;
  initialTrip?: Trip | null;
}

const PRESET_COVERS = [
  { label: 'Mountains & Himalayas', url: 'https://images.unsplash.com/photo-1586016413663-8a25a08b3d5f?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Tropical Beach & Bali', url: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Japan & Kyoto', url: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Swiss Alps', url: 'https://images.unsplash.com/photo-1527668752968-14dc70a27cbb?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Santorini Sunset', url: 'https://images.unsplash.com/photo-1613395877344-13d4a8e0d49e?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Paris & Europe', url: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Dubai Skyline', url: 'https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=1200&q=80' },
  { label: 'Iceland Aurora', url: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?auto=format&fit=crop&w=1200&q=80' },
];

const TRAVEL_STYLES: TravelStyle[] = [
  'Solo',
  'Couple',
  'Friends',
  'Family',
  'Adventure',
  'Backpacking',
  'Luxury',
];

const CURRENCIES = [
  { code: 'INR', label: 'INR (₹)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'EUR', label: 'EUR (€)' },
  { code: 'JPY', label: 'JPY (¥)' },
  { code: 'GBP', label: 'GBP (£)' },
  { code: 'AED', label: 'AED (د.إ)' },
];

export default function TripEditorModal({
  isOpen,
  onClose,
  onSave,
  initialTrip,
}: TripEditorModalProps) {
  const isEditing = Boolean(initialTrip);

  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [coverImage, setCoverImage] = useState(PRESET_COVERS[0].url);
  const [travelStyle, setTravelStyle] = useState<TravelStyle>('Adventure');
  const [currency, setCurrency] = useState('INR');
  const [budgetTotal, setBudgetTotal] = useState<number>(25000);
  const [additionalDestinations, setAdditionalDestinations] = useState<string[]>([]);
  const [newStopInput, setNewStopInput] = useState('');

  useEffect(() => {
    if (initialTrip) {
      setTitle(initialTrip.title);
      setDestination(initialTrip.destination);
      setCountry(initialTrip.country);
      setStartDate(initialTrip.startDate);
      setEndDate(initialTrip.endDate);
      setCoverImage(initialTrip.coverImage || PRESET_COVERS[0].url);
      setTravelStyle(initialTrip.travelStyle || 'Adventure');
      setCurrency(initialTrip.currency || 'INR');
      setBudgetTotal(initialTrip.budgetTotal || 25000);
    } else {
      // Defaults for new trip
      const today = new Date();
      const inFiveDays = new Date(Date.now() + 86400000 * 5);
      setTitle('');
      setDestination('');
      setCountry('');
      setStartDate(today.toISOString().split('T')[0]);
      setEndDate(inFiveDays.toISOString().split('T')[0]);
      setCoverImage(PRESET_COVERS[0].url);
      setTravelStyle('Adventure');
      setCurrency('INR');
      setBudgetTotal(25000);
      setAdditionalDestinations([]);
    }
  }, [initialTrip, isOpen]);

  if (!isOpen) return null;

  // Calculate day difference
  let durationDays = 1;
  if (startDate && endDate) {
    const s = new Date(startDate);
    const e = new Date(endDate);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
      durationDays = Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    }
  }

  const handleAddStop = () => {
    if (newStopInput.trim()) {
      setAdditionalDestinations([...additionalDestinations, newStopInput.trim()]);
      setNewStopInput('');
    }
  };

  const handleRemoveStop = (idx: number) => {
    setAdditionalDestinations(additionalDestinations.filter((_, i) => i !== idx));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !destination.trim()) {
      alert('Please provide a trip title and destination.');
      return;
    }

    const allDestinations = [destination.trim(), ...additionalDestinations].join(' → ');

    onSave({
      title: title.trim(),
      destination: allDestinations,
      country: country.trim() || 'Worldwide',
      startDate,
      endDate,
      coverImage,
      travelStyle,
      currency,
      budgetTotal: Number(budgetTotal) || 0,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-2xl border border-[#E6EAF2] flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-[#E6EAF2] flex items-center justify-between sticky top-0 bg-white/95 backdrop-blur z-10">
          <div>
            <h2 className="text-xl font-bold text-[#1A1D29]">
              {isEditing ? 'Edit Trip Details' : 'Plan a New Trip'}
            </h2>
            <p className="text-xs text-[#8B93A5] mt-0.5">
              Specify your destination, travel dates, and trip preferences.
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[#F8FAFF] hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Trip Title */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Trip Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Kyoto Autumn Odyssey, Swiss Alps Exploration"
              className="w-full px-4 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF] focus:ring-2 focus:ring-[#0072FF]/20 transition-all font-medium"
            />
          </div>

          {/* Destination & Country */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Primary Destination *
              </label>
              <input
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Tokyo, Paris, Bali"
                className="w-full px-4 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF] transition-all font-medium"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Country *
              </label>
              <input
                type="text"
                required
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. India, Japan, France"
                className="w-full px-4 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF] transition-all font-medium"
              />
            </div>
          </div>

          {/* Multi-destination stops (optional) */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
              Additional Stops / Waypoints (Optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newStopInput}
                onChange={(e) => setNewStopInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddStop();
                  }
                }}
                placeholder="e.g. Rishikesh, Guptkashi, Osaka"
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF]"
              />
              <button
                type="button"
                onClick={handleAddStop}
                className="px-4 py-2.5 rounded-xl bg-[#1A1D29] text-white text-xs font-semibold hover:bg-black transition-all"
              >
                + Add Stop
              </button>
            </div>
            {additionalDestinations.length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {additionalDestinations.map((stop, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#00C6FF]/10 text-[#0072FF] text-xs font-medium border border-[#00C6FF]/20"
                  >
                    <span>{stop}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveStop(idx)}
                      className="text-[#0072FF] hover:text-red-500 font-bold"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Travel Dates */}
          <div className="p-4 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#1A1D29]">
                Travel Dates
              </span>
              <span className="px-3 py-1 rounded-full bg-[#0072FF] text-white text-xs font-bold">
                {durationDays} {durationDays === 1 ? 'Day' : 'Days'}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#8B93A5] mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E6EAF2] text-xs text-[#1A1D29] font-medium focus:outline-none focus:border-[#0072FF]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#8B93A5] mb-1">
                  End Date
                </label>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E6EAF2] text-xs text-[#1A1D29] font-medium focus:outline-none focus:border-[#0072FF]"
                />
              </div>
            </div>
          </div>

          {/* Travel Style & Budget */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Travel Style
              </label>
              <select
                value={travelStyle}
                onChange={(e) => setTravelStyle(e.target.value as TravelStyle)}
                className="w-full px-4 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] font-medium focus:outline-none focus:border-[#0072FF]"
              >
                {TRAVEL_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {style}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-1.5">
                Estimated Budget
              </label>
              <div className="flex gap-2">
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-24 px-3 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs font-bold text-[#1A1D29] focus:outline-none focus:border-[#0072FF]"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={budgetTotal}
                  onChange={(e) => setBudgetTotal(Number(e.target.value))}
                  placeholder="25000"
                  className="flex-1 px-4 py-3 rounded-2xl bg-[#F8FAFF] border border-[#E6EAF2] text-sm text-[#1A1D29] font-bold focus:outline-none focus:border-[#0072FF]"
                />
              </div>
            </div>
          </div>

          {/* Cover Photo Selection */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#1A1D29] mb-2">
              Select Trip Cover Image
            </label>
            <div className="grid grid-cols-4 gap-2">
              {PRESET_COVERS.map((preset, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setCoverImage(preset.url)}
                  className={`relative h-16 rounded-xl overflow-hidden border-2 transition-all ${
                    coverImage === preset.url
                      ? 'border-[#0072FF] ring-2 ring-[#0072FF]/30 scale-105'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                  {coverImage === preset.url && (
                    <div className="absolute inset-0 bg-[#0072FF]/30 flex items-center justify-center text-white text-xs font-bold">
                      ✓
                    </div>
                  )}
                </button>
              ))}
            </div>
            <div className="mt-2.5">
              <input
                type="url"
                value={coverImage}
                onChange={(e) => setCoverImage(e.target.value)}
                placeholder="Or paste a custom image URL..."
                className="w-full px-3 py-2 rounded-xl bg-[#F8FAFF] border border-[#E6EAF2] text-xs text-[#1A1D29] placeholder:text-[#8B93A5] focus:outline-none focus:border-[#0072FF]"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="pt-3 border-t border-[#E6EAF2] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-3 rounded-full border border-[#E6EAF2] text-sm font-semibold text-[#8B93A5] hover:text-[#1A1D29] hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-3 rounded-full bg-gradient-to-r from-[#00C6FF] to-[#0072FF] text-white text-sm font-bold shadow-lg shadow-[#0072FF]/25 hover:brightness-110 active:scale-95 transition-all"
            >
              {isEditing ? 'Save Changes' : 'Create Trip Itinerary →'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
