<?php

namespace App\Traits;

use Illuminate\Support\Facades\Storage;
use Symfony\Component\Process\Process;
use Illuminate\Support\Str;

trait AudioChunker
{
    /**
     * Get the duration of an audio file in seconds.
     */
    protected function getAudioDuration($filePath, $ffmpegCmd)
    {
        // Try ffprobe (usually comes with ffmpeg)
        $ffprobeCmd = str_replace('ffmpeg', 'ffprobe', $ffmpegCmd);
        if ($ffprobeCmd === $ffmpegCmd) {
            $ffprobeCmd = 'ffprobe';
        }

        $process = new Process([
            $ffprobeCmd, 
            '-v', 'error', 
            '-show_entries', 'format=duration', 
            '-of', 'default=noprint_wrappers=1:nokey=1', 
            $filePath
        ]);
        
        $process->run();
        
        if ($process->isSuccessful()) {
            return (float) trim($process->getOutput());
        }

        return 0;
    }

    /**
     * Split audio into chunks and return paths to chunk files.
     */
    protected function getAudioChunks($filePath, $ffmpegCmd, $chunkDuration = 600)
    {
        $duration = $this->getAudioDuration($filePath, $ffmpegCmd);
        if ($duration <= $chunkDuration) {
            return [
                [
                    'path' => $filePath,
                    'offset' => 0,
                    'duration' => $duration
                ]
            ];
        }

        $chunks = [];
        for ($offset = 0; $offset < $duration; $offset += $chunkDuration) {
            $chunkFileName = Str::uuid() . '_chunk.wav';
            $chunkPath = Storage::disk('local')->path('uploads/' . $chunkFileName);
            
            // Extract chunk: ffmpeg -ss [start] -t [duration] -i [input] [output]
            $process = new Process([
                $ffmpegCmd,
                '-ss', (string)$offset,
                '-t', (string)$chunkDuration,
                '-i', $filePath,
                '-c', 'copy', // Fast split without re-encoding
                $chunkPath
            ]);
            
            $process->run();
            
            if ($process->isSuccessful()) {
                $chunks[] = [
                    'path' => $chunkPath,
                    'offset' => $offset,
                    'duration' => min($chunkDuration, $duration - $offset)
                ];
            }
        }

        return $chunks;
    }

    /**
     * Shift timestamps in Whisper segments by a given offset.
     */
    protected function shiftSegments($segments, $offsetInSeconds)
    {
        $offsetMs = $offsetInSeconds * 1000;

        foreach ($segments as &$segment) {
            if (isset($segment['offsets'])) {
                $segment['offsets']['from'] += $offsetMs;
                $segment['offsets']['to'] += $offsetMs;
            }
            
            // Recalculate human readable timestamps if they exist
            if (isset($segment['timestamps'])) {
                $segment['timestamps']['from'] = $this->msToTimestamp($segment['offsets']['from']);
                $segment['timestamps']['to'] = $this->msToTimestamp($segment['offsets']['to']);
            }
        }

        return $segments;
    }

    /**
     * Shift timestamps in Diarization segments by a given offset.
     */
    protected function shiftDiarization($diarization, $offsetInSeconds)
    {
        foreach ($diarization as &$segment) {
            if (isset($segment['start'])) {
                $segment['start'] += $offsetInSeconds;
            }
            if (isset($segment['end'])) {
                $segment['end'] += $offsetInSeconds;
            }
        }

        return $diarization;
    }

    /**
     * Convert milliseconds to HH:MM:SS,ms format.
     */
    private function msToTimestamp($ms)
    {
        $seconds = floor($ms / 1000);
        $milli = $ms % 1000;
        $hours = floor($seconds / 3600);
        $minutes = floor(($seconds / 60) % 60);
        $seconds = $seconds % 60;

        return sprintf('%02d:%02d:%02d,%03d', $hours, $minutes, $seconds, $milli);
    }
}
