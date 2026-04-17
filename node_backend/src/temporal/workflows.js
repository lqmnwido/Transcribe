const { proxyActivities, setHandler, defineQuery, Promise: TemporalPromise } = require('@temporalio/workflow');

// Define the query for progress
const progressQuery = defineQuery('getProgress');

/**
 * Temporal Workflow Definition
 */
const { 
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
} = proxyActivities({
    startToCloseTimeout: '4 hours',
    retry: {
        initialInterval: '10s',
        maximumAttempts: 3
    }
});

async function transcriptionWorkflow(inputPath, modelName, jobId, diarizationConfig = {}) {
    let state = {
        progress: 0,
        message: 'Initializing workflow...',
        status: 'running'
    };

    // Set up the query handler so the API can "ask" for state
    setHandler(progressQuery, () => state);

    let wavPath = null;
    let transcriptionResult = { transcription: '', segments: [], speaker_map: {}, speaker_segments: [] };
    let summary = null;
    let allCleanupPaths = [inputPath];

    try {
        // Sync initial state
        await syncJobStatus(jobId, { progress: 0, message: 'Starting...' });

        // Step 0: Detect GPU Capabilities
        state.message = 'Detecting GPU performance...';
        await syncJobStatus(jobId, { message: state.message });
        const gpuInfo = await getGpuInfo();
        const isHighEndGpu = gpuInfo.vram_gb >= 10.0;
        
        // Step 1: Audio Conversion
        state.message = 'Converting audio format...';
        state.progress = 5;
        await syncJobStatus(jobId, { progress: 5, message: state.message });
        wavPath = await convertAudioToWav(inputPath);
        allCleanupPaths.push(wavPath);

        // Step 2: Get Duration
        state.message = 'Analyzing audio duration...';
        state.progress = 10;
        await syncJobStatus(jobId, { progress: 10, message: state.message });
        const duration = await getAudioDuration(wavPath);

        // --- STEP 1: AI TRANSCRIPTION (CHUNKED) ---
        let transcriptionSegments = [];
        let language = null;
        const CHUNK_DURATION = 600; // 10 minute chunks (more stable for diarization)

        if (duration > CHUNK_DURATION) {
            state.message = `Long audio (${Math.round(duration/60)}m). Mode: Sequential (Safe & Steady)`;
            state.progress = 15;
            await syncJobStatus(jobId, { progress: 15, message: state.message });
            
            const chunks = await splitAudioChunks(wavPath, CHUNK_DURATION);
            allCleanupPaths.push(...chunks);

            const chunkResults = [];
            
            // ALWAYS RUN SEQUENTIALLY: 
            // 1. Lower GPU strain (cards stay cool).
            // 2. Smooth, real-time progress bars using weight-based formula.
            // 3. Reliable memory management for all GPU sizes.
            for (let i = 0; i < chunks.length; i++) {
                state.message = `AI Engine: Transcribing chunk ${i+1}/${chunks.length}...`;
                await syncJobStatus(jobId, { message: state.message });
                const res = await runTranscription(chunks[i], modelName, jobId, true, { index: i, total: chunks.length, isParallel: false }, state.message, diarizationConfig);
                chunkResults.push(res);
            }

            let currentTimeOffset = 0;
            chunkResults.forEach((res) => {
                if (res.segments) {
                    const adjusted = res.segments.map(seg => {
                        const newSeg = {
                            ...seg,
                            start: seg.start + currentTimeOffset,
                            end: seg.end + currentTimeOffset
                        };
                        if (seg.words) {
                            newSeg.words = seg.words.map(w => ({
                                ...w,
                                start: w.start + currentTimeOffset,
                                end: w.end + currentTimeOffset
                            }));
                        }
                        return newSeg;
                    });
                    transcriptionSegments.push(...adjusted);
                }
                currentTimeOffset += CHUNK_DURATION;
            });
            language = chunkResults[0].language;
        } else {
            state.message = 'AI Engine: Transcribing audio...';
            state.progress = 15;
            await syncJobStatus(jobId, { progress: 15, message: state.message });
            
            const res = await runTranscription(wavPath, modelName, jobId, true, null, state.message, diarizationConfig);
            transcriptionSegments = res.segments;
            language = res.language;
        }

        // --- STEP 2: DIARIZATION (CHUNKED OR GLOBAL) ---
        let globalDiarSegments = [];
        let finalEmbeddingFile = null;
        let globalIdentifiedSpeakers = {};

        if (duration > CHUNK_DURATION) {
            state.message = 'AI Engine: Analyzing speaker identity in chunks (Safe Mode)...';
            state.progress = 50;
            await syncJobStatus(jobId, { progress: 50, message: state.message });

            const diarizationChunks = await splitAudioChunks(wavPath, CHUNK_DURATION);
            allCleanupPaths.push(...diarizationChunks);

            // Merge Voiceprints across all chunks
            state.message = 'AI Engine: Analyzing speaker identity across chunks...';
            state.progress = 75;
            await syncJobStatus(jobId, { progress: 75, message: state.message });

            let previousEmbeddingFile = null;
            const diarizationResults = [];
            
            for (let i = 0; i < diarizationChunks.length; i++) {
                state.message = `AI Engine: Diarizing chunk ${i+1}/${diarizationChunks.length}...`;
                await syncJobStatus(jobId, { message: state.message });
                
                // Pass previous embedding file as reference
                const res = await runDiarization(diarizationChunks[i], jobId, true, state.message, diarizationConfig, previousEmbeddingFile);
                diarizationResults.push(res);
                
                // Update reference file for the next chunk
                if (res.embedding_file) {
                    previousEmbeddingFile = res.embedding_file;
                }
            }

            // Merge Voiceprints for final alignment
            const npzFiles = diarizationResults.map(r => r.embedding_file).filter(f => f !== null);
            const globalSpeakerMapping = await mergeSpeakerChunks(npzFiles);

            // Stitch segments back together with mapped speaker IDs
            let currentTimeOffset = 0;
            diarizationResults.forEach((res, i) => {
                if (res.segments) {
                    const mapped = res.segments.map(seg => ({
                        ...seg,
                        start: seg.start + currentTimeOffset,
                        end: seg.end + currentTimeOffset,
                        speaker: globalSpeakerMapping[`${i}_${seg.speaker}`] || seg.speaker
                    }));
                    globalDiarSegments.push(...mapped);
                }
                
                // Add any identified names from this chunk to global
                if (res.identified_speakers) {
                    Object.entries(res.identified_speakers).forEach(([localId, info]) => {
                        const globalId = globalSpeakerMapping[`${i}_${localId}`];
                        if (globalId && info.name && !globalIdentifiedSpeakers[globalId]) {
                            globalIdentifiedSpeakers[globalId] = info;
                        }
                    });
                }
                currentTimeOffset += CHUNK_DURATION;
            });
            finalEmbeddingFile = npzFiles[0]; // Use the first one as a reference
        } else {
            state.message = 'AI Engine: Analyzing global speaker identity (Diarization)...';
            state.progress = 50;
            await syncJobStatus(jobId, { progress: 50, message: state.message });
            
            const diarizationResult = await runDiarization(wavPath, jobId, true, state.message, diarizationConfig);
            globalDiarSegments = diarizationResult.segments;
            finalEmbeddingFile = diarizationResult.embedding_file;
            globalIdentifiedSpeakers = diarizationResult.identified_speakers || {};
        }

        // --- STEP 3: ALIGNMENT & MERGING ---
        state.message = 'Finalizing speaker alignment...';
        state.progress = 85;
        await syncJobStatus(jobId, { progress: 85, message: state.message });

        const speakerNames = {}; 

        const getSpeakerName = (rawId) => {
            if (globalIdentifiedSpeakers[rawId]) return globalIdentifiedSpeakers[rawId].name;
            if (!speakerNames[rawId]) {
                const count = Object.keys(speakerNames).length + 1;
                speakerNames[rawId] = `Speaker ${count.toString().padStart(2, '0')}`;
            }
            return speakerNames[rawId];
        };

        const finalSegments = [];
        let fullText = "";

        // Align every transcription segment with the best-matching diarization speaker
        transcriptionSegments.forEach(tSeg => {
            if (tSeg.words && tSeg.words.length > 0) {
                // GRANULAR ALIGNMENT: Iterate through words to detect speaker changes within a segment
                let currentSpeaker = null;
                let currentSubSegment = null;

                tSeg.words.forEach(word => {
                    let bestSpeaker = "Unknown";
                    let maxOverlap = 0;

                    globalDiarSegments.forEach(dSeg => {
                        const overlap = Math.max(0, Math.min(word.end, dSeg.end) - Math.max(word.start, dSeg.start));
                        if (overlap > maxOverlap) {
                            maxOverlap = overlap;
                            bestSpeaker = dSeg.speaker;
                        }
                    });

                    const speakerName = getSpeakerName(bestSpeaker);
                    
                    if (speakerName !== currentSpeaker) {
                        // Speaker changed! Flush the previous sub-segment
                        if (currentSubSegment) {
                            currentSubSegment.duration = Math.round((currentSubSegment.end - currentSubSegment.start) * 1000) / 1000;
                            finalSegments.push(currentSubSegment);
                            fullText += `${currentSpeaker}: ${currentSubSegment.text.trim()}\n`;
                        }
                        currentSpeaker = speakerName;
                        currentSubSegment = {
                            start: word.start,
                            end: word.end,
                            text: word.word + " ",
                            speaker: speakerName,
                            raw_speaker: bestSpeaker
                        };
                    } else {
                        // Same speaker, just extend the segment
                        currentSubSegment.end = word.end;
                        currentSubSegment.text += word.word + " ";
                    }
                });

                // Flush final sub-segment
                if (currentSubSegment) {
                    currentSubSegment.duration = Math.round((currentSubSegment.end - currentSubSegment.start) * 1000) / 1000;
                    currentSubSegment.text = currentSubSegment.text.trim();
                    finalSegments.push(currentSubSegment);
                    fullText += `${currentSpeaker}: ${currentSubSegment.text}\n`;
                }
            } else {
                // FALLBACK: Traditional segment-level alignment
                let bestSpeaker = "Unknown";
                let maxOverlap = 0;

                globalDiarSegments.forEach(dSeg => {
                    const overlap = Math.max(0, Math.min(tSeg.end, dSeg.end) - Math.max(tSeg.start, dSeg.start));
                    if (overlap > maxOverlap) {
                        maxOverlap = overlap;
                        bestSpeaker = dSeg.speaker;
                    }
                });

                const speakerName = getSpeakerName(bestSpeaker);
                const entry = {
                    start: tSeg.start,
                    end: tSeg.end,
                    text: tSeg.text,
                    speaker: speakerName,
                    raw_speaker: bestSpeaker,
                    duration: tSeg.duration
                };
                finalSegments.push(entry);
                fullText += `${speakerName}: ${tSeg.text}\n`;
            }
        });

        transcriptionResult = {
            transcription: fullText.trim(),
            segments: finalSegments,
            speaker_map: speakerNames,
            embedding_file: finalEmbeddingFile,
            language: language
        };

        // Step 4: Summarize
        state.message = 'AI Engine: Summarizing transcription...';
        state.progress = 95;
        await syncJobStatus(jobId, { progress: 95, message: state.message });
        if (transcriptionResult.transcription) {
            summary = await summarizeText(transcriptionResult.transcription);
        }

        state.progress = 100;
        state.message = 'Complete';
        state.status = 'completed';

        const result = {
            status: 'completed',
            transcription: transcriptionResult.transcription,
            segments: transcriptionResult.segments,
            speaker_segments: transcriptionResult.segments, 
            speaker_map: transcriptionResult.speaker_map,
            embedding_files: [transcriptionResult.embedding_file],
            summary: summary,
            duration: duration,
            language: transcriptionResult.language
        };

        // Final sync
        await syncJobStatus(jobId, { status: 'completed', progress: 100, message: 'Complete', result });

        return result;

    } catch (err) {
        state.status = 'failed';
        state.message = `Error: ${err.message}`;
        await syncJobStatus(jobId, { status: 'error', message: state.message, error: err.message });
        throw err;
    } finally {
        await cleanupFiles(allCleanupPaths);
    }
}
module.exports = { transcriptionWorkflow, progressQuery };
