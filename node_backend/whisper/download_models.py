import os
import torch
import torchaudio
from faster_whisper import WhisperModel
from speechbrain.inference.speaker import EncoderClassifier

def download_models():
    print("Starting model downloads...")
    
    # 1. Silero VAD
    print("Downloading Silero VAD...")
    model, utils = torch.hub.load(repo_or_dir='snakers4/silero-vad',
                                  model='silero_vad',
                                  force_reload=False,
                                  trust_repo=True)
    print("Silero VAD downloaded.")

    # 2. SpeechBrain ECAPA-TDNN
    print("Downloading SpeechBrain ECAPA-TDNN...")
    # This will use the HF_HOME environment variable set by PythonService.js
    classifier = EncoderClassifier.from_hparams(source="speechbrain/spkrec-ecapa-voxceleb")
    print("SpeechBrain ECAPA-TDNN downloaded.")

    # 3. Faster-Whisper (Large-v3)
    print("Downloading Faster-Whisper Large-v3...")
    # We just initialize it to trigger the download
    WhisperModel("large-v3", device="cpu", compute_type="int8")
    print("Faster-Whisper Large-v3 downloaded.")

    print("\nAll models downloaded successfully and cached in the storage directory.")

if __name__ == "__main__":
    download_models()
