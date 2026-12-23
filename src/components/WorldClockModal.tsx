import React, { useState, useEffect } from 'react';
import { X, Clock, Globe } from 'lucide-react';

interface WorldClockModalProps {
  isOpen: boolean;
  onClose: () => void;
  destinationName: string;
}

const POPULAR_ZONES = [
  { city: 'Tokyo', zone: 'Asia/Tokyo', flag: '🇯🇵' },
  { city: 'London', zone: 'Europe/London', flag: '🇬🇧' },
  { city: 'Paris / Rome', zone: 'Europe/Paris', flag: '🇪🇺' },
  { city: 'New York', zone: 'America/New_York', flag: '🇺🇸' },
  { city: 'San Francisco', zone: 'America/Los_Angeles', flag: '🇺🇸' },
  { city: 'Dubai', zone: 'Asia/Dubai', flag: '🇦🇪' },
  { city: 'Sydney', zone: 'Australia/Sydney', flag: '🇦🇺' },
  { city: 'Bangkok', zone: 'Asia/Bangkok', flag: '🇹🇭' },
  { city: 'Zurich', zone: 'Europe/Zurich', flag: '🇨🇭' }
];

export const WorldClockModal: React.FC<WorldClockModalProps> = ({
  isOpen,
  onClose,
  destinationName
}) => {
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  if (!isOpen) return null;

  const localTimeStr = currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const localDateStr = currentTime.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-100 overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-sky-600 to-indigo-600 p-5 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className="p-2 bg-white/10 rounded-xl">
              <Globe className="w-5 h-5 text-sky-100" />
            </div>
            <div>
              <h3 className="text-lg font-bold">World Travel Clock</h3>
              <p className="text-xs text-sky-100">Live time zones & trip destination sync</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/20 text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Local time banner */}
        <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-sky-400" /> Your Current Local Time
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{localDateStr}</div>
          </div>
          <div className="text-3xl font-mono font-bold tracking-tight text-sky-300">
            {localTimeStr}
          </div>
        </div>

        {/* Global Hubs */}
        <div className="p-6 max-h-80 overflow-y-auto space-y-2.5">
          <div className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
            Destinations & Global Hubs
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {POPULAR_ZONES.map((item) => {
              let cityTimeStr = '';
              let cityDateStr = '';
              let isDaytime = true;

              try {
                cityTimeStr = currentTime.toLocaleTimeString([], {
                  timeZone: item.zone,
                  hour: '2-digit',
                  minute: '2-digit'
                });
                cityDateStr = currentTime.toLocaleDateString([], {
                  timeZone: item.zone,
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric'
                });
                
                // check hour to display day/night
                const hour = parseInt(
                  currentTime.toLocaleTimeString('en-US', { timeZone: item.zone, hour12: false, hour: 'numeric' }),
                  10
                );
                isDaytime = hour >= 6 && hour < 19;
              } catch (e) {
                cityTimeStr = 'N/A';
              }

              const isDestinationMatch = destinationName.toLowerCase().includes(item.city.toLowerCase().split(' ')[0]);

              return (
                <div
                  key={item.city}
                  className={`p-3 rounded-xl border transition-all flex items-center justify-between ${
                    isDestinationMatch
                      ? 'bg-sky-50 border-sky-300 shadow-xs ring-1 ring-sky-300'
                      : 'bg-slate-50/70 border-slate-200/80 hover:bg-slate-100/80'
                  }`}
                >
                  <div className="flex items-center space-x-2.5">
                    <span className="text-xl" role="img" aria-label={item.city}>{item.flag}</span>
                    <div>
                      <div className="font-semibold text-slate-800 text-sm flex items-center gap-1.5">
                        {item.city}
                        {isDestinationMatch && (
                          <span className="text-[10px] bg-sky-600 text-white px-1.5 py-0.2 rounded-full font-bold">
                            Current
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {cityDateStr} • {isDaytime ? '☀️ Day' : '🌙 Night'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-base text-slate-800">
                      {cityTimeStr}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-slate-50 px-6 py-3.5 border-t border-slate-100 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Tip: Plan outdoor activities during 09:00 - 18:00 local destination time.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-xl transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
