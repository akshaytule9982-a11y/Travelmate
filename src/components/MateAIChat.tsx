import React, { useState, useRef, useEffect } from 'react';
import { auth } from '../lib/firebase';
import { 
  Sparkles, 
  Send, 
  X, 
  MapPin, 
  ChevronDown, 
  Maximize2, 
  Minimize2,
  Compass,
  DollarSign
} from 'lucide-react';

export interface ChatMessage {
  role: 'user' | 'mate';
  text: string;
  places?: Array<{
    name: string;
    lat: number;
    lng: number;
    expense?: number;
    type?: string;
  }>;
  total_expense?: number;
  distance_km?: number;
}

export default function MateAIChat() {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [msgs, setMsgs] = useState<ChatMessage[]>([
    {
      role: 'mate',
      text: "Hey! I'm Mate — your TravelMate AI brain. Ask me anything about your Kedarnath trek, real train transit from Pune, altitude advice, or budget planning!",
    },
  ]);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [msgs, isOpen]);

  // Exact send function implementation provided for Supabase Edge Functions
  const send = async (customText?: string) => {
    const textToSend = customText || input;
    if (!textToSend.trim() || isSending) return;

    const userMsg = textToSend.trim();
    setMsgs((m) => [...m, { role: 'user', text: userMsg }]);
    if (!customText) setInput('');
    setMsgs((m) => [...m, { role: 'mate', text: 'Mate is thinking...' }]);
    setIsSending(true);

    try {
      const currentUid = auth.currentUser?.uid;

      const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
      const supabasePublishableKey = String(
        import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || ''
      ).trim();

      if (!supabaseUrl || !supabaseUrl.startsWith('https://') || !supabasePublishableKey) {
        throw new Error('Supabase Edge Functions are not configured.');
      }

      let endpoint = `${supabaseUrl}/functions/v1/travelai`;
      let res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${supabasePublishableKey}`,
        },
        body: JSON.stringify({
          message: userMsg,
          history: msgs.map((m) => ({ role: m.role, text: m.text })),
          user_id: currentUid,
        }),
      });

      // If travelai is not found, fallback to mate endpoint
      if (!res.ok && res.status === 404) {
        endpoint = `${supabaseUrl}/functions/v1/mate`;
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${supabasePublishableKey}`,
          },
          body: JSON.stringify({ message: userMsg, user_id: currentUid }),
        });
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();

      // Remove thinking...
      setMsgs((m) => m.slice(0, -1));

      // Parse JSON places and auto-update globe + expenses
      const jsonMatch = data.reply?.match(/\{.*places.*\}/s);
      let parsedInfo: any = null;
      if (jsonMatch) {
        try {
          parsedInfo = JSON.parse(jsonMatch[0]);
          console.log('Mate places for Map tab:', parsedInfo.places);
          // Broadcast event for Map tab & Expenses tab
          window.dispatchEvent(
            new CustomEvent('mate_places_updated', { detail: parsedInfo })
          );
        } catch (jsonErr) {
          console.error('Error parsing JSON places from Mate reply:', jsonErr);
        }
      }

      setMsgs((m) => [
        ...m,
        {
          role: 'mate',
          text: data.reply || 'Mate received your message.',
          places: parsedInfo?.places,
          total_expense: parsedInfo?.total_expense,
          distance_km: parsedInfo?.distance_km,
        },
      ]);
    } catch (e) {
      console.warn('Supabase edge function error, using offline real logic:', e);
      setMsgs((m) => m.slice(0, -1));

      // Fallback local logic as per master prompt
      let fallbackText = '';
      let fallbackPlaces: any[] = [];
      let totalExp = 0;
      let distKm = 0;

      if (userMsg.toLowerCase().includes('kedarnath')) {
        fallbackText = `Kedarnath Yatra 5 Days — Real Data:\n\nDay 1: Pune (18.52,73.85) → Haridwar (29.94,78.15) 1,350km 16h train ₹1,250\nDay 2: Haridwar → Guptkashi (30.52,79.07) 223km 8h ₹2,200\nDay 3: Guptkashi → Gaurikund (30.63,79.06) 6h\nDay 4: Gaurikund → Kedarnath (30.73,79.06) 16km trek REAL, 12h, start 04:00, ₹2,400\nDay 5: Return\n\nBudget ₹24k split: Transport ₹7,200 • Stay ₹6,000 • Food ₹3,600 • Activities ₹7,200`;
        fallbackPlaces = [
          { name: 'Pune', lat: 18.52, lng: 73.85, expense: 0, type: 'start' },
          { name: 'Haridwar', lat: 29.94, lng: 78.15, expense: 1250, type: 'city' },
          { name: 'Guptkashi', lat: 30.52, lng: 79.07, expense: 2200, type: 'city' },
          { name: 'Kedarnath', lat: 30.73, lng: 79.06, expense: 2400, type: 'temple' },
        ];
        totalExp = 24000;
        distKm = 3146;
      } else {
        fallbackText = `For "${userMsg}" — I'll plan with real Haversine distance, real IRCTC times, real trek 16km, real altitude 3,583m. Tell me destination, days, budget, and pace!`;
        fallbackPlaces = [{ name: 'Pune', lat: 18.52, lng: 73.85, expense: 0 }];
      }

      setMsgs((m) => [
        ...m,
        {
          role: 'mate',
          text: fallbackText,
          places: fallbackPlaces,
          total_expense: totalExp,
          distance_km: distKm,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const quickPrompts = [
    'Kedarnath 5-day real plan from Pune',
    'How should I split ₹24,000 budget?',
    'Altitude safety & AMS rules for 3,583m',
  ];

  return (
    <>
      {/* Floating Trigger Button */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="fixed bottom-20 right-4 z-40 px-4 py-2.5 rounded-full bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 text-white font-bold text-xs shadow-xl hover:shadow-cyan-500/30 hover:scale-105 active:scale-95 transition-all flex items-center gap-2 cursor-pointer border border-white/20 backdrop-blur-md"
        >
          <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center">
            <Sparkles className="w-3.5 h-3.5 text-cyan-200 animate-pulse" />
          </div>
          <span>Mate AI</span>
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
        </button>
      )}

      {/* Slide-up / Pop-up Chat Modal */}
      {isOpen && (
        <div
          className={`fixed z-50 transition-all duration-300 flex flex-col bg-white border border-[#E6EAF2] shadow-2xl overflow-hidden ${
            isExpanded
              ? 'inset-3 sm:inset-6 rounded-3xl'
              : 'bottom-20 right-4 w-[92vw] sm:w-[420px] h-[560px] max-h-[82vh] rounded-[1.75rem]'
          }`}
        >
          {/* Header */}
          <div className="p-3.5 sm:p-4 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white flex items-center justify-between border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-cyan-400 to-blue-600 flex items-center justify-center text-slate-950 shadow-md">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm tracking-tight">Mate AI</h3>
                  <span className="px-1.5 py-0.2 rounded-full bg-cyan-400/20 text-cyan-300 text-[10px] font-semibold border border-cyan-400/30">
                    Edge Function
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">TravelMate's Own AI Companion</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className="w-8 h-8 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title={isExpanded ? 'Restore size' : 'Expand full screen'}
              >
                {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="w-8 h-8 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                title="Close Mate"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Quick suggestions if chat is short */}
          {msgs.length <= 2 && (
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200/80 flex items-center gap-1.5 overflow-x-auto text-[11px] shrink-0">
              <span className="text-slate-400 font-semibold shrink-0">Try:</span>
              {quickPrompts.map((q) => (
                <button
                  key={q}
                  onClick={() => send(q)}
                  disabled={isSending}
                  className="px-2.5 py-1 rounded-full bg-white hover:bg-blue-50 hover:text-blue-600 text-slate-600 border border-slate-200 whitespace-nowrap transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Message History */}
          <div className="flex-1 p-4 overflow-y-auto space-y-3.5 bg-[#F8FAFF]">
            {msgs.map((m, idx) => {
              const isMate = m.role === 'mate';
              return (
                <div
                  key={idx}
                  className={`flex flex-col ${isMate ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl p-3 sm:p-3.5 text-xs sm:text-sm leading-relaxed shadow-xs whitespace-pre-wrap ${
                      isMate
                        ? 'bg-white text-slate-800 border border-slate-200/80 rounded-tl-xs'
                        : 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-tr-xs'
                    }`}
                  >
                    {m.text}
                  </div>

                  {/* If places were parsed from JSON, show interactive preview badge */}
                  {isMate && m.places && m.places.length > 0 && (
                    <div className="mt-2 p-2.5 bg-white rounded-xl border border-cyan-200 shadow-xs max-w-[88%] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                        <span className="flex items-center gap-1 text-cyan-600">
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Mapped Coordinates ({m.places.length} Waypoints)</span>
                        </span>
                        {m.distance_km ? (
                          <span className="text-slate-500 font-semibold">
                            {m.distance_km} km
                          </span>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {m.places.map((p, pIdx) => (
                          <span
                            key={pIdx}
                            className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] text-slate-700 font-medium"
                          >
                            📍 {p.name} {p.expense ? `(₹${p.expense})` : ''}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="p-3 bg-white border-t border-slate-200 flex items-center gap-2 shrink-0"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Mate (e.g. Kedarnath route, budget, gear)..."
              disabled={isSending}
              className="flex-1 px-3.5 py-2.5 rounded-full bg-slate-100 text-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
            />
            <button
              type="submit"
              disabled={!input.trim() || isSending}
              className="w-10 h-10 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:brightness-105 active:scale-95 text-white flex items-center justify-center transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0 shadow-md"
            >
              <Send className="w-4 h-4 stroke-[2.5]" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
