<template>
  <div class="h-screen flex flex-col justify-center py-12 sm:px-6 lg:px-8 bg-white font-['Instrument Sans']">
    <div class="sm:mx-auto sm:w-full sm:max-w-md text-start">
      <div class="mb-6">
      <svg class="group-2" width="85" height="36" viewBox="0 0 85 36" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M14.877 9.99369H20.2524L11.2808 30.3596C9.57729 34.2587 7.30599 36 3.82334 36C2.76341 36 1.66562 35.8486 0.529968 35.5457V31.2681C1.70347 31.3817 2.42271 31.4196 2.72555 31.4196C4.54259 31.4196 5.75394 30.8517 6.62461 28.8833L7.19243 27.5962L0 9.99369H5.41325L9.99369 22.2965L14.877 9.99369Z" fill="black" />
          <path d="M23.0383 14.591V9.80441H28.1487V15.0074C28.1487 17.1651 29.625 18.6036 31.707 18.6036C33.6755 18.6036 35.1897 17.1651 35.1897 15.0074V9.80441H40.3001V14.591C40.3001 19.8149 36.5903 23.2976 31.707 23.2976C26.7102 23.2976 23.0383 19.8149 23.0383 14.591Z" fill="black" />
          <path d="M74.0696 17.1104V28.7319H68.9592V17.8297C68.9592 15.5962 67.6343 14.1956 65.628 14.1956C63.6217 14.1956 62.1832 15.6341 62.1832 17.7161V28.7319H57.0728V17.8297C57.0728 15.5962 55.7478 14.1956 53.7415 14.1956C51.6595 14.1956 50.2967 15.5962 50.2967 17.8297V28.7319H45.1863V9.99369H49.8803V11.6593C51.1295 10.3344 53.0223 9.57729 55.18 9.57729C57.6406 9.57729 59.4955 10.4858 60.7447 12.265C62.221 10.5994 64.4166 9.57729 66.9907 9.57729C71.3819 9.57729 74.0696 12.5678 74.0696 17.1104Z" fill="black" />
          <path d="M78.9378 28.7319V9.99369H84.0482V28.7319H78.9378ZM78.2186 3.17981C78.2186 1.36278 79.657 0 81.4741 0C83.2911 0 84.7675 1.36278 84.7675 3.17981C84.7675 4.95899 83.2911 6.32177 81.4741 6.32177C79.657 6.32177 78.2186 4.95899 78.2186 3.17981Z" fill="black" />
          <path d="M23.2001 24.9463C25.3023 27.0384 31.522 30.0906 39.5836 25.5623" stroke="#00FE0D" stroke-width="4.02334" />
      </svg>
      </div>
      <h2 class="text-2xl font-medium text-slate-900 tracking-tight">Bon retour !</h2>
      <p class="mt-2 text-sm text-slate-600">Connectez-vous pour gérer vos commerçants</p>
    </div>

    <div class="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
      <div class="">
        <div v-if="adminStore.error" class="mb-6 p-4 bg-red-50 text-red-700 rounded-2xl text-sm font-medium border border-red-100 flex items-center gap-3">
          <AlertCircle class="w-5 h-5" />
          {{ adminStore.error }}
        </div>
        
        <form class="space-y-6" @submit.prevent="handleLogin">
          <div>
            <label for="token" class="block text-[13px] text-[#6c7280] mb-2">Votre token de sécurité</label>
            <div class="mt-1">
              <input 
                id="token" 
                v-model="token" 
                type="password" 
                required 
                class="appearance-none block w-full px-3 py-2.5 border border-slate-200 rounded-md placeholder-slate-400 placeholder:text-[13px] focus:outline-none sm:text-sm transition-all"
                placeholder="Entrez votre token..."
              >
            </div>
            <p class="mt-4 text-[14px] text-[#6c7280]">Le token est défini dans la variable d'environnement <code>ADMIN_TOKEN</code>.</p>
          </div>

          <div>
            <button 
              type="submit" 
              :disabled="loading"
              class="w-full bg-[#218366] flex justify-center py-3 px-4 rounded-md text-[13px] text-white bg-brand hover:bg-brand-dark focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand transition-all disabled:opacity-50"
            >
              <Loader2 v-if="loading" class="w-5 h-5 animate-spin mr-2" />
              Se connecter au dashboard
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAdminStore } from '../stores/admin';
import { AlertCircle, Loader2 } from 'lucide-vue-next';

const token = ref('');
const loading = ref(false);
const adminStore = useAdminStore();
const router = useRouter();

const handleLogin = async () => {
  loading.value = true;
  const success = await adminStore.login(token.value);
  if (success) {
    router.push('/');
  }
  loading.value = false;
};
</script>

