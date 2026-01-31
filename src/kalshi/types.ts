export interface MarketOpportunity {
  ticker: string;
  title: string;
  subtitle: string;
  category: string;

  // Pricing
  yesBid: number;  // in cents
  yesAsk: number;
  noBid: number;
  noAsk: number;
  spread: number;  // as decimal (0.05 = 5%)

  // Liquidity
  volume: number;
  volume24h: number;
  openInterest: number;

  // Timing
  closeTime: Date;
  hoursUntilClose: number;

  // Status
  status: string;
  eventTicker: string;
}

export interface ResearchResult {
  market: MarketOpportunity;
  newsItems: NewsItem[];
  dataPoints: DataPoint[];
  summary: string;
  // Pre-computed analysis (for weather markets with direct API data)
  precomputedAnalysis?: {
    fairProbability: number;
    confidence: 'high' | 'medium' | 'low';
    reasoning: string;
  };
}

export interface NewsItem {
  title: string;
  source: string;
  publishedAt: string;
  snippet: string;
  relevance: 'high' | 'medium' | 'low';
}

export interface DataPoint {
  label: string;
  value: string;
  source: string;
}

export interface TradeRecommendation {
  market: MarketOpportunity;
  research: ResearchResult;

  // Analysis
  fairProbability: number;  // 0-100
  currentPrice: number;     // 0-100 (yes price)
  edge: number;             // as decimal
  confidence: 'high' | 'medium' | 'low';

  // Recommendation
  action: 'buy_yes' | 'buy_no' | 'pass';
  recommendedContracts: number;
  maxCost: number;  // in dollars
  reasoning: string;
}
