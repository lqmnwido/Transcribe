import numpy as np
from numpy.linalg import norm
import sys
import os
import json

def get_cosine_similarity(v1, v2):
    """
    Calculates the cosine similarity between two vectors.
    1.0 = Perfect match
    0.85+ = High probability of being the same person
    < 0.70 = Likely different people
    """
    # Ensure vectors are numpy arrays
    v1 = np.array(v1)
    v2 = np.array(v2)
    
    # Calculate similarity
    denominator = (norm(v1) * norm(v2))
    if denominator == 0:
        return 0.0
        
    return float(np.dot(v1, v2) / denominator)

def compare(file1_path, speaker1_id, file2_path, speaker2_id):
    # Validation
    if not os.path.exists(file1_path) or not os.path.exists(file2_path):
        return {"error": "One or both embedding files not found."}

    try:
        # Load data
        with np.load(file1_path) as data1, np.load(file2_path) as data2:
            
            # Check if speaker IDs exist in files
            if speaker1_id not in data1:
                return {"error": f"Speaker '{speaker1_id}' not found in {os.path.basename(file1_path)}", "available": data1.files}
            if speaker2_id not in data2:
                return {"error": f"Speaker '{speaker2_id}' not found in {os.path.basename(file2_path)}", "available": data2.files}

            # Get vectors
            v1 = data1[speaker1_id]
            v2 = data2[speaker2_id]

            # Compare
            score = get_cosine_similarity(v1, v2)

            # Interpretation (Adjusted for ECAPA-TDNN)
            result = "Different people"
            match = False
            if score >= 0.80:
                result = "Same person (Match!)"
                match = True
            elif score >= 0.70:
                result = "Likely the same person"
                match = True
            elif score >= 0.60:
                result = "Possible match (low confidence)"

            return {
                "similarity_score": round(score, 4),
                "interpretation": result,
                "is_match": match,
                "comparison": {
                    "file1": os.path.basename(file1_path),
                    "speaker1": speaker1_id,
                    "file2": os.path.basename(file2_path),
                    "speaker2": speaker2_id
                }
            }

    except Exception as e:
        return {"error": str(e)}

def merge_chunks(npz_files, threshold=0.75):
    """
    Takes a list of NPZ file paths and returns a mapping of 
    (file_index, speaker_id) -> global_speaker_id
    """
    global_speakers = [] # List of {'embedding': v, 'count': c}
    mapping = {}

    for file_idx, file_path in enumerate(npz_files):
        if not os.path.exists(file_path):
            continue
            
        try:
            with np.load(file_path) as data:
                for speaker_id in data.files:
                    v_current = data[speaker_id]
                    
                    # Try to match with existing global speakers
                    best_match_idx = -1
                    max_similarity = 0.0
                    
                    for global_idx, spk_info in enumerate(global_speakers):
                        similarity = get_cosine_similarity(v_current, spk_info['embedding'])
                        if similarity > max_similarity:
                            max_similarity = similarity
                            best_match_idx = global_idx
                    
                    if max_similarity >= threshold:
                        # Match found! Map to this global speaker
                        mapping[f"{file_idx}_{speaker_id}"] = f"SPEAKER_{best_match_idx:02d}"
                        
                        # Update global embedding with a proper running average
                        spk_info = global_speakers[best_match_idx]
                        old_count = spk_info['count']
                        old_emb = spk_info['embedding']
                        
                        new_count = old_count + 1
                        new_emb = (old_emb * old_count + v_current) / new_count
                        # Re-normalize
                        new_emb = new_emb / (norm(new_emb) + 1e-6)
                        
                        global_speakers[best_match_idx] = {
                            'embedding': new_emb,
                            'count': new_count
                        }
                    else:
                        # No match - create new global speaker
                        new_idx = len(global_speakers)
                        # Normalize just in case
                        v_norm = v_current / (norm(v_current) + 1e-6)
                        global_speakers.append({
                            'embedding': v_norm,
                            'count': 1
                        })
                        mapping[f"{file_idx}_{speaker_id}"] = f"SPEAKER_{new_idx:02d}"
                        
        except Exception as e:
            sys.stderr.write(f"Error processing {file_path}: {str(e)}\n")

    return mapping

def verify_chunk(reference_npz, chunk_npz, threshold=0.75):
    """
    Checks if speakers in a chunk exist in the reference.
    Returns mapping: {speaker_in_chunk: speaker_in_reference or None}
    """
    mapping = {}
    if not os.path.exists(reference_npz) or not os.path.exists(chunk_npz):
        return {"error": "Files not found"}

    try:
        with np.load(reference_npz) as ref_data, np.load(chunk_npz) as chunk_data:
            ref_speakers = {k: ref_data[k] for k in ref_data.files}
            
            for chunk_spk in chunk_data.files:
                v_chunk = chunk_data[chunk_spk]
                
                best_match = None
                max_sim = 0.0
                
                for ref_spk, v_ref in ref_speakers.items():
                    sim = get_cosine_similarity(v_chunk, v_ref)
                    if sim > max_sim:
                        max_sim = sim
                        best_match = ref_spk
                
                mapping[chunk_spk] = best_match if max_sim >= threshold else None
        return mapping
    except Exception as e:
        return {"error": str(e)}

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({
            "usage": "Compare: ...\nMerge: ...\nVerify: python compare_speakers.py verify <ref.npz> <chunk.npz>",
        }))
        sys.exit(1)

    command = sys.argv[1]
    
    if command == "compare" and len(sys.argv) >= 6:
        res = compare(sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5])
        print(json.dumps(res, indent=4))
    elif command == "merge" and len(sys.argv) >= 3:
        threshold = float(os.getenv("MERGE_THRESHOLD", "0.75"))
        mapping = merge_chunks(sys.argv[2:], threshold)
        print(json.dumps(mapping, indent=4))
    elif command == "verify" and len(sys.argv) >= 4:
        threshold = float(os.getenv("MERGE_THRESHOLD", "0.75"))
        mapping = verify_chunk(sys.argv[2], sys.argv[3], threshold)
        print(json.dumps(mapping, indent=4))
    else:
        print(json.dumps({"error": "Invalid command or arguments"}))
