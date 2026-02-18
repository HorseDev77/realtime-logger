/**
 * Log manager - handles periodic writing and finalization of market logs
 */

import { logInfo, logError } from "../utils/logger";
import { MarketTracker } from "./market-tracker";
import { FileWriter } from "./file-writer";
import type { MarketData } from "../types";

export class LogManager {
  private tracker: MarketTracker;
  private fileWriter: FileWriter;
  private writeInterval: NodeJS.Timeout | null = null;
  private finalizeCheckInterval: NodeJS.Timeout | null = null;
  private readonly WRITE_INTERVAL_MS = 1000; // Write every 1 second (to match logging interval)
  private readonly FINALIZE_CHECK_INTERVAL_MS = 1000; // Check every second for ended markets

  constructor(tracker: MarketTracker, fileWriter: FileWriter) {
    this.tracker = tracker;
    this.fileWriter = fileWriter;
  }

  /**
   * Start log manager
   */
  start(): void {
    logInfo("Starting log manager...");

    // Periodically write/update logs
    this.writeInterval = setInterval(() => {
      this.writeAllMarkets();
    }, this.WRITE_INTERVAL_MS);

    // Check for ended markets and finalize them
    this.finalizeCheckInterval = setInterval(() => {
      this.checkAndFinalizeMarkets();
    }, this.FINALIZE_CHECK_INTERVAL_MS);
  }

  /**
   * Write all active markets to files
   */
  private async writeAllMarkets(): Promise<void> {
    const markets = this.tracker.getAllMarkets();
    
    for (const market of markets) {
      try {
        // Update existing log file with latest data
        await this.fileWriter.updateMarketLog(market);
      } catch (error) {
        logError(`Failed to write market ${market.marketId}:`, error);
      }
    }
  }

  /**
   * Check for ended markets and finalize them
   */
  private async checkAndFinalizeMarkets(): Promise<void> {
    const now = Math.floor(Date.now() / 1000);
    const markets = this.tracker.getAllMarkets();

    for (const market of markets) {
      // Check if market has ended
      if (now >= market.endTime) {
        // Finalize the market
        this.tracker.finalizeMarket(market.marketId);

        // Write final log
        const finalizedMarket = this.tracker.getMarket(market.marketId);
        if (finalizedMarket) {
          try {
            await this.fileWriter.writeMarketLog(finalizedMarket);
            logInfo(`Finalized and written market log: ${market.marketId}`);
          } catch (error) {
            logError(`Failed to write finalized market log:`, error);
          }
        }
      }
    }
  }

  /**
   * Stop log manager
   */
  stop(): void {
    if (this.writeInterval) {
      clearInterval(this.writeInterval);
      this.writeInterval = null;
    }

    if (this.finalizeCheckInterval) {
      clearInterval(this.finalizeCheckInterval);
      this.finalizeCheckInterval = null;
    }

    // Write all markets one final time
    this.writeAllMarkets().catch((error) => {
      logError("Error writing final logs:", error);
    });

    logInfo("Log manager stopped");
  }
}
