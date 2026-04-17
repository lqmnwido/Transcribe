const { Worker } = require('@temporalio/worker');
const activities = require('./activities');
const logger = require('../utils/Logger');

/**
 * Temporal Worker
 * This process executes the activities and manages the state of the workflow.
 */
async function runWorker() {
    try {
        const worker = await Worker.create({
            workflowsPath: require.resolve('./workflows'),
            activities,
            taskQueue: 'transcription-tasks',
        });

        logger.info('[Temporal] Worker started. Ready to process transcription tasks.');
        await worker.run();
    } catch (err) {
        logger.error('[Temporal] Worker failed:', err);
        process.exit(1);
    }
}

// Allow running the worker directly
if (require.main === module) {
    runWorker();
}

module.exports = { runWorker };
