<template>
  <div v-if="isAdminRoute" class="flex h-screen bg-slate-50 overflow-hidden font-sans">
    <!-- Mobile overlay -->
    <div 
      v-if="mobileMenuOpen && showSidebar" 
      class="fixed inset-0 bg-black/30 z-30 md:hidden"
      @click="mobileMenuOpen = false"
    ></div>

    <!-- Sidebar -->
    <aside 
      v-if="showSidebar" 
      class="w-64 flex-shrink-0 bg-[#fafafa] flex flex-col z-40 transition-transform duration-200"
      :class="mobileMenuOpen ? 'fixed inset-y-0 left-0 translate-x-0' : 'fixed inset-y-0 left-0 -translate-x-full md:relative md:translate-x-0'"
    >
      <div class="p-4 flex items-center gap-3">
        <div class="w-8 h-8 bg-[#d8f3e5] text-emerald-700 flex items-center justify-center rounded-lg font-bold">
          <svg class="vuesax-outline-building2" width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M10.4166 18.9583H3.39993C2.0916 18.9583 1.0166 17.9083 1.0166 16.6083V4.24166C1.0166 2.96666 1.4916 1.97499 2.35827 1.43333C3.23327 0.883327 4.3666 0.899993 5.5416 1.48333L9.2416 3.29999C10.2499 3.79999 11.0416 5.05833 11.0416 6.17499V18.3333C11.0416 18.675 10.7583 18.9583 10.4166 18.9583ZM3.79993 2.29166C3.50827 2.29166 3.2416 2.35833 3.0166 2.49999C2.53327 2.79999 2.2666 3.42499 2.2666 4.24166V16.6083C2.2666 17.2167 2.77493 17.7083 3.39993 17.7083H9.7916V6.17499C9.7916 5.53333 9.27493 4.70833 8.68327 4.42499L4.98327 2.60833C4.55827 2.39999 4.15827 2.29166 3.79993 2.29166Z" fill="#218366" />
          <path d="M15.6748 18.9584H10.4165C10.0748 18.9584 9.7915 18.6751 9.7915 18.3334V8.68339C9.7915 8.49173 9.87484 8.31673 10.0248 8.20006C10.1748 8.08339 10.3582 8.03339 10.5498 8.07506L10.9415 8.15839L16.3915 9.37506C18.0498 9.74173 18.8832 10.7167 18.9332 12.3751C18.9415 12.3751 18.9415 12.4584 18.9415 12.5501V15.7001C18.9332 17.8334 17.8082 18.9584 15.6748 18.9584ZM11.0415 17.7084H15.6748C17.1415 17.7084 17.6832 17.1667 17.6832 15.7001V12.4834C17.6415 11.3417 17.2082 10.8334 16.1165 10.5917L11.0415 9.45839V17.7084Z" fill="#218366" />
          <path d="M7.47516 8.125H4.5835C4.24183 8.125 3.9585 7.84167 3.9585 7.5C3.9585 7.15833 4.24183 6.875 4.5835 6.875H7.47516C7.81683 6.875 8.10016 7.15833 8.10016 7.5C8.10016 7.84167 7.82516 8.125 7.47516 8.125Z" fill="#218366" />
          <path d="M7.47516 11.4583H4.5835C4.24183 11.4583 3.9585 11.1749 3.9585 10.8333C3.9585 10.4916 4.24183 10.2083 4.5835 10.2083H7.47516C7.81683 10.2083 8.10016 10.4916 8.10016 10.8333C8.10016 11.1749 7.82516 11.4583 7.47516 11.4583Z" fill="#218366" />
          <path d="M12.6831 14.7916C11.3081 14.7916 10.1831 13.6666 10.1831 12.2916V8.76657C10.1831 8.5749 10.2664 8.3999 10.4164 8.2749C10.5664 8.1499 10.7581 8.10824 10.9414 8.1499L14.6914 8.99157C14.9748 9.05824 15.1831 9.30824 15.1831 9.5999V12.2832C15.1831 13.6666 14.0664 14.7916 12.6831 14.7916ZM11.4331 9.5499V12.2916C11.4331 12.9832 11.9914 13.5416 12.6831 13.5416C13.3748 13.5416 13.9331 12.9832 13.9331 12.2916V10.1082L11.4331 9.5499Z" fill="#218366" />
          <path d="M16.4331 14.7918C15.0581 14.7918 13.9331 13.6668 13.9331 12.2918V9.60844C13.9331 9.41677 14.0164 9.24177 14.1664 9.12511C14.3164 9.00844 14.5081 8.95844 14.6914 9.00011L16.3831 9.37511C18.0414 9.74177 18.8748 10.7168 18.9248 12.3751C18.9248 12.3918 18.9248 12.4084 18.9248 12.4251C18.8581 13.7501 17.7664 14.7918 16.4331 14.7918ZM15.1831 10.3834V12.2918C15.1831 12.9834 15.7414 13.5418 16.4331 13.5418C17.0914 13.5418 17.6331 13.0334 17.6748 12.3834C17.6331 11.3334 17.1998 10.8334 16.1164 10.5918L15.1831 10.3834Z" fill="#218366" />
          </svg>
        </div>
        <div>
          <div class="font-medium text-slate-900 leading-tight">Shoper</div>
          <div class="text-[12px] text-[#6c7280] tracking-tight">Business suite [beta]</div>
        </div>
      </div>

      <nav class="flex-1 px-3 py-2 space-y-1 text-[#111827]">
        <router-link 
          to="/" 
          class="flex items-center gap-3 px-4 py-3 text-[14px] rounded-lg" 
          :class="activeClass('/')"
          @click="mobileMenuOpen = false"
        >
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 12.5C7.72667 12.5 7.5 12.2733 7.5 12V10C7.5 9.72667 7.72667 9.5 8 9.5C8.27333 9.5 8.5 9.72667 8.5 10V12C8.5 12.2733 8.27333 12.5 8 12.5Z" fill="#292D32" />
          <path d="M11.7333 15.04H4.26664C3.05331 15.04 1.94664 14.1066 1.74664 12.9133L0.859974 7.59996C0.713307 6.7733 1.11997 5.7133 1.77997 5.18663L6.39997 1.48663C7.29331 0.766629 8.69997 0.773296 9.59997 1.4933L14.22 5.18663C14.8733 5.7133 15.2733 6.7733 15.14 7.59996L14.2533 12.9066C14.0533 14.0866 12.92 15.04 11.7333 15.04ZM7.99331 1.9533C7.63997 1.9533 7.28664 2.05996 7.02664 2.26663L2.40664 5.9733C2.03331 6.2733 1.76664 6.96663 1.84664 7.43996L2.73331 12.7466C2.85331 13.4466 3.55331 14.04 4.26664 14.04H11.7333C12.4466 14.04 13.1466 13.4466 13.2666 12.74L14.1533 7.4333C14.2266 6.96663 13.96 6.25996 13.5933 5.96663L8.97331 2.2733C8.70664 2.05996 8.34664 1.9533 7.99331 1.9533Z" fill="#292D32" />
          </svg>
          <span>Tableau de bord</span>
        </router-link>
        
        <router-link 
          to="/merchants/new" 
          class="flex items-center gap-3 px-4 py-3 text-[14px] rounded-lg" 
          :class="activeClass('/merchants/new')"
          @click="mobileMenuOpen = false"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z" fill="#292D32"/>
          </svg>
          <span>Nouveau commerce</span>
        </router-link>
      </nav>

      <div class="px-2 py-1 border-t border-slate-100">
        <button @click="logout" class="w-full flex items-center gap-3 px-3 py-2 text-sm text-slate-600 rounded-lg">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M17.4399 15.3699C17.2499 15.3699 17.0599 15.2999 16.9099 15.1499C16.6199 14.8599 16.6199 14.3799 16.9099 14.0899L18.9399 12.0599L16.9099 10.0299C16.6199 9.73994 16.6199 9.25994 16.9099 8.96994C17.1999 8.67994 17.6799 8.67994 17.9699 8.96994L20.5299 11.5299C20.8199 11.8199 20.8199 12.2999 20.5299 12.5899L17.9699 15.1499C17.8199 15.2999 17.6299 15.3699 17.4399 15.3699Z" fill="#292D32" />
<path d="M19.9298 12.8101H9.75977C9.34977 12.8101 9.00977 12.4701 9.00977 12.0601C9.00977 11.6501 9.34977 11.3101 9.75977 11.3101H19.9298C20.3398 11.3101 20.6798 11.6501 20.6798 12.0601C20.6798 12.4701 20.3398 12.8101 19.9298 12.8101Z" fill="#292D32" />
<path d="M11.7598 20.75C6.60977 20.75 3.00977 17.15 3.00977 12C3.00977 6.85 6.60977 3.25 11.7598 3.25C12.1698 3.25 12.5098 3.59 12.5098 4C12.5098 4.41 12.1698 4.75 11.7598 4.75C7.48977 4.75 4.50977 7.73 4.50977 12C4.50977 16.27 7.48977 19.25 11.7598 19.25C12.1698 19.25 12.5098 19.59 12.5098 20C12.5098 20.41 12.1698 20.75 11.7598 20.75Z" fill="#292D32" />
</svg>
          <span>Déconnexion</span>
        </button>
      </div>
    </aside>

    <!-- Main -->
    <div class="flex-1 flex flex-col overflow-hidden">
      <header v-if="showSidebar" class="h-12 bg-white flex items-center justify-between px-4 shrink-0">
        <!-- Mobile hamburger -->
        <button @click="mobileMenuOpen = !mobileMenuOpen" class="md:hidden p-1.5 text-slate-500 hover:text-slate-700">
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        <div class="flex items-center gap-2 text-slate-500 text-sm">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 12.5C7.72667 12.5 7.5 12.2733 7.5 12V10C7.5 9.72667 7.72667 9.5 8 9.5C8.27333 9.5 8.5 9.72667 8.5 10V12C8.5 12.2733 8.27333 12.5 8 12.5Z" fill="#292D32" />
          <path d="M11.7333 15.04H4.26664C3.05331 15.04 1.94664 14.1066 1.74664 12.9133L0.859974 7.59996C0.713307 6.7733 1.11997 5.7133 1.77997 5.18663L6.39997 1.48663C7.29331 0.766629 8.69997 0.773296 9.59997 1.4933L14.22 5.18663C14.8733 5.7133 15.2733 6.7733 15.14 7.59996L14.2533 12.9066C14.0533 14.0866 12.92 15.04 11.7333 15.04ZM7.99331 1.9533C7.63997 1.9533 7.28664 2.05996 7.02664 2.26663L2.40664 5.9733C2.03331 6.2733 1.76664 6.96663 1.84664 7.43996L2.73331 12.7466C2.85331 13.4466 3.55331 14.04 4.26664 14.04H11.7333C12.4466 14.04 13.1466 13.4466 13.2666 12.74L14.1533 7.4333C14.2266 6.96663 13.96 6.25996 13.5933 5.96663L8.97331 2.2733C8.70664 2.05996 8.34664 1.9533 7.99331 1.9533Z" fill="#292D32" />
          </svg>
          <span class="text-slate-300">/</span>
          <span class="text-[#6c7280] first-letter:uppercase tracking-tight text-sm">{{ routeName }}</span>
        </div>
        <div></div>
      </header>

      <main class="flex-1 overflow-y-auto p-4 bg-white">
        <router-view />
      </main>
    </div>
  </div>
  <div v-else class="h-full">
    <router-view />
  </div>

  <!-- Global components -->
  <Toast />
  <ConfirmDialog ref="confirmDialog" />
</template>

<script setup>
import { computed, ref, provide } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAdminStore } from './stores/admin';
import Toast from './components/Toast.vue';
import ConfirmDialog from './components/ConfirmDialog.vue';

const route = useRoute();
const router = useRouter();
const adminStore = useAdminStore();
const mobileMenuOpen = ref(false);
const confirmDialog = ref(null);

// Provide confirm dialog globally
provide('confirm', (options) => confirmDialog.value?.open(options));

const isAdminRoute = computed(() => route.path !== '/login');
const showSidebar = computed(() => adminStore.isAuthenticated && isAdminRoute.value);
const routeNames = {
  dashboard: 'Accueil',
  'merchant-new': 'Nouveau commerçant',
  'merchant-edit': 'Modifier commerçant',
  'merchant-catalog': 'Catalogue',
  'not-found': 'Page introuvable'
};

const routeName = computed(() => routeNames[route.name] || route.name || 'Accueil');

const activeClass = (path) => {
  return route.path === path ? 'bg-[#e4e6eb]' : 'hover:bg-[#e4e6eb]';
};

const logout = async () => {
  await adminStore.logout();
  mobileMenuOpen.value = false;
  router.push('/login');
};
</script>

<style>
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
</style>
