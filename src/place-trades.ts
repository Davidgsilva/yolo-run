import { marketApi, portfolioApi } from './kalshi/client';
import { OrdersApi, Configuration, CreateOrderRequest, CreateOrderRequestSideEnum, CreateOrderRequestActionEnum, CreateOrderRequestTypeEnum } from 'kalshi-typescript';
import { config } from './config';

const kalshiConfig = new Configuration({
  apiKey: config.kalshi.apiKeyId,
  privateKeyPem: config.kalshi.privateKeyPem,
  basePath: config.kalshi.basePath
});

const ordersApi = new OrdersApi(kalshiConfig);

interface Trade {
  ticker: string;
  side: 'yes' | 'no';
  contracts: number;
  name: string;
}

async function placeTrades() {
  console.log('='.repeat(60));
  console.log('  PLACING TRADES');
  console.log('='.repeat(60));
  console.log('');

  // Check starting balance
  const startBalance = await portfolioApi.getBalance();
  console.log('Starting cash: $' + ((startBalance.data.balance || 0) / 100).toFixed(2));
  console.log('');

  const trades: Trade[] = [
    { ticker: 'KXHIGHNY-26FEB01-B24.5', side: 'no', contracts: 15, name: 'NYC Weather 24-25°F' },
    { ticker: 'KXNBAGAME-26FEB01OKCDEN-OKC', side: 'no', contracts: 21, name: 'OKC at Denver (bet Denver)' },
    { ticker: 'KXNHLGAME-26FEB01BOSTB-TB', side: 'no', contracts: 22, name: 'Boston at Tampa Bay (bet Tampa)' },
  ];

  let totalCost = 0;
  const results: { name: string; success: boolean; orderId?: string; cost?: number; error?: string }[] = [];

  for (const trade of trades) {
    try {
      // Get current market prices
      const marketResp = await marketApi.getMarket(trade.ticker);
      const m = marketResp.data.market as any;

      if (m.status !== 'open' && m.status !== 'active') {
        console.log('SKIP: ' + trade.name + ' - Market not tradable (status: ' + m.status + ')');
        results.push({ name: trade.name, success: false, error: 'Market not tradable' });
        continue;
      }

      const price = trade.side === 'no' ? m.no_ask : m.yes_ask;
      const cost = trade.contracts * price / 100;

      console.log('Placing: ' + trade.name);
      console.log('  Ticker: ' + trade.ticker);
      console.log('  Action: BUY ' + trade.contracts + ' ' + trade.side.toUpperCase() + ' @ ' + price + '¢');
      console.log('  Est. Cost: $' + cost.toFixed(2));

      // Create the order - use limit order at current ask price
      const orderRequest: CreateOrderRequest = {
        ticker: trade.ticker,
        side: trade.side === 'no' ? CreateOrderRequestSideEnum.No : CreateOrderRequestSideEnum.Yes,
        action: CreateOrderRequestActionEnum.Buy,
        type: CreateOrderRequestTypeEnum.Limit,
        count: trade.contracts,
        no_price: trade.side === 'no' ? price : undefined,
        yes_price: trade.side === 'yes' ? price : undefined
      };

      const result = await ordersApi.createOrder(orderRequest);
      const order = result.data.order as any;

      console.log('  SUCCESS! Order ID: ' + order?.order_id);
      console.log('');

      totalCost += cost;
      results.push({ name: trade.name, success: true, orderId: order?.order_id, cost });

    } catch (err: any) {
      console.log('  ERROR: ' + (err.message || 'Unknown error'));
      if (err.response?.data) {
        console.log('  Details: ' + JSON.stringify(err.response.data));
      }
      console.log('');
      results.push({ name: trade.name, success: false, error: err.message });
    }
  }

  // Check final balance
  const endBalance = await portfolioApi.getBalance();
  const finalCash = (endBalance.data.balance || 0) / 100;

  console.log('='.repeat(60));
  console.log('  SUMMARY');
  console.log('='.repeat(60));
  console.log('');

  for (const r of results) {
    if (r.success) {
      console.log('✓ ' + r.name + ' - $' + r.cost?.toFixed(2));
    } else {
      console.log('✗ ' + r.name + ' - ' + r.error);
    }
  }

  console.log('');
  console.log('Remaining cash: $' + finalCash.toFixed(2));
  console.log('='.repeat(60));
}

placeTrades().catch(console.error);
