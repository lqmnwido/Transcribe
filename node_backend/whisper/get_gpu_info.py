import torch
import json
import sys

def get_gpu_info():
    try:
        if not torch.cuda.is_available():
            return {"cuda_available": False, "vram_gb": 0, "device_name": "CPU"}
        
        # Get total memory of the first GPU
        total_memory = torch.cuda.get_device_properties(0).total_memory
        vram_gb = total_memory / (1024 ** 3)
        
        return {
            "cuda_available": True, 
            "vram_gb": round(vram_gb, 2),
            "device_name": torch.cuda.get_device_name(0)
        }
    except Exception as e:
        return {"error": str(e), "cuda_available": False, "vram_gb": 0}

if __name__ == "__main__":
    print(json.dumps(get_gpu_info()))
