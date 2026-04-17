<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\TranscriptionController;

Route::post('/transcribe', [TranscriptionController::class, 'transcribe']);
Route::post('/update-transcription', [TranscriptionController::class, 'updateTranscription']);
Route::post('/enroll-speaker', [TranscriptionController::class, 'enrollSpeaker']);

Route::get('/user', function (Request $request) {
    return $request->user();
})->middleware('auth:sanctum');
