const config = require('../config');
const logger = require('../utils/Logger');

/**
 * SummarizationService Class
 * Interacts with Ollama for local LLM-based summarization.
 */
class SummarizationService {
    /**
     * Summarizes the provided text using Ollama.
     * @param {string} text The text to summarize.
     * @param {string} [model] Optional model name to override config.
     * @returns {Promise<string>} The summary.
     */
    async summarize(text, model = null) {
        if (!text || text.trim().length === 0) {
            return '';
        }

        const selectedModel = model || config.ollama.model;
        const url = `${config.ollama.baseUrl}/api/generate`;

        const prompt = `Please provide a concise summary of the following transcription. 
Focus on the main points and key takeaways. 

Transcription:
${text}

Summary:`;

        try {
            logger.info(`Starting summarization with model: ${selectedModel}`);
            
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: selectedModel,
                    prompt: prompt,
                    stream: false
                }),
                signal: AbortSignal.timeout(config.ollama.timeout)
            });

            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Ollama API error (${response.status}): ${errorText}`);
            }

            const result = await response.json();
            logger.info('Summarization completed successfully');
            return result.response;

        } catch (err) {
            if (err.name === 'TimeoutError') {
                logger.error('Summarization timed out');
                throw new Error('Summarization timed out. Please try with a smaller text or check Ollama performance.');
            }
            logger.error('Summarization failed:', err);
            throw err;
        }
    }
}

module.exports = new SummarizationService();

/**
 * SUMMARY:
 * SummarizationService provides a clean interface to Ollama's local LLM, 
 * allowing for efficient summarization of transcriptions.
 */
