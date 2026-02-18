# Real-time Market Data Logger

Real-time data logger for Polymarket BTC 5-minute and 15-minute markets. Logs market data to JSON files with BTC prices from Chainlink.

## Features

- **Real-time WebSocket connections** for low-latency data collection
- **Chainlink BTC prices** via RTDS (Real-Time Data Socket)
- **Market token prices** (UP/DOWN) via CLOB WebSocket Market Channel
- **Automatic market detection** for 5m and 15m windows
- **JSON file storage** organized by timeframe (5_min/, 15_min/)
- **File naming**: `starttime_endtime_btc5min.json` or `starttime_endtime_btc15min.json`

## Installation

```bash
cd realtime-logger
npm install
```

## Build

```bash
npm run build
```

## Run

```bash
# Development mode
npm run dev

# Production mode
npm start
```

## Output Format

Logs are stored in `./logs/5_min/` and `./logs/15_min/` directories.

**File format**: `MM-DD-HH-mm_MM-DD-HH-mm_btc5min.json` or `MM-DD-HH-mm_MM-DD-HH-mm_btc15min.json`

**JSON structure**:
```json
{
  "market_id": "123",
  "market_start_btc_price": 67000.50,
  "market_end_btc_price": 67234.50,
  "history": {
    "up": [
      {
        "price": 0.75,
        "time": 800,
        "btc_price": 67100.00
      }
    ],
    "down": [
      {
        "price": 0.25,
        "time": 800,
        "btc_price": 67100.00
      }
    ]
  }
}
```

## Architecture

- **ChainlinkClient**: Connects to RTDS WebSocket for BTC/USD prices from Chainlink
- **CLOBWebSocketClient**: Connects to CLOB WebSocket for market token price updates
- **PolymarketClient**: Fetches market events and token IDs from Gamma API
- **MarketTracker**: Manages active markets and subscribes to price updates
- **FileWriter**: Writes market logs to JSON files
- **LogManager**: Orchestrates periodic writes and market finalization

## WebSocket Connections

1. **RTDS (Real-Time Data Socket)**: `wss://ws-live-data.polymarket.com`
   - Subscribes to `crypto_prices_chainlink` topic for BTC/USD prices
   - Sends PING every 5 seconds

2. **CLOB WebSocket**: `wss://ws-subscriptions-clob.polymarket.com/ws/market`
   - Subscribes to market token price updates
   - Handles `price_change`, `best_bid_ask`, and `last_trade_price` events
   - Sends PING every 30 seconds

## Data Sources

- **BTC Prices**: Chainlink oracle via Polymarket RTDS
- **Market Token Prices**: CLOB WebSocket Market Channel (real-time price updates, not orderbook)
- **Market Events**: Polymarket Gamma API

## Notes

- The logger automatically detects new markets every 30 seconds
- Logs are updated every 5 seconds with latest data
- Markets are finalized when they end (endTime reached)
- All timestamps are in UTC
- Time in history entries is in seconds since market start
