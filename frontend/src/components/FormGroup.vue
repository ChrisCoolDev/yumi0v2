<template>
  <div class="flex flex-col gap-2">
    <label :for="id" class="text-[13px] text-[#6c7280]">{{ label }}</label>
    <textarea 
      v-if="is === 'textarea'"
      :id="id"
      :value="modelValue"
      @input="$emit('update:modelValue', $event.target.value)"
      :placeholder="placeholder"
      :required="required"
      rows="3"
      class="border border-[#e5e7eb] text-[14px] rounded-[6px] px-2.5 py-2 text-slate-900 placeholder:text-[#7c8392] placeholder:text-[13px] outline-none resize-none"
    ></textarea>
    <input 
      v-else
      :id="id"
      :type="type"
      :value="modelValue"
      @input="$emit('update:modelValue', type === 'number' ? Number($event.target.value) : $event.target.value)"
      :placeholder="placeholder"
      :required="required"
      class="border border-[#e5e7eb] text-[14px] rounded-[6px] px-2.5 py-2 text-slate-900 placeholder:text-[#7c8392] placeholder:text-[13px] outline-none"
    >
  </div>
</template>

<script setup>
defineProps({
  label: String,
  modelValue: [String, Number],
  placeholder: String,
  required: Boolean,
  is: {
    type: String,
    default: 'input'
  },
  type: {
    type: String,
    default: 'text'
  },
  id: {
    type: String,
    default: () => `input-${Math.random().toString(36).substr(2, 9)}`
  }
});
defineEmits(['update:modelValue']);
</script>
