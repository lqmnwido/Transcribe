const ffmpeg = require('fluent-ffmpeg');
const { v4: uuidv4 } = require('uuid');
const config = require('../config');
const PathHelper = require('../utils/PathHelper');

// Configure FFmpeg and FFprobe paths
ffmpeg.setFfmpegPath(config.ffmpegPath);
ffmpeg.setFfprobePath(config.ffprobePath);

/**
 * AudioService Class
 * Handles audio processing tasks such as format conversion and duration probing.
 */
class AudioService {
    /**
     * Converts an input audio file to a WAV format optimized for diarization.
     * @param {string} inputPath 
     * @param {function} onProgress
     * @returns {Promise<string>} Path to the generated WAV file.
     */
    async convertToWav(inputPath, onProgress = null) {
        const outputPath = PathHelper.getUploadPath(`${uuidv4()}.wav`);

        return new Promise((resolve, reject) => {
            const command = ffmpeg(inputPath)
                .audioChannels(1)
                .audioFrequency(16000)
                .audioCodec('pcm_s16le')
                .outputOptions('-preset', 'ultrafast')
                .on('end', () => resolve(outputPath))
                .on('error', (err) => reject(new Error(`FFmpeg Conversion Failed: ${err.message}`)));
            
            if (onProgress) {
                command.on('progress', (progress) => {
                    if (progress.percent) onProgress(progress.percent);
                });
            }

            command.save(outputPath);
        });
    }

    /**
     * Probes the audio file to determine its duration in seconds.
     * @param {string} filePath 
     * @returns {Promise<number>} Duration in seconds.
     */
    async getDuration(filePath) {
        return new Promise((resolve, reject) => {
            ffmpeg.ffprobe(filePath, (err, metadata) => {
                if (err) reject(new Error(`FFprobe Failed: ${err.message}`));
                else resolve(parseFloat(metadata.format.duration));
            });
        });
    }

    /**
     * Splits an audio file into multiple chunks of a specified duration.
     * @param {string} inputPath 
     * @param {number} chunkDuration - Duration of each chunk in seconds.
     * @returns {Promise<string[]>} List of chunk file paths.
     */
    async splitIntoChunks(inputPath, chunkDuration = 30) {
        const duration = await this.getDuration(inputPath);
        const chunks = [];
        const numChunks = Math.ceil(duration / chunkDuration);

        const chunkPromises = [];

        for (let i = 0; i < numChunks; i++) {
            const start = i * chunkDuration;
            const chunkPath = PathHelper.getUploadPath(`${uuidv4()}_chunk_${i}.wav`);
            chunks.push(chunkPath);

            const promise = new Promise((resolve, reject) => {
                ffmpeg(inputPath)
                    .setStartTime(start)
                    .setDuration(chunkDuration)
                    .audioChannels(1)
                    .audioFrequency(16000)
                    .audioCodec('pcm_s16le')
                    .on('end', () => resolve(chunkPath))
                    .on('error', (err) => reject(new Error(`FFmpeg Chunking Failed: ${err.message}`)))
                    .save(chunkPath);
            });
            chunkPromises.push(promise);
        }

        await Promise.all(chunkPromises);
        return chunks;
    }
}

module.exports = new AudioService();

/**
 * SUMMARY:
 * AudioService abstracts FFmpeg complexity, providing simple async methods for 
 * converting audio and retrieving duration data.
 */
