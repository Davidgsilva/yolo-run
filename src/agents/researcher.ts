import OpenAI from 'openai';
import { config } from '../config';
import { MarketOpportunity, ResearchResult, NewsItem, DataPoint } from '../kalshi/types';

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: config.openai.apiKey
});

/**
 * Research a market opportunity using GPT-5 nano with web search
 */
export async function researchMarket(market: MarketOpportunity): Promise<ResearchResult> {
  console.log(`\nResearching: ${market.title}`);
  console.log(`Ticker: ${market.ticker}`);
  console.log('Searching the web for relevant information...\n');

  const prompt = buildResearchPrompt(market);

  try {
    // Use Responses API with web_search tool for GPT-5 nano
    const response = await openai.responses.create({
      model: 'gpt-5-nano',
      input: prompt,
      tools: [
        { type: 'web_search' }
      ]
    });

    const output = (response as any).output_text || '';

    const research: ResearchResult = {
      market,
      newsItems: extractNewsItems(output),
      dataPoints: extractDataPoints(output),
      summary: extractSummary(output)
    };

    console.log('Research Summary:', research.summary.slice(0, 200) + '...');
    console.log(`Found ${research.newsItems.length} news items, ${research.dataPoints.length} data points`);

    return research;

  } catch (error: any) {
    console.error('Research error:', error.message);

    // Return empty research on error
    return {
      market,
      newsItems: [],
      dataPoints: [],
      summary: 'Research failed: ' + error.message
    };
  }
}

/**
 * Build the research prompt for a market
 */
function buildResearchPrompt(market: MarketOpportunity): string {
  const hoursLeft = market.hoursUntilClose.toFixed(1);

  return `You are a research analyst for prediction markets. Search the web and gather information about this market:

**Market:** ${market.title}
**Category:** ${market.category}
**Current YES price:** ${market.yesBid}-${market.yesAsk}¢ (market implies ~${Math.round((market.yesBid + market.yesAsk) / 2)}% probability)
**Closes in:** ${hoursLeft} hours

Search for:
1. Recent news articles related to this topic
2. Official data or forecasts (weather.gov for weather, official stats for sports)
3. Expert predictions or analysis
4. Key factors that could influence the outcome

Format your response with:
- SUMMARY: Brief overview of key findings (2-3 sentences)
- NEWS: Recent relevant news items with sources
- DATA: Key statistics and facts
- FACTORS: Main factors that could affect the outcome

Cite your sources. Use official sources when available.`;
}

/**
 * Extract news items from response
 */
function extractNewsItems(output: string): NewsItem[] {
  const items: NewsItem[] = [];

  const newsSection = output.match(/NEWS:?([\s\S]*?)(?=DATA:|FACTORS:|SUMMARY:|$)/i);
  if (newsSection) {
    const lines = newsSection[1].split('\n').filter(l => l.trim().length > 20);
    for (const line of lines.slice(0, 5)) {
      items.push({
        title: line.replace(/^[-•*\d.]\s*/, '').slice(0, 150),
        source: 'web search',
        publishedAt: new Date().toISOString(),
        snippet: line,
        relevance: 'medium'
      });
    }
  }

  return items;
}

/**
 * Extract data points from response
 */
function extractDataPoints(output: string): DataPoint[] {
  const points: DataPoint[] = [];

  const dataSection = output.match(/DATA:?([\s\S]*?)(?=FACTORS:|NEWS:|SUMMARY:|$)/i);
  if (dataSection) {
    const lines = dataSection[1].split('\n').filter(l => l.trim().length > 10);
    for (const line of lines.slice(0, 5)) {
      points.push({
        label: 'Data',
        value: line.replace(/^[-•*\d.]\s*/, '').slice(0, 200),
        source: 'web search'
      });
    }
  }

  return points;
}

/**
 * Extract summary from response
 */
function extractSummary(output: string): string {
  const summaryMatch = output.match(/SUMMARY:?([\s\S]*?)(?=NEWS:|DATA:|FACTORS:|$)/i);
  if (summaryMatch) {
    return summaryMatch[1].trim().slice(0, 500);
  }

  // Fallback: use first paragraph
  const firstPara = output.split('\n\n')[0];
  return firstPara?.slice(0, 500) || 'No summary available';
}
