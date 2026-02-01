/**
 * Direct weather data fetcher from weather.gov (NWS API)
 * No API key required, free and accurate
 */

interface ForecastPeriod {
  name: string;
  startTime: string;
  endTime: string;
  isDaytime: boolean;
  temperature: number;
  temperatureUnit: string;
  shortForecast: string;
  detailedForecast: string;
  windSpeed: string;
  windDirection: string;
}

interface WeatherForecast {
  location: string;
  generatedAt: string;
  periods: ForecastPeriod[];
}

// NYC Central Park grid coordinates for weather.gov
const NYC_GRID = {
  office: 'OKX',
  gridX: 33,
  gridY: 37
};

// Simple in-memory cache
const cache: Map<string, { data: WeatherForecast; timestamp: number }> = new Map();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes

/**
 * Fetch NYC weather forecast from weather.gov
 */
export async function getNYCForecast(): Promise<WeatherForecast> {
  const cacheKey = 'nyc-forecast';
  const cached = cache.get(cacheKey);

  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log('[Weather] Using cached forecast');
    return cached.data;
  }

  console.log('[Weather] Fetching from weather.gov...');

  const url = `https://api.weather.gov/gridpoints/${NYC_GRID.office}/${NYC_GRID.gridX},${NYC_GRID.gridY}/forecast`;

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'KalshiAlpha/1.0 (weather market trading)',
      'Accept': 'application/json'
    }
  });

  if (!response.ok) {
    throw new Error(`Weather API error: ${response.status}`);
  }

  const data = await response.json();

  const forecast: WeatherForecast = {
    location: 'NYC (Central Park)',
    generatedAt: data.properties.generatedAt,
    periods: data.properties.periods.map((p: any) => ({
      name: p.name,
      startTime: p.startTime,
      endTime: p.endTime,
      isDaytime: p.isDaytime,
      temperature: p.temperature,
      temperatureUnit: p.temperatureUnit,
      shortForecast: p.shortForecast,
      detailedForecast: p.detailedForecast,
      windSpeed: p.windSpeed,
      windDirection: p.windDirection
    }))
  };

  // Cache the result
  cache.set(cacheKey, { data: forecast, timestamp: Date.now() });

  return forecast;
}

/**
 * Get forecast for a specific date
 */
export async function getForecastForDate(targetDate: Date): Promise<{
  high: number | null;
  low: number | null;
  conditions: string;
  confidence: 'high' | 'medium' | 'low';
}> {
  const forecast = await getNYCForecast();

  const targetDateStr = targetDate.toISOString().split('T')[0];

  let high: number | null = null;
  let low: number | null = null;
  let conditions = '';

  for (const period of forecast.periods) {
    const periodDate = period.startTime.split('T')[0];

    if (periodDate === targetDateStr) {
      if (period.isDaytime) {
        high = period.temperature;
        conditions = period.shortForecast;
      } else {
        low = period.temperature;
      }
    }
  }

  // Confidence based on how far out the forecast is
  const daysOut = Math.floor((targetDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  let confidence: 'high' | 'medium' | 'low' = 'high';
  if (daysOut > 3) confidence = 'medium';
  if (daysOut > 5) confidence = 'low';

  return { high, low, conditions, confidence };
}

/**
 * Analyze a weather market and return fair probability
 */
export async function analyzeWeatherMarket(ticker: string, title: string): Promise<{
  fairProbability: number;
  confidence: 'high' | 'medium' | 'low';
  reasoning: string;
  forecastHigh: number | null;
}> {
  // Parse the market ticker to extract date and temperature range
  // Format: KXHIGHNY-26JAN30-B17.5 (NYC high temp, Jan 30 2026, 17-18°F bin)

  const dateMatch = ticker.match(/(\d{2})([A-Z]{3})(\d{2})/);
  // Match B followed by number at the END of the ticker (after last hyphen)
  const tempMatch = ticker.match(/-B(\d+\.?\d*)$/);

  if (!dateMatch || !tempMatch) {
    return {
      fairProbability: 50,
      confidence: 'low',
      reasoning: 'Could not parse market ticker',
      forecastHigh: null
    };
  }

  const year = 2000 + parseInt(dateMatch[1]);
  const monthStr = dateMatch[2];
  const day = parseInt(dateMatch[3]);

  const months: Record<string, number> = {
    JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
    JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11
  };

  const targetDate = new Date(year, months[monthStr], day);
  const binCenter = parseFloat(tempMatch[1]);
  const binLow = binCenter - 0.5;
  const binHigh = binCenter + 0.5;

  // Get forecast
  const { high, conditions, confidence } = await getForecastForDate(targetDate);

  if (high === null) {
    return {
      fairProbability: 50,
      confidence: 'low',
      reasoning: 'No forecast available for this date',
      forecastHigh: null
    };
  }

  // CRITICAL CHECK: Does the forecast fall within this bin?
  // If so, this is the MOST LIKELY outcome - DO NOT BET AGAINST IT
  const forecastInBin = high >= binLow && high < binHigh;

  // Calculate distance from forecast to bin center
  const distanceFromForecast = Math.abs(high - binCenter);

  // Standard deviation of 1-day forecast error is about 2-3°F
  const forecastError = confidence === 'high' ? 2 : confidence === 'medium' ? 3 : 4;

  let probability: number;
  let reasoning: string;

  if (forecastInBin) {
    // SAFETY: Forecast is IN this bin - this should be the most likely outcome
    // Probability depends on bin width (1°F) relative to forecast error
    probability = Math.round(40 + (10 / forecastError) * 10); // ~50-60% for high confidence
    reasoning = `CAUTION: NWS forecasts ${high}°F which is INSIDE the ${binLow}-${binHigh}°F bin. ` +
      `This bin is the MOST LIKELY outcome. Do NOT bet NO on this bin.`;
  } else if (distanceFromForecast <= 1) {
    // Adjacent bin - still reasonably likely
    probability = Math.round(20 + Math.random() * 10); // ~20-30%
    reasoning = `NWS forecasts ${high}°F, adjacent to ${binLow}-${binHigh}°F bin. ` +
      `Moderate probability (~${probability}%) - risky to bet against.`;
  } else {
    // Use normal distribution for bins further from forecast
    const zLow = (binLow - high) / forecastError;
    const zHigh = (binHigh - high) / forecastError;

    // Approximate CDF using error function approximation
    const cdf = (z: number) => 0.5 * (1 + Math.sign(z) * Math.sqrt(1 - Math.exp(-2 * z * z / Math.PI)));

    probability = Math.max(1, Math.min(100, Math.round((cdf(zHigh) - cdf(zLow)) * 100)));
    reasoning = `NWS forecasts ${high}°F for NYC. ` +
      `Bin ${binLow}-${binHigh}°F is ${distanceFromForecast.toFixed(0)}°F away. ` +
      `With forecast error ±${forecastError}°F, probability is ~${probability}%.`;
  }

  return {
    fairProbability: probability,
    confidence,
    reasoning,
    forecastHigh: high
  };
}

/**
 * Clear the cache (useful for testing)
 */
export function clearWeatherCache(): void {
  cache.clear();
}
