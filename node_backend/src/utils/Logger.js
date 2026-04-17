const winston = require('winston');
const DailyRotateFile = require('winston-daily-rotate-file');
const config = require('../config');

/**
 * Logger Utility
 * Configures Winston for console and daily rotating file logging.
 */
const logger = winston.createLogger({
    level: config.logLevel,
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.errors({ stack: true }),
        winston.format.splat(),
        winston.format.json()
    ),
    defaultMeta: { service: 'transcribe-service' },
    transports: [
        // Daily rotating error log: errors/ERROR_DD_MM_YYYY.log
        new DailyRotateFile({
            filename: 'storage/logs/errors/ERROR_%DATE%',
            extension: '.log',
            datePattern: 'DD_MM_YYYY',
            auditFile: 'storage/logs/audit/error-audit.json',
            level: 'error',
            maxSize: '20m',
            maxFiles: '14d'
        }),
        // Daily rotating combined log: combined/COMBINED_DD_MM_YYYY.log
        new DailyRotateFile({
            filename: 'storage/logs/combined/COMBINED_%DATE%',
            extension: '.log',
            datePattern: 'DD_MM_YYYY',
            auditFile: 'storage/logs/audit/combined-audit.json',
            maxSize: '20m',
            maxFiles: '14d'
        }),
    ],
});

// If we're not in production, log to the console with colors
if (config.env !== 'production') {
    logger.add(new winston.transports.Console({
        format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
        ),
    }));
}

module.exports = logger;

/**
 * SUMMARY:
 * Provides a professional logging system that separates error logs from 
 * info logs and supports different formats for dev vs production.
 */
