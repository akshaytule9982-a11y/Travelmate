import React from 'react';
import {
  Plus,
  DollarSign,
  Clock,
  ChevronDown,
  RotateCcw,
} from 'lucide-react';
import { OFFICIAL_MARK_URL } from './TravelMateLogo';
import { Trip } from '../types/travel';

interface HeaderProps {
  trips: Trip[];
  activeTrip: Trip | undefined;
  onSelectTrip: (tripId: string) => void;
  onOpenCreateTrip: () => void;
  onOpenCurrency: () => void;
  onOpenWorldClock: () => void;
  onResetDefaults: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  trips,
  activeTrip,
  onSelectTrip,
  onOpenCreateTrip,
  onOpenCurrency,
  onOpenWorldClock,
  onResetDefaults
}) => {
  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 py-3 transition-all">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Brand Logo & Trip Selector */}
        <div className="flex items-center space-x-3 w-full sm:w-auto justify-between sm:justify-start">
          <div className="flex items-center space-x-2.5">
            <img
              src={OFFICIAL_MARK_URL}
              alt="TravelMate"
              className="w-10 h-10 object-contain drop-shadow-[0_2px_8px_rgba(0,114,255,0.22)] shrink-0"
            />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xl font-extrabold tracking-tight font-heading text-[#0A192F]">
                  Travel<span className="text-[#007BFF]">Mate</span>
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-teal-50 text-teal-700 px-1.5 py-0.5 rounded-full border border-teal-200/60">
                  PRO
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-medium">Smart Travel Companion</p>
            </div>
          </div>

          {/* Quick Trip Switcher */}
          {trips.length > 0 && (
            <div className="relative">
              <select
                value={activeTrip?.id || ''}
                onChange={(e) => onSelectTrip(e.target.value)}
                aria-label="Select active trip"
                className="appearance-none bg-slate-50 hover:bg-slate-100 border border-slate-200/90 text-slate-800 text-xs font-bold rounded-xl pl-3 pr-8 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer shadow-2xs max-w-[170px] sm:max-w-[210px] truncate"
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    📍 {t.destination}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
            </div>
          )}
        </div>

        {/* Global Toolbar buttons */}
        <div className="flex items-center space-x-2 w-full sm:w-auto justify-end overflow-x-auto pb-1 sm:pb-0">
          <button
            onClick={onOpenCurrency}
            className="px-3 py-2 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 hover:text-teal-700 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl transition-all flex items-center space-x-1.5 shrink-0"
            title="Open Currency Converter"
          >
            <DollarSign className="w-3.5 h-3.5 text-teal-600" />
            <span>Converter</span>
          </button>

          <button
            onClick={onOpenWorldClock}
            className="px-3 py-2 bg-slate-50 hover:bg-sky-50 hover:border-sky-200 hover:text-sky-700 border border-slate-200 text-slate-600 text-xs font-bold rounded-xl transition-all flex items-center space-x-1.5 shrink-0"
            title="Check Time Zones"
          >
            <Clock className="w-3.5 h-3.5 text-sky-600" />
            <span>World Clock</span>
          </button>

          <button
            onClick={() => {
              if (confirm('Restore curated sample dream trips?')) {
                onResetDefaults();
              }
            }}
            className="p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-400 hover:text-slate-700 rounded-xl transition-all shrink-0"
            title="Reset Sample Trips"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onOpenCreateTrip}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-md shadow-teal-600/20 transition-all flex items-center space-x-1.5 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>New Trip</span>
          </button>
        </div>
      </div>
    </header>
  );
};
