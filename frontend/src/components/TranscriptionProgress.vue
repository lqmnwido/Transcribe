<script setup lang="ts">
import { computed } from 'vue';

interface Props {
  status: string;
  progress: number;
  message?: string;
}

const props = defineProps<Props>();

const progressPercentage = computed(() => {
  return Math.min(Math.max(props.progress, 0), 100);
});

const statusLabel = computed(() => {
  if (props.message) return props.message;
  
  switch (props.status.toLowerCase()) {
    case 'uploading': return 'Uploading file...';
    case 'pending': return 'Queueing transcription...';
    case 'processing': return 'AI Engine is processing...';
    case 'completed': return 'Transcription complete';
    case 'error': return 'An error occurred';
    default: return 'Initializing...';
  }
});

const statusColorClass = computed(() => {
  switch (props.status.toLowerCase()) {
    case 'error': return 'text-red-600 bg-red-50';
    case 'completed': return 'text-emerald-600 bg-emerald-50';
    default: return 'text-blue-600 bg-blue-50';
  }
});

const barColorClass = computed(() => {
  switch (props.status.toLowerCase()) {
    case 'error': return 'bg-red-500';
    case 'completed': return 'bg-emerald-500';
    default: return 'bg-blue-600';
  }
});
</script>

<template>
  <div class="w-full bg-white rounded-2xl shadow-sm border border-slate-100 p-8">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
      <div>
        <h3 class="text-lg font-bold text-slate-900 mb-1">Transcription Status</h3>
        <p class="text-sm text-slate-500">Real-time progress of your transcription task.</p>
      </div>
      <div :class="['px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider', statusColorClass]">
        {{ statusLabel }}
      </div>
    </div>

    <div class="relative pt-1">
      <div class="flex mb-2 items-center justify-between">
        <div>
          <span class="text-xs font-semibold inline-block py-1 px-2 uppercase rounded-full text-slate-600 bg-slate-100">
            Progress
          </span>
        </div>
        <div class="text-right">
          <span class="text-xs font-bold inline-block text-slate-900">
            {{ progressPercentage }}%
          </span>
        </div>
      </div>
      <div class="overflow-hidden h-3 mb-4 text-xs flex rounded-full bg-slate-100 border border-slate-200/50">
        <div
          :style="{ width: `${progressPercentage}%` }"
          :class="['shadow-none flex flex-col text-center whitespace-nowrap text-white justify-center transition-all duration-500 ease-in-out', barColorClass]"
        >
          <div v-if="status === 'processing' && progressPercentage < 100" class="w-full h-full bg-white/20 animate-pulse"></div>
        </div>
      </div>
    </div>

    <transition
      enter-active-class="transition duration-300 ease-out"
      enter-from-class="opacity-0 scale-95"
      enter-to-class="opacity-100 scale-100"
    >
      <div v-if="status === 'completed'" class="mt-6 flex items-start p-4 bg-emerald-50 rounded-xl border border-emerald-100">
        <div class="p-2 bg-emerald-500 rounded-lg mr-4 text-white">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <div>
          <h4 class="text-emerald-900 font-bold text-sm">Success!</h4>
          <p class="text-emerald-700 text-sm mt-0.5">Your transcription is ready to be exported.</p>
          <button class="mt-3 text-xs font-bold text-emerald-800 underline underline-offset-4 hover:text-emerald-900">
            Download Transcription (.txt)
          </button>
        </div>
      </div>
    </transition>
  </div>
</template>
