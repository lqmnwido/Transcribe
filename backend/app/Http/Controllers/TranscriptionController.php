<?php

namespace App\Http\Controllers;

use App\Traits\AudioChunker;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\Process\Process;
use Symfony\Component\Process\Exception\ProcessFailedException;
use Illuminate\Support\Facades\Log;

class TranscriptionController extends Controller
{
    use AudioChunker;

    protected $pythonExe;
    protected $whisperDir;
    protected $pythonCacheDir;
    protected $uploadDisk = 'local';
    protected $uploadDir = 'uploads';

    public function __construct()
    {
        $this->pythonExe = base_path('venv/Scripts/python.exe');
        $this->whisperDir = base_path('whisper');
        $this->pythonCacheDir = storage_path('app/python_cache');
    }

    private function getPythonEnv()
    {
        // Essential Windows environment variables for Python
        $env = [
            'HF_TOKEN' => config('services.hf.token'),
            'PYTHONHASHSEED' => '0',
            'PATH' => getenv('PATH'),
            'SYSTEMROOT' => getenv('SYSTEMROOT') ?: 'C:\WINDOWS',
            'SystemDrive' => getenv('SystemDrive') ?: 'C:',
            'TEMP' => getenv('TEMP') ?: sys_get_temp_dir(),
            'TMP' => getenv('TMP') ?: sys_get_temp_dir(),
            'USERNAME' => getenv('USERNAME') ?: 'user',
            'USERPROFILE' => getenv('USERPROFILE') ?: $this->pythonCacheDir,
            'LOCALAPPDATA' => getenv('LOCALAPPDATA') ?: $this->pythonCacheDir,
            'HOMEDRIVE' => getenv('HOMEDRIVE') ?: 'C:',
            'HOMEPATH' => getenv('HOMEPATH') ?: '\\',
            'TORCHINDUCTOR_CACHE_DIR' => $this->pythonCacheDir . '/torch_inductor',
            'HF_HOME' => $this->pythonCacheDir . '/hf_home',
            'XDG_CACHE_HOME' => $this->pythonCacheDir . '/xdg_cache',
            'PYTHONIOENCODING' => 'UTF-8',
        ];

        return $env;
    }

    public function transcribe(Request $request)
    {
        $request->validate([
            'file' => 'required|file|mimes:mp4,mp3,wav,m4a,ogg,webm,mov,avi',
        ]);

        $file = $request->file('file');
        $extension = $file->getClientOriginalExtension();
        $fileName = Str::uuid() . '.' . $extension;
        
        if (!Storage::disk($this->uploadDisk)->exists($this->uploadDir)) {
            Storage::disk($this->uploadDisk)->makeDirectory($this->uploadDir);
        }

        // Store the uploaded file
        $path = $file->storeAs($this->uploadDir, $fileName, $this->uploadDisk);
        $inputPath = Storage::disk($this->uploadDisk)->path($path);
        
        // Convert to WAV format using FFmpeg with optimized preset
        $fullWavPath = Storage::disk($this->uploadDisk)->path($this->uploadDir . '/' . Str::uuid() . '.wav');

        $localFfmpeg = $this->whisperDir . '/ffmpeg.exe';
        $ffmpegCmd = env('FFMPEG_PATH', file_exists($localFfmpeg) ? $localFfmpeg : 'ffmpeg');

        // Ensure FFmpeg is available - Mono (ac 1) is better for diarization
        $ffmpegProcess = new Process([$ffmpegCmd, '-i', $inputPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '-preset', 'ultrafast', $fullWavPath]);
        $ffmpegProcess->setTimeout(300); // 5 minutes
        
        try {
            $ffmpegProcess->mustRun();
        } catch (ProcessFailedException $e) {
            return response()->json([
                'error' => 'FFmpeg conversion failed.',
                'details' => $e->getMessage(),
            ], 500);
        }

        // Get duration for diagnostics and adaptive model selection
        $audioDuration = $this->getAudioDuration($fullWavPath, $ffmpegCmd);

        $transcribeScript = $this->whisperDir . '/transcribe.py';
        
        // -----------------------------
        // 1. Adaptive Model Selection
        // -----------------------------
        $modelName = ($audioDuration < 60) ? 'small' : 'large-v3';

        $process = new Process([
            $this->pythonExe, 
            $transcribeScript, 
            $fullWavPath, 
            '--model', $modelName,
            '--identify'
        ]);
        
        // Use a very generous timeout for full-file processing (2 hours)
        $process->setTimeout(7200); 
        $process->setEnv($this->getPythonEnv());

        try {
            $process->run();
            if ($process->isSuccessful()) {
                $result = json_decode($process->getOutput(), true);
                
                if (isset($result['error'])) {
                    return response()->json([
                        'status' => 'error',
                        'error' => $result['error'],
                        'trace' => $result['trace'] ?? null
                    ], 500);
                }

                // Clean up files
                @unlink($inputPath);
                @unlink($fullWavPath);

                return response()->json([
                    'status' => 'success',
                    'transcription' => $result['transcription'] ?? '',
                    'segments' => $result['segments'] ?? [],
                    'speaker_segments' => $result['segments'] ?? [], 
                    'speaker_count' => count($result['speaker_map'] ?? []),
                    'speaker_map' => $result['speaker_map'] ?? [],
                    'embedding_files' => isset($result['embedding_file']) ? [$result['embedding_file']] : [],
                    'language' => $result['language'] ?? 'unknown',
                    'debug_info' => [
                        'duration' => $audioDuration,
                        'model' => $modelName . '-python'
                    ]
                ]);
            } else {
                return response()->json([
                    'status' => 'error',
                    'error' => 'Python process failed.',
                    'details' => $process->getErrorOutput()
                ], 500);
            }
        } catch (\Exception $e) {
            Log::error("Transcription Error: " . $e->getMessage());
            return response()->json([
                'status' => 'error',
                'error' => $e->getMessage()
            ], 500);
        }
    }

    public function updateTranscription(Request $request)
    {
        $request->validate([
            'job_id' => 'required|string',
            'segments' => 'required|array',
            'speaker_map' => 'required|array',
        ]);

        $jobId = $request->input('job_id');
        $data = [
            'segments' => $request->input('segments'),
            'speaker_map' => $request->input('speaker_map'),
        ];

        // Store the updated transcription in storage/app/transcriptions/{job_id}.json
        $filePath = 'transcriptions/' . $jobId . '.json';
        Storage::disk('local')->put($filePath, json_encode($data));

        return response()->json(['status' => 'success', 'message' => 'Transcription updated successfully']);
    }

    public function enrollSpeaker(Request $request)
    {
        $request->validate([
            'embedding_file' => 'required|string',
            'speaker_id' => 'required|string',
            'name' => 'required|string|max:50',
        ]);

        $enrollScript = $this->whisperDir . '/diarize/Enrollment/VoiceEnrollment.py';
        $embeddingFile = $request->input('embedding_file');
        
        // Safety: Ensure the path is within the storage/app/uploads/embedded directory
        if (!Str::contains($embeddingFile, 'embedded')) {
            return response()->json(['error' => 'Invalid embedding file path.'], 400);
        }

        $process = new Process([
            $this->pythonExe, 
            $enrollScript, 
            'enroll', 
            $embeddingFile, 
            $request->input('speaker_id'), 
            $request->input('name')
        ]);
        $process->setEnv($this->getPythonEnv());

        try {
            $process->run();
            if ($process->isSuccessful()) {
                $result = json_decode($process->getOutput(), true);
                return response()->json($result);
            }
            return response()->json(['error' => $process->getErrorOutput()], 500);
        } catch (\Exception $e) {
            return response()->json(['error' => $e->getMessage()], 500);
        }
    }
}
