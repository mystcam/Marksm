<script setup>
import { computed } from 'vue';

const props = defineProps({
  legend: { type: String, required: true },
  name: { type: String, required: true },
  colors: { type: Array, required: true },
  modelValue: { type: String, required: true },
});
const emit = defineEmits(['update:modelValue']);
const isCustom = computed(() => !props.colors.some((color) => color.value === props.modelValue));
</script>

<template>
  <fieldset class="option">
    <legend>{{ legend }}</legend>
    <div class="swatches">
      <label v-for="color in colors" :key="color.value" class="swatch" :style="{ '--swatch': color.value }">
        <input
          type="radio"
          :name="name"
          :value="color.value"
          :checked="color.value === modelValue"
          :aria-label="color.name"
          @change="emit('update:modelValue', color.value)"
        />
        <span class="swatch-ring"></span>
      </label>
      <label class="choice is-custom" :class="{ 'is-on': isCustom }">
        <input
          type="color"
          :value="modelValue"
          :aria-label="`Custom ${legend.toLowerCase()} colour`"
          @input="emit('update:modelValue', $event.target.value.toLowerCase())"
        />
        <span><i class="dot" :style="{ '--swatch': modelValue }"></i>Custom</span>
      </label>
    </div>
  </fieldset>
</template>
