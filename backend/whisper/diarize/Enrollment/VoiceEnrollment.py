import numpy as np
import os
import sys
import json
from numpy.linalg import norm

# Path to the library where enrolled speakers are stored
LIBRARY_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "library")

def get_cosine_similarity(v1, v2):
    """Calculates the cosine similarity between two vectors."""
    v1 = np.array(v1)
    v2 = np.array(v2)
    denominator = (norm(v1) * norm(v2))
    if denominator == 0:
        return 0.0
    return float(np.dot(v1, v2) / denominator)

def enroll(npz_file, speaker_id, name):
    """Saves a specific speaker embedding from an NPZ file as a named reference."""
    if not os.path.exists(npz_file):
        return {"error": f"File {npz_file} not found."}
    
    if not os.path.exists(LIBRARY_PATH):
        os.makedirs(LIBRARY_PATH)

    try:
        data = np.load(npz_file)
        if speaker_id not in data:
            return {"error": f"Speaker {speaker_id} not found in {npz_file}.", "available": list(data.keys())}
        
        embedding = data[speaker_id]
        output_path = os.path.join(LIBRARY_PATH, f"{name}.npz")
        
        # Save just this embedding with the name as the key
        np.savez(output_path, embedding=embedding)
        return {"status": "success", "message": f"Enrolled {name} successfully.", "path": output_path}
    except Exception as e:
        return {"error": str(e)}

def identify(npz_file, threshold=0.85):
    """Compares all speakers in an NPZ file against the enrolled library."""
    if not os.path.exists(npz_file):
        return {"error": f"File {npz_file} not found."}
    
    if not os.path.exists(LIBRARY_PATH) or not os.listdir(LIBRARY_PATH):
        return {"status": "no_library", "matches": {}}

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
                
                # We saved it with key 'embedding' in enroll()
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
            else:
                results[speaker_id] = {
                    "name": None,
                    "confidence": round(max_score, 4)
                }
                
        return {"status": "success", "matches": results}
    except Exception as e:
        return {"error": str(e)}

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing command. Use 'enroll' or 'identify'."}))
        sys.exit(1)

    command = sys.argv[1]

    if command == "enroll":
        # Usage: python VoiceEnrollment.py enroll <file.npz> <speaker_id> <name>
        if len(sys.argv) < 5:
            print(json.dumps({"error": "Usage: enroll <file.npz> <speaker_id> <name>"}))
        else:
            print(json.dumps(enroll(sys.argv[2], sys.argv[3], sys.argv[4])))
            
    elif command == "identify":
        # Usage: python VoiceEnrollment.py identify <file.npz> [threshold]
        if len(sys.argv) < 3:
            print(json.dumps({"error": "Usage: identify <file.npz> [threshold]"}))
        else:
            threshold = float(sys.argv[3]) if len(sys.argv) > 3 else 0.85
            print(json.dumps(identify(sys.argv[2], threshold)))
    else:
        print(json.dumps({"error": f"Unknown command: {command}"}))
