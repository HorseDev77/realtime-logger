/**
 * Type definitions for real-time market data logger
 */

export type MarketType = "5m" | "15m";

export interface MarketLogEntry {
  market_id: string;
  market_start_btc_price: number;
  market_end_btc_price: number | null;
  history: {
    up: PriceHistoryEntry[];
    down: PriceHistoryEntry[];
  };
}

export interface PriceHistoryEntry {
  price: number;
  time: number; // seconds since market start
  btc_price: number;
}

export interface MarketData {
  marketId: string;
  marketType: MarketType;
  startTime: number; // Unix timestamp
  endTime: number; // Unix timestamp
  startBtcPrice: number | null;
  endBtcPrice: number | null;
  upTokenId: string;
  downTokenId: string;
  upPrice: number | null;
  downPrice: number | null;
  history: {
    up: PriceHistoryEntry[];
    down: PriceHistoryEntry[];
  };
}

export interface RTDSMessage {
  topic: string;
  type: string;
  timestamp: number;
  payload: unknown;
}

export interface ChainlinkPricePayload {
  symbol: string;
  timestamp: number;
  value: number;
}

export interface CLOBPriceUpdate {
  asset_id: string;
  best_bid: string;
  best_ask: string;
  price?: string;
  side?: string;
}
