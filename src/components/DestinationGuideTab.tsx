import React, { useState } from 'react';
import { 
  PhoneCall, 
  Volume2, 
  ShieldAlert, 
  Lightbulb, 
  UtensilsCrossed, 
  Zap, 
  Clock, 
  Coins, 
  Check, 
  Copy, 
  Languages, 
  Search
} from 'lucide-react';
import { Trip, PhraseItem } from '../types/travel';

interface DestinationGuideTabProps {
  trip: Trip;
}

export const DestinationGuideTab: React.FC<DestinationGuideTabProps> = ({ trip }) => {
  const guide = trip.guide;
  const [copiedNumber, setCopiedNumber] = useState<string | null>(null);
  const [playingPhrase, setPlayingPhrase] = useState<string | null>(null);
  const [phraseSearch, setPhraseSearch] = useState<string>('');
  const [phraseCategory, setPhraseCategory] = useState<string>('all');

  const handleCopyNumber = (num: string) => {
    navigator.clipboard.writeText(num);
    setCopiedNumber(num);
    setTimeout(() => setCopiedNumber(null), 2000);
  };

  const handleSpeakPhrase = (item: PhraseItem) => {
    if (!('speechSynthesis' in window)) {
      console.warn("Text-to-speech is not supported in this browser.");
      return;
    }

    window.speechSynthesis.cancel(); // stop any ongoing speech
    const utterance = new SpeechSynthesisUtterance(item.phrase);
    utterance.lang = item.langCode || 'en-US';
    utterance.rate = 0.85; // slightly slower for language learners

    setPlayingPhrase(item.phrase);
    utterance.onend = () => setPlayingPhrase(null);
    utterance.onerror = () => setPlayingPhrase(null);

    window.speechSynthesis.speak(utterance);
  };

  const filteredPhrases = (guide.phrases || []).filter(p => {
    if (phraseCategory !== 'all' && p.category !== phraseCategory) return false;
    if (phraseSearch.trim()) {
      const q = phraseSearch.toLowerCase();
      return (
        p.phrase.toLowerCase().includes(q) ||
        p.translation.toLowerCase().includes(q) ||
        p.pronunciation.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const phraseCategories = Array.from(new Set((guide.phrases || []).map(p => p.category)));

  return (
    <div className="space-y-6">
      {/* Emergency & Survival Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Emergency Contacts Card */}
        <div className="bg-rose-50/60 border border-rose-200/80 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center space-x-2 text-rose-700 font-bold text-xs uppercase tracking-wider mb-3">
            <ShieldAlert className="w-4 h-4" />
            <span>Local Emergency Contacts — {trip.country || trip.destination}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {guide.emergencyContacts.map((contact, idx) => (
              <div
                key={idx}
                className="bg-white p-3 rounded-xl border border-rose-100 flex items-center justify-between shadow-2xs"
              >
                <div>
                  <div className="text-xs font-bold text-slate-900">{contact.label}</div>
                  <div className="text-[11px] text-slate-500">{contact.description}</div>
                </div>

                <div className="flex items-center space-x-1.5 ml-2">
                  <a
                    href={`tel:${contact.number}`}
                    title="Call"
                    className="p-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-mono font-bold transition-all shadow-xs flex items-center gap-1"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    <span>{contact.number}</span>
                  </a>
                  <button
                    onClick={() => handleCopyNumber(contact.number)}
                    title="Copy number"
                    className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg transition-colors"
                  >
                    {copiedNumber === contact.number ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Essential Local Facts Card */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs space-y-3">
          <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            Essential Local Quick Reference
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
              <div className="flex items-center gap-1.5 text-slate-500 text-xs mb-1">
                <Clock className="w-3.5 h-3.5 text-teal-600" />
                <span className="font-semibold">Time Zone</span>
              </div>
              <div className="text-sm font-bold text-slate-800">{guide.timezone}</div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
              <div className="flex items-center gap-1.5 text-slate-500 text-xs mb-1">
                <Zap className="w-3.5 h-3.5 text-amber-600" />
                <span className="font-semibold">Power & Voltage</span>
              </div>
              <div className="text-sm font-bold text-slate-800">{guide.voltage}</div>
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {guide.plugTypes?.join(', ')}
              </div>
            </div>

            <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 col-span-2">
              <div className="flex items-center gap-1.5 text-slate-500 text-xs mb-1">
                <Coins className="w-3.5 h-3.5 text-indigo-600" />
                <span className="font-semibold">Tipping & Gratuity Etiquette</span>
              </div>
              <div className="text-xs text-slate-700 leading-relaxed font-medium">
                {guide.tippingCulture}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Cultural Tips & Foods to Try */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Cultural & Travel Etiquette */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center space-x-2 text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
            <Lightbulb className="w-4 h-4 text-amber-500" />
            <span>Local Etiquette & Travel Advice</span>
          </div>
          <ul className="space-y-2.5">
            {guide.topTips.map((tipText, idx) => (
              <li key={idx} className="flex items-start space-x-2.5 text-xs text-slate-600 leading-relaxed">
                <span className="w-4 h-4 bg-teal-50 text-teal-700 font-bold rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[10px]">
                  {idx + 1}
                </span>
                <span>{tipText}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Must Try Local Delicacies */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center space-x-2 text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
            <UtensilsCrossed className="w-4 h-4 text-rose-500" />
            <span>Must-Try Local Food & Drink</span>
          </div>
          <div className="space-y-2.5">
            {guide.mustTryFoods.map((food, idx) => (
              <div key={idx} className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                <div className="font-bold text-xs text-slate-900">{food.name}</div>
                <div className="text-[11px] text-slate-600 mt-0.5 leading-normal">{food.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Phrasebook with Text-to-Speech audio */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <div className="flex items-center space-x-2 text-xs font-bold text-teal-700 uppercase tracking-wider">
              <Languages className="w-4 h-4" />
              <span>Survival Phrasebook & Audio Pronunciation</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Click the speaker icon to listen to native voice pronunciation.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2">
            <div className="relative w-full sm:w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Search phrase..."
                value={phraseSearch}
                onChange={(e) => setPhraseSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="flex gap-1.5 overflow-x-auto w-full sm:w-auto">
              <button
                onClick={() => setPhraseCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  phraseCategory === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                All
              </button>
              {phraseCategories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setPhraseCategory(cat)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-all ${
                    phraseCategory === cat
                      ? 'bg-teal-600 text-white'
                      : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filteredPhrases.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No phrases matching "{phraseSearch}".
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-5">
            {filteredPhrases.map((phrase, idx) => {
              const isPlaying = playingPhrase === phrase.phrase;

              return (
                <div
                  key={idx}
                  className="p-3.5 bg-slate-50/80 hover:bg-teal-50/40 rounded-xl border border-slate-200/70 transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 bg-teal-100/60 px-1.5 py-0.5 rounded">
                        {phrase.category}
                      </span>
                      <button
                        onClick={() => handleSpeakPhrase(phrase)}
                        title="Listen to pronunciation"
                        className={`p-1.5 rounded-lg transition-colors ${
                          isPlaying
                            ? 'bg-teal-600 text-white animate-pulse'
                            : 'text-slate-400 hover:text-teal-600 hover:bg-white'
                        }`}
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="font-extrabold text-sm text-slate-900">{phrase.phrase}</div>
                    <div className="text-xs text-slate-500 font-mono italic mt-0.5">
                      /{phrase.pronunciation}/
                    </div>
                  </div>

                  <div className="text-xs font-medium text-slate-700 border-t border-slate-200/60 pt-2 mt-2">
                    {phrase.translation}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
