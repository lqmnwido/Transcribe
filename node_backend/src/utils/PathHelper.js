const path = require('path');
const fs = require('fs-extra');
const config = require('../config');

/**
 * PathHelper Class
 * Provides utility methods for path management and filesystem operations.
 */
class PathHelper {
    /**
     * Ensures that required directories exist.
     */
    static async ensureDirectories() {
        await fs.ensureDir(config.uploadDir);
        await fs.ensureDir(config.pythonCacheDir);
    }

    /**
     * Resolves a path relative to the Whisper directory.
     * @param {string} subPath 
     */
    static getWhisperPath(subPath) {
        return path.join(config.whisperDir, subPath);
    }

    /**
     * Generates a full path for a new file in the upload directory.
     * @param {string} fileName 
     */
    static getUploadPath(fileName) {
        return path.join(config.uploadDir, fileName);
    }
}

module.exports = PathHelper;

/**
 * SUMMARY:
 * PathHelper provides a clean interface for directory creation and path 
 * resolution, abstraction the filesystem complexity from services.
 */
