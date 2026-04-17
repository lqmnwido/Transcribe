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

            # Interpretation
            result = "Different people"
            match = False
            if score >= 0.85:
                result = "Same person (Match!)"
                match = True
            elif score >= 0.75:
                result = "Likely the same person"
                match = True
            elif score >= 0.65:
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

if __name__ == "__main__":
    # Usage: python compare_speakers.py file1.npz SPEAKER_00 file2.npz SPEAKER_01
    if len(sys.argv) < 5:
        print(json.dumps({
            "usage": "python compare_speakers.py <file1.npz> <speaker1_id> <file2.npz> <speaker2_id>",
            "example": "python compare_speakers.py path/to/f1.npz SPEAKER_00 path/to/f2.npz SPEAKER_01"
        }))
        sys.exit(1)

    res = compare(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
    print(json.dumps(res, indent=4))
