const express = require('express');
const fs = require('fs').promises;
const path = require('path');
const cors = require('cors');

const app = express();
const PORT = 3001;
const LOGS_DIR = path.join(__dirname, '..', 'logs');

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(__dirname)); // Serve static files

// Get list of available 5-minute markets
app.get('/api/markets/5min', async (req, res) => {
    try {
        const dir = path.join(LOGS_DIR, '5_min');
        const files = await fs.readdir(dir);
        const markets = files
            .filter(file => file.endsWith('.json'))
            .map(file => {
                // Parse filename: MM-DD-HH-mm_MM-DD-HH-mm_btc5min.json
                const name = file.replace('.json', '');
                const parts = name.split('_');
                if (parts.length >= 3) {
                    return {
                        filename: file,
                        name: name,
                        startTime: parts[0],
                        endTime: parts[1],
                        displayName: `${parts[0]} - ${parts[1]}`
                    };
                }
                return { filename: file, name: name, displayName: name };
            })
            .sort((a, b) => b.name.localeCompare(a.name)); // Sort newest first
        
        res.json(markets);
    } catch (error) {
        console.error('Error reading 5min markets:', error);
        res.status(500).json({ error: 'Failed to load markets', details: error.message });
    }
});

// Get list of available 15-minute markets
app.get('/api/markets/15min', async (req, res) => {
    try {
        const dir = path.join(LOGS_DIR, '15_min');
        const files = await fs.readdir(dir);
        const markets = files
            .filter(file => file.endsWith('.json'))
            .map(file => {
                const name = file.replace('.json', '');
                const parts = name.split('_');
                if (parts.length >= 3) {
                    return {
                        filename: file,
                        name: name,
                        startTime: parts[0],
                        endTime: parts[1],
                        displayName: `${parts[0]} - ${parts[1]}`
                    };
                }
                return { filename: file, name: name, displayName: name };
            })
            .sort((a, b) => b.name.localeCompare(a.name));
        
        res.json(markets);
    } catch (error) {
        console.error('Error reading 15min markets:', error);
        res.status(500).json({ error: 'Failed to load markets', details: error.message });
    }
});

// Get market data by filename
app.get('/api/market/:marketType/:filename', async (req, res) => {
    try {
        const { marketType, filename } = req.params;
        const dir = path.join(LOGS_DIR, marketType === '5min' ? '5_min' : '15_min');
        const filePath = path.join(dir, filename);
        
        const data = await fs.readFile(filePath, 'utf8');
        const marketData = JSON.parse(data);
        
        res.json(marketData);
    } catch (error) {
        console.error('Error loading market data:', error);
        res.status(500).json({ error: 'Failed to load market data', details: error.message });
    }
});

// Get market statistics
app.get('/api/market/:marketType/:filename/stats', async (req, res) => {
    try {
        const { marketType, filename } = req.params;
        const dir = path.join(LOGS_DIR, marketType === '5min' ? '5_min' : '15_min');
        const filePath = path.join(dir, filename);
        
        const data = await fs.readFile(filePath, 'utf8');
        const marketData = JSON.parse(data);
        
        const upPrices = marketData.history.up.map(h => h.price);
        const downPrices = marketData.history.down.map(h => h.price);
        
        const stats = {
            market_id: marketData.market_id,
            start_btc_price: marketData.market_start_btc_price,
            end_btc_price: marketData.market_end_btc_price,
            btc_price_change: marketData.market_end_btc_price 
                ? marketData.market_end_btc_price - marketData.market_start_btc_price 
                : null,
            btc_price_change_percent: marketData.market_end_btc_price 
                ? ((marketData.market_end_btc_price - marketData.market_start_btc_price) / marketData.market_start_btc_price * 100)
                : null,
            up: {
                count: upPrices.length,
                min: upPrices.length > 0 ? Math.min(...upPrices) : null,
                max: upPrices.length > 0 ? Math.max(...upPrices) : null,
                avg: upPrices.length > 0 ? upPrices.reduce((a, b) => a + b, 0) / upPrices.length : null,
                first: upPrices.length > 0 ? upPrices[0] : null,
                last: upPrices.length > 0 ? upPrices[upPrices.length - 1] : null
            },
            down: {
                count: downPrices.length,
                min: downPrices.length > 0 ? Math.min(...downPrices) : null,
                max: downPrices.length > 0 ? Math.max(...downPrices) : null,
                avg: downPrices.length > 0 ? downPrices.reduce((a, b) => a + b, 0) / downPrices.length : null,
                first: downPrices.length > 0 ? downPrices[0] : null,
                last: downPrices.length > 0 ? downPrices[downPrices.length - 1] : null
            }
        };
        
        res.json(stats);
    } catch (error) {
        console.error('Error calculating stats:', error);
        res.status(500).json({ error: 'Failed to calculate stats', details: error.message });
    }
});

// Start server - bind to 0.0.0.0 so it accepts connections from any interface (port forwarding, network, etc.)
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Realtime Logger Frontend Server running on http://localhost:${PORT}`);
    console.log(`Frontend available at http://localhost:${PORT}/index.html`);
});
