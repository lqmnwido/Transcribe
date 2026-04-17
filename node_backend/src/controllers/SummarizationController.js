const SummarizationService = require('../services/SummarizationService');
const logger = require('../utils/Logger');

/**
 * SummarizationController Class
 * Handles standalone summarization requests.
 */
class SummarizationController {
    /**
     * Handles the summarization request.
     */
    async summarize(req, res, next) {
        const { text, model } = req.body;

        if (!text) {
            return res.status(400).json({ error: 'Text is required for summarization.' });
        }

        try {
            logger.info('Starting standalone summarization');
            const summary = await SummarizationService.summarize(text, model);
            
            res.json({
                status: 'success',
                summary: summary
            });
        } catch (err) {
            logger.error('Summarization failed:', err);
            next(err);
        }
    }
}

module.exports = new SummarizationController();
