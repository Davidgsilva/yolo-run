/**
 * Simple file-based cache for research results
 */

import * as fs from 'fs';
import * as path from 'path';

const CACHE_DIR = path.join(process.cwd(), '.cache');
const CACHE_TTL = 60 * 60 * 1000; // 1 hour default

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl: number;
}

// Ensure cache directory exists
function ensureCacheDir(): void {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

/**
 * Get cached data if valid
 */
export function getCache<T>(key: string): T | null {
  ensureCacheDir();

  const filePath = path.join(CACHE_DIR, `${key}.json`);

  if (!fs.existsSync(filePath)) {
    return null;
  }

  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const entry: CacheEntry<T> = JSON.parse(content);

    if (Date.now() - entry.timestamp > entry.ttl) {
      // Cache expired
      fs.unlinkSync(filePath);
      return null;
    }

    return entry.data;
  } catch {
    return null;
  }
}

/**
 * Set cache data
 */
export function setCache<T>(key: string, data: T, ttl: number = CACHE_TTL): void {
  ensureCacheDir();

  const entry: CacheEntry<T> = {
    data,
    timestamp: Date.now(),
    ttl
  };

  const filePath = path.join(CACHE_DIR, `${key}.json`);
  fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
}

/**
 * Clear all cache
 */
export function clearCache(): void {
  if (fs.existsSync(CACHE_DIR)) {
    const files = fs.readdirSync(CACHE_DIR);
    for (const file of files) {
      fs.unlinkSync(path.join(CACHE_DIR, file));
    }
  }
}

/**
 * Generate a cache key from market ticker
 */
export function marketCacheKey(ticker: string): string {
  // Sanitize ticker for filesystem
  return ticker.replace(/[^a-zA-Z0-9-]/g, '_');
}
