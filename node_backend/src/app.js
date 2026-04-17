const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const config = require('./config');
const apiRoutes = require('./routes/api');
const PathHelper = require('./utils/PathHelper');
const logger = require('./utils/Logger');

/**
 * App initialization
 * Production-ready bootstrapping with security and performance middleware.
 */
const app = express();

// 1. Security & Performance Middleware
app.use(helmet()); // Basic security headers
app.use(compression()); // Compress responses
app.use(cors()); // Enable CORS
app.use(express.json({ limit: '50mb' })); // Increased limit for large payloads
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// 2. Request Logging
if (config.env === 'development') {
    app.use(morgan('dev'));
} else {
    app.use(morgan('combined', { stream: { write: message => logger.info(message.trim()) } }));
}

// 3. API Routes
app.use('/api', apiRoutes);

// 4. Global Error Handler
app.use((err, req, res, next) => {
    logger.error('Unhandled Exception:', err);
    res.status(err.status || 500).json({
        status: 'error',
        message: config.env === 'production' ? 'Internal Server Error' : err.message,
        ...(config.env !== 'production' && { stack: err.stack })
    });
});

// 5. System Initialization
const bootstrap = async () => {
    try {
        await PathHelper.ensureDirectories();
        // Also ensure logs directory
        const fs = require('fs-extra');
        await fs.ensureDir('storage/logs');
        
        app.listen(config.port, () => {
            logger.info(`[SERVER] Node.js Backend running in ${config.env} mode at http://localhost:${config.port}`);
        });
    } catch (err) {
        logger.error('[FATAL] Failed to bootstrap system:', err);
        process.exit(1);
    }
};

bootstrap();

/**
 * SUMMARY:
 * Main entry point enhanced for production with:
 * - Helmet for security headers
 * - Compression for faster response times
 * - Morgan/Winston for structured logging
 * - Global error handling middleware
 */
