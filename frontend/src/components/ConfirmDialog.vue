<template>
  <Teleport to="body">
    <div v-if="visible" class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
      <div class="bg-white w-full max-w-sm rounded-lg overflow-hidden shadow-xl">
        <div class="p-6 text-center">
          <div class="w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-4"
            :class="variant === 'danger' ? 'bg-red-50 text-red-500' : 'bg-amber-50 text-amber-500'"
          >
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.07 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          </div>
          <h3 class="text-base font-medium text-slate-900 mb-1">{{ title }}</h3>
          <p class="text-sm text-slate-500">{{ message }}</p>
        </div>
        <div class="flex border-t border-slate-100">
          <button 
            @click="onCancel" 
            class="flex-1 px-4 py-3 text-sm text-slate-600 hover:bg-slate-50 transition-colors"
          >
            Annuler
          </button>
          <button 
            @click="onConfirm"
            class="flex-1 px-4 py-3 text-sm font-medium border-l border-slate-100 transition-colors"
            :class="variant === 'danger' ? 'text-red-600 hover:bg-red-50' : 'text-[#2d9978] hover:bg-emerald-50'"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { ref } from 'vue';

const visible = ref(false);
const title = ref('');
const message = ref('');
const confirmText = ref('Confirmer');
const variant = ref('danger');
let _resolve = null;

function open(options) {
  title.value = options.title || 'Confirmer l\'action';
  message.value = options.message || 'Êtes-vous sûr ?';
  confirmText.value = options.confirmText || 'Confirmer';
  variant.value = options.variant || 'danger';
  visible.value = true;
  return new Promise((resolve) => { _resolve = resolve; });
}

function onConfirm() {
  visible.value = false;
  if (_resolve) _resolve(true);
}

function onCancel() {
  visible.value = false;
  if (_resolve) _resolve(false);
}

defineExpose({ open });
</script>
