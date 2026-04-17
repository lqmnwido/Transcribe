const fs = require('fs-extra');
const path = require('path');
const config = require('../config');
const logger = require('../utils/Logger');
const { v4: uuidv4 } = require('uuid');

/**
 * JobService Class
 * Manages the lifecycle of asynchronous transcription jobs.
 */
class JobService {
    constructor() {
        this.jobsDir = path.join(config.storageDir, 'jobs');
        fs.ensureDirSync(this.jobsDir);
        this.locks = new Map(); // jobId -> Promise
    }

    /**
     * Finds an active job (pending or processing) by file hash.
     */
    async findActiveJobByHash(hash) {
        const files = await fs.readdir(this.jobsDir);
        for (const file of files) {
            if (!file.endsWith('.json')) continue;
            try {
                const job = await fs.readJson(path.join(this.jobsDir, file));
                if (job.hash === hash && (job.status === 'pending' || job.status === 'processing')) {
                    return job;
                }
            } catch (err) {
                logger.warn(`Failed to read job file ${file} during search: ${err.message}`);
            }
        }
        return null;
    }

    /**
     * Creates a new job record.
     */
    async createJob(data = {}) {
        const jobId = uuidv4();
        const job = {
            id: jobId,
            status: 'pending',
            progress: 0,
            result: null,
            error: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...data
        };
        await this.saveJob(job);
        return job;
    }

    /**
     * Updates an existing job.
     * Uses a lock mechanism to prevent race conditions when reading/writing.
     */
    async updateJob(jobId, updates) {
        // Queue the update operation for this specific jobId
        const previousLock = this.locks.get(jobId) || Promise.resolve();
        const currentOperation = (async () => {
            await previousLock;
            try {
                const job = await this.getJob(jobId);
                if (!job) {
                    logger.warn(`Attempted to update non-existent job: ${jobId}`);
                    return null;
                }

                const updatedJob = {
                    ...job,
                    ...updates,
                    updated_at: new Date().toISOString()
                };

                await this._saveJob(updatedJob);
                
                logger.debug(`[JobService] Updated Job ${jobId}: status=${updatedJob.status}, progress=${updatedJob.progress}`);
                return updatedJob;
            } catch (err) {
                logger.error(`Failed to update job ${jobId}: ${err.message}`);
                throw err;
            }
        })();

        this.locks.set(jobId, currentOperation);
        
        // Cleanup lock once the operation is done
        currentOperation.finally(() => {
            if (this.locks.get(jobId) === currentOperation) {
                this.locks.delete(jobId);
            }
        });

        return currentOperation;
    }

    /**
     * Retrieves a job by ID.
     * Includes a simple retry mechanism for cases of "Unexpected end of JSON input"
     * which can occur during concurrent file operations.
     */
    async getJob(jobId, retries = 3) {
        const jobPath = path.join(this.jobsDir, `${jobId}.json`);
        if (!await fs.exists(jobPath)) return null;
        
        for (let i = 0; i < retries; i++) {
            try {
                return await fs.readJson(jobPath);
            } catch (err) {
                if (err.message.includes('Unexpected end of JSON input') && i < retries - 1) {
                    logger.warn(`Retrying job read for ${jobId} (attempt ${i + 1}/${retries})...`);
                    await new Promise(resolve => setTimeout(resolve, 50)); // Tiny wait
                    continue;
                }
                throw err;
            }
        }
    }

    /**
     * Saves a job to disk with locking to prevent race conditions.
     */
    async saveJob(job) {
        const previousLock = this.locks.get(job.id) || Promise.resolve();
        const currentOperation = (async () => {
            await previousLock;
            await this._saveJob(job);
        })();

        this.locks.set(job.id, currentOperation);
        currentOperation.finally(() => {
            if (this.locks.get(job.id) === currentOperation) {
                this.locks.delete(job.id);
            }
        });
        return currentOperation;
    }

    /**
     * Internal: Saves a job to disk atomically.
     * Does NOT use locks (to be used by methods that already hold a lock).
     */
    async _saveJob(job) {
        const jobPath = path.join(this.jobsDir, `${job.id}.json`);
        const tempPath = `${jobPath}.tmp`;
        await fs.writeJson(tempPath, job);
        await fs.move(tempPath, jobPath, { overwrite: true });
    }

    /**
     * Internal: Mark a job as completed.
     */
    async completeJob(jobId, result) {
        logger.info(`Job ${jobId} completed.`);
        return await this.updateJob(jobId, { 
            status: 'completed', 
            progress: 100, 
            message: 'Transcription complete',
            result 
        });
    }

    /**
     * Internal: Mark a job as failed.
     */
    async failJob(jobId, error) {
        logger.error(`Job ${jobId} failed: ${error}`);
        return await this.updateJob(jobId, { 
            status: 'error', 
            message: 'Transcription failed',
            error 
        });
    }

    /**
     * Lists stored jobs with pagination, sorted by creation date (newest first).
     * @param {number} page - The page number (1-indexed).
     * @param {number} limit - Number of items per page.
     */
    async getAllJobs(page = 1, limit = 5) {
        const files = await fs.readdir(this.jobsDir);
        const jobFiles = files.filter(f => f.endsWith('.json'));
        
        // Sort files by mtime (modification time) or read them all and sort by created_at
        // For accurate sorting by created_at, we need to read the content.
        const allJobsResults = await Promise.allSettled(
            jobFiles.map(file => {
                const jobId = path.basename(file, '.json');
                return this.getJob(jobId);
            })
        );

        const allJobs = allJobsResults
            .filter(r => r.status === 'fulfilled' && r.value)
            .map(r => r.value);

        // Sort by creation date (newest first)
        allJobs.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

        const total = allJobs.length;
        const totalPages = Math.ceil(total / limit);
        const offset = (page - 1) * limit;
        const data = allJobs.slice(offset, offset + limit);

        return {
            data,
            pagination: {
                total,
                page: parseInt(page),
                limit: parseInt(limit),
                totalPages
            }
        };
    }
}

module.exports = new JobService();
