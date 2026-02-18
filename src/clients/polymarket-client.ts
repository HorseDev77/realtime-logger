/**
 * Polymarket client for fetching market events and token IDs
 * Uses Gamma API for market discovery
 */

import { logInfo, logError, logDebug } from "../utils/logger";

const GAMMA_EVENTS_URL = "https://gamma-api.polymarket.com/events";
const BTC_5M_SLUG_PREFIX = "btc-updown-5m-";
const BTC_15M_SLUG_PREFIX = "btc-updown-15m-";

export interface GammaEvent {
  id: string;
  slug: string;
  title: string;
  startDate: string;
  endDate: string;
  markets: Array<{
    id: string;
    clobTokenIds: string;
    eventStartTime?: string;
    startDate?: string;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
}

export interface MarketTokens {
  upTokenId: string;
  downTokenId: string;
}

export class PolymarketClient {
  /**
   * Fetch JSON from URL with retry logic
   */
  private async fetchJson<T>(url: string): Promise<T> {
    const maxAttempts = 3;
    const delays = [0, 1000, 2000];

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "PolymarketRealtimeLogger/1.0",
          },
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        return (await response.json()) as T;
      } catch (error) {
        if (attempt === maxAttempts - 1) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt + 1]));
      }
    }

    throw new Error("Failed to fetch after retries");
  }

  /**
   * Get current 5-minute window timestamp
   */
  getCurrent5mWindowTs(): number {
    const WINDOW_SECONDS = 5 * 60;
    return Math.floor(Date.now() / 1000 / WINDOW_SECONDS) * WINDOW_SECONDS;
  }

  /**
   * Get current 15-minute window timestamp
   */
  getCurrent15mWindowTs(): number {
    const WINDOW_SECONDS = 15 * 60;
    return Math.floor(Date.now() / 1000 / WINDOW_SECONDS) * WINDOW_SECONDS;
  }

  /**
   * Fetch BTC 5m event by slug (window timestamp)
   */
  async getBtc5mEventBySlugTs(slugTs: number): Promise<GammaEvent | null> {
    const slug = `${BTC_5M_SLUG_PREFIX}${slugTs}`;
    const url = `${GAMMA_EVENTS_URL}?slug=${encodeURIComponent(slug)}`;
    try {
      const data = await this.fetchJson<GammaEvent[]>(url);
      if (Array.isArray(data) && data.length > 0) {
        return data[0];
      }
      return null;
    } catch (error) {
      logError("Failed to fetch BTC 5m event:", error);
      return null;
    }
  }

  /**
   * Fetch BTC 15m event by slug (window timestamp)
   */
  async getBtc15mEventBySlugTs(slugTs: number): Promise<GammaEvent | null> {
    const slug = `${BTC_15M_SLUG_PREFIX}${slugTs}`;
    const url = `${GAMMA_EVENTS_URL}?slug=${encodeURIComponent(slug)}`;
    try {
      const data = await this.fetchJson<GammaEvent[]>(url);
      if (Array.isArray(data) && data.length > 0) {
        return data[0];
      }
      return null;
    } catch (error) {
      logError("Failed to fetch BTC 15m event:", error);
      return null;
    }
  }

  /**
   * Get market token IDs from event
   */
  getMarketTokens(event: GammaEvent): MarketTokens | null {
    const markets = event.markets || [];
    if (markets.length === 0) return null;

    const m = markets[0];
    const raw = m.clobTokenIds;
    if (!raw) return null;

    try {
      const ids = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (Array.isArray(ids) && ids.length >= 2) {
        return {
          upTokenId: ids[0],
          downTokenId: ids[1],
        };
      }
    } catch (error) {
      logError("Failed to parse token IDs:", error);
    }
    return null;
  }

  /**
   * Extract market start timestamp from event
   */
  getMarketStartTimestamp(event: GammaEvent): number | null {
    const markets = event.markets || [];

    for (const market of markets) {
      if (market?.eventStartTime) {
        const ts = Math.floor(new Date(market.eventStartTime).getTime() / 1000);
        return ts;
      }
      if (market?.startDate) {
        const ts = Math.floor(new Date(market.startDate).getTime() / 1000);
        return ts;
      }
    }

    if (event.startDate) {
      const ts = Math.floor(new Date(event.startDate).getTime() / 1000);
      return ts;
    }

    return null;
  }
}
