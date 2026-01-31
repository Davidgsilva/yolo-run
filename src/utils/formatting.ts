import { MarketOpportunity, TradeRecommendation } from '../kalshi/types';

/**
 * Format currency
 */
export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Format percentage
 */
export function formatPct(decimal: number): string {
  return `${(decimal * 100).toFixed(1)}%`;
}

/**
 * Format time remaining
 */
export function formatTimeRemaining(hours: number): string {
  if (hours < 1) {
    return `${Math.round(hours * 60)}m`;
  }
  if (hours < 24) {
    return `${hours.toFixed(1)}h`;
  }
  return `${(hours / 24).toFixed(1)}d`;
}

/**
 * Print a divider line
 */
export function divider(char: string = '─', length: number = 70): void {
  console.log(char.repeat(length));
}

/**
 * Print header
 */
export function header(text: string): void {
  console.log('\n');
  divider('═');
  console.log(`  ${text}`);
  divider('═');
}

/**
 * Print subheader
 */
export function subheader(text: string): void {
  console.log(`\n── ${text} ──\n`);
}

/**
 * Print a summary table of recommendations
 */
export function printRecommendationSummary(recommendations: TradeRecommendation[]): void {
  header('TRADE RECOMMENDATIONS SUMMARY');

  const actionable = recommendations.filter(r => r.action !== 'pass');
  const passes = recommendations.filter(r => r.action === 'pass');

  if (actionable.length === 0) {
    console.log('\nNo actionable trades found.');
    console.log(`Analyzed ${recommendations.length} markets, all returned PASS.`);
    return;
  }

  console.log(`\nFound ${actionable.length} potential trades:\n`);

  // Sort by edge
  actionable.sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge));

  for (const rec of actionable) {
    const action = rec.action === 'buy_yes' ? '✓ YES' : '✗ NO';
    const edge = formatPct(rec.edge);
    const cost = `$${rec.maxCost.toFixed(2)}`;

    console.log(`${action} | Edge: ${edge.padStart(6)} | Cost: ${cost.padStart(7)} | ${rec.market.title.slice(0, 40)}`);
  }

  if (passes.length > 0) {
    console.log(`\n${passes.length} markets analyzed but passed (insufficient edge).`);
  }
}

/**
 * Print current portfolio status
 */
export function printPortfolioStatus(balance: number, positions: any[]): void {
  subheader('Portfolio Status');

  console.log(`Cash balance: $${balance.toFixed(2)}`);
  console.log(`Open positions: ${positions.length}`);

  if (positions.length > 0) {
    let totalExposure = 0;
    for (const pos of positions) {
      totalExposure += pos.market_exposure;
    }
    console.log(`Total exposure: $${(totalExposure / 100).toFixed(2)}`);
  }
}
