const fs = require('fs-extra');
const config = require('../config');
const AudioService = require('../services/AudioService');
const PythonService = require('../services/PythonService');
const SummarizationService = require('../services/SummarizationService');
const JobService = require('../services/JobService');
const logger = require('../utils/Logger');

/**
 * Temporal Activities
 * These are the atomic, retriable tasks that make up the workflow.
 */

// 0. Sync Job Status
async function syncJobStatus(jobId, updates) {
    logger.info(`[Activity] Syncing status for Job ${jobId}`);
    return await JobService.updateJob(jobId, updates);
}

// 0.1 Get GPU Info
async function getGpuInfo() {
    logger.info('[Activity] Probing GPU information...');
    return await PythonService.runScript('get_gpu_info.py', []);
}

// 1. Convert Audio to WAV
async function convertAudioToWav(inputPath) {
    logger.info(`[Activity] Converting audio: ${inputPath}`);
    // We pass a progress callback but Temporal doesn't directly expose this to the UI
    // without using "Heartbeats" or a custom status update.
    return await AudioService.convertToWav(inputPath);
}

// 2. Get Audio Duration
async function getAudioDuration(wavPath) {
    logger.info(`[Activity] Probing duration: ${wavPath}`);
    return await AudioService.getDuration(wavPath);
}

// 2.1 Split Audio into Chunks
async function splitAudioChunks(wavPath, chunkDuration = 600) {
    logger.info(`[Activity] Splitting audio into chunks of ${chunkDuration}s: ${wavPath}`);
    return await AudioService.splitIntoChunks(wavPath, chunkDuration);
}

// 3. Run Transcription Script (Whisper + Diarization)
async function runTranscription(wavPath, modelName, jobId, noDiarization = false, chunkInfo = null, message = null, diarizationConfig = {}) {
    const logPrefix = chunkInfo ? `[Chunk ${chunkInfo.index + 1}/${chunkInfo.total}]` : '';
    logger.info(`${logPrefix} Starting AI transcription (jobId=${jobId}, noDiarization=${noDiarization}) with model: ${modelName}`);
    
    const args = [
        wavPath,
        '--model', modelName,
        '--beam_size', config.whisper.beamSize,
        '--best_of', config.whisper.bestOf,
        '--temperature', config.whisper.temperature,
        '--prompt', config.whisper.prompt,
        '--vad_filter'
    ];

    if (noDiarization) {
        args.push('--no_diarization');
    } else {
        args.push('--identify');
        // Add diarization configuration if provided
        if (diarizationConfig.num_speakers) {
            args.push('--num_speakers', diarizationConfig.num_speakers.toString());
        }
        if (diarizationConfig.min_speakers) {
            args.push('--min_speakers', diarizationConfig.min_speakers.toString());
        }
        if (diarizationConfig.max_speakers) {
            args.push('--max_speakers', diarizationConfig.max_speakers.toString());
        }
        if (diarizationConfig.device) {
            args.push('--diar_device', diarizationConfig.device);
        }
    }

    const result = await PythonService.runScript('transcribe.py', args, async (progress) => {
        // --- REAL-TIME PROGRESS LOGIC ---
        // If it's a parallel run, don't report real-time to prevent race conditions 
        // in the database. The workflow will update progress as chunks finish.
        if (chunkInfo && chunkInfo.isParallel) {
            return;
        }

        const updates = {};
        if (message) updates.message = message;

        if (chunkInfo) {
            // Sequential chunk progress mapping (15-50 range)
            const chunkWeight = 35 / chunkInfo.total;
            const currentChunkProgress = (progress / 100) * chunkWeight;
            const previousChunksProgress = chunkInfo.index * chunkWeight;
            const totalTranscriptionProgress = 15 + previousChunksProgress + currentChunkProgress;
            
            updates.progress = Math.round(totalTranscriptionProgress);
            await syncJobStatus(jobId, updates);
        } else {
            // Mapping for single pass (15% to 50% or 15% to 85% if noDiarization)
            let mappedProgress = 15;
            if (noDiarization) {
                mappedProgress = 15 + Math.round((progress / 100) * 70); // 15 to 85
            } else {
                mappedProgress = 15 + Math.round((progress / 100) * 35); // 15 to 50
            }
            updates.progress = Math.round(mappedProgress);
            await syncJobStatus(jobId, updates);
        }
    });
    return result;
}

// 3.1 Run Diarization Script Only
async function runDiarization(wavPath, jobId, identify = true, message = null, diarizationConfig = {}, referenceEmbeddingFile = null) {
    logger.info(`[Activity] Starting Speaker Diarization (jobId=${jobId}): ${wavPath}`);
    
    const args = [wavPath];
    if (identify) args.push('--identify');

    // Add diarization configuration if provided
    if (diarizationConfig.num_speakers) {
        args.push('--num_speakers', diarizationConfig.num_speakers.toString());
    }
    if (diarizationConfig.min_speakers) {
        args.push('--min_speakers', diarizationConfig.min_speakers.toString());
    }
    if (diarizationConfig.max_speakers) {
        args.push('--max_speakers', diarizationConfig.max_speakers.toString());
    }
    if (diarizationConfig.device) {
        args.push('--diar_device', diarizationConfig.device);
    }
    
    // Pass reference file if provided for speaker consistency
    if (referenceEmbeddingFile) {
        args.push('--reference', referenceEmbeddingFile);
    }

    const result = await PythonService.runScript('diarize/diarize.py', args, async (progress) => {
        // Map Python progress (0-100) to Workflow progress (50-85)
        const mappedProgress = 50 + Math.round((progress / 100) * 35);
        const updates = { progress: mappedProgress };
        if (message) updates.message = message;
        await syncJobStatus(jobId, updates);
    });
    return result;
}

// 3.2 Merge Speaker Chunks (Voiceprint Matching)
async function mergeSpeakerChunks(npzFiles, threshold = 0.75) {
    logger.info(`[Activity] Merging voiceprints from ${npzFiles.length} chunks (threshold=${threshold})...`);
    return await PythonService.runScript('diarize/compare_speakers.py', ['merge', ...npzFiles], null, { MERGE_THRESHOLD: threshold.toString() });
}

// 4. Summarize Transcription
async function summarizeText(text) {
    logger.info('[Activity] Summarizing transcription...');
    const result = await SummarizationService.summarize(text);
    return result.summary;
}

// 5. Cleanup Files
async function cleanupFiles(paths) {
    for (const p of paths) {
        if (p && await fs.exists(p)) {
            await fs.remove(p).catch(e => logger.warn(`Failed cleanup: ${e.message}`));
        }
    }
    return true;
}

module.exports = {
    syncJobStatus,
    getGpuInfo,
    convertAudioToWav,
    getAudioDuration,
    splitAudioChunks,
    runTranscription, 
    runDiarization,
    mergeSpeakerChunks,
    summarizeText,
    cleanupFiles 
    };
