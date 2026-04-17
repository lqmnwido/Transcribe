const TemporalClient = require('../temporal/client');
const JobService = require('../services/JobService');
const PythonService = require('../services/PythonService');
const logger = require('../utils/Logger');
const config = require('../config');
const crypto = require('crypto');
const fs = require('fs');

/**
 * TranscriptionController Class
 * Now orchestrates transcription via Temporal.io for industrial-grade reliability.
 */
class TranscriptionController {
    /**
     * Helper to compute SHA-256 hash of a file.
     */
    getFileHash(filePath) {
        return new Promise((resolve, reject) => {
            const hash = crypto.createHash('sha256');
            const stream = fs.createReadStream(filePath);
            stream.on('error', err => reject(err));
            stream.on('data', chunk => hash.update(chunk));
            stream.on('end', () => resolve(hash.digest('hex')));
        });
    }

    /**
     * Handles the transcription request (via Temporal Workflow).
     */
    async transcribe(req, res, next) {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded.' });
        }

        const inputPath = req.file.path;
        const originalName = req.file.originalname;
        const modelName = req.body.model || config.whisper.defaultModel;

        const diarizationConfig = {
            num_speakers: req.body.num_speakers ? parseInt(req.body.num_speakers) : undefined,
            min_speakers: req.body.min_speakers ? parseInt(req.body.min_speakers) : undefined,
            max_speakers: req.body.max_speakers ? parseInt(req.body.max_speakers) : undefined
        };

        try {
            // Deduplication: Check for existing active job with same hash
            const fileHash = await this.getFileHash(inputPath);
            const existingJob = await JobService.findActiveJobByHash(fileHash);

            if (existingJob) {
                logger.info(`[Deduplication] Found existing active job ${existingJob.id} for file hash: ${fileHash}`);
                return res.json({
                    status: existingJob.status,
                    job_id: existingJob.id,
                    message: 'Job already in progress.'
                });
            }

            // Create a persistent job record first
            const job = await JobService.createJob({
                filename: originalName,
                model: modelName,
                hash: fileHash
            });

            const client = await TemporalClient.getClient();
            const workflowId = `transcription-${job.id}`;

            // 1. Start the workflow
            await client.workflow.start('transcriptionWorkflow', {
                taskQueue: 'transcription-tasks',
                args: [inputPath, modelName, job.id, diarizationConfig], // Pass diarizationConfig
                workflowId,
            });

            logger.info(`[Temporal] Workflow started: ${workflowId} for Job: ${job.id}`);

            // 2. Return the job ID
            res.json({
                status: 'pending',
                job_id: job.id,
                workflow_id: workflowId,
                message: 'Transcription started via Temporal.io'
            });

        } catch (err) {
            logger.error('[Temporal] Failed to start workflow:', err);
            next(err);
        }
    }

    /**
     * Polling endpoint to check workflow status.
     */
    async getJobStatus(req, res) {
        const { jobId } = req.params;

        try {
            // Check JobService first for completed/failed status
            const job = await JobService.getJob(jobId);
            if (job && (job.status === 'completed' || job.status === 'error')) {
                return res.json(job);
            }

            const workflowId = `transcription-${jobId}`;
            const client = await TemporalClient.getClient();
            const handle = client.workflow.getHandle(workflowId);
            
            // Get current execution status (Running, Completed, etc.)
            const desc = await handle.describe();
            const status = desc.status.name.toLowerCase();

            let response = {
                id: jobId,
                status: status === 'running' ? 'processing' : status,
                progress: job ? job.progress : 0,
                message: job ? job.message : 'Initializing...',
                filename: job ? job.filename : 'Unknown'
            };

            // 1. If it's still running, we prioritize the JobService data (disk) 
            // because activities update it with fine-grained progress.
            // We only query the workflow if the JobService record is missing or very behind.
            if (status === 'running' && !job) {
                try {
                    const state = await handle.query('getProgress');
                    response.progress = state.progress;
                    response.message = state.message;
                } catch (e) {
                    response.message = 'Workflow starting...';
                }
            }

            // 2. If completed, it should have been updated by the activity, 
            // but we double-check here just in case.
            if (status === 'completed') {
                const result = await handle.result();
                response.status = 'completed';
                response.progress = 100;
                response.message = 'Complete';
                response.result = result;
                
                // Ensure persistence
                await JobService.completeJob(jobId, result);
            } else if (status === 'failed' || status === 'terminated') {
                response.status = 'error';
                response.error = 'Workflow failed or was terminated.';
                await JobService.failJob(jobId, response.error);
            }

            res.json(response);

        } catch (err) {
            logger.error(`[Temporal] Error fetching status for ${jobId}:`, err);
            
            // Fallback to JobService if Temporal fails
            const job = await JobService.getJob(jobId);
            if (job) {
                return res.json(job);
            }
            res.status(404).json({ error: 'Job not found.' });
        }
    }

    /**
     * Returns the most recent transcription job.
     */
    async getLatestJob(req, res) {
        try {
            // Re-use getAllJobs logic but just grab the first one
            const result = await JobService.getAllJobs(1, 1);
            if (result.data.length === 0) {
                return res.status(404).json({ error: 'No jobs found.' });
            }
            res.json(result.data[0]);
        } catch (err) {
            logger.error('[History] Failed to fetch latest job:', err);
            res.status(500).json({ error: 'Failed to fetch latest job.' });
        }
    }

    /**
     * Handles speaker enrollment.
     */
    async enrollSpeaker(req, res, next) {
        const { embedding_file, speaker_id, name, job_id } = req.body;

        if (!embedding_file || !speaker_id || !name) {
            return res.status(400).json({ error: 'Missing required fields: embedding_file, speaker_id, name' });
        }

        // Safety: Ensure the path is within the uploads/embedded directory
        if (!embedding_file.includes('embedded')) {
            return res.status(400).json({ error: 'Invalid embedding file path.' });
        }

        try {
            logger.info(`[Speaker] Enrolling speaker ${name} (${speaker_id})`);
            
            // Execute the VoiceEnrollment.py script
            const result = await PythonService.runScript('diarize/Enrollment/VoiceEnrollment.py', [
                'enroll',
                embedding_file,
                speaker_id,
                name
            ]);

            // Persist the name update into the Job result if job_id is provided
            if (job_id) {
                const job = await JobService.getJob(job_id);
                if (job && job.result) {
                    // Initialize if missing
                    if (!job.result.speaker_map) job.result.speaker_map = {};
                    
                    // Update the speaker_map
                    const oldName = job.result.speaker_map[speaker_id];
                    job.result.speaker_map[speaker_id] = name;
                    
                    // Update speaker segments if they exist
                    if (job.result.speaker_segments) {
                        job.result.speaker_segments = job.result.speaker_segments.map(seg => {
                            if (seg.speaker === oldName || seg.speaker === speaker_id || seg.speaker === 'Speaker ' + speaker_id.split('_')[1]) {
                                return { ...seg, speaker: name };
                            }
                            return seg;
                        });
                    }
                    
                    // Also update the transcription result text if possible
                    if (job.result.transcription) {
                         const regex = new RegExp(oldName + ":", "g");
                         job.result.transcription = job.result.transcription.replace(regex, name + ":");
                    }
                    
                    await JobService.saveJob(job);
                    logger.info(`[Speaker] Updated Job ${job_id} result: ${oldName} -> ${name}`);
                }
            }

            res.json(result);
        } catch (err) {
            logger.error('[Speaker] Enrollment failed:', err);
            res.status(500).json({ 
                error: 'Speaker enrollment failed.',
                details: err.message 
            });
        }
    }

    /**
     * Re-identifies speakers in an existing job against the current library.
     */
    async reidentifySpeakers(req, res, next) {
        const { embedding_file, job_id } = req.body;

        if (!embedding_file) {
            return res.status(400).json({ error: 'Missing embedding_file.' });
        }

        try {
            logger.info(`[Speaker] Re-identifying speakers in ${embedding_file}`);
            
            // Execute the VoiceEnrollment.py script identify command
            const result = await PythonService.runScript('diarize/Enrollment/VoiceEnrollment.py', [
                'identify',
                embedding_file,
                '0.70' // Use the updated sensitivity threshold
            ]);

            // Persist the re-identification update into the Job result if job_id is provided
            if (job_id && result.matches) {
                const job = await JobService.getJob(job_id);
                if (job && job.result) {
                    let updated = false;
                    for (const [speaker_id, match] of Object.entries(result.matches)) {
                        if (match.name) {
                            job.result.speaker_map[speaker_id] = match.name;
                            if (job.result.speaker_segments) {
                                job.result.speaker_segments = job.result.speaker_segments.map(seg => {
                                    if (seg.raw_speaker === speaker_id) {
                                        return { ...seg, speaker: match.name };
                                    }
                                    return seg;
                                });
                            }
                            updated = true;
                        }
                    }
                    if (updated) {
                        await JobService.saveJob(job);
                        logger.info(`[Speaker] Updated Job ${job_id} with re-identified names.`);
                    }
                }
            }

            res.json(result);
        } catch (err) {
            logger.error('[Speaker] Re-identification failed:', err);
            res.status(500).json({ 
                error: 'Speaker re-identification failed.',
                details: err.message 
            });
        }
    }

    /**
     * Returns the transcription history with pagination.
     */
    async getHistory(req, res) {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 10;

        try {
            const result = await JobService.getAllJobs(page, limit);
            res.json(result);
        } catch (err) {
            logger.error('[History] Failed to fetch history:', err);
            res.status(500).json({ error: 'Failed to fetch history.' });
        }
    }

    /**
     * Returns a list of available Whisper models.
     */
    getAvailableModels(req, res) {
        res.json({
            default: config.whisper.defaultModel,
            available: config.whisper.availableModels
        });
    }
}

module.exports = new TranscriptionController();
