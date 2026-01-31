import { getOpenMarkets } from '../kalshi/client';
import { MarketOpportunity } from '../kalshi/types';
import OpenAI from 'openai';
import { config } from '../config';

interface ArbitrageOpportunity {
  kalshiMarket: MarketOpportunity;
  externalSource: string;
  externalPrice: number;  // probability 0-100
  kalshiPrice: number;    // probability 0-100
  priceDiff: number;      // percentage points
  direction: 'buy_kalshi' | 'sell_kalshi';
  confidence: 'high' | 'medium' | 'low';
  reasoning: string;
}

const openai = new OpenAI({ apiKey: config.openai.apiKey });

/**
 * Find arbitrage opportunities by comparing Kalshi to external sources
 */
export async function findArbitrageOpportunities(limit: number = 10): Promise<ArbitrageOpportunity[]> {
  console.log('🔍 Scanning for arbitrage opportunities...\n');

  // Get Kalshi markets
  const markets = await getOpenMarkets(200);

  // Filter to high-volume markets with reasonable spreads
  const tradableMarkets = markets.filter(m =>
    m.volume > 500 &&
    m.spread < 0.15 &&
    m.hoursUntilClose > 2 &&
    m.hoursUntilClose < 168
  );

  console.log(`Found ${tradableMarkets.length} tradable markets to analyze`);

  const opportunities: ArbitrageOpportunity[] = [];

  // Analyze top markets for arbitrage
  const marketsToAnalyze = tradableMarkets.slice(0, limit);

  for (const market of marketsToAnalyze) {
    try {
      const arb = await analyzeMarketForArbitrage(market);
      if (arb && Math.abs(arb.priceDiff) >= 5) {
        opportunities.push(arb);
        printArbitrageOpportunity(arb);
      }
    } catch (error: any) {
      console.error(`Error analyzing ${market.ticker}: ${error.message}`);
    }

    // Small delay to avoid rate limits
    await sleep(500);
  }

  return opportunities;
}

/**
 * Analyze a single market for arbitrage against external sources
 */
async function analyzeMarketForArbitrage(market: MarketOpportunity): Promise<ArbitrageOpportunity | null> {
  const kalshiPrice = (market.yesBid + market.yesAsk) / 2;

  // Use GPT with web search to find external pricing
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-search-preview',
    web_search_options: {},
    messages: [
      {
        role: 'system',
        content: `You are a prediction market arbitrage analyst. Your job is to find price discrepancies between Kalshi and other sources.

Search for:
1. Other prediction markets (Polymarket, PredictIt, Metaculus)
2. Sports betting odds (for sports markets)
3. Official forecasts (for weather/economic markets)
4. Polling data (for political markets)

Return ONLY in this format:
EXTERNAL_SOURCE: [name of source]
EXTERNAL_PROBABILITY: [number 0-100]
CONFIDENCE: [high/medium/low]
REASONING: [1-2 sentences]

If you cannot find external pricing, respond with:
NO_DATA_FOUND`
      },
      {
        role: 'user',
        content: `Find external pricing for this Kalshi market:

Market: ${market.title}
Category: ${market.category}
Kalshi YES price: ${kalshiPrice.toFixed(0)}¢ (implies ${kalshiPrice.toFixed(0)}% probability)

Search for betting odds, other prediction markets, or official forecasts that price this same event.`
      }
    ]
  });

  const output = completion.choices[0]?.message?.content || '';

  if (output.includes('NO_DATA_FOUND')) {
    return null;
  }

  // Parse response
  const externalSource = extractField(output, 'EXTERNAL_SOURCE') || 'Unknown';
  const externalProbStr = extractField(output, 'EXTERNAL_PROBABILITY');
  const confidence = extractConfidence(output);
  const reasoning = extractField(output, 'REASONING') || '';

  if (!externalProbStr) {
    return null;
  }

  const externalPrice = parseFloat(externalProbStr);
  const priceDiff = externalPrice - kalshiPrice;

  // Determine direction
  const direction: 'buy_kalshi' | 'sell_kalshi' = priceDiff > 0 ? 'buy_kalshi' : 'sell_kalshi';

  return {
    kalshiMarket: market,
    externalSource,
    externalPrice,
    kalshiPrice,
    priceDiff,
    direction,
    confidence,
    reasoning
  };
}

/**
 * Compare Kalshi to Polymarket directly (for markets that exist on both)
 */
export async function compareToPolymarket(): Promise<void> {
  console.log('🔄 Comparing Kalshi to Polymarket...\n');

  // Polymarket CLOB API for market data
  try {
    const response = await fetch('https://clob.polymarket.com/markets', {
      headers: { 'Accept': 'application/json' }
    });

    if (!response.ok) {
      console.log('Could not fetch Polymarket data');
      return;
    }

    const polymarkets = await response.json();
    console.log(`Found ${polymarkets.length || 0} Polymarket markets`);

    // Get Kalshi markets
    const kalshiMarkets = await getOpenMarkets(500);

    // Find matching markets by looking for similar titles
    // This is a simplified matching - in production you'd want better matching
    const matches = findMatchingMarkets(kalshiMarkets, polymarkets);

    console.log(`Found ${matches.length} potential matching markets`);

    for (const match of matches.slice(0, 10)) {
      console.log(`\nKalshi: ${match.kalshi.title}`);
      console.log(`  Kalshi price: ${match.kalshiPrice}%`);
      console.log(`Polymarket: ${match.poly.question || match.poly.title}`);
      console.log(`  Poly price: ${match.polyPrice}%`);
      console.log(`  Difference: ${(match.polyPrice - match.kalshiPrice).toFixed(1)}%`);
    }

  } catch (error: any) {
    console.error('Polymarket comparison failed:', error.message);
  }
}

/**
 * Find markets that exist on both platforms
 */
function findMatchingMarkets(kalshiMarkets: MarketOpportunity[], polymarkets: any[]): any[] {
  const matches: any[] = [];

  for (const kalshi of kalshiMarkets) {
    // Extract keywords from Kalshi market title
    const keywords = extractKeywords(kalshi.title);

    for (const poly of polymarkets) {
      const polyTitle = poly.question || poly.title || '';
      const polyKeywords = extractKeywords(polyTitle);

      // Check for keyword overlap
      const overlap = keywords.filter(k => polyKeywords.includes(k));

      if (overlap.length >= 2) {
        const kalshiPrice = (kalshi.yesBid + kalshi.yesAsk) / 2;
        const polyPrice = (poly.outcomePrices?.[0] || poly.bestBid || 0.5) * 100;

        matches.push({
          kalshi,
          poly,
          kalshiPrice,
          polyPrice,
          overlap
        });
      }
    }
  }

  // Sort by price difference
  matches.sort((a, b) => Math.abs(b.polyPrice - b.kalshiPrice) - Math.abs(a.polyPrice - a.kalshiPrice));

  return matches;
}

/**
 * Extract keywords from a title
 */
function extractKeywords(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 3)
    .filter(w => !['will', 'the', 'and', 'for', 'that', 'this', 'with'].includes(w));
}

/**
 * Print arbitrage opportunity
 */
function printArbitrageOpportunity(arb: ArbitrageOpportunity): void {
  const diffSign = arb.priceDiff > 0 ? '+' : '';
  const action = arb.direction === 'buy_kalshi' ? '🟢 BUY Kalshi YES' : '🔴 BUY Kalshi NO';

  console.log('\n' + '─'.repeat(60));
  console.log(`${action} | Diff: ${diffSign}${arb.priceDiff.toFixed(1)}%`);
  console.log('─'.repeat(60));
  console.log(`Market: ${arb.kalshiMarket.title}`);
  console.log(`Kalshi: ${arb.kalshiPrice.toFixed(0)}%`);
  console.log(`${arb.externalSource}: ${arb.externalPrice.toFixed(0)}%`);
  console.log(`Confidence: ${arb.confidence}`);
  console.log(`Reasoning: ${arb.reasoning}`);
}

// Helper functions
function extractField(text: string, field: string): string | null {
  const regex = new RegExp(`${field}:\\s*(.+?)(?=\\n[A-Z_]+:|$)`, 'is');
  const match = text.match(regex);
  return match ? match[1].trim() : null;
}

function extractConfidence(text: string): 'high' | 'medium' | 'low' {
  const match = text.match(/CONFIDENCE:\s*(high|medium|low)/i);
  return match ? match[1].toLowerCase() as 'high' | 'medium' | 'low' : 'low';
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
