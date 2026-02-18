/**
 * Market tracker - manages active markets and their data
 */

import { logInfo, logError, logWarn } from "../utils/logger";
import type { MarketData, PriceHistoryEntry, MarketType } from "../types";
import { PolymarketClient } from "../clients/polymarket-client";
import { CLOBWebSocketClient, PriceUpdate } from "../clients/clob-websocket";
import { ChainlinkClient } from "../clients/chainlink-client";

export class MarketTracker {
  private polymarketClient: PolymarketClient;
  private clobClient: CLOBWebSocketClient;
  private chainlinkClient: ChainlinkClient;
  private markets: Map<string, MarketData> = new Map();
  private marketCheckInterval: NodeJS.Timeout | null = null;
  private marketLogIntervals: Map<string, NodeJS.Timeout> = new Map();

  constructor(
    polymarketClient: PolymarketClient,
    clobClient: CLOBWebSocketClient,
    chainlinkClient: ChainlinkClient
  ) {
    this.polymarketClient = polymarketClient;
    this.clobClient = clobClient;
    this.chainlinkClient = chainlinkClient;

    // Subscribe to BTC price updates
    this.chainlinkClient.onPriceUpdate((price) => {
      // Update all active markets with current BTC price
      // This will be used when logging price history entries
    });
  }

  /**
   * Start tracking markets
   */
  start(): void {
    logInfo("Starting market tracker...");
    
    // Check for new markets every 30 seconds
    this.marketCheckInterval = setInterval(() => {
      this.checkAndInitializeMarkets();
    }, 30000);

    // Initial check
    this.checkAndInitializeMarkets();
  }

  /**
   * Check for new markets and initialize them
   */
  private async checkAndInitializeMarkets(): Promise<void> {
    try {
      // Check 5m market
      const window5m = this.polymarketClient.getCurrent5mWindowTs();
      await this.initializeMarket("5m", window5m);

      // Check 15m market
      const window15m = this.polymarketClient.getCurrent15mWindowTs();
      await this.initializeMarket("15m", window15m);
    } catch (error) {
      logError("Error checking markets:", error);
    }
  }

  /**
   * Initialize a market if not already tracked
   */
  private async initializeMarket(marketType: MarketType, windowTs: number): Promise<void> {
    const event =
      marketType === "5m"
        ? await this.polymarketClient.getBtc5mEventBySlugTs(windowTs)
        : await this.polymarketClient.getBtc15mEventBySlugTs(windowTs);

    if (!event) {
      logWarn(`${marketType} market not found for window ${windowTs}`);
      return;
    }

    const marketId = event.id;
    
    // Skip if already tracking
    if (this.markets.has(marketId)) {
      return;
    }

    const tokens = this.polymarketClient.getMarketTokens(event);
    if (!tokens) {
      logWarn(`${marketType} market tokens not found`);
      return;
    }

    const startTimestamp = this.polymarketClient.getMarketStartTimestamp(event);
    if (!startTimestamp) {
      logWarn(`${marketType} market start timestamp not found`);
      return;
    }

    const endTime = Math.floor(new Date(event.endDate).getTime() / 1000);
    
    // Try to get BTC price at market start time, fallback to current price
    let startBtcPrice = await this.chainlinkClient.getPriceAtTimestamp(startTimestamp);
    if (startBtcPrice === null) {
      startBtcPrice = this.chainlinkClient.getCurrentPrice();
      logWarn(`Using current BTC price for ${marketType} market start (historical fetch failed)`);
    }

    const marketData: MarketData = {
      marketId,
      marketType,
      startTime: startTimestamp,
      endTime,
      startBtcPrice,
      endBtcPrice: null,
      upTokenId: tokens.upTokenId,
      downTokenId: tokens.downTokenId,
      upPrice: null,
      downPrice: null,
      history: {
        up: [],
        down: [],
      },
    };

    this.markets.set(marketId, marketData);
    logInfo(`Initialized ${marketType} market ${marketId} (start: ${new Date(startTimestamp * 1000).toISOString()})`);

    // Subscribe to price updates
    this.subscribeToMarketUpdates(marketData);

    // Start 1-second interval logging for this market
    this.startMarketLogging(marketId);
  }

  /**
   * Subscribe to price updates for a market
   */
  private subscribeToMarketUpdates(market: MarketData): void {
    // Subscribe to UP token
    this.clobClient.onPriceUpdate(market.upTokenId, (update: PriceUpdate) => {
      this.handlePriceUpdate(market.marketId, "up", update);
    });

    // Subscribe to DOWN token
    this.clobClient.onPriceUpdate(market.downTokenId, (update: PriceUpdate) => {
      this.handlePriceUpdate(market.marketId, "down", update);
    });
  }

  /**
   * Handle price update from WebSocket
   * Only updates the current price, doesn't log to history
   * History is logged at 1-second intervals
   */
  private handlePriceUpdate(marketId: string, side: "up" | "down", update: PriceUpdate): void {
    const market = this.markets.get(marketId);
    if (!market) {
      return;
    }

    // Update current price (will be logged at next 1-second interval)
    if (side === "up") {
      market.upPrice = update.price;
    } else {
      market.downPrice = update.price;
    }
  }

  /**
   * Start 1-second interval logging for a market
   */
  private startMarketLogging(marketId: string): void {
    const market = this.markets.get(marketId);
    if (!market) {
      return;
    }

    // Clear any existing interval
    const existingInterval = this.marketLogIntervals.get(marketId);
    if (existingInterval) {
      clearInterval(existingInterval);
    }

    // Start 1-second interval logging
    const interval = setInterval(() => {
      this.logMarketSnapshot(marketId);
    }, 1000); // Log every 1 second

    this.marketLogIntervals.set(marketId, interval);
  }

  /**
   * Log market snapshot at current time (1-second interval)
   */
  private logMarketSnapshot(marketId: string): void {
    const market = this.markets.get(marketId);
    if (!market) {
      return;
    }

    // Check if market has ended
    const now = Math.floor(Date.now() / 1000);
    if (now >= market.endTime) {
      // Stop logging for this market
      const interval = this.marketLogIntervals.get(marketId);
      if (interval) {
        clearInterval(interval);
        this.marketLogIntervals.delete(marketId);
      }
      return;
    }

    // Get current BTC price
    const btcPrice = this.chainlinkClient.getCurrentPrice();
    if (!btcPrice) {
      logWarn(`BTC price not available for market ${marketId}, skipping snapshot`);
      return;
    }

    // Calculate time since market start (in seconds)
    const timeSinceStart = Math.floor(now - market.startTime);

    // Log UP token if price is available
    if (market.upPrice !== null) {
      const upEntry: PriceHistoryEntry = {
        price: market.upPrice,
        time: timeSinceStart,
        btc_price: btcPrice,
      };
      market.history.up.push(upEntry);
    }

    // Log DOWN token if price is available
    if (market.downPrice !== null) {
      const downEntry: PriceHistoryEntry = {
        price: market.downPrice,
        time: timeSinceStart,
        btc_price: btcPrice,
      };
      market.history.down.push(downEntry);
    }
  }

  /**
   * Get market data
   */
  getMarket(marketId: string): MarketData | undefined {
    return this.markets.get(marketId);
  }

  /**
   * Get all markets
   */
  getAllMarkets(): MarketData[] {
    return Array.from(this.markets.values());
  }

  /**
   * Get markets by type
   */
  getMarketsByType(marketType: MarketType): MarketData[] {
    return Array.from(this.markets.values()).filter((m) => m.marketType === marketType);
  }

  /**
   * Finalize market (called when market ends)
   */
  finalizeMarket(marketId: string): void {
    const market = this.markets.get(marketId);
    if (!market) {
      return;
    }

    // Stop 1-second interval logging
    const interval = this.marketLogIntervals.get(marketId);
    if (interval) {
      clearInterval(interval);
      this.marketLogIntervals.delete(marketId);
    }

    // Set end BTC price
    market.endBtcPrice = this.chainlinkClient.getCurrentPrice();

    // Unsubscribe from price updates
    this.clobClient.offPriceUpdate(market.upTokenId);
    this.clobClient.offPriceUpdate(market.downTokenId);

    logInfo(`Finalized market ${marketId} (${market.history.up.length} UP entries, ${market.history.down.length} DOWN entries)`);
  }

  /**
   * Stop tracking
   */
  stop(): void {
    if (this.marketCheckInterval) {
      clearInterval(this.marketCheckInterval);
      this.marketCheckInterval = null;
    }

    // Stop all market logging intervals
    for (const interval of this.marketLogIntervals.values()) {
      clearInterval(interval);
    }
    this.marketLogIntervals.clear();

    // Unsubscribe from all markets
    for (const market of this.markets.values()) {
      this.clobClient.offPriceUpdate(market.upTokenId);
      this.clobClient.offPriceUpdate(market.downTokenId);
    }

    this.markets.clear();
    logInfo("Market tracker stopped");
  }
}
