# Transcribe Project Setup Guide

This project is a high-performance transcription and speaker identification system designed for **Malay and English** mixed-language audio.

## 🛠 Tech Stack & Tools
- **Backend**: Laravel 13 (PHP 8.3+)
- **Frontend**: Vue 3 (TypeScript, Vite)
- **Transcription Engine**: [Whisper.cpp](https://github.com/ggerganov/whisper.cpp) (C++ implementation of OpenAI's Whisper)
- **Audio Processing**: [FFmpeg](https://ffmpeg.org/) (for 16kHz WAV conversion)
- **Speaker Diarization**: [pyannote.audio](https://github.com/pyannote/pyannote-audio) (Python-based speaker identification)

## 🤖 Model Information
- **Whisper Model**: `ggml-large-v2.bin` (High-accuracy multilingual model)
- **Diarization Models**: `pyannote/speaker-diarization-community-1` and `pyannote/segmentation-3.0` (Gated models via Hugging Face)

---

## 1. Prerequisites

Ensure your system has the following installed:
- **PHP 8.3+** & **Composer**
- **Node.js (v20+)** & **NPM**
- **Python 3.10+** (Required for speaker diarization)
- **FFmpeg**: Must be in your system's PATH.
- **SQLite**: Default database for this project.

---

## 2. Backend Setup (Laravel)

1.  **Navigate to the backend directory:**
    ```bash
    cd backend
    ```

2.  **Install PHP dependencies:**
    ```bash
    composer install
    ```

3.  **Configure Environment:**
    - Copy `.env.example` to `.env`.
    - Generate an app key: `php artisan key:generate`.
    - Create an empty SQLite database: `touch database/database.sqlite`.
    - Run migrations: `php artisan migrate`.

4.  **Setup Whisper.cpp:**
    - Create a `whisper/` directory in `backend/`.
    - **Windows**: Get `whisper-cli.exe` and `whisper.dll` from [whisper.cpp releases](https://github.com/ggerganov/whisper.cpp/releases).
    - **Linux/macOS**: It is recommended to build from source:
      ```bash
      git clone https://github.com/ggerganov/whisper.cpp.git
      cd whisper.cpp
      make -j
      # Copy the 'main' executable to 'backend/whisper/whisper-cli'
      cp main ../backend/whisper/whisper-cli
      ```
    - **Download Model**: Download the `ggml-large-v2.bin` model from [Hugging Face](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v2.bin) and place it in `backend/whisper/models/`.

5.  **Setup Python Virtual Environment:**
    - From the `backend/` directory, run the following to initialize your environment:
      ```bash
      # Create virtual environment
      python3 -m venv venv
      
      # Activate it
      # Windows:
      .\venv\Scripts\activate
      # Linux/macOS:
      source venv/bin/activate
      
      # Install required Python packages
      # For Linux/Windows (with CUDA support if available):
      pip install torch torchvision torchaudio
      # For macOS (M1/M2/M3 Silicon):
      pip install torch torchvision torchaudio
      
      pip install pyannote.audio
      ```

6.  **Hugging Face Setup (for Diarization):**
    - Accept terms for [pyannote/speaker-diarization-community-1](https://hf.co/pyannote/speaker-diarization-community-1) and [pyannote/segmentation-3.0](https://hf.co/pyannote/segmentation-3.0).
    - Get an Access Token from [hf.co/settings/tokens](https://huggingface.co/settings/tokens).
    - Add it to `backend/.env`: `HF_TOKEN=your_token_here`.

---

## 3. Frontend Setup (Vue)

1.  **Navigate to the frontend directory:**
    ```bash
    cd ../frontend
    ```

2.  **Install Node dependencies:**
    ```bash
    npm install
    ```

3.  **Configure Environment:**
    - Create/Update `.env` if necessary (usually points to `http://localhost:8000`).

---

## 4. Running the Application

To run the project locally, start both the backend and frontend servers:

**Backend:**
```bash
cd backend
php artisan serve
```

**Frontend:**
```bash
cd frontend
npm run dev
```

---

## 5. API Testing Guide

Since this project contains multiple backends (Laravel and Node.js), you can test the APIs directly without using the frontend.

### A. Using cURL (Command Line)
Testing the **Node.js Backend** (Default port: 3000):
- **Get Available Models:**
  ```bash
  curl -X GET http://localhost:3000/api/models
  ```
- **Transcribe Audio File:**
  ```bash
  curl -X POST http://localhost:3000/api/transcribe \
    -F "file=@/path/to/your/audio.mp3" \
    -F "model=base"
  ```

Testing the **Laravel Backend** (Default port: 8000):
- **Transcribe Audio File:**
  ```bash
  curl -X POST http://localhost:8000/api/transcribe \
    -F "file=@/path/to/your/audio.mp3"
  ```

### B. Using VS Code Extensions (Recommended)
- **Thunder Client**: A lightweight Rest API Client (similar to Postman) built into VS Code.
- **REST Client**: Allows you to create `.http` files. Create a file named `test.http` and add:
  ```http
  POST http://localhost:3000/api/transcribe
  Content-Type: multipart/form-data; boundary=boundary

  --boundary
  Content-Disposition: form-data; name="file"; filename="audio.mp3"
  Content-Type: audio/mpeg

  < ./path/to/audio.mp3
  --boundary--
  ```

### C. Using Postman / Insomnia
1. Create a new **POST** request.
2. Enter the URL: `http://localhost:3000/api/transcribe`.
3. Go to the **Body** tab, select **form-data**.
4. Add a key named `file`, change the type to **File**, and select your audio file.
5. (Optional) Add a key named `model` with value `base` or `large`.
6. Click **Send**.

---

## 6. Deployment Notes

- **Environment Variables**: Ensure `SYSTEMROOT` and `SystemDrive` are accessible to the PHP process (handled automatically in the controller for Windows environments).
- **Permissions**: Ensure the `backend/storage` and `backend/bootstrap/cache` directories are writable by the web server.
- **FFmpeg**: If FFmpeg is not in the system path, define `FFMPEG_PATH` in your `.env`.
