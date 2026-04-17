const { Connection, Client } = require('@temporalio/client');
const logger = require('../utils/Logger');
const config = require('../config');

/**
 * Temporal Client Factory
 * Provides a connection to the Temporal server.
 */
class TemporalClient {
    constructor() {
        this.client = null;
    }

    async getClient() {
        if (this.client) return this.client;

        try {
            const connection = await Connection.connect({
                address: config.temporal.address,
            });

            this.client = new Client({
                connection,
                namespace: 'default',
            });

            return this.client;
        } catch (err) {
            logger.error('[Temporal] Failed to connect to server:', err);
            throw err;
        }
    }
}

module.exports = new TemporalClient();
