/**
 * Chainlink BTC price client using RTDS (Real-Time Data Socket)
 * Documentation: https://docs.polymarket.com/developers/RTDS/RTDS-crypto-prices
 */

import WebSocket from "ws";
import { logInfo, logError, logWarn, logDebug } from "../utils/logger";
import type { RTDSMessage, ChainlinkPricePayload } from "../types";

const RTDS_URL = "wss://ws-live-data.polymarket.com";
const PING_INTERVAL_MS = 5000; // Send PING every 5 seconds

export class ChainlinkClient {
  private ws: WebSocket | null = null;
  private pingInterval: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private currentPrice: number | null = null;
  private priceCallbacks: Set<(price: number) => void> = new Set();
  private isConnected: boolean = false;

  /**
   * Subscribe to BTC/USD price updates
   */
  connect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      logWarn("Chainlink WebSocket already connected");
      return;
    }

    logInfo("Connecting to Chainlink RTDS WebSocket...");
    this.ws = new WebSocket(RTDS_URL);

    this.ws.on("open", () => {
      logInfo("Chainlink WebSocket connected");
      this.isConnected = true;
      this.subscribeToBtcPrice();
      this.startPingInterval();
    });

    this.ws.on("message", (data: WebSocket.Data) => {
      try {
        const message = JSON.parse(data.toString()) as RTDSMessage;
        this.handleMessage(message);
      } catch (error) {
        logError("Failed to parse Chainlink WebSocket message:", error);
      }
    });

    this.ws.on("error", (error) => {
      logError("Chainlink WebSocket error:", error);
    });

    this.ws.on("close", (code, reason) => {
      logWarn(`Chainlink WebSocket closed (code: ${code}, reason: ${reason.toString()})`);
      this.isConnected = false;
      this.stopPingInterval();
      this.reconnect();
    });
  }

  /**
   * Subscribe to BTC/USD price feed
   */
  private subscribeToBtcPrice(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      logWarn("Cannot subscribe: WebSocket not connected");
      return;
    }

    const subscription = {
      action: "subscribe",
      subscriptions: [
        {
          topic: "crypto_prices_chainlink",
          type: "*",
          filters: JSON.stringify({ symbol: "btc/usd" }),
        },
      ],
    };

    this.ws.send(JSON.stringify(subscription));
    logInfo("Subscribed to Chainlink BTC/USD price feed");
  }

  /**
   * Handle incoming RTDS messages
   */
  private handleMessage(message: RTDSMessage): void {
    if (message.topic === "crypto_prices_chainlink") {
      const payload = message.payload as ChainlinkPricePayload;
      if (payload.symbol === "btc/usd" && typeof payload.value === "number") {
        this.currentPrice = payload.value;
        logDebug(`BTC price update: $${payload.value.toFixed(2)}`);
        
        // Notify all callbacks
        for (const callback of this.priceCallbacks) {
          try {
            callback(payload.value);
          } catch (error) {
            logError("Error in BTC price callback:", error);
          }
        }
      }
    }
  }

  /**
   * Start PING interval to keep connection alive
   */
  private startPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }

    this.pingInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ action: "ping" }));
          logDebug("Sent PING to Chainlink WebSocket");
        } catch (error) {
          logError("Failed to send PING:", error);
        }
      }
    }, PING_INTERVAL_MS);
  }

  /**
   * Stop PING interval
   */
  private stopPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  /**
   * Reconnect with exponential backoff
   */
  private reconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectTimer = setTimeout(() => {
      logInfo("Reconnecting to Chainlink WebSocket...");
      this.connect();
    }, 5000);
  }

  /**
   * Get current BTC price (cached)
   */
  getCurrentPrice(): number | null {
    return this.currentPrice;
  }

  /**
   * Get Chainlink BTC/USD price at specific timestamp
   * Tries Chainlink Data Streams API first, falls back to current price if recent
   */
  async getPriceAtTimestamp(timestamp: number): Promise<number | null> {
    try {
      // Method 1: Try Chainlink Data Streams API
      try {
        const streamsUrl = `https://data.chain.link/streams/btc-usd/reports?timestamp=${timestamp}`;
        const response = await fetch(streamsUrl, {
          headers: {
            Accept: "application/json",
            "User-Agent": "PolymarketRealtimeLogger/1.0",
          },
        });

        if (response.ok) {
          const contentType = response.headers.get("content-type");
          if (contentType && contentType.includes("application/json")) {
            const data = (await response.json()) as {
              reports?: Array<{ timestamp: string; price: number }>;
              price?: number;
              [key: string]: unknown;
            };

            if (typeof data.price === "number") {
              return data.price;
            }

            if (Array.isArray(data.reports) && data.reports.length > 0) {
              const targetMs = timestamp * 1000;
              const closest = data.reports.reduce((best, current) => {
                const bestTs = new Date(best.timestamp).getTime();
                const currentTs = new Date(current.timestamp).getTime();
                return Math.abs(currentTs - targetMs) < Math.abs(bestTs - targetMs)
                  ? current
                  : best;
              });

              if (closest.price) {
                return closest.price;
              }
            }
          }
        }
      } catch (err) {
        logDebug(`Chainlink Data Streams failed: ${err}`);
      }

      // Method 2: If timestamp is very recent (< 5 minutes), use current price
      const now = Math.floor(Date.now() / 1000);
      if (Math.abs(timestamp - now) < 300 && this.currentPrice !== null) {
        logDebug("Using current price for recent timestamp");
        return this.currentPrice;
      }

      return null;
    } catch (error) {
      logError("Failed to get price at timestamp:", error);
      return null;
    }
  }

  /**
   * Register callback for price updates
   */
  onPriceUpdate(callback: (price: number) => void): void {
    this.priceCallbacks.add(callback);
  }

  /**
   * Unregister callback
   */
  offPriceUpdate(callback: (price: number) => void): void {
    this.priceCallbacks.delete(callback);
  }

  /**
   * Disconnect
   */
  disconnect(): void {
    this.stopPingInterval();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
    logInfo("Chainlink WebSocket disconnected");
  }
}
