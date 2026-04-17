<script setup lang="ts">
interface Segment {
  speaker: string;
  start?: number;
  end?: number;
  duration?: number;
  offsets?: {
    from: number;
    to: number;
  };
  text: string;
}

const props = defineProps<{
  segments: Segment[],
  speakerMap: Record<string, string>
}>();

const emit = defineEmits<{
  (e: 'update-speaker', segment: Segment, newSpeaker: string): void
}>();

function getStart(seg: Segment) {
  if (seg.start !== undefined) return seg.start;
  if (seg.offsets) return seg.offsets.from / 1000;
  return 0;
}

function getDuration(seg: Segment) {
  if (seg.duration !== undefined) return seg.duration;
  if (seg.offsets) return (seg.offsets.to - seg.offsets.from) / 1000;
  return 0;
}

function formatTime(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100);
  
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
}
</script>

<template>
  <div v-if="segments && segments.length > 0" class="bg-white rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-1000 mt-8">
    <div class="px-6 py-4 border-b border-slate-100 bg-slate-50/50">
      <h3 class="text-lg font-bold text-slate-900">Speaker Segments</h3>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50/50 border-b border-slate-200">
            <th class="py-3 px-6 text-xs font-bold text-slate-500 uppercase tracking-wider w-40">Speaker</th>
            <th class="py-3 px-6 text-xs font-bold text-slate-500 uppercase tracking-wider w-28">Timestamp</th>
            <th class="py-3 px-6 text-xs font-bold text-slate-500 uppercase tracking-wider w-24">Duration</th>
            <th class="py-3 px-6 text-xs font-bold text-slate-500 uppercase tracking-wider">Transcription</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">
          <tr v-for="(seg, idx) in segments" :key="idx" class="hover:bg-slate-50 transition-colors duration-150">
            <td class="py-4 px-6">
              <select 
                :value="seg.speaker" 
                @change="emit('update-speaker', seg, ($event.target as HTMLSelectElement).value)"
                class="block w-full py-1.5 px-3 border border-slate-300 bg-white rounded-md text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option :value="seg.speaker" disabled selected>
                  {{ speakerMap[seg.speaker] || seg.speaker }} ({{ seg.speaker }})
                </option>
                <option v-for="(name, id) in speakerMap" :key="id" :value="id">
                  {{ name }} ({{ id }})
                </option>
              </select>
            </td>
            <td class="py-4 px-6 font-mono text-xs text-slate-500">
              {{ formatTime(getStart(seg)) }}
            </td>
            <td class="py-4 px-6 font-mono text-xs text-slate-400">
              {{ getDuration(seg).toFixed(2) }}s
            </td>
            <td class="py-4 px-6 text-sm text-slate-700 leading-relaxed">
              {{ seg.text }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>