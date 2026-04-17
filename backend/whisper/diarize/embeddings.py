import os
import numpy as np

def save_speaker_embeddings(diarization_output, audio_path):
    """
    Extracts speaker embeddings from DiarizeOutput and saves them 
    to a .npz file in the same directory as the audio file.
    """
    if not hasattr(diarization_output, "speaker_embeddings"):
        return None

    embeddings = diarization_output.speaker_embeddings
    if embeddings is None:
        return None
    
    # In pyannote.audio 4.x, speaker_embeddings is an ndarray
    # We need to map it to speaker labels from the annotation
    try:
        if hasattr(diarization_output, "speaker_diarization"):
            labels = diarization_output.speaker_diarization.labels()
            # Create a mapping of SPEAKER_XX to its embedding vector
            save_dict = {label: embeddings[i] for i, label in enumerate(labels)}
        else:
            # Fallback if structure is unexpected
            save_dict = {"embeddings": embeddings}

        # Construct output directory: /path/to/uploads/embedded
        uploads_dir = os.path.dirname(audio_path)
        embedded_dir = os.path.join(uploads_dir, "embedded")
        
        # Create the 'embedded' folder if it doesn't exist
        if not os.path.exists(embedded_dir):
            os.makedirs(embedded_dir, exist_ok=True)

        filename = os.path.splitext(os.path.basename(audio_path))[0]
        output_path = os.path.join(embedded_dir, f"{filename}_embeddings.npz")

        # Save embeddings as a compressed numpy file
        np.savez(output_path, **save_dict)
        return output_path
    except Exception as e:
        return f"Error: {str(e)}"
