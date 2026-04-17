const express = require('express');
const multer = require('multer');
const config = require('../config');
const TranscriptionController = require('../controllers/TranscriptionController');
const SummarizationController = require('../controllers/SummarizationController');

const router = express.Router();

/**
 * Multer Middleware Setup
 * Configures temporary storage for uploaded files.
 */
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, config.uploadDir),
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + require('path').extname(file.originalname));
    }
});
const upload = multer({ 
    storage,
    limits: { fileSize: config.maxUploadSize }
});

/**
 * API ENDPOINTS
 */

// Route for audio/video transcription
router.post('/transcribe', upload.single('file'), (req, res, next) => {
    return TranscriptionController.transcribe(req, res, next);
});

// Route for summarizing text
router.post('/summarize', (req, res, next) => {
    return SummarizationController.summarize(req, res, next);
});

// Route for getting job status (Polling)
router.get('/jobs/:jobId', (req, res) => TranscriptionController.getJobStatus(req, res));

// Route for getting the latest job
router.get('/jobs/latest', (req, res) => TranscriptionController.getLatestJob(req, res));

// Route for re-identifying speakers
router.post('/reidentify-speakers', (req, res, next) => TranscriptionController.reidentifySpeakers(req, res, next));

// Route for enrolling a new speaker profile
router.post('/enroll-speaker', (req, res, next) => TranscriptionController.enrollSpeaker(req, res, next));

// Route for getting available Whisper models
router.get('/models', (req, res) => TranscriptionController.getAvailableModels(req, res));

// Route for getting transcription history
router.get('/history', (req, res) => TranscriptionController.getHistory(req, res));

module.exports = router;

/**
 * SUMMARY:
 * This router file defines the API surface area and injects necessary 
 * middleware (Multer) before delegating to the TranscriptionController.
 */
