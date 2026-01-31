import WebSocket from 'ws';
import crypto from 'crypto';
import { config } from '../config';
import { EventEmitter } from 'events';

export interface TickerUpdate {
  type: 'ticker';
  market_ticker: string;
  yes_bid: number;
  yes_ask: number;
  no_bid: number;
  no_ask: number;
  volume: number;
  open_interest: number;
  timestamp: string;
}

export interface TradeUpdate {
  type: 'trade';
  market_ticker: string;
  side: 'yes' | 'no';
  price: number;
  count: number;
  timestamp: string;
}

export interface OrderbookUpdate {
  type: 'orderbook';
  market_ticker: string;
  yes: [number, number][]; // [price, quantity][]
  no: [number, number][];
  timestamp: string;
}

export class KalshiWebSocket extends EventEmitter {
  private ws: WebSocket | null = null;
  private subscriptions: Map<string, Set<string>> = new Map();
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private pingInterval: NodeJS.Timeout | null = null;

  constructor() {
    super();
  }

  /**
   * Generate authentication signature for WebSocket
   */
  private generateSignature(timestamp: number, method: string, path: string): string {
    const message = `${timestamp}${method}${path}`;
    const privateKey = crypto.createPrivateKey(config.kalshi.privateKeyPem);

    const signature = crypto.sign('sha256', Buffer.from(message), {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_PSS_PADDING,
      saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST
    });

    return signature.toString('base64');
  }

  /**
   * Connect to Kalshi WebSocket
   */
  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timestamp = Math.floor(Date.now() / 1000);
      const method = 'GET';
      const path = '/trade-api/ws/v2';

      const signature = this.generateSignature(timestamp, method, path);

      const wsUrl = 'wss://api.elections.kalshi.com/trade-api/ws/v2';

      this.ws = new WebSocket(wsUrl, {
        headers: {
          'KALSHI-ACCESS-KEY': config.kalshi.apiKeyId,
          'KALSHI-ACCESS-SIGNATURE': signature,
          'KALSHI-ACCESS-TIMESTAMP': timestamp.toString()
        }
      });

      this.ws.on('open', () => {
        console.log('WebSocket connected to Kalshi');
        this.reconnectAttempts = 0;
        this.startPingInterval();
        resolve();
      });

      this.ws.on('message', (data: WebSocket.Data) => {
        try {
          const message = JSON.parse(data.toString());
          this.handleMessage(message);
        } catch (e) {
          console.error('Failed to parse WebSocket message:', e);
        }
      });

      this.ws.on('error', (error) => {
        console.error('WebSocket error:', error.message);
        this.emit('error', error);
      });

      this.ws.on('close', (code, reason) => {
        console.log(`WebSocket closed: ${code} - ${reason}`);
        this.stopPingInterval();
        this.handleReconnect();
      });

      setTimeout(() => {
        if (this.ws?.readyState !== WebSocket.OPEN) {
          reject(new Error('WebSocket connection timeout'));
        }
      }, 10000);
    });
  }

  /**
   * Handle incoming messages
   */
  private handleMessage(message: any): void {
    const { type, msg } = message;

    switch (type) {
      case 'ticker':
        this.emit('ticker', msg as TickerUpdate);
        break;
      case 'trade':
        this.emit('trade', msg as TradeUpdate);
        break;
      case 'orderbook_snapshot':
      case 'orderbook_delta':
        this.emit('orderbook', msg as OrderbookUpdate);
        break;
      case 'subscribed':
        console.log('Subscribed:', msg);
        break;
      case 'error':
        console.error('WebSocket error message:', msg);
        this.emit('error', new Error(msg.message || 'Unknown error'));
        break;
      default:
        this.emit('message', message);
    }
  }

  /**
   * Subscribe to a channel for specific markets
   */
  subscribe(channel: string, marketTickers: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket not connected');
    }

    const command = {
      id: Date.now(),
      cmd: 'subscribe',
      params: {
        channels: [channel],
        market_tickers: marketTickers
      }
    };

    this.ws.send(JSON.stringify(command));

    // Track subscriptions
    if (!this.subscriptions.has(channel)) {
      this.subscriptions.set(channel, new Set());
    }
    marketTickers.forEach(t => this.subscriptions.get(channel)!.add(t));
  }

  /**
   * Unsubscribe from a channel
   */
  unsubscribe(channel: string, marketTickers?: string[]): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const command = {
      id: Date.now(),
      cmd: 'unsubscribe',
      params: {
        channels: [channel],
        market_tickers: marketTickers
      }
    };

    this.ws.send(JSON.stringify(command));
  }

  /**
   * Keep connection alive with pings
   */
  private startPingInterval(): void {
    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.ping();
      }
    }, 30000);
  }

  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  /**
   * Handle reconnection
   */
  private handleReconnect(): void {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
      console.log(`Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})...`);

      setTimeout(() => {
        this.connect().catch(console.error);
      }, delay);
    } else {
      console.error('Max reconnection attempts reached');
      this.emit('disconnected');
    }
  }

  /**
   * Close connection
   */
  close(): void {
    this.stopPingInterval();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  /**
   * Check if connected
   */
  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }
}

// Export singleton instance
export const kalshiWs = new KalshiWebSocket();
