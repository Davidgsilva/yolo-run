import { kalshiWs, TickerUpdate, TradeUpdate } from './client';
import { getPositions, getBalance } from '../kalshi/client';

interface PositionState {
  ticker: string;
  title: string;
  side: 'yes' | 'no';
  contracts: number;
  avgCost: number;
  currentBid: number;
  currentAsk: number;
  currentValue: number;
  pnl: number;
  pnlPercent: number;
}

/**
 * Real-time position monitor using WebSocket
 */
export class PositionMonitor {
  private positions: Map<string, PositionState> = new Map();
  private balance: number = 0;
  private isRunning: boolean = false;

  /**
   * Start monitoring positions in real-time
   */
  async start(): Promise<void> {
    console.log('\n📊 Starting Real-Time Position Monitor...\n');

    // Load initial positions
    await this.loadPositions();

    if (this.positions.size === 0) {
      console.log('No open positions to monitor.');
      return;
    }

    // Connect to WebSocket
    await kalshiWs.connect();
    this.isRunning = true;

    // Subscribe to ticker updates for our positions
    const tickers = Array.from(this.positions.keys());
    console.log(`Subscribing to ${tickers.length} market(s)...`);
    kalshiWs.subscribe('ticker', tickers);

    // Handle ticker updates
    kalshiWs.on('ticker', (update: TickerUpdate) => {
      this.handleTickerUpdate(update);
    });

    // Handle trades (shows market activity)
    kalshiWs.on('trade', (trade: TradeUpdate) => {
      this.handleTrade(trade);
    });

    // Print initial state
    this.printPositions();

    console.log('\n👀 Watching for price changes... (Ctrl+C to stop)\n');
  }

  /**
   * Load current positions from API
   */
  private async loadPositions(): Promise<void> {
    this.balance = await getBalance();
    const positions = await getPositions();

    for (const pos of positions) {
      if (pos.position === 0) continue;

      const side = pos.position > 0 ? 'yes' : 'no';
      const contracts = Math.abs(pos.position);
      const avgCost = Math.abs(pos.market_exposure) / contracts / 100; // per contract in dollars

      this.positions.set(pos.ticker, {
        ticker: pos.ticker,
        title: pos.ticker, // Will be updated if we have market info
        side,
        contracts,
        avgCost,
        currentBid: 0,
        currentAsk: 0,
        currentValue: 0,
        pnl: 0,
        pnlPercent: 0
      });
    }
  }

  /**
   * Handle real-time ticker updates
   */
  private handleTickerUpdate(update: TickerUpdate): void {
    const pos = this.positions.get(update.market_ticker);
    if (!pos) return;

    const oldBid = pos.currentBid;

    // Update prices
    pos.currentBid = pos.side === 'yes' ? update.yes_bid : update.no_bid;
    pos.currentAsk = pos.side === 'yes' ? update.yes_ask : update.no_ask;

    // Calculate current value and P&L
    pos.currentValue = (pos.currentBid / 100) * pos.contracts;
    const totalCost = pos.avgCost * pos.contracts;
    pos.pnl = pos.currentValue - totalCost;
    pos.pnlPercent = (pos.pnl / totalCost) * 100;

    // Only print if price changed
    if (oldBid !== pos.currentBid) {
      this.printPriceChange(pos, oldBid);
    }
  }

  /**
   * Handle trade updates
   */
  private handleTrade(trade: TradeUpdate): void {
    const pos = this.positions.get(trade.market_ticker);
    if (!pos) return;

    const time = new Date().toLocaleTimeString();
    const arrow = trade.side === pos.side ? '📈' : '📉';
    console.log(`${time} ${arrow} Trade: ${trade.count} ${trade.side.toUpperCase()} @ ${trade.price}¢`);
  }

  /**
   * Print price change alert
   */
  private printPriceChange(pos: PositionState, oldBid: number): void {
    const time = new Date().toLocaleTimeString();
    const change = pos.currentBid - oldBid;
    const arrow = change > 0 ? '🟢 ↑' : change < 0 ? '🔴 ↓' : '⚪';
    const pnlColor = pos.pnl >= 0 ? '\x1b[32m' : '\x1b[31m';
    const reset = '\x1b[0m';

    console.log(`${time} ${arrow} ${pos.ticker.slice(-20)}`);
    console.log(`         Bid: ${oldBid}¢ → ${pos.currentBid}¢ (${change > 0 ? '+' : ''}${change}¢)`);
    console.log(`         Value: $${pos.currentValue.toFixed(2)} | P&L: ${pnlColor}$${pos.pnl.toFixed(2)} (${pos.pnlPercent.toFixed(1)}%)${reset}`);
    console.log('');
  }

  /**
   * Print all positions
   */
  private printPositions(): void {
    console.log('═'.repeat(70));
    console.log('CURRENT POSITIONS');
    console.log('═'.repeat(70));
    console.log(`Cash Balance: $${this.balance.toFixed(2)}\n`);

    for (const pos of this.positions.values()) {
      const pnlColor = pos.pnl >= 0 ? '\x1b[32m' : '\x1b[31m';
      const reset = '\x1b[0m';

      console.log(`${pos.ticker}`);
      console.log(`  ${pos.contracts} ${pos.side.toUpperCase()} @ ${(pos.avgCost * 100).toFixed(0)}¢ avg`);
      console.log(`  Current: ${pos.currentBid}¢ bid / ${pos.currentAsk}¢ ask`);
      console.log(`  Value: $${pos.currentValue.toFixed(2)} | P&L: ${pnlColor}$${pos.pnl.toFixed(2)}${reset}`);
      console.log('');
    }

    console.log('═'.repeat(70));
  }

  /**
   * Stop monitoring
   */
  stop(): void {
    this.isRunning = false;
    kalshiWs.close();
    console.log('\nMonitor stopped.');
  }
}

/**
 * Run the position monitor
 */
export async function runMonitor(): Promise<void> {
  const monitor = new PositionMonitor();

  // Handle graceful shutdown
  process.on('SIGINT', () => {
    monitor.stop();
    process.exit(0);
  });

  await monitor.start();

  // Keep running
  await new Promise(() => {});
}
