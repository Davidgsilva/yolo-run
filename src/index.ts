import { config } from './config';
import { getBalance, getPositions, marketApi } from './kalshi/client';
import { scanMarkets, printMarket } from './agents/scanner';
import { researchMarket } from './agents/researcher';
import { analyzeOpportunity, printRecommendation } from './agents/analyst';
import { header, subheader, printPortfolioStatus, printRecommendationSummary } from './utils/formatting';
import { TradeRecommendation } from './kalshi/types';
import { runMonitor } from './websocket/monitor';
import { findArbitrageOpportunities, compareToPolymarket } from './arbitrage/detector';

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || 'help';

  try {
    switch (command) {
      case 'scan':
        await runScan();
        break;

      case 'analyze':
        const count = parseInt(args[1]) || 3;
        await runFullAnalysis(count);
        break;

      case 'portfolio':
        await showPortfolio();
        break;

      case 'monitor':
        await runMonitor();
        break;

      case 'arbitrage':
        const arbCount = parseInt(args[1]) || 10;
        await runArbitrage(arbCount);
        break;

      case 'research':
        const ticker = args[1];
        if (ticker) {
          await researchSingleMarket(ticker);
        } else {
          console.log('Usage: npx ts-node src/index.ts research <TICKER>');
        }
        break;

      case 'help':
      default:
        printHelp();
    }
  } catch (error: any) {
    console.error('Error:', error.message);
    process.exit(1);
  }
}

/**
 * Scan markets and show top opportunities
 */
async function runScan() {
  header('KALSHI MARKET SCANNER');

  // Show portfolio status
  const balance = await getBalance();
  const positions = await getPositions();
  printPortfolioStatus(balance, positions);

  // Scan markets
  const result = await scanMarkets();

  subheader('Top Opportunities to Research');

  for (const market of result.topOpportunities.slice(0, 10)) {
    printMarket(market);
  }

  console.log('\n\nCommands:');
  console.log('  npx ts-node src/index.ts analyze [N]     - Research and analyze top N markets');
  console.log('  npx ts-node src/index.ts arbitrage [N]   - Find arbitrage opportunities');
  console.log('  npx ts-node src/index.ts monitor         - Real-time position monitoring');
}

/**
 * Full analysis pipeline: scan → research → analyze
 */
async function runFullAnalysis(marketCount: number = 3) {
  header('KALSHI ALPHA GENERATION PIPELINE');

  // Portfolio status
  const balance = await getBalance();
  const positions = await getPositions();
  printPortfolioStatus(balance, positions);

  // Scan for opportunities
  subheader('Scanning Markets');
  const scanResult = await scanMarkets();

  const marketsToAnalyze = scanResult.topOpportunities.slice(0, marketCount);

  if (marketsToAnalyze.length === 0) {
    console.log('No suitable markets found to analyze.');
    return;
  }

  console.log(`\nAnalyzing top ${marketsToAnalyze.length} opportunities...\n`);

  const recommendations: TradeRecommendation[] = [];

  for (let i = 0; i < marketsToAnalyze.length; i++) {
    const market = marketsToAnalyze[i];

    subheader(`Market ${i + 1}/${marketsToAnalyze.length}`);
    console.log(market.title);

    // Research the market
    const research = await researchMarket(market);

    // Analyze and get recommendation
    const recommendation = await analyzeOpportunity(research);
    recommendations.push(recommendation);

    // Print individual recommendation
    printRecommendation(recommendation);

    // Small delay between API calls
    if (i < marketsToAnalyze.length - 1) {
      await sleep(1000);
    }
  }

  // Print summary
  printRecommendationSummary(recommendations);
}

/**
 * Research a single market by ticker
 */
async function researchSingleMarket(ticker: string) {
  header('MARKET RESEARCH');

  console.log(`Fetching market: ${ticker}\n`);

  try {
    const marketResponse = await marketApi.getMarket(ticker);
    const m = marketResponse.data.market;

    if (!m) {
      console.log('Market not found');
      return;
    }

    const market = {
      ticker: m.ticker,
      title: m.title,
      subtitle: m.subtitle,
      category: 'unknown',
      yesBid: m.yes_bid,
      yesAsk: m.yes_ask,
      noBid: m.no_bid,
      noAsk: m.no_ask,
      spread: (m.yes_ask - m.yes_bid) / ((m.yes_bid + m.yes_ask) / 2),
      volume: m.volume,
      volume24h: m.volume_24h,
      openInterest: m.open_interest,
      closeTime: new Date(m.close_time),
      hoursUntilClose: (new Date(m.close_time).getTime() - Date.now()) / (1000 * 60 * 60),
      status: m.status,
      eventTicker: m.event_ticker
    };

    // Research
    const research = await researchMarket(market);

    // Analyze
    const recommendation = await analyzeOpportunity(research);

    // Print
    printRecommendation(recommendation);

  } catch (error: any) {
    console.error('Error:', error.message);
  }
}

/**
 * Run arbitrage detection
 */
async function runArbitrage(limit: number) {
  header('ARBITRAGE DETECTOR');

  const balance = await getBalance();
  console.log(`Cash Balance: $${balance.toFixed(2)}\n`);

  console.log('Searching for price discrepancies between Kalshi and external sources...\n');

  const opportunities = await findArbitrageOpportunities(limit);

  if (opportunities.length === 0) {
    console.log('\nNo significant arbitrage opportunities found.');
    console.log('(Looking for >5% price difference)');
  } else {
    console.log(`\n${'═'.repeat(60)}`);
    console.log(`Found ${opportunities.length} potential arbitrage opportunities`);
    console.log('═'.repeat(60));

    // Sort by absolute price difference
    opportunities.sort((a, b) => Math.abs(b.priceDiff) - Math.abs(a.priceDiff));

    console.log('\nTop opportunities by price difference:');
    for (const opp of opportunities.slice(0, 5)) {
      const action = opp.direction === 'buy_kalshi' ? 'BUY YES' : 'BUY NO';
      console.log(`  ${Math.abs(opp.priceDiff).toFixed(1)}% edge | ${action} | ${opp.kalshiMarket.title.slice(0, 40)}`);
    }
  }
}

/**
 * Show current portfolio
 */
async function showPortfolio() {
  header('PORTFOLIO STATUS');

  const balance = await getBalance();
  const positions = await getPositions();

  console.log(`\nCash Balance: $${balance.toFixed(2)}`);
  console.log(`Open Positions: ${positions.length}\n`);

  if (positions.length > 0) {
    let totalExposure = 0;
    let totalPnl = 0;

    for (const pos of positions) {
      const side = pos.position > 0 ? 'YES' : 'NO';
      const contracts = Math.abs(pos.position);
      const exposure = pos.market_exposure / 100;
      const pnl = pos.realized_pnl / 100;

      totalExposure += exposure;
      totalPnl += pnl;

      // Get current market price
      try {
        const marketInfo = await marketApi.getMarket(pos.ticker);
        const m = marketInfo.data.market;
        const currentBid = side === 'YES' ? m?.yes_bid : m?.no_bid;
        const avgCost = (exposure / contracts) * 100;
        const currentValue = (currentBid || 0) / 100 * contracts;
        const unrealizedPnl = currentValue - exposure;

        console.log(`${m?.title || pos.ticker}`);
        console.log(`  ${contracts} ${side} contracts @ ${avgCost.toFixed(0)}¢ avg`);
        console.log(`  Current bid: ${currentBid}¢`);
        console.log(`  Exposure: $${exposure.toFixed(2)} | Current value: $${currentValue.toFixed(2)}`);

        const pnlColor = unrealizedPnl >= 0 ? '\x1b[32m' : '\x1b[31m';
        const reset = '\x1b[0m';
        console.log(`  Unrealized P&L: ${pnlColor}$${unrealizedPnl.toFixed(2)}${reset}`);
        console.log('');
      } catch {
        console.log(`${pos.ticker}`);
        console.log(`  ${contracts} ${side} contracts`);
        console.log(`  Exposure: $${exposure.toFixed(2)}`);
        console.log('');
      }
    }

    console.log('─'.repeat(40));
    console.log(`Total Exposure: $${totalExposure.toFixed(2)}`);
    console.log(`Total Realized P&L: $${totalPnl.toFixed(2)}`);
  }
}

function printHelp() {
  console.log(`
╔══════════════════════════════════════════════════════════════════╗
║           KALSHI ALPHA GENERATION SYSTEM                        ║
╠══════════════════════════════════════════════════════════════════╣
║                                                                  ║
║  Commands:                                                       ║
║                                                                  ║
║  scan              Scan markets, show top opportunities          ║
║  analyze [N]       Research & analyze top N markets (default: 3) ║
║  research <TICKER> Research a specific market                    ║
║  arbitrage [N]     Find arbitrage vs external sources            ║
║  monitor           Real-time WebSocket position monitoring       ║
║  portfolio         Show current positions & P&L                  ║
║  help              Show this help message                        ║
║                                                                  ║
╠══════════════════════════════════════════════════════════════════╣
║  Examples:                                                       ║
║                                                                  ║
║  npx ts-node src/index.ts scan                                   ║
║  npx ts-node src/index.ts analyze 5                              ║
║  npx ts-node src/index.ts research KXHIGHNY-26JAN30-T22          ║
║  npx ts-node src/index.ts arbitrage 20                           ║
║  npx ts-node src/index.ts monitor                                ║
║                                                                  ║
╚══════════════════════════════════════════════════════════════════╝
`);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main();
