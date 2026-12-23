import React, { useState } from 'react';
import { 
  Calendar, 
  MapPin, 
  Compass, 
  Clock, 
  Trash2, 
  CalendarDays, 
  DollarSign, 
  Luggage, 
  BookOpen, 
  FileCheck2,
  Share2
} from 'lucide-react';
import { Trip } from '../types/travel';
import { getTripCountdown, getTripDurationDays } from '../utils/storage';
import { ItineraryTab } from './ItineraryTab';
import { BudgetTab } from './BudgetTab';
import { PackingTab } from './PackingTab';
import { DestinationGuideTab } from './DestinationGuideTab';
import { DocumentsTab } from './DocumentsTab';

interface TripDashboardProps {
  trip: Trip;
  onUpdateTrip: (updated: Trip) => void;
  onDeleteTrip: (tripId: string) => void;
}

type TabType = 'itinerary' | 'budget' | 'packing' | 'guide' | 'documents';

export const TripDashboard: React.FC<TripDashboardProps> = ({
  trip,
  onUpdateTrip,
  onDeleteTrip
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('itinerary');
  const [isCopiedShare, setIsCopiedShare] = useState(false);

  const countdown = getTripCountdown(trip.startDate);
  const durationDays = getTripDurationDays(trip.startDate, trip.endDate);

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href);
    setIsCopiedShare(true);
    setTimeout(() => setIsCopiedShare(false), 2000);
  };

  const tabs: { id: TabType; label: string; icon: any; badge?: number | string }[] = [
    { id: 'itinerary', label: 'Itinerary', icon: CalendarDays, badge: `${trip.days.length} Days` },
    { id: 'budget', label: 'Budget & Spend', icon: DollarSign },
    { id: 'packing', label: 'Smart Packing', icon: Luggage, badge: `${trip.packingList.filter(p => p.packed).length}/${trip.packingList.length}` },
    { id: 'guide', label: 'Local Survival Guide', icon: BookOpen },
    { id: 'documents', label: 'Passes & Vault', icon: FileCheck2, badge: trip.documents.length || undefined }
  ];

  return (
    <div className="space-y-6">
      {/* Trip Hero Banner */}
      <div className="relative rounded-3xl overflow-hidden border border-slate-200/80 shadow-md bg-slate-900 min-h-[260px] flex flex-col justify-end">
        {/* Cover image with gradient overlay */}
        <img
          src={trip.coverImage}
          alt={trip.destination}
          className="absolute inset-0 w-full h-full object-cover opacity-60 transition-transform duration-700 hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-transparent" />

        {/* Hero Content */}
        <div className="relative z-10 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-end justify-between gap-5 text-white">
          <div className="space-y-2 max-w-2xl">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-teal-500/90 text-white backdrop-blur-md shadow-sm">
                <MapPin className="w-3.5 h-3.5" />
                {trip.country || trip.destination}
              </span>

              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white backdrop-blur-md border border-white/10">
                <Compass className="w-3.5 h-3.5 text-teal-300" />
                {trip.travelStyle} Trip
              </span>

              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-white backdrop-blur-md border border-white/10">
                <Clock className="w-3.5 h-3.5 text-amber-300" />
                {countdown.label}
              </span>
            </div>

            <h1 className="text-2xl sm:text-4xl font-extrabold font-heading text-white tracking-tight drop-shadow-sm">
              {trip.title}
            </h1>

            <div className="flex items-center space-x-2 text-xs sm:text-sm text-slate-300">
              <Calendar className="w-4 h-4 text-teal-400 shrink-0" />
              <span>
                {new Date(trip.startDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                {' — '}
                {new Date(trip.endDate).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
                {' '}({durationDays} {durationDays === 1 ? 'day' : 'days'})
              </span>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center space-x-2 shrink-0">
            <button
              onClick={handleShare}
              className="p-2.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/15 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shadow-sm"
              title="Share Trip Link"
            >
              <Share2 className="w-4 h-4" />
              <span className="hidden sm:inline">{isCopiedShare ? 'Link Copied!' : 'Share'}</span>
            </button>

            <button
              onClick={() => {
                if (confirm(`Are you sure you want to delete "${trip.title}"?`)) {
                  onDeleteTrip(trip.id);
                }
              }}
              className="p-2.5 rounded-xl bg-rose-600/70 hover:bg-rose-600 backdrop-blur-md text-white transition-colors"
              title="Delete Trip"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Navigation Tabs Bar */}
      <div className="flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none border-b border-slate-200">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-shrink-0 flex items-center space-x-2 px-4 py-3 border-b-2 font-bold text-xs sm:text-sm transition-all ${
                isActive
                  ? 'border-teal-600 text-teal-700 bg-teal-50/50 rounded-t-xl'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? 'text-teal-600' : 'text-slate-400'}`} />
              <span>{tab.label}</span>
              {tab.badge && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  isActive ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div className="pt-2">
        {activeTab === 'itinerary' && (
          <ItineraryTab trip={trip} onUpdateTrip={onUpdateTrip} />
        )}
        {activeTab === 'budget' && (
          <BudgetTab trip={trip} onUpdateTrip={onUpdateTrip} />
        )}
        {activeTab === 'packing' && (
          <PackingTab trip={trip} onUpdateTrip={onUpdateTrip} />
        )}
        {activeTab === 'guide' && (
          <DestinationGuideTab trip={trip} />
        )}
        {activeTab === 'documents' && (
          <DocumentsTab trip={trip} onUpdateTrip={onUpdateTrip} />
        )}
      </div>
    </div>
  );
};
