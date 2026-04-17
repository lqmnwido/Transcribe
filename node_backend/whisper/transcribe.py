import sys
import json
import os
import argparse
import warnings
import textwrap
import numpy as np
import torch
import torchaudio
from numpy.linalg import norm
from faster_whisper import WhisperModel
from speechbrain.inference.speaker import EncoderClassifier
from sklearn.cluster import AgglomerativeClustering

# 1. SUPPRESS ALL CHATTY LOGS
os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
os.environ["PYTHONWARNINGS"] = "ignore"
warnings.filterwarnings("ignore")

if "USERNAME" not in os.environ:
    os.environ["USERNAME"] = "user"

def get_cosine_similarity(v1, v2):
    v1, v2 = np.array(v1), np.array(v2)
    denominator = (norm(v1) * norm(v2))
    return float(np.dot(v1, v2) / denominator) if denominator != 0 else 0.0

def load_voiceprint_library():
    """Loads all known speaker voiceprints from the library directory."""
    library_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "diarize", "Enrollment", "library")
    library = {}
    if os.path.exists(library_path):
        for file in os.listdir(library_path):
            if file.endswith(".npz"):
                name = os.path.splitext(file)[0]
                try:
                    data = np.load(os.path.join(library_path, file))
                    if 'embedding' in data:
                        library[name] = data['embedding']
                except Exception:
                    pass
    return library

def segment_audio_vad(audio_path, device='cpu'):
    # Load Silero VAD
    model, utils = torch.hub.load(repo_or_dir='snakers4/silero-vad',
                                  model='silero_vad',
                                  force_reload=False,
                                  trust_repo=True)
    (get_speech_timestamps, save_audio, read_audio, VADIteratorCollector, collect_chunks) = utils
    
    wav = read_audio(audio_path, sampling_rate=16000)
    speech_timestamps = get_speech_timestamps(wav, model, sampling_rate=16000)
    
    segments = []
    for ts in speech_timestamps:
        segments.append({
            "start": round(ts['start'] / 16000, 3),
            "end": round(ts['end'] / 16000, 3)
        })
    return segments

def main():
    parser = argparse.ArgumentParser(description='Diarization and Transcription (Guided Biometric Pipeline)')
    parser.add_argument('audio_file', help='Path to audio file')
    parser.add_argument('--model', default='large-v3')
    parser.add_argument('--device', default='cuda' if torch.cuda.is_available() else 'cpu')
    parser.add_argument('--compute_type', default='float16' if torch.cuda.is_available() else 'int8')
    parser.add_argument('--identify', action='store_true')
    parser.add_argument('--beam_size', type=int, default=5)
    parser.add_argument('--best_of', type=int, default=5)
    parser.add_argument('--temperature', type=float, default=0.0)
    parser.add_argument('--prompt', default='Mixed English and Malay conversation.')
    parser.add_argument('--vad_filter', action='store_true', default=False)
    parser.add_argument('--no_diarization', action='store_true')
    parser.add_argument('--num_speakers', type=int)
    parser.add_argument('--min_speakers', type=int, default=1)
    parser.add_argument('--max_speakers', type=int, default=20)
    parser.add_argument('--diar_device', default='cpu', help='Device for diarization (cuda/cpu)')
    parser.add_argument('--threshold', type=float, default=0.75)

    args = parser.parse_args()
    audio_path = os.path.abspath(args.audio_file)

    if not os.path.exists(audio_path):
        print(json.dumps({"error": f"Audio file not found at {audio_path}"}))
        return

    debug_logs = []
    diar_segments = []
    id_to_name = {}
    embedding_file_path = None

    try:
        torch.backends.cudnn.benchmark = True
        torch.set_grad_enabled(False)

        # 1. CUSTOM DIARIZATION PIPELINE
        if not args.no_diarization:
            sys.stderr.write("PROGRESS:5\n")
            sys.stderr.flush()

            try:
                # 1.1 VAD (Silero)
                vad_segments = segment_audio_vad(audio_path, device=args.diar_device)
                
                if not vad_segments:
                    debug_logs.append("No speech detected by VAD.")
                else:
                    # 1.2 EMBEDDINGS (SpeechBrain ECAPA-TDNN)
                    sys.stderr.write("PROGRESS:15\n")
                    sys.stderr.flush()
                    
                    classifier = EncoderClassifier.from_hparams(
                        source="speechbrain/spkrec-ecapa-voxceleb", run_opts={"device": args.diar_device})
                    waveform, sample_rate = torchaudio.load(audio_path)
                    
                    if sample_rate != 16000:
                        resampler = torchaudio.transforms.Resample(sample_rate, 16000)
                        waveform = resampler(waveform)
                        sample_rate = 16000
                    
                    embeddings = []
                    valid_segments = []
                    
                    for i, seg in enumerate(vad_segments):
                        if seg["end"] - seg["start"] < 0.6:
                            continue

                        start_sample = int(seg["start"] * sample_rate)
                        end_sample = int(seg["end"] * sample_rate)
                        chunk = waveform[:, start_sample:end_sample]
                        
                        if chunk.shape[1] < 0.2 * sample_rate:
                            continue
                            
                        with torch.no_grad():
                            emb = classifier.encode_batch(chunk).cpu().numpy().flatten()
                            embeddings.append(emb)
                            valid_segments.append(seg)
                        
                        if i % 10 == 0:
                            p = 15 + int((i / len(vad_segments)) * 25)
                            sys.stderr.write(f"PROGRESS:{p}\n")
                            sys.stderr.flush()

                    # 1.3 GUIDED BIOMETRIC MATCHING & CLUSTERING
                    if embeddings:
                        embeddings = np.array(embeddings)
                        embeddings = embeddings / (norm(embeddings, axis=1, keepdims=True) + 1e-6)
                        
                        library = load_voiceprint_library()
                        labels = np.full(len(embeddings), -1)
                        identified_speakers = {}
                        
                        if library:
                            for i, emb in enumerate(embeddings):
                                best_match = None
                                max_score = 0.0
                                for name, lib_emb in library.items():
                                    score = get_cosine_similarity(emb, lib_emb)
                                    if score > max_score:
                                        max_score = score
                                        best_match = name
                                if max_score >= args.threshold:
                                    if best_match not in identified_speakers:
                                        lib_id = -(len(identified_speakers) + 1)
                                        identified_speakers[best_match] = lib_id
                                    labels[i] = identified_speakers[best_match]

                        unlabeled_mask = (labels == -1)
                        if np.any(unlabeled_mask):
                            unlabeled_embeddings = embeddings[unlabeled_mask]
                            num_clusters = args.num_speakers
                            if num_clusters is not None:
                                num_clusters = max(1, num_clusters - len(identified_speakers))

                            if num_clusters is None or num_clusters > 1:
                                cluster_model = AgglomerativeClustering(
                                    n_clusters=num_clusters,
                                    metric='cosine',
                                    linkage='average',
                                    distance_threshold=0.75 if num_clusters is None else None
                                )
                                if len(unlabeled_embeddings) == 1:
                                    new_labels = np.array([0])
                                else:
                                    new_labels = cluster_model.fit_predict(unlabeled_embeddings)
                            else:
                                new_labels = np.zeros(len(unlabeled_embeddings), dtype=int)
                            labels[unlabeled_mask] = new_labels

                        # Map to Final IDs
                        unique_labels = sorted(np.unique(labels))
                        label_to_id = {}
                        for i, label in enumerate(unique_labels):
                            spk_id = f"SPEAKER_{i:02d}"
                            label_to_id[label] = spk_id
                            if label < 0:
                                for name, lib_id in identified_speakers.items():
                                    if lib_id == label:
                                        id_to_name[spk_id] = name
                                        break

                        for seg, label in zip(valid_segments, labels):
                            diar_segments.append({
                                "speaker": label_to_id[label],
                                "start": seg["start"],
                                "end": seg["end"]
                            })

                        # Save Embeddings
                        speaker_vectors = {}
                        for emb, label in zip(embeddings, labels):
                            spk_id = label_to_id[label]
                            if spk_id not in speaker_vectors:
                                speaker_vectors[spk_id] = []
                            speaker_vectors[spk_id].append(emb)
                        averaged = {str(k): np.mean(v, axis=0) / (norm(np.mean(v, axis=0)) or 1.0) for k, v in speaker_vectors.items()}
                        out_dir = os.path.join(os.path.dirname(audio_path), "embedded")
                        os.makedirs(out_dir, exist_ok=True)
                        embedding_file_path = os.path.join(out_dir, f"{os.path.splitext(os.path.basename(audio_path))[0]}_embeddings.npz")
                        np.savez(embedding_file_path, **averaged)

            except Exception as diar_err:
                debug_logs.append(f"Diarization failed: {str(diar_err)}")

            sys.stderr.write("PROGRESS:50\n")
            sys.stderr.flush()

        # 3. TRANSCRIPTION (Faster-Whisper)
        whisper_model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type)
        segments_gen, _ = whisper_model.transcribe(
            audio_path, beam_size=args.beam_size, best_of=args.best_of,
            temperature=args.temperature, initial_prompt=args.prompt,
            word_timestamps=True, vad_filter=args.vad_filter
        )

        final_segments = []
        for s in segments_gen:
            final_segments.append({
                "start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip(),
                "words": [{"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word.strip()} for w in s.words] if s.words else []
            })

        print(json.dumps({
            "transcription": " ".join([s["text"] for s in final_segments]),
            "segments": final_segments,
            "speaker_segments": diar_segments,
            "speaker_map": {spk_id: id_to_name.get(spk_id, f"Speaker {i+1:02d}") for i, spk_id in enumerate(sorted(set(s["speaker"] for s in diar_segments)))},
            "embedding_file": embedding_file_path,
            "debug_logs": debug_logs
        }))

    except Exception as e:
        import traceback
        print(json.dumps({
            "error": str(e), 
            "trace": traceback.format_exc(), 
            "debug_logs": debug_logs
        }))

if __name__ == "__main__":
    main()
