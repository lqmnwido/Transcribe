const path = require('path');
// Load environment variables from .env.[development|staging|production] files
require('dotenv-flow').config({
    path: path.resolve(__dirname, '../../')
});

/**
 * Helper to parse size strings like "1GB", "500MB" to bytes.
 */
const parseSize = (size) => {
    if (!size) return 0;
    if (typeof size === 'number') return size;
    const units = {
        'GB': 1024 * 1024 * 1024,
        'MB': 1024 * 1024,
        'KB': 1024,
        'B': 1
    };
    const match = size.toString().match(/^(\d+(?:\.\d+)?)\s*([G|M|K]?B)$/i);
    if (!match) return parseInt(size) || 0;
    const value = parseFloat(match[1]);
    const unit = match[2].toUpperCase();
    return Math.floor(value * (units[unit] || 1));
};

/**
 * Configuration Object
 * Centralizes all environment variables and system paths.
 * Enhanced for Production: Uses dotenv-flow for environment-specific loading.
 */
const config = {
    // Current Environment
    env: process.env.NODE_ENV || 'development',

    // Server Port
    port: process.env.PORT || 3000,

    // HuggingFace Token for Diarization
    hfToken: process.env.HF_TOKEN,

    // Path to the Python executable
    pythonPath: path.isAbsolute(process.env.PYTHON_PATH || '') 
        ? process.env.PYTHON_PATH 
        : path.resolve(__dirname, '../../', process.env.PYTHON_PATH || '../backend/venv/Scripts/python.exe'),

    // FFmpeg & FFprobe Paths
    ffmpegPath: path.isAbsolute(process.env.FFMPEG_PATH || '')
        ? process.env.FFMPEG_PATH
        : path.resolve(__dirname, '../../', process.env.FFMPEG_PATH || './whisper/ffmpeg.exe'),
    
    ffprobePath: path.isAbsolute(process.env.FFPROBE_PATH || '')
        ? process.env.FFPROBE_PATH
        : path.resolve(__dirname, '../../', process.env.FFPROBE_PATH || './whisper/ffprobe.exe'),

    // Root Storage Directory
    storageDir: path.resolve(__dirname, '../../', 'storage'),

    // Directory where Whisper scripts and models are located
    whisperDir: path.isAbsolute(process.env.WHISPER_DIR || '')
        ? process.env.WHISPER_DIR
        : path.resolve(__dirname, '../../', process.env.WHISPER_DIR || '../backend/whisper'),

    // Directory for temporary uploads
    uploadDir: path.isAbsolute(process.env.UPLOAD_DIR || '')
        ? process.env.UPLOAD_DIR
        : path.resolve(__dirname, '../../', process.env.UPLOAD_DIR || 'storage/uploads'),

    // Directory for Python cache
    pythonCacheDir: path.isAbsolute(process.env.PYTHON_CACHE_DIR || '')
        ? process.env.PYTHON_CACHE_DIR
        : path.resolve(__dirname, '../../', process.env.PYTHON_CACHE_DIR || '../backend/storage/app/python_cache'),

    // Log Level
    logLevel: process.env.LOG_LEVEL || 'info',

    // System Limits
    maxUploadSize: parseSize(process.env.MAX_UPLOAD_SIZE || '1GB'),
    transcriptionTimeout: parseInt(process.env.TRANSCRIPTION_TIMEOUT) || 14400 * 1000, // Default 4 hours

    // Whisper Parameters
    whisper: {
        defaultModel: process.env.WHISPER_MODEL || 'large-v3',
        availableModels: (process.env.WHISPER_AVAILABLE_MODELS || 'tiny,base,small,medium,large-v1,large-v2,large-v3,distil-large-v2,distil-large-v3,large-v3-turbo,turbo').split(','),
        prompt: process.env.WHISPER_PROMPT || 'Perbincangan antara Tun dan tetamu. Tun menjawab soalan. Assalamualaikum, Alhamdulillah, InsyaAllah. │ Mixed English, Malay, and Arabic religious terms.',
        beamSize: parseInt(process.env.WHISPER_BEAM_SIZE) || 5,
        bestOf: parseInt(process.env.WHISPER_BEST_OF) || 5,
        temperature: parseFloat(process.env.WHISPER_TEMPERATURE) || 0.0
    },

    // Ollama Configuration
    ollama: {
        baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
        model: process.env.OLLAMA_MODEL || 'llama3:8b',
        timeout: parseInt(process.env.OLLAMA_TIMEOUT) || 300000 // 5 minutes
    },

    // Temporal Configuration
    temporal: {
        address: process.env.TEMPORAL_ADDRESS || 'localhost:7233',
    }
};

module.exports = config;

/**
 * SUMMARY:
 * Updated to support environment-specific files and absolute paths, 
 * which are common in production server deployments.
 */
