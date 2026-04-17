import sys
import json
import os
import argparse
import warnings
import torch
import torchaudio
from pyannote.audio import Pipeline
from faster_whisper import WhisperModel
import numpy as np
from numpy.linalg import norm

# Suppress warnings
warnings.filterwarnings("ignore")
os.environ["PYTHONWARNINGS"] = "ignore"
# Fix for Windows getpass.getuser() / pwd module issue
if "USERNAME" not in os.environ:
    os.environ["USERNAME"] = "user"

def get_cosine_similarity(v1, v2):
    v1 = np.array(v1)
    v2 = np.array(v2)
    denominator = (norm(v1) * norm(v2))
    if denominator == 0:
        return 0.0
    return float(np.dot(v1, v2) / denominator)

def identify_speakers(npz_file, threshold=0.85):
    LIBRARY_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Enrollment", "library")
    if not os.path.exists(npz_file) or not os.path.exists(LIBRARY_PATH) or not os.listdir(LIBRARY_PATH):
        return {}

    try:
        new_data = np.load(npz_file)
        library_files = [f for f in os.listdir(LIBRARY_PATH) if f.endswith(".npz")]
        results = {}
        for speaker_id in new_data.keys():
            v_new = new_data[speaker_id]
            best_match, max_score = None, 0.0
            for lib_file in library_files:
                name = os.path.splitext(lib_file)[0]
                lib_data = np.load(os.path.join(LIBRARY_PATH, lib_file))
                v_lib = lib_data['embedding']
                score = get_cosine_similarity(v_new, v_lib)
                if score > max_score:
                    max_score, best_match = score, name
            if max_score >= threshold:
                results[speaker_id] = {"name": best_match, "confidence": round(max_score, 4)}
        return results
    except Exception:
        return {}

def main():
    parser = argparse.ArgumentParser(description='Diarization and Transcription with Faster-Whisper')
    parser.add_argument('audio_file', help='Path to audio file')
    parser.add_argument('--model', default='large-v3', help='Faster-Whisper model name')
    parser.add_argument('--device', default='cuda' if torch.cuda.is_available() else 'cpu', help='Device to use (cuda/cpu)')
    parser.add_argument('--compute_type', default='float16' if torch.cuda.is_available() else 'int8', help='Compute type')
    parser.add_argument('--identify', action='store_true', help='Identify speakers against library')
    parser.add_argument('--hf_token', help='HuggingFace token for pyannote')
    
    args = parser.parse_args()
    audio_path = os.path.abspath(args.audio_file)
    hf_token = args.hf_token or os.getenv("HF_TOKEN")

    if not os.path.exists(audio_path):
        print(json.dumps({"error": f"Audio file not found at {audio_path}"}))
        return

    try:
        # 1. DIARIZATION
        pipeline = Pipeline.from_pretrained("pyannote/speaker-diarization-community-1", token=hf_token if hf_token else True)
        pipeline.to(torch.device(args.device))
        diarization_output = pipeline(audio_path)

        # Import local embeddings helper
        diarize_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "diarize")
        sys.path.append(diarize_dir)
        from embeddings import save_speaker_embeddings
        embedding_file_path = save_speaker_embeddings(diarization_output, audio_path)

        diarization = diarization_output.speaker_diarization if hasattr(diarization_output, "speaker_diarization") else diarization_output
        diar_segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            diar_segments.append({
                "speaker": str(speaker),
                "start": round(float(turn.start), 3),
                "end": round(float(turn.end), 3)
            })

        # 2. IDENTIFICATION (Optional)
        identified_map = {}
        if args.identify and embedding_file_path:
            identified_map = identify_speakers(embedding_file_path)

        # 3. TRANSCRIPTION (Faster-Whisper)
        model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type)
        segments, info = model.transcribe(audio_path, beam_size=5, word_timestamps=True)
        
        whisper_segments = []
        full_text_list = []
        for s in segments:
            full_text_list.append(s.text)
            whisper_segments.append({
                "start": round(s.start, 3),
                "end": round(s.end, 3),
                "text": s.text.strip()
            })

        full_text = "".join(full_text_list).strip()
        
        # Strip initial prompt if it was hallucinated into the output
        # Use a prompt from env or default if not provided via args (though it is usually provided)
        prompt_to_strip = getattr(args, 'prompt', None)
        if prompt_to_strip and full_text.startswith(prompt_to_strip):
            full_text = full_text[len(prompt_to_strip):].strip()
            if whisper_segments and whisper_segments[0]["text"].startswith(prompt_to_strip):
                whisper_segments[0]["text"] = whisper_segments[0]["text"][len(prompt_to_strip):].strip()

        # 4. MERGE (Whisper Segments + Diarization)
        final_segments = []
        speaker_map = {}
        
        for w_seg in whisper_segments:
            w_start, w_end = w_seg["start"], w_seg["end"]
            
            # Find speaker with max overlap
            best_speaker, max_overlap = "Unknown", 0
            for d_seg in diar_segments:
                overlap = max(0, min(w_end, d_seg["end"]) - max(w_start, d_seg["start"]))
                if overlap > max_overlap:
                    max_overlap, best_speaker = overlap, d_seg["speaker"]
            
            # Map raw ID to Name or "Speaker 0X"
            if best_speaker not in speaker_map:
                if best_speaker in identified_map:
                    speaker_map[best_speaker] = identified_map[best_speaker]["name"]
                else:
                    speaker_map[best_speaker] = f"Speaker {len(speaker_map) + 1:02d}"
            
            final_segments.append({
                "start": w_start,
                "end": w_end,
                "duration": round(w_end - w_start, 3),
                "text": w_seg["text"],
                "speaker": speaker_map[best_speaker],
                "raw_speaker": best_speaker
            })

        print(json.dumps({
            "status": "success",
            "transcription": " ".join(full_text).strip(),
            "segments": final_segments,
            "speaker_map": speaker_map,
            "embedding_file": embedding_file_path,
            "language": info.language,
            "language_probability": info.language_probability
        }))

    except Exception as e:
        import traceback
        print(json.dumps({"error": str(e), "trace": traceback.format_exc()}))

if __name__ == "__main__":
    main()
