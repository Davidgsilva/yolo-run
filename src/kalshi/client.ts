import { Configuration, MarketApi, PortfolioApi, GetMarketsStatusEnum } from 'kalshi-typescript';
import { config } from '../config';
import { MarketOpportunity } from './types';

// Initialize Kalshi SDK
const kalshiConfig = new Configuration({
  apiKey: config.kalshi.apiKeyId,
  privateKeyPem: config.kalshi.privateKeyPem,
  basePath: config.kalshi.basePath
});

export const marketApi = new MarketApi(kalshiConfig);
export const portfolioApi = new PortfolioApi(kalshiConfig);

/**
 * Fetch all open markets and convert to MarketOpportunity format
 */
export async function getOpenMarkets(limit: number = 200): Promise<MarketOpportunity[]> {
  const response = await marketApi.getMarkets(
    limit,                        // limit
    undefined,                    // cursor
    undefined,                    // eventTicker
    undefined,                    // seriesTicker
    undefined,                    // minCreatedTs
    undefined,                    // maxCreatedTs
    undefined,                    // minUpdatedTs
    undefined,                    // maxCloseTs
    undefined,                    // minCloseTs
    undefined,                    // minSettledTs
    undefined,                    // maxSettledTs
    GetMarketsStatusEnum.Open     // status
  );

  const markets = response.data.markets || [];
  const now = new Date();

  return markets.map(m => {
    const closeTime = new Date(m.close_time);
    const hoursUntilClose = (closeTime.getTime() - now.getTime()) / (1000 * 60 * 60);

    // Calculate spread as percentage
    const midPrice = (m.yes_bid + m.yes_ask) / 2;
    const spread = midPrice > 0 ? (m.yes_ask - m.yes_bid) / midPrice : 1;

    return {
      ticker: m.ticker,
      title: m.title,
      subtitle: m.subtitle,
      category: extractCategory(m.ticker),

      yesBid: m.yes_bid,
      yesAsk: m.yes_ask,
      noBid: m.no_bid,
      noAsk: m.no_ask,
      spread,

      volume: m.volume,
      volume24h: m.volume_24h,
      openInterest: m.open_interest,

      closeTime,
      hoursUntilClose,

      status: m.status,
      eventTicker: m.event_ticker
    };
  });
}

/**
 * Filter markets based on trading criteria
 */
export function filterTradableMarkets(markets: MarketOpportunity[]): MarketOpportunity[] {
  return markets.filter(m => {
    // Must have valid prices (excludes combo markets)
    if (m.yesBid <= 0 || m.yesAsk <= 0) return false;

    // Must have some liquidity
    if (m.volume < config.trading.minVolume) return false;

    // Spread must be reasonable (and not broken calculation)
    if (m.spread > config.trading.maxSpread || m.spread < 0 || !isFinite(m.spread)) return false;

    // Must close in the future but not too far out
    if (m.hoursUntilClose < 0.5) return false;  // At least 30 min
    if (m.hoursUntilClose > 336) return false;  // 14 days

    return true;
  });
}

/**
 * Get all simple binary markets (not combos) with activity
 * Fetches from known active series to avoid combo markets
 */
export async function getActiveMarkets(limit: number = 500): Promise<MarketOpportunity[]> {
  const activeSeries = [
    'KXHIGHNY',      // NYC weather
    'KXNCAAMBGAME',  // NCAA basketball games
    'KXNFLGAME',     // NFL games
    'KXNBAGAME',     // NBA games
    'KXMLBGAME',     // MLB games
    'KXNHLGAME',     // NHL games
    'KXSOCMLS',      // MLS soccer
    'KXEPL',         // Premier League
  ];

  const allMarkets: MarketOpportunity[] = [];
  const now = new Date();

  for (const series of activeSeries) {
    try {
      const response = await marketApi.getMarkets(
        Math.floor(limit / activeSeries.length),
        undefined,
        undefined,
        series,
        undefined, undefined, undefined, undefined, undefined, undefined, undefined,
        GetMarketsStatusEnum.Open
      );

      const markets = response.data.markets || [];

      for (const m of markets) {
        // Only include valid binary markets
        if (m.yes_bid <= 0 || m.yes_ask <= 0) continue;

        const closeTime = new Date(m.close_time);
        const hoursUntilClose = (closeTime.getTime() - now.getTime()) / (1000 * 60 * 60);
        const midPrice = (m.yes_bid + m.yes_ask) / 2;
        const spread = midPrice > 0 ? (m.yes_ask - m.yes_bid) / midPrice : 1;

        allMarkets.push({
          ticker: m.ticker,
          title: m.title,
          subtitle: m.subtitle,
          category: extractCategory(m.ticker),
          yesBid: m.yes_bid,
          yesAsk: m.yes_ask,
          noBid: m.no_bid,
          noAsk: m.no_ask,
          spread,
          volume: m.volume,
          volume24h: m.volume_24h,
          openInterest: m.open_interest,
          closeTime,
          hoursUntilClose,
          status: m.status,
          eventTicker: m.event_ticker
        });
      }
    } catch (error) {
      // Series might not exist, skip
    }
  }

  return allMarkets;
}

/**
 * Extract category from ticker (heuristic based on ticker patterns)
 */
function extractCategory(ticker: string): string {
  const t = ticker.toUpperCase();

  if (t.includes('NCAA') || t.includes('NFL') || t.includes('NBA') || t.includes('MLB') || t.includes('GAME')) {
    return 'sports';
  }
  if (t.includes('TEMP') || t.includes('HIGH') || t.includes('WEATHER') || t.includes('KXHIGH')) {
    return 'weather';
  }
  if (t.includes('TRUMP') || t.includes('BIDEN') || t.includes('ELECT') || t.includes('PRES')) {
    return 'politics';
  }
  if (t.includes('FED') || t.includes('CPI') || t.includes('GDP') || t.includes('JOBS') || t.includes('ECON')) {
    return 'economics';
  }
  if (t.includes('CRYPTO') || t.includes('BTC') || t.includes('ETH')) {
    return 'crypto';
  }

  return 'other';
}

/**
 * Get current balance
 */
export async function getBalance(): Promise<number> {
  const response = await portfolioApi.getBalance();
  return (response.data.balance || 0) / 100; // Convert cents to dollars
}

/**
 * Get current positions
 */
export async function getPositions() {
  const response = await portfolioApi.getPositions(
    undefined,  // cursor
    100,        // limit
    'position'  // countFilter - only non-zero positions
  );
  return response.data.market_positions || [];
}
