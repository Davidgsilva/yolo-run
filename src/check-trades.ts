import { marketApi } from './kalshi/client';

interface DayData {
  min: number;
  max: number;
  count: number;
  volume: number;
}

async function analyzeTrades() {
  const ticker = 'KXNCAAMBGAME-26JAN24ETAMNWST-NWST';

  const resp = await marketApi.getTrades(undefined, '200', ticker);
  const trades = (resp.data.trades || []) as any[];

  // Group by day and show range
  const byDay: Record<string, DayData> = {};

  for (const t of trades) {
    const date = new Date(t.created_time).toLocaleDateString();
    if (!byDay[date]) {
      byDay[date] = { min: 100, max: 0, count: 0, volume: 0 };
    }
    byDay[date].min = Math.min(byDay[date].min, t.yes_price);
    byDay[date].max = Math.max(byDay[date].max, t.yes_price);
    byDay[date].count += 1;
    byDay[date].volume += t.count;
  }

  console.log('');
  console.log('DAILY PRICE RANGES - NSU Position');
  console.log('============================================================');
  console.log('Date          | Low    | High   | Swing  | Trades | Volume');
  console.log('------------------------------------------------------------');

  for (const [date, data] of Object.entries(byDay)) {
    const swing = data.max - data.min;
    console.log(
      date.padEnd(13) + ' | ' +
      (data.min + 'c').padEnd(6) + ' | ' +
      (data.max + 'c').padEnd(6) + ' | ' +
      (swing + 'c').padEnd(6) + ' | ' +
      String(data.count).padEnd(6) + ' | ' +
      data.volume
    );
  }

  console.log('============================================================');
  console.log('');
  console.log('YOUR ENTRY: 28 contracts @ 64c = $17.92');
  console.log('');

  // Current state
  const lastTrade = trades[0];
  const currentPrice = lastTrade.yes_price;
  const currentValue = 28 * currentPrice / 100;
  const pnl = currentValue - 17.92;
  const pnlPct = (pnl / 17.92) * 100;

  console.log('CURRENT: Last trade @ ' + currentPrice + 'c');
  console.log('Position value (at last trade): $' + currentValue.toFixed(2));
  console.log('Unrealized P&L: $' + pnl.toFixed(2) + ' (' + pnlPct.toFixed(1) + '%)');
  console.log('');

  // Show recent trade pattern
  console.log('RECENT TRADES (last 15):');
  console.log('------------------------------------------------------------');
  for (const t of trades.slice(0, 15)) {
    const time = new Date(t.created_time).toLocaleTimeString();
    const side = t.taker_side === 'yes' ? 'BUY YES ' : 'BUY NO  ';
    console.log('  ' + time + ' | ' + side + ' | ' + t.count + ' @ ' + t.yes_price + 'c');
  }
}

analyzeTrades();
