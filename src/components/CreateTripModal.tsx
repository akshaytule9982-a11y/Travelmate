import React, { useState } from 'react';
import { X, Plane, Calendar, DollarSign, MapPin, Sparkles, Compass } from 'lucide-react';
import { Trip, TravelStyle } from '../types/travel';
import { SUPPORTED_CURRENCIES } from '../utils/currencies';
import { getTripDurationDays } from '../utils/storage';

interface CreateTripModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveTrip: (trip: Trip) => void;
}

const CURATED_DESTINATIONS = [
  {
    name: 'Paris',
    country: 'France',
    image: 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?auto=format&fit=crop&w=1200&q=80',
    currency: 'EUR',
    timezone: 'CEST (UTC+2)',
    plug: 'Type C / E'
  },
  {
    name: 'Bali',
    country: 'Indonesia',
    image: 'https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=1200&q=80',
    currency: 'USD',
    timezone: 'WITA (UTC+8)',
    plug: 'Type C / F'
  },
  {
    name: 'Rome',
    country: 'Italy',
    image: 'https://images.unsplash.com/photo-1552832230-c0197dd311b5?auto=format&fit=crop&w=1200&q=80',
    currency: 'EUR',
    timezone: 'CEST (UTC+2)',
    plug: 'Type C / L'
  },
  {
    name: 'New York City',
    country: 'United States',
    image: 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?auto=format&fit=crop&w=1200&q=80',
    currency: 'USD',
    timezone: 'EDT (UTC-4)',
    plug: 'Type A / B'
  },
  {
    name: 'Barcelona',
    country: 'Spain',
    image: 'https://images.unsplash.com/photo-1539037116277-4db20889f2d4?auto=format&fit=crop&w=1200&q=80',
    currency: 'EUR',
    timezone: 'CEST (UTC+2)',
    plug: 'Type C / F'
  },
  {
    name: 'London',
    country: 'United Kingdom',
    image: 'https://images.unsplash.com/photo-1513635269975-59663e0ac1ad?auto=format&fit=crop&w=1200&q=80',
    currency: 'GBP',
    timezone: 'BST (UTC+1)',
    plug: 'Type G'
  },
  {
    name: 'Reykjavik & Ring Road',
    country: 'Iceland',
    image: 'https://images.unsplash.com/photo-1504893524553-b855bce32c67?auto=format&fit=crop&w=1200&q=80',
    currency: 'EUR',
    timezone: 'GMT (UTC+0)',
    plug: 'Type C / F'
  }
];

const TRAVEL_STYLES: TravelStyle[] = ['Solo', 'Couple', 'Family', 'Friends', 'Backpacking', 'Luxury'];

export const CreateTripModal: React.FC<CreateTripModalProps> = ({
  isOpen,
  onClose,
  onSaveTrip
}) => {
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState('');
  const [country, setCountry] = useState('');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 21);
    return d.toISOString().split('T')[0];
  });
  const [currency, setCurrency] = useState('USD');
  const [budgetTotal, setBudgetTotal] = useState<number>(2500);
  const [travelStyle, setTravelStyle] = useState<TravelStyle>('Couple');
  const [coverImage, setCoverImage] = useState(CURATED_DESTINATIONS[0].image);

  if (!isOpen) return null;

  const handleSelectCurated = (item: typeof CURATED_DESTINATIONS[0]) => {
    setDestination(item.name);
    setCountry(item.country);
    setTitle(`Explore ${item.name}`);
    setCoverImage(item.image);
    setCurrency(item.currency);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination.trim()) return;

    const daysCount = getTripDurationDays(startDate, endDate);
    const generatedDays = Array.from({ length: daysCount }).map((_, index) => {
      const dayDate = new Date(startDate);
      dayDate.setDate(dayDate.getDate() + index);
      const dateStr = dayDate.toISOString().split('T')[0];

      return {
        dayNumber: index + 1,
        date: dateStr,
        title: index === 0 ? 'Arrival & City Welcome' : `Day ${index + 1}: Exploring ${destination}`,
        summary: index === 0 ? 'Settle in, explore the immediate neighborhood, and grab a welcome dinner.' : '',
        activities: index === 0 ? [
          {
            id: `act-${Date.now()}-1`,
            time: '02:00 PM',
            title: `Check-in at Hotel / Airbnb in ${destination}`,
            category: 'lodging' as const,
            location: destination,
            completed: false
          },
          {
            id: `act-${Date.now()}-2`,
            time: '06:30 PM',
            title: 'Welcome Dinner & Neighborhood Stroll',
            category: 'food' as const,
            location: destination,
            cost: 45,
            completed: false
          }
        ] : []
      };
    });

    const newTrip: Trip = {
      id: `trip-${Date.now()}`,
      title: title.trim() || `${destination} Adventure`,
      destination: destination.trim(),
      country: country.trim() || destination.trim(),
      startDate,
      endDate,
      coverImage: coverImage || CURATED_DESTINATIONS[0].image,
      currency,
      budgetTotal: Number(budgetTotal) || 2000,
      travelStyle,
      days: generatedDays,
      expenses: [],
      packingList: [
        { id: `pk-${Date.now()}-1`, name: 'Passport & Travel IDs', category: 'documents', packed: false, quantity: 1, isEssential: true },
        { id: `pk-${Date.now()}-2`, name: 'Smartphone & Charger', category: 'electronics', packed: false, quantity: 1, isEssential: true },
        { id: `pk-${Date.now()}-3`, name: 'Universal Travel Adapter', category: 'electronics', packed: false, quantity: 1, isEssential: true },
        { id: `pk-${Date.now()}-4`, name: 'Daily Comfortable Walking Shoes', category: 'clothing', packed: false, quantity: 1, isEssential: true },
        { id: `pk-${Date.now()}-5`, name: 'Credit Cards & Local Currency Cash', category: 'documents', packed: false, quantity: 1, isEssential: true },
        { id: `pk-${Date.now()}-6`, name: 'Travel Insurance Documents', category: 'documents', packed: false, quantity: 1, isEssential: true }
      ],
      documents: [],
      guide: {
        timezone: 'Local Destination Time',
        currency: currency,
        voltage: '220-240V',
        plugTypes: ['Type C', 'Standard'],
        tippingCulture: 'Standard local customary tipping or round-up.',
        emergencyContacts: [
          { label: 'Universal Emergency', number: '112', description: 'General emergency line' },
          { label: 'Local Police', number: '110', description: 'Police assistance' }
        ],
        topTips: [
          'Keep copies of key documents in your TravelMate vault.',
          'Download offline Google Maps of the city center.',
          'Always notify your bank before traveling abroad.'
        ],
        mustTryFoods: [
          { name: 'Local Specialty Dish', desc: 'Ask locals for authentic hole-in-the-wall eateries away from tourist squares.' }
        ],
        phrases: [
          { phrase: 'Hello', translation: 'Hello', pronunciation: 'hel-lo', category: 'Greetings', langCode: 'en-US' },
          { phrase: 'Thank you', translation: 'Thank you', pronunciation: 'thank yoo', category: 'Greetings', langCode: 'en-US' },
          { phrase: 'Please', translation: 'Please', pronunciation: 'pleez', category: 'Greetings', langCode: 'en-US' },
          { phrase: 'Check please', translation: 'Check please', pronunciation: 'chek pleez', category: 'Dining', langCode: 'en-US' },
          { phrase: 'Help!', translation: 'Help!', pronunciation: 'help', category: 'Emergency', langCode: 'en-US' }
        ]
      }
    };

    onSaveTrip(newTrip);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-white rounded-3xl max-w-2xl w-full shadow-2xl border border-slate-100 overflow-hidden my-8">
        {/* Header */}
        <div className="bg-gradient-to-r from-teal-600 via-teal-700 to-emerald-700 p-6 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-white/10 rounded-2xl">
              <Plane className="w-6 h-6 text-teal-100" />
            </div>
            <div>
              <h3 className="text-xl font-bold font-heading">Create a New Trip</h3>
              <p className="text-xs text-teal-100">Plan itineraries, gear checklists, and budget tracking</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-8 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Quick preset popular destinations */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-teal-600" /> Quick Pick Popular Destinations
              </span>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-2 scrollbar-none">
              {CURATED_DESTINATIONS.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  onClick={() => handleSelectCurated(item)}
                  className={`flex-shrink-0 flex items-center space-x-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all ${
                    destination === item.name
                      ? 'bg-teal-50 border-teal-500 text-teal-800 ring-2 ring-teal-500/20'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-teal-600" />
                  <span>{item.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Form Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Destination City / Region *
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  placeholder="e.g. Barcelona, Hawaii, Kyoto"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Country
              </label>
              <input
                type="text"
                placeholder="e.g. Spain, United States, Japan"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Trip Title
            </label>
            <input
              type="text"
              placeholder="e.g. Summer Mediterranean Getaway"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          {/* Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Start Date
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                End Date
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          {/* Style & Budget */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Travel Style
              </label>
              <div className="relative">
                <Compass className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <select
                  value={travelStyle}
                  onChange={(e) => setTravelStyle(e.target.value as TravelStyle)}
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  {TRAVEL_STYLES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Trip Budget
              </label>
              <div className="relative">
                <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-3.5" />
                <input
                  type="number"
                  min="0"
                  value={budgetTotal}
                  onChange={(e) => setBudgetTotal(Number(e.target.value))}
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>
            </div>
          </div>

          {/* Cover Photo */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
              Cover Photo Image URL
            </label>
            <input
              type="url"
              placeholder="https://images.unsplash.com/..."
              value={coverImage}
              onChange={(e) => setCoverImage(e.target.value)}
              className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
            {coverImage && (
              <div className="mt-2.5 h-28 rounded-xl overflow-hidden border border-slate-200 relative">
                <img
                  src={coverImage}
                  alt="Trip preview"
                  className="w-full h-full object-cover"
                  onError={() => setCoverImage(CURATED_DESTINATIONS[0].image)}
                />
                <span className="absolute bottom-2 left-2 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-md backdrop-blur-xs">
                  Cover Preview
                </span>
              </div>
            )}
          </div>

          {/* Modal Actions */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 border border-slate-200 text-slate-700 hover:bg-slate-100 text-sm font-semibold rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white text-sm font-bold rounded-xl shadow-md shadow-teal-600/20 transition-all flex items-center gap-2"
            >
              <Plane className="w-4 h-4" />
              <span>Create Travel Plan</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
