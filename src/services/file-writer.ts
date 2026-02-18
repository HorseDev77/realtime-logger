/**
 * File writer for market logs
 * Stores logs in 5_min/ and 15_min/ folders
 * File format: starttime_endtime_btc5min.json or starttime_endtime_btc15min.json
 */

import * as fs from "fs";
import * as path from "path";
import { logInfo, logError } from "../utils/logger";
import type { MarketData, MarketLogEntry, MarketType } from "../types";

export class FileWriter {
  private baseDir: string;

  constructor(baseDir: string = "./logs") {
    this.baseDir = baseDir;
    this.ensureDirectories();
  }

  /**
   * Ensure directories exist
   */
  private ensureDirectories(): void {
    const dirs = [
      path.join(this.baseDir, "5_min"),
      path.join(this.baseDir, "15_min"),
    ];

    for (const dir of dirs) {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        logInfo(`Created directory: ${dir}`);
      }
    }
  }

  /**
   * Format timestamp for filename
   * Format: MM-DD-HH-mm (month-day-hour-minute)
   */
  private formatTimestampForFilename(timestamp: number): string {
    const date = new Date(timestamp * 1000);
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    const day = String(date.getUTCDate()).padStart(2, "0");
    const hour = String(date.getUTCHours()).padStart(2, "0");
    const minute = String(date.getUTCMinutes()).padStart(2, "0");
    return `${month}-${day}-${hour}-${minute}`;
  }

  /**
   * Generate filename
   */
  private generateFilename(market: MarketData): string {
    const startTimeStr = this.formatTimestampForFilename(market.startTime);
    const endTimeStr = this.formatTimestampForFilename(market.endTime);
    const marketTypeStr = market.marketType === "5m" ? "btc5min" : "btc15min";
    return `${startTimeStr}_${endTimeStr}_${marketTypeStr}.json`;
  }

  /**
   * Get directory for market type
   */
  private getDirectory(marketType: MarketType): string {
    return path.join(this.baseDir, marketType === "5m" ? "5_min" : "15_min");
  }

  /**
   * Convert MarketData to MarketLogEntry format
   */
  private convertToLogEntry(market: MarketData): MarketLogEntry {
    return {
      market_id: market.marketId,
      market_start_btc_price: market.startBtcPrice || 0,
      market_end_btc_price: market.endBtcPrice,
      history: {
        up: market.history.up,
        down: market.history.down,
      },
    };
  }

  /**
   * Write market log to file
   */
  async writeMarketLog(market: MarketData): Promise<void> {
    try {
      const logEntry = this.convertToLogEntry(market);
      const filename = this.generateFilename(market);
      const dir = this.getDirectory(market.marketType);
      const filepath = path.join(dir, filename);

      // Write JSON with pretty formatting
      const jsonContent = JSON.stringify(logEntry, null, 2);
      fs.writeFileSync(filepath, jsonContent, "utf8");

      logInfo(`Written market log: ${filepath}`);
      logInfo(`  Market ID: ${market.marketId}`);
      logInfo(`  Start BTC Price: $${market.startBtcPrice?.toFixed(2) || "N/A"}`);
      logInfo(`  End BTC Price: $${market.endBtcPrice?.toFixed(2) || "N/A"}`);
      logInfo(`  UP history entries: ${market.history.up.length}`);
      logInfo(`  DOWN history entries: ${market.history.down.length}`);
    } catch (error) {
      logError(`Failed to write market log for ${market.marketId}:`, error);
      throw error;
    }
  }

  /**
   * Update existing log file (for real-time updates)
   */
  async updateMarketLog(market: MarketData): Promise<void> {
    try {
      const logEntry = this.convertToLogEntry(market);
      const filename = this.generateFilename(market);
      const dir = this.getDirectory(market.marketType);
      const filepath = path.join(dir, filename);

      // Write JSON with pretty formatting
      const jsonContent = JSON.stringify(logEntry, null, 2);
      fs.writeFileSync(filepath, jsonContent, "utf8");
    } catch (error) {
      logError(`Failed to update market log for ${market.marketId}:`, error);
    }
  }
}
