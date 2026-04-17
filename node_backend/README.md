# D-REAMS (Transcribe Service) - Node Backend

#### 1. Models and Tools Used
The D-REAMS system leverages state-of-the-art AI models and robust engineering tools to provide high-quality transcription, diarization, and summarization.

*   **Transcription:** [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) (Supports `large-v3`, `turbo`, and more).
*   **Speaker Diarization:** [Pyannote Audio 3.1+](https://huggingface.co/pyannote/speaker-diarization-community-1).
*   **Speaker Embeddings:** [SpeechBrain 1.1+](https://speechbrain.github.io/) (`spkrec-ecapa-voxceleb`).
*   **Summarization/LLM:** [Ollama](https://ollama.com/) (Default: `llama3.2:3b`).
*   **Backend Framework:** Node.js with Express.
*   **Audio Processing:** FFmpeg & FFprobe.
*   **Environment Management:** `dotenv-flow` for environment-specific configs.
*   **Logging:** Winston with daily rotation.

---

#### 2. Code Structure
```text
node_backend/
├── src/
│   ├── app.js              # Server entry point and middleware configuration
│   ├── routes/             # API route definitions
│   ├── controllers/        # Request handlers (Transcription, Summarization)
│   ├── services/           # Business logic (AudioService, PythonService, SummarizationService)
│   ├── config/             # Centralized configuration and environment loading
│   └── utils/              # Utility helpers (PathHelper for absolute paths)
├── whisper/
│   └── transcribe.py       # Core Python engine for Diarization + Transcription
├── storage/
│   ├── uploads/            # Temporary storage for uploaded audio files
│   ├── python_cache/       # Shared cache for AI models (HF, Torch, etc.)
│   └── logs/               # Application log files
└── venv/                   # Python Virtual Environment
```

---

#### 3. API List and Description
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/transcribe` | Uploads an audio file and returns the diarized transcription (JSON). |
| `POST` | `/api/summarize` | Takes transcription text and returns an AI-generated summary. |
| `GET` | `/api/jobs/:jobId` | Polls the status and result of a transcription job. |
| `POST` | `/api/enroll-speaker` | Enrolls a speaker voice profile. |
| `POST` | `/api/reidentify-speakers` | Re-runs speaker identification against the latest enrollment library. |
| `GET` | `/api/models` | Lists available Whisper models. |
| `GET` | `/api/history` | Fetches transcription history with pagination. |

---

#### 4. System Prerequisites (Download & Setup)
You must have the following installed on your host machine:

| Component | Windows | macOS | Linux |
| :--- | :--- | :--- | :--- |
| **Node.js** | [LTS Installer](https://nodejs.org/) (npm 24+) | `brew install node` | `sudo apt install nodejs` |
| **Python** | [Python 3.10+](https://www.python.org/) | `brew install python@3.10` | `sudo apt install python3.10` |
| **FFmpeg** | [Gyan.dev](https://www.gyan.dev/ffmpeg/builds/) | `brew install ffmpeg` | `sudo apt install ffmpeg` |
| **Ollama** | [Windows Preview](https://ollama.com/download) | [macOS Download](https://ollama.com/download) | `curl -fsSL https://ollama.com/install.sh \| sh` |

---

#### 5. Python Environment Setup (Industrial Grade)
The transcription engine requires a dedicated Python 3.10+ virtual environment with specific versions of AI frameworks.

```bash
# 1. Create Virtual Environment
python -m venv venv

# 2. Activate Virtual Environment
# Windows:
.\venv\Scripts\activate
# Linux/Mac:
source ./venv/bin/activate

# 3. Install Core AI Frameworks (CUDA 12.1 recommended for NVIDIA GPUs)
pip install torch torchaudio --index-url https://download.pytorch.org/whl/cu121

# 4. Install Transcription & Diarization Engines
pip install faster-whisper pyannote.audio speechbrain numpy

# 5. Install GPU Accelerators (Required for fast performance)
pip install onnxruntime-gpu nvidia-cudnn-cu12
```

---

#### 6. Service-to-Service Architecture (API Gateway Pattern)
If you are integrating D-REAMS into a microservices architecture, **do not connect directly to Temporal.io**. Instead, use the Node.js Backend as your API Gateway.

**Why use the Node.js Backend?**
- **Unified Source of Truth:** The backend prioritizes fine-grained progress (0-100%) stored on disk over Temporal's coarse-grained milestones.
- **RESTful Simplicity:** Standard HTTP endpoints are easier for other services to consume than the complex Temporal SDK.
- **Data Persistence:** The backend manages the `storage/jobs/*.json` files, ensuring results are available even after Temporal workflows are archived.

**Recommended Integration Workflow:**
1.  **Request:** Your service sends `POST /api/transcribe` with an audio file.
2.  **Response:** Our backend returns a `job_id` (e.g., `38c70581...`).
3.  **Poll:** Your service polls `GET /api/jobs/{job_id}` for progress and status.
4.  **Complete:** When `status === "completed"`, the response contains the full transcription and diarization results.

---

#### 7. Environment Setup (.env.development)
We use `dotenv-flow`. Create a `.env.development` in the `node_backend` root:

```ini
PORT=9300
NODE_ENV=development
HF_TOKEN=your_huggingface_token_here

# Paths
PYTHON_PATH=./venv/Scripts/python.exe
FFMPEG_PATH=C:\ffmpeg\bin\ffmpeg.exe
UPLOAD_DIR=storage/uploads
PYTHON_CACHE_DIR=./storage/python_cache

# Models
WHISPER_MODEL=large-v3
OLLAMA_MODEL=llama3.2:3b
```

---

#### 7. NPM Installation
Install the Node.js dependencies:

```bash
cd node_backend
npm install
```

---

#### 8. NPM Scripts
| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the server in development mode with `nodemon` auto-reload. |
| `npm run start` | Starts the server in production mode. |
| `npm run staging` | Starts the server in staging environment. |
| `npm run optimize:clear` | Clears system caches and temporary upload files. |
