<template>
  <div class="flex flex-col items-center justify-center min-h-[60vh] text-center px-4">
    <div class="w-16 h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mb-6">
      <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    </div>
    <h1 class="text-2xl font-medium text-slate-900 mb-2">Page introuvable</h1>
    <p class="text-sm text-slate-500 mb-8">La page que vous cherchez n'existe pas ou a été déplacée.</p>
    <router-link to="/" class="text-sm text-[#2d9978] font-medium hover:underline">
      ← Retour au tableau de bord
    </router-link>
  </div>
</template>
