<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';

const history = ref<any[]>([]);
const pagination = ref({
  page: 1,
  limit: 5,
  total: 0,
  totalPages: 0
});
const isLoading = ref(false);
const error = ref<string | null>(null);
const refreshInterval = ref<any>(null);

const emit = defineEmits(['select-job']);

async function fetchHistory(page = 1) {
  // Don't show loading spinner for background auto-refreshes if we already have data
  if (history.value.length === 0) isLoading.value = true;
  
  error.value = null;
  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL}/api/history?page=${page}&limit=${pagination.value.limit}`);
    if (!response.ok) throw new Error('Failed to fetch history');
    const result = await response.json();
    history.value = result.data;
    pagination.value = result.pagination;
    
    // Check if we need to continue auto-refreshing
    const hasActiveJobs = history.value.some(job => job.status === 'processing' || job.status === 'pending');
    if (hasActiveJobs) {
      startAutoRefresh();
    } else {
      stopAutoRefresh();
    }
  } catch (err: any) {
    error.value = err.message;
    console.error(err);
  } finally {
    isLoading.value = false;
  }
}

function startAutoRefresh() {
  if (refreshInterval.value) return;
  refreshInterval.value = setInterval(() => {
    fetchHistory(pagination.value.page);
  }, 10000); // Refresh every 10 seconds if jobs are active
}

function stopAutoRefresh() {
  if (refreshInterval.value) {
    clearInterval(refreshInterval.value);
    refreshInterval.value = null;
  }
}

function changePage(newPage: number) {
  if (newPage >= 1 && newPage <= pagination.value.totalPages) {
    fetchHistory(newPage);
  }
}

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleString();
}

function getStatusBadgeClass(status: string) {
  switch (status) {
    case 'completed': return 'bg-green-100 text-green-700 border-green-200';
    case 'error': return 'bg-red-100 text-red-700 border-red-200';
    case 'processing':
    case 'pending': return 'bg-blue-100 text-blue-700 border-blue-200';
    default: return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

onMounted(() => {
  fetchHistory(1);
});

onUnmounted(stopAutoRefresh);

defineExpose({ fetchHistory });
</script>

<template>
  <div class="bg-white rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden">
    <div class="p-6 border-b border-slate-100 flex justify-between items-center">
      <h3 class="text-lg font-bold text-slate-900">Recent Transcriptions</h3>
      <button 
        @click="fetchHistory(pagination.page)" 
        class="text-xs font-bold text-blue-600 hover:text-blue-700 uppercase tracking-wider flex items-center space-x-1"
        :disabled="isLoading"
      >
        <svg :class="{'animate-spin': isLoading}" class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        <span>Refresh</span>
      </button>
    </div>

    <div v-if="isLoading && history.length === 0" class="p-12 text-center">
      <div class="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-600 border-t-transparent"></div>
      <p class="mt-4 text-sm text-slate-500 font-medium">Loading history...</p>
    </div>

    <div v-else-if="error" class="p-8 text-center">
      <p class="text-sm text-red-600 font-medium">{{ error }}</p>
      <button @click="fetchHistory(1)" class="mt-4 text-xs font-bold text-blue-600 uppercase tracking-wider">Try Again</button>
    </div>

    <div v-else-if="history.length === 0" class="p-12 text-center">
      <div class="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4">
        <svg class="w-6 h-6 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <p class="text-sm text-slate-500 font-medium">No previous transcriptions found.</p>
    </div>

    <div v-else class="overflow-x-auto">
      <table class="w-full text-left border-collapse">
        <thead>
          <tr class="bg-slate-50/50">
            <th class="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100">File Name</th>
            <th class="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 text-center">Status</th>
            <th class="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100 text-center">Created At</th>
            <th class="px-6 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100"></th>
          </tr>
        </thead>
        <tbody>
          <tr 
            v-for="job in history" 
            :key="job.id" 
            class="hover:bg-slate-50/80 transition-colors group cursor-pointer"
            @click="emit('select-job', job)"
          >
            <td class="px-6 py-4 border-b border-slate-50">
              <div class="flex items-center space-x-3">
                <div class="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-slate-400 group-hover:bg-white group-hover:text-blue-500 transition-colors">
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <span class="text-sm font-semibold text-slate-900 truncate max-w-[150px] sm:max-w-xs">{{ job.filename || 'Untitled' }}</span>
              </div>
            </td>
            <td class="px-6 py-4 border-b border-slate-50 text-center">
              <span 
                class="px-2 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border"
                :class="getStatusBadgeClass(job.status)"
              >
                {{ job.status === 'pending' || job.status === 'processing' ? 'In Progress' : job.status }}
              </span>
            </td>
            <td class="px-6 py-4 border-b border-slate-50 text-xs text-slate-500 font-medium text-center">
              {{ formatDate(job.created_at) }}
            </td>
            <td class="px-6 py-4 border-b border-slate-50 text-right">
              <button class="text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity">
                <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination Controls -->
    <div v-if="history.length > 0" class="px-6 py-4 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between">
      <div class="text-xs text-slate-500 font-medium">
        Showing {{ ((pagination.page - 1) * pagination.limit) + 1 }} to {{ Math.min(pagination.page * pagination.limit, pagination.total) }} of {{ pagination.total }} results
      </div>
      <div class="flex items-center space-x-2">
        <button 
          @click="changePage(pagination.page - 1)" 
          :disabled="pagination.page === 1 || isLoading"
          class="px-3 py-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Previous
        </button>
        <div class="text-xs font-bold text-slate-900 px-2">
          Page {{ pagination.page }} of {{ pagination.totalPages }}
        </div>
        <button 
          @click="changePage(pagination.page + 1)" 
          :disabled="pagination.page === pagination.totalPages || isLoading"
          class="px-3 py-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          Next
        </button>
      </div>
    </div>
  </div>
</template>
