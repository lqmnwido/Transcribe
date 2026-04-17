import numpy as np
import os

# Path to your generated embedding file
# Update this with a real UUID from your storage/app/uploads/embedded/ folder
file_path = "storage/app/private/uploads/embedded/5fe1092d-4702-4534-a21e-31a6d24e029e_embeddings.npz"

if not os.path.exists(file_path):
    print(f"File not found: {file_path}")
    print("Please update the 'file_path' variable in this script with a valid path.")
else:
    # 1. Basic Reading
    print("--- 1. BASIC READING ---")
    data = np.load(file_path)

    # See all speakers identified in this file
    print("Speakers found:", list(data.keys()))

    # Inspect each speaker's embedding
    for speaker in data.keys():
        embedding_vector = data[speaker]
        print(f"\nSpeaker: {speaker}")
        print(f"Vector Shape: {embedding_vector.shape}") # Usually (512,) or (192,)
        print(f"First 5 values: {embedding_vector[:5]}")

    # 2. Converting to a standard Python Dictionary
    print("\n--- 2. DICTIONARY CONVERSION ---")
    # This is useful if you want to work with the data in JSON or standard APIs
    embeddings_dict = {speaker: data[speaker].tolist() for speaker in data.files}
    print(f"Successfully converted {len(embeddings_dict)} speakers to dictionary format.")

    # Close the file when done
    data.close()

# 3. What do these numbers mean?
# * The Vector: Each speaker is represented by a "Voice Print" (usually a 512-dimension array).
# * Comparison: To see if two speakers are the same person, calculate the Cosine Similarity 
#   between their vectors. A score close to 1.0 means it is likely the same voice.
# * Storage: These files are binary and compressed (.npz).
