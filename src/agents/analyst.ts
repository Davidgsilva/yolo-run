import OpenAI from 'openai';
import { config } from '../config';
import { ResearchResult, TradeRecommendation, MarketOpportunity } from '../kalshi/types';

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: config.openai.apiKey
});

/**
 * Analyze research and produce trade recommendation
 * Uses pre-computed analysis for weather markets (FREE), LLM for others
 */
export async function analyzeOpportunity(research: ResearchResult): Promise<TradeRecommendation> {
  const market = research.market;

  console.log(`\nAnalyzing: ${market.title}`);

  // If we have pre-computed analysis (from direct API), use it (FREE)
  if (research.precomputedAnalysis) {
    console.log('[Analyst] Using pre-computed analysis (FREE - no LLM call)');
    return analyzeWithPrecomputed(research);
  }

  // Otherwise, use LLM
  return analyzeWithLLM(research);
}

/**
 * Use pre-computed analysis (for weather markets)
 */
function analyzeWithPrecomputed(research: ResearchResult): TradeRecommendation {
  const market = research.market;
  const precomputed = research.precomputedAnalysis!;

  const currentPrice = (market.yesBid + market.yesAsk) / 2;
  const edge = (precomputed.fairProbability - currentPrice) / 100;

  // Determine action based on edge
  let action: 'buy_yes' | 'buy_no' | 'pass' = 'pass';
  if (edge > config.trading.minEdge) {
    action = 'buy_yes';
  } else if (edge < -config.trading.minEdge) {
    action = 'buy_no';
  }

  const { contracts, cost } = calculatePositionSize(
    Math.abs(edge),
    precomputed.confidence,
    action,
    market
  );

  return {
    market,
    research,
    fairProbability: precomputed.fairProbability,
    currentPrice,
    edge: Math.abs(edge),
    confidence: precomputed.confidence,
    action,
    recommendedContracts: contracts,
    maxCost: cost,
    reasoning: precomputed.reasoning
  };
}

/**
 * Use LLM for analysis (costs money)
 */
async function analyzeWithLLM(research: ResearchResult): Promise<TradeRecommendation> {
  const market = research.market;
  const prompt = buildAnalysisPrompt(research);

  try {
    // Use Responses API for GPT-5 nano
    const response = await openai.responses.create({
      model: 'gpt-5-nano',
      input: prompt
    });

    const output = (response as any).output_text || '';

    // Parse the structured output
    const fairProb = extractNumber(output, 'FAIR_PROBABILITY') || 50;
    const confidence = extractConfidence(output);
    const reasoning = extractField(output, 'REASONING') || 'No reasoning provided';
    const action = extractAction(output);
    const edge = extractNumber(output, 'EDGE') || 0;

    const currentPrice = (market.yesBid + market.yesAsk) / 2;

    // Calculate recommended position size
    const { contracts, cost } = calculatePositionSize(
      edge / 100,
      confidence,
      action,
      market
    );

    const recommendation: TradeRecommendation = {
      market,
      research,
      fairProbability: fairProb,
      currentPrice,
      edge: edge / 100,
      confidence,
      action,
      recommendedContracts: contracts,
      maxCost: cost,
      reasoning
    };

    return recommendation;

  } catch (error: any) {
    console.error('Analysis error:', error.message);

    // Return a PASS recommendation on error
    return {
      market,
      research,
      fairProbability: 50,
      currentPrice: (market.yesBid + market.yesAsk) / 2,
      edge: 0,
      confidence: 'low',
      action: 'pass',
      recommendedContracts: 0,
      maxCost: 0,
      reasoning: 'Analysis failed: ' + error.message
    };
  }
}

/**
 * Build analysis prompt
 */
function buildAnalysisPrompt(research: ResearchResult): string {
  const m = research.market;
  const currentPrice = (m.yesBid + m.yesAsk) / 2;

  let prompt = `You are a quantitative analyst for prediction markets. Analyze this market and estimate the fair probability.

**MARKET**
Title: ${m.title}
Category: ${m.category}
Current YES price: ${m.yesBid}¢ bid / ${m.yesAsk}¢ ask
Implied probability: ~${Math.round(currentPrice)}%
Volume: $${m.volume.toLocaleString()}
Closes in: ${m.hoursUntilClose.toFixed(1)} hours

**RESEARCH SUMMARY**
${research.summary}

**NEWS ITEMS**
`;

  for (const news of research.newsItems) {
    prompt += `- ${news.title}\n`;
  }

  prompt += `\n**DATA POINTS**\n`;
  for (const dp of research.dataPoints) {
    prompt += `- ${dp.value}\n`;
  }

  prompt += `
Based on this information, provide your analysis.

RULES:
- Be conservative. Only recommend trades with significant edge (>15%)
- Consider information quality
- Account for market efficiency

Respond in EXACTLY this format:
FAIR_PROBABILITY: [number 0-100]
CONFIDENCE: [high/medium/low]
REASONING: [2-3 sentences]
ACTION: [BUY_YES / BUY_NO / PASS]
EDGE: [number as percentage, can be negative]`;

  return prompt;
}

/**
 * Calculate position size based on edge and Kelly criterion
 */
function calculatePositionSize(
  edge: number,
  confidence: 'high' | 'medium' | 'low',
  action: 'buy_yes' | 'buy_no' | 'pass',
  market: MarketOpportunity
): { contracts: number; cost: number } {
  if (action === 'pass' || Math.abs(edge) < config.trading.minEdge) {
    return { contracts: 0, cost: 0 };
  }

  // Confidence multiplier
  const confMultiplier = confidence === 'high' ? 1.0 : confidence === 'medium' ? 0.5 : 0.25;

  // Kelly fraction (simplified) - use half-Kelly for safety
  const kellyFraction = Math.min(Math.abs(edge) * 2, 0.2) * confMultiplier;

  // Max position is % of bankroll
  const maxPosition = config.trading.bankroll * config.trading.maxPositionPct;
  const positionSize = Math.min(config.trading.bankroll * kellyFraction, maxPosition);

  // Calculate contracts based on price
  const price = action === 'buy_yes'
    ? market.yesAsk
    : market.noAsk;

  const contracts = Math.floor(positionSize / (price / 100));
  const cost = contracts * (price / 100);

  return { contracts, cost: Math.round(cost * 100) / 100 };
}

// Helper extraction functions
function extractNumber(text: string, field: string): number | null {
  const regex = new RegExp(`${field}:\\s*(-?[\\d.]+)`, 'i');
  const match = text.match(regex);
  return match ? parseFloat(match[1]) : null;
}

function extractField(text: string, field: string): string | null {
  const regex = new RegExp(`${field}:\\s*(.+?)(?=\\n[A-Z_]+:|$)`, 'is');
  const match = text.match(regex);
  return match ? match[1].trim() : null;
}

function extractConfidence(text: string): 'high' | 'medium' | 'low' {
  const match = text.match(/CONFIDENCE:\s*(high|medium|low)/i);
  return match ? match[1].toLowerCase() as 'high' | 'medium' | 'low' : 'low';
}

function extractAction(text: string): 'buy_yes' | 'buy_no' | 'pass' {
  const match = text.match(/ACTION:\s*(BUY_YES|BUY_NO|PASS)/i);
  if (match) {
    const action = match[1].toUpperCase();
    if (action === 'BUY_YES') return 'buy_yes';
    if (action === 'BUY_NO') return 'buy_no';
  }
  return 'pass';
}

/**
 * Print a trade recommendation
 */
export function printRecommendation(rec: TradeRecommendation): void {
  const m = rec.market;

  console.log('\n' + '═'.repeat(70));
  console.log(`RECOMMENDATION: ${rec.action.toUpperCase()}`);
  console.log('═'.repeat(70));

  console.log(`\nMarket: ${m.title}`);
  console.log(`Ticker: ${m.ticker}`);

  console.log(`\nPricing:`);
  console.log(`  Current YES price: ${m.yesBid}-${m.yesAsk}¢`);
  console.log(`  Fair probability: ${rec.fairProbability}%`);
  console.log(`  Edge: ${(rec.edge * 100).toFixed(1)}%`);
  console.log(`  Confidence: ${rec.confidence}`);

  if (rec.action !== 'pass') {
    console.log(`\nTrade:`);
    console.log(`  Action: ${rec.action === 'buy_yes' ? 'Buy YES' : 'Buy NO'}`);
    console.log(`  Contracts: ${rec.recommendedContracts}`);
    console.log(`  Max cost: $${rec.maxCost.toFixed(2)}`);
  }

  console.log(`\nReasoning: ${rec.reasoning}`);
  console.log('═'.repeat(70));
}
