/**
 * CLOB WebSocket client for real-time market token prices
 * Documentation: https://docs.polymarket.com/developers/CLOB/websocket/wss-overview
 * Uses Market Channel for price updates (not orderbook)
 */

import WebSocket from "ws";
import { logInfo, logError, logWarn, logDebug } from "../utils/logger";
import type { CLOBPriceUpdate } from "../types";

const CLOB_WS_URL = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
const PING_INTERVAL_MS = 30000; // Send PING every 30 seconds

export interface PriceUpdate {
  assetId: string;
  price: number;
  bestBid: number;
  bestAsk: number;
  timestamp: number;
}

export class CLOBWebSocketClient {
  private ws: WebSocket | null = null;
  private pingInterval: NodeJS.Timeout | null = null;
  private pongCheckInterval: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private lastPongTime: number = 0;
  private subscriptions: Set<string> = new Set();
  private priceHandlers: Map<string, (update: PriceUpdate) => void> = new Map();
  private isConnected: boolean = false;

  /**
   * Connect to CLOB WebSocket
   */
  connect(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      logWarn("CLOB WebSocket already connected");
      return;
    }

    logInfo("Connecting to CLOB WebSocket...");
    this.ws = new WebSocket(CLOB_WS_URL);

    this.ws.on("open", () => {
      logInfo("CLOB WebSocket connected");
      this.isConnected = true;
      this.lastPongTime = Date.now();
      this.startPingInterval();
      // Re-subscribe to all previous subscriptions
      for (const assetId of this.subscriptions) {
        this.subscribe(assetId);
      }
    });

    this.ws.on("message", (data: WebSocket.Data) => {
      try {
        const rawMessage = data.toString().trim();
        
        // Handle non-JSON messages (like "INVALID OPERATION" or "pong")
        if (rawMessage === "pong") {
          this.lastPongTime = Date.now();
          logDebug("Received PONG from CLOB WebSocket");
          return;
        }

        if (!rawMessage.startsWith("{") && !rawMessage.startsWith("[")) {
          logWarn(`Received non-JSON message from CLOB WebSocket: ${rawMessage}`);
          return;
        }

        const parsed = JSON.parse(rawMessage);
        
        // Handle array of messages
        if (Array.isArray(parsed)) {
          for (const message of parsed) {
            this.handleMessage(message);
          }
        } else {
          this.handleMessage(parsed);
        }
      } catch (error) {
        logError("Failed to parse CLOB WebSocket message:", error);
        logDebug(`Raw message: ${data.toString().substring(0, 200)}`);
      }
    });

    this.ws.on("error", (error) => {
      logError("CLOB WebSocket error:", error);
    });

    this.ws.on("close", (code, reason) => {
      const reasonStr = reason ? reason.toString() : "unknown";
      logWarn(`CLOB WebSocket closed (code: ${code}, reason: ${reasonStr})`);
      this.isConnected = false;
      this.stopPingInterval();
      
      if (code !== 1000) {
        this.reconnect();
      }
    });
  }

  /**
   * Handle incoming WebSocket messages
   * According to docs: https://docs.polymarket.com/developers/CLOB/websocket/market-channel
   */
  private handleMessage(message: {
    event_type?: string;
    asset_id?: string;
    price_changes?: CLOBPriceUpdate[];
    best_bid?: string;
    best_ask?: string;
    price?: string;
    [key: string]: unknown;
  }): void {
    const eventType = message.event_type;

    // Handle "price_change" event - incremental price updates
    // New schema: price_changes array with asset_id, best_bid, best_ask inside each change
    if (eventType === "price_change" && message.price_changes) {
      for (const change of message.price_changes) {
        if (!change.asset_id) {
          logWarn("price_change message missing asset_id");
          continue;
        }

        const handler = this.priceHandlers.get(change.asset_id);
        if (handler) {
          const priceUpdate: PriceUpdate = {
            assetId: change.asset_id,
            price: parseFloat(change.price || change.best_ask || "0"),
            bestBid: parseFloat(change.best_bid || "0"),
            bestAsk: parseFloat(change.best_ask || "0"),
            timestamp: Date.now(),
          };
          handler(priceUpdate);
        }
      }
    }
    // Handle "best_bid_ask" event
    else if (eventType === "best_bid_ask" && message.asset_id && message.best_bid && message.best_ask) {
      const handler = this.priceHandlers.get(message.asset_id);
      if (handler) {
        const priceUpdate: PriceUpdate = {
          assetId: message.asset_id,
          price: parseFloat(message.best_ask),
          bestBid: parseFloat(message.best_bid),
          bestAsk: parseFloat(message.best_ask),
          timestamp: Date.now(),
        };
        handler(priceUpdate);
      }
    }
    // Handle "last_trade_price" event
    else if (eventType === "last_trade_price" && message.asset_id && message.price) {
      const handler = this.priceHandlers.get(message.asset_id);
      if (handler) {
        const priceUpdate: PriceUpdate = {
          assetId: message.asset_id,
          price: parseFloat(message.price as string),
          bestBid: 0,
          bestAsk: 0,
          timestamp: Date.now(),
        };
        handler(priceUpdate);
      }
    }
  }

  /**
   * Subscribe to asset price updates
   */
  subscribe(assetId: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      logWarn(`Cannot subscribe to ${assetId}: WebSocket not connected`);
      this.subscriptions.add(assetId);
      return;
    }

    const message = {
      assets_ids: [assetId],
      operation: "subscribe",
    };

    this.ws.send(JSON.stringify(message));
    this.subscriptions.add(assetId);
    logDebug(`Subscribed to asset: ${assetId}`);
  }

  /**
   * Unsubscribe from asset
   */
  unsubscribe(assetId: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.subscriptions.delete(assetId);
      this.priceHandlers.delete(assetId);
      return;
    }

    const message = {
      assets_ids: [assetId],
      operation: "unsubscribe",
    };

    this.ws.send(JSON.stringify(message));
    this.subscriptions.delete(assetId);
    this.priceHandlers.delete(assetId);
    logDebug(`Unsubscribed from asset: ${assetId}`);
  }

  /**
   * Register handler for price updates
   */
  onPriceUpdate(assetId: string, handler: (update: PriceUpdate) => void): void {
    this.priceHandlers.set(assetId, handler);
    this.subscribe(assetId);
  }

  /**
   * Remove handler
   */
  offPriceUpdate(assetId: string): void {
    this.unsubscribe(assetId);
  }

  /**
   * Start PING interval
   */
  private startPingInterval(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
    }
    if (this.pongCheckInterval) {
      clearInterval(this.pongCheckInterval);
    }

    const PONG_TIMEOUT = 90000; // 90 seconds

    // Check for pong responses
    this.pongCheckInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        const timeSinceLastPong = Date.now() - this.lastPongTime;
        if (timeSinceLastPong > PONG_TIMEOUT && this.lastPongTime > 0) {
          logWarn(`No pong received for ${Math.floor(timeSinceLastPong / 1000)}s, closing connection`);
          this.ws.close();
        }
      }
    }, 15000);

    this.pingInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send("ping");
          logDebug("Sent PING to CLOB WebSocket");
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
    if (this.pongCheckInterval) {
      clearInterval(this.pongCheckInterval);
      this.pongCheckInterval = null;
    }
  }

  /**
   * Reconnect
   */
  private reconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectTimer = setTimeout(() => {
      logInfo("Reconnecting to CLOB WebSocket...");
      this.connect();
    }, 5000);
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
    logInfo("CLOB WebSocket disconnected");
  }
}
