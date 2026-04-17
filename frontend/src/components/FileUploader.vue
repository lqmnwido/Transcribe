<script setup lang="ts">
import { ref } from 'vue';

const emit = defineEmits<{
  (e: 'upload', file: File): void;
}>();

const isDragging = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

function handleDrop(event: DragEvent) {
  isDragging.value = false;
  const files = event.dataTransfer?.files;
  if (files && files.length > 0) {
    const file = files[0];
    if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
      emit('upload', file);
    } else {
      alert('Please select an audio or video file.');
    }
  }
}

function handleFileInput(event: Event) {
  const target = event.target as HTMLInputElement;
  const files = target.files;
  if (files && files.length > 0) {
    emit('upload', files[0]);
  }
}

function triggerFileInput() {
  fileInput.value?.click();
}
</script>

<template>
  <div
    class="relative group w-full p-12 border-2 border-dashed rounded-xl transition-all duration-300 flex flex-col items-center justify-center cursor-pointer overflow-hidden"
    :class="[
      isDragging ? 'border-blue-500 bg-blue-50/50 scale-[0.99]' : 'border-slate-200 hover:border-blue-400 hover:bg-slate-50'
    ]"
    @dragover.prevent="isDragging = true"
    @dragleave.prevent="isDragging = false"
    @drop.prevent="handleDrop"
    @click="triggerFileInput"
  >
    <!-- Background Decoration -->
    <div class="absolute inset-0 bg-gradient-to-tr from-blue-50/0 via-transparent to-blue-50/0 group-hover:from-blue-50/50 transition-colors duration-500"></div>

    <input
      ref="fileInput"
      type="file"
      class="hidden"
      accept="audio/*,video/*"
      @change="handleFileInput"
    />
    
    <div class="relative mb-6 transform group-hover:scale-110 transition-transform duration-300">
      <div class="absolute inset-0 bg-blue-200 blur-2xl opacity-0 group-hover:opacity-40 transition-opacity"></div>
      <div class="relative w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center shadow-lg shadow-blue-200">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
        </svg>
      </div>
    </div>
    
    <h3 class="relative text-xl font-bold text-slate-800 mb-2">Select a file to transcribe</h3>
    <p class="relative text-slate-500 text-center max-w-sm">
      Drag and drop your audio or video file here, or <span class="text-blue-600 font-semibold underline decoration-2 underline-offset-4">browse</span> your computer.
    </p>
    
    <div class="relative mt-8 flex space-x-4">
      <div class="flex items-center space-x-1 text-xs font-medium text-slate-400 bg-slate-100 px-3 py-1 rounded-full">
        <span>MP4</span>
      </div>
      <div class="flex items-center space-x-1 text-xs font-medium text-slate-400 bg-slate-100 px-3 py-1 rounded-full">
        <span>MP3</span>
      </div>
      <div class="flex items-center space-x-1 text-xs font-medium text-slate-400 bg-slate-100 px-3 py-1 rounded-full">
        <span>WAV</span>
      </div>
       <div class="flex items-center space-x-1 text-xs font-medium text-slate-400 bg-slate-100 px-3 py-1 rounded-full">
        <span>MOV</span>
      </div>
    </div>
  </div>
</template>
