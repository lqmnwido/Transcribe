<script setup lang="ts">
import { ref, computed } from 'vue';

const props = defineProps<{
  jobId?: string;
  speakerMap: Record<string, string>;
  embeddingFiles: string[];
}>();

const emit = defineEmits(['enrolled', 'refresh']);

const enrolling = ref<Record<string, boolean>>({});
const newNames = ref<Record<string, string>>({});
const refreshing = ref(false);
const message = ref<{ text: string, type: 'success' | 'error' } | null>(null);

// Get only "unnamed" speakers (those that start with "Speaker " or "SPEAKER_")
const unnamedSpeakers = computed(() => {
  return Object.entries(props.speakerMap).filter(([rawId, name]) => {
    return name.startsWith('Speaker ') || name.startsWith('SPEAKER_');
  });
});

async function refreshSpeakerNames() {
  if (refreshing.value) return;
  refreshing.value = true;
  message.value = null;

  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/reidentify-speakers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding_file: props.embeddingFiles[0] })
    });
    
    const data = await response.json();
    if (data.status === 'success') {
      message.value = { text: 'Speakers refreshed successfully!', type: 'success' };
      emit('refresh', data.matches);
    } else {
      throw new Error(data.error || 'Failed to refresh');
    }
  } catch (err: any) {
    message.value = { text: err.message, type: 'error' };
  } finally {
    refreshing.value = false;
  }
}

async function enroll(rawId: string) {
  const name = newNames.value[rawId];
  if (!name || name.trim() === '' || !props.embeddingFiles[0] || props.embeddingFiles[0] === null) {
    message.value = { text: 'Embedding file not found. Please re-run transcription.', type: 'error' };
    return;
  }

  enrolling.value[rawId] = true;
  message.value = null;

  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/enroll-speaker`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        embedding_file: props.embeddingFiles[0],
        speaker_id: rawId,
        name: name.trim(),
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Enrollment failed');
    }

    message.value = { text: `Successfully enrolled ${name}!`, type: 'success' };
    emit('enrolled', { rawId, name: name.trim() });
    
    // Auto-refresh the transcription results to reflect the new name everywhere
    await refreshSpeakerNames();
    
    // Clear the input
    newNames.value[rawId] = '';
  } catch (err: any) {
    message.value = { text: err.message, type: 'error' };
  } finally {
    enrolling.value[rawId] = false;
  }
}
</script>

<template>
  <div class="bg-white rounded-2xl shadow-sm border border-slate-100 p-8 space-y-6">
    <div class="flex items-center justify-between">
      <div>
        <h3 class="text-lg font-bold text-slate-900">Name These Speakers</h3>
        <p class="text-xs text-slate-500 italic">This will help the AI recognize them in future recordings.</p>
      </div>
      <button 
        @click="refreshSpeakerNames"
        :disabled="refreshing"
        class="text-xs font-bold text-blue-600 hover:text-blue-700 uppercase tracking-wider transition-colors disabled:opacity-50"
      >
        {{ refreshing ? 'Refreshing...' : 'Refresh Names' }}
      </button>
    </div>

    <div v-if="message" :class="[
      'p-3 text-sm rounded-lg border',
      message.type === 'success' ? 'bg-green-50 text-green-700 border-green-100' : 'bg-red-50 text-red-700 border-red-100'
    ]">
      {{ message.text }}
    </div>

    <div v-if="unnamedSpeakers.length > 0" class="grid gap-4">
      <div v-for="[rawId, currentName] in unnamedSpeakers" :key="rawId" 
        class="flex items-center space-x-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
        
        <div class="flex-shrink-0 w-12 h-12 bg-blue-100 text-blue-700 rounded-full flex items-center justify-center font-bold">
          {{ currentName.split(' ')[1] }}
        </div>

        <div class="flex-grow">
          <label :for="'name-' + rawId" class="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
            {{ currentName }} ({{ rawId }})
          </label>
          <input 
            :id="'name-' + rawId"
            v-model="newNames[rawId]"
            type="text" 
            placeholder="Enter real name..."
            class="w-full px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all outline-none"
            @keyup.enter="enroll(rawId)"
          />
        </div>

        <button 
          @click="enroll(rawId)"
          :disabled="enrolling[rawId] || !newNames[rawId]"
          class="flex-shrink-0 px-6 py-2 bg-blue-600 text-white text-sm font-bold rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <span v-if="enrolling[rawId]">Saving...</span>
          <span v-else>Save Voice</span>
        </button>
      </div>
    </div>
    <div v-else class="text-center py-4 text-sm text-slate-500">
      All speakers are identified!
    </div>
  </div>
</template>
