<template>
  <div class="space-y-8">
    <!-- Welcome Banner -->
    <div class="bg-[#2d9978] rounded-2xl p-4 text-white relative overflow-hidden">
      <div class="relative z-10 ">
        <h1 class="text-2xl font-medium  mb-2.5 ">👋 Bienvenue sur Shoper Business Suite</h1>
        <p class="mb-6 text-[15px] text-[#effaf5] opacity-90 tracking-[0.2px]">Commencez à recevoir des commandes WhatsApp en quelques minutes. Gérez vos commerçants et vos flux de livraison en toute simplicité.</p>
        <div class="flex gap-3">
          <router-link to="/merchants/new" class="bg-white text-[#278c6e] px-4 py-2 text-sm rounded-lg">Ajouter un commerçant</router-link>
        </div>
      </div>
    </div>

    <!-- Quick Stats -->
    <div class="grid grid-cols-1 md:grid-cols-3 space-x-6">
      <div class="bg-white p-4 rounded-xl border border-[#e5e5e5] hover:border-[#218366] flex items-start space-x-4">
        <div class="p-2 bg-[#f9fafb] text-slate-500 rounded-md flex items-center justify-center">
          <svg class="vuesax-outline-people2" width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M17.9998 7.91002C17.9698 7.91002 17.9498 7.91002 17.9198 7.91002H17.8698C15.9798 7.85002 14.5698 6.39001 14.5698 4.59001C14.5698 2.75001 16.0698 1.26001 17.8998 1.26001C19.7298 1.26001 21.2298 2.76001 21.2298 4.59001C21.2198 6.40001 19.8098 7.86001 18.0098 7.92001C18.0098 7.91001 18.0098 7.91002 17.9998 7.91002ZM17.8998 2.75002C16.8898 2.75002 16.0698 3.57002 16.0698 4.58002C16.0698 5.57002 16.8398 6.37002 17.8298 6.41002C17.8398 6.40002 17.9198 6.40002 18.0098 6.41002C18.9798 6.36002 19.7298 5.56002 19.7398 4.58002C19.7398 3.57002 18.9198 2.75002 17.8998 2.75002Z" fill="#292D32" />
          <path d="M18.01 15.28C17.62 15.28 17.23 15.25 16.84 15.18C16.43 15.11 16.16 14.72 16.23 14.31C16.3 13.9 16.69 13.63 17.1 13.7C18.33 13.91 19.63 13.68 20.5 13.1C20.97 12.79 21.22 12.4 21.22 12.01C21.22 11.62 20.96 11.24 20.5 10.93C19.63 10.35 18.31 10.12 17.07 10.34C16.66 10.42 16.27 10.14 16.2 9.73002C16.13 9.32002 16.4 8.93003 16.81 8.86003C18.44 8.57003 20.13 8.88002 21.33 9.68002C22.21 10.27 22.72 11.11 22.72 12.01C22.72 12.9 22.22 13.75 21.33 14.35C20.42 14.95 19.24 15.28 18.01 15.28Z" fill="#292D32" />
          <path d="M5.96998 7.91C5.95998 7.91 5.94998 7.91 5.94998 7.91C4.14998 7.85 2.73998 6.39 2.72998 4.59C2.72998 2.75 4.22998 1.25 6.05998 1.25C7.88998 1.25 9.38998 2.75 9.38998 4.58C9.38998 6.39 7.97998 7.85 6.17998 7.91L5.96998 7.16L6.03998 7.91C6.01998 7.91 5.98998 7.91 5.96998 7.91ZM6.06998 6.41C6.12998 6.41 6.17998 6.41 6.23998 6.42C7.12998 6.38 7.90998 5.58 7.90998 4.59C7.90998 3.58 7.08998 2.75999 6.07998 2.75999C5.06998 2.75999 4.24998 3.58 4.24998 4.59C4.24998 5.57 5.00998 6.36 5.97998 6.42C5.98998 6.41 6.02998 6.41 6.06998 6.41Z" fill="#292D32" />
          <path d="M5.96 15.28C4.73 15.28 3.55 14.95 2.64 14.35C1.76 13.76 1.25 12.91 1.25 12.01C1.25 11.12 1.76 10.27 2.64 9.68002C3.84 8.88002 5.53 8.57003 7.16 8.86003C7.57 8.93003 7.84 9.32002 7.77 9.73002C7.7 10.14 7.31 10.42 6.9 10.34C5.66 10.12 4.35 10.35 3.47 10.93C3 11.24 2.75 11.62 2.75 12.01C2.75 12.4 3.01 12.79 3.47 13.1C4.34 13.68 5.64 13.91 6.87 13.7C7.28 13.63 7.67 13.91 7.74 14.31C7.81 14.72 7.54 15.11 7.13 15.18C6.74 15.25 6.35 15.28 5.96 15.28Z" fill="#292D32" />
          <path d="M11.9998 15.38C11.9698 15.38 11.9498 15.38 11.9198 15.38H11.8698C9.97982 15.32 8.56982 13.86 8.56982 12.06C8.56982 10.22 10.0698 8.72998 11.8998 8.72998C13.7298 8.72998 15.2298 10.23 15.2298 12.06C15.2198 13.87 13.8098 15.33 12.0098 15.39C12.0098 15.38 12.0098 15.38 11.9998 15.38ZM11.8998 10.22C10.8898 10.22 10.0698 11.04 10.0698 12.05C10.0698 13.04 10.8398 13.84 11.8298 13.88C11.8398 13.87 11.9198 13.87 12.0098 13.88C12.9798 13.83 13.7298 13.03 13.7398 12.05C13.7398 11.05 12.9198 10.22 11.8998 10.22Z" fill="#292D32" />
          <path d="M11.9998 22.76C10.7998 22.76 9.59978 22.45 8.66978 21.82C7.78978 21.23 7.27979 20.39 7.27979 19.49C7.27979 18.6 7.77978 17.74 8.66978 17.15C10.5398 15.91 13.4698 15.91 15.3298 17.15C16.2098 17.74 16.7198 18.58 16.7198 19.48C16.7198 20.37 16.2198 21.23 15.3298 21.82C14.3998 22.44 13.1998 22.76 11.9998 22.76ZM9.49979 18.41C9.02979 18.72 8.77979 19.11 8.77979 19.5C8.77979 19.89 9.03979 20.27 9.49979 20.58C10.8498 21.49 13.1398 21.49 14.4898 20.58C14.9598 20.27 15.2098 19.88 15.2098 19.49C15.2098 19.1 14.9498 18.72 14.4898 18.41C13.1498 17.5 10.8598 17.51 9.49979 18.41Z" fill="#292D32" />
          </svg>
        </div>
        <div>
          <div class="text-sm text-[#6c7280] mb-0.5">Commerçants Actifs</div>
          <div class="text-base font-medium text-slate-900">{{ adminStore.merchants.length }}</div>
        </div>
      </div>
      <div class="bg-white p-4 rounded-xl border border-[#e5e5e5] hover:border-[#218366] flex items-start space-x-4">
        <div class="p-2 bg-[#f9fafb] text-slate-500 rounded-md flex items-center justify-center">
          <svg class="vuesax-outline-radar2" width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M12 14.75C10.48 14.75 9.25 13.52 9.25 12C9.25 10.48 10.48 9.25 12 9.25C13.52 9.25 14.75 10.48 14.75 12C14.75 13.52 13.52 14.75 12 14.75ZM12 10.75C11.31 10.75 10.75 11.31 10.75 12C10.75 12.69 11.31 13.25 12 13.25C12.69 13.25 13.25 12.69 13.25 12C13.25 11.31 12.69 10.75 12 10.75Z" fill="#292D32" />
<path d="M20.0003 18.75C19.8403 18.75 19.6903 18.7 19.5503 18.6C19.2203 18.35 19.1503 17.88 19.4003 17.55C20.6103 15.94 21.2503 14.02 21.2503 12C21.2503 9.98004 20.6103 8.06005 19.4003 6.45005C19.1503 6.12005 19.2203 5.65003 19.5503 5.40003C19.8803 5.15003 20.3503 5.22002 20.6003 5.55002C22.0103 7.42002 22.7503 9.65004 22.7503 12C22.7503 14.35 22.0103 16.58 20.6003 18.45C20.4503 18.65 20.2303 18.75 20.0003 18.75Z" fill="#292D32" />
<path d="M4 18.75C3.77 18.75 3.54999 18.65 3.39999 18.45C1.98999 16.58 1.25 14.35 1.25 12C1.25 9.65004 1.98999 7.42002 3.39999 5.55002C3.64999 5.22002 4.12001 5.15003 4.45001 5.40003C4.78001 5.65003 4.85001 6.12005 4.60001 6.45005C3.39001 8.06005 2.75 9.98004 2.75 12C2.75 14.02 3.39001 15.94 4.60001 17.55C4.85001 17.88 4.78001 18.35 4.45001 18.6C4.32001 18.7 4.16 18.75 4 18.75Z" fill="#292D32" />
<path d="M16.8001 16.3499C16.6401 16.3499 16.4901 16.2999 16.3501 16.1999C16.0201 15.9499 15.9501 15.4799 16.2001 15.1499C16.8901 14.2399 17.2501 13.1499 17.2501 11.9999C17.2501 10.8499 16.8901 9.75994 16.2001 8.84994C15.9501 8.51994 16.0201 8.04992 16.3501 7.79992C16.6801 7.54992 17.1501 7.61995 17.4001 7.94995C18.2801 9.12995 18.7501 10.5299 18.7501 11.9999C18.7501 13.4699 18.2801 14.8799 17.4001 16.0499C17.2501 16.2499 17.0301 16.3499 16.8001 16.3499Z" fill="#292D32" />
<path d="M7.20001 16.3499C6.97001 16.3499 6.75001 16.2499 6.60001 16.0499C5.72001 14.8699 5.25 13.4699 5.25 11.9999C5.25 10.5299 5.72001 9.11995 6.60001 7.94995C6.85001 7.61995 7.31999 7.54992 7.64999 7.79992C7.97999 8.04992 8.04999 8.51994 7.79999 8.84994C7.10999 9.75994 6.75 10.8499 6.75 11.9999C6.75 13.1499 7.10999 14.2399 7.79999 15.1499C8.04999 15.4799 7.97999 15.9499 7.64999 16.1999C7.51999 16.2999 7.36001 16.3499 7.20001 16.3499Z" fill="#292D32" />
</svg>
        </div>
        <div>
          <div class="text-sm text-[#6c7280] mb-0.5">Connectés</div>
          <div class="text-base font-medium text-slate-900">{{ connectedCount }}</div>
        </div>
      </div>
      <div class="bg-white p-4 rounded-xl border border-[#e5e5e5] hover:border-[#218366] flex items-start space-x-4">
        <div class="p-2 bg-[#f9fafb] text-slate-500 rounded-md flex items-center justify-center">
          <svg class="vuesax-outline-speedometer2" width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M19.14 20.25C18.95 20.25 18.76 20.18 18.61 20.04C18.31 19.75 18.31 19.28 18.6 18.98C20.31 17.24 21.25 14.94 21.25 12.5C21.25 7.4 17.1 3.25 12 3.25C6.9 3.25 2.75 7.4 2.75 12.5C2.75 14.93 3.68 17.22 5.38 18.96C5.67 19.26 5.66 19.73 5.37 20.02C5.07 20.31 4.6 20.3 4.31 20.01C2.34 17.99 1.25 15.32 1.25 12.5C1.25 6.57 6.07 1.75 12 1.75C17.93 1.75 22.75 6.57 22.75 12.5C22.75 15.33 21.66 18.01 19.67 20.03C19.53 20.18 19.33 20.25 19.14 20.25Z" fill="#292D32" />
<path d="M11.9999 22.25C9.72988 22.25 7.87988 20.4 7.87988 18.13C7.87988 15.86 9.72988 14 11.9999 14C14.2699 14 16.1199 15.85 16.1199 18.12C16.1199 20.39 14.2699 22.25 11.9999 22.25ZM11.9999 15.5C10.5499 15.5 9.37988 16.68 9.37988 18.12C9.37988 19.56 10.5599 20.74 11.9999 20.74C13.4399 20.74 14.6199 19.56 14.6199 18.12C14.6199 16.68 13.4499 15.5 11.9999 15.5Z" fill="#292D32" />
<path d="M16 12.75H15.25C14.42 12.75 13.75 12.08 13.75 11.25V10.5C13.75 9.26 14.76 8.25 16 8.25C17.24 8.25 18.25 9.26 18.25 10.5C18.25 11.74 17.24 12.75 16 12.75ZM16 9.75C15.59 9.75 15.25 10.09 15.25 10.5V11.25H16C16.41 11.25 16.75 10.91 16.75 10.5C16.75 10.09 16.41 9.75 16 9.75Z" fill="#292D32" />
</svg>
        </div>
        <div>
          <div class="text-sm text-[#6c7280] mb-0.5">Mode</div>
          <div class="text-base font-medium text-slate-900">Live</div>
        </div>
      </div>
    </div>

    <div class="">
        <h2 class="text-lg font-medium text-slate-900 tracking-tight">Historique d'activité</h2>
        <p class="text-[#6c7280] text-sm mt-1">Visualiser l'historique des commerces ajoutés.</p>
      </div>

    <!-- Merchants Table -->
    <div class="bg-white  overflow-hidden">
      
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead class="border-b border-[#e2e8f0]">
            <tr>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">Commerce</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">Session</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">Statut</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">Propriétaire</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">Livreur</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal">NotchPay</th>
              <th class=" py-3 text-sm text-[#6c7280] font-normal text-end">Action</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">
            <tr v-for="merchant in adminStore.merchants" :key="merchant.slug" class="hover:bg-slate-50/50 transition-colors">
              <td class=" py-4 whitespace-nowrap">
                <div class="text-sm  text-slate-900">{{ merchant.name }}</div>
              </td>
              <td class=" py-4 whitespace-nowrap">
                <div class="text-sm text-slate-600">{{ merchant.whatsapp?.sessionName || '-' }}</div>
              </td>
              <td class=" py-4 whitespace-nowrap">
                <div class="flex items-center gap-2">
                  <span 
                    class="inline-flex items-center px-2.5 py-0.5 rounded-[4px] text-xs  tracking-wider"
                    :class="statusClasses(merchant.status)"
                  >
                    {{ statusLabels[merchant.status] || merchant.status }}
                  </span>
                </div>
              </td>
              <td class=" py-4 whitespace-nowrap text-xs text-slate-600">
                {{ merchant.ownerPhone || merchant.ownerLid || '-' }}
              </td>
              <td class=" py-4 whitespace-nowrap text-xs text-slate-600">
                {{ merchant.drivers?.length > 1 ? `${merchant.drivers.length} livreurs` : merchant.drivers?.[0]?.phone || '-' }}
              </td>
              <td class=" py-4 whitespace-nowrap ">
                <span class="text-xs  rounded-[4px] py-1 px-2" :class="merchant.payment?.publicKey ? 'bg-green-50 text-emerald-600' : 'bg-slate-50 text-slate-300'">
                  {{ merchant.payment?.publicKey ? 'Configuré' : 'Manquant' }}
                </span>
              </td>
              <td class=" py-4 whitespace-nowrap text-right text-sm flex items-center justify-end gap-3">
                <router-link 
                  :to="{ name: 'merchant-edit', params: { slug: merchant.slug } }"
                  class="text-xs text-[#6c7280] hover:text-brand underline"
                >
                  Modifier
                </router-link>
                <router-link 
                  :to="{ name: 'merchant-catalog', params: { slug: merchant.slug } }"
                  class="text-xs text-[#6c7280] hover:text-brand underline"
                >
                  Catalogue
                </router-link>
                <router-link 
                  :to="{ name: 'merchant-zones', params: { slug: merchant.slug } }"
                  class="text-xs text-[#6c7280] hover:text-brand underline"
                >
                  Zones
                </router-link>

                <button 
                  @click="handleDelete(merchant)"
                  class="text-xs text-red-400 hover:text-red-600 underline"
                >
                  Supprimer
                </button>
              </td>
            </tr>
            <tr v-if="adminStore.merchants.length === 0">
              <td colspan="7" class="px-6 py-12 text-center text-[13px] text-slate-500 ">
                Aucun commerçant configuré.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, inject, onMounted, onUnmounted } from 'vue';
import { useAdminStore } from '../stores/admin';

const adminStore = useAdminStore();
const confirm = inject('confirm');

const connectedCount = computed(() => {
  return adminStore.merchants.filter(m => m.status === 'active').length;
});

const statusLabels = {
  active: 'Actif',
  not_configured: 'Non configuré',
  inactive: 'Inactif',
};

const statusClasses = (status) => {
  if (status === 'active') return 'bg-emerald-100 text-emerald-700';
  if (status === 'not_configured') return 'bg-amber-100 text-amber-700';
  if (status === 'inactive') return 'bg-slate-100 text-slate-500';
  return 'bg-slate-100 text-slate-500';
};



const handleDelete = async (merchant) => {
  const confirmed = await confirm({
    title: 'Supprimer le commerçant',
    message: `Voulez-vous vraiment supprimer "${merchant.name}" ? Toutes ses données seront perdues.`,
    confirmText: 'Supprimer',
    variant: 'danger',
  });
  if (confirmed) {
    await adminStore.deleteMerchant(merchant.slug);
  }
};

// Smart polling: pause when tab is hidden
let interval = null;
const POLL_INTERVAL = 30000; // 30s

function startPolling() {
  stopPolling();
  interval = setInterval(() => adminStore.fetchMerchants(), POLL_INTERVAL);
}
function stopPolling() {
  if (interval) { clearInterval(interval); interval = null; }
}
function onVisibilityChange() {
  if (document.hidden) {
    stopPolling();
  } else {
    adminStore.fetchMerchants();
    startPolling();
  }
}

onMounted(() => {
  adminStore.fetchMerchants();
  startPolling();
  document.addEventListener('visibilitychange', onVisibilityChange);
});

onUnmounted(() => {
  stopPolling();
  document.removeEventListener('visibilitychange', onVisibilityChange);
});
</script>

