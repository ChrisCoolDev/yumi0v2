<template>
  <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-300">
    <div class="bg-white w-full max-w-md rounded-lg overflow-hidden animate-in zoom-in-95 duration-300">
      <div class="px-6 pt-4 pb-1 flex items-center justify-between">
        <h3 class="font-medium text-slate-900">{{ title }}</h3>
        <button @click="$emit('close')" class="p-2 text-slate-400 hover:text-slate-600 ">
          <X class="w-5 h-5" />
        </button>
      </div>
      <slot></slot>
    </div>
  </div>
</template>

<script setup>
import { X } from 'lucide-vue-next';
defineProps({
  title: String
});
defineEmits(['close']);
</script>
