import sys
import json
import os
import argparse
import warnings

# Suppress warnings
warnings.filterwarnings("ignore")
os.environ["PYTHONWARNINGS"] = "ignore"

try:
    import torch
    import torchaudio
    from pyannote.audio import Pipeline
except ImportError as e:
    print(json.dumps({"error": f"Import error: {str(e)}"}))
    sys.exit(1)

from embeddings import save_speaker_embeddings
import numpy as np
from numpy.linalg import norm

def get_cosine_similarity(v1, v2):
    """Calculates the cosine similarity between two vectors."""
    v1 = np.array(v1)
    v2 = np.array(v2)
    denominator = (norm(v1) * norm(v2))
    if denominator == 0:
        return 0.0
    return float(np.dot(v1, v2) / denominator)

def identify_speakers(npz_file, threshold=0.85):
    """Compares all speakers in an NPZ file against the enrolled library."""
    LIBRARY_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Enrollment", "library")
    
    if not os.path.exists(npz_file):
        return {}
    
    if not os.path.exists(LIBRARY_PATH) or not os.listdir(LIBRARY_PATH):
        return {}

    try:
        new_data = np.load(npz_file)
        library_files = [f for f in os.listdir(LIBRARY_PATH) if f.endswith(".npz")]
        
        results = {}
        for speaker_id in new_data.keys():
            v_new = new_data[speaker_id]
            best_match = None
            max_score = 0.0
            
            for lib_file in library_files:
                name = os.path.splitext(lib_file)[0]
                lib_data = np.load(os.path.join(LIBRARY_PATH, lib_file))
                v_lib = lib_data['embedding']
                score = get_cosine_similarity(v_new, v_lib)
                
                if score > max_score:
                    max_score = score
                    best_match = name
            
            if max_score >= threshold:
                results[speaker_id] = {
                    "name": best_match,
                    "confidence": round(max_score, 4)
                }
        return results
    except Exception:
        return {}

def main():
    parser = argparse.ArgumentParser(description='Speaker Diarization')
    parser.add_argument('audio_file', help='Path to audio file')
    parser.add_argument('--num_speakers', type=int)
    parser.add_argument('--min_speakers', type=int)
    parser.add_argument('--max_speakers', type=int)
    parser.add_argument('--identify', action='store_true', help='Identify speakers against library')
    
    args = parser.parse_args()

    # Normalize path for Windows
    audio_path = os.path.abspath(args.audio_file)

    if not os.path.exists(audio_path):
        print(json.dumps({"error": f"Audio file not found at {audio_path}"}))
        return

    hf_token = os.getenv("HF_TOKEN")
    
    try:
        # Load audio to verify it's readable and get duration
        waveform, sample_rate = torchaudio.load(audio_path)
        duration = waveform.shape[1] / sample_rate
        
        # Initialize Pipeline
        pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-community-1",
            token=hf_token if hf_token else True
        )
        
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        pipeline.to(device)

        # Diarization parameters
        params = {}
        if args.num_speakers: params["num_speakers"] = args.num_speakers
        if args.min_speakers: params["min_speakers"] = args.min_speakers
        if args.max_speakers: params["max_speakers"] = args.max_speakers

        # Run diarization
        diarization_output = pipeline(audio_path, **params)

        # Save embeddings to file
        embedding_file_path = save_speaker_embeddings(diarization_output, audio_path)

        # In pyannote.audio 4.x, the pipeline returns a DiarizeOutput object
        if hasattr(diarization_output, "speaker_diarization"):
            diarization = diarization_output.speaker_diarization
        else:
            diarization = diarization_output

        segments = []
        for turn, _, speaker in diarization.itertracks(yield_label=True):
            segments.append({
                "speaker": str(speaker),
                "start": round(float(turn.start), 3),
                "end": round(float(turn.end), 3),
                "duration": round(float(turn.end - turn.start), 3)
            })

        # Identify speakers if requested
        identified_matches = {}
        if args.identify and embedding_file_path and os.path.exists(embedding_file_path):
            identified_matches = identify_speakers(embedding_file_path)

        if not segments:
            print(json.dumps({"error": "Diarization returned no segments"}))
        else:
            final_output = {
                "segments": segments,
                "embedding_file": embedding_file_path,
                "identified_speakers": identified_matches
            }
            print(json.dumps(final_output))

    except Exception as e:
        import traceback
        print(json.dumps({
            "error": str(e),
            "trace": traceback.format_exc()
        }))


    except Exception as e:
        import traceback
        print(json.dumps({
            "error": str(e),
            "trace": traceback.format_exc()
        }))

if __name__ == "__main__":
    main()
