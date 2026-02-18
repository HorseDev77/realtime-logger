/**
 * Real-time market data logger server
 * Logs BTC 5m and 15m market data to JSON files
 */

import "dotenv/config";
import { logInfo, logError } from "./utils/logger";
import { PolymarketClient } from "./clients/polymarket-client";
import { CLOBWebSocketClient } from "./clients/clob-websocket";
import { ChainlinkClient } from "./clients/chainlink-client";
import { MarketTracker } from "./services/market-tracker";
import { FileWriter } from "./services/file-writer";
import { LogManager } from "./services/log-manager";

// Graceful shutdown handler
let isShuttingDown = false;

async function gracefulShutdown(
  tracker: MarketTracker,
  logManager: LogManager,
  clobClient: CLOBWebSocketClient,
  chainlinkClient: ChainlinkClient
): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logInfo("Shutting down gracefully...");

  try {
    logManager.stop();
    tracker.stop();
    clobClient.disconnect();
    chainlinkClient.disconnect();
    logInfo("Shutdown complete");
    process.exit(0);
  } catch (error) {
    logError("Error during shutdown:", error);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  logInfo("Starting Real-time Market Data Logger Server...");

  // Initialize clients
  const polymarketClient = new PolymarketClient();
  const clobClient = new CLOBWebSocketClient();
  const chainlinkClient = new ChainlinkClient();

  // Initialize services
  const fileWriter = new FileWriter("./logs");
  const tracker = new MarketTracker(polymarketClient, clobClient, chainlinkClient);
  const logManager = new LogManager(tracker, fileWriter);

  // Connect WebSockets
  logInfo("Connecting to WebSockets...");
  chainlinkClient.connect();
  clobClient.connect();

  // Wait a bit for connections to establish
  await new Promise((resolve) => setTimeout(resolve, 2000));

  // Start services
  tracker.start();
  logManager.start();

  logInfo("Server started successfully!");
  logInfo("Tracking BTC 5m and 15m markets...");
  logInfo("Logs will be written to ./logs/5_min/ and ./logs/15_min/");

  // Setup graceful shutdown
  process.on("SIGINT", () => {
    gracefulShutdown(tracker, logManager, clobClient, chainlinkClient);
  });

  process.on("SIGTERM", () => {
    gracefulShutdown(tracker, logManager, clobClient, chainlinkClient);
  });

  // Handle uncaught errors
  process.on("uncaughtException", (error) => {
    logError("Uncaught exception:", error);
    gracefulShutdown(tracker, logManager, clobClient, chainlinkClient);
  });

  process.on("unhandledRejection", (reason, promise) => {
    logError("Unhandled rejection at:", promise, "reason:", reason);
  });
}

// Start server
main().catch((error) => {
  logError("Fatal error starting server:", error);
  process.exit(1);
});
