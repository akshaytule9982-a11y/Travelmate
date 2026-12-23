import React, { useState, useEffect } from 'react';
import { X, ArrowRightLeft, DollarSign, Search, Check } from 'lucide-react';
import { WORLD_CURRENCIES, convertCurrency, getCurrencyInfo, CurrencyInfo } from '../utils/currencies';

interface CurrencyModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFrom?: string;
  defaultTo?: string;
  initialAmount?: number;
}

export const CurrencyModal: React.FC<CurrencyModalProps> = ({
  isOpen,
  onClose,
  defaultFrom = 'INR',
  defaultTo = 'USD',
  initialAmount = 1000
}) => {
  const [amount, setAmount] = useState<number>(initialAmount);
  const [fromCurr, setFromCurr] = useState<string>(defaultFrom);
  const [toCurr, setToCurr] = useState<string>(defaultTo);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [liveRates, setLiveRates] = useState<Record<string, number> | undefined>();
  const [isLive, setIsLive] = useState<boolean>(false);

  // Fetch live exchange rates against INR
  useEffect(() => {
    if (!isOpen) return;
    const fetchRates = async () => {
      try {
        const res = await fetch('https://open.er-api.com/v6/latest/INR');
        if (!res.ok) return;
        const data = await res.json();
        if (data.result === 'success' && data.rates) {
          setLiveRates(data.rates);
          setIsLive(true);
        }
      } catch {
        // Fall back gracefully
      }
    };
    fetchRates();
  }, [isOpen]);

  if (!isOpen) return null;

  const result = convertCurrency(amount || 0, fromCurr, toCurr, liveRates);
  const unitRate = convertCurrency(1, fromCurr, toCurr, liveRates);
  const fromInfo = getCurrencyInfo(fromCurr);
  const toInfo = getCurrencyInfo(toCurr);

  const handleSwap = () => {
    setFromCurr(toCurr);
    setToCurr(fromCurr);
  };

  const popularCurrencies = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'JPY', 'SGD', 'THB', 'CAD', 'AUD'];

  const filteredCurrencies = WORLD_CURRENCIES.filter((c) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      c.code.toLowerCase().includes(q) ||
      c.name.toLowerCase().includes(q) ||
      c.country.toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="bg-white rounded-[2rem] max-w-lg w-full shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-[#1A1D29] via-[#0B0E1A] to-[#0072FF] p-4 sm:p-5 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-10 h-10 bg-white/10 rounded-2xl flex items-center justify-center text-lg">
              🇮🇳
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold">Global Currency Converter</h3>
                {isLive && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-400/20 text-emerald-300 text-[10px] font-semibold border border-emerald-400/30">
                    Live FX
                  </span>
                )}
              </div>
              <p className="text-xs text-white/70">Convert Indian Rupee (INR) to all world currencies</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
          {/* Amount to Convert */}
          <div>
            <label className="block text-xs font-semibold text-[#8B93A5] uppercase tracking-wider mb-1.5">
              Amount to Convert
            </label>
            <div className="relative">
              <span className="absolute left-4 top-3.5 text-xl font-bold text-[#0072FF]">
                {fromInfo.symbol}
              </span>
              <input
                type="number"
                min="0"
                step="any"
                value={amount === 0 ? '' : amount}
                onChange={(e) => setAmount(parseFloat(e.target.value) || 0)}
                className="w-full text-2xl font-extrabold pl-10 pr-4 py-3 bg-[#F8FAFF] border border-[#E6EAF2] rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#0072FF] focus:bg-white text-[#1A1D29]"
                placeholder="0.00"
                autoFocus
              />
            </div>

            {/* Quick amount presets */}
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[500, 1000, 5000, 10000, 24000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAmount(val)}
                  className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#F0F3F8] hover:bg-[#0072FF]/10 hover:text-[#0072FF] text-[#1A1D29] transition-colors cursor-pointer"
                >
                  {fromInfo.symbol}{val.toLocaleString('en-IN')}
                </button>
              ))}
            </div>
          </div>

          {/* From / Swap / To Selectors */}
          <div className="grid grid-cols-[1fr,auto,1fr] gap-2 items-center">
            {/* From Selector */}
            <div>
              <label className="block text-xs font-semibold text-[#8B93A5] mb-1">
                From (Base)
              </label>
              <select
                value={fromCurr}
                onChange={(e) => setFromCurr(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl font-bold text-[#1A1D29] focus:outline-none focus:ring-2 focus:ring-[#0072FF] text-xs sm:text-sm cursor-pointer"
              >
                {WORLD_CURRENCIES.map((c) => (
                  <option key={`from-${c.code}`} value={c.code}>
                    {c.flag} {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>

            {/* Swap Button */}
            <div className="pt-5">
              <button
                type="button"
                onClick={handleSwap}
                title="Swap currencies"
                className="p-2.5 rounded-full border border-[#E6EAF2] bg-white hover:bg-[#F8FAFF] hover:border-[#0072FF] hover:text-[#0072FF] text-[#1A1D29] transition-all shadow-xs cursor-pointer"
              >
                <ArrowRightLeft className="w-4 h-4" />
              </button>
            </div>

            {/* To Selector */}
            <div>
              <label className="block text-xs font-semibold text-[#8B93A5] mb-1">
                To (Target)
              </label>
              <select
                value={toCurr}
                onChange={(e) => setToCurr(e.target.value)}
                className="w-full px-3 py-2.5 bg-[#F8FAFF] border border-[#E6EAF2] rounded-xl font-bold text-[#1A1D29] focus:outline-none focus:ring-2 focus:ring-[#0072FF] text-xs sm:text-sm cursor-pointer"
              >
                {WORLD_CURRENCIES.map((c) => (
                  <option key={`to-${c.code}`} value={c.code}>
                    {c.flag} {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Target Currency Chips */}
          <div>
            <div className="text-[11px] font-semibold text-[#8B93A5] mb-1.5 uppercase tracking-wide">
              Popular World Currencies
            </div>
            <div className="flex flex-wrap gap-1.5">
              {popularCurrencies.map((code) => {
                const info = getCurrencyInfo(code);
                const isSelected = toCurr === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setToCurr(code)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#1A1D29] text-white shadow-xs'
                        : 'bg-[#F8FAFF] border border-[#E6EAF2] text-[#4A5568] hover:bg-white'
                    }`}
                  >
                    <span>{info.flag}</span>
                    <span>{info.code}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversion Output Hero Banner */}
          <div className="p-4 sm:p-5 bg-gradient-to-br from-[#0B0E1A] to-[#1E2738] rounded-2xl text-white shadow-md space-y-1 text-center relative overflow-hidden">
            <div className="absolute top-0 right-0 w-24 h-24 bg-[#00C6FF]/10 rounded-full blur-xl pointer-events-none" />
            <span className="text-xs font-medium text-[#00C6FF]">
              Converted Value ({toInfo.country})
            </span>
            <div className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {toInfo.symbol}
              {toCurr === 'JPY' || toCurr === 'KRW' || toCurr === 'VND' || toCurr === 'IDR'
                ? Math.round(result).toLocaleString('en-IN')
                : result.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              <span className="text-base font-semibold text-white/70 ml-2">{toCurr}</span>
            </div>
            <div className="text-xs text-white/60 pt-1">
              Exchange Rate: 1 {fromCurr} ≈ {unitRate.toFixed(4)} {toCurr}
              {fromCurr !== 'INR' && toCurr === 'INR' && (
                <span className="block text-[11px] text-[#00C6FF] mt-0.5">
                  (1 {fromCurr} = ₹{unitRate.toFixed(2)} Indian Rupee)
                </span>
              )}
            </div>
          </div>

          {/* Quick Cheat Sheet */}
          <div>
            <div className="text-[11px] font-semibold text-[#8B93A5] uppercase tracking-wide mb-1.5">
              Quick Reference Cheat Sheet
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[100, 1000, 5000].map((val) => {
                const conv = convertCurrency(val, fromCurr, toCurr, liveRates);
                return (
                  <div key={val} className="p-2.5 bg-[#F8FAFF] rounded-xl border border-[#E6EAF2] text-xs">
                    <div className="text-[#8B93A5] font-medium">
                      {fromInfo.symbol}{val.toLocaleString('en-IN')}
                    </div>
                    <div className="text-[#1A1D29] font-bold mt-0.5 truncate">
                      {toInfo.symbol}{conv.toFixed(toCurr === 'JPY' ? 0 : 2)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="bg-[#F8FAFF] px-6 py-3.5 border-t border-[#E6EAF2] flex justify-between items-center">
          <div className="text-xs text-[#8B93A5]">
            Base: <span className="font-bold text-[#1A1D29]">🇮🇳 Indian Rupee (INR)</span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-[#1A1D29] hover:bg-black text-white text-xs font-bold rounded-full transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
