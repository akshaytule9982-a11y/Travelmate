export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  flag: string;
  country: string;
  rateToUSD: number; // 1 USD = X Currency
  rateToINR: number; // 1 INR = X Currency
}

// Comprehensive database of world currencies across all regions
export const WORLD_CURRENCIES: CurrencyInfo[] = [
  // Base Currency: Indian Rupee
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', flag: '🇮🇳', country: 'India', rateToUSD: 84.15, rateToINR: 1.0 },

  // Major Global Currencies
  { code: 'USD', name: 'US Dollar', symbol: '$', flag: '🇺🇸', country: 'United States', rateToUSD: 1.0, rateToINR: 0.01188 },
  { code: 'EUR', name: 'Euro', symbol: '€', flag: '🇪🇺', country: 'European Union', rateToUSD: 0.925, rateToINR: 0.01099 },
  { code: 'GBP', name: 'British Pound', symbol: '£', flag: '🇬🇧', country: 'United Kingdom', rateToUSD: 0.772, rateToINR: 0.00917 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', flag: '🇯🇵', country: 'Japan', rateToUSD: 153.2, rateToINR: 1.82 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', flag: '🇨🇦', country: 'Canada', rateToUSD: 1.385, rateToINR: 0.01646 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', flag: '🇦🇺', country: 'Australia', rateToUSD: 1.515, rateToINR: 0.0180 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', flag: '🇨🇭', country: 'Switzerland', rateToUSD: 0.865, rateToINR: 0.01028 },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', flag: '🇨🇳', country: 'China', rateToUSD: 7.12, rateToINR: 0.0846 },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', flag: '🇸🇬', country: 'Singapore', rateToUSD: 1.32, rateToINR: 0.01569 },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', flag: '🇭🇰', country: 'Hong Kong', rateToUSD: 7.77, rateToINR: 0.0923 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', flag: '🇳🇿', country: 'New Zealand', rateToUSD: 1.67, rateToINR: 0.0198 },

  // Middle East & Gulf Currencies
  { code: 'AED', name: 'UAE Dirham', symbol: 'د.إ', flag: '🇦🇪', country: 'United Arab Emirates', rateToUSD: 3.672, rateToINR: 0.04364 },
  { code: 'SAR', name: 'Saudi Riyal', symbol: '﷼', flag: '🇸🇦', country: 'Saudi Arabia', rateToUSD: 3.75, rateToINR: 0.04456 },
  { code: 'QAR', name: 'Qatari Riyal', symbol: '﷼', flag: '🇶🇦', country: 'Qatar', rateToUSD: 3.64, rateToINR: 0.04325 },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD', flag: '🇰🇼', country: 'Kuwait', rateToUSD: 0.307, rateToINR: 0.00365 },
  { code: 'OMR', name: 'Omani Rial', symbol: '﷼', flag: '🇴🇲', country: 'Oman', rateToUSD: 0.385, rateToINR: 0.00457 },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: 'BD', flag: '🇧🇭', country: 'Bahrain', rateToUSD: 0.377, rateToINR: 0.00448 },
  { code: 'ILS', name: 'Israeli Shekel', symbol: '₪', flag: '🇮🇱', country: 'Israel', rateToUSD: 3.73, rateToINR: 0.0443 },
  { code: 'JOD', name: 'Jordanian Dinar', symbol: 'JD', flag: '🇯🇴', country: 'Jordan', rateToUSD: 0.709, rateToINR: 0.00842 },

  // Southeast & South Asia
  { code: 'THB', name: 'Thai Baht', symbol: '฿', flag: '🇹🇭', country: 'Thailand', rateToUSD: 33.75, rateToINR: 0.401 },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', flag: '🇲🇾', country: 'Malaysia', rateToUSD: 4.36, rateToINR: 0.0518 },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', flag: '🇮🇩', country: 'Indonesia', rateToUSD: 15650.0, rateToINR: 185.98 },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', flag: '🇻🇳', country: 'Vietnam', rateToUSD: 25350.0, rateToINR: 301.25 },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱', flag: '🇵🇭', country: 'Philippines', rateToUSD: 58.2, rateToINR: 0.691 },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', flag: '🇰🇷', country: 'South Korea', rateToUSD: 1380.0, rateToINR: 16.39 },
  { code: 'TWD', name: 'New Taiwan Dollar', symbol: 'NT$', flag: '🇹🇼', country: 'Taiwan', rateToUSD: 32.05, rateToINR: 0.381 },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: '₨', flag: '🇳🇵', country: 'Nepal', rateToUSD: 134.6, rateToINR: 1.60 },
  { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs', flag: '🇱🇰', country: 'Sri Lanka', rateToUSD: 293.5, rateToINR: 3.488 },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', flag: '🇧🇩', country: 'Bangladesh', rateToUSD: 119.8, rateToINR: 1.423 },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨', flag: '🇵🇰', country: 'Pakistan', rateToUSD: 277.5, rateToINR: 3.298 },
  { code: 'MVR', name: 'Maldivian Rufiyaa', symbol: 'Rf', flag: '🇲🇻', country: 'Maldives', rateToUSD: 15.42, rateToINR: 0.183 },
  { code: 'BTN', name: 'Bhutanese Ngultrum', symbol: 'Nu', flag: '🇧🇹', country: 'Bhutan', rateToUSD: 84.15, rateToINR: 1.0 },

  // Europe & Nordic
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', flag: '🇸🇪', country: 'Sweden', rateToUSD: 10.65, rateToINR: 0.1265 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', flag: '🇳🇴', country: 'Norway', rateToUSD: 10.95, rateToINR: 0.1301 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr', flag: '🇩🇰', country: 'Denmark', rateToUSD: 6.90, rateToINR: 0.0820 },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł', flag: '🇵🇱', country: 'Poland', rateToUSD: 4.02, rateToINR: 0.0478 },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč', flag: '🇨🇿', country: 'Czech Republic', rateToUSD: 23.45, rateToINR: 0.2787 },
  { code: 'HUF', name: 'Hungarian Forint', symbol: 'Ft', flag: '🇭🇺', country: 'Hungary', rateToUSD: 375.0, rateToINR: 4.456 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', flag: '🇹🇷', country: 'Turkey', rateToUSD: 34.3, rateToINR: 0.4076 },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽', flag: '🇷🇺', country: 'Russia', rateToUSD: 97.2, rateToINR: 1.155 },
  { code: 'RON', name: 'Romanian Leu', symbol: 'lei', flag: '🇷🇴', country: 'Romania', rateToUSD: 4.60, rateToINR: 0.0546 },
  { code: 'BGN', name: 'Bulgarian Lev', symbol: 'лв', flag: '🇧🇬', country: 'Bulgaria', rateToUSD: 1.81, rateToINR: 0.0215 },
  { code: 'ISK', name: 'Icelandic Krona', symbol: 'kr', flag: '🇮🇸', country: 'Iceland', rateToUSD: 137.5, rateToINR: 1.634 },
  { code: 'GEL', name: 'Georgian Lari', symbol: '₾', flag: '🇬🇪', country: 'Georgia', rateToUSD: 2.73, rateToINR: 0.0324 },

  // Americas
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', flag: '🇧🇷', country: 'Brazil', rateToUSD: 5.75, rateToINR: 0.0683 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'Mex$', flag: '🇲🇽', country: 'Mexico', rateToUSD: 19.95, rateToINR: 0.237 },
  { code: 'ARS', name: 'Argentine Peso', symbol: '$', flag: '🇦🇷', country: 'Argentina', rateToUSD: 990.0, rateToINR: 11.76 },
  { code: 'CLP', name: 'Chilean Peso', symbol: '$', flag: '🇨🇱', country: 'Chile', rateToUSD: 955.0, rateToINR: 11.35 },
  { code: 'COP', name: 'Colombian Peso', symbol: '$', flag: '🇨🇴', country: 'Colombia', rateToUSD: 4380.0, rateToINR: 52.05 },
  { code: 'PEN', name: 'Peruvian Sol', symbol: 'S/', flag: '🇵🇪', country: 'Peru', rateToUSD: 3.77, rateToINR: 0.0448 },

  // Africa
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', flag: '🇿🇦', country: 'South Africa', rateToUSD: 17.65, rateToINR: 0.2097 },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', flag: '🇪🇬', country: 'Egypt', rateToUSD: 48.9, rateToINR: 0.581 },
  { code: 'MAD', name: 'Moroccan Dirham', symbol: 'DH', flag: '🇲🇦', country: 'Morocco', rateToUSD: 9.92, rateToINR: 0.1179 },
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', flag: '🇰🇪', country: 'Kenya', rateToUSD: 129.0, rateToINR: 1.533 },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', flag: '🇳🇬', country: 'Nigeria', rateToUSD: 1640.0, rateToINR: 19.49 },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵', flag: '🇬🇭', country: 'Ghana', rateToUSD: 16.1, rateToINR: 0.1913 },
  { code: 'MUR', name: 'Mauritian Rupee', symbol: '₨', flag: '🇲🇺', country: 'Mauritius', rateToUSD: 46.5, rateToINR: 0.5526 },

  // Oceania
  { code: 'FJD', name: 'Fijian Dollar', symbol: 'FJ$', flag: '🇫🇯', country: 'Fiji', rateToUSD: 2.26, rateToINR: 0.0268 }
];

export const SUPPORTED_CURRENCIES = WORLD_CURRENCIES;

export function getCurrencyInfo(code: string): CurrencyInfo {
  const match = WORLD_CURRENCIES.find(c => c.code.toUpperCase() === code.toUpperCase());
  if (match) return match;

  // Sane generic fallback for any other world ISO currency code
  return {
    code: code.toUpperCase(),
    name: `${code.toUpperCase()} Currency`,
    symbol: code.toUpperCase(),
    flag: '🌐',
    country: 'International',
    rateToUSD: 1.0,
    rateToINR: 0.01188
  };
}

export function convertCurrency(
  amount: number,
  from: string = 'INR',
  to: string = 'USD',
  liveRatesMap?: Record<string, number>
): number {
  if (from === to) return amount;

  // If liveRates against INR are supplied (1 INR = X units of currency)
  if (liveRatesMap) {
    if (from === 'INR' && liveRatesMap[to] !== undefined) {
      return amount * liveRatesMap[to];
    }
    if (to === 'INR' && liveRatesMap[from] !== undefined) {
      return liveRatesMap[from] > 0 ? amount / liveRatesMap[from] : 0;
    }
    if (liveRatesMap[from] && liveRatesMap[to]) {
      // from -> INR -> to
      const amountInINR = amount / liveRatesMap[from];
      return amountInINR * liveRatesMap[to];
    }
  }

  // Fallback to static reference rates
  const fromInfo = getCurrencyInfo(from);
  const toInfo = getCurrencyInfo(to);
  const amountInUSD = amount / fromInfo.rateToUSD;
  return amountInUSD * toInfo.rateToUSD;
}

export function formatCurrency(amount: number, currencyCode: string = 'INR'): string {
  const info = getCurrencyInfo(currencyCode);
  const symbol = info.symbol || currencyCode + ' ';

  if (currencyCode === 'JPY' || currencyCode === 'KRW' || currencyCode === 'VND' || currencyCode === 'IDR') {
    return `${symbol}${Math.round(amount).toLocaleString('en-IN')}`;
  }

  if (currencyCode === 'INR') {
    return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }

  return `${symbol}${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
