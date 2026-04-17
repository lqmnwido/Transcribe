const { spawn } = require('child_process');
const config = require('../config');
const PathHelper = require('../utils/PathHelper');

/**
 * PythonService Class
 * Orchestrates the execution of Python scripts within the virtual environment.
 */
class PythonService {
    /**
     * Generates the environment variables needed for the Python process.
     */
    getEnv() {
        const pythonDir = require('path').dirname(config.pythonPath);
        const virtualEnv = require('path').dirname(pythonDir);
        
        return {
            ...process.env,
            VIRTUAL_ENV: virtualEnv,
            PATH: `${pythonDir};${process.env.PATH}`,
            HF_TOKEN: config.hfToken,
            HF_HUB_OFFLINE: '1', // Force offline mode to skip version checks
            PYTHONHASHSEED: '0',
            USERNAME: process.env.USERNAME || 'user',
            USERPROFILE: config.pythonCacheDir,
            LOCALAPPDATA: config.pythonCacheDir,
            TORCHINDUCTOR_CACHE_DIR: require('path').join(config.pythonCacheDir, 'torch_inductor'),
            HF_HOME: require('path').join(config.pythonCacheDir, 'hf_home'),
            XDG_CACHE_HOME: require('path').join(config.pythonCacheDir, 'xdg_cache'),
            PYTHONIOENCODING: 'UTF-8'
        };
    }

    /**
     * Executes a Python script and returns the JSON output.
     * @param {string} scriptName Name of the script in the whisper directory.
     * @param {string[]} args Array of command line arguments.
     * @param {function} onProgress Optional callback for progress updates.
     * @returns {Promise<object>} Parsed JSON response.
     */
    async runScript(scriptName, args, onProgress = null) {
        const scriptPath = PathHelper.getWhisperPath(scriptName);
        
        return new Promise((resolve, reject) => {
            const process = spawn(config.pythonPath, [scriptPath, ...args], {
                env: this.getEnv(),
                cwd: config.whisperDir
            });

            let stdout = '';
            let stderr = '';

            process.stdout.on('data', (data) => (stdout += data.toString()));
            
            process.stderr.on('data', (data) => {
                const chunk = data.toString();
                stderr += chunk;

                if (onProgress) {
                    // Look for PROGRESS:XX pattern
                    const matches = chunk.match(/PROGRESS:(\d+)/g);
                    if (matches) {
                        const lastMatch = matches[matches.length - 1];
                        const progress = parseInt(lastMatch.split(':')[1]);
                        onProgress(progress);
                    }
                }
            });

            process.on('close', (code) => {
                if (code !== 0) {
                    return reject(new Error(`Python Script Failed (Code ${code}): ${stderr}`));
                }

                try {
                    const result = JSON.parse(stdout);
                    if (result.error) {
                        return reject(new Error(result.error));
                    }
                    resolve(result);
                } catch (e) {
                    const fullError = (stderr + '\n' + stdout).trim();
                    reject(new Error(`Python Error: ${fullError || 'No output received'}`));
                }
            });
        });
    }
}

module.exports = new PythonService();

/**
 * SUMMARY:
 * PythonService handles the low-level process management for Python execution, 
 * ensuring proper environment setup and JSON communication.
 */
