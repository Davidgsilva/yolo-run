import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

dotenv.config();

// Load Kalshi credentials from api-key file
const apiKeyPath = path.join(__dirname, '..', 'api-key');
const apiKeyFile = fs.readFileSync(apiKeyPath, 'utf-8');
const lines = apiKeyFile.split('\n');

export const config = {
  // Kalshi API
  kalshi: {
    apiKeyId: lines[0].trim(),
    privateKeyPem: lines.slice(2).join('\n').trim(),
    basePath: 'https://api.elections.kalshi.com/trade-api/v2'
  },

  // OpenAI API
  openai: {
    apiKey: process.env.OPENAI_API_KEY || ''
  },

  // Trading parameters
  trading: {
    bankroll: 75, // $75 starting bankroll (middle of $50-100 range)
    maxPositionPct: 0.10, // Max 10% of bankroll per trade
    minEdge: 0.15, // Only trade with >15% edge
    minVolume: 100, // Min $100 volume for liquidity (relaxed)
    maxSpread: 0.30 // Max 30% bid-ask spread (relaxed for small markets)
  }
};

// Validate config
if (!config.openai.apiKey) {
  console.error('Warning: OPENAI_API_KEY not set in .env file');
}
