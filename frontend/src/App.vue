<script setup lang="ts">
import { ref, onMounted } from 'vue';
import FileUploader from './components/FileUploader.vue';
import TranscriptionProgress from './components/TranscriptionProgress.vue';
import SpeakerSegmentsTable from './components/SpeakerSegmentsTable.vue';
import SpeakerEnrollment from './components/SpeakerEnrollment.vue';
import TranscriptionHistory from './components/TranscriptionHistory.vue';

const historyRef = ref<any>(null);
const file = ref<File | null>(null);
const fileName = ref<string>('');
const fileSize = ref<number>(0);
const fileType = ref<string>('');

const transcriptionStatus = ref<string>('idle');
const transcriptionMessage = ref<string>('');
const transcriptionProgress = ref<number>(0);
const result = ref<string | null>(null);
const summary = ref<string | null>(null);
const summarizationStatus = ref<'idle' | 'loading' | 'completed' | 'error'>('idle');
const segments = ref<any[]>([]);
const speakerSegments = ref<any[]>([]);
const speakerMap = ref<Record<string, string>>({});
const embeddingFiles = ref<string[]>([]);
const selectedJobId = ref<string | null>(null);
const errorMessage = ref<string | null>(null);

function handleUpdateSpeaker(segment: any, newSpeaker: string) {
  const index = speakerSegments.value.indexOf(segment);
  if (index !== -1) {
    speakerSegments.value[index].speaker = newSpeaker;
    saveTranscription();
  }
}

async function saveTranscription() {
  if (!selectedJobId.value) return;

  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/update-transcription`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        job_id: selectedJobId.value,
        segments: speakerSegments.value,
        speaker_map: speakerMap.value,
      }),
    });

    if (!response.ok) {
      throw new Error('Failed to save transcription');
    }
    
    console.log('Transcription saved successfully');
  } catch (err) {
    console.error('Save failed:', err);
    errorMessage.value = 'Failed to save changes';
  }
}

// Model Selection State
const selectedModel = ref<string>('large-v3');
const availableModels = ref<string[]>([]);

async function summarizeTranscript() {
  if (!result.value) return;

  summarizationStatus.value = 'loading';
  summary.value = null;

  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/summarize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: result.value,
      }),
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'Summarization failed');
    }

    const data = await response.json();
    summary.value = data.summary;
    summarizationStatus.value = 'completed';
  } catch (err: any) {
    summarizationStatus.value = 'error';
    errorMessage.value = `Summarization failed: ${err.message}`;
    console.error(err);
  }
}

onMounted(async () => {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/models`);
    if (response.ok) {
      const data = await response.json();
      availableModels.value = data.available;
      selectedModel.value = data.default;
    }
  } catch (err) {
    console.error('Failed to fetch models:', err);
    availableModels.value = ['tiny', 'base', 'small', 'medium', 'large-v1', 'large-v2', 'large-v3', 'distil-large-v2', 'distil-large-v3', 'large-v3-turbo', 'turbo'];
  }
});

async function pollJobStatus(jobId: string) {
  const pollInterval = setInterval(async () => {
    try {
      const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/jobs/${jobId}`);
      if (!response.ok) throw new Error('Failed to fetch job status');
      
      const job = await response.json();
      
      if (job.status === 'processing' || job.status === 'pending') {
        transcriptionStatus.value = 'processing';
        if (job.progress !== undefined) transcriptionProgress.value = job.progress;
        if (job.message) transcriptionMessage.value = job.message;
      } else if (job.status === 'completed') {
        clearInterval(pollInterval);
        const data = job.result;
        transcriptionStatus.value = 'completed';
        transcriptionMessage.value = 'Transcription complete';
        transcriptionProgress.value = 100;
        result.value = data.transcription;
        segments.value = data.segments || [];
        speakerSegments.value = data.speaker_segments || [];
        speakerMap.value = data.speaker_map || {};
        embeddingFiles.value = data.embedding_files || [];
        
        if (data.summary) {
          summary.value = data.summary;
          summarizationStatus.value = 'completed';
        } else if (result.value) {
          summarizeTranscript();
        }

        if (historyRef.value) historyRef.value.fetchHistory();
      } else if (job.status === 'error') {
        clearInterval(pollInterval);
        transcriptionStatus.value = 'error';
        transcriptionMessage.value = 'An error occurred';
        errorMessage.value = job.error || 'Transcription job failed';
        if (historyRef.value) historyRef.value.fetchHistory();
      }
    } catch (err: any) {
      clearInterval(pollInterval);
      transcriptionStatus.value = 'error';
      errorMessage.value = `Polling failed: ${err.message}`;
    }
  }, 3000);
}

async function handleUpload(selectedFile: File) {
  file.value = selectedFile;
  fileName.value = selectedFile.name;
  fileSize.value = selectedFile.size;
  fileType.value = selectedFile.type;
  
  transcriptionStatus.value = 'uploading';
  transcriptionMessage.value = 'Uploading file...';
  transcriptionProgress.value = 10;
  result.value = null;
  segments.value = [];
  speakerSegments.value = [];
  speakerMap.value = {};
  embeddingFiles.value = [];
  errorMessage.value = null;

  const formData = new FormData();
  formData.append('file', selectedFile);
  formData.append('model', selectedModel.value);

  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/transcribe`, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'Transcription failed to start');
    }

    const data = await response.json();
    
    if (data.job_id) {
      transcriptionStatus.value = 'pending';
      transcriptionMessage.value = 'Queueing transcription...';
      pollJobStatus(data.job_id);
    }

  } catch (err: any) {
    transcriptionStatus.value = 'error';
    errorMessage.value = err.message;
    console.error(err);
  }
}

function handleSelectJob(job: any) {
  selectedJobId.value = job.id;
  result.value = null;
  summary.value = null;
  segments.value = [];
  speakerSegments.value = [];
  errorMessage.value = null;
  
  file.value = null;
  fileName.value = job.filename || 'Untitled';
  fileSize.value = 0; 
  fileType.value = '';

  if (job.status === 'completed' && job.result) {
    const data = job.result;
    result.value = data.transcription;
    segments.value = data.segments || [];
    speakerSegments.value = data.speaker_segments || [];
    speakerMap.value = data.speaker_map || {};
    embeddingFiles.value = data.embedding_files || [];
    summary.value = data.summary || null;
    if (summary.value) summarizationStatus.value = 'completed';
    
    // Explicitly set finished state
    transcriptionStatus.value = 'completed';
    transcriptionProgress.value = 100;
    transcriptionMessage.value = 'Transcription complete';

    // Auto-refresh speaker identification to ensure latest library names
    if (embeddingFiles.value.length > 0) {
      refreshNamesForJob(job.id, embeddingFiles.value[0]);
    }
  } else if (job.status === 'pending' || job.status === 'processing') {
    transcriptionStatus.value = 'processing';
    transcriptionProgress.value = job.progress || 0;
    transcriptionMessage.value = job.message || 'Resuming transcription...';
    pollJobStatus(job.id);
  } else if (job.status === 'error') {
    transcriptionStatus.value = 'error';
    transcriptionMessage.value = 'An error occurred';
    errorMessage.value = job.error || 'Job failed';
  }
}

async function refreshNamesForJob(jobId: string, embeddingFile: string) {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/reidentify-speakers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding_file: embeddingFile, job_id: jobId })
    });
    
    const data = await response.json();
    if (data.status === 'success') {
      handleRefresh(data.matches);
    }
  } catch (err) {
    console.error('Failed to auto-refresh speaker names:', err);
  }
}

function handleRefresh(matches: Record<string, { name: string | null }>) {
  for (const [rawId, match] of Object.entries(matches)) {
    if (match.name) {
      const oldName = speakerMap.value[rawId];
      speakerMap.value[rawId] = match.name;
      
      speakerSegments.value = speakerSegments.value.map(seg => {
        if (seg.speaker === oldName || seg.speaker === rawId) {
          return { ...seg, speaker: match.name };
        }
        return seg;
      });
    }
  }
}

function handleEnrolled({ rawId, name }: { rawId: string, name: string }) {
  const oldGenericName = speakerMap.value[rawId];
  speakerMap.value[rawId] = name;
  speakerSegments.value = speakerSegments.value.map(seg => {
    if (seg.speaker === oldGenericName) {
      return { ...seg, speaker: name };
    }
    return seg;
  });
}

function reset() {
  file.value = null;
  fileName.value = '';
  transcriptionStatus.value = 'idle';
  transcriptionProgress.value = 0;
  result.value = null;
  summary.value = null;
  summarizationStatus.value = 'idle';
  segments.value = [];
  speakerSegments.value = [];
  errorMessage.value = null;
  if (historyRef.value) historyRef.value.fetchHistory();
}
</script>

<template>
  <div class="min-h-screen bg-slate-50 font-sans">
    <!-- Navbar/Header -->
    <nav class="bg-white border-b border-slate-200 py-4 mb-12">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex justify-between items-center">
        <div class="flex items-center space-x-2">
          <div class="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <svg class="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
            </svg>
          </div>
          <span class="text-xl font-bold text-slate-900 tracking-tight">Transcribe</span>
        </div>
      </div>
    </nav>

    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
      <header class="text-center mb-16">
        <h1 class="text-5xl font-extrabold text-slate-900 mb-6 tracking-tight">
          Transcribe your media in <span class="text-blue-600">seconds.</span>
        </h1>
        <p class="text-lg text-slate-500 leading-relaxed max-w-xl mx-auto">
          High-accuracy AI transcription for audio and video files using <span
            class="font-mono bg-slate-100 px-1 rounded">whisper.cpp</span>.
        </p>
      </header>

      <main class="space-y-12 pb-20">
        <!-- History Section -->
        <section>
          <TranscriptionHistory ref="historyRef" @select-job="handleSelectJob" />
        </section>

        <section v-if="transcriptionStatus === 'idle' || transcriptionStatus === 'error'"
          class="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100">
          
          <div class="mb-6 flex items-center space-x-2">
            <div class="w-1.5 h-6 bg-blue-600 rounded-full"></div>
            <h3 class="text-lg font-bold text-slate-900">New Transcription</h3>
          </div>

          <!-- Model Selection -->
          <div class="mb-8 p-4 bg-slate-50 rounded-xl border border-slate-100">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <label for="model-select" class="block text-sm font-bold text-slate-900 mb-1">Whisper Model</label>
                <p class="text-xs text-slate-500">Choose "large-v3" for best accuracy or "turbo" for speed.</p>
              </div>
              <select 
                id="model-select"
                v-model="selectedModel"
                class="block w-full sm:w-48 px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
              >
                <option v-for="model in availableModels" :key="model" :value="model">
                  {{ model }}
                </option>
              </select>
            </div>
          </div>

          <FileUploader @upload="handleUpload" />
          <div v-if="errorMessage"
            class="mt-4 p-4 bg-red-50 text-red-700 text-sm rounded-lg border border-red-100 mb-4">
            <strong>Error:</strong> {{ errorMessage }}
          </div>
        </section>

        <!-- Transcription Stage -->
        <section v-if="fileName && transcriptionStatus !== 'idle'" class="space-y-6">
          <div class="flex items-center justify-between px-4">
            <div class="flex items-center space-x-3">
              <div class="p-2 bg-blue-50 rounded-lg">
                <svg v-if="fileType.startsWith('video/')" class="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24"
                  stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <svg v-else class="w-5 h-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2"
                    d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zM9 10l12-3" />
                </svg>
              </div>
              <div>
                <h4 class="text-sm font-semibold text-slate-900 truncate max-w-[200px] sm:max-w-md">{{ fileName }}</h4>
                <p v-if="fileSize" class="text-xs text-slate-400 capitalize">{{ (fileSize / 1024 / 1024).toFixed(2) }} MB • {{
                  fileType.split('/')[1] }}</p>
              </div>
            </div>
            <button v-if="transcriptionStatus === 'completed' || transcriptionStatus === 'error'" @click="reset"
              class="text-sm font-medium text-blue-600 hover:text-blue-700">
              New Transcription
            </button>
          </div>

          <TranscriptionProgress 
            :status="transcriptionStatus" 
            :progress="transcriptionProgress" 
            :message="transcriptionMessage"
          />

          <!-- Result Area -->
          <div v-if="result"
            class="bg-white rounded-2xl shadow-sm border border-slate-100 p-8 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <div class="flex items-center justify-between">
              <h3 class="text-lg font-bold text-slate-900">Transcription Result</h3>
              <div class="flex items-center space-x-4">
                <button 
                  v-if="!summary && summarizationStatus !== 'loading'"
                  @click="summarizeTranscript"
                  class="flex items-center space-x-2 text-xs font-bold text-blue-600 hover:text-blue-700 uppercase tracking-wider transition-colors"
                >
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                  <span>Summarize with AI</span>
                </button>
                <div v-if="summarizationStatus === 'loading'" class="flex items-center space-x-2 text-xs font-bold text-slate-400 uppercase tracking-wider">
                  <svg class="animate-spin h-4 w-4" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  <span>Summarizing...</span>
                </div>
                <button class="text-xs font-bold text-slate-400 hover:text-slate-600 uppercase tracking-wider">Copy Text</button>
              </div>
            </div>
            <div class="p-6 bg-slate-50 rounded-xl border border-slate-100 min-h-[100px] max-h-[400px] overflow-y-auto">
              <p class="text-slate-700 leading-relaxed whitespace-pre-wrap">{{ result }}</p>
            </div>
          </div>

          <!-- Summary Area -->
          <div v-if="summary"
            class="bg-blue-50/50 rounded-2xl border border-blue-100 p-8 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <div class="flex items-center justify-between">
              <div class="flex items-center space-x-2">
                <div class="p-1.5 bg-blue-600 rounded-md">
                  <svg class="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z" />
                  </svg>
                </div>
                <h3 class="text-lg font-bold text-slate-900">AI Summary</h3>
              </div>
              <button class="text-xs font-bold text-blue-600 hover:text-blue-700 uppercase tracking-wider">Copy Summary</button>
            </div>
            <div class="p-6 bg-white/80 rounded-xl border border-blue-100 shadow-sm">
              <p class="text-slate-800 leading-relaxed italic">{{ summary }}</p>
            </div>
          </div>
        </section>

        <!-- Speaker Enrollment Form -->
        <SpeakerEnrollment 
          v-if="transcriptionStatus === 'completed' && Object.keys(speakerMap).length > 0" 
          :job-id="selectedJobId || undefined"
          :speaker-map="speakerMap"
          :embedding-files="embeddingFiles"
          @enrolled="handleEnrolled"
          @refresh="handleRefresh"
        />

        <!-- Speaker Segments Table -->
        <SpeakerSegmentsTable 
          :segments="speakerSegments" 
          :speaker-map="speakerMap"
          @update-speaker="handleUpdateSpeaker"
        />
      </main>

      <footer class="mt-24 pb-12 text-center text-slate-400 text-sm">
        <p>&copy; 2026 Transcribe AI. Powered by whisper.cpp and Laravel.</p>
      </footer>
    </div>
  </div>
</template>
