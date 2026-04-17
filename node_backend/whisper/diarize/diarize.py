import sys
import json
import os
import argparse
import warnings
import numpy as np
import torch
import torchaudio
from numpy.linalg import norm
from speechbrain.inference.speaker import EncoderClassifier
from sklearn.cluster import AgglomerativeClustering
# Import hdbscan for more robust clustering
try:
    import hdbscan
except ImportError:
    hdbscan = None

# Suppress warnings
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["PYTHONWARNINGS"] = "ignore"
warnings.filterwarnings("ignore")

def get_cosine_similarity(v1, v2):
    v1, v2 = np.array(v1), np.array(v2)
    denominator = (norm(v1) * norm(v2))
    return float(np.dot(v1, v2) / denominator) if denominator != 0 else 0.0

def segment_audio_vad(audio_path):
    model, utils = torch.hub.load(repo_or_dir='snakers4/silero-vad', model='silero_vad', force_reload=False, trust_repo=True)
    (get_speech_timestamps, _, read_audio, _, _) = utils
    wav = read_audio(audio_path, sampling_rate=16000)
    ts = get_speech_timestamps(wav, model, sampling_rate=16000)
    return [{"start": round(t['start'] / 16000, 3), "end": round(t['end'] / 16000, 3)} for t in ts]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('audio_file')
    # Default to None for num_speakers to allow HDBSCAN to determine the number of clusters
    parser.add_argument('--num_speakers', type=int, default=None) 
    parser.add_argument('--identify', action='store_true')
    parser.add_argument('--min_speakers', type=int, default=1)
    parser.add_argument('--max_speakers', type=int, default=20)
    parser.add_argument('--diar_device', type=str, default='cpu')
    parser.add_argument('--reference', type=str, default=None)
    args = parser.parse_args()
    audio_path = os.path.abspath(args.audio_file)

    try:
        # VAD
        vad_segments = segment_audio_vad(audio_path)
        
        # Embeddings
        classifier = EncoderClassifier.from_hparams(source="speechbrain/spkrec-ecapa-voxceleb", run_opts={"device": args.diar_device})
        waveform, sample_rate = torchaudio.load(audio_path)
        if sample_rate != 16000:
            waveform = torchaudio.transforms.Resample(sample_rate, 16000)(waveform)
            sample_rate = 16000

        embeddings = []
        valid_segments = []
        
        # Process each VAD segment directly for embedding
        for seg in vad_segments:
            start_sample = int(seg["start"] * sample_rate)
            end_sample = int(seg["end"] * sample_rate)
            
            segment_waveform = waveform[:, start_sample:end_sample]
            
            # Ensure the segment is long enough to get a meaningful embedding
            # Using a minimum length of 0.3 seconds (4800 samples at 16kHz)
            if segment_waveform.shape[1] < 0.3 * sample_rate: 
                continue
                
            with torch.no_grad():
                # Generate embedding for the entire VAD segment
                emb = classifier.encode_batch(segment_waveform).cpu().numpy().flatten()
                embeddings.append(emb / (norm(emb) + 1e-6))
                # Store the VAD segment's start and end times
                valid_segments.append({"start": seg["start"], "end": seg["end"]})

        if not embeddings:
            print(json.dumps({"segments": []}))
            return

        # Clustering
        embeddings_np = np.array(embeddings, dtype=np.float64)
        labels = None

        if hdbscan:
            # HDBSCAN Clustering
            # min_cluster_size can be influenced by args.min_speakers
            min_cluster_size = max(3, args.min_speakers) if args.min_speakers else 3
            clusterer = hdbscan.HDBSCAN(min_cluster_size=min_cluster_size, metric='cosine', algorithm='generic', cluster_selection_method='eom', gen_min_span_tree=True)
            labels = clusterer.fit_predict(embeddings_np)
            print(f"DEBUG: HDBSCAN labels: {np.unique(labels)}", file=sys.stderr)

        # Fallback to AgglomerativeClustering if HDBSCAN is not available or found too few clusters
        if labels is None or len(np.unique(labels)) <= 1:
            print("DEBUG: Falling back to AgglomerativeClustering", file=sys.stderr)
            # Use max_speakers to guide AgglomerativeClustering if num_speakers was not explicitly set
            n_clusters = args.num_speakers if args.num_speakers is not None else (args.max_speakers if hdbscan and labels is not None and len(np.unique(labels)) <=1 else None)
            
            # If n_clusters is still None, we can try to infer it or use a default.
            # A common approach is to use distance_threshold instead of n_clusters.
            # Increased distance_threshold to potentially merge more clusters (reduce speaker count).
            distance_threshold = 0.6 # Tuned value to encourage merging

            clusterer = AgglomerativeClustering(n_clusters=n_clusters, metric='cosine', linkage='average', distance_threshold=distance_threshold if n_clusters is None else None)
            labels = clusterer.fit_predict(embeddings_np)
            print(f"DEBUG: Agglomerative labels: {np.unique(labels)}", file=sys.stderr)
        
        # Relabel clusters to be contiguous SPEAKER_XX
        unique_labels = sorted([l for l in np.unique(labels) if l != -1])
        if not unique_labels: # Handle case where all are noise (-1) or no clusters found
            print(json.dumps({"segments": []}))
            return

        label_to_id = {label: f"SPEAKER_{i:02d}" for i, label in enumerate(unique_labels)}
        final_labels = np.array([label_to_id[l] if l != -1 else "SPEAKER_-1" for l in labels])

        # Merge segments
        diar_segments = []
        speaker_map = {}
        current_spk_idx = 0
        
        for i, label in enumerate(final_labels):
            if label == "SPEAKER_-1": continue # Skip noise segments

            spk_id = label
            if spk_id not in speaker_map:
                speaker_map[spk_id] = f"Speaker {current_spk_idx + 1}" # Assign a human-readable name
                current_spk_idx += 1

            # Merging logic: merge if same speaker and gap < 0.5s
            if diar_segments and diar_segments[-1]["speaker"] == spk_id and (valid_segments[i]["start"] - diar_segments[-1]["end"]) < 0.5:
                diar_segments[-1]["end"] = valid_segments[i]["end"]
            else:
                diar_segments.append({"speaker": spk_id, "start": valid_segments[i]["start"], "end": valid_segments[i]["end"]})

        # Assign final speaker names based on the generated map
        final_speaker_segments = []
        for seg in diar_segments:
            final_speaker_segments.append({
                "speaker": speaker_map.get(seg["speaker"], seg["speaker"]), # Use mapped name or original ID
                "start": seg["start"],
                "end": seg["end"]
            })

        print(json.dumps({
            "segments": final_speaker_segments, 
            "speaker_map": {v: k for k, v in speaker_map.items()} # Invert map for output consistency if needed
        }))

    except Exception as e:
        import traceback
        print(json.dumps({"error": str(e), "trace": traceback.format_exc()}))

if __name__ == "__main__":
    main()
