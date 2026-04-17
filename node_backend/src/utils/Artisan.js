const fs = require('fs-extra');
const path = require('path');
const config = require('../config');
const logger = require('./Logger');

/**
 * Artisan Class
 * Provides Laravel-like CLI commands for system maintenance.
 */
class Artisan {
    /**
     * Clears all temporary files, logs, and refreshes system state.
     */
    static async clearAll() {
        logger.info('Running optimize:clear...');

        try {
            // 1. Clear Uploads
            await fs.emptyDir(config.uploadDir);
            logger.info('✓ Uploads directory cleared.');

            // 2. Clear Jobs
            const jobsDir = path.join(config.storageDir, 'jobs');
            if (await fs.exists(jobsDir)) {
                await fs.emptyDir(jobsDir);
                logger.info('✓ Jobs directory cleared.');
            }

            // 3. Clear Node Cache (Internal)
            // Note: This only clears the require cache, useful for hot-reloading modules
            Object.keys(require.cache).forEach((key) => {
                delete require.cache[key];
            });
            logger.info('✓ Internal module cache cleared.');

            console.log('\x1b[32m%s\x1b[0m', 'Configuration and storage cleared successfully!');
        } catch (err) {
            logger.error('Failed to clear system:', err);
            console.error('Error:', err.message);
        }
    }
}

module.exports = Artisan;

/**
 * SUMMARY:
 * Artisan utility provides maintenance commands to manage the filesystem 
 * and internal state without requiring manual file deletion.
 */
