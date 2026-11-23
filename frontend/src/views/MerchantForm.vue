<template>
  <div class=" mx-auto">
    <div class="mb-8">
      <h1 class="text-xl font-medium text-slate-900 mb-1">{{ isEdit ? 'Modifier le commerçant' : 'Ajouter un commerçant' }}</h1>
      <p class="text-sm text-[#6c7280]">{{ isEdit ? 'Mettez à jour les informations et les livreurs.' : 'Configurez un nouveau tenant WhatsApp avec ses propres produits et zones de livraison.' }}</p>
    </div>

    <div v-if="adminStore.error" class="mb-6 p-4 bg-red-50 border-l-4 border-red-500 text-red-700 rounded-r-xl flex gap-3 shadow-sm">
      <AlertCircle class="w-5 h-5 shrink-0" />
      <div class="text-sm font-medium">{{ adminStore.error }}</div>
    </div>

    <form @submit.prevent="handleSubmit" class="space-y-6">
      <div class="overflow-hidden">
        <h2 class="text-base font-medium mb-6">Informations Commerce</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <FormGroup label="Slug unique (URL)" v-model="form.slug" placeholder="resto-akwa" required />
          <FormGroup label="Nom commercial" v-model="form.name" placeholder="Resto Akwa" required />
          <FormGroup label="Description (pour l'IA)" v-model="form.description" placeholder="Ex: Restaurant de burgers gourmets et frites maison." is="textarea" />
          <FormGroup label="WhatsApp propriétaire" v-model="form.ownerPhone" placeholder="2376XXXXXXXX" required />
          <FormGroup label="LID propriétaire" v-model="form.ownerLid" placeholder="Optionnel" />
          <FormGroup label="Phone Number ID (Meta)" v-model="form.phoneNumberId" placeholder="ID du numéro (Cloud API)" />
          <FormGroup label="Access Token (Meta)" v-model="form.accessToken" placeholder="Token d'accès permanent" />
        </div>
      </div>

      <div class="overflow-hidden">
        <div class="flex items-center justify-between mb-6">
          <h2 class="text-base font-medium">Livreurs</h2>
          <button type="button" @click="addDriver" class="text-xs flex items-center gap-1.5 text-emerald-600 font-medium hover:text-emerald-700">
            <Plus class="w-3.5 h-3.5" />
            Ajouter un livreur
          </button>
        </div>
        
        <div class="space-y-4">
          <div v-for="(driver, index) in form.drivers" :key="index" class="p-4 rounded-xl border border-slate-100 bg-slate-50/50 relative">
            <button v-if="form.drivers.length > 1" type="button" @click="removeDriver(index)" class="absolute top-4 right-4 text-slate-400 hover:text-red-500 transition-colors">
              <Trash2 class="w-4 h-4" />
            </button>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormGroup label="Nom du livreur" v-model="driver.name" placeholder="Ex: Paul" required />
              <FormGroup label="WhatsApp livreur" v-model="driver.phone" placeholder="2376XXXXXXXX" required />
              <FormGroup label="LID livreur" v-model="driver.lid" placeholder="Optionnel" />
            </div>
          </div>
        </div>
      </div>

      <div class="overflow-hidden">
        <h2 class="text-base font-medium mb-4">Compte NotchPay</h2>
        <div class="p-4 bg-blue-50 border border-blue-100 rounded-xl">
          <p class="text-sm text-blue-800">
            <strong>Sécurité :</strong> Vous ne saisissez plus les clés NotchPay ici. 
            Une fois le commerçant créé, vous lui enverrez un <strong>Lien Magique</strong> pour qu'il saisisse ses clés en toute sécurité.
          </p>
        </div>
      </div>

      <div class="flex items-center justify-end gap-4 ">
        <router-link to="/" class="text-sm bg-slate-100 text-slate-600 px-5 py-2.5 rounded-[4px] hover:bg-slate-200 transition-all">Annuler</router-link>
        <button 
          type="submit" 
          :disabled="loading"
          class="bg-[#2d9978] text-sm text-white px-5 py-2.5 rounded-[4px] hover:bg-[#2d9978] transition-all flex items-center "
        >
          <Loader2 v-if="loading" class="w-5 h-5 animate-spin" />
          {{ isEdit ? 'Sauvegarder les modifications' : 'Créer et démarrer la session' }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAdminStore } from '../stores/admin';
import { AlertCircle, Loader2, ChevronDown, Plus, Trash2 } from 'lucide-vue-next';
import FormGroup from '../components/FormGroup.vue';

const router = useRouter();
const route = useRoute();
const adminStore = useAdminStore();
const loading = ref(false);

const isEdit = computed(() => !!route.params.slug);

const form = ref({
  slug: '',
  name: '',
  description: '',
  ownerPhone: '',
  ownerLid: '',
  phoneNumberId: '',
  accessToken: '',
  drivers: [{ name: '', phone: '', lid: '' }]
});

onMounted(async () => {
  if (isEdit.value) {
    if (adminStore.merchants.length === 0) await adminStore.fetchMerchants();
    const merchant = adminStore.merchants.find(m => m.slug === route.params.slug);
    if (merchant) {
      form.value = {
        slug: merchant.slug,
        name: merchant.name,
        description: merchant.description || '',
        ownerPhone: merchant.ownerPhone,
        ownerLid: merchant.ownerLid,
        phoneNumberId: merchant.whatsapp?.phoneNumberId || '',
        accessToken: merchant.whatsapp?.accessToken || '',
        drivers: merchant.drivers?.length > 0 ? [...merchant.drivers] : [{ name: '', phone: '', lid: '' }]
      };
    }
  }
});

const addDriver = () => {
  form.value.drivers.push({ name: '', phone: '', lid: '' });
};

const removeDriver = (index) => {
  if (form.value.drivers.length > 1) {
    form.value.drivers.splice(index, 1);
  }
};

const handleSubmit = async () => {
  loading.value = true;
  adminStore.error = null;
  
  let success = false;
  if (isEdit.value) {
    success = await adminStore.updateMerchant(route.params.slug, form.value);
  } else {
    success = await adminStore.createMerchant(form.value);
  }

  if (success) {
    if (isEdit.value) {
      router.push({ name: 'dashboard' });
    } else {
      router.push({ name: 'setup-notchpay', params: { slug: form.value.slug } });
    }
  }
  loading.value = false;
};
</script>
