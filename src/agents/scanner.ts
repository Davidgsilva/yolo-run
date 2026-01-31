import { getOpenMarkets, filterTradableMarkets, getActiveMarkets } from '../kalshi/client';
import { MarketOpportunity } from '../kalshi/types';

interface ScanResult {
  total: number;
  tradable: number;
  byCategory: Record<string, MarketOpportunity[]>;
  topOpportunities: MarketOpportunity[];
}

/**
 * Scan all markets and identify opportunities worth researching
 */
export async function scanMarkets(): Promise<ScanResult> {
  console.log('Scanning Kalshi markets...\n');

  // Fetch all open markets
  const allMarkets = await getOpenMarkets(500);
  console.log(`Found ${allMarkets.length} open markets`);

  // Get active binary markets (not combos)
  const activeMarkets = await getActiveMarkets(500);
  console.log(`${activeMarkets.length} are active binary markets with volume`);

  // Filter to tradable markets (tighter criteria)
  const tradable = filterTradableMarkets(activeMarkets);
  console.log(`${tradable.length} meet strict trading criteria\n`);

  // Use active markets for analysis (looser criteria than strict tradable)
  const marketsToAnalyze = activeMarkets.length > 0 ? activeMarkets : tradable;

  // Group by category
  const byCategory: Record<string, MarketOpportunity[]> = {};
  for (const market of marketsToAnalyze) {
    if (!byCategory[market.category]) {
      byCategory[market.category] = [];
    }
    byCategory[market.category].push(market);
  }

  // Print category breakdown
  console.log('By category:');
  for (const [cat, markets] of Object.entries(byCategory)) {
    console.log(`  ${cat}: ${markets.length} markets`);
  }
  console.log('');

  // Score and rank opportunities
  const scored = marketsToAnalyze.map(m => ({
    market: m,
    score: scoreOpportunity(m)
  }));

  // Sort by score (higher is better)
  scored.sort((a, b) => b.score - a.score);

  // Take top opportunities
  const topOpportunities = scored.slice(0, 10).map(s => s.market);

  return {
    total: allMarkets.length,
    tradable: marketsToAnalyze.length,
    byCategory,
    topOpportunities
  };
}

/**
 * Score a market opportunity based on various factors
 * Higher score = more interesting to research
 */
function scoreOpportunity(market: MarketOpportunity): number {
  let score = 0;

  // Prefer higher volume (more liquidity)
  score += Math.min(market.volume / 1000, 10); // Cap at 10 points

  // Prefer tighter spreads
  score += (1 - market.spread) * 5;

  // Prefer markets closing soon (more actionable)
  if (market.hoursUntilClose < 24) {
    score += 5;
  } else if (market.hoursUntilClose < 48) {
    score += 3;
  } else if (market.hoursUntilClose < 72) {
    score += 1;
  }

  // Prefer prices not at extremes (more room for edge)
  const midPrice = (market.yesBid + market.yesAsk) / 2;
  if (midPrice >= 20 && midPrice <= 80) {
    score += 3;
  } else if (midPrice >= 10 && midPrice <= 90) {
    score += 1;
  }

  // Category bonuses (some categories easier to research)
  if (market.category === 'sports') score += 2;
  if (market.category === 'weather') score += 2;
  if (market.category === 'economics') score += 1;

  return score;
}

/**
 * Print market details in a nice format
 */
export function printMarket(m: MarketOpportunity): void {
  const hoursStr = m.hoursUntilClose < 24
    ? `${m.hoursUntilClose.toFixed(1)}h`
    : `${(m.hoursUntilClose / 24).toFixed(1)}d`;

  console.log(`\n${m.title}`);
  console.log(`  Ticker: ${m.ticker}`);
  console.log(`  Category: ${m.category}`);
  console.log(`  Yes: ${m.yesBid}¢ bid / ${m.yesAsk}¢ ask (spread: ${(m.spread * 100).toFixed(1)}%)`);
  console.log(`  Volume: $${m.volume.toLocaleString()} | 24h: $${m.volume24h.toLocaleString()}`);
  console.log(`  Closes in: ${hoursStr}`);
}
