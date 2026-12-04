import express from 'express';

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const FETCH_TIMEOUT_MS = 3000;
const ECB_RATES_URL = 'https://api.frankfurter.dev/v1/latest?base=GBP';

/**
 * Curated indicative fallback rates (`foreignPerGbp` = units of foreign currency per £1 GBP)
 * used when offline, in tests, or for currencies not published by the ECB.
 */
const FALLBACK_CURRENCIES = [
  { code: 'EUR', name: 'Euro', symbol: '€', foreignPerGbp: 1.18 },
  { code: 'USD', name: 'US Dollar', symbol: '$', foreignPerGbp: 1.27 },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', foreignPerGbp: 1.12 },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', foreignPerGbp: 1.95 },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', foreignPerGbp: 1.75 },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', foreignPerGbp: 193.0 },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', foreignPerGbp: 13.9 },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', foreignPerGbp: 13.6 },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr', foreignPerGbp: 8.8 },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł', foreignPerGbp: 5.05 },
  { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč', foreignPerGbp: 29.8 },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', foreignPerGbp: 2.13 },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', foreignPerGbp: 23.0 },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', foreignPerGbp: 4.66 },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', foreignPerGbp: 43.5 },
  { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$', foreignPerGbp: 25.0 },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', foreignPerGbp: 44.0 },
  { code: 'ISK', name: 'Icelandic Króna', symbol: 'kr', foreignPerGbp: 175.0 },
];

function roundRate(num, decimals = 6) {
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

function buildRatesPayload(liveRatesMap = null, liveDate = null) {
  const rates = {};
  const currencies = [];

  for (const entry of FALLBACK_CURRENCIES) {
    const liveForeignPerGbp =
      liveRatesMap &&
      typeof liveRatesMap[entry.code] === 'number' &&
      Number.isFinite(liveRatesMap[entry.code]) &&
      liveRatesMap[entry.code] > 0
        ? liveRatesMap[entry.code]
        : null;

    const foreignPerGbp = liveForeignPerGbp ?? entry.foreignPerGbp;
    const gbpPerUnit = roundRate(1 / foreignPerGbp, 6);

    currencies.push({
      code: entry.code,
      name: entry.name,
      symbol: entry.symbol,
      isLive: Boolean(liveForeignPerGbp),
    });

    rates[entry.code] = {
      code: entry.code,
      name: entry.name,
      symbol: entry.symbol,
      foreignPerGbp: roundRate(foreignPerGbp, 4),
      gbpPerUnit,
      isLive: Boolean(liveForeignPerGbp),
    };
  }

  return {
    base: 'GBP',
    source: liveRatesMap ? 'ecb' : 'indicative',
    date: liveDate || null,
    currencies,
    rates,
  };
}

let cachedPayload = null;
let cachedAtMs = 0;
let inFlightPromise = null;

async function fetchLatestFxRates({ allowNetwork = process.env.NODE_ENV !== 'test' } = {}) {
  const now = Date.now();
  if (cachedPayload && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedPayload;
  }

  if (!allowNetwork || typeof fetch !== 'function') {
    return buildRatesPayload(null, null);
  }

  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const response = await fetch(ECB_RATES_URL, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`FX upstream responded with ${response.status}`);
      }
      const json = await response.json();
      if (!json || typeof json.rates !== 'object' || Array.isArray(json.rates)) {
        throw new Error('Unexpected FX rates response shape');
      }
      const payload = buildRatesPayload(json.rates, typeof json.date === 'string' ? json.date : null);
      cachedPayload = payload;
      cachedAtMs = Date.now();
      return payload;
    } catch {
      // Fall back smoothly to last cached live rates or curated indicative rates.
      return cachedPayload || buildRatesPayload(null, null);
    } finally {
      clearTimeout(timer);
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

/**
 * Creates the authenticated `/api/fx` router serving cached ECB reference rates
 * (with automatic offline fallback to curated indicative rates).
 */
export function createFxRouter({ allowNetwork } = {}) {
  const router = express.Router();

  router.get('/rates', async (_req, res) => {
    const payload = await fetchLatestFxRates(
      allowNetwork !== undefined ? { allowNetwork } : undefined
    );
    res.json(payload);
  });

  return router;
}
